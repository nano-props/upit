import { useEffect, useRef, useState } from 'react'
import { Box, Text, useApp, useInput, useWindowSize } from 'ink'
import { scan, upgrade } from '#/packages.ts'
import type { GlobalPackage, PackageManager, ScanReport } from '#/packages.ts'
import { contentWidth, shortcutRows } from '#/tui/layout.ts'
import { PackageList } from '#/tui/PackageList.tsx'

type Screen =
  | { phase: 'scanning' }
  | { phase: 'updating'; message: string }
  | { phase: 'stopping' }
  | { phase: 'ready'; report: ScanReport; summary?: string; failures: string[] }

function Results({
  screen,
  onUpdate,
}: {
  screen: Extract<Screen, { phase: 'ready' }>
  onUpdate: (items: GlobalPackage[]) => void
}) {
  const { report, summary, failures } = screen
  const { items } = report
  const { columns } = useWindowSize()
  const errors = [...failures, ...report.errors]
  const [errorIndex, setErrorIndex] = useState(0)
  useInput((input) => {
    if (input === 'e' && errors.length > 1) setErrorIndex((n) => (n + 1) % errors.length)
  })
  const shortcuts = shortcutRows(
    contentWidth(columns),
    items.length > 0,
    items.some((item) => item.kind),
    errors.length > 1,
  )
  return (
    <>
      {summary && (
        <Text wrap="truncate-end" color={failures.length ? 'yellow' : 'green'}>
          {summary}
        </Text>
      )}
      {errors.length > 0 && (
        <Text wrap="truncate-end" color="red">
          Error {errorIndex + 1}/{errors.length} · {Bun.stripANSI(errors[errorIndex]).replace(/\s+/g, ' ')}
        </Text>
      )}
      {items.length ? (
        <PackageList
          reservedRows={shortcuts.length + Number(!!summary) + Number(errors.length > 0)}
          report={report}
          onUpdate={onUpdate}
        />
      ) : (
        <Text color={report.errors.length ? undefined : 'green'}>
          {report.errors.length ? 'Scan incomplete.' : 'No global packages found.'}
        </Text>
      )}
      <Box flexDirection="column" marginTop={items.length ? 0 : 1}>
        {shortcuts.map((row) => (
          <Text key={row[0][0]} wrap="truncate-end">
            {row.map(([key, label], index) => (
              <Text key={key}>
                {index > 0 ? '  ' : ''}
                <Text bold color="cyan">
                  {key}
                </Text>{' '}
                <Text dimColor>{label}</Text>
              </Text>
            ))}
          </Text>
        ))}
      </Box>
    </>
  )
}

export function App({ managers }: { managers: PackageManager[] }) {
  const { exit } = useApp()
  const { columns } = useWindowSize()
  const [screen, setScreen] = useState<Screen>({ phase: 'scanning' })
  const active = useRef<AbortController | null>(null)

  async function refresh(items: GlobalPackage[] = []) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    let failures: string[] = []
    try {
      if (items.length) {
        failures = await upgrade(
          items,
          (message) => {
            if (!signal.aborted) setScreen({ phase: 'updating', message })
          },
          signal,
        )
        if (failures.length) process.exitCode = 1
      }
      if (signal.aborted) return
      setScreen({ phase: 'scanning' })
      const report = managers.length
        ? await scan(managers, { signal })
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
      if (signal.aborted) exit(failures.join('\n'))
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
    <Box flexDirection="column" width={contentWidth(columns) + 2} paddingX={1}>
      <Box justifyContent="space-between" marginBottom={1}>
        <Text bold color="cyan">
          ↑ upit-cli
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
