import "server-only";
import { getTranslations } from "next-intl/server";
import { getDateLocale } from "@/lib/date-locale";
import { date, money } from "@/lib/format";
import { paymentList } from "@/lib/payment-list";
import { prisma } from "@/lib/prisma";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { mm, openLetter } from "@/server/letter-pdf";
import { letterRecipients, senderLines, tenantContact } from "@/server/letters";
import { sums, table } from "@/server/statement-pdf";

/** Zahlungsliste eines Mietvertrags (#382): alle Zahlungen mit Zuordnung zu Miete, Nebenkosten usw.; null = nicht gefunden. */
export async function paymentListPdf(tenantId: string, leaseId: string, year?: number) {
  const lease = await prisma.lease.findFirst({
    where: { id: leaseId, tenantId },
    include: {
      renters: { include: { person: { select: { id: true, firstName: true, lastName: true } } }, orderBy: { id: "asc" } },
      unit: { include: { building: { include: { property: { include: { tenant: true } } } } } },
      charges: { include: { payments: { select: { date: true, amount: true } } } },
    },
  });
  if (!lease) return null;
  const property = lease.unit.building.property;
  const tenant = property.tenant;
  const [t, df, currency, recipients] = await Promise.all([
    getTranslations({ locale: "de", namespace: "chargeType" }), getDateLocale("de"), getTenantCurrency(tenantId), letterRecipients(tenantId, lease.renters.map((r) => r.person.id)),
  ]);
  const m = (n: number) => money(n, "de", currency, true);
  const day = (d: Date) => date(d, df);
  const list = paymentList(lease.charges, new Date(), year);
  const sender = senderLines(tenant.address);
  const names = lease.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim());
  const subject = `Zahlungsübersicht${year ? ` ${year}` : ""}`;
  const { doc, finish } = openLetter({
    sender: { name: tenant.name, lines: [...sender.lines, ...tenantContact(tenant)], footer: tenant.letterFooter, hideHead: tenant.letterHideSender },
    recipient: recipients.find((r) => r.id === lease.renters[0]?.person.id)?.address ?? [],
    place: sender.city, date: day(new Date()), subject,
  });
  doc.font("R").fontSize(10).moveDown(1);
  const facts: [string, string][] = [
    ["Mieter", names.join(", ")],
    ["Objekt", `${property.name}, ${property.street}, ${property.zip} ${property.city}`],
    ["Einheit", lease.unit.label],
    ["Mietbeginn", day(lease.startDate) + (lease.endDate ? `, Mietende ${day(lease.endDate)}` : "")],
  ];
  for (const [k, v] of facts) {
    const y = doc.y;
    doc.font("B").text(k, mm(25), y, { width: mm(45) });
    doc.font("R").text(v || "–", mm(70), y, { width: mm(120) });
  }
  doc.moveDown(1);
  const month = new Intl.DateTimeFormat("de", { month: "2-digit", year: "numeric", timeZone: "UTC" });
  table(
    doc,
    [{ w: 20 }, { w: 59 }, { w: 22, align: "right" }, { w: 20, align: "right" }, { w: 22, align: "right" }, { w: 22, align: "right" }],
    ["Fällig", "Posten", "Soll", "Zahlung am", "Betrag", "Offen"],
    list.rows.map((r) => [
      day(r.dueDate),
      [`${t(r.type)} ${month.format(r.period)}`, r.description && !r.description.startsWith(t(r.type)) ? r.description : ""].filter(Boolean).join("\n"),
      m(r.due),
      r.payments.map((p) => day(p.date)).join("\n") || "–",
      r.payments.map((p) => m(p.amount)).join("\n") || "–",
      m(r.open),
    ]),
  );
  doc.moveDown(0.5);
  sums(doc, [
    { label: "Summe Soll", value: m(list.due) },
    { label: "Summe Zahlungen", value: m(list.paid) },
    { label: list.open < 0 ? "Überzahlung" : "Offen", value: m(Math.abs(list.open)), bold: true },
  ]);
  return { pdf: await finish(), filename: `${subject} - ${lease.unit.label}.pdf` };
}
