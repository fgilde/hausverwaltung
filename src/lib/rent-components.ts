// Mietbestandteile mit Gültigkeit (#87): gilt ab effectiveDate bis endDate, beides optional
// (leer = seit Vertragsbeginn bzw. unbefristet). Gerechnet wird monatsweise: ein Bestandteil
// zählt in einem Monat, wenn er am Monatsersten gilt. Alle gültigen Bestandteile addieren
// sich, auch gleichen Typs (NK 150 € + NK Kabel 20 €, zwei Stellplätze). Eine Anpassung
// beendet den alten Bestandteil zum Vortag und legt den neuen ab dem Datum an.

export const PREPAYMENT_COMPONENT_TYPES = ["NEBENKOSTEN", "HEIZKOSTEN"];
/** Betriebskostenpauschale (#110): Teil der Nebenkosten-Sollstellung, aber keine Vorauszahlung. */
export const FLAT_RATE_TYPE = "PAUSCHALE";
/** Beschreibung der getrennten NK-Sollstellung (#109); daran erkennt der Lauf sie wieder. */
export const NK_PREPAYMENT_DESC = "Nebenkosten-Vorauszahlung";
/** Eigene Sollstellung der Heizkosten-Vorauszahlung (#304), nur wenn der Vertrag eine hat (> 0). */
export const HK_PREPAYMENT_DESC = "Heizkosten-Vorauszahlung";

/**
 * Weitere Bestandteile mit eigener Sollstellung, wenn getrennt (#304): Bezeichnung und Art der Sollstellung.
 * Mehrere gleicher Art (zwei Stellplätze) ergeben eine Sollstellung.
 */
export const COMPONENT_CHARGES = {
  STELLPLATZ: { desc: "Stellplatz", type: "MIETE" },
  MODERNISIERUNG: { desc: "Modernisierungszuschlag", type: "MIETE" },
  SONSTIGES: { desc: "Sonstiger Mietbestandteil", type: "MIETE" },
  PAUSCHALE: { desc: "Betriebskostenpauschale", type: "NEBENKOSTEN" },
} as const;
type ComponentChargeKey = keyof typeof COMPONENT_CHARGES;
const COMPONENT_KEYS = Object.keys(COMPONENT_CHARGES) as ComponentChargeKey[];

/** Art einer Miet-Sollstellung des Laufs: Kaltmiete, NK- bzw. Heizkosten-Vorauszahlung, ein weiterer Bestandteil, sonst null. */
export function prepaymentKind(c: { type: string; description?: string | null }): "rent" | "nk" | "hk" | ComponentChargeKey | null {
  const d = c.description ?? "";
  const other = COMPONENT_KEYS.find((k) => COMPONENT_CHARGES[k].type === c.type && d.startsWith(COMPONENT_CHARGES[k].desc));
  if (other) return other;
  if (c.type === "MIETE") return "rent";
  if (c.type !== "NEBENKOSTEN") return null;
  return d.startsWith(HK_PREPAYMENT_DESC) ? "hk" : d.startsWith(NK_PREPAYMENT_DESC) ? "nk" : null;
}

export type RentComponentLike = {
  type: string;
  amount: unknown;
  effectiveDate: Date | null;
  endDate?: Date | null;
};

const monthStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** Gilt der Bestandteil im Monat von `at`? */
export function componentActive(c: RentComponentLike, at: Date): boolean {
  const m = monthStart(at);
  return (!c.effectiveDate || c.effectiveDate <= m) && (!c.endDate || c.endDate >= m);
}

/** Summe aller im Monat von `at` gültigen Bestandteile (Warmmiete = Kaltmiete + dies). */
export function recurringComponentAmountAt(components: RentComponentLike[], at: Date): number {
  return components.filter((c) => componentActive(c, at)).reduce((sum, c) => sum + Number(c.amount), 0);
}

/** Monatliche NK-/Heizkosten-Vorauszahlung im Monat von `at`. */
export function monthlyPrepaymentAt(components: RentComponentLike[], at: Date): number {
  return recurringComponentAmountAt(components.filter((c) => PREPAYMENT_COMPONENT_TYPES.includes(c.type)), at);
}

const DAY = 86_400_000;
const dayOf = (d: Date | number) => Math.floor((typeof d === "number" ? d : d.getTime()) / DAY);

/** Anteil des Monats, in dem der Vertrag läuft: Tage / Tage im Monat, 0..1 (#108). */
export function monthShare(leaseStart: Date, leaseEnd: Date | null, year: number, month: number): number {
  const m0 = dayOf(Date.UTC(year, month, 1));
  const m1 = dayOf(Date.UTC(year, month + 1, 1));
  const from = Math.max(m0, dayOf(leaseStart));
  const to = Math.min(m1, leaseEnd ? dayOf(leaseEnd) + 1 : m1);
  return Math.max(0, to - from) / (m1 - m0);
}

/** Bestandteile, die mit dem Vertrag beginnen, gelten schon im (angebrochenen) Einzugsmonat. */
function fromLeaseStart(components: RentComponentLike[], leaseStart: Date): RentComponentLike[] {
  return components.map((c) => (c.effectiveDate && c.effectiveDate <= leaseStart ? { ...c, effectiveDate: null } : c));
}

/** Vorauszahlungen eines Mietverhältnisses im Abrechnungsjahr, Monat für Monat; angebrochene Monate anteilig
 *  nach Tagen (#108). `startMonth` (1–12) = Beginn des Abrechnungszeitraums, 1 = Kalenderjahr. */
export function prepaymentForLeaseYear(
  components: RentComponentLike[],
  leaseStart: Date,
  leaseEnd: Date | null,
  year: number,
  startMonth = 1,
  cut: MonthCut = () => 0,
): number {
  const comps = fromLeaseStart(components, leaseStart);
  let total = 0;
  // Monate > 11 rechnen Date.UTC und monthShare ins Folgejahr
  for (let month = startMonth - 1; month < startMonth + 11; month++) {
    const share = monthShare(leaseStart, leaseEnd, year, month);
    if (share > 0) total += monthlyPrepaymentAt(comps, new Date(Date.UTC(year, month, 1))) * Math.max(0, share - cut(month));
  }
  return Math.round(total * 100) / 100;
}

/** Anteil eines vollen Monats, um den eine Minderung der Bruttomiete auch die Vorauszahlung kürzt (Monat ab Januar des Jahres, > 11 = Folgejahr). */
export type MonthCut = (month: number) => number;

export type PaidCharge = { type: string; dueDate: Date; amount: number; paid: number; description?: string | null };

/**
 * Tatsächlich gezahlte Vorauszahlungen im Jahr (#113); es zählt der Monat der Fälligkeit.
 * Eigene NK-Sollstellung: alles, was ihr zugeordnet ist, auch über dem Soll (geleistet ist geleistet;
 * eine Nachzahlung oder Erhöhung des Mieters darf nicht verloren gehen). Sonst steckt die Vorauszahlung
 * in der Miete und zählt im Verhältnis gezahlt zu Soll, höchstens voll (Überzahlung ist dort nicht als NK erkennbar).
 * ponytail: Teilzahlungen gehen anteilig auf Miete und Vorauszahlung, keine Tilgungsreihenfolge.
 */
export function paidPrepaymentForLeaseYear(
  components: RentComponentLike[],
  leaseStart: Date,
  leaseEnd: Date | null,
  year: number,
  charges: PaidCharge[],
  startMonth = 1,
  cut: MonthCut = () => 0,
): number {
  const comps = fromLeaseStart(components, leaseStart);
  const paidOf = (cs: PaidCharge[]) => cs.reduce((s, c) => s + Math.min(c.paid, c.amount), 0);
  let total = 0;
  for (let month = startMonth - 1; month < startMonth + 11; month++) {
    const at = new Date(Date.UTC(year, month, 1)); // normalisiert: Monat 12 = Januar Folgejahr
    const inMonth = charges.filter((c) => c.dueDate.getUTCFullYear() === at.getUTCFullYear() && c.dueDate.getUTCMonth() === at.getUTCMonth());
    const nk = inMonth.filter((c) => { const k = prepaymentKind(c); return k === "nk" || k === "hk"; });
    if (nk.length) {
      total += nk.reduce((s, c) => s + c.paid, 0);
      continue;
    }
    const rent = inMonth.filter((c) => c.type === "MIETE");
    const due = rent.reduce((s, c) => s + c.amount, 0);
    const share = monthShare(leaseStart, leaseEnd, year, month);
    if (due > 0 && share > 0)
      total += monthlyPrepaymentAt(comps, new Date(Date.UTC(year, month, 1))) * Math.max(0, share - cut(month)) * Math.min(1, paidOf(rent) / due);
  }
  return Math.round(total * 100) / 100;
}

export type RentAdjustmentLike = { type: string; effectiveDate: Date; newRentCold: unknown; applied: boolean; status?: string | null };

/**
 * Kaltmiete im Monat von `at` (#151): eine Staffel gilt ab ihrem Datum automatisch (wie ein
 * Bestandteil: zählt, wenn sie am Monatsersten gilt), ebenso eine zugestimmte Mieterhöhung (#155);
 * eine Indexanpassung erst, wenn sie angewandt ist.
 * ponytail: vor der ersten angewandten Anpassung ist die alte Kaltmiete nicht gespeichert; rückwirkende
 * Sollstellungen davor nutzen die aktuelle. Alte Miete an der Anpassung merken, falls das stört.
 */
export function rentColdAt(rentCold: unknown, adjustments: RentAdjustmentLike[], at: Date): number {
  const m = monthStart(at);
  const due = adjustments
    .filter((a) => (a.type === "STAFFEL" || (a.type === "ZUSTIMMUNG" && a.status === "ZUGESTIMMT") || a.applied) && a.effectiveDate <= m)
    .sort((a, b) => b.effectiveDate.getTime() - a.effectiveDate.getTime())[0];
  return Number(due ? due.newRentCold : rentCold);
}

export type RentReductionLike = { from: Date; to: Date | null; pct: unknown; amount: unknown; warm: boolean };

/** Prüfung einer Mietminderung für Oberfläche und API; null = in Ordnung. */
export function reductionError(r: { from?: Date | null; to?: Date | null; pct?: unknown; amount?: unknown }): string | null {
  if (!r.from) return "Beginn fehlt";
  if (r.to && r.to < r.from) return "Ende vor Beginn";
  if ((r.pct == null) === (r.amount == null)) return "Prozent oder Betrag angeben";
  if (r.pct != null && !(Number(r.pct) > 0 && Number(r.pct) <= 100)) return "Prozent zwischen 0 und 100";
  if (r.amount != null && !(Number(r.amount) > 0)) return "Betrag muss größer 0 sein";
  return null;
}

/**
 * Mietminderung im Monat: je Minderung Prozent der Warm- oder Kaltmiete bzw. fester Betrag pro Monat,
 * anteilig nach Tagen, an denen Minderung und Vertrag im Monat zusammenfallen.
 */
export function reductionInMonth(
  reductions: RentReductionLike[],
  base: { warm: number; cold: number },
  leaseStart: Date,
  leaseEnd: Date | null,
  year: number,
  month: number,
): { amount: number; label: string; warmAmount: number } {
  const m0 = dayOf(Date.UTC(year, month, 1));
  const m1 = dayOf(Date.UTC(year, month + 1, 1));
  let amount = 0;
  let warmAmount = 0; // Teil aus Minderungen der Bruttomiete: trifft Kaltmiete und Betriebskosten im Verhältnis
  const labels: string[] = [];
  for (const r of reductions) {
    const from = Math.max(m0, dayOf(leaseStart), dayOf(r.from));
    const to = Math.min(m1, leaseEnd ? dayOf(leaseEnd) + 1 : m1, r.to ? dayOf(r.to) + 1 : m1);
    if (to <= from) continue;
    const share = (to - from) / (m1 - m0);
    const pct = r.pct != null && r.pct !== "" ? Number(r.pct) : null;
    const full = pct != null ? ((r.warm ? base.warm : base.cold) * pct) / 100 : Number(r.amount ?? 0);
    if (!(full > 0)) continue;
    amount += full * share;
    if (r.warm) warmAmount += full * share;
    labels.push(pct != null ? `${String(pct).replace(".", ",")} %` : `${full.toFixed(2).replace(".", ",")} €`);
  }
  return { amount: Math.round(amount * 100) / 100, label: labels.join(" + "), warmAmount: Math.round(warmAmount * 100) / 100 };
}

type ReducibleLease = { rentCold: unknown; startDate: Date; endDate: Date | null; components: RentComponentLike[]; adjustments?: RentAdjustmentLike[]; reductions?: RentReductionLike[] };

/**
 * Minderung der Bruttomiete als Anteil eines vollen Monats (BGH VIII ZR 223/10: gemindert wird die Miete
 * einschließlich Betriebskosten). Um diesen Anteil sinken Vorauszahlung und abgerechnete Betriebskosten.
 */
export function warmReductionFraction(lease: ReducibleLease, year: number, month: number): number {
  if (!lease.reductions?.length) return 0;
  const at = new Date(Date.UTC(year, month, 1));
  const warm = rentColdAt(lease.rentCold, lease.adjustments ?? [], at) + recurringComponentAmountAt(fromLeaseStart(lease.components, lease.startDate), at);
  if (!(warm > 0)) return 0;
  return Math.min(1, reductionInMonth(lease.reductions, { warm, cold: warm }, lease.startDate, lease.endDate, year, month).warmAmount / warm);
}

/** Minderungsquote der Betriebskosten im Abrechnungszeitraum: nach Tagen gewichtet über die Vertragstage. */
export function warmReductionShare(lease: ReducibleLease, year: number, startMonth = 1): number {
  let cut = 0;
  let active = 0;
  for (let month = startMonth - 1; month < startMonth + 11; month++) {
    const days = dayOf(Date.UTC(year, month + 1, 1)) - dayOf(Date.UTC(year, month, 1));
    active += monthShare(lease.startDate, lease.endDate, year, month) * days;
    cut += warmReductionFraction(lease, year, month) * days;
  }
  return active > 0 ? Math.min(1, cut / active) : 0;
}

export type MonthCharge = { type: "MIETE" | "NEBENKOSTEN"; amount: number; description?: string };

/**
 * Sollstellungen eines Vertrags für einen Monat: bei Ein-/Auszug im Monat anteilig nach Tagen (#108),
 * auf Wunsch Kaltmiete und Nebenkosten (Vorauszahlungen + Pauschale) getrennt (#109). Hat der Vertrag
 * eine Heizkosten-Vorauszahlung über 0, bekommt sie einen eigenen Posten (#304).
 */
export function monthCharges(
  lease: { rentCold: unknown; startDate: Date; endDate: Date | null; components: RentComponentLike[]; adjustments?: RentAdjustmentLike[]; reductions?: RentReductionLike[] },
  year: number,
  month: number,
  split: boolean,
): MonthCharge[] {
  const share = monthShare(lease.startDate, lease.endDate, year, month);
  if (share <= 0) return [];
  const at = new Date(Date.UTC(year, month, 1));
  const comps = fromLeaseStart(lease.components, lease.startDate);
  const warm = rentColdAt(lease.rentCold, lease.adjustments ?? [], at) + recurringComponentAmountAt(comps, at);
  const nk = recurringComponentAmountAt(comps.filter((c) => PREPAYMENT_COMPONENT_TYPES.includes(c.type) || c.type === FLAT_RATE_TYPE), at);
  const cents = (n: number) => Math.round(n * share * 100) / 100;
  const monthDays = dayOf(Date.UTC(year, month + 1, 1)) - dayOf(at);
  const part = share < 1 ? ` (anteilig ${Math.round(share * monthDays)}/${monthDays} Tage)` : "";
  const cut = reductionInMonth(lease.reductions ?? [], { warm, cold: warm - nk }, lease.startDate, lease.endDate, year, month);
  const cutText = cut.amount > 0 ? `, Mietminderung ${cut.label}` : "";
  const desc = (base: string) => (part || cutText ? { description: `${base}${part}${cutText}` } : {});
  const minus = (n: number, by = cut.amount) => Math.max(0, Math.round((n - by) * 100) / 100);
  if (!split) return [{ type: "MIETE", amount: minus(cents(warm)), ...desc("Miete") }];
  // Getrennt (#109, #304): Kaltmiete, jeder weitere Bestandteil, NK- und Heizkosten-Vorauszahlung je eine
  // Sollstellung, nur wenn vorhanden (> 0). Minderung der Bruttomiete trifft alle im Verhältnis, Minderung der
  // Kaltmiete nur diese.
  const sum = (type: string) => recurringComponentAmountAt(comps.filter((c) => c.type === type), at);
  const parts: { type: "MIETE" | "NEBENKOSTEN"; base: string; amount: number }[] = [
    ...COMPONENT_KEYS.filter((k) => COMPONENT_CHARGES[k].type === "MIETE").map((k) => ({ type: "MIETE" as const, base: COMPONENT_CHARGES[k].desc, amount: sum(k) })),
    { type: "NEBENKOSTEN" as const, base: NK_PREPAYMENT_DESC, amount: sum("NEBENKOSTEN") },
    { type: "NEBENKOSTEN" as const, base: HK_PREPAYMENT_DESC, amount: sum("HEIZKOSTEN") },
    { type: "NEBENKOSTEN" as const, base: COMPONENT_CHARGES.PAUSCHALE.desc, amount: sum("PAUSCHALE") },
  ].filter((x) => x.amount > 0);
  const share$ = (amount: number) => (warm > 0 ? Math.round(cut.warmAmount * (amount / warm) * 100) / 100 : 0);
  const others = parts.map((x) => {
    const by = share$(x.amount);
    return { type: x.type, amount: minus(cents(x.amount), by), description: `${x.base}${part}${by > 0 ? cutText : ""}`, by };
  });
  const rest = warm - parts.reduce((s, x) => s + x.amount, 0);
  return [
    { type: "MIETE" as const, amount: minus(cents(rest), cut.amount - others.reduce((s, x) => s + x.by, 0)), ...desc("Kaltmiete") },
    ...others.map((c) => ({ type: c.type, amount: c.amount, description: c.description })),
  ].filter((c) => c.amount > 0);
}
