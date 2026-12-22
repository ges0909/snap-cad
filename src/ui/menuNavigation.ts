/** New highlighted index in a grid with `columns` per row; arrows stop at the edges, null for other keys. */
export function nextGridIndex(
  key: string,
  index: number,
  length: number,
  columns: number,
): number | null {
  const last = length - 1;
  const clamp = (value: number) => Math.max(0, Math.min(last, value));
  if (key === 'ArrowRight') return clamp(index + 1);
  if (key === 'ArrowLeft') return clamp(index - 1);
  if (key === 'ArrowDown') return clamp(index + columns);
  if (key === 'ArrowUp') return clamp(index - columns);
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  return null;
}
