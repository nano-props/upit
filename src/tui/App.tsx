import { useEffect, useRef, useState } from 'react'
import { Box, Text, useApp, useInput, useWindowSize } from 'ink'
import { scan, upgrade } from '#/core.ts'
import type { Item, Manager, Report } from '#/core.ts'
import { Picker } from '#/tui/Picker.tsx'

type Screen =
  | { phase: 'scanning' }
  | { phase: 'updating'; message: string }
  | { phase: 'stopping' }
  | { phase: 'ready'; report: Report; summary?: string; failures: string[] }

function Shortcuts({ hasUpdates, hasItems }: { hasUpdates: boolean; hasItems: boolean }) {
  const keys = hasUpdates
    ? [
        ['↑↓', 'move'],
        ['space', 'toggle'],
        ['a', 'all'],
        ['enter', 'update'],
      ]
    : []
  if (hasItems && !hasUpdates) keys.push(['↑↓', 'move'])
  keys.push(['r', 'refresh'], ['q', 'quit'])
  return (
    <Box marginTop={1} flexWrap="wrap" columnGap={2}>
      {keys.map(([key, label]) => (
        <Text key={key}>
          <Text bold color="cyan">
            {key}
          </Text>{' '}
          <Text dimColor>{label}</Text>
        </Text>
      ))}
    </Box>
  )
}

function Results({
  screen,
  onUpdate,
}: {
  screen: Extract<Screen, { phase: 'ready' }>
  onUpdate: (items: Item[]) => void
}) {
  const { report, summary, failures } = screen
  const groups = Map.groupBy(report.items, (item) => item.manager)
  const items = Array.from(groups.values()).flatMap((group) =>
    group.sort((a, b) => Number(!!b.kind) - Number(!!a.kind)),
  )
  const errors = [...failures, ...report.errors]
  return (
    <>
      {summary && <Text color={failures.length ? 'yellow' : 'green'}>{summary}</Text>}
      {errors.length > 0 && (
        <Text wrap="truncate-end" color="red">
          {errors.length} error(s) · {errors[0].replace(/\s+/g, ' ')}
        </Text>
      )}
      {items.length ? (
        <Picker notices={Number(!!summary) + Number(errors.length > 0)} items={items} onUpdate={onUpdate} />
      ) : (
        <Text color={report.errors.length ? undefined : 'green'}>
          {report.errors.length ? 'Scan incomplete.' : 'No global packages found.'}
        </Text>
      )}
      <Shortcuts hasUpdates={items.some((i) => i.kind)} hasItems={items.length > 0} />
    </>
  )
}

export function App({ managers }: { managers: Manager[] }) {
  const { exit } = useApp()
  const { columns } = useWindowSize()
  const [screen, setScreen] = useState<Screen>({ phase: 'scanning' })
  const active = useRef<AbortController | null>(null)

  async function refresh(items: Item[] = []) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    try {
      const failures = items.length
        ? await upgrade(
            items,
            (message) => {
              if (!signal.aborted) setScreen({ phase: 'updating', message })
            },
            signal,
          )
        : []
      if (signal.aborted) return
      setScreen({ phase: 'scanning' })
      const report = managers.length
        ? await scan(managers, true, signal)
        : {
            items: [],
            errors: ['No supported package managers found on PATH'],
          }
      if (!signal.aborted)
        setScreen({
          phase: 'ready',
          report,
          failures,
          summary: items.length
            ? `Updated ${items.length - failures.length}/${items.length} · ${failures.length} failed`
            : undefined,
        })
    } catch (error) {
      if (!signal.aborted)
        setScreen({
          phase: 'ready',
          report: { items: [], errors: [String(error)] },
          failures: [],
        })
    } finally {
      active.current = null
      if (signal.aborted) exit()
    }
  }

  useEffect(() => {
    void refresh()
  }, [])
  useInput((input, key) => {
    if (input === 'q' || key.escape || (key.ctrl && input === 'c')) {
      if (!active.current) return exit()
      active.current.abort()
      if (screen.phase === 'updating') setScreen({ phase: 'stopping' })
    } else if (input === 'r' && screen.phase === 'ready') void refresh()
  })

  const sources =
    screen.phase === 'ready'
      ? `${screen.report.items.length} package${screen.report.items.length === 1 ? '' : 's'}`
      : managers.join('  ·  ')
  return (
    <Box flexDirection="column" width={Math.min(columns, 96)} paddingX={1}>
      <Box justifyContent="space-between" marginBottom={1}>
        <Text bold color="cyan">
          ↑ upit
        </Text>
        <Text dimColor wrap="truncate-end">
          {sources}
        </Text>
      </Box>
      {screen.phase === 'scanning' && (
        <Text>
          Scanning… <Text dimColor>q quit</Text>
        </Text>
      )}
      {screen.phase === 'updating' && (
        <>
          <Text wrap="truncate-end">{screen.message}</Text>
          <Text dimColor>q quit after current package</Text>
        </>
      )}
      {screen.phase === 'stopping' && <Text>Finishing current package before quitting…</Text>}
      {screen.phase === 'ready' && <Results screen={screen} onUpdate={refresh} />}
    </Box>
  )
}
