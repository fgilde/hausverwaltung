import { allocate, type AllocationMethod, type AllocationParticipant } from "./index";
import { co2Split, type Co2Split } from "./co2";

/** HeizkostenV §7/§8: Anteil der Heiz-/Warmwasserkosten, der nach Verbrauch
 *  umgelegt wird (zulässig 50–70 %; hier 70 %). Rest = Grundkosten nach Fläche. */
export const HEATING_CONSUMPTION_SHARE = 0.7;

/**
 * Anzahl Kalendermonate des Abrechnungsjahres `year`, in denen ein Mietverhältnis aktiv ist.
 * Grundlage für die anteilige Vorauszahlung bei unterjährigem Miet-Beginn/-Ende
 * (sonst würde immer mit 12 Monaten gerechnet). `startMonth` (1–12) verschiebt den
 * Abrechnungszeitraum, z. B. 5 = 01.05.year – 30.04.year+1; 1 = Kalenderjahr.
 */
export function monthsActiveInYear(start: Date, end: Date | null, year: number, startMonth = 1): number {
  let count = 0;
  for (let i = 0; i < 12; i++) {
    const m = startMonth - 1 + i; // Date.UTC rechnet Monate > 11 ins Folgejahr
    const monthStart = new Date(Date.UTC(year, m, 1));
    const monthEnd = new Date(Date.UTC(year, m + 1, 0, 23, 59, 59));
    if (start <= monthEnd && (!end || end >= monthStart)) count++;
  }
  return count;
}

/** Ein Mietverhältnis (Zeitscheibe) einer Einheit im Abrechnungsjahr. */
export interface LeaseSlice {
  id: string;
  /** Aktive Mietmonate im Abrechnungsjahr (0..12). */
  monthsActive: number;
  /** NK-Vorauszahlung im Zeitraum (monatlich × aktive Monate). */
  prepayment: number;
  /** Zeitanteil am Jahr (#108): bei ganzen Monaten Monate/12, bei Ein-/Auszug im Monat Tage/Tage im Jahr.
   *  Fehlt → monthsActive/12. */
  fraction?: number;
  /** Betriebskostenpauschale (#110): keine Abrechnung, die Kosten trägt der Vermieter. */
  flatRate?: boolean;
  /** Minderungsquote der Betriebskosten (Mietminderung der Bruttomiete), 0..1 */
  reductionShare?: number;
}

/** Zeitscheibe mit Personenzahl (#90): ein Mietverhältnis bzw. Leerstand (leaseId null)
 *  mit `persons` Personen für `fraction` des Abrechnungsjahres (Monate / 12). */
export interface PersonSlice {
  leaseId: string | null;
  persons: number;
  fraction: number;
}

export interface UnitInput {
  id: string;
  label: string;
  area: number;
  /** Heizfläche, fehlt → Wohnfläche */
  heatingArea?: number;
  rooms?: number;
  /** Werte eigener Umlageschlüssel je keyId, zeitgewichtet über den Abrechnungszeitraum */
  keys?: Record<string, number>;
  /** Personenzahl fürs ganze Jahr; ersetzt durch personSlices, wenn vorhanden. */
  persons: number;
  /** Personenzahl je Zeitraum (#90). Gesetzt → Umlage nach Personen × Zeitanteil;
   *  jedes Mietverhältnis trägt genau seine Personenmonate. Leer → trägt nichts (Stellplatz). */
  personSlices?: PersonSlice[];
  mea?: number;
  consumption?: number; // gemessener Heiz-/Warmwasserverbrauch (Einheiten)
  /** Verbrauch weiterer Zählergruppen (#145), z. B. Wasser; Kostenposition wählt per meterGroup */
  consumptionBy?: Record<string, number>;
  /** Anteil je Mietverhältnis am Verbrauch aus Zwischenablesungen (#145), je Zählergruppe
   *  ("" = consumption). Fehlt die Gruppe → Verbrauch nach Zeitanteil auf die Mietverhältnisse. */
  readingShares?: Record<string, Record<string, number>>;
  /** Mietverhältnisse der Einheit im Abrechnungsjahr (0..n). Bei Mieterwechsel
   *  mehrere; leer = Leerstand. Zeitanteilige Kosten werden pro Lease nach
   *  aktiven Monaten gekürzt (Leerstand trägt der Vermieter); Verbrauchskosten
   *  werden auf die Leases der Einheit nach Monatsanteil verteilt (der Zähler
   *  deckt nur die Gesamt-Nutzungszeit ab). */
  leases: LeaseSlice[];
}

export interface CostInput {
  id: string;
  amount: number;
  method: AllocationMethod;
  umlagefaehig: boolean;
  /** Heiz-/Warmwasserkosten → HeizkostenV-Split (Grundkosten Fläche / Verbrauch). */
  heating?: boolean;
  /** Verbrauchsanteil 0..1 (nur heating). Fehlt → HEATING_CONSUMPTION_SHARE (0,7).
   *  1 = 100 % nach Verbrauch (bei exaktem Verbrauch). */
  consumptionShare?: number;
  /** Zählergruppe für den Verbrauch (#145), z. B. "water"; fehlt → consumption (Heizung/Warmwasser) */
  meterGroup?: string;
  /** Nur diese Einheiten tragen die Position (Untergemeinschaft #42, Einheitstypen #105). Fehlt → alle. */
  unitIds?: string[];
  /** Festanteil je Einheit (CUSTOM, #120): Gewicht je unitId, z. B. Euro-Beträge einer externen Heizkostenabrechnung. */
  shares?: Record<string, number>;
  /** Festanteil je Mietverhältnis (#326): leaseId → Betrag; ersetzt den Anteil der Einheit, ohne Zeitanteil */
  leaseShares?: Record<string, number>;
  /** eigener Schlüssel bei method KEY */
  keyId?: string;
  /** zweiter Schlüssel: `share` (0..1) des Betrags nach method, der Rest nach second.method */
  second?: { method: AllocationMethod; keyId?: string; share: number };
  /** CO2-Kosten (€) und -Ausstoß (kg/Jahr) einer Heizposition (#125); der Vermieteranteil wird nicht umgelegt. */
  co2?: { cost: number; kg: number; nonResidential?: boolean };
}

/** Ein Rechenschritt der Einzelabrechnung (#94): eine Kostenposition (bei Heizkosten
 *  Grund- und Verbrauchsanteil getrennt) und der Anteil dieses Mietverhältnisses daran. */
export interface StatementItem {
  costId: string;
  /** ganze Position, HeizkostenV-Grundkosten (Fläche) oder Verbrauchskosten */
  part: "full" | "base" | "consumption";
  /** tatsächlich angewandter Schlüssel (CONSUMPTION ohne Zählerdaten → AREA) */
  method: AllocationMethod;
  /** eigener Schlüssel (method KEY) */
  keyId?: string;
  /** umzulegender Betrag dieses Teils über den ganzen Verteilerkreis */
  total: number;
  /** Summe der Schlüsselwerte im Verteilerkreis (m², Einheiten, Personen-Jahre, Verbrauch, MEA) */
  totalBasis: number;
  /** Schlüsselwert der Einheit; bei Personen mit Zeitscheiben die Personen-Jahre dieses Mietverhältnisses */
  unitBasis: number;
  /** Anteil dieses Mietverhältnisses am Betrag der Einheit (Monats-/Verbrauchsanteil), 0..1 */
  leaseFactor: number;
  /** wie der Betrag der Einheit aufs Mietverhältnis kommt: nach Monaten, nach Monatsanteil am
   *  Verbrauch, nach Zwischenablesung (#145), oder schon in den Personen-Tagen enthalten (#90) */
  apportion: "months" | "consumption" | "persons" | "reading";
  /** Betrag für dieses Mietverhältnis, auf Cent; Summe der Items == allocated */
  amount: number;
  /** Verbrauchsschlüssel ohne Verbrauchswerte → nach Fläche verteilt (#126, § 12 HeizkostenV) */
  fallback?: true;
}

export interface StatementLine {
  unitId: string;
  leaseId: string | null; // null = Einheit ohne Mietverhältnis (Leerstand)
  label: string;
  allocated: number; // umgelegte Kosten
  prepayment: number;
  balance: number; // >0 Guthaben, <0 Nachzahlung
  items: StatementItem[];
  /** Pauschalmiete (#110): Kostenanteil nur zur Information, kein Saldo */
  flatRate?: boolean;
  /** Mietminderung auf die Betriebskosten, mindert die Kosten des Mieters */
  reduction?: number;
}

function weightOf(u: UnitInput, method: AllocationMethod, keyId?: string): number {
  switch (method) {
    case "AREA":
      return u.area;
    case "HEATING_AREA":
      return u.heatingArea ?? u.area;
    case "ROOMS":
      return u.rooms ?? 0;
    case "KEY":
      return keyId ? (u.keys?.[keyId] ?? 0) : 0;
    case "UNITS":
      return 1;
    case "MEA":
      return u.mea ?? 0;
    case "PERSONS":
      return u.personSlices ? u.personSlices.reduce((a, s) => a + s.persons * s.fraction, 0) : u.persons;
    case "CONSUMPTION":
      return u.consumption ?? 0;
    default:
      return 0;
  }
}

function participants(units: UnitInput[], weight: (u: UnitInput) => number): AllocationParticipant[] {
  return units.map((u) => ({
    id: u.id,
    area: u.area,
    persons: weightOf(u, "PERSONS"),
    mea: u.mea,
    consumption: u.consumption ?? 0,
    customShare: weight(u),
  }));
}

/** Rundet Beträge so auf Cent, dass ihre Summe genau `targetCents` ergibt (Largest-Remainder). */
export function roundToSum(values: number[], targetCents: number): number[] {
  const raw = values.map((v) => v * 100);
  const cents = raw.map((r) => Math.floor(r));
  let rest = targetCents - cents.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; rest !== 0 && order.length > 0; k = (k + 1) % order.length) {
    const step = rest > 0 ? 1 : -1;
    cents[order[k].i] += step;
    rest -= step;
  }
  return cents.map((c) => c / 100);
}

/** Betrag einer Einheit für einen Teil einer Kostenposition, vor der Aufteilung auf Mietverhältnisse. */
interface UnitPart {
  costId: string;
  part: StatementItem["part"];
  method: AllocationMethod;
  keyId?: string;
  total: number;
  totalBasis: number;
  unitBasis: number;
  amount: number;
  fallback?: true;
  /** time = nach aktiven Monaten gekürzt, cons = Verbrauch auf die Leases verteilt,
   *  persons = nach Personen-Tagen der Leases (#90) */
  pot: "time" | "cons" | "persons" | "lease";
  /** pot lease (#326): Anteil je Mietverhältnis */
  byLease?: Record<string, number>;
  /** Zählergruppe der Verbrauchsteile (für readingShares) */
  group: string;
}

/**
 * Betriebskostenabrechnung: legt jede umlagefähige Kostenposition per
 * Verteilerschlüssel auf die Einheiten um, summiert und verrechnet mit
 * der Vorauszahlung. Jede Zeile trägt die Rechenschritte je Position (#94).
 *
 * Heizungs-/Warmwasserpositionen (heating) folgen der HeizkostenV: 30 % der
 * Kosten nach Fläche (Grundkosten), 70 % nach gemessenem Verbrauch. Fehlen alle
 * Verbrauchswerte, fällt die ganze Position auf Fläche zurück (§9a-Näherung).
 *
 * ponytail: Verbrauch = Ablesedifferenz im Jahr; keine Gradtagszahl-/Leerstands-
 * korrektur. Interface trägt bereits `consumption` je Einheit.
 */
export function buildStatement(units: UnitInput[], costs: CostInput[], opts: { meaTotal?: number } = {}) {
  // Je Einheit die Teile aller Positionen. Zeit-Teile (Fläche/Einheit/MEA, Personen ohne
  // Zeitscheiben) werden bei unterjährigem Mietverhältnis gekürzt, Verbrauch deckt schon nur
  // die Nutzungszeit ab, Personen mit Zeitscheiben tragen ihren Zeitanteil bereits im Gewicht.
  const unitParts: Record<string, UnitPart[]> = {};
  units.forEach((u) => (unitParts[u.id] = []));
  let totalUmlage = 0;
  const co2: (Co2Split & { costId: string })[] = [];

  const spread = (cost: CostInput, part: UnitPart["part"], method: AllocationMethod, amount: number, scope: UnitInput[], fallback = false, keyId?: string) => {
    // je Mietverhältnis (#326): Summe der Beträge der Verträge in der Einheit
    const leaseWeight = (u: UnitInput) => (method === "CUSTOM" && cost.leaseShares ? u.leases.reduce((a, l) => a + (cost.leaseShares![l.id] ?? 0), 0) : 0);
    const byLease = (u: UnitInput) => (leaseWeight(u) ? Object.fromEntries(u.leases.map((l) => [l.id, (cost.leaseShares![l.id] ?? 0) / leaseWeight(u)])) : undefined);
    const weight = (u: UnitInput) => (method === "CUSTOM" ? (leaseWeight(u) || (cost.shares?.[u.id] ?? 0)) : weightOf(u, method, keyId));
    const unitsBasis = scope.reduce((a, u) => a + weight(u), 0);
    const parts = participants(scope, weight);
    // Einzelne ETW (#124): Einheiten unter der Gesamt-MEA des Objekts → der Rest gehört den
    // übrigen Eigentümern und wird nicht umgelegt. Nur ohne Verteilerkreis.
    const meaRest = method === "MEA" && !cost.unitIds && opts.meaTotal ? opts.meaTotal - unitsBasis : 0;
    if (meaRest > 1e-9) parts.push({ id: "__meaRest", mea: meaRest });
    const totalBasis = unitsBasis + Math.max(0, meaRest);
    const pot: UnitPart["pot"] =
      method === "CONSUMPTION" ? "cons" : method === "PERSONS" && scope.some((u) => u.personSlices) ? "persons" : "time";
    const byId = new Map(scope.map((u) => [u.id, u]));
    allocate(amount, method, parts).forEach((r) => {
      const u = byId.get(r.id);
      if (!u) return;
      unitParts[r.id].push({
        costId: cost.id, part, method, ...(keyId ? { keyId } : {}), total: amount, totalBasis, unitBasis: weight(u), amount: r.amount,
        ...(byLease(u) ? { pot: "lease" as const, byLease: byLease(u) } : { pot }), group: cost.meterGroup ?? "",
        ...(fallback ? { fallback: true as const } : {}),
      });
    });
  };

  for (const cost of costs) {
    // Gutschriften (negative Beträge, #123) werden wie Kosten umgelegt.
    if (!cost.umlagefaehig || cost.amount === 0) continue;
    // Verteilerkreis: alle Einheiten oder nur die der Untergemeinschaft / Einheitstypen.
    const inCircle = cost.unitIds ? units.filter((u) => cost.unitIds!.includes(u.id)) : units;
    const scope = cost.meterGroup ? inCircle.map((u) => ({ ...u, consumption: u.consumptionBy?.[cost.meterGroup!] ?? 0 })) : inCircle;
    if (scope.length === 0) continue;
    const totalConsumption = scope.reduce((a, u) => a + (u.consumption ?? 0), 0);
    // CO2KostAufG (#125): Vermieteranteil an den CO2-Kosten vorab abziehen.
    let amount = cost.amount;
    if (cost.heating && cost.co2 && cost.co2.cost > 0) {
      const split = co2Split(cost.co2.cost, cost.co2.kg, scope.reduce((a, u) => a + u.area, 0), cost.co2.nonResidential);
      co2.push({ costId: cost.id, ...split });
      amount = Math.round((amount - split.landlordAmount) * 100) / 100;
    }

    if (cost.heating && cost.method !== "CUSTOM" && totalConsumption > 0) {
      // Grundkosten nach Fläche + Verbrauchskosten nach Zähler.
      // Anteil je Position einstellbar (Default 70 %, 100 % = rein nach Verbrauch).
      const share = Math.min(1, Math.max(0, cost.consumptionShare ?? HEATING_CONSUMPTION_SHARE));
      const consAmount = amount * share;
      spread(cost, "base", cost.method === "HEATING_AREA" ? "HEATING_AREA" : "AREA", amount - consAmount, scope);
      spread(cost, "consumption", "CONSUMPTION", consAmount, scope);
    } else {
      // Nicht-Heizung, oder Heizung ohne Verbrauchsdaten → nach gewählter Methode. Verbrauch ohne
      // Zählerdaten fällt auf Fläche zurück; bei Heizkosten markiert (#126), weil der Mieter dann
      // nach § 12 HeizkostenV um 15 % kürzen darf.
      const fallback = (cost.method === "CONSUMPTION" || (cost.heating && cost.method !== "CUSTOM")) && totalConsumption <= 0;
      const method: AllocationMethod = cost.method === "CONSUMPTION" && totalConsumption <= 0 ? "AREA" : cost.method;
      const second = cost.second && cost.method !== "CUSTOM" && cost.second.share < 1 ? cost.second : null;
      if (second) {
        // zwei Schlüssel, z. B. 50 % Fläche / 50 % Personen
        const first = Math.round(amount * Math.max(0, second.share) * 100) / 100;
        const m2: AllocationMethod = second.method === "CONSUMPTION" && totalConsumption <= 0 ? "AREA" : second.method;
        if (first !== 0) spread(cost, "full", method, first, scope, fallback, cost.keyId);
        spread(cost, "full", m2, Math.round((amount - first) * 100) / 100, scope, second.method === "CONSUMPTION" && totalConsumption <= 0, second.keyId);
      } else {
        spread(cost, "full", method, amount, scope, fallback, cost.keyId);
      }
    }
    totalUmlage += amount;
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  const clampMonths = (m: number) => Math.min(12, Math.max(0, m));

  // Eine Zeile je Mietverhältnis. Zeitkosten der Einheit werden nach aktiven
  // Monaten/12 auf die Leases verteilt (Rest = Leerstand → Vermieter, keine
  // Zeile). Verbrauchskosten werden auf die Leases der Einheit nach ihrem
  // Monatsanteil aufgeteilt (eine Lease → voll; kein taggenauer Zwischenstand).
  // Personen mit Zeitscheiben: jede Lease trägt ihre Personen-Tage, Leerstand der Vermieter.
  const lines: StatementLine[] = [];
  for (const u of units) {
    if (u.leases.length === 0) {
      lines.push({ unitId: u.id, leaseId: null, label: u.label, allocated: 0, prepayment: 0, balance: 0, items: [] });
      continue;
    }

    const shareOf = (l: LeaseSlice) => Math.min(1, Math.max(0, l.fraction ?? clampMonths(l.monthsActive) / 12));
    const sumShares = u.leases.reduce((a, l) => a + shareOf(l), 0);
    const personWeight = weightOf(u, "PERSONS");
    for (const lease of u.leases) {
      const share = shareOf(lease);
      const leasePersons = (u.personSlices ?? [])
        .filter((s) => s.leaseId === lease.id)
        .reduce((a, s) => a + s.persons * s.fraction, 0);
      const raw = unitParts[u.id].map((p) => {
        const read = p.pot === "cons" ? u.readingShares?.[p.group] : undefined;
        const factor =
          p.pot === "lease"
            ? p.byLease?.[lease.id] ?? 0
            : p.pot === "time"
            ? share
            : read
              ? read[lease.id] ?? 0
              : p.pot === "cons"
                ? sumShares > 0 ? share / sumShares : 0
                : personWeight > 0 ? leasePersons / personWeight : 0;
        return { p, factor, read: !!read, amount: p.amount * factor };
      });
      const allocated = round(raw.reduce((a, r) => a + r.amount, 0));
      const cents = roundToSum(raw.map((r) => r.amount), Math.round(allocated * 100));
      const reduction = lease.flatRate ? 0 : round(allocated * (lease.reductionShare ?? 0));
      lines.push({
        unitId: u.id,
        leaseId: lease.id,
        label: u.label,
        allocated,
        prepayment: lease.flatRate ? 0 : round(lease.prepayment),
        balance: lease.flatRate ? 0 : round(lease.prepayment - allocated + reduction),
        ...(lease.flatRate ? { flatRate: true } : {}),
        ...(reduction > 0 ? { reduction } : {}),
        items: raw.map(({ p, factor, read }, i) => ({
          costId: p.costId,
          part: p.part,
          method: p.method,
          ...(p.keyId ? { keyId: p.keyId } : {}),
          total: round(p.total),
          totalBasis: p.totalBasis,
          unitBasis: p.pot === "persons" ? leasePersons : p.unitBasis,
          leaseFactor: p.pot === "persons" ? 1 : factor,
          apportion: p.pot === "time" ? "months" : read ? "reading" : p.pot === "cons" ? "consumption" : "persons",
          amount: cents[i],
          ...(p.fallback ? { fallback: true as const } : {}),
        })),
      });
    }
  }

  return { lines, totalUmlage: round(totalUmlage), co2 };
}

const DAY = 86_400_000;
const dayOf = (d: Date) => Math.floor(d.getTime() / DAY);

/** Anteil der Tage [from, to) am Jahr in Monaten: ein voller Monat zählt 1/12, angefangene nach ihren Tagen (#282). */
function monthsShare(from: number, to: number): number {
  let months = 0;
  for (let at = from; at < to; ) {
    const d = new Date(at * DAY);
    const start = dayOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
    const next = dayOf(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
    const end = Math.min(to, next);
    months += (end - at) / (next - start);
    at = end;
  }
  return months / 12;
}

/**
 * Personen-Zeitscheiben einer Einheit im Jahr (#90) nach Personenmonaten: je Mietverhältnis die
 * Personenzahl ab Vertragsbeginn bzw. ab jeder Änderung, dazu der Leerstand. Leerstand
 * zählt mit der Personenzahl des letzten Mietverhältnisses (1 ohne Vertrag), wie bisher,
 * und wird vom Vermieter getragen.
 */
export function personSlices(
  leases: { id: string; startDate: Date; endDate: Date | null; personCount: number; occupancies?: { validFrom: Date; persons: number }[] }[],
  year: number,
  startMonth = 1,
): PersonSlice[] {
  const y0 = dayOf(new Date(Date.UTC(year, startMonth - 1, 1)));
  const y1 = dayOf(new Date(Date.UTC(year + 1, startMonth - 1, 1))); // exklusiv
  const slices: PersonSlice[] = [];
  let leased = 0;
  for (const l of leases) {
    const from = Math.max(y0, dayOf(l.startDate));
    const to = Math.min(y1, l.endDate ? dayOf(l.endDate) + 1 : y1);
    if (to <= from) continue;
    // Abschnitte zwischen Vertragsbeginn und den Änderungen
    const changes = [...(l.occupancies ?? [])].sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime());
    let persons = l.personCount;
    let cursor = from;
    for (const c of changes) {
      const at = dayOf(c.validFrom);
      if (at <= cursor) {
        persons = c.persons;
        continue;
      }
      if (at >= to) break;
      slices.push({ leaseId: l.id, persons, fraction: monthsShare(cursor, at) });
      cursor = at;
      persons = c.persons;
    }
    slices.push({ leaseId: l.id, persons, fraction: monthsShare(cursor, to) });
    leased += monthsShare(from, to);
  }
  const vacant = 1 - leased;
  if (vacant > 1e-9) slices.push({ leaseId: null, persons: leases.at(-1)?.personCount ?? 1, fraction: vacant });
  return slices;
}

/**
 * Zeitanteil eines Mietverhältnisses am Abrechnungsjahr (#108). Beginnt und endet es an
 * Monatsgrenzen, wie bisher Monate/12 ("7/12"); bei Ein- oder Auszug im Monat nach Tagen
 * ("139/365 Tage"), damit bei Mieterwechsel am 15. nicht beide den ganzen Monat tragen.
 */
export function leaseYearShare(start: Date, end: Date | null, year: number, startMonth = 1): { fraction: number; label: string } {
  const y0 = dayOf(new Date(Date.UTC(year, startMonth - 1, 1)));
  const y1 = dayOf(new Date(Date.UTC(year + 1, startMonth - 1, 1)));
  const from = Math.max(y0, dayOf(start));
  const to = Math.min(y1, end ? dayOf(end) + 1 : y1); // exklusiv
  const days = Math.max(0, to - from);
  const onFirst = (d: number) => new Date(d * DAY).getUTCDate() === 1;
  if (days === 0 || (onFirst(from) && onFirst(to))) {
    const m = monthsActiveInYear(start, end, year, startMonth);
    return { fraction: m / 12, label: `${m}/12` };
  }
  return { fraction: days / (y1 - y0), label: `${days}/${y1 - y0} Tage` };
}

/**
 * Zeitgewichteter Wert eines eigenen Schlüssels im Abrechnungszeitraum (WISO: Wert „ab“ Datum).
 * Werte vor Beginn gelten bis zur nächsten Änderung. Der erste Wert gilt auch für die Zeit davor: sonst
 * hinge die Verteilung daran, wann er erfasst wurde. Kam etwas später dazu, vorher 0 eintragen.
 */
export function keyValueInYear(values: { validFrom: Date; value: number }[], year: number, startMonth = 1): number {
  const y0 = dayOf(new Date(Date.UTC(year, startMonth - 1, 1)));
  const y1 = dayOf(new Date(Date.UTC(year + 1, startMonth - 1, 1)));
  const sorted = [...values].sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime());
  let sum = 0;
  for (let i = 0; i < sorted.length; i++) {
    const from = i === 0 ? y0 : Math.max(y0, dayOf(sorted[i].validFrom));
    const to = Math.min(y1, i + 1 < sorted.length ? dayOf(sorted[i + 1].validFrom) : y1);
    if (to > from) sum += sorted[i].value * (to - from);
  }
  return sum / (y1 - y0);
}
