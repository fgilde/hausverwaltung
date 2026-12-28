import "server-only";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import type { Currency } from "@/lib/currency";
import { money } from "@/lib/format";
import { mergeLetterPdf } from "@/lib/pdf-merge";
import { costKeyText, costTitle, s35aRows, statementRows, type S35aRow, type StatementRow } from "@/lib/statement-rows";
import { openLetter, mm, type LetterInput } from "@/server/letter-pdf";
import { senderLines, tenantContact, letterRecipients, paymentAccount } from "@/server/letters";
import { statementPaymentText } from "@/lib/statement-text";
import { statementFor } from "@/server/statement-runs";

// Betriebskostenabrechnung als PDF (#94, #102): Einzelabrechnung je Mietverhältnis mit allen
// Rechenschritten im Briefformat, dazu eine Übersicht fürs ganze Objekt. Ersetzt die
// HTML-Druckansicht, die im Dunkelmodus schlecht lesbar war.

type Head = Omit<LetterInput, "body" | "subject"> & { currency: Currency };
type Doc = ReturnType<typeof openLetter>["doc"];

const LEFT = 25;
const BOTTOM = 270; // mm, darunter neue Seite (Platz für die Seitenzahl)

/**
 * Block der Höhe h (pt) zusammenhalten (#163): passt er nicht mehr auf die Seite, neue Seite.
 * Ohne das legt pdfkit beim Schreiben über den Rand selbst eine Seite an und der Rest des
 * Blocks (an fester y-Position) landet auf der falschen Seite.
 */
function keep(doc: Doc, h: number) {
  if (doc.y + h <= mm(BOTTOM)) return;
  doc.addPage();
  doc.y = mm(20);
}

/** Tabelle mit festen Spalten (mm); Zeilenhöhe = höchste Zelle, Umbruch auf neue Seite mit Kopf. */
function table(doc: Doc, cols: { w: number; align?: "left" | "right" }[], head: string[], rows: string[][], bold: (i: number) => boolean = () => false) {
  const draw = (cells: string[], font: "R" | "B", size: number) => {
    doc.font(font).fontSize(size);
    const heights = cells.map((c, i) => doc.heightOfString(c, { width: mm(cols[i].w - 2) }));
    const h = Math.max(...heights) + mm(1.5);
    if (doc.y + h > mm(BOTTOM)) {
      doc.addPage();
      doc.y = mm(20);
      if (cells !== head) draw(head, "B", 8);
      doc.font(font).fontSize(size);
    }
    const y = doc.y;
    let x = mm(LEFT);
    cells.forEach((c, i) => {
      doc.text(c, x, y, { width: mm(cols[i].w - 2), align: cols[i].align ?? "left" });
      x += mm(cols[i].w);
    });
    doc.y = y + h;
  };
  const rule = (weight: number) => {
    doc.moveTo(mm(LEFT), doc.y).lineTo(mm(LEFT + 165), doc.y).lineWidth(weight).stroke();
    doc.y += mm(1);
  };
  draw(head, "B", 8);
  rule(0.8);
  rows.forEach((r, i) => {
    draw(r, bold(i) ? "B" : "R", 8.5);
  });
  rule(0.8);
}

/** Summenblock rechtsbündig: Bezeichnung links, Betrag rechts. */
function sums(doc: Doc, lines: { label: string; value: string; bold?: boolean }[]) {
  keep(doc, lines.length * mm(5.5)); // Summe, Vorauszahlungen und Ergebnis auf einer Seite (#163)
  for (const l of lines) {
    const y = doc.y;
    doc.font(l.bold ? "B" : "R").fontSize(10);
    doc.text(l.label, mm(LEFT + 70), y, { width: mm(70) });
    doc.text(l.value, mm(LEFT + 140), y, { width: mm(25), align: "right" });
    doc.y = y + mm(5.5);
  }
}

export type StatementPdfInput = Head & {
  /** Abrechnungsjahr bzw. -zeitraum als Label ("2025" oder "2025/26") */
  year: number | string;
  propertyLine: string;
  unitLabel: string;
  renterNames: string;
  /** Abrechnungszeitraum und Nutzungszeitraum, schon formatiert */
  periods: { billing: string; usage: string };
  rows: StatementRow[];
  /** § 35a EStG */
  s35a?: S35aRow[];
  /** Zählerstände der Einheit (#283), schon formatiert: Zähler, Anfang, Ende, Differenz */
  meters?: string[][];
  allocated: number;
  prepayment: number;
  balance: number;
  /** Mietminderung auf die Betriebskosten */
  reduction?: number;
  notes: string[];
  /** Eigentümer/Vermieter, für den die Verwaltung abrechnet (#121) */
  landlord?: string;
  /** Zahlungstext (#122) und Gruß */
  paymentText?: string;
  closing?: string[];
};

/** Einzelabrechnung eines Mietverhältnisses (#94). */
export function statementPdf(s: StatementPdfInput): Promise<Buffer> {
  const amount = (value: number) => money(value, "de", s.currency, true);
  const { doc, finish } = openLetter({ ...s, subject: `Betriebskostenabrechnung ${s.year}` });
  doc.font("R").fontSize(10).moveDown(1);
  const facts: [string, string][] = [
    ...(s.landlord ? [["Vermieter", s.landlord] as [string, string]] : []),
    ["Objekt", s.propertyLine],
    ["Einheit", s.unitLabel],
    ["Mieter", s.renterNames],
    ["Abrechnungszeitraum", s.periods.billing],
    ["Ihr Nutzungszeitraum", s.periods.usage],
  ];
  for (const [k, v] of facts) {
    const y = doc.y;
    doc.font("B").text(k, mm(LEFT), y, { width: mm(45) });
    doc.font("R").text(v || "–", mm(LEFT + 45), y, { width: mm(120) });
  }
  doc.moveDown(1);

  // Zeitanteil nur, wenn das Mietverhältnis nicht den ganzen Zeitraum umfasst
  const timed = s.rows.some((r) => r.share);
  table(
    doc,
    [{ w: 48 }, { w: 22, align: "right" }, { w: timed ? 53 : 73 }, ...(timed ? [{ w: 20, align: "right" as const }] : []), { w: 22, align: "right" }],
    ["Kostenart", "Gesamtkosten", "Schlüssel / Ihr Anteil", ...(timed ? ["Zeitanteil"] : []), "Ihre Kosten"],
    s.rows.map((r) => [r.label, amount(r.total), `${r.key}: ${r.basis}`, ...(timed ? [r.share] : []), amount(r.amount)]),
  );
  doc.moveDown(0.5);
  sums(doc, [
    { label: "Ihre Betriebskosten", value: amount(s.allocated) },
    ...(s.reduction ? [{ label: "abzüglich Mietminderung (anteilig auf die Betriebskosten)", value: amount(-s.reduction) }] : []),
    { label: "abzüglich Ihrer Vorauszahlungen", value: amount(s.prepayment ? -s.prepayment : 0) },
    {
      label: s.balance >= 0 ? "Guthaben zu Ihren Gunsten" : "Nachzahlung",
      value: amount(Math.abs(s.balance)),
      bold: true,
    },
  ]);

  if (s.meters?.length) {
    doc.moveDown(1);
    keep(doc, mm(12 + 6 * s.meters.length));
    doc.font("B").fontSize(10).text("Zählerstände der Einheit im Abrechnungszeitraum", mm(LEFT), doc.y).moveDown(0.3);
    table(doc, [{ w: 60 }, { w: 40, align: "right" }, { w: 40, align: "right" }, { w: 25, align: "right" }], ["Zähler", "Anfang", "Ende", "Differenz"], s.meters);
  }

  if (s.s35a?.length) {
    doc.moveDown(1);
    keep(doc, mm(12 + 6 * s.s35a.length));
    doc.font("B").fontSize(10).text("Aufwendungen nach § 35a EStG", mm(LEFT), doc.y).moveDown(0.3);
    const kind = (k: S35aRow["kind"]) => (k === "HANDWERKER" ? "Handwerkerleistung (Abs. 3)" : "Haushaltsnahe Dienstleistung (Abs. 2)");
    table(
      doc,
      [{ w: 60 }, { w: 55 }, { w: 25, align: "right" }, { w: 25, align: "right" }],
      ["Kostenart", "Art", "Arbeitskosten", "Ihr Anteil"],
      s.s35a.map((r) => [r.label, kind(r.kind), amount(r.total), amount(r.share)]),
    );
  }
  if (s.paymentText) doc.moveDown(0.5).font("R").fontSize(10).text(s.paymentText, mm(LEFT), doc.y, { width: mm(165) });
  if (s.closing?.length) {
    doc.moveDown(1).font("R").fontSize(10);
    for (const l of s.closing) doc.text(l, mm(LEFT), doc.y, { width: mm(165) });
  }
  if (s.notes.length) {
    doc.moveDown(1);
    doc.font("R").fontSize(8);
    keep(doc, s.notes.reduce((h, n) => h + doc.heightOfString(n, { width: mm(165) }) + doc.currentLineHeight() * 0.3, 0));
    for (const n of s.notes) doc.text(n, mm(LEFT), doc.y, { width: mm(165) }).moveDown(0.3);
  }
  return finish();
}

export type StatementOverviewInput = Head & {
  year: number | string;
  propertyLine: string;
  costs: { label: string; key: string; amount: number }[];
  units: { label: string; allocated: number; prepayment: number; balance: number }[];
  /** es gibt Pauschalmieten (#110), deren Anteil der Vermieter trägt */
  flatRate?: boolean;
  totalUmlage: number;
};

/** Übersicht fürs ganze Objekt: Kostenaufstellung und Ergebnis je Einheit/Mietverhältnis. */
export function statementOverviewPdf(s: StatementOverviewInput): Promise<Buffer> {
  const amount = (value: number) => money(value, "de", s.currency, true);
  const { doc, finish } = openLetter({ ...s, subject: `Betriebskostenabrechnung ${s.year} – Übersicht` });
  doc.font("R").fontSize(10).moveDown(1).text(s.propertyLine, mm(LEFT), doc.y, { width: mm(165) }).moveDown(1);
  doc.font("B").fontSize(10).text("Kosten", mm(LEFT), doc.y).moveDown(0.3);
  table(
    doc,
    [{ w: 95 }, { w: 45 }, { w: 25, align: "right" }],
    ["Kostenart", "Schlüssel", "Betrag"],
    [...s.costs.map((c) => [c.label, c.key, amount(c.amount)]), ["Summe umlagefähig", "", amount(s.totalUmlage)]],
    (i) => i === s.costs.length,
  );
  doc.moveDown(1);
  doc.font("B").fontSize(10).text("Ergebnis je Mietverhältnis", mm(LEFT), doc.y).moveDown(0.3);
  table(
    doc,
    [{ w: 80 }, { w: 28, align: "right" }, { w: 28, align: "right" }, { w: 29, align: "right" }],
    ["Einheit", "Kosten", "Vorauszahlung", "Saldo"],
    s.units.map((u) => [u.label, amount(u.allocated), amount(u.prepayment), `${amount(Math.abs(u.balance))} ${u.balance >= 0 ? "Guthaben" : "Nachzahlung"}`]),
  );
  // Rest = Leerstand bzw. nicht vermietete Zeiten, trägt der Vermieter; so geht die Summe auf
  const tenants = s.units.reduce((a, u) => a + u.allocated, 0);
  const landlord = Math.round((s.totalUmlage - tenants) * 100) / 100;
  doc.moveDown(0.5);
  sums(doc, [
    { label: "Summe Mieter", value: amount(tenants) },
    ...(Math.abs(landlord) >= 0.01
      ? [{
          // Rest: Leerstand, Pauschalmieten (#110), Anteile übriger Miteigentümer bei einzelner ETW (#124)
          label: s.flatRate ? "Leerstand, Pauschalmieten, nicht umgelegte Anteile" : "Leerstand bzw. nicht umgelegte Anteile",
          value: amount(landlord),
        }]
      : []),
    { label: "Umlagefähige Kosten gesamt", value: amount(s.totalUmlage), bold: true },
  ]);
  return finish();
}

/**
 * PDFs einer Abrechnung (festgeschrieben, sonst live berechnet): ohne `key` die Übersicht plus alle
 * Einzelabrechnungen in einer Datei (statt der Druckansicht, #102), mit `key` nur die
 * Einzelabrechnung dieses Mietverhältnisses (#94). null, wenn es Objekt/Zeile nicht gibt.
 */
export async function statementPdfFor(tenantId: string, propertyId: string, year: number, key?: string, runId?: string) {
  const { st, run } = await statementFor(tenantId, propertyId, year, runId).catch(() => ({ st: null, run: null }));
  if (!st?.property) return null;
  // Label "2025" bzw. "2025/26" (abweichender Abrechnungszeitraum); im Dateinamen ohne "/".
  // Überholte Fassung (#272): im Betreff kenntlich, damit sie nicht mit der gültigen verwechselt wird
  const label = run && !run.active ? `${st.period.label} (überholte Fassung vom ${run.finalizedAt.toLocaleDateString("de-DE")})` : st.period.label;
  const fileLabel = label.replace("/", "-");
  const units = st.units.filter((u) => u.leaseId && !u.flatRate && (!key || u.key === key));
  if (key && units.length === 0) return null;

  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      name: true, address: true, phone: true, email: true, smtpFrom: true, heatingConsumptionPct: true, currency: true,
      statementTextDue: true, statementTextCredit: true, letterFooter: true, letterHideSender: true,
    },
  });
  const account = await paymentAccount(tenantId);
  const currency = t?.currency ?? "EUR";
  const sender = { name: t?.name ?? "", lines: [...senderLines(t?.address).lines, ...tenantContact(t)], footer: t?.letterFooter, hideHead: t?.letterHideSender };
  // Verwaltung rechnet für einen anderen Eigentümer ab (#121)
  const ll = st.property.landlord;
  const landlord = ll ? `${ll.name}${ll.address ? `, ${ll.address.replace(/\s*\n\s*/g, ", ")}` : ""}, vertreten durch ${t?.name ?? ""}` : undefined;
  const money2 = (n: number) => money(n, "de", currency, true);
  const costName = (id: string) => {
    const c = st.costs.find((x) => x.id === id);
    return c ? costTitle(c, (k) => costLabel(k), currency) : id;
  };
  const place = senderLines(t?.address).city || st.property.city;
  const fmt = (d: Date) => d.toLocaleDateString("de-DE", { timeZone: "UTC" });
  const date = new Date().toLocaleDateString("de-DE");
  const costLabel = await getTranslations({ locale: "de", namespace: "costType" });
  const meterLabel = await getTranslations({ locale: "de", namespace: "meterType" });
  const keyLabel = await getTranslations({ locale: "de", namespace: "allocationMethod" });
  const propertyLine = `${st.property.name}, ${st.property.street}, ${st.property.zip} ${st.property.city}`;
  const recipients = new Map(
    (await letterRecipients(tenantId, [...new Set(units.flatMap((u) => u.renterPersonIds))])).map((r) => [r.id, r.address]),
  );
  const heatingPct = t?.heatingConsumptionPct ?? 70;

  const single = (u: (typeof units)[number]) => {
    const rows = statementRows(u.items, st.costs, (k) => costLabel(k), u.timeShare, st.keys, currency);
    const s35a = s35aRows(u.items, st.costs, (k) => costLabel(k), currency, u.allocated ? (u.reduction ?? 0) / u.allocated : 0);
    // nur wenn eine Position nach Verbrauch umgelegt wurde: Wasser- bzw. Wärmezähler passend zur Kostenart
    const used = u.items.filter((i) => i.method === "CONSUMPTION").map((i) => st.costs.find((c) => c.id === i.costId)?.type ?? "");
    const water = used.some((k) => k === "WASSER" || k === "ENTWAESSERUNG");
    const heat = used.some((k) => k !== "WASSER" && k !== "ENTWAESSERUNG");
    const val = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 3 });
    const meters = (u.meters ?? [])
      .filter((m) => (m.type === "WASSER_KALT" ? water : m.type === "WASSER_WARM" ? water || heat : heat))
      .map((m) => [`${meterLabel(m.type)} ${m.serialNo}`, `${val(m.from.value)} (${fmt(m.from.date)})`, `${val(m.to.value)} (${fmt(m.to.date)})`, val(m.to.value - m.from.value)]);
    const first = recipients.get(u.renterPersonIds[0]) ?? [];
    const notes = [
      "Zeitanteil: Monate Ihres Nutzungszeitraums von 12 Monaten, bei Ein- oder Auszug im Laufe eines Monats Ihre Tage von den Tagen des Jahres; bei Verbrauchskosten Ihr Anteil am Verbrauch der Einheit. Kosten für Zeiten ohne Mietverhältnis (Leerstand) trägt der Vermieter.",
      ...(u.items.some((i) => i.part !== "full")
        ? [`Heiz- und Warmwasserkosten nach Heizkostenverordnung: Verbrauchskosten nach erfasstem Verbrauch (in der Regel ${heatingPct} %), Grundkosten nach Wohn- bzw. Heizfläche.`]
        : []),
      ...(u.items.some((i) => i.apportion === "reading")
        ? ["Verbrauchskosten „lt. Ablesung“: Ihr Anteil am Verbrauch der Einheit aus den Zählerständen bei Ein- bzw. Auszug (Zwischenablesung), nicht nach Zeitanteil."]
        : []),
      ...(u.items.some((i) => i.apportion === "persons")
        ? ["Personenmonate: Personenzahl × Monate; angefangene Monate zählen bei Einzug, Auszug oder geänderter Personenzahl nach Tagen."]
        : []),
      // CO2KostAufG § 7 Abs. 3 (#125): Ausweis der Aufteilung je Heizposition
      ...st.co2
        .filter((c) => u.items.some((i) => i.costId === c.costId))
        .map((c) =>
          `CO2-Kostenaufteilung (CO2KostAufG) ${costName(c.costId)}: CO2-Kosten ${money2(c.cost)}, Ausstoß ${c.kg.toLocaleString("de-DE")} kg CO2 = ${c.kgPerM2.toLocaleString("de-DE")} kg/m² Fläche und Jahr, ${c.stage === null ? "Nichtwohngebäude: hälftige Teilung (§ 8 CO2KostAufG)" : `Stufe ${c.stage} von 10`}. ` +
          `Anteil Vermieter ${c.landlordPct} % = ${money2(c.landlordAmount)}, Anteil Mieter ${100 - c.landlordPct} %. Die umgelegten Heizkosten sind um den Vermieteranteil gekürzt.`),
      ...(meters.length ? ["Liegen die Ablesungen nicht genau ein Jahr auseinander, ist der Verbrauch auf den Abrechnungszeitraum hochgerechnet und kann von der Differenz der Stände abweichen."] : []),
      "Einwendungen gegen diese Abrechnung sind spätestens bis zum Ablauf des zwölften Monats nach Zugang mitzuteilen (§ 556 Abs. 3 BGB).",
    ];
    return statementPdf({
      currency,
      sender,
      recipient: [u.renterNames.join(" und "), ...first.slice(1)],
      place,
      date,
      year: label,
      propertyLine,
      unitLabel: u.label,
      renterNames: u.renterNames.join(", "),
      periods: {
        billing: st.period.text,
        usage: u.period ? `${fmt(u.period.from)} – ${fmt(u.period.to)}` : "",
      },
      rows,
      meters,
      s35a,
      allocated: u.allocated,
      prepayment: u.prepayment,
      balance: u.balance,
      reduction: u.reduction,
      notes,
      landlord,
      paymentText: statementPaymentText({
        balance: u.balance, allocated: u.allocated, monthsActive: u.monthsActive, date: new Date(), currency,
        iban: account?.iban, holder: account ? t?.name : null,
        purpose: `Betriebskosten ${label} ${u.label}`,
        textDue: t?.statementTextDue, textCredit: t?.statementTextCredit,
      }),
      closing: ["Mit freundlichen Grüßen", t?.name ?? ""],
    });
  };

  if (key) return { name: `Betriebskostenabrechnung ${fileLabel} - ${units[0].label}`, pdf: await single(units[0]) };

  const overview = await statementOverviewPdf({
    currency,
    sender,
    recipient: [],
    place,
    date,
    year: label,
    propertyLine,
    costs: st.costs
      .filter((c) => c.umlagefaehig)
      .flatMap((c) => {
        const co2 = st.co2.find((x) => x.costId === c.id);
        return [
          { label: costName(c.id), key: costKeyText(c, st.keys, (m) => keyLabel(m)), amount: c.amount },
          // Vermieteranteil CO2 (#125) wird nicht umgelegt; so geht die Summe auf
          ...(co2?.landlordAmount ? [{ label: `abzgl. CO2-Anteil Vermieter (${co2.landlordPct} %)`, key: "", amount: -co2.landlordAmount }] : []),
        ];
      }),
    units: st.units.filter((u) => u.leaseId && !u.flatRate).map((u) => ({ label: u.label, allocated: u.allocated, prepayment: u.prepayment, balance: u.balance })),
    flatRate: st.units.some((u) => u.flatRate),
    totalUmlage: st.totalUmlage,
  });
  const singles = await Promise.all(units.map(single));
  return { name: `Betriebskostenabrechnung ${fileLabel} - ${st.property.name}`, pdf: await mergeLetterPdf(overview, singles) };
}
