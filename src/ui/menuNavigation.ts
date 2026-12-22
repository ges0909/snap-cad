/** New highlighted index for a list key (arrows wrap around), or null for other keys. */
export function nextMenuIndex(
  key: string,
  index: number,
  length: number,
): number | null {
  const last = length - 1;
  if (key === 'ArrowDown') return index >= last ? 0 : index + 1;
  if (key === 'ArrowUp') return index <= 0 ? last : index - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  return null;
}

/** Same for a grid with `columns` per row; arrows stop at the edges. */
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
