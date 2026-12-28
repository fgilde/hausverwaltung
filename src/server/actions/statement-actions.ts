"use server";

import { getTenantCurrency } from "@/lib/tenant-currency";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireWriter } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { money } from "@/lib/format";
import { statementPdfFor } from "@/server/statement-pdf";
import { saveFile } from "@/lib/storage";
import { ensureStatementRun, markStatementSent, reopenStatementRun, resendBlocked } from "@/server/statement-runs";
import { queueEmails } from "@/server/outbox";
import { parseDecimal, type ActionState } from "@/lib/schemas";
import { componentActive } from "@/lib/rent-components";
import { offsetCredit, settlementDue } from "@/lib/statement-run";

function parse(fd: FormData) {
  return { propertyId: String(fd.get("propertyId") ?? ""), year: Number(fd.get("year")) || new Date().getFullYear() };
}
const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
/** "2026-03-01" → UTC-Mitternacht; leer/ungültig → null */
function day(v: FormDataEntryValue | null): Date | null {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(+d) ? null : d;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Abrechnung festschreiben: Stand für PDF, Versand, Buchung und Übersicht einfrieren. */
export async function finalizeStatement(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const { propertyId, year } = parse(fd);
  if (!propertyId) return { error: "Kein Objekt" };
  const { run } = await ensureStatementRun(user.tenantId, propertyId, year, user.email);
  await audit(user, "CREATE", "StatementRun", run.id, `Abrechnung ${year} festgeschrieben`);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Festschreibung aufheben (z. B. nach Korrektur einer Kostenposition). Gebuchte Sollstellungen und Zahlungen bleiben.
 * Schon versendet: die Fassung bleibt als „überholt“ erhalten (#272), sonst wird sie verworfen.
 */
export async function unfinalizeStatement(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const { propertyId, year } = parse(fd);
  const run = await prisma.statementRun.findFirst({ where: { tenantId: user.tenantId, propertyId, year, active: true }, select: { id: true } });
  if (!run) return { error: "Nicht festgeschrieben" };
  // Verrechnete bzw. ausgezahlte Guthaben haben schon Buchungen: nach erneutem Festschreiben stünden sie wieder offen
  if (await prisma.statementRunLine.count({ where: { runId: run.id, creditStatus: { in: ["VERRECHNET", "AUSGEZAHLT"] } } }))
    return { error: "Erst die Guthaben zurücksetzen (verrechnet bzw. ausgezahlt), dann die Festschreibung aufheben" };
  if ((await reopenStatementRun(run.id)) === "superseded")
    await audit(user, "UPDATE", "StatementRun", run.id, `Abrechnung ${year} Festschreibung aufgehoben, Fassung als überholt behalten`);
  else await audit(user, "DELETE", "StatementRun", run.id, `Abrechnung ${year} Festschreibung aufgehoben`);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Bucht die Nachzahlungen (Saldo < 0) je Mietverhältnis als Sollstellung; fällig 30 Tage nach Zugang. */
export async function bookStatementCharges(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const { propertyId, year } = parse(fd);
  if (!propertyId) return { error: "Kein Objekt" };

  const { st, run } = await ensureStatementRun(user.tenantId, propertyId, year, user.email);
  const desc = `NK-Nachzahlung ${st.period.label}`; // "2025" bzw. "2025/26"
  let created = 0;

  for (const line of run.lines) {
    if (!line.leaseId || line.flatRate || Number(line.balance) >= 0 || line.chargeId) continue; // nur Nachzahlungen
    // Dedup: vor dem Festschreiben gebuchte Nachzahlung übernehmen statt doppelt zu buchen
    const exists = await prisma.charge.findFirst({
      where: { tenantId: user.tenantId, leaseId: line.leaseId, description: desc, statementLine: null },
      select: { id: true },
    });
    const chargeId =
      exists?.id ??
      (
        await prisma.charge.create({
          data: {
            tenantId: user.tenantId,
            leaseId: line.leaseId,
            type: "NEBENKOSTEN",
            // letzter Monat des Abrechnungszeitraums (Kalenderjahr: Dezember)
            period: new Date(Date.UTC(year, st.period.startMonth - 1 + 11, 1)),
            dueDate: settlementDue(line),
            amount: Math.abs(Number(line.balance)),
            description: desc,
          },
        })
      ).id;
    await prisma.statementRunLine.update({ where: { id: line.id }, data: { chargeId } });
    if (!exists) created++;
  }
  if (created > 0) await audit(user, "CREATE", "Charge", null, `${created}× ${desc}`);
  revalidatePath("/", "layout");
  return created > 0 ? { ok: true } : { error: "Keine offenen Nachzahlungen zu buchen." };
}

/** Erstellt je Mietverhältnis mit Mieter-E-Mail eine Abrechnung (PDF) im Postausgang. */
export async function emailStatementToTenants(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const { propertyId, year } = parse(fd);
  if (!propertyId) return { error: "Kein Objekt" };
  const blocked = await resendBlocked(user.tenantId, propertyId, year, fd);
  if (blocked) return { error: blocked };

  const { st, run } = await ensureStatementRun(user.tenantId, propertyId, year, user.email);
  const currency = await getTenantCurrency(user.tenantId);
  const propName = st.property?.name ?? "";
  const ids: string[] = [];
  const sentKeys: string[] = [];

  // Adressen von heute, nicht die aus dem festgeschriebenen Stand
  const persons = await prisma.person.findMany({ where: { tenantId: user.tenantId, id: { in: st.units.flatMap((u) => u.renterPersonIds) } }, select: { id: true, email: true } });
  const emailOf = new Map(persons.map((p) => [p.id, p.email]));

  for (const u of st.units) {
    const emails = u.renterPersonIds.map((id) => emailOf.get(id)).filter((e): e is string => !!e);
    if (emails.length === 0 || u.flatRate) continue; // Pauschale: keine Abrechnung (#110)
    const kind = u.balance >= 0 ? "Guthaben" : "Nachzahlung";
    // ponytail: neutrale Anrede mit Namen, bis es eine Anrede je Person gibt (#182)
    const body =
      `Guten Tag ${u.renterNames.join(" und ")},\n\n` +
      `anbei die Betriebskostenabrechnung ${st.period.label} für ${propName}, ${u.label}.\n\n` +
      `Umgelegte Kosten: ${money(u.allocated, "de", currency)}\n` +
      (u.reduction ? `Mietminderung auf die Betriebskosten: ${money(-u.reduction, "de", currency)}\n` : "") +
      `Vorauszahlungen: ${money(u.prepayment, "de", currency)}\n` +
      `Ergebnis: ${money(Math.abs(u.balance), "de", currency)} ${kind}\n\n` +
      `Mit freundlichen Grüßen\n${st.property?.tenantName ?? ""}`;

    // Einzelabrechnung mit allen Rechenschritten (#94) im Storage ablegen und als Dokument archivieren.
    // ponytail: erzeugt die PDF je Mietverhältnis einzeln; bei sehr großen Objekten einmal laden und durchreichen.
    const single = await statementPdfFor(user.tenantId, propertyId, year, u.key);
    if (!single) continue;
    const pdf = single.pdf;
    const name = `Abrechnung ${st.period.label.replace("/", "-")} - ${u.label}.pdf`;
    const storageKey = await saveFile(pdf, name);
    const doc = await prisma.document.create({
      data: {
        tenantId: user.tenantId,
        propertyId,
        unitId: u.id,
        // Mieter sieht die Abrechnung im Portal (Person und Vertrag)
        personId: u.renterPersonIds[0] ?? null,
        leaseId: u.leaseId,
        name,
        category: "ABRECHNUNG",
        mime: "application/pdf",
        size: pdf.length,
        storageKey,
      },
    });

    const msg = await prisma.emailMessage.create({
      data: {
        tenantId: user.tenantId,
        toAddress: emails.join(", "),
        subject: `Betriebskostenabrechnung ${st.period.label} · ${u.label}`,
        body,
        status: "ENTWURF",
        attachments: { create: [{ documentId: doc.id }] },
      },
    });
    ids.push(msg.id);
    sentKeys.push(u.key);
  }
  if (ids.length === 0) return { error: "Keine Mieter mit E-Mail-Adresse gefunden." };
  await audit(user, "CREATE", "EmailMessage", null, `${ids.length}× Abrechnung ${year} (PDF)`);
  const notice = await queueEmails(user.tenantId, ids, user);
  await markStatementSent(run.id, sentKeys);
  revalidatePath("/", "layout");
  return { ok: true, notice };
}

async function lineFor(tenantId: string, id: string) {
  return prisma.statementRunLine.findFirst({
    where: { id, run: { tenantId } },
    include: { run: { select: { id: true, year: true } }, charge: { include: { payments: { select: { amount: true } } } } },
  });
}

/** Versand und Zugang beim Mieter: der Zugang bestimmt die Fälligkeit einer noch offenen Nachzahlung. */
export async function setStatementDelivery(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const line = await lineFor(user.tenantId, str(fd.get("lineId")));
  if (!line) return { error: "Zeile nicht gefunden" };
  const deliveredAt = day(fd.get("deliveredAt"));
  // Zugang ohne Versanddatum: dann gilt der Zugang auch als Versand
  const sentAt = day(fd.get("sentAt")) ?? line.sentAt ?? deliveredAt;
  await prisma.statementRunLine.update({ where: { id: line.id }, data: { deliveredAt, sentAt } });
  if (sentAt) await prisma.statementRun.updateMany({ where: { id: line.run.id, OR: [{ sentAt: null }, { sentAt: { gt: sentAt } }] }, data: { sentAt } });
  const paid = line.charge?.payments.reduce((s, p) => s + Number(p.amount), 0) ?? 0;
  if (line.charge && paid < Number(line.charge.amount))
    await prisma.charge.update({ where: { id: line.charge.id }, data: { dueDate: settlementDue({ deliveredAt, sentAt }) } });
  await audit(user, "UPDATE", "StatementRunLine", line.id, `Zugang ${line.label}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

const creditRef = (lineId: string) => `stmt-credit:${lineId}:`;

/**
 * Guthaben erledigen: mit offenen Sollstellungen des Vertrags verrechnen (älteste zuerst), als ausgezahlt
 * vermerken (optional mit der Bankbuchung) oder zurücksetzen.
 */
export async function settleStatementCredit(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const line = await lineFor(user.tenantId, str(fd.get("lineId")));
  if (!line || !line.leaseId) return { error: "Zeile nicht gefunden" };
  const credit = r2(Number(line.balance));
  if (credit <= 0) return { error: "Kein Guthaben" };
  const mode = str(fd.get("mode"));
  const at = day(fd.get("date")) ?? new Date();
  const label = `NK-Guthaben ${line.run.year} · ${line.label}`;

  if (mode === "OFFEN") {
    await prisma.payment.deleteMany({ where: { tenantId: user.tenantId, externalId: { startsWith: creditRef(line.id) } } });
    await prisma.statementRunLine.update({ where: { id: line.id }, data: { creditStatus: "OFFEN", creditPaymentId: null, creditSettledAt: null } });
  } else if (mode === "VERRECHNET") {
    if (line.creditStatus !== "OFFEN") return { error: "Guthaben ist bereits erledigt" };
    const charges = await prisma.charge.findMany({
      where: { tenantId: user.tenantId, leaseId: line.leaseId },
      select: { id: true, dueDate: true, amount: true, payments: { select: { amount: true } } },
    });
    const open = charges
      .map((c) => ({ id: c.id, dueDate: c.dueDate, open: r2(Number(c.amount) - c.payments.reduce((s, p) => s + Number(p.amount), 0)) }))
      .filter((c) => c.open > 0);
    const parts = offsetCredit(credit, open);
    if (!parts) {
      const sum = r2(open.reduce((s, c) => s + c.open, 0));
      return { error: `Offene Sollstellungen reichen nicht (${sum.toFixed(2)} von ${credit.toFixed(2)}). Erst die nächste Miete stellen oder das Guthaben auszahlen.` };
    }
    await prisma.$transaction([
      ...parts.map((p, i) =>
        prisma.payment.create({
          data: {
            tenantId: user.tenantId, chargeId: p.chargeId, date: at, amount: p.amount, direction: "EINGANG",
            reference: `Verrechnung ${label}`, note: "Verrechnung mit Guthaben aus der Betriebskostenabrechnung", externalId: `${creditRef(line.id)}${i}`,
          },
        }),
      ),
      prisma.statementRunLine.update({ where: { id: line.id }, data: { creditStatus: "VERRECHNET", creditSettledAt: at, creditPaymentId: null } }),
    ]);
  } else if (mode === "AUSGEZAHLT") {
    if (line.creditStatus !== "OFFEN") return { error: "Guthaben ist bereits erledigt" };
    const paymentId = str(fd.get("paymentId")) || null;
    let date = at;
    if (paymentId) {
      const p = await prisma.payment.findFirst({ where: { id: paymentId, tenantId: user.tenantId, direction: "AUSGANG" }, select: { date: true } });
      if (!p) return { error: "Zahlung nicht gefunden" };
      date = p.date;
    }
    await prisma.statementRunLine.update({ where: { id: line.id }, data: { creditStatus: "AUSGEZAHLT", creditPaymentId: paymentId, creditSettledAt: date } });
  } else return { error: "Unbekannte Aktion" };

  await audit(user, "UPDATE", "StatementRunLine", line.id, `${label}: ${mode}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Neue Vorauszahlung übernehmen (§ 560 Abs. 4 BGB): laufende NK-/Heizkosten-Bestandteile enden zum
 * Vormonat, neue gelten ab `from`. Mit Heizkosten-Bestandteil getrennt, sonst eine NK-Vorauszahlung.
 */
export async function adjustStatementPrepayment(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const line = await lineFor(user.tenantId, str(fd.get("lineId")));
  if (!line || !line.leaseId) return { error: "Zeile nicht gefunden" };
  const from = day(fd.get("from"));
  if (!from || from.getUTCDate() !== 1) return { error: "Bitte einen Monatsersten wählen" };
  const lease = await prisma.lease.findFirst({ where: { id: line.leaseId, tenantId: user.tenantId }, include: { components: true } });
  if (!lease) return { error: "Vertrag nicht gefunden" };
  if (lease.endDate && lease.endDate < from) return { error: "Der Vertrag endet vor diesem Datum" };

  const num = (k: string) => {
    const v = str(fd.get(k));
    if (!v) return null;
    const n = parseDecimal(v);
    return Number.isFinite(n) && n >= 0 ? r2(n) : NaN;
  };
  const heating = num("heating");
  const other = num("other");
  const total = num("total");
  if ([heating, other, total].some((n) => Number.isNaN(n))) return { error: "Ungültiger Betrag" };

  const hasHeating = lease.components.some((c) => c.type === "HEIZKOSTEN" && componentActive(c, from));
  const targets: { type: "NEBENKOSTEN" | "HEIZKOSTEN"; amount: number }[] =
    hasHeating && heating != null && other != null
      ? [{ type: "HEIZKOSTEN", amount: heating }, { type: "NEBENKOSTEN", amount: other }]
      : total != null
        ? [{ type: "NEBENKOSTEN", amount: total }]
        : [];
  if (!targets.length) return { error: "Bitte einen Betrag angeben" };

  const dayBefore = new Date(+from - 86_400_000);
  // eine Summe: auch eine bisherige Heizkosten-Vorauszahlung geht in der NK-Vorauszahlung auf
  const replaced = targets.length === 1 ? ["NEBENKOSTEN", "HEIZKOSTEN"] : ["NEBENKOSTEN", "HEIZKOSTEN"].filter((t) => targets.some((x) => x.type === t));
  const ops = [];
  for (const c of lease.components.filter((c) => replaced.includes(c.type))) {
    const start = c.effectiveDate ?? lease.startDate;
    // beginnt ab `from` (auch eine frühere Anpassung für später): ersetzen; läuft über `from`: zum Vormonat beenden
    if (start >= from) ops.push(prisma.rentComponent.delete({ where: { id: c.id } }));
    else if (componentActive(c, from)) ops.push(prisma.rentComponent.update({ where: { id: c.id }, data: { endDate: dayBefore } }));
  }
  for (const t of targets)
    if (t.amount > 0)
      ops.push(
        prisma.rentComponent.create({
          data: {
            tenantId: user.tenantId, leaseId: lease.id, type: t.type, amount: t.amount, effectiveDate: from,
            note: `Anpassung nach Betriebskostenabrechnung ${line.run.year} (§ 560 Abs. 4 BGB)`,
          },
        }),
      );
  const sum = r2(targets.reduce((s, t) => s + t.amount, 0));
  ops.push(prisma.statementRunLine.update({ where: { id: line.id }, data: { prepaymentNew: sum, prepaymentFrom: from } }));
  await prisma.$transaction(ops);
  await audit(user, "UPDATE", "Lease", lease.id, `Vorauszahlung ab ${from.toISOString().slice(0, 10)}: ${sum.toFixed(2)}`);
  revalidatePath("/", "layout");
  return { ok: true };
}
