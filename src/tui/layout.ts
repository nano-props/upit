import type { GlobalPackage } from '#/packages.ts'

export function contentWidth(columns: number) {
  return Math.max(1, Math.min(columns, 96) - 2)
}

export function visibleRange(items: GlobalPackage[], cursor: number, lines: number, rowHeight: number) {
  let start = cursor
  let end = cursor + 1
  // Reserve a heading even when the viewport starts halfway through a group.
  let remaining = lines - rowHeight - 1
  const cost = (i: number) => rowHeight + Number(items[i].manager !== items[i - 1].manager)
  while (start > 0 && remaining >= cost(start)) {
    remaining -= cost(start)
    start--
  }
  while (end < items.length && remaining >= cost(end)) {
    remaining -= cost(end)
    end++
  }
  return { start, end }
}

// Use the same rows for drawing shortcuts and reserving space for them.
export function shortcutRows(width: number, hasItems: boolean, hasUpdates: boolean, multipleErrors = false) {
  const keys: [string, string][] = []
  if (hasItems) keys.push(['↑↓', 'move'])
  if (hasUpdates) keys.push(['space', 'toggle'], ['a', 'all'], ['enter', 'update'])
  if (multipleErrors) keys.push(['e', 'next error'])
  keys.push(['r', 'refresh'], ['q', 'quit'])
  const rows: (typeof keys)[] = [[]]
  let used = 0
  for (const shortcut of keys) {
    const length = Bun.stringWidth(shortcut.join(' '))
    if (used && used + 2 + length > width) {
      rows.push([])
      used = 0
    }
    rows[rows.length - 1].push(shortcut)
    used += length + (used ? 2 : 0)
  }
  return rows
}
