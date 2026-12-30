import { prisma } from "@/lib/prisma";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import type { ApiPrincipal } from "@/lib/api-auth";
import { ApiWriteError, actorOf, apiUpdate, DOCUMENT_FIELDS, documentPatch, patchTicket } from "@/lib/api-write";
import { describeParams, runAction, type ActionOp } from "@/lib/api-actions";
import { ACTION_OPS } from "@/lib/api-action-defs";
import { READ_OPS } from "@/lib/api-read-ops";
import { deleteFile, saveFile } from "@/lib/storage";
import { deliverEmail, updateEmailDraft } from "@/server/outbox";
import { importCamtStatement } from "@/lib/bank-booking";
import { invoiceCurrency, isEInvoice, parseEInvoice } from "@/lib/adapters/erechnung";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB } from "@/lib/upload-limit";
import { monthCharges, NK_PREPAYMENT_DESC, type RentReductionLike } from "@/lib/rent-components";
import { DUNNING_FEE } from "@/lib/dunning";
import { assignPayment, editPayment } from "@/lib/payment-edit";
import { answerRentIncrease, createRentIncrease } from "@/lib/rent-increase-db";
import { assignSubcommunityUnits } from "@/lib/subcommunity";
import { exchangeMeter } from "@/lib/meter-exchange";
import { recordReading, type ReadingInput } from "@/lib/meter-readings";
import { fetchUrl, UrlFetchError } from "@/lib/url-fetch";
import { ocrDocument, OcrError, queueOcr } from "@/lib/ocr";
import { DOCUMENT_CATEGORIES, emailSchema, rentIncreaseSchema } from "@/lib/schemas";
import { DocumentFileError, replaceDocumentFile } from "@/lib/document-file";
import { audit } from "@/lib/audit";

// Dedizierte Operationen (kein reines CRUD) für REST-API + MCP.
// Fachlogik gespiegelt aus den Server Actions, aber Bearer-Auth statt Session.

type Args = Record<string, unknown>;
type Op = {
  description: string;
  params: Record<string, string>; // Name → Kurzbeschreibung (für Discovery/MCP)
  required?: string[];
  adminOnly?: boolean;
  readOnly?: boolean;
  run: (p: ApiPrincipal, a: Args) => Promise<unknown>;
};

const s = (v: unknown) => (v == null ? undefined : String(v));
const need = (a: Args, k: string) => {
  const v = a[k];
  if (v == null || v === "") throw new ApiWriteError(`${k} erforderlich`, 400);
  return v;
};

/**
 * Flächenmodell-Miete: je aktiver (nicht-outdoor) Teilfläche mit m²-Preis eine
 * Monats-Sollstellung (Fläche·Preis). Dedup über @@unique(areaAllocationId, period).
 * Gibt Anzahl neu erzeugter Sollstellungen zurück.
 */
export async function generateAreaCharges(tenantId: string, first: Date, due: Date, last: Date): Promise<number> {
  const props = await prisma.property.findMany({
    where: { tenantId, areaModel: true },
    select: {
      areaAllocations: {
        where: { outdoor: false, pricePerSqm: { not: null }, from: { lte: last }, OR: [{ to: null }, { to: { gte: first } }] },
        select: { id: true, leaseId: true, label: true, area: true, pricePerSqm: true },
      },
    },
  });
  let created = 0;
  for (const p of props) {
    for (const a of p.areaAllocations) {
      const amount = Number(a.area) * Number(a.pricePerSqm);
      if (amount <= 0) continue;
      try {
        await prisma.charge.create({
          data: {
            tenantId,
            areaAllocationId: a.id,
            leaseId: a.leaseId ?? null,
            type: "MIETE",
            period: first,
            dueDate: due,
            amount: Math.round(amount * 100) / 100,
            description: a.label ?? "Flächenmiete",
          },
        });
        created++;
      } catch {
        // Unique-Verletzung → für diese Teilfläche/Periode existiert bereits eine Sollstellung
      }
    }
  }
  return created;
}


/**
 * Miet-Sollstellungen aller im Monat aktiven Verträge (#108 anteilig, #109 getrennt).
 * Dedup: ein Vertrag mit Miet- oder NK-Vorauszahlungs-Sollstellung im Monat wird übersprungen.
 * Mit `leaseId` nur für diesen Vertrag.
 */
export async function generateLeaseCharges(tenantId: string, first: Date, last: Date, due: Date, leaseId?: string): Promise<number> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { splitRentCharges: true } });
  const leases = await prisma.lease.findMany({
    where: { tenantId, ...(leaseId ? { id: leaseId } : {}), startDate: { lte: last }, OR: [{ endDate: null }, { endDate: { gte: first } }] },
    include: {
      components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } },
      adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } }, // Staffel zum Datum (#151)
      reductions: { select: { from: true, to: true, pct: true, amount: true, warm: true } },
      charges: {
        where: { period: first, OR: [{ type: "MIETE" }, { type: "NEBENKOSTEN", description: { startsWith: NK_PREPAYMENT_DESC } }] },
        select: { id: true },
      },
    },
  });
  let created = 0;
  for (const l of leases) {
    if (l.charges.length > 0) continue; // schon vorhanden
    for (const c of monthCharges(l, first.getUTCFullYear(), first.getUTCMonth(), !!tenant?.splitRentCharges)) {
      await prisma.charge.create({ data: { tenantId, leaseId: l.id, type: c.type, period: first, dueDate: due, amount: c.amount, description: c.description } });
      created++;
    }
  }
  return created;
}

/**
 * Minderung geändert: schon erzeugte Miet-Sollstellungen des Vertrags nachziehen. Angefasst wird nur,
 * was noch dem Betrag vor der Änderung entspricht; von Hand geänderte Sollstellungen bleiben.
 */
export async function syncReductionCharges(tenantId: string, leaseId: string, before: RentReductionLike[]): Promise<number> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { splitRentCharges: true } });
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, tenantId },
    include: {
      components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } },
      adjustments: { select: { type: true, effectiveDate: true, newRentCold: true, applied: true, status: true } },
      reductions: { select: { from: true, to: true, pct: true, amount: true, warm: true } },
      charges: {
        where: { OR: [{ type: "MIETE" }, { type: "NEBENKOSTEN", description: { startsWith: NK_PREPAYMENT_DESC } }] },
        select: { id: true, type: true, period: true, amount: true },
      },
    },
  });
  if (!lease) return 0;
  let changed = 0;
  for (const c of lease.charges) {
    if (lease.charges.filter((o) => o.type === c.type && +o.period === +c.period).length !== 1) continue;
    const at = (reductions: RentReductionLike[]) =>
      monthCharges({ ...lease, reductions }, c.period.getUTCFullYear(), c.period.getUTCMonth(), !!tenant?.splitRentCharges).find((m) => m.type === c.type);
    const old = at(before)?.amount ?? 0;
    const now = at(lease.reductions);
    if (Math.abs(old - Number(c.amount)) >= 0.005) continue;
    const amount = now?.amount ?? 0;
    if (Math.abs(amount - old) < 0.005) continue;
    await prisma.charge.update({ where: { id: c.id }, data: { amount, description: now?.description ?? null } });
    changed++;
  }
  return changed;
}

/** Sollstellungslauf eines Monats (m = 1..12): Verträge und Teilflächen, fällig am 3. Bereits vorhandene bleiben. */
export async function chargeMonth(tenantId: string, y: number, m: number): Promise<number> {
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  const due = new Date(Date.UTC(y, m - 1, 3));
  return (await generateLeaseCharges(tenantId, first, last, due)) + (await generateAreaCharges(tenantId, first, due, last));
}

/** Zuordnungen und Angaben eines Dokuments, die upload_document gleich mitsetzt. */
const UPLOAD_EXTRA = Object.fromEntries(DOCUMENT_FIELDS.filter((k) => !["name", "category", "propertyId", "unitId", "personId"].includes(k)).map((k) => [k, "optional"]));

/** Einstellung nur ändern, wenn gesendet; null oder "" leert sie. */
const sent = (a: Args, map: Record<string, string>) =>
  Object.fromEntries(Object.entries(map).filter(([k]) => a[k] !== undefined).map(([k, col]) => [col, a[k] === null || a[k] === "" ? null : String(a[k])]));

const BASE: Record<string, Op> = {
  run_charge_generation: {
    description: "Sollstellungslauf: erzeugt für alle aktiven Mietverträge die Miet-Sollstellung des Monats, bei Ein-/Auszug im Monat anteilig nach Tagen; mit der Einstellung \"Kaltmiete und Nebenkosten getrennt\" zwei Posten (MIETE, NEBENKOSTEN). Bereits vorhandene bleiben. month = YYYY-MM.",
    params: { month: "Abrechnungsmonat YYYY-MM" },
    required: ["month"],
    run: async (p, a) => {
      const month = String(need(a, "month"));
      if (!/^\d{4}-\d{2}$/.test(month)) throw new ApiWriteError("month muss YYYY-MM sein", 400);
      const [y, m] = month.split("-").map(Number);
      return { created: await chargeMonth(p.tenantId, y, m) };
    },
  },

  run_dunning: {
    description: "Mahnlauf: für alle überfälligen, nicht voll bezahlten Sollstellungen die nächste Mahnstufe (max. 3) anlegen. Optional auf ein Objekt (propertyId) begrenzen.",
    params: { propertyId: "optional: nur dieses Objekt" },
    run: async (p, a) => {
      const propertyId = s(a.propertyId);
      const now = new Date();
      const charges = await prisma.charge.findMany({
        where: {
          tenantId: p.tenantId,
          dueDate: { lt: now },
          ...(propertyId ? { lease: { unit: { building: { propertyId } } } } : {}),
        },
        include: { payments: { select: { amount: true } }, dunnings: { select: { level: true } } },
      });
      let dunned = 0;
      for (const c of charges) {
        const open = Number(c.amount) - c.payments.reduce((x, pay) => x + Number(pay.amount), 0);
        if (open <= 0.005) continue;
        const level = c.dunnings.length + 1;
        if (level > 3) continue;
        await prisma.dunningNotice.create({ data: { tenantId: p.tenantId, chargeId: c.id, level, fee: DUNNING_FEE[level] ?? 0 } });
        dunned++;
      }
      return { dunned };
    },
  },

  apply_adjustment: {
    description: "Mietanpassung (Staffel/Index) anwenden: setzt die Kaltmiete des Vertrags auf den neuen Wert und markiert die Anpassung als angewandt. id = RentAdjustment-ID. Mieterhöhung mit Zustimmung (ZUSTIMMUNG) erst nach Zustimmung.",
    params: { id: "RentAdjustment-ID" },
    required: ["id"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      const adj = await prisma.rentAdjustment.findFirst({ where: { id, tenantId: p.tenantId } });
      if (!adj) throw new ApiWriteError("Anpassung nicht gefunden", 404);
      if (adj.type === "ZUSTIMMUNG" && adj.status !== "ZUGESTIMMT") throw new ApiWriteError("Mieterhöhung erst nach Zustimmung anwenden (answer_rent_increase)", 400);
      await prisma.$transaction([
        prisma.lease.update({ where: { id: adj.leaseId }, data: { rentCold: adj.newRentCold } }),
        prisma.rentAdjustment.update({ where: { id: adj.id }, data: { applied: true } }),
      ]);
      return { id, applied: true, newRentCold: Number(adj.newRentCold) };
    },
  },

  create_rent_increase: {
    description:
      "Mieterhöhung bis zur ortsüblichen Vergleichsmiete mit Zustimmung des Mieters anlegen (#155, § 558 BGB), Status ENTWURF. Prüft Sperrfrist (Miete zum effectiveDate seit 15 Monaten unverändert) und Kappungsgrenze (Objekt: rentCapPercent 20 bzw. 15 % gegenüber der Miete drei Jahre vorher; capBase = diese Miete, sonst aus den erfassten Anpassungen). Anfrage per E-Mail/Brief in der Oberfläche am Vertrag; Antwort mit answer_rent_increase.",
    params: { leaseId: "Lease-ID", effectiveDate: "geplant ab YYYY-MM-DD", newRentCold: "neue Kaltmiete", reason: "Begründung, z. B. Mietspiegel", capBase: "optional: Kaltmiete drei Jahre vorher", note: "optional" },
    required: ["leaseId", "effectiveDate", "newRentCold", "reason"],
    run: async (p, a) => {
      const s = (v: unknown) => (v == null ? undefined : String(v));
      const r = rentIncreaseSchema.safeParse({ leaseId: s(a.leaseId), effectiveDate: s(a.effectiveDate), newRentCold: s(a.newRentCold), reason: s(a.reason), capBase: s(a.capBase), note: s(a.note) });
      if (!r.success) throw new ApiWriteError(r.error.issues[0]?.message ?? "Ungültige Eingabe", 400);
      const c = await createRentIncrease(p.tenantId, r.data);
      if ("error" in c) throw new ApiWriteError(c.error, c.error === "Vertrag nicht gefunden" ? 404 : 400);
      return { id: c.id, status: "ENTWURF" };
    },
  },

  answer_rent_increase: {
    description:
      "Stand einer Mieterhöhung mit Zustimmung setzen (#155): status ANGEFRAGT (Verlangen ging außerhalb raus), ZUGESTIMMT oder ABGELEHNT; receivedAt = Zugang beim Mieter (YYYY-MM-DD, sonst aus E-Mail-Versand bzw. Briefzustellung). Bei ZUGESTIMMT gilt die neue Miete ab Beginn des dritten Kalendermonats nach Zugang (§ 558b BGB) und wird dann automatisch angewandt.",
    params: { id: "RentAdjustment-ID", status: "ANGEFRAGT | ZUGESTIMMT | ABGELEHNT", receivedAt: "optional YYYY-MM-DD" },
    required: ["id", "status"],
    run: async (p, a) => {
      const status = String(need(a, "status"));
      if (status !== "ANGEFRAGT" && status !== "ZUGESTIMMT" && status !== "ABGELEHNT") throw new ApiWriteError("status: ANGEFRAGT, ZUGESTIMMT oder ABGELEHNT", 400);
      const receivedAt = a.receivedAt ? new Date(String(a.receivedAt)) : undefined;
      if (receivedAt && Number.isNaN(receivedAt.getTime())) throw new ApiWriteError("receivedAt: ungültiges Datum", 400);
      const r = await answerRentIncrease(p.tenantId, String(need(a, "id")), { status, receivedAt });
      if ("error" in r) throw new ApiWriteError(r.error, r.error === "Mieterhöhung nicht gefunden" ? 404 : 400);
      const adj = await prisma.rentAdjustment.findUnique({ where: { id: String(a.id) }, select: { status: true, effectiveDate: true } });
      return { id: String(a.id), status: adj?.status, effectiveDate: adj?.effectiveDate.toISOString().slice(0, 10) };
    },
  },

  advance_maintenance: {
    description: "Wartungsvertrag fortschreiben: nächste Fälligkeit um das Intervall verschieben. id = MaintenanceContract-ID.",
    params: { id: "MaintenanceContract-ID" },
    required: ["id"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      const mc = await prisma.maintenanceContract.findFirst({ where: { id, tenantId: p.tenantId } });
      if (!mc) throw new ApiWriteError("Wartungsvertrag nicht gefunden", 404);
      const next = new Date(mc.nextDue);
      next.setMonth(next.getMonth() + mc.intervalMonths);
      await prisma.maintenanceContract.update({ where: { id: mc.id }, data: { nextDue: next } });
      return { id, nextDue: next.toISOString().slice(0, 10) };
    },
  },

  add_ticket_time: {
    description: "Zeiterfassung: Minuten auf ein Ticket buchen (addiert). id = Ticket-ID, minutes > 0.",
    params: { id: "Ticket-ID", minutes: "Minuten (>0)" },
    required: ["id", "minutes"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      const minutes = Math.trunc(Number(need(a, "minutes")));
      if (!(minutes > 0)) throw new ApiWriteError("minutes muss > 0 sein", 400);
      const res = await prisma.ticket.updateMany({ where: { id, tenantId: p.tenantId }, data: { timeSpentMin: { increment: minutes } } });
      if (res.count === 0) throw new ApiWriteError("Ticket nicht gefunden", 404);
      return { id, added: minutes };
    },
  },

  add_ticket_update: {
    description: "Kommentar zu einem Ticket in den Verlauf schreiben (Autor = API-Benutzer), optional mit Statuswechsel und Handwerkertermin (visitAt YYYY-MM-DDTHH:MM, null = absagen). Hat das Ticket einen Melder (Portal-Mieter), wird er wie in der Oberfläche benachrichtigt, außer notifyReporter = false. Den Verlauf liefert list_tickets (updates).",
    params: { ticketId: "Ticket-ID", message: "Kommentar", status: "optional: OFFEN|IN_ARBEIT|WARTEND|ERLEDIGT", visitAt: "optional: Handwerkertermin", notifyReporter: "optional: false = Melder nicht benachrichtigen" },
    required: ["ticketId", "message"],
    run: async (p, a) => {
      const ticketId = String(need(a, "ticketId"));
      const body: Args = { reporterMessage: need(a, "message") };
      for (const k of ["status", "visitAt"]) if (k in a) body[k] = a[k];
      return patchTicket(p, ticketId, body, a.notifyReporter !== false && a.notifyReporter !== "false");
    },
  },

  toggle_task: {
    description: "Aufgabe erledigt/offen umschalten. id = Task-ID.",
    params: { id: "Task-ID" },
    required: ["id"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      const task = await prisma.task.findFirst({ where: { id, tenantId: p.tenantId } });
      if (!task) throw new ApiWriteError("Aufgabe nicht gefunden", 404);
      await prisma.task.update({ where: { id: task.id }, data: { done: !task.done } });
      return { id, done: !task.done };
    },
  },

  import_camt: {
    description: "Bank-Import camt.053: XML-Kontoauszug einlesen und Buchungen anlegen. Schon vorhandene Buchungen werden übersprungen: gleiche Bankreferenz (AcctSvcrRef) oder gleicher Tag, Betrag und Verwendungszweck auf demselben Konto, wobei Umlaut-Schreibweisen (ö/oe/o, ß/ss), Groß-/Kleinschreibung und Leerraum egal sind; Eingänge werden einer offenen Sollstellung nur zugeordnet, wenn Betrag und Zahler (IBAN oder Name des Mieters) bzw. Zahlungskennung passen; passt keine einzelne, werden die offenen Sollstellungen desselben Vertrags und Monats (z. B. Kaltmiete + Nebenkosten getrennt) gemeinsam zugeordnet, wenn ihre Summe dem Betrag entspricht (#167). xml = Dateiinhalt, accountId optional.",
    params: { xml: "camt.053 XML-Inhalt", accountId: "optional: Zielkonto-ID" },
    required: ["xml"],
    run: async (p, a) => {
      const r = await importCamtStatement(p.tenantId, s(a.accountId) ?? null, String(need(a, "xml")));
      if ("error" in r) throw new ApiWriteError(r.error, 400);
      return r;
    },
  },

  split_payment: {
    description: "Zahlung aufteilen (#131), z. B. Überzahlung: amount (kleiner als der Betrag der Zahlung) wird als eigene Buchung der Sollstellung chargeId zugeordnet, der Rest bleibt an der Zahlung. Nur Eingänge. Löschen des Teilbetrags (delete_record payment) gibt ihn an die Zahlung zurück. Zuordnung ändern/lösen: update_record payment {chargeId} bzw. {chargeId: null}; mehrere Sollstellungen auf einmal: assign_payment.",
    params: { id: "Payment-ID", amount: "Teilbetrag", chargeId: "Sollstellung für den Teilbetrag" },
    required: ["id", "amount", "chargeId"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      const r = await editPayment(p.tenantId, id, { split: { amount: Number(need(a, "amount")), chargeId: String(need(a, "chargeId")) } });
      if ("error" in r) throw new ApiWriteError(r.error, r.error === "Buchung nicht gefunden" ? 404 : 400);
      return { id, splitId: r.splitId };
    },
  },

  assign_payment: {
    description: "Zahlung einer oder mehreren Sollstellungen zuordnen (#106), z. B. eine Überweisung für Kaltmiete und Nebenkosten: allocations = [{chargeId, amount}], Summe höchstens der Betrag laut Bank. Je Sollstellung entsteht eine Teilbuchung, ein Rest bleibt als Teilbuchung ohne Sollstellung. Ersetzt bestehende Zuordnungen und Teilbeträge der Zahlung; leeres Array löst alle. Nur Eingänge.",
    params: { id: "Payment-ID (auch eine Teilbuchung)", allocations: "Array von {chargeId, amount}" },
    required: ["id", "allocations"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      if (!Array.isArray(a.allocations)) throw new ApiWriteError("allocations: Array erwartet", 400);
      const allocations = (a.allocations as unknown[]).map((x) => {
        const o = (x ?? {}) as Record<string, unknown>;
        return { chargeId: String(o.chargeId ?? ""), amount: Number(o.amount) };
      });
      const r = await assignPayment(p.tenantId, id, allocations);
      if ("error" in r) throw new ApiWriteError(r.error, r.error === "Buchung nicht gefunden" ? 404 : 400);
      return { id, paymentIds: r.ids };
    },
  },

  assign_subcommunity_units: {
    description: "Einheiten einer Untergemeinschaft setzen (#134): unitIds werden zugeordnet (auch aus einer anderen Untergemeinschaft), alle übrigen Einheiten dieser Untergemeinschaft gelöst. Nur Einheiten desselben Objekts. Leeres Array löst alle.",
    params: { id: "Subcommunity-ID", unitIds: "Array von Unit-IDs" },
    required: ["id", "unitIds"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      if (!Array.isArray(a.unitIds)) throw new ApiWriteError("unitIds: Array erwartet", 400);
      const unitIds = [...new Set((a.unitIds as unknown[]).map(String))];
      const sub = await prisma.subcommunity.findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true, propertyId: true } });
      if (!sub) throw new ApiWriteError("Untergemeinschaft nicht gefunden", 404);
      const inScope = await prisma.unit.count({ where: { tenantId: p.tenantId, building: { propertyId: sub.propertyId }, id: { in: unitIds } } });
      if (inScope !== unitIds.length) throw new ApiWriteError("unitIds: Einheit nicht gefunden oder aus einem anderen Objekt", 400);
      await assignSubcommunityUnits(p.tenantId, sub.propertyId, sub.id, unitIds);
      return { id, unitIds };
    },
  },

  record_readings: {
    description: "Zählerstände per Zählernummer oder Funk-ID speichern (#146), z. B. von einem Gateway oder Ablesedienst. readings = Liste {meter, date, value, reason?, note?} (max. 1000): meter = serialNo oder radioId des Zählers, date YYYY-MM-DD, reason JAHRESABLESUNG|MIETERWECHSEL|EIGENTUEMERWECHSEL|ZAEHLERTAUSCH|ZWISCHENABLESUNG. Zugeordnet wird der am Ablesetag eingebaute Zähler, mit propertyId nur in diesem Objekt. Gleicher Zähler, Tag und Stand wird nicht doppelt angelegt (duplicate), erneutes Senden ist also unschädlich. Ergebnis je Zeile: ok + id/meterId oder code (meterNotFound, meterAmbiguous, conflict = anderer Stand am selben Tag, invalid, required).",
    params: { readings: "[{meter, date, value, reason?, note?}]", propertyId: "optional: nur Zähler dieses Objekts" },
    required: ["readings"],
    run: async (p, a) => {
      const list = need(a, "readings");
      if (!Array.isArray(list) || list.length === 0) throw new ApiWriteError("readings: Liste mit mindestens einer Ablesung", 400);
      if (list.length > 1000) throw new ApiWriteError("readings: höchstens 1000 je Aufruf", 400);
      const propertyId = s(a.propertyId);
      if (propertyId && !(await prisma.property.findFirst({ where: { id: propertyId, tenantId: p.tenantId }, select: { id: true } }))) {
        throw new ApiWriteError("propertyId: nicht gefunden", 400);
      }
      const results = [];
      for (const r of list as ReadingInput[]) results.push(await recordReading(p.tenantId, r ?? ({} as ReadingInput), propertyId));
      const created = results.filter((r) => r.ok && !r.duplicate).length;
      return { created, duplicates: results.filter((r) => r.ok && r.duplicate).length, failed: results.filter((r) => !r.ok).length, results };
    },
  },

  exchange_meter: {
    description: "Zählerwechsel (#141): am alten Zähler meterId Endstand finalValue zum date ablesen und ausbauen, neuen Zähler gleicher Art an derselben Einheit mit serialNo und Anfangsstand initialValue einbauen und verknüpfen (replacesId). list_meters zeigt danach den alten als inaktiv (removedAt), den neuen als aktiv (installedAt). Die Abrechnung addiert beide Teilverbräuche.",
    params: { meterId: "alter Zähler", date: "Wechseldatum YYYY-MM-DD", finalValue: "Endstand alter Zähler", serialNo: "Zählernummer neuer Zähler", initialValue: "Anfangsstand neuer Zähler" },
    required: ["meterId", "date", "finalValue", "serialNo", "initialValue"],
    run: async (p, a) => {
      const meterId = String(need(a, "meterId"));
      const r = await exchangeMeter(p.tenantId, meterId, {
        date: new Date(String(need(a, "date"))), finalValue: Number(need(a, "finalValue")),
        serialNo: String(need(a, "serialNo")), initialValue: Number(need(a, "initialValue")),
      });
      if ("error" in r) throw new ApiWriteError(r.error, r.error === "Zähler nicht gefunden" ? 404 : 400);
      return { id: r.id, replacesId: meterId };
    },
  },

  send_email: {
    description: "E-Mail anlegen und sofort versenden (nutzt die SMTP-Konfiguration; ohne SMTP bleibt sie im Postausgang). toAddress kommagetrennt, documentIds optional als Anhänge aus der Ablage. draft: true legt sie nur als Entwurf in den Postausgang, ohne Versand; ändern mit update_email_draft.",
    params: { toAddress: "Empfänger (kommagetrennt)", subject: "Betreff", body: "Text", cc: "optional", bcc: "optional", documentIds: "optional: Array von Dokument-IDs", draft: "optional: true = nur Entwurf, nicht senden" },
    required: ["toAddress", "subject", "body"],
    run: async (p, a) => {
      const toAddress = String(need(a, "toAddress"));
      const subject = String(need(a, "subject"));
      const body = String(need(a, "body"));
      const docIds = Array.isArray(a.documentIds) ? (a.documentIds as unknown[]).map(String) : [];
      if (docIds.length) {
        const count = await prisma.document.count({ where: { id: { in: docIds }, tenantId: p.tenantId } });
        if (count !== docIds.length) throw new ApiWriteError("Dokument nicht gefunden", 400);
      }
      const msg = await prisma.emailMessage.create({
        data: {
          tenantId: p.tenantId, toAddress, cc: s(a.cc) ?? null, bcc: s(a.bcc) ?? null, subject, body,
          status: "ENTWURF", attachments: { create: docIds.map((documentId) => ({ documentId })) },
        },
        select: { id: true },
      });
      if (a.draft === true || a.draft === "true") return { id: msg.id, status: "ENTWURF" };
      // API sendet bewusst sofort (am Postausgang vorbei, #79)
      const error = await deliverEmail(p.tenantId, msg.id);
      return error ? { id: msg.id, status: "FEHLER", error } : { id: msg.id, status: "GESENDET" };
    },
  },

  update_email_draft: {
    description: "E-Mail-Entwurf oder fehlgeschlagene E-Mail ändern (#244), ohne Versand; danach Status ENTWURF. Nur angegebene Felder ändern sich, cc/bcc leer = entfernen, documentIds ersetzt alle Anhänge (leeres Array entfernt sie). body ist reiner Text und ersetzt auch eine formatierte Fassung. Geplante, gerade gesendete und versendete E-Mails werden abgelehnt.",
    params: { id: "EmailMessage-ID (aus send_email)", toAddress: "optional: Empfänger (kommagetrennt)", subject: "optional", body: "optional: Text", cc: "optional", bcc: "optional", documentIds: "optional: Array von Dokument-IDs" },
    required: ["id"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      const given = Object.fromEntries(["toAddress", "cc", "bcc", "subject", "body"].filter((k) => a[k] !== undefined).map((k) => [k, s(a[k]) ?? ""]));
      const r = emailSchema.partial().safeParse(given);
      if (!r.success) throw new ApiWriteError(`${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`, 400);
      if (a.documentIds !== undefined && !Array.isArray(a.documentIds)) throw new ApiWriteError("documentIds: Array erwartet", 400);
      const error = await updateEmailDraft(
        actorOf(p), id,
        {
          ...r.data,
          ...("cc" in given ? { cc: r.data.cc ?? null } : {}),
          ...("bcc" in given ? { bcc: r.data.bcc ?? null } : {}),
          ...("body" in given ? { html: null } : {}),
        },
        a.documentIds?.map(String),
      );
      if (error) throw new ApiWriteError(error, error === "Dokument nicht gefunden" ? 400 : 409);
      return { id, status: "ENTWURF" };
    },
  },

  upload_document: {
    description: "Dokument hochladen: Inhalt als Base64 (contentBase64) oder per url laden (http/https, große Dateien; interne Adressen gesperrt). Optional Verknüpfung zu Objekt/Einheit/Person sowie zu Vertrag, Ticket, Kosten usw. und Rechnungs- bzw. Fotodaten. E-Rechnungen (XML) werden automatisch ausgelesen, gescannte PDFs per Texterkennung (OCR), wenn eingerichtet.",
    params: { name: "Dateiname (bei url optional, sonst aus der Antwort)", contentBase64: "Dateiinhalt Base64 (oder url)", url: "Datei-URL statt contentBase64", mime: "MIME-Typ (bei url optional, sonst aus der Antwort)", category: "VERTRAG|RECHNUNG|ERECHNUNG|PROTOKOLL|ABRECHNUNG|BESCHEINIGUNG|TEILUNGSERKLAERUNG|SONSTIGES", propertyId: "optional", unitId: "optional", personId: "optional", ...UPLOAD_EXTRA },
    required: [],
    run: async (p, a) => {
      const url = s(a.url)?.trim();
      if (!url && !s(a.contentBase64)) throw new ApiWriteError("contentBase64 oder url fehlt", 400);
      // Upload per URL (#148), SSRF-geschützt
      const fetched = url
        ? await fetchUrl(url, MAX_UPLOAD_BYTES).catch((e) => {
            throw e instanceof UrlFetchError ? new ApiWriteError(e.message, 400) : e;
          })
        : null;
      const name = s(a.name)?.trim() || fetched?.name;
      if (!name) throw new ApiWriteError("name fehlt", 400);
      const buffer = fetched?.data ?? Buffer.from(String(a.contentBase64), "base64");
      if (buffer.length === 0) throw new ApiWriteError("Leerer Inhalt", 400);
      if (buffer.length > MAX_UPLOAD_BYTES) throw new ApiWriteError(`Datei zu groß (max. ${MAX_UPLOAD_MB} MB)`, 400);
      const mime = s(a.mime) ?? fetched?.mime ?? "application/octet-stream";
      const category = (s(a.category) ?? "SONSTIGES") as string;
      if (!(DOCUMENT_CATEGORIES as readonly string[]).includes(category)) throw new ApiWriteError(`category: eines von ${DOCUMENT_CATEGORIES.join(", ")}`, 400);
      const rels: Array<["propertyId" | "unitId" | "personId", "property" | "unit" | "person"]> = [
        ["propertyId", "property"], ["unitId", "unit"], ["personId", "person"],
      ];
      const link: Record<string, string | null> = { propertyId: null, unitId: null, personId: null };
      for (const [field, model] of rels) {
        const id = s(a[field]);
        if (!id) continue;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const row = await (prisma as any)[model].findFirst({ where: { id, tenantId: p.tenantId }, select: { id: true } });
        if (!row) throw new ApiWriteError(`${field}: nicht gefunden`, 400);
        link[field] = id;
      }
      const more = Object.fromEntries(Object.entries(a).filter(([k, v]) => k in UPLOAD_EXTRA && v != null && v !== ""));
      if (Object.keys(more).length) documentPatch(more); // vor dem Speichern prüfen
      const storageKey = await saveFile(buffer, name);
      const eInvoice = isEInvoice(mime, name) || category === "ERECHNUNG";
      const parsed = eInvoice ? parseEInvoice(buffer, mime) : null;
      const doc = await prisma.document.create({
        data: {
          tenantId: p.tenantId, name, category: category as never, mime, size: buffer.length, storageKey, eInvoice,
          propertyId: link.propertyId, unitId: link.unitId, personId: link.personId,
          invoiceNo: parsed?.invoiceNumber ?? null, invoiceTotal: parsed?.total ?? null,
          invoiceCurrency: invoiceCurrency(parsed),
        },
      });
      if (Object.keys(more).length) {
        try {
          await apiUpdate(p, "document", doc.id, more);
        } catch (e) {
          await prisma.document.delete({ where: { id: doc.id } });
          await deleteFile(storageKey);
          throw e;
        }
      }
      queueOcr(p.tenantId, doc.id);
      return { id: doc.id, eInvoice, invoiceNo: doc.invoiceNo };
    },
  },

  replace_document_file: {
    description: "Datei eines Dokuments ersetzen (#148), z. B. durch eine OCR-Fassung einer gescannten PDF. id, Kategorie und Verknüpfungen bleiben. Große Dateien besser per PUT /api/v1/documents/{id}/content.",
    params: { id: "Dokument-ID", contentBase64: "neuer Dateiinhalt Base64", name: "optional: neuer Dateiname", mime: "optional: MIME-Typ (Standard: bisheriger)" },
    required: ["id", "contentBase64"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      try {
        const doc = await replaceDocumentFile(p.tenantId, id, Buffer.from(String(need(a, "contentBase64")), "base64"), { name: s(a.name), mime: s(a.mime) });
        if (!doc) throw new ApiWriteError("Dokument nicht gefunden", 404);
        await audit(actorOf(p), "UPDATE", "Document", id, "API: Datei ersetzt");
        return doc;
      } catch (e) {
        if (e instanceof DocumentFileError) throw new ApiWriteError(e.message, 400);
        throw e;
      }
    },
  },

  ocr_document: {
    description: "Texterkennung (OCR, #148) für eine gescannte PDF: die Datei wird durch die PDF mit Textlayer ersetzt, id, Kategorie und Verknüpfungen bleiben; danach liefert get_document_text den Text (ocr: true). Seiten mit Text bleiben unverändert. Läuft synchron, große Scans brauchen eine Weile.",
    params: { id: "Dokument-ID" },
    required: ["id"],
    run: async (p, a) => {
      const id = String(need(a, "id"));
      try {
        const r = await ocrDocument(p.tenantId, id);
        if (!r) throw new ApiWriteError("Dokument nicht gefunden", 404);
        await audit(actorOf(p), "UPDATE", "Document", id, "API: Texterkennung");
        return r;
      } catch (e) {
        if (e instanceof OcrError || e instanceof DocumentFileError) throw new ApiWriteError(e.message, 400);
        throw e;
      }
    },
  },

  update_ai_config: {
    description: "KI-Konfiguration des Mandanten ändern (nur Admin). Nur gesendete Felder ändern sich, null leert; apiKey nur zum Ändern senden.",
    params: { provider: "optional: anthropic|openai", baseUrl: "optional", model: "optional", apiKey: "optional (nur zum Ändern)" },
    adminOnly: true,
    run: async (p, a) => {
      if (a.provider && a.provider !== "anthropic" && a.provider !== "openai") throw new ApiWriteError("provider: anthropic oder openai", 400);
      const data = sent(a, { provider: "aiProvider", baseUrl: "aiBaseUrl", model: "aiModel", apiKey: "aiApiKey" });
      if (!Object.keys(data).length) throw new ApiWriteError("Keine Angaben", 400);
      await prisma.tenant.update({ where: { id: p.tenantId }, data });
      return { ok: true };
    },
  },

  update_smtp_config: {
    description: "SMTP-Konfiguration des Mandanten ändern (nur Admin). Nur gesendete Felder ändern sich, null leert; password nur zum Ändern senden.",
    params: { host: "optional: SMTP-Host", port: "optional: Port", user: "optional: Benutzer", from: "optional: Absender", secure: "optional: true|false", password: "optional (nur zum Ändern)" },
    adminOnly: true,
    run: async (p, a) => {
      const port = a.port == null || a.port === "" ? null : Number(a.port);
      if (port !== null && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new ApiWriteError("port: 1 bis 65535", 400);
      if (a.secure !== undefined && !["true", "false"].includes(String(a.secure))) throw new ApiWriteError("secure: true oder false", 400);
      const data = {
        ...sent(a, { host: "smtpHost", user: "smtpUser", from: "smtpFrom", password: "smtpPassword" }),
        ...(a.port !== undefined ? { smtpPort: port } : {}), ...(a.secure !== undefined ? { smtpSecure: String(a.secure) === "true" } : {}),
      };
      if (!Object.keys(data).length) throw new ApiWriteError("Keine Angaben", 400);
      await prisma.tenant.update({ where: { id: p.tenantId }, data });
      return { ok: true };
    },
  },
};

const fromAction = (op: ActionOp): Op => ({
  description: op.description, params: describeParams(op), required: op.required, adminOnly: op.adminOnly, readOnly: op.readOnly, run: (p, a) => runAction(p, op, a),
});
export const OPERATIONS: Record<string, Op> = {
  ...BASE,
  ...Object.fromEntries(Object.entries({ ...ACTION_OPS, ...READ_OPS }).map(([k, op]) => [k, fromAction(op)])),
};

export const OPERATION_NAMES = Object.keys(OPERATIONS);

const describeOp = (name: string) => {
  const op = OPERATIONS[name];
  return { name, description: op.description, params: op.params, required: op.required ?? [], adminOnly: !!op.adminOnly, readOnly: !!op.readOnly };
};
export const listOperations = () => OPERATION_NAMES.map(describeOp);

/** Übersicht (erster Satz und Pflichtangaben), Suche `q` oder eine Operation mit allen Parametern. */
export function findOperations(name?: string, q?: string) {
  if (name) {
    if (!Object.hasOwn(OPERATIONS, name)) throw new ApiWriteError(`Unbekannte Operation: ${name}`, 404);
    return describeOp(name);
  }
  const words = (q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) return listOperations().filter((o) => words.every((w) => `${o.name} ${o.description} ${Object.keys(o.params).join(" ")}`.toLowerCase().includes(w)));
  return listOperations().map((o) => ({ name: o.name, description: o.description.split(/(?<=[^.\s]{4}\.)\s/)[0], required: o.required, ...(o.adminOnly ? { adminOnly: true } : {}), ...(o.readOnly ? { readOnly: true } : {}) }));
}

export async function runOperation(p: ApiPrincipal, name: string, args: Args) {
  const op = Object.hasOwn(OPERATIONS, name) ? OPERATIONS[name] : undefined;
  if (!op) throw new ApiWriteError(`Unbekannte Operation: ${name}`, 404);
  if (!op.readOnly && !roleAllows(p.role, WRITE_ROLES)) throw new ApiWriteError("Keine Schreibberechtigung", 403);
  if (op.adminOnly && p.role !== "ADMIN") throw new ApiWriteError("Nur Administratoren", 403);
  const a = args ?? {};
  if (typeof a !== "object" || Array.isArray(a)) throw new ApiWriteError("Parameter als Objekt erwartet", 400);
  // nichts still übergehen: ein Tippfehler im Namen soll auffallen
  const extra = Object.keys(a).filter((k) => !Object.hasOwn(op.params, k));
  if (extra.length) throw new ApiWriteError(`Unbekannte Parameter: ${extra.join(", ")}. Möglich: ${Object.keys(op.params).join(", ") || "keine"}`, 400);
  return op.run(p, a);
}
