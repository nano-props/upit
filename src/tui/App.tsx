import { useEffect, useRef, useState } from 'react';
import { Box, Text, useApp, useInput } from 'ink';
import { scan, upgrade } from '#/core.ts';
import type { Item, Manager, Report } from '#/core.ts';
import { Picker } from '#/tui/Picker.tsx';

type Screen =
  | { phase: 'scanning' }
  | { phase: 'updating'; message: string }
  | { phase: 'stopping' }
  | { phase: 'ready'; report: Report; summary?: string; failures: string[] };

function Results({
  screen,
  onUpdate,
}: {
  screen: Extract<Screen, { phase: 'ready' }>;
  onUpdate: (items: Item[]) => void;
}) {
  const { report, summary, failures } = screen;
  const updates = report.items.filter((i) => i.kind);
  const errors = [...failures, ...report.errors];
  return (
    <>
      {summary && (
        <Text color={failures.length ? 'yellow' : 'green'}>{summary}</Text>
      )}
      {errors.length > 0 && (
        <Text wrap="truncate-end" color="red">
          {errors.length} error(s) · {errors[0].replace(/\s+/g, ' ')}
        </Text>
      )}
      {updates.length ? (
        <Picker items={updates} onUpdate={onUpdate} />
      ) : (
        <Text>
          {report.errors.length
            ? 'Scan incomplete. No updates found in checked packages.'
            : 'No updates available.'}
        </Text>
      )}
      <Text dimColor>r refresh q quit</Text>
    </>
  );
}

export function App({ managers }: { managers: Manager[] }) {
  const { exit } = useApp();
  const [screen, setScreen] = useState<Screen>({ phase: 'scanning' });
  const active = useRef<AbortController | null>(null);

  async function refresh(items: Item[] = []) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    try {
      const failures = items.length
        ? await upgrade(
            items,
            (message) => {
              if (!signal.aborted) setScreen({ phase: 'updating', message });
            },
            signal,
          )
        : [];
      if (signal.aborted) return;
      setScreen({ phase: 'scanning' });
      const report = managers.length
        ? await scan(managers, true, signal)
        : {
            items: [],
            errors: ['No supported package managers found on PATH'],
          };
      if (!signal.aborted)
        setScreen({
          phase: 'ready',
          report,
          failures,
          summary: items.length
            ? `Updated ${items.length - failures.length}/${items.length} · ${failures.length} failed`
            : undefined,
        });
    } catch (error) {
      if (!signal.aborted)
        setScreen({
          phase: 'ready',
          report: { items: [], errors: [String(error)] },
          failures: [],
        });
    } finally {
      active.current = null;
      if (signal.aborted) exit();
    }
  }

  useEffect(() => {
    void refresh();
  }, []);
  useInput((input, key) => {
    if (input === 'q' || key.escape || (key.ctrl && input === 'c')) {
      if (!active.current) return exit();
      active.current.abort();
      if (screen.phase === 'updating') setScreen({ phase: 'stopping' });
    } else if (input === 'r' && screen.phase === 'ready') void refresh();
  });

  return (
    <Box flexDirection="column">
      <Text bold color="cyan">
        ↑ upit <Text dimColor>{managers.join(' · ')}</Text>
      </Text>
      {screen.phase === 'scanning' && <Text>Scanning… q quit</Text>}
      {screen.phase === 'updating' && (
        <Text>{screen.message} q quit after current package</Text>
      )}
      {screen.phase === 'stopping' && (
        <Text>Finishing current package before quitting…</Text>
      )}
      {screen.phase === 'ready' && (
        <Results screen={screen} onUpdate={refresh} />
      )}
    </Box>
  );
}
