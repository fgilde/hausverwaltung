/** Textausschnitt um den ersten Treffer (#157), Groß-/Kleinschreibung egal; null = kein Treffer im Text. */
export function contentSnippet(content: string | null | undefined, q: string, radius = 60): string | null {
  if (!content || !q) return null;
  const i = content.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return null;
  const start = Math.max(0, i - radius);
  const end = Math.min(content.length, i + q.length + radius);
  return `${start > 0 ? "…" : ""}${content.slice(start, end).trim()}${end < content.length ? "…" : ""}`;
}
