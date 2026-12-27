import { expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.skipIf(process.platform === 'win32')(
  'TUI stays open after updates, empty scans and errors until quit',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'upit-tui-'))
    const npm = join(dir, 'npm')
    const state = join(dir, 'state')
    await Bun.write(
      npm,
      `#!/bin/sh
case "$1" in
 list)
 if [ -f "$STATE" ]; then
   if [ -s "$STATE" ]; then echo unavailable >&2; exit 1; fi
   echo '{}'
 else
   echo '{"dependencies":{"demo":{"version":"1.0.0"}}}'
 fi ;;
 view) echo '"1.1.0"' ;;
 install) : > "$STATE" ;;
esac`,
    )
    chmodSync(npm, 0o755)
    let output = ''
    const child = Bun.spawn([process.execPath, 'src/index.tsx'], {
      env: {
        ...process.env,
        PATH: dir,
        STATE: state,
        TERM: 'xterm-256color',
        CI: 'false',
      },
      terminal: {
        cols: 90,
        rows: 24,
        data(_, data) {
          output += Buffer.from(data).toString()
        },
      },
    })
    async function waitFor(text: string) {
      for (let i = 0; i < 150 && !output.includes(text); i++) await Bun.sleep(10)
      expect(output).toContain(text)
      expect(child.exitCode).toBeNull()
      const frame = Bun.stripANSI(output)
      output = ''
      return frame
    }
    try {
      const frame = await waitFor('minor')
      expect(frame).toContain('1/1 selected')
      const header = frame.split('\n').find((line) => line.includes('Current'))!
      const row = frame.split('\n').find((line) => line.includes('demo'))!
      for (const [label, value] of [
        ['Package', 'demo'],
        ['Via', 'npm'],
        ['Current', '1.0.0'],
        ['Latest', '1.1.0'],
        ['Type', 'minor'],
      ]) {
        expect(row.indexOf(value)).toBe(header.indexOf(label))
      }
      child.terminal!.write('\r')
      await waitFor('No updates available')
      await Bun.write(state, 'fail')
      child.terminal!.write('r')
      await waitFor('unavailable')
      child.terminal!.write('q')
      expect(await child.exited).toBe(0)
    } finally {
      child.kill()
      child.terminal?.close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
  10000,
)
