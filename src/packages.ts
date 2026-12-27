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
  const skip = linked
    ? 'linked or custom source'
    : !packageName.test(name) || !semver.valid(current)
      ? 'unsupported'
      : semver.prerelease(current)
        ? 'prerelease'
        : ['npm', 'pnpm', 'bun', 'corepack'].includes(name)
          ? 'package manager'
          : undefined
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
  const data: Listing | Listing[] = JSON.parse(await run([manager, 'list', '-g', '--depth=0', '--json'], signal))
  const roots = Array.isArray(data) ? data : [data]
  return roots.flatMap((root) =>
    Object.entries(root.dependencies ?? {}).map(([name, dep]) => {
      const custom = Boolean(
        dep.link ||
        dep.isLink ||
        (dep.from && dep.from !== name) ||
        (dep.name && dep.name !== name) ||
        /^(file:|git|link:)/.test(dep.resolved ?? ''),
      )
      return describePackage(manager, name, typeof dep.version === 'string' ? dep.version : 'unknown', custom)
    }),
  )
}

export async function scan(
  selected: readonly PackageManager[],
  check = true,
  signal?: AbortSignal,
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
  const items = groups.flat()
  if (check) {
    const queue = items.filter((i) => !i.skip && !i.error)
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        for (let i = queue.shift(); i && !signal?.aborted; i = queue.shift()) {
          try {
            const latest = JSON.parse(
              await run(
                [i.manager, i.manager === 'bun' ? 'info' : 'view', i.name + '@latest', 'version', '--json'],
                signal,
              ),
            )
            i.kind = classifyUpdate(i.current, latest)
            i.latest = latest
          } catch (e) {
            i.error = String(e)
          }
        }
      }),
    )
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

export async function upgrade(items: GlobalPackage[], log: (message: string) => void, signal?: AbortSignal) {
  const failures: string[] = []
  for (const i of items) {
    // Let an active install finish before stopping the queue.
    if (signal?.aborted) break
    const args = updateCommand(i)
    log('$ ' + args.join(' '))
    try {
      await run(args, undefined, 180000)
      log('✓ ' + i.name)
    } catch (e) {
      const message = '✗ ' + i.manager + ' ' + i.name + ' ' + String(e)
      failures.push(message)
      log(message)
    }
  }
  return failures
}
