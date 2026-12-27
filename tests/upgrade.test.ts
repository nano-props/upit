import { expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function runUpdate(scenario: string, ...args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'upit-update-'))
  try {
    const npm = join(dir, 'npm')
    const calls = join(dir, 'calls')
    writeFileSync(
      npm,
      `#!/bin/sh
echo "$@" >> "$PATH/calls"
case "$1" in
 list)
   version=1.0.0
   if [ -f "$PATH/changed" ]; then version=2.0.0; fi
   if [ -f "$PATH/done" ]; then version=1.1.0; fi
   alias=""
   case "$*" in *--long*) alias=',"name":"original"';; esac
   echo '{"dependencies":{"demo":{"version":"'"$version"'"},"alias":{"version":"1.0.0"'"$alias"'},"offline":{"version":"1.0.0"}}}'
   ;;
 view)
   if [ "$2" = offline@latest ]; then echo offline >&2; exit 1; fi
   if [ "$SCENARIO" = stale ]; then : > "$PATH/changed"; fi
   echo '"1.1.0"' ;;
 install)
   if [ "$SCENARIO" != noop ]; then : > "$PATH/done"; fi ;;
esac`,
    )
    chmodSync(npm, 0o755)
    const result = Bun.spawnSync([process.execPath, 'src/index.tsx', 'update', '-m', 'npm', '-y', ...args], {
      env: { ...process.env, PATH: dir, SCENARIO: scenario },
    })
    return {
      code: result.exitCode,
      output: result.stdout.toString() + result.stderr.toString(),
      calls: readFileSync(calls, 'utf8'),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const unixTest = test.skipIf(process.platform === 'win32')
unixTest('a missing name stops the entire request before any remote lookups', () => {
  const result = runUpdate('normal', 'demo', 'missing')
  expect(result.code).toBe(1)
  expect(result.output).toContain('Not installed: missing')
  expect(result.calls).not.toMatch(/view|install/)
})
unixTest('a named update ignores unrelated errors and skips npm aliases', () => {
  const result = runUpdate('normal', 'demo', 'alias')
  expect(result.code).toBe(0)
  expect(result.output).toContain('alias of original')
  expect(result.calls).not.toMatch(/offline|alias@/)
  expect(result.calls).toContain('install -g demo@1.1.0')
  expect(result.output).toContain('✓ npm demo')
})
unixTest('an out-of-date selection cannot downgrade the locally installed package', () => {
  const result = runUpdate('stale', 'demo')
  expect(result.code).toBe(1)
  expect(result.calls).not.toContain('install')
  expect(result.output).toContain('Expected 1.0.0, found 2.0.0')
})
unixTest('an install that exits zero without changing the version fails verification', () => {
  const result = runUpdate('noop', 'demo')
  expect(result.code).toBe(1)
  expect(result.output).toContain('Expected 1.1.0, found 1.0.0')
  expect(result.output).not.toContain('✓')
})
