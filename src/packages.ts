import semver from 'semver'
import { join } from 'node:path'
import { lstat } from 'node:fs/promises'

export const managers = ['npm', 'pnpm', 'bun'] as const
export type PackageManager = (typeof managers)[number]
export type GlobalPackage = {
  manager: PackageManager
  name: string
  current: string
  latest?: string
  kind?: 'major' | 'minor' | 'patch'
  skip?: string
  error?: string
}
export type ScanReport = { items: GlobalPackage[]; errors: string[] }

async function run(args: string[], signal?: AbortSignal, timeout = 30000) {
  const p = Bun.spawn(args, {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
    timeout,
    signal,
    env: { ...process.env, NO_COLOR: '1', npm_config_update_notifier: 'false' },
  })
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
  if (code !== 0) throw Error(err.trim().slice(-500) || out.trim().slice(-500) || 'Command failed or timed out')
  return out.trim()
}

export function classifyUpdate(current: string, latest: string) {
  if (typeof latest !== 'string' || !semver.valid(latest)) throw Error('Invalid latest version')
  if (!semver.gt(latest, current) || semver.prerelease(latest)) return
  const kind = semver.diff(current, latest)
  if (kind === 'major' || kind === 'minor' || kind === 'patch') return kind
}

type Dependency = {
  version?: string
  name?: string
  from?: string
  resolved?: string
  link?: boolean
  isLink?: boolean
}
type Listing = { dependencies?: Record<string, Dependency> }

const packageName = /^(@[\w.-]+\/)?[\w][\w.-]*$/

function describePackage(manager: PackageManager, name: string, current: string, linked: boolean): GlobalPackage {
  let skip: string | undefined
  if (linked) skip = 'linked or custom source'
  else if (!packageName.test(name) || !semver.valid(current)) skip = 'unsupported'
  else if (semver.prerelease(current)) skip = 'prerelease'
  else if (['npm', 'pnpm', 'bun', 'corepack'].includes(name)) skip = 'package manager'
  return { manager, name, current, skip }
}

async function listBun(signal?: AbortSignal): Promise<GlobalPackage[]> {
  const [header] = (await run(['bun', 'pm', 'ls', '-g'], signal)).split(/\r?\n/)
  const dir = header.match(/^(.*) node_modules\b/)?.[1]
  if (!dir) throw Error('Unknown bun pm ls output')
  if (header.endsWith('(0 installed)')) return []
  const manifest = await Bun.file(join(dir, 'package.json')).json()
  return Promise.all(
    Object.entries(manifest.dependencies ?? {}).map(async ([name, spec]): Promise<GlobalPackage> => {
      if (!packageName.test(name)) return describePackage('bun', name, 'unknown', false)
      try {
        const path = join(dir, 'node_modules', name)
        const linked = (await lstat(path)).isSymbolicLink() || !semver.validRange(String(spec))
        const pkg = await Bun.file(join(path, 'package.json')).json()
        if (typeof pkg.version !== 'string') throw Error('Missing package version')
        return describePackage('bun', name, pkg.version, linked || pkg.name !== name)
      } catch (error) {
        return { manager: 'bun', name, current: 'unknown', error: String(error) }
      }
    }),
  )
}

async function list(manager: PackageManager, signal?: AbortSignal): Promise<GlobalPackage[]> {
  if (manager === 'bun') return listBun(signal)
  const args = [manager, 'list', '-g', '--depth=0', '--json']
  // npm only includes the original package name for aliases in long output.
  if (manager === 'npm') args.push('--long')
  const data: Listing | Listing[] = JSON.parse(await run(args, signal))
  const roots = Array.isArray(data) ? data : [data]
  return roots.flatMap((root) =>
    Object.entries(root.dependencies ?? {}).map(([name, dep]) => {
      const current = typeof dep.version === 'string' ? dep.version : 'unknown'
      if (dep.name && dep.name !== name) return { manager, name, current, skip: 'alias of ' + dep.name }
      const custom = Boolean(
        dep.link || dep.isLink || (dep.from && dep.from !== name) || /^(file:|git|link:)/.test(dep.resolved ?? ''),
      )
      return describePackage(manager, name, current, custom)
    }),
  )
}

async function checkLatest(item: GlobalPackage, signal?: AbortSignal) {
  const { manager, name, current } = item
  const action = manager === 'bun' ? 'info' : 'view'
  try {
    const latest = JSON.parse(await run([manager, action, name + '@latest', 'version', '--json'], signal))
    item.kind = classifyUpdate(current, latest)
    item.latest = latest
  } catch (error) {
    item.error = String(error)
  }
}

export async function scan(
  selected: readonly PackageManager[],
  { check = true, names = [], signal }: { check?: boolean; names?: string[]; signal?: AbortSignal } = {},
): Promise<ScanReport> {
  const errors: string[] = []
  const groups = await Promise.all(
    selected.map(async (m) => {
      try {
        return await list(m, signal)
      } catch (e) {
        errors.push(m + ' ' + String(e))
        return []
      }
    }),
  )
  const items = groups.flat().filter((item) => !names.length || names.includes(item.name))
  if (names.length) {
    if (errors.length) throw Error(errors.join('\n'))
    const missing = names.filter((name) => !items.some((item) => item.name === name))
    if (missing.length) throw Error('Not installed: ' + missing.join(', '))
  }
  if (check) {
    const queue = items.filter((item) => !item.skip && !item.error)
    async function worker() {
      while (!signal?.aborted) {
        const item = queue.shift()
        if (!item) return
        await checkLatest(item, signal)
      }
    }
    await Promise.all(Array.from({ length: Math.min(5, queue.length) }, worker))
  }
  for (const item of items) if (item.error) errors.push(`${item.manager} ${item.name} ${item.error}`)
  return { items, errors }
}

export function updateCommand(i: GlobalPackage) {
  if (
    !i.kind ||
    i.skip ||
    i.error ||
    !i.latest ||
    !packageName.test(i.name) ||
    classifyUpdate(i.current, i.latest) !== i.kind
  )
    throw Error('No eligible update')
  return [i.manager, i.manager === 'npm' ? 'install' : 'add', '-g', i.name + '@' + i.latest]
}

async function verifyInstalled(item: GlobalPackage, expected = item.latest, signal?: AbortSignal) {
  const installed = (await list(item.manager, signal)).find((pkg) => pkg.name === item.name)
  if (!installed) throw Error('Package no longer installed')
  if (installed.error || installed.skip) throw Error(installed.error || installed.skip)
  if (installed.current !== expected) throw Error(`Expected ${expected}, found ${installed.current}`)
}

export async function upgrade(items: GlobalPackage[], log: (message: string) => void, signal?: AbortSignal) {
  const failures: string[] = []
  for (const [index, item] of items.entries()) {
    if (signal?.aborted) break
    const label = item.manager + ' ' + item.name
    try {
      const args = updateCommand(item)
      log(`[${index + 1}/${items.length}] ${label}  ${item.current} → ${item.latest}`)
      await verifyInstalled(item, item.current, signal)
      if (signal?.aborted) break
      // Finish the active install and verify its result even if the user quits.
      await run(args, undefined, 180000)
      await verifyInstalled(item)
      log('✓ ' + label)
    } catch (e) {
      const message = '✗ ' + label + ' ' + String(e)
      failures.push(message)
      log(message)
    }
  }
  return failures
}
