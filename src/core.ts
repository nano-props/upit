import semver from 'semver';
import { join } from 'node:path';
import { lstat } from 'node:fs/promises';

export const managers = ['npm', 'pnpm', 'bun'] as const;
export type Manager = (typeof managers)[number];
export type Item = {
  manager: Manager;
  name: string;
  current: string;
  latest?: string;
  kind?: 'major' | 'minor' | 'patch';
  skip?: string;
  error?: string;
};
export type Report = { items: Item[]; errors: string[] };

async function run(args: string[], timeout = 30000, signal?: AbortSignal) {
  const p = Bun.spawn(args, {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: 'ignore',
    timeout,
    signal,
    env: { ...process.env, NO_COLOR: '1', npm_config_update_notifier: 'false' },
  });
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ]);
  if (code !== 0)
    throw Error(
      err.trim().slice(-500) ||
        out.trim().slice(-500) ||
        'Command failed or timed out',
    );
  return out.trim();
}

export function classify(current: string, latest: string) {
  if (!semver.valid(latest)) throw Error('Invalid latest version');
  if (!semver.gt(latest, current) || semver.prerelease(latest)) return;
  return semver.diff(current, latest) as Item['kind'];
}

function item(
  manager: Manager,
  name: string,
  current: string,
  linked: boolean,
): Item {
  const skip = linked
    ? 'linked or custom source'
    : !/^(@[\w.-]+\/)?[\w][\w.-]*$/.test(name) || !semver.valid(current)
      ? 'unsupported'
      : semver.prerelease(current)
        ? 'prerelease'
        : ['npm', 'pnpm', 'bun', 'corepack'].includes(name)
          ? 'package manager'
          : undefined;
  return { manager, name, current, skip };
}

async function list(manager: Manager, signal?: AbortSignal): Promise<Item[]> {
  if (manager === 'bun') {
    const header = (await run(['bun', 'pm', 'ls', '-g'], 30000, signal)).split(
      '\n',
    )[0];
    const dir = header.match(/^(.*) node_modules\b/)?.[1];
    if (!dir) throw Error('Unknown bun pm ls output');
    if (header.endsWith('(0 installed)')) return [];
    const manifest = await Bun.file(join(dir, 'package.json')).json();
    return Promise.all(
      Object.entries(manifest.dependencies ?? {}).map(async ([name, spec]) => {
        const path = join(dir, 'node_modules', name);
        const linked =
          (await lstat(path)).isSymbolicLink() ||
          !semver.validRange(String(spec));
        const pkg = await Bun.file(join(path, 'package.json')).json();
        return item(manager, name, pkg.version, linked || pkg.name !== name);
      }),
    );
  }
  const data = JSON.parse(
    await run([manager, 'list', '-g', '--depth=0', '--json'], 30000, signal),
  );
  return (Array.isArray(data) ? data : [data]).flatMap((root) =>
    Object.entries<any>(root.dependencies ?? {}).map(([name, d]) =>
      item(
        manager,
        name,
        d.version ?? 'unknown',
        !!d.link ||
          !!d.isLink ||
          !!(d.from && d.from !== name) ||
          !!(d.name && d.name !== name) ||
          /^(file:|git|link:)/.test(d.resolved ?? ''),
      ),
    ),
  );
}

export async function scan(
  selected: readonly Manager[],
  check = true,
  signal?: AbortSignal,
): Promise<Report> {
  const errors: string[] = [];
  const groups = await Promise.all(
    selected.map(async (m) => {
      try {
        return await list(m, signal);
      } catch (e) {
        errors.push(m + ' ' + String(e));
        return [];
      }
    }),
  );
  const items = groups.flat();
  if (check) {
    const queue = items.filter((i) => !i.skip);
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        for (let i = queue.shift(); i && !signal?.aborted; i = queue.shift()) {
          try {
            const latest = JSON.parse(
              await run(
                [
                  i.manager,
                  i.manager === 'bun' ? 'info' : 'view',
                  i.name + '@latest',
                  'version',
                  '--json',
                ],
                30000,
                signal,
              ),
            );
            i.kind = classify(i.current, latest);
            i.latest = latest;
          } catch (e) {
            i.error = String(e);
            errors.push(i.manager + ' ' + i.name + ' ' + i.error);
          }
        }
      }),
    );
  }
  return { items, errors };
}

export function command(i: Item) {
  if (!i.kind || i.skip || i.error || !i.latest || !semver.valid(i.latest))
    throw Error('No eligible update');
  return [
    i.manager,
    i.manager === 'npm' ? 'install' : 'add',
    '-g',
    i.name + '@' + i.latest,
  ];
}

export async function upgrade(
  items: Item[],
  log: (message: string) => void,
  signal?: AbortSignal,
) {
  const failures: string[] = [];
  for (const i of items) {
    // Let an active install finish before stopping the queue.
    if (signal?.aborted) break;
    const args = command(i);
    log('$ ' + args.join(' '));
    try {
      await run(args, 180000);
      log('✓ ' + i.name);
    } catch (e) {
      const message = '✗ ' + i.manager + ' ' + i.name + ' ' + String(e);
      failures.push(message);
      log(message);
    }
  }
  return failures;
}
