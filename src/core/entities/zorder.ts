/** Moves the selected items to the end of the draw order, preserving relative order. */
export function bringToFront<T extends { id: string }>(
  items: readonly T[],
  ids: ReadonlySet<string>,
): T[] {
  return [
    ...items.filter((item) => !ids.has(item.id)),
    ...items.filter((item) => ids.has(item.id)),
  ];
}

/** Moves the selected items to the start of the draw order, preserving relative order. */
export function sendToBack<T extends { id: string }>(
  items: readonly T[],
  ids: ReadonlySet<string>,
): T[] {
  return [
    ...items.filter((item) => ids.has(item.id)),
    ...items.filter((item) => !ids.has(item.id)),
  ];
}
