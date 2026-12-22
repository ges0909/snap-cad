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
