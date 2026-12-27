import { expect, test } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function runUpdate(scenario: string, ...args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'upit-cli-update-'))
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
  expect(
    result.calls
      .split('\n')
      .filter((line) => line.startsWith('list '))
      .map((line) => line.endsWith(' demo')),
  ).toEqual([false, true, true])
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

unixTest('pnpm checks the owning manifest for scoped links, file sources and registry installs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upit-cli-pnpm-'))
  try {
    const dependencies: Record<string, { version: string; path: string }> = {}
    for (const [name, spec] of Object.entries({
      '@scope/demo': 'link:../demo',
      local: 'file:../local',
      normal: '^1.0.0',
      unknown: null,
    })) {
      const owner = join(dir, name)
      dependencies[name] = { version: '1.0.0', path: join(owner, 'node_modules', name) }
      if (spec) {
        mkdirSync(owner, { recursive: true })
        writeFileSync(join(owner, 'package.json'), JSON.stringify({ dependencies: { [name]: spec } }))
      }
    }
    const pnpm = join(dir, 'pnpm')
    writeFileSync(
      pnpm,
      `#!/bin/sh
case "$1" in
 list) echo '${JSON.stringify([{ path: dir, dependencies }])}' ;;
 view) echo "$2" >> "$PATH/lookups"; echo '"1.1.0"' ;;
 *) exit 2 ;;
esac`,
    )
    chmodSync(pnpm, 0o755)
    const result = Bun.spawnSync([process.execPath, 'src/index.tsx', 'check', '--json'], {
      env: { ...process.env, PATH: dir },
    })
    expect(result.exitCode).toBe(1)
    const { items, errors } = JSON.parse(result.stdout.toString())
    expect(items[0].skip).toContain('linked')
    expect(items[1].skip).toContain('custom')
    expect(items[2].kind).toBe('minor')
    expect(errors[0]).toContain('Cannot verify pnpm source')
    expect(readFileSync(join(dir, 'lookups'), 'utf8')).toBe('normal@latest\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

unixTest('Bun resolves its global directory once per batch and verifies fresh package versions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upit-cli-bun-batch-'))
  try {
    const dependencies = { one: '1.0.0', two: '1.0.0' }
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies }))
    for (const [name, version] of Object.entries(dependencies)) {
      const path = join(dir, 'node_modules', name)
      mkdirSync(path, { recursive: true })
      writeFileSync(join(path, 'package.json'), JSON.stringify({ name, version }))
    }
    const bun = join(dir, 'bun')
    writeFileSync(
      bun,
      `#!/bin/sh
case "$1" in
 pm) echo list >> "$PATH/calls"; echo "$PATH node_modules (2 installed)" ;;
 info) echo '"1.1.0"' ;;
 add) name="\${3%@*}"; echo '{"name":"'"$name"'","version":"1.1.0"}' > "$PATH/node_modules/$name/package.json" ;;
esac`,
    )
    chmodSync(bun, 0o755)
    const result = Bun.spawnSync([process.execPath, 'src/index.tsx', 'update', '-m', 'bun', '--safe', '-y'], {
      env: { ...process.env, PATH: dir },
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout.toString()).toContain('✓ bun two')
    expect(readFileSync(join(dir, 'calls'), 'utf8')).toBe('list\nlist\n')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
