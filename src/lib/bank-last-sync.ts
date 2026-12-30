/** Stand aller verbundenen Konten: der älteste Abruf; null, wenn ein Konto noch nie abgerufen wurde. */
export function oldestSync(links: { lastSyncAt: Date | null }[]): Date | null {
  const times = links.map((l) => l.lastSyncAt);
  if (!times.length || times.some((d) => !d)) return null;
  return new Date(Math.min(...times.map((d) => +d!)));
}
