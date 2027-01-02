// Auffällige Abrufe erkennen. Im Speicher des Prozesses, wie die Begrenzung der Anmeldungen.

export type DownloadKind = "document" | "export";
/** Standard; je Mandant einstellbar (Einstellungen → Sicherheit) */
export const DOWNLOAD_LIMITS: Record<DownloadKind, { max: number; windowMs: number }> = {
  document: { max: 200, windowMs: 15 * 60_000 }, // verschiedene Dokumente; eine Fotoseite lädt auch schon viele
  export: { max: 15, windowMs: 60 * 60_000 },
};

type Entry = { keys: Set<string>; until: number };
const seen = new Map<string, Entry>();

/** Zählt einen Abruf; liefert die Anzahl genau dann, wenn die Schwelle gerade erreicht ist (eine Warnung je Zeitfenster). */
export function countDownload(userId: string, kind: DownloadKind, key: string, max = DOWNLOAD_LIMITS[kind].max, now = Date.now()): number | null {
  const { windowMs } = DOWNLOAD_LIMITS[kind];
  const id = `${kind}:${userId}`;
  let e = seen.get(id);
  if (!e || e.until <= now) {
    for (const [k, v] of seen) if (v.until <= now) seen.delete(k);
    seen.set(id, (e = { keys: new Set(), until: now + windowMs }));
  }
  if (e.keys.size >= max) return null;
  const before = e.keys.size;
  e.keys.add(kind === "export" ? `${key}#${before}` : key); // jeder Export zählt, dasselbe Dokument nur einmal
  return before < max && e.keys.size === max ? max : null;
}

export const resetDownloads = () => seen.clear();

/** „Safari auf iPhone“ aus der Browserkennung */
export function deviceLabel(ua: string | null): string {
  if (!ua) return "Unbekanntes Gerät";
  const pick = (list: [RegExp, string][]) => list.find(([r]) => r.test(ua))?.[1];
  const browser = pick([[/Edg/, "Edge"], [/OPR\//, "Opera"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]) ?? "Browser";
  const system = pick([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Mac OS/, "Mac"], [/Linux/, "Linux"]]);
  return system ? `${browser} auf ${system}` : browser;
}
