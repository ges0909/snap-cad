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

/** Moves each selected item one step toward the end, keeping selection order. */
export function bringForward<T extends { id: string }>(
  items: readonly T[],
  ids: ReadonlySet<string>,
): T[] {
  const result = [...items];
  for (let index = result.length - 2; index >= 0; index--) {
    if (!ids.has(result[index]!.id) || ids.has(result[index + 1]!.id)) continue;
    [result[index], result[index + 1]] = [result[index + 1]!, result[index]!];
  }
  return result;
}

/** Moves each selected item one step toward the start, keeping selection order. */
export function sendBackward<T extends { id: string }>(
  items: readonly T[],
  ids: ReadonlySet<string>,
): T[] {
  const result = [...items];
  for (let index = 1; index < result.length; index++) {
    if (!ids.has(result[index]!.id) || ids.has(result[index - 1]!.id)) continue;
    [result[index], result[index - 1]] = [result[index - 1]!, result[index]!];
  }
  return result;
}
