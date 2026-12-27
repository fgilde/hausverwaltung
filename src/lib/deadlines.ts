// Fristenkalender: Fristen aus den Stammdaten ableiten (Vertragsende, Staffel, frühestes
// Mieterhöhungsverlangen, Abrechnungsfrist, Versicherungsende, Aufgaben, Wartungen).
// Reine Funktion, damit Kalenderseite und ICS-Abo dieselben Fristen zeigen.

import { noticeDeadline } from "@/lib/contracts";
import { lastRentChange, type RentStep } from "@/lib/rent-increase";
import { billingPeriod } from "@/lib/billing-period";

export type DeadlineKind =
  | "LEASE_END"
  | "RENT_STEP"
  | "RENT_INCREASE"
  | "STATEMENT_DUE"
  | "INSURANCE_END"
  | "TASK_DUE"
  | "MAINTENANCE"
  | "CONTRACT_END"
  | "CONTRACT_NOTICE"
  | "LEASE_START"
  | "RENT_NEW"
  | "TICKET_VISIT"
  | "TICKET_DUE"
  | "TICKET_REMINDER"
  | "LOAN_FIXED"
  | "METER_CALIBRATION"
  | "BANK_CONSENT"
  | "PAYMENT_REVIEW";

/** Gruppen im Kalender: Farbe und Ein-/Ausblenden. */
export type CalendarGroup = "appointment" | "lease" | "maintenance" | "meeting" | "deadline";
export const CALENDAR_GROUPS: CalendarGroup[] = ["appointment", "lease", "maintenance", "meeting", "deadline"];
export function deadlineGroup(kind: DeadlineKind): CalendarGroup {
  if (kind === "MAINTENANCE" || kind.startsWith("TICKET_")) return "maintenance";
  return kind.startsWith("LEASE_") || kind.startsWith("RENT_") ? "lease" : "deadline";
}

export type Deadline = {
  kind: DeadlineKind;
  date: Date; // ganztägig, UTC-Mitternacht
  /** Platzhalter für den Text (deadline.<kind>) */
  params: Record<string, string | number>;
  href: string;
  id: string; // stabil, für ICS-UID
};

export type DeadlineLease = {
  id: string;
  startDate: Date;
  endDate: Date | null;
  unit: string;
  property: string;
  adjustments: { type: string; effectiveDate: Date; newRentCold: unknown; applied: boolean; status: string | null }[];
};

export type DeadlineInput = {
  leases: DeadlineLease[];
  properties: { id: string; name: string; management: string; billingStartMonth?: number | null; leases: { startDate: Date; endDate: Date | null }[] }[];
  insurances: { id: string; insurer: string; property: string; endDate: Date | null }[];
  tasks: { id: string; title: string; dueDate: Date | null; done: boolean }[];
  maintenance: { id: string; title: string; property: string; nextDue: Date }[];
  /** Verträge mit Ende und Kündigungsfrist in Monaten */
  contracts?: { id: string; name: string; property: string; endDate: Date | null; noticeMonths: number | null }[];
  /** offene Aufträge: Handwerkertermin, Fälligkeit, Wiedervorlage */
  tickets?: { id: string; title: string; dueDate: Date | null; reminderDate: Date | null; visitAt: Date | null }[];
  loans?: { id: string; lender: string; propertyId: string; property: string; fixedUntil: Date | null }[];
  /** eingebaute Zähler; gleicher Ablauf im selben Objekt ist eine Frist */
  meters?: { propertyId: string; property: string; calibratedUntil: Date | null }[];
  bankLinks?: { id: string; bank: string; validUntil: Date | null }[];
  /** Umsätze „Zur Prüfung“ mit Wiedervorlage */
  payments?: { id: string; title: string; dueAt: Date | null }[];
};

const day = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addMonths = (d: Date, n: number) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate()));

/**
 * Frühester Tag für ein Mieterhöhungsverlangen nach § 558 BGB (ein Jahr nach der letzten Änderung).
 * Null, wenn § 558 nicht gilt (Staffel- oder Indexmiete, §§ 557a Abs. 3, 557b Abs. 2) oder schon
 * eine Erhöhung läuft.
 */
export function earliestRentIncreaseRequest(lease: DeadlineLease): Date | null {
  if (lease.adjustments.some((a) => a.type === "STAFFEL" || a.type === "INDEX")) return null;
  if (lease.adjustments.some((a) => a.type === "ZUSTIMMUNG" && (a.status === "ENTWURF" || a.status === "ANGEFRAGT"))) return null;
  const steps: RentStep[] = lease.adjustments
    .filter((a) => a.applied || (a.type === "ZUSTIMMUNG" && a.status === "ZUGESTIMMT"))
    .map((a) => ({ effectiveDate: a.effectiveDate, newRentCold: Number(a.newRentCold) }));
  return addMonths(day(lastRentChange(lease.startDate, steps, new Date(8.64e15))), 12);
}

/** Alle Fristen mit Datum in [from, to], nach Datum sortiert. */
export function collectDeadlines(input: DeadlineInput, from: Date, to: Date): Deadline[] {
  const out: Deadline[] = [];
  const add = (d: Deadline) => {
    if (d.date >= day(from) && d.date <= to) out.push(d);
  };

  for (const l of input.leases) {
    const where = { unit: l.unit, property: l.property };
    add({ kind: "LEASE_START", date: day(l.startDate), params: where, href: `/leases/${l.id}`, id: `lease-start-${l.id}` });
    if (l.endDate) add({ kind: "LEASE_END", date: day(l.endDate), params: where, href: `/leases/${l.id}`, id: `lease-end-${l.id}` });
    for (const a of l.adjustments) {
      if (a.type === "STAFFEL" && !a.applied)
        add({ kind: "RENT_STEP", date: day(a.effectiveDate), params: where, href: `/leases/${l.id}`, id: `step-${l.id}-${day(a.effectiveDate).toISOString().slice(0, 10)}` });
      else if (a.type !== "STAFFEL" && (a.applied || a.status === "ZUGESTIMMT"))
        add({ kind: "RENT_NEW", date: day(a.effectiveDate), params: where, href: `/leases/${l.id}`, id: `rent-new-${l.id}-${day(a.effectiveDate).toISOString().slice(0, 10)}` });
    }
    const ended = l.endDate && l.endDate < from;
    const req = ended ? null : earliestRentIncreaseRequest(l);
    if (req && (!l.endDate || req < l.endDate))
      add({ kind: "RENT_INCREASE", date: req, params: where, href: `/leases/${l.id}`, id: `increase-${l.id}` });
  }

  // Betriebskostenabrechnung: spätestens 12 Monate nach Ende des Abrechnungszeitraums (§ 556 Abs. 3 BGB).
  // Abrechnungszeitraum des Objekts (Startmonat, sonst Kalenderjahr); WEG-Objekte haben keine gesetzliche Frist.
  for (const p of input.properties) {
    if (p.management === "WEG") continue;
    for (let y = from.getUTCFullYear() - 2; y <= to.getUTCFullYear() - 1; y++) {
      const bp = billingPeriod(y, p.billingStartMonth ?? 1);
      if (!p.leases.some((l) => l.startDate < bp.endExclusive && (!l.endDate || l.endDate >= bp.start))) continue;
      const due = new Date(Date.UTC(y + 2, bp.startMonth - 1, 0));
      add({ kind: "STATEMENT_DUE", date: due, params: { property: p.name, year: bp.label }, href: `/statements`, id: `statement-${p.id}-${y}` });
    }
  }

  for (const i of input.insurances)
    if (i.endDate) add({ kind: "INSURANCE_END", date: day(i.endDate), params: { insurer: i.insurer, property: i.property }, href: `/insurance`, id: `insurance-${i.id}` });
  for (const t of input.tasks)
    if (t.dueDate && !t.done) add({ kind: "TASK_DUE", date: day(t.dueDate), params: { title: t.title }, href: `/dashboard`, id: `task-${t.id}` });
  for (const m of input.maintenance)
    add({ kind: "MAINTENANCE", date: day(m.nextDue), params: { title: m.title, property: m.property }, href: `/tickets`, id: `maintenance-${m.id}` });

  for (const c of input.contracts ?? []) {
    if (!c.endDate) continue;
    const params = { name: c.name, property: c.property };
    add({ kind: "CONTRACT_END", date: day(c.endDate), params, href: `/contracts/${c.id}`, id: `contract-end-${c.id}` });
    // letzter Tag, an dem die Kündigung zugehen muss
    if (c.noticeMonths) add({ kind: "CONTRACT_NOTICE", date: noticeDeadline(day(c.endDate), c.noticeMonths)!, params, href: `/contracts/${c.id}`, id: `contract-notice-${c.id}` });
  }

  for (const t of input.tickets ?? []) {
    const href = `/tickets?q=${encodeURIComponent(t.title)}`;
    for (const [kind, date] of [["TICKET_VISIT", t.visitAt], ["TICKET_DUE", t.dueDate], ["TICKET_REMINDER", t.reminderDate]] as const)
      if (date) add({ kind, date: day(date), params: { title: t.title }, href, id: `${kind.toLowerCase().replace("_", "-")}-${t.id}` });
  }
  for (const l of input.loans ?? [])
    if (l.fixedUntil) add({ kind: "LOAN_FIXED", date: day(l.fixedUntil), params: { lender: l.lender, property: l.property }, href: `/properties/${l.propertyId}`, id: `loan-${l.id}` });
  const meters = new Map<string, Deadline & { params: { count: number; property: string } }>();
  for (const m of input.meters ?? []) {
    if (!m.calibratedUntil) continue;
    const date = day(m.calibratedUntil);
    const id = `meter-${m.propertyId}-${date.toISOString().slice(0, 10)}`;
    const d = meters.get(id);
    if (d) d.params.count++;
    else meters.set(id, { kind: "METER_CALIBRATION", date, params: { count: 1, property: m.property }, href: `/properties/${m.propertyId}/meters`, id });
  }
  meters.forEach(add);
  for (const b of input.bankLinks ?? [])
    if (b.validUntil) add({ kind: "BANK_CONSENT", date: day(b.validUntil), params: { bank: b.bank }, href: `/finances?tab=accounts`, id: `bank-${b.id}` });
  for (const p of input.payments ?? [])
    if (p.dueAt) add({ kind: "PAYMENT_REVIEW", date: day(p.dueAt), params: { title: p.title }, href: `/finances/review?view=flagged&id=${p.id}`, id: `payment-review-${p.id}` });

  return out.sort((a, b) => +a.date - +b.date || a.kind.localeCompare(b.kind));
}
