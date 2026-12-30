import "server-only";
import path from "node:path";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { readFile } from "@/lib/storage";
import { money, date } from "@/lib/format";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { energyLine, featureLines, listingText, openImmoXml } from "@/lib/listing";
import { paymentList } from "@/lib/payment-list";
import { measureTotal } from "@/lib/unit-file";
import { zipStore } from "@/lib/zip";
import { loadUnitDossier, type UnitDossier } from "@/server/unit-dossier";
import { paymentRows } from "@/server/payment-list-pdf";
import { unitDossierPdf } from "@/server/unit-dossier-pdf";

const slug = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "wohnung";

/** Inseratstext: gespeicherter Text, sonst aus den Stammdaten erzeugt (immer deutsch, für deutsche Portale). */
export async function listingFor(d: UnitDossier, currency: string) {
  const t = await getTranslations({ locale: "de" });
  const generated = listingText(d.listing, t, (x) => money(x, "de", currency), (x) => date(x, "de"));
  const text = d.listingText ?? generated;
  return { title: text.split("\n")[0], text, generated };
}

/** ZIP mit Inseratstext, OpenImmo-XML und den Fotos „für Inserat“ (Titelbild zuerst). */
export async function listingZip(tenantId: string, unitId: string) {
  const d = await loadUnitDossier(tenantId, unitId);
  if (!d) return null;
  const currency = await getTenantCurrency(tenantId);
  const { title, text } = await listingFor(d, currency);
  const [tenant, photos] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    prisma.document.findMany({
      where: { tenantId, unitId, category: "FOTO", forListing: true },
      orderBy: [{ coverPhoto: "desc" }, { createdAt: "asc" }],
      select: { name: true, storageKey: true, photoRoom: true, coverPhoto: true },
    }),
  ]);
  const files = await Promise.all(
    photos.map(async (p, i) => {
      const ext = (path.extname(p.storageKey) || path.extname(p.name) || ".jpg").toLowerCase();
      const name = `bilder/${String(i + 1).padStart(2, "0")}-${slug(p.photoRoom || path.parse(p.name).name)}${ext}`;
      return { name, data: new Uint8Array(await readFile(p.storageKey)), title: p.photoRoom || p.name, cover: p.coverPhoto };
    }),
  );
  const xml = openImmoXml(
    { ...d.listing, id: d.unit.id, title, text: text.split("\n").slice(1).join("\n").trim(), provider: tenant?.name ?? "" },
    files.map((f) => ({ path: f.name, title: f.title, cover: f.cover })),
  );
  const enc = new TextEncoder();
  const zip = zipStore(
    [
      { name: "inserat.txt", data: enc.encode(text + "\n") },
      { name: "openimmo.xml", data: enc.encode(xml) },
      ...files.map((f) => ({ name: f.name, data: f.data })),
    ],
    new Date(),
  );
  return { zip, filename: `inserat-${slug(d.unit.label)}.zip` };
}

/** Wohnungsakte als PDF in der Sprache der Oberfläche. */
export async function dossierPdf(tenantId: string, unitId: string, locale: string, df: string) {
  const d = await loadUnitDossier(tenantId, unitId);
  if (!d) return null;
  const t = await getTranslations({ locale });
  const currency = await getTenantCurrency(tenantId);
  const m = (x: number) => money(x, locale, currency, true);
  const pc = (x: number | null) => (x == null ? "–" : `${x.toLocaleString(locale, { maximumFractionDigits: 2 })} %`);
  const e = d.economics;
  const [tenant, documents, cover, charges] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    prisma.document.findMany({
      where: {
        tenantId,
        category: { notIn: ["FOTO", "GRUNDRISS"] },
        OR: [{ unitId }, { leaseId: { in: d.unit.leases.map((l) => l.id) } }, { measure: { unitId } }],
      },
      orderBy: { createdAt: "desc" },
      select: { name: true, category: true, createdAt: true },
    }),
    prisma.document.findFirst({
      where: { tenantId, unitId, category: "FOTO", mime: { in: ["image/jpeg", "image/png"] } },
      orderBy: [{ coverPhoto: "desc" }, { createdAt: "asc" }],
      select: { storageKey: true },
    }),
    prisma.charge.findMany({
      where: { tenantId, leaseId: { in: d.unit.leases.map((l) => l.id) } },
      include: { payments: { select: { date: true, amount: true, counterparty: true } } },
    }),
  ]);
  const p = d.property;
  const energy = energyLine(d.features, p.buildYear, t);
  const pdf = await unitDossierPdf({
    title: t("unitDossier.title", { unit: d.unit.label }),
    manager: tenant?.name ?? "",
    facts: [
      [t("unitDossier.property"), `${p.name}, ${p.street}, ${p.zip} ${p.city}`],
      [t("unitDossier.unit"), d.unit.label],
      [t("unitDossier.area"), `${d.listing.area.toLocaleString(locale)} m²`],
      ...(d.listing.rooms != null ? ([[t("unitDossier.rooms"), d.listing.rooms.toLocaleString(locale)]] as [string, string][]) : []),
      ...(p.buildYear ? ([[t("unitListing.buildYear"), String(p.buildYear)]] as [string, string][]) : []),
      [t("unitDossier.renters"), d.renters.join(", ") || t("unitDossier.vacant")],
      ...(d.current ? ([[t("unitDossier.since"), date(d.current.startDate, df)]] as [string, string][]) : []),
      [t("unitListing.rentCold"), d.current ? m(d.rentNow) : "–"],
    ],
    features: [...featureLines(d.features, t), ...(energy ? [energy] : [])],
    economics: [
      [t("unitEconomics.share"), pc(e.share)],
      [t("unitEconomics.price"), e.price != null ? m(e.price) : "–"],
      [t("unitEconomics.investment"), e.investment != null ? m(e.investment) : "–"],
      [t("unitEconomics.rentAnnual"), m(e.rentColdAnnual)],
      [t("unitEconomics.costs", { year: e.basisYear ?? "–" }), m(e.costsShare)],
      [t("unitEconomics.noi"), m(e.noi)],
      [t("unitEconomics.gross"), pc(e.gross)],
      [t("unitEconomics.net"), pc(e.net)],
      [t("unitEconomics.factor"), e.factor != null ? e.factor.toLocaleString(locale) : "–"],
      [t("unitEconomics.measures"), m(e.measureCosts)],
    ],
    measures: {
      head: [t("unitDossier.date"), t("unitFile.measureTitle"), t("unitDossier.kind"), t("unitFile.contractor"), t("unitDossier.amount")],
      rows: d.unit.measures.map((x) => [
        date(x.startDate, df),
        x.title,
        t(`unitFile.kind.${x.kind}`),
        x.contractor?.name ?? "",
        m(measureTotal(x)),
      ]),
    },
    // je Mietvertrag, neuester zuerst
    payments: d.unit.leases.flatMap((l) => {
      const list = paymentList(charges.filter((c) => c.leaseId === l.id), new Date());
      if (!list.rows.length) return [];
      const names = l.renters.map((r) => `${r.person.firstName} ${r.person.lastName}`.trim()).join(", ");
      return [{
        heading: `${t("unitDossier.payments")}: ${[names, l.endDate ? `${date(l.startDate, df)} – ${date(l.endDate, df)}` : `${t("unitDossier.since")} ${date(l.startDate, df)}`].filter(Boolean).join(", ")}`,
        head: [t("unitDossier.due"), t("unitDossier.item"), t("unitDossier.debit"), t("unitDossier.received"), t("unitDossier.open")],
        rows: [
          ...paymentRows(list.rows, { type: (k) => t(`chargeType.${k}`), money: m, day: (x) => date(x, df), locale }),
          ["", t("unitDossier.total"), m(list.due), m(list.paid), m(list.open)],
        ],
      }];
    }),
    documents: {
      head: [t("unitDossier.document"), t("unitDossier.category"), t("unitDossier.year")],
      rows: documents.map((x) => [x.name, t(`documentCategory.${x.category}`), String(x.createdAt.getUTCFullYear())]),
    },
    cover: cover ? await readFile(cover.storageKey).catch(() => null) : null,
    headings: {
      features: t("unitFile.features"),
      economics: t("unitEconomics.title"),
      measures: t("unitFile.measures"),
      documents: t("unitFile.documents"),
    },
    page: (n, of) => t("unitDossier.page", { n, of }),
  });
  return { pdf, filename: `wohnungsakte-${slug(d.unit.label)}.pdf` };
}
