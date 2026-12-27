/** Hausstatus: aus den Maßnahmen abgeleitet, was an welchem Bauteil zuletzt gemacht wurde. */
const PARTS: [string, RegExp][] = [
  ["HEIZUNG", /therme|heizung|heizkörper|heizkoerper|brenner|kessel/],
  ["DACH", /dach|regenrinne|schornstein|kamin/],
  ["FENSTER", /fenster|rollladen|rolladen/],
  ["TUEREN", /türe?n?(?![a-zäöüß])|tuer|haustür|wohnungstür|schloss|schließanlage/],
  ["KUECHE", /küche|kueche/],
  ["BAD", /bad(?![a-zäöüß])|badezimmer|badsanierung|badewanne|dusche|toilette|(^|[^a-zäöüß])wc(?![a-zäöüß])/],
  ["ELEKTRO", /elektr|sicherung|klingel|sprechanlage|steckdose/],
  ["WASSER", /rohr|wasser|abfluss|siphon/],
  ["BODEN", /boden|böden|parkett|laminat|teppich|fliesen/],
  ["FASSADE", /fassade|balkon|außenputz/],
  ["MALER", /maler|anstrich|streich|tapez/],
];
export const HOUSE_PARTS = PARTS.map(([k]) => k);

/** Bauteil einer Maßnahme: eigene Angabe, sonst aus dem Titel erkannt; null, wenn nichts passt. */
export function partOf(m: { component: string | null; title: string }): string | null {
  const find = (s: string) => PARTS.find(([, re]) => re.test(s.toLowerCase()))?.[0];
  const own = m.component?.trim();
  return own ? (find(own) ?? own) : (find(m.title) ?? null);
}

/** Je Bauteil und Wohnung (bzw. Haus) die jüngste begonnene Maßnahme, nach Bauteil sortiert. */
export function houseStatus<M extends { component: string | null; title: string; startDate: Date; endDate: Date | null; unitId: string | null }>(measures: M[], now: Date) {
  const last = new Map<string, { part: string; date: Date; measure: M }>();
  for (const m of measures) {
    const part = partOf(m);
    if (!part || m.startDate > now) continue;
    const date = m.endDate && m.endDate <= now ? m.endDate : m.startDate;
    const key = `${part}|${m.unitId ?? ""}`;
    const old = last.get(key);
    if (!old || date > old.date) last.set(key, { part, date, measure: m });
  }
  const order = (p: string) => (HOUSE_PARTS.indexOf(p) + 1 || HOUSE_PARTS.length + 1);
  return [...last.values()].sort((a, b) => order(a.part) - order(b.part) || a.part.localeCompare(b.part) || b.date.getTime() - a.date.getTime());
}
