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
  const color = item.kind && colors[item.kind]
  const versions = (
    <Text wrap="truncate-end">
      <Text dimColor>{item.current.padEnd(compact ? 0 : versionWidth)}</Text>
      {' → '}
      <Text color={color}>{item.latest?.padEnd(compact ? 0 : versionWidth)}</Text>
      <Text color={color}>
        {'  '}
        {item.kind}
      </Text>
    </Text>
  )
  return (
    <Box flexDirection="column">
      <Box>
        <Text color="cyan">{active ? '❯ ' : '  '}</Text>
        <Text color={selected ? 'cyan' : undefined} dimColor={!selected}>
          {selected ? '● ' : '○ '}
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
  const [selected, setSelected] = useState(() => items.map((i) => i.kind !== 'major'))
  const count = selected.filter(Boolean).length
  const { rows, columns } = useWindowSize()
  const width = Math.min(columns, 96) - 2
  const versionWidth = items.reduce((width, i) => Math.max(width, i.current.length, i.latest?.length ?? 0), 7)
  // Reserve the cursor, selection, manager, arrow and change label.
  const compact = width < Math.max(66, 22 + 2 * versionWidth + 18)
  const nameWidth = Math.max(1, compact ? width - 12 : width - 22 - 2 * versionWidth)
  const size = Math.max(1, Math.floor((rows - (columns < 46 ? 10 : 8) - notices) / (compact ? 2 : 1)))
  const start = Math.max(0, cursor - size + 1)
  useInput((input, key) => {
    if (key.upArrow || input === 'k') move((n) => (n + items.length - 1) % items.length)
    if (key.downArrow || input === 'j') move((n) => (n + 1) % items.length)
    if (input === ' ') setSelected((prev) => prev.map((v, j) => (j === cursor ? !v : v)))
    if (input === 'a') setSelected((prev) => Array<boolean>(prev.length).fill(!prev.every(Boolean)))
    if (key.return && count) onUpdate(items.filter((_, j) => selected[j]))
  })
  return (
    <Box flexDirection="column">
      <Box justifyContent="space-between">
        <Text bold>
          {count}/{items.length} selected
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
          Type
        </Text>
      )}
      <Text dimColor>{'─'.repeat(Math.max(0, width))}</Text>
      {items.slice(start, start + size).map((item, j) => (
        <PackageRow
          key={start + j}
          item={item}
          active={start + j === cursor}
          selected={selected[start + j]}
          nameWidth={nameWidth}
          versionWidth={versionWidth}
          compact={compact}
        />
      ))}
    </Box>
  )
}
