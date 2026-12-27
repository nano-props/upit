import { useState } from 'react';
import { Box, Text, useInput, useWindowSize } from 'ink';
import type { Item } from '#/core.ts';

const colors = { major: 'red', minor: 'yellow', patch: 'green' };

function PackageRow({
  item,
  active,
  selected,
}: {
  item: Item;
  active: boolean;
  selected: boolean;
}) {
  return (
    <Box>
      <Text color="cyan">
        {active ? '❯ ' : '  '}
        {selected ? '◉ ' : '○ '}
      </Text>
      <Text dimColor>{item.manager.padEnd(6)}</Text>
      <Box flexGrow={1} marginRight={1}>
        <Text bold={active} wrap="truncate-end">
          {item.name}
        </Text>
      </Box>
      <Text>
        {item.current} →{' '}
        <Text color={item.kind && colors[item.kind]}>
          {item.latest} {item.kind}
        </Text>
      </Text>
    </Box>
  );
}

export function Picker({
  items,
  onUpdate,
}: {
  items: Item[];
  onUpdate: (items: Item[]) => void;
}) {
  const [cursor, move] = useState(0);
  const [selected, setSelected] = useState(() =>
    items.map((i) => i.kind !== 'major'),
  );
  const count = selected.filter(Boolean).length;
  const { rows } = useWindowSize();
  const size = Math.max(1, rows - 8);
  const start = Math.max(0, cursor - size + 1);
  useInput((input, key) => {
    if (key.upArrow || input === 'k')
      move((n) => (n + items.length - 1) % items.length);
    if (key.downArrow || input === 'j') move((n) => (n + 1) % items.length);
    if (input === ' ')
      setSelected((prev) => prev.map((v, j) => (j === cursor ? !v : v)));
    if (input === 'a')
      setSelected((prev) =>
        Array<boolean>(prev.length).fill(!prev.every(Boolean)),
      );
    if (key.return && count) onUpdate(items.filter((_, j) => selected[j]));
  });
  return (
    <Box flexDirection="column">
      <Text bold>
        {count}/{items.length} selected
      </Text>
      {items.slice(start, start + size).map((item, j) => (
        <PackageRow
          key={start + j}
          item={item}
          active={start + j === cursor}
          selected={selected[start + j]}
        />
      ))}
      <Text dimColor>↑↓ move space toggle a all enter update</Text>
    </Box>
  );
}
