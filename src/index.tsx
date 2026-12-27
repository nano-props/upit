import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline/promises'
import { render } from 'ink'
import { managers, scan, upgrade, updateCommand } from '#/packages.ts'
import { App } from '#/tui/App.tsx'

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
  })
  if (v.help)
    return console.log(`upit-cli                         Interactive picker (check when piped)
upit-cli list | check            Show installed packages or available updates
upit-cli update --all | --safe   Include all updates or skip major versions
upit-cli update <packages...>    Update matching names across selected managers

-m, --manager npm,pnpm,bun       Restrict managers
    --json                       Machine-readable list or check
    --dry-run                    Preview update commands
-y, --yes                        Update without confirmation`)
  const tty = process.stdin.isTTY && process.stdout.isTTY
  const mode = action ?? (tty && !v.json ? 'pick' : 'check')
  if (!['check', 'list', 'update', 'pick'].includes(mode)) throw Error('Unknown command. See upit-cli --help')
  if (mode === 'update') {
    if (v.json || Number(!!v.safe) + Number(!!v.all) + Number(!!names.length) !== 1)
      throw Error('Choose --all, --safe or package names. JSON is for list/check only.')
  } else if (names.length || v.safe || v.all || v.yes || v['dry-run'])
    throw Error('Use upit-cli update for upgrade options')
  if (mode === 'pick' && (!tty || v.json)) throw Error('Interactive mode requires an interactive terminal')
  const requested = v.manager?.split(',').map((name) => name.trim())
  const selected = managers.filter((manager) => (!requested || requested.includes(manager)) && Bun.which(manager))
  const unavailable = requested?.find((name) => !selected.some((manager) => manager === name))
  if (unavailable !== undefined) throw Error('Unknown or unavailable package manager: ' + (unavailable || '(empty)'))
  if (!selected.length && mode !== 'pick') throw Error('No supported package managers found on PATH')
  if (mode === 'pick') {
    const app = render(<App managers={selected} />, { exitOnCtrlC: false })
    const result = await app.waitUntilExit()
    if (typeof result === 'string' && result) console.error(result)
    return
  }
  if (tty && !v.json) console.error('↑ upit-cli   Scanning ' + selected.join(', ') + '…')
  const report = await scan(selected, { check: mode !== 'list', names })
  if (report.errors.length) process.exitCode = 1
  if (v.json) return console.log(JSON.stringify(report, null, 2))
  report.errors.forEach((e) => console.error(e))
  if (mode === 'list') {
    for (const i of report.items) console.log([i.manager, i.name, i.current, i.skip].filter(Boolean).join(' '))
    return
  }
  if (names.length) {
    for (const item of report.items) {
      if (item.kind || item.error) continue
      const reason = item.skip
        ? 'Skipped: ' + item.skip
        : item.current === item.latest
          ? 'Already up to date'
          : 'No stable upgrade'
      console.log(item.manager, item.name, reason)
    }
    if (report.errors.length) return
  }
  const rows = report.items.filter((item) => item.kind && (!v.safe || item.kind !== 'major'))
  if (!rows.length) {
    if (!names.length) console.log(report.errors.length ? 'Scan incomplete.' : 'No matching updates found.')
    return
  }
  for (const i of rows) console.log(i.manager, i.name, i.current, '→', i.latest, i.kind)
  if (mode === 'check') return
  if (v['dry-run']) return rows.forEach((i) => console.log(updateCommand(i).join(' ')))
  if (!v.yes) {
    if (!tty) throw Error('Use -y for unattended updates')
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    })
    try {
      if (!/^y(es)?$/i.test(await rl.question('Update ' + rows.length + ' packages? [y/N] '))) return
    } finally {
      rl.close()
    }
  }
  const failures = await upgrade(rows, console.log)
  if (failures.length) process.exitCode = 1
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
