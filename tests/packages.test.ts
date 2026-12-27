import { test, expect } from 'bun:test'
import { classifyUpdate, updateCommand, managers } from '#/packages.ts'

test('classifies stable updates and never downgrades', () => {
  expect(classifyUpdate('1.0.0', '2.0.0')).toBe('major')
  expect(classifyUpdate('1.0.0', '1.10.0')).toBe('minor')
  expect(classifyUpdate('1.0.0', '1.0.1')).toBe('patch')
  for (const v of ['1.0.0', '0.9.0', '2.0.0-beta.1']) expect(classifyUpdate('1.0.0', v)).toBeUndefined()
  expect(() => classifyUpdate('1.0.0', 'unknown')).toThrow()
})
for (const manager of managers)
  test(manager + ' pins the reviewed version and rejects skipped packages', () => {
    const row = {
      manager,
      name: '@scope/demo',
      current: '1.0.0',
      latest: '1.0.1',
      kind: 'patch',
    } as const
    expect(updateCommand(row)).toEqual([manager, manager === 'npm' ? 'install' : 'add', '-g', '@scope/demo@1.0.1'])
    expect(() => updateCommand({ ...row, skip: 'linked' })).toThrow()
    expect(() => updateCommand({ ...row, latest: '0.9.0' })).toThrow()
    expect(() => updateCommand({ ...row, name: '--help' })).toThrow()
    expect(() => updateCommand({ ...row, kind: 'major' })).toThrow()
  })
