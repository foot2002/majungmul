export function toggleLibrarySelection(selectedIds: readonly string[], id: string): string[] {
  const selected = new Set(selectedIds);
  if (!selected.delete(id)) selected.add(id);
  return [...selected];
}

export function selectLibraryPage(
  selectedIds: readonly string[],
  visibleIds: readonly string[],
): string[] {
  return [...new Set([...selectedIds, ...visibleIds])];
}

export function clearLibraryPage(
  selectedIds: readonly string[],
  visibleIds: readonly string[],
): string[] {
  const selected = new Set(selectedIds);
  for (const id of visibleIds) selected.delete(id);
  return [...selected];
}
