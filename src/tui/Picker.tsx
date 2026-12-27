import { useState } from 'react'
import { Box, Text, useInput, useWindowSize } from 'ink'
import type { Item } from '#/core.ts'

const colors = { major: 'red', minor: 'yellow', patch: 'green' }

function PackageRow({
  item,
  active,
  selected,
  nameWidth,
  versionWidth,
  compact,
}: {
  item: Item
  active: boolean
  selected: boolean
  nameWidth: number
  versionWidth: number
  compact: boolean
}) {
  const color = item.kind ? colors[item.kind] : item.error ? 'red' : undefined
  const status =
    item.kind ?? (item.error ? 'error' : item.skip ? 'skipped' : item.current === item.latest ? 'current' : 'hold')
  const versions = (
    <Text wrap="truncate-end">
      <Text dimColor>{item.current.padEnd(compact ? 0 : versionWidth)}</Text>
      {item.kind ? ' → ' : compact ? '  ' : '   '}
      {(!compact || item.kind) && (
        <Text dimColor={!item.kind} color={color}>
          {(item.latest ?? '—').padEnd(compact ? 0 : versionWidth)}
        </Text>
      )}
      <Text color={color} dimColor={!item.kind && !item.error}>
        {compact && !item.kind ? '' : '  '}
        {status}
      </Text>
    </Text>
  )
  return (
    <Box flexDirection="column">
      <Box>
        <Text color="cyan">{active ? '❯ ' : '  '}</Text>
        <Text color={selected ? 'cyan' : undefined} dimColor={!selected}>
          {!item.kind ? '  ' : selected ? '● ' : '○ '}
        </Text>
        <Box width={nameWidth}>
          <Text bold={active} color={active ? 'cyan' : undefined} wrap="truncate-middle">
            {item.name}
          </Text>
        </Box>
        <Text dimColor>
          {'  '}
          {item.manager.padEnd(6)}
        </Text>
        {!compact && versions}
      </Box>
      {compact && <Box paddingLeft={4}>{versions}</Box>}
    </Box>
  )
}

export function Picker({
  items,
  onUpdate,
  notices,
}: {
  items: Item[]
  onUpdate: (items: Item[]) => void
  notices: number
}) {
  const [cursor, move] = useState(0)
  const eligible = items.filter((i) => i.kind)
  const [selected, setSelected] = useState(() => new Set(eligible.filter((i) => i.kind !== 'major')))
  const count = selected.size
  const { rows, columns } = useWindowSize()
  const width = Math.min(columns, 96) - 2
  const versionWidth = items.reduce((width, i) => Math.max(width, i.current.length, i.latest?.length ?? 0), 7)
  // Reserve the cursor, selection, manager, arrow and change label.
  const compact = width < Math.max(66, 24 + 2 * versionWidth + 18)
  const nameWidth = Math.max(1, compact ? width - 12 : width - 24 - 2 * versionWidth)
  const size = Math.max(1, Math.floor((rows - (columns < 46 ? 10 : 8) - notices) / (compact ? 2 : 1)))
  const start = Math.max(0, cursor - size + 1)
  useInput((input, key) => {
    if (key.upArrow || input === 'k') move((n) => (n + items.length - 1) % items.length)
    if (key.downArrow || input === 'j') move((n) => (n + 1) % items.length)
    const current = items[cursor]
    if (input === ' ' && current.kind)
      setSelected((prev) => {
        const next = new Set(prev)
        if (!next.delete(current)) next.add(current)
        return next
      })
    if (input === 'a') setSelected((prev) => new Set(prev.size === eligible.length ? [] : eligible))
    if (key.return && count) onUpdate(eligible.filter((item) => selected.has(item)))
  })
  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Text bold>
          {eligible.length
            ? `${count}/${eligible.length} selected`
            : items.some((i) => i.error)
              ? 'Scan incomplete'
              : 'No updates available'}
        </Text>
        {items.length > size && (
          <Text dimColor>
            {start + 1}–{Math.min(start + size, items.length)} of {items.length}
          </Text>
        )}
      </Box>
      {!compact && (
        <Text dimColor>
          {'    Package'.padEnd(nameWidth + 6)}
          {'Via'.padEnd(6)}
          {'Current'.padEnd(versionWidth + 3)}
          {'Latest'.padEnd(versionWidth + 2)}
          Status
        </Text>
      )}
      <Text dimColor>{'─'.repeat(Math.max(0, width))}</Text>
      {items.slice(start, start + size).map((item, j) => (
        <PackageRow
          key={start + j}
          item={item}
          active={start + j === cursor}
          selected={selected.has(item)}
          nameWidth={nameWidth}
          versionWidth={versionWidth}
          compact={compact}
        />
      ))}
    </Box>
  )
}
