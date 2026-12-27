import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { render } from 'ink';
import { managers, scan, upgrade, command } from '#/core.ts';
import type { Manager } from '#/core.ts';
import { App } from '#/tui/App.tsx';

async function main() {
  const {
    values: v,
    positionals: [action, ...names],
  } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      manager: { type: 'string', short: 'm' },
      json: { type: 'boolean' },
      all: { type: 'boolean' },
      safe: { type: 'boolean' },
      yes: { type: 'boolean', short: 'y' },
      'dry-run': { type: 'boolean' },
    },
  });
  if (v.help)
    return console.log(`upit                         Interactive picker (check when piped)
upit list | check            Show installed packages or available updates
upit update --all | --safe   Include all updates or skip major versions
upit update <packages...>    Update matching names across selected managers

-m, --manager npm,pnpm,bun   Restrict managers
    --json                   Machine-readable list or check
    --dry-run                Preview update commands
-y, --yes                    Update without confirmation`);
  const tty = process.stdin.isTTY && process.stdout.isTTY;
  const mode = action ?? (tty && !v.json ? 'pick' : 'check');
  if (!['check', 'list', 'update', 'pick'].includes(mode))
    throw Error('Unknown command. See upit --help');
  if (mode === 'update') {
    if (
      v.json ||
      Number(!!v.safe) + Number(!!v.all) + Number(!!names.length) !== 1
    )
      throw Error(
        'Choose --all, --safe or package names. JSON is for list/check only.',
      );
  } else if (names.length || v.safe || v.all || v.yes || v['dry-run'])
    throw Error('Use upit update for upgrade options');
  if (mode === 'pick' && (!tty || v.json))
    throw Error('Picker requires an interactive terminal');
  const selected =
    v.manager === undefined
      ? managers.filter((m) => Bun.which(m))
      : (Array.from(new Set(v.manager.split(','))) as Manager[]);
  if (
    (!selected.length && mode !== 'pick') ||
    selected.some((m) => !managers.includes(m) || !Bun.which(m))
  )
    throw Error('Unknown or unavailable package manager');
  if (mode === 'pick') {
    const app = render(<App managers={selected} />, { exitOnCtrlC: false });
    await app.waitUntilExit();
    return;
  }
  if (tty && !v.json)
    console.error('↑ upit   Scanning ' + selected.join(', ') + '…');
  const report = await scan(selected, mode !== 'list');
  if (report.errors.length) process.exitCode = 1;
  if (v.json) return console.log(JSON.stringify(report, null, 2));
  report.errors.forEach((e) => console.error(e));
  if (mode === 'list') {
    for (const i of report.items)
      console.log(i.manager, i.name, i.current, i.skip ?? '');
    return;
  }
  const rows = report.items.filter(
    (i) =>
      i.kind &&
      (!v.safe || i.kind !== 'major') &&
      (!names.length || names.includes(i.name)),
  );
  if (!rows.length) return console.log('No matching updates found.');
  for (const i of rows)
    console.log(i.manager, i.name, i.current, '→', i.latest, i.kind);
  if (mode === 'check') return;
  if (v['dry-run'])
    return rows.forEach((i) => console.log(command(i).join(' ')));
  if (!v.yes) {
    if (!tty) throw Error('Use -y for unattended updates');
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      if (
        !/^y(es)?$/i.test(
          await rl.question('Update ' + rows.length + ' packages? [y/N] '),
        )
      )
        return;
    } finally {
      rl.close();
    }
  }
  const failures = await upgrade(rows, console.log);
  if (failures.length) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
