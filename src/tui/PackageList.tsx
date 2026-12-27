import { Fragment, useMemo, useState } from 'react'
import { Box, Text, useInput, useWindowSize } from 'ink'
import { contentWidth, visibleRange } from '#/tui/layout.ts'
import type { GlobalPackage, ScanReport } from '#/packages.ts'

const colors = { major: 'red', minor: 'yellow', patch: 'green' }

function packageStatus(item: GlobalPackage) {
  if (item.error) return 'error'
  if (item.skip) return 'skipped'
  if (item.kind) return item.kind
  return item.current === item.latest ? 'current' : 'held'
}

function PackageRow({
  item,
  active,
  selected,
  nameWidth,
  versionWidth,
  compact,
}: {
  item: GlobalPackage
  active: boolean
  selected: boolean
  nameWidth: number
  versionWidth: number
  compact: boolean
}) {
  const color = item.kind ? colors[item.kind] : item.error ? 'red' : undefined
  const status = packageStatus(item)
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
        <Box width={nameWidth} marginRight={compact ? 0 : 2}>
          <Text bold={active} color={active ? 'cyan' : undefined} wrap="truncate-middle">
            {item.name}
          </Text>
        </Box>
        {!compact && versions}
      </Box>
      {compact && <Box paddingLeft={4}>{versions}</Box>}
    </Box>
  )
}

export function PackageList({
  report,
  onUpdate,
  reservedRows,
}: {
  report: ScanReport
  onUpdate: (items: GlobalPackage[]) => void
  reservedRows: number
}) {
  const { items, eligible, groups, versionWidth } = useMemo(() => {
    const groups = Map.groupBy(report.items, (item) => item.manager)
    const items = Array.from(groups.values()).flatMap((group) =>
      group.sort((a, b) => Number(!!b.kind) - Number(!!a.kind)),
    )
    const versionWidth = items.reduce(
      (width, item) => Math.max(width, item.current.length, item.latest?.length ?? 0),
      7,
    )
    return { groups, items, eligible: items.filter((item) => item.kind), versionWidth }
  }, [report])
  const [cursor, move] = useState(() =>
    Math.max(
      0,
      items.findIndex((item) => item.kind),
    ),
  )
  const [selected, setSelected] = useState(() => new Set(eligible.filter((i) => i.kind !== 'major')))
  const count = selected.size
  const { rows, columns } = useWindowSize()
  const width = contentWidth(columns)
  // Marker, column spacing, version arrow and status occupy 18 cells.
  const remaining = width - 18 - 2 * versionWidth
  const compact = remaining < 18
  const nameWidth = compact ? Math.max(1, width - 4) : remaining
  // Title, spacing, selection count, column headers and a spare terminal line.
  const lines = rows - 6 - reservedRows + Number(compact)
  const detail = items[cursor].skip
  const rowHeight = compact ? 2 : 1
  const listHeight = Math.max(rowHeight + 1, Math.min(lines, items.length * rowHeight + groups.size))
  const { start, end } = visibleRange(items, cursor, listHeight, rowHeight)
  useInput((input, key) => {
    if (key.upArrow || input === 'k') move((n) => (n + items.length - 1) % items.length)
    if (key.downArrow || input === 'j') move((n) => (n + 1) % items.length)
    if (key.home) move(0)
    if (key.end) move(items.length - 1)
    if (key.pageUp) move((n) => Math.max(0, n - (end - start)))
    if (key.pageDown) move((n) => Math.min(items.length - 1, n + (end - start)))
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
            : report.errors.length
              ? 'Scan incomplete'
              : 'No updates available'}
        </Text>
        {(start > 0 || end < items.length) && (
          <Text dimColor>
            {start + 1}–{end} of {items.length}
          </Text>
        )}
      </Box>
      {!compact && (
        <Text dimColor>
          {'    Package'.padEnd(nameWidth + 6)}
          {'Current'.padEnd(versionWidth + 3)}
          {'Latest'.padEnd(versionWidth + 2)}
          Status
        </Text>
      )}
      <Box flexDirection="column" height={listHeight}>
        {items.slice(start, end).map((item, j) => {
          const label = `─ ${item.manager} (${groups.get(item.manager)?.length}) `
          return (
            <Fragment key={item.manager + ':' + item.name}>
              {(j === 0 || items[start + j - 1].manager !== item.manager) && (
                <Text dimColor wrap="truncate-end">
                  {label.padEnd(width, '─')}
                </Text>
              )}
              <PackageRow
                item={item}
                active={start + j === cursor}
                selected={selected.has(item)}
                nameWidth={nameWidth}
                versionWidth={versionWidth}
                compact={compact}
              />
            </Fragment>
          )
        })}
      </Box>
      <Box height={1}>
        {detail && (
          <Text dimColor wrap="truncate-end">
            Skipped · {detail}
          </Text>
        )}
      </Box>
    </Box>
  )
}
