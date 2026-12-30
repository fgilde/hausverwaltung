import { matchesLedgerCurrency } from "@/lib/currency";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { Download, FileText } from "lucide-react";
import { DOCUMENT_CATEGORIES } from "@/lib/schemas";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { CostDialog } from "@/components/cost-dialog";
import { prisma } from "@/lib/prisma";
import { date, money } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvDate, csvMoney, csvNumber } from "@/lib/data-table";
import { DocumentDialog } from "@/components/document-dialog";
import { DOCUMENT_LINKS, documentLinkOf, parseDocumentLink } from "@/lib/document-links";
import { Link } from "@/i18n/navigation";
import { documentLinkOptions } from "@/server/document-links";
import { DocumentPreview } from "@/components/document-preview";
import { DeleteButton } from "@/components/delete-button";
import { OcrButton } from "@/components/ocr-button";
import { ocrEngine } from "@/lib/ocr";
import { deleteDocument } from "@/server/actions/documents";

const CATS: readonly string[] = DOCUMENT_CATEGORIES;

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; cat?: string; prop?: string; unit?: string; person?: string; link?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const canWrite = roleAllows(user.role, WRITE_ROLES);
  const ocrAvailable = canWrite && !!(await ocrEngine(await prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { ocrUrl: true } })));
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;
  const currency = await getTenantCurrency(tenantId);
  const q = (sp.q ?? "").trim();
  const propId = (sp.prop ?? "").trim();
  const unitId = (sp.unit ?? "").trim();
  const personId = (sp.person ?? "").trim();
  const cat = sp.cat && CATS.includes(sp.cat) ? sp.cat : "";
  // Dokumente eines Vorgangs (#99), z. B. aus Ticket oder Mietvertrag verlinkt
  const link = parseDocumentLink(sp.link);

  const [documents, properties, units, persons] = await Promise.all([
    prisma.document.findMany({
      where: {
        tenantId,
        // Name oder Textinhalt (#157)
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { content: { contains: q, mode: "insensitive" } }] } : {}),
        ...(cat ? { category: cat as never } : {}),
        ...(propId ? { propertyId: propId } : {}),
        ...(unitId ? { unitId } : {}),
        ...(personId ? { personId } : {}),
        ...(link ? { [DOCUMENT_LINKS[link.kind].column]: link.id } : {}),
      },
      include: {
        property: { select: { name: true } },
        unit: { select: { label: true } },
        person: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.property.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
    prisma.unit.findMany({
      where: { tenantId },
      include: { building: { include: { property: { select: { name: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.person.findMany({ where: { tenantId }, orderBy: { lastName: "asc" }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const propertyOpts = properties.map((p) => ({ value: p.id, label: p.name }));
  const unitOpts = units.map((u) => ({ value: u.id, label: `${u.building.property.name} · ${u.label}` }));
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() }));
  const linkOpts = await documentLinkOptions(tenantId, locale, currency);
  const linkLabel = new Map(linkOpts.map((o) => [o.value, o.label]));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("documents.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("documents.subtitle")}</p>
        </div>
        <DocumentDialog properties={propertyOpts} units={unitOpts} persons={personOpts} links={linkOpts} />
      </div>
      {link && sp.link && (
        <p className="flex items-center gap-2 text-sm">
          <Badge variant="secondary">{linkLabel.get(sp.link) ?? sp.link}</Badge>
          <Link href="/documents" className="text-muted-foreground underline">
            {t("documents.clearLinkFilter")}
          </Link>
        </p>
      )}

      {/* Filter */}
      <form className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("common.search")}</label>
          <input
            name="q"
            defaultValue={q}
            placeholder={t("documents.searchPlaceholder")}
            className="flex h-9 w-56 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("documents.category")}</label>
          <select name="cat" defaultValue={cat} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            <option value="">{t("common.all")}</option>
            {CATS.map((c) => (
              <option key={c} value={c}>{t(`documentCategory.${c}`)}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("documents.property")}</label>
          <select name="prop" defaultValue={propId} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            <option value="">{t("common.all")}</option>
            {propertyOpts.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("documents.unit")}</label>
          <select name="unit" defaultValue={unitId} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            <option value="">{t("common.all")}</option>
            {unitOpts.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("documents.person")}</label>
          <select name="person" defaultValue={personId} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            <option value="">{t("common.all")}</option>
            {personOpts.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
      </form>

      <Card>
        <CardContent className="p-0">
          {documents.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("documents.empty")}</p>
          ) : (
            // Suche und Filter laufen hier auf dem Server (Volltext #157); die Tabelle sortiert nur.
            // Präfix "list", weil die Seite den Parameter q selbst nutzt.
            <DataTable id="list" search={false} csvName={t("documents.title")} csvColumns={[t("fields.name"), t("documents.category"), t("documents.eInvoice"), t("ocr.badge"), t("csv.invoiceNo"), t("csv.invoiceAmount"), t("landRegister.currency"), t("documents.link"), t("documents.person"), t("documents.property"), t("documents.unit"), t("csv.sizeKb"), t("fields.date")]} defaultSort="date:desc">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="name">{t("fields.name")}</SortHead>
                  <SortHead col="cat">{t("documents.category")}</SortHead>
                  <SortHead col="linked">{t("documents.linkedTo")}</SortHead>
                  <SortHead col="size" firstDir="desc" className="text-right">{t("documents.size")}</SortHead>
                  <SortHead col="date" firstDir="desc">{t("fields.date")}</SortHead>
                  <SortHead className="w-28 text-right" csv={false}>{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={6}>
                {documents.map((d) => {
                  const linked = [
                    d.property?.name,
                    d.unit?.label,
                    d.person ? `${d.person.firstName} ${d.person.lastName}`.trim() : null,
                    linkLabel.get(documentLinkOf(d)),
                  ].filter(Boolean).join(" · ");
                  return (
                    <DataRow
                      key={d.id}
                      sort={{
                        name: d.name,
                        cat: t(`documentCategory.${d.category}`),
                        linked: linked || null,
                        size: d.size,
                        date: d.createdAt.getTime(),
                      }}
                      csv={[
                        d.name, t(`documentCategory.${d.category}`), d.eInvoice ? t("common.yes") : "", d.ocrAt ? t("common.yes") : "", d.invoiceNo ?? "",
                        d.invoiceTotal != null ? csvMoney(Number(d.invoiceTotal), locale) : "", d.invoiceTotal != null ? d.invoiceCurrency ?? currency : "",
                        linkLabel.get(documentLinkOf(d)) ?? "", d.person ? `${d.person.firstName} ${d.person.lastName}`.trim() : "",
                        d.property?.name ?? "", d.unit?.label ?? "", csvNumber(Math.ceil(d.size / 1024), locale), csvDate(d.createdAt),
                      ]}
                    >
                      <TableCell className="font-medium">
                        <span className="flex items-center gap-2">
                          <FileText className="size-4 text-muted-foreground" />
                          {d.name}
                          {d.eInvoice && <Badge variant="secondary">{t("documents.eInvoice")}</Badge>}
                          {d.ocrAt && <Badge variant="outline">{t("ocr.badge")}</Badge>}
                        </span>
                        {(d.invoiceNo || d.invoiceTotal != null) && (
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {d.invoiceNo ? `Nr. ${d.invoiceNo}` : ""}
                            {d.invoiceNo && d.invoiceTotal != null ? " · " : ""}
                            {d.invoiceTotal != null ? money(Number(d.invoiceTotal), locale, d.invoiceCurrency ?? currency) : ""}
                          </span>
                        )}
                      </TableCell>
                      <TableCell>{t(`documentCategory.${d.category}`)}</TableCell>
                      <TableCell className="text-muted-foreground">{linked || t("common.none")}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{fmtSize(d.size)}</TableCell>
                      <TableCell>{date(d.createdAt, df)}</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <DocumentPreview id={d.id} name={d.name} mime={d.mime} />
                          {/* Texterkennung (#148) */}
                          {canWrite && ocrAvailable && !d.ocrAt && d.mime === "application/pdf" && <OcrButton id={d.id} />}
                          {canWrite && (
                            <CostDialog
                              properties={propertyOpts}
                              propertyId={d.propertyId}
                              year={d.createdAt.getFullYear()}
                              defaults={{
                                amount: d.invoiceTotal != null && matchesLedgerCurrency(d.invoiceCurrency ?? undefined, currency)
                                  ? String(d.invoiceTotal)
                                  : undefined,
                                note: [d.name, d.invoiceNo && `Nr. ${d.invoiceNo}`].filter(Boolean).join(" · "),
                              }}
                            />
                          )}
                          <DocumentDialog
                            properties={propertyOpts}
                            units={unitOpts}
                            persons={personOpts}
                            links={linkOpts}
                            doc={{
                              id: d.id,
                              name: d.name,
                              category: d.category,
                              propertyId: d.propertyId,
                              unitId: d.unitId,
                              personId: d.personId,
                              link: documentLinkOf(d),
                            }}
                          />
                          <Button variant="ghost" size="icon" aria-label={t("documents.download")} render={<a href={`/api/documents/${d.id}`} />}>
                            <Download className="size-4" />
                          </Button>
                          <DeleteButton action={deleteDocument} id={d.id} />
                        </div>
                      </TableCell>
                    </DataRow>
                  );
                })}
              </DataBody>
            </Table>
            </DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
