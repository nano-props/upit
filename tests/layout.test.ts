import { expect, test } from 'bun:test'
import { managers } from '#/packages.ts'
import { shortcutRows, visibleRange } from '#/tui/layout.ts'
import type { GlobalPackage } from '#/packages.ts'

const items: GlobalPackage[] = managers.flatMap((manager, index) =>
  Array.from({ length: index + 2 }, (_, n) => ({ manager, name: String(n), current: '1.0.0' })),
)

for (const height of [1, 2]) {
  test(`scrolling reserves group headings and keeps the active package visible at row height ${height}`, () => {
    for (let lines = height + 1; lines <= 24; lines++) {
      for (let cursor = 0; cursor < items.length; cursor++) {
        const { start, end } = visibleRange(items, cursor, lines, height)
        const visible = items.slice(start, end)
        const headings = new Set(visible.map((item) => item.manager)).size
        expect(visible).toContain(items[cursor])
        expect(headings + height * visible.length).toBeLessThanOrEqual(lines)
      }
    }
  })
}

test('shortcut labels stay intact when the terminal narrows', () => {
  for (const width of [24, 30, 44, 66, 78]) {
    const rows = shortcutRows(width, true, true)
    expect(rows.flat().map(([key]) => key)).toEqual(['↑↓', 'space', 'a', 'enter', 'r', 'q'])
    for (const row of rows)
      expect(Bun.stringWidth(row.map((key) => key.join(' ')).join('  '))).toBeLessThanOrEqual(width)
  }
})
