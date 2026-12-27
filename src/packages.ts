import semver from 'semver'
import { basename, dirname, join } from 'node:path'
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
  signal?.throwIfAborted()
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
  path?: string
  version?: string
  name?: string
  from?: string
  resolved?: string
  link?: boolean
  isLink?: boolean
}
type Listing = { path?: string; dependencies?: Record<string, Dependency> }

const packageName = /^(@[\w.-]+\/)?[\w][\w.-]*$/

function describePackage(manager: PackageManager, name: string, current: string, linked: boolean): GlobalPackage {
  let skip: string | undefined
  if (linked) skip = 'linked or custom source'
  else if (!packageName.test(name) || !semver.valid(current)) skip = 'unsupported'
  else if (semver.prerelease(current)) skip = 'prerelease'
  else if (['npm', 'pnpm', 'bun', 'corepack'].includes(name)) skip = 'package manager'
  return { manager, name, current, skip }
}

async function bunDirectory(signal?: AbortSignal) {
  const [header] = (await run(['bun', 'pm', 'ls', '-g'], signal)).split(/\r?\n/)
  const dir = header.match(/^(.*) node_modules\b/)?.[1]
  if (!dir) throw Error('Unknown bun pm ls output')
  return header.endsWith('(0 installed)') ? undefined : dir
}

async function readBunPackage(dir: string, name: string, spec: unknown): Promise<GlobalPackage> {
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
}

async function listBun(dir: string | undefined, target?: string) {
  if (!dir) return []
  const { dependencies = {} } = await Bun.file(join(dir, 'package.json')).json()
  if (target)
    return Object.hasOwn(dependencies, target) ? [await readBunPackage(dir, target, dependencies[target])] : []
  return Promise.all(Object.entries(dependencies).map(([name, spec]) => readBunPackage(dir, name, spec)))
}

// pnpm links registry packages too. Inspect the owning project, not the symlink target.
async function pnpmSource(root: Listing, name: string, dep: Dependency) {
  let dir = root.path
  if (dep.path) {
    const modules = dirname(name.startsWith('@') ? dirname(dep.path) : dep.path)
    if (basename(modules) === 'node_modules') dir = dirname(modules)
  }
  if (!dir) throw Error('Missing pnpm installation path')
  const manifest = await Bun.file(join(dir, 'package.json')).json()
  const spec = manifest.dependencies?.[name]
  if (typeof spec !== 'string') throw Error('Missing pnpm dependency declaration')
  return spec
}

async function list(manager: PackageManager, signal?: AbortSignal, target?: string): Promise<GlobalPackage[]> {
  if (manager === 'bun') return listBun(await bunDirectory(signal), target)
  const args = [manager, 'list', '-g', '--depth=0', '--json']
  if (manager === 'npm') args.push('--long')
  if (target) args.push(target)
  const data: Listing | Listing[] = JSON.parse(await run(args, signal))
  const roots = Array.isArray(data) ? data : [data]
  return Promise.all(
    roots.flatMap((root) =>
      Object.entries(root.dependencies ?? {}).map(([name, dep]) => readDependency(manager, root, name, dep)),
    ),
  )
}

async function readDependency(
  manager: PackageManager,
  root: Listing,
  name: string,
  dep: Dependency,
): Promise<GlobalPackage> {
  const current = typeof dep.version === 'string' ? dep.version : 'unknown'
  const alias = dep.name || dep.from
  if (alias && alias !== name) return { manager, name, current, skip: 'alias of ' + alias }
  if (dep.link || dep.isLink || /^(file:|git|link:)/.test(dep.resolved ?? ''))
    return describePackage(manager, name, current, true)
  const item = describePackage(manager, name, current, false)
  if (manager !== 'pnpm' || item.skip) return item
  try {
    const source = await pnpmSource(root, name, dep)
    if (!semver.validRange(source)) item.skip = 'linked or custom source'
  } catch (error) {
    item.error = 'Cannot verify pnpm source: ' + String(error)
  }
  return item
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

function verifyInstalled(installed: GlobalPackage | undefined, expected: string | undefined) {
  if (!installed) throw Error('Package no longer installed')
  if (installed.error || installed.skip) throw Error(installed.error || installed.skip)
  if (installed.current !== expected) throw Error(`Expected ${expected}, found ${installed.current}`)
}

export async function upgrade(items: GlobalPackage[], log: (message: string) => void, signal?: AbortSignal) {
  const failures: string[] = []
  // Only reuse Bun's directory for this batch. Always re-read the manifest and version.
  let bunDir: string | undefined
  async function installed(item: GlobalPackage, signal?: AbortSignal) {
    if (item.manager === 'bun') {
      bunDir ??= await bunDirectory(signal)
      return (await listBun(bunDir, item.name))[0]
    }
    return (await list(item.manager, signal, item.name)).find((pkg) => pkg.name === item.name)
  }
  for (const [index, item] of items.entries()) {
    if (signal?.aborted) break
    const label = item.manager + ' ' + item.name
    try {
      const args = updateCommand(item)
      log(`[${index + 1}/${items.length}] ${label}  ${item.current} → ${item.latest}`)
      verifyInstalled(await installed(item, signal), item.current)
      if (signal?.aborted) break
      // Finish the active install and verify its result even if the user quits.
      await run(args, undefined, 180000)
      verifyInstalled(await installed(item), item.latest)
      log('✓ ' + label)
    } catch (e) {
      if (signal?.aborted && e === signal.reason) break
      const message = '✗ ' + label + ' ' + String(e)
      failures.push(message)
      log(message)
    }
  }
  return failures
}
