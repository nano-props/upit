import { test, expect } from 'bun:test'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('dry-run filters major updates, skips linked packages and never installs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'upit-cli-'))
  try {
    await Bun.write(
      join(dir, 'npm'),
      `#!/bin/sh
case "$1" in
 list) echo '{"dependencies":{"abc":{"version":"1.0.0"},"xyz":{"version":"0.9.0"},"linked":{"version":"1.0.0","link":true}}}' ;;
 view) echo '"1.2.0"' ;;
 *) echo touched > "$MARKER"; exit 2 ;;
esac`,
    )
    chmodSync(join(dir, 'npm'), 0o755)
    const marker = join(dir, 'marker')
    const run = (...args: string[]) =>
      Bun.spawnSync([process.execPath, 'src/index.tsx', 'update', '-m', 'npm', ...args], {
        env: { ...process.env, PATH: dir, MARKER: marker },
      })
    const safe = run('--safe', '--dry-run')
    expect(safe.exitCode).toBe(0)
    expect(safe.stdout.toString()).toContain('npm install -g abc@1.2.0')
    expect(safe.stdout.toString()).not.toContain('xyz')
    const all = run('--all', '--dry-run')
    expect(all.stdout.toString()).toContain('xyz@1.2.0')
    expect(all.stdout.toString()).not.toContain('linked')
    expect(run('--all').exitCode).toBe(1)
    expect(await Bun.file(marker).exists()).toBe(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test.skipIf(process.platform === 'win32')(
  'a broken Bun package keeps working packages visible and is never queried',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'upit-cli-bun-'))
    try {
      await Bun.write(
        join(dir, 'bun'),
        `#!/bin/sh
case "$1" in
 pm) echo "$PATH node_modules (2 installed)" ;;
 info) echo "$2" >> "$PATH/lookups"; echo '"1.1.0"' ;;
 *) exit 9 ;;
esac`,
      )
      chmodSync(join(dir, 'bun'), 0o755)
      await Bun.write(join(dir, 'package.json'), JSON.stringify({ dependencies: { broken: '1.0.0', demo: '1.0.0' } }))
      await Bun.write(join(dir, 'node_modules/demo/package.json'), JSON.stringify({ name: 'demo', version: '1.0.0' }))
      const result = Bun.spawnSync([process.execPath, 'src/index.tsx', 'check', '--json', '-m', 'bun'], {
        env: { ...process.env, PATH: dir },
      })
      expect(result.exitCode).toBe(1)
      const report = JSON.parse(result.stdout.toString())
      expect(report.items).toHaveLength(2)
      expect(report.errors).toHaveLength(1)
      expect(report.errors[0]).toContain('bun broken')
      expect(report.items[1].kind).toBe('minor')
      expect(await Bun.file(join(dir, 'lookups')).text()).toBe('demo@latest\n')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)
