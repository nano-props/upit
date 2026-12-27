import { expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.skipIf(process.platform === 'win32')(
  'TUI stays open after updates, current packages and errors until quit',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'upit-cli-tui-'))
    const npm = join(dir, 'npm')
    const state = join(dir, 'state')
    await Bun.write(
      npm,
      `#!/bin/sh
case "$1" in
 list)
 if [ -f "$STATE" ]; then
   if [ -s "$STATE" ]; then echo unavailable >&2; exit 1; fi
   echo '{"dependencies":{"demo":{"version":"1.1.0"}}}'
 else
   echo '{"dependencies":{"other":{"version":"1.1.0"},"npm":{"version":"11.0.0"},"demo":{"version":"1.0.0"}}}'
 fi ;;
 view) echo '"1.1.0"' ;;
 install) [ "$3" = demo@1.1.0 ] || exit 1; : > "$STATE" ;;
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
      const frame = await waitFor('skipped')
      expect(frame).toContain('1/1 selected')
      expect(frame).toContain('npm (3)')
      expect(frame).toContain('current')
      expect(frame.indexOf('demo')).toBeLessThan(frame.indexOf('other'))
      const header = frame.split('\n').find((line) => line.includes('Current'))!
      const row = frame.split('\n').find((line) => line.includes('demo'))!
      for (const [label, value] of [
        ['Package', 'demo'],
        ['Current', '1.0.0'],
        ['Latest', '1.1.0'],
        ['Status', 'minor'],
      ]) {
        expect(row.indexOf(value)).toBe(header.indexOf(label))
      }
      child.terminal!.write('\x1b[F')
      await waitFor('Skipped · package manager')
      child.terminal!.write('\x1b[H')
      await waitFor('1/1 selected')
      child.terminal!.write('a')
      await waitFor('0/1 selected')
      child.terminal!.write('a')
      await waitFor('1/1 selected')
      child.terminal!.write('\r')
      expect(await waitFor('No updates available')).toContain('demo')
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

for (const early of [false, true]) {
  test.skipIf(process.platform === 'win32')(
    `failed TUI install returns 1 when quitting ${early ? 'during' : 'after'} the install`,
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'upit-cli-exit-'))
      const npm = join(dir, 'npm')
      await Bun.write(
        npm,
        `#!/bin/sh
case "$1" in
 list) echo '{"dependencies":{"demo":{"version":"1.0.0"}}}' ;;
 view) echo '"1.1.0"' ;;
 install) : > "$PATH/started"; while [ ! -f "$PATH/finish" ]; do /bin/sleep 0.02; done; echo install-failed >&2; exit 1 ;;
esac`,
      )
      chmodSync(npm, 0o755)
      let output = ''
      const child = Bun.spawn([process.execPath, 'src/index.tsx'], {
        env: { ...process.env, PATH: dir, TERM: 'xterm-256color', CI: 'false' },
        terminal: {
          cols: 90,
          rows: 24,
          data(_, data) {
            output += Buffer.from(data).toString()
          },
        },
      })
      async function waitFor(text: string) {
        for (let i = 0; i < 200 && !output.includes(text); i++) await Bun.sleep(10)
        expect(output).toContain(text)
      }
      try {
        await waitFor('1/1 selected')
        child.terminal!.write('\r')
        for (let i = 0; i < 200 && !(await Bun.file(join(dir, 'started')).exists()); i++) await Bun.sleep(10)
        expect(await Bun.file(join(dir, 'started')).exists()).toBe(true)
        if (early) {
          child.terminal!.write('q')
          await waitFor('Finishing current')
        }
        await Bun.write(join(dir, 'finish'), 'ok')
        if (!early) {
          await waitFor('1 failed')
          child.terminal!.write('q')
        }
        expect(await child.exited).toBe(1)
        await waitFor('install-failed')
      } finally {
        await Bun.write(join(dir, 'finish'), 'ok')
        child.kill()
        child.terminal?.close()
        rmSync(dir, { recursive: true, force: true })
      }
    },
    10000,
  )
}
