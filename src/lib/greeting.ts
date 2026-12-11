// Begrüßung in Briefen und Mails (#170): aus der Anrede der Person(en) und der Begrüßungsform
// des Mandanten (in den Einstellungen, je Brief überschreibbar). Ergebnis ohne Satzzeichen am
// Ende, damit der Platzhalter {{mieter.anrede}} wie bisher in eigene Sätze passt.

export const SALUTATIONS = ["FRAU", "HERR", "DIVERS", "FIRMA"] as const;
export type Salutation = (typeof SALUTATIONS)[number];

export const GREETING_STYLES = ["NEUTRAL", "FORMAL", "PERSONAL", "CUSTOM"] as const;
export type GreetingStyle = (typeof GREETING_STYLES)[number];

export type GreetingPerson = { firstName: string; lastName: string; salutation?: Salutation | null };
export type GreetingOptions = { style?: GreetingStyle | null; custom?: string | null };

/** Unbekannte oder leere Werte → NEUTRAL (bisheriges Verhalten „Guten Tag Vorname Nachname“). */
export function parseGreetingStyle(v: unknown): GreetingStyle {
  const s = String(v ?? "").toUpperCase();
  return (GREETING_STYLES as readonly string[]).includes(s) ? (s as GreetingStyle) : "NEUTRAL";
}

/** Anrede aus Formular, Import oder API: Frau/Herr/divers/Firma, auch englisch; sonst undefined. */
export function parseSalutation(v: unknown): Salutation | undefined {
  const s = String(v ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!s) return undefined;
  if (["frau", "ms", "mrs", "miss", "f", "w"].includes(s)) return "FRAU";
  if (["herr", "mr", "m"].includes(s)) return "HERR";
  if (["divers", "d", "x", "keine angabe", "neutral", "other"].includes(s)) return "DIVERS";
  if (["firma", "company", "unternehmen", "org", "organisation"].includes(s)) return "FIRMA";
  return (SALUTATIONS as readonly string[]).includes(s.toUpperCase()) ? (s.toUpperCase() as Salutation) : undefined;
}

type Part = { prefix: string; name: string };

const fullName = (p: GreetingPerson) => `${p.firstName} ${p.lastName}`.trim();

function part(p: GreetingPerson, o: GreetingOptions): Part {
  if (p.salutation === "FIRMA") return { prefix: "Sehr geehrte Damen und Herren", name: "" };
  const style = parseGreetingStyle(o.style);
  const neutral: Part = { prefix: "Guten Tag", name: fullName(p) };
  if (style === "FORMAL") {
    if (p.salutation === "FRAU") return { prefix: "Sehr geehrte", name: `Frau ${p.lastName}`.trim() };
    if (p.salutation === "HERR") return { prefix: "Sehr geehrter", name: `Herr ${p.lastName}`.trim() };
    return neutral;
  }
  if (style === "PERSONAL") {
    // immer mit Nachnamen: „Liebe Frau Müller“, ohne Frau/Herr „Hallo Erika Müller“
    if (p.salutation === "FRAU") return { prefix: "Liebe", name: `Frau ${p.lastName}`.trim() };
    if (p.salutation === "HERR") return { prefix: "Lieber", name: `Herr ${p.lastName}`.trim() };
    return { prefix: "Hallo", name: fullName(p) };
  }
  if (style === "CUSTOM" && o.custom?.trim()) {
    const anrede = p.salutation === "FRAU" ? "Frau" : p.salutation === "HERR" ? "Herr" : "";
    const text = o.custom
      .replace(/\{\s*anrede\s*\}/gi, anrede)
      .replace(/\{\s*vorname\s*\}/gi, p.firstName)
      .replace(/\{\s*nachname\s*\}/gi, p.lastName)
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[,;:]$/, "");
    return { prefix: text, name: "" };
  }
  return neutral;
}

/**
 * Braucht die Form die Anrede Frau/Herr? (förmlich, persönlich, eigene Form mit {anrede})
 * Ohne Anrede an der Person gilt dann ein Rückfall – der Dialog weist darauf hin.
 */
export function needsSalutation(o: GreetingOptions): boolean {
  const style = parseGreetingStyle(o.style);
  if (style === "FORMAL" || style === "PERSONAL") return true;
  return style === "CUSTOM" && /\{\s*anrede\s*\}/i.test(o.custom ?? "");
}

/** Personen ohne Anrede (Frau/Herr/divers/Firma) – nur relevant, wenn die Form sie braucht. */
export function missingSalutation<P extends GreetingPerson>(persons: P[], o: GreetingOptions): P[] {
  return needsSalutation(o) ? persons.filter((p) => !p.salutation) : [];
}

const listNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} und ${names[names.length - 1]}`;

/**
 * Begrüßung für eine oder mehrere Personen (z. B. alle Mieter eines Vertrags), z. B.
 * „Sehr geehrte Frau Alt, sehr geehrter Herr Alt“ oder „Guten Tag Anna Alt und Bert Alt“.
 * Gleiche Einleitungen werden zusammengefasst, doppelte Einträge entfallen.
 */
export function greeting(persons: GreetingPerson[], o: GreetingOptions = {}): string {
  const groups: { prefix: string; names: string[] }[] = [];
  for (const p of persons) {
    const x = part(p, o);
    let g = groups.find((y) => y.prefix === x.prefix);
    if (!g) groups.push((g = { prefix: x.prefix, names: [] }));
    if (x.name && !g.names.includes(x.name)) g.names.push(x.name);
  }
  return groups
    .map((g, i) => {
      const text = [g.prefix, listNames(g.names)].filter(Boolean).join(" ");
      return i === 0 ? text : text.charAt(0).toLowerCase() + text.slice(1);
    })
    .join(", ");
}
