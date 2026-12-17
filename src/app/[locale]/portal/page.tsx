import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { money, date, dateTime, wallTime, decimal } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, TextAreaField } from "@/components/form-fields";
import { reportIssue } from "@/server/actions/portal";
import { recurringComponentAmountAt } from "@/lib/rent-components";
import { PortalEconomics } from "@/components/portal-economics";

export default async function PortalPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);

  const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { personId: true } });
  const personId = dbUser?.personId ?? "__none__";

  const [renters, owners] = await Promise.all([
    prisma.renter.findMany({
      where: { tenantId: user.tenantId, personId },
      include: {
        lease: {
          include: {
            unit: { include: { building: { include: { property: true } } } },
            components: true,
            charges: { include: { payments: { select: { id: true, amount: true, date: true } } }, orderBy: { dueDate: "desc" } },
          },
        },
      },
    }),
    prisma.owner.findMany({
      where: { tenantId: user.tenantId, personId },
      include: { unit: { include: { building: { include: { property: true } } } } },
    }),
  ]);

  const propertyIds = Array.from(
    new Set([
      ...renters.map((r) => r.lease.unit.building.propertyId),
      ...owners.map((o) => o.unit.building.propertyId),
    ]),
  );

  const [resolutions, documents] = await Promise.all([
    propertyIds.length
      ? prisma.resolution.findMany({
          where: { tenantId: user.tenantId, propertyId: { in: propertyIds } },
          orderBy: { number: "asc" },
          include: { subcommunity: { select: { name: true } } },
        })
      : Promise.resolve([]),
    // Datenschutz: nur ausdrücklich dieser Person zugeordnete Dokumente. Objekt-/
    // Wohnungs-Dokumente ohne Personenbezug (Steuer, Versicherung, Kauf …) bleiben
    // intern und werden im Portal nicht angezeigt.
    dbUser?.personId
      ? prisma.document.findMany({
          where: {
            tenantId: user.tenantId,
            // dazu Abrechnungen der eigenen Mietverträge (auch für Mitmieter, an die sie nicht adressiert sind)
            OR: [{ personId: dbUser.personId }, { category: "ABRECHNUNG", leaseId: { in: renters.map((r) => r.leaseId) } }],
          },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);

  const myTickets = await prisma.ticket.findMany({
    where: { tenantId: user.tenantId, reporterId: user.id },
    include: { updates: { orderBy: { createdAt: "desc" } } },
    orderBy: { createdAt: "desc" },
  });

  const now = new Date();
  const openItems = renters.flatMap((r) =>
    r.lease.charges
      .map((c) => {
        const paid = c.payments.reduce((a, p) => a + Number(p.amount), 0);
        return { c, open: Number(c.amount) - paid };
      })
      .filter((x) => x.open > 0.001),
  );

  // Zahlungsverlauf: NUR tatsächlich erfasste Zahlungen (nicht offene Posten,
  // die stehen bereits unter „Offene Posten") — #37.
  const paymentHistory = renters
    .flatMap((r) =>
      r.lease.charges.flatMap((c) =>
        c.payments.map((p) => ({ id: p.id, date: p.date, amount: Number(p.amount), type: c.type })),
      ),
    )
    .sort((a, b) => b.date.getTime() - a.date.getTime());

  const warm = (l: (typeof renters)[number]["lease"]) =>
    Number(l.rentCold) + recurringComponentAmountAt(l.components, now);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t("portal.welcome")}, {user.name}
        </h1>
        <p className="text-sm text-muted-foreground">{t(`userRole.${user.role}`)}</p>
      </div>

      {/* Mieter: Mietverhältnisse */}
      {renters.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("portal.myLeases")}</CardTitle>
            <CrudDialog
              trigger={
                <Button size="sm">
                  <Plus className="size-4" />
                  {t("portal.report")}
                </Button>
              }
              title={t("portal.report")}
              action={reportIssue}
              submitLabel={t("common.create")}
            >
              <TextField name="title" label={t("portal.issueTitle")} />
              <TextAreaField name="description" label={t("rentComponent.note")} />
            </CrudDialog>
          </CardHeader>
          <CardContent className="space-y-2">
            {renters.map((r) => (
              <div key={r.id} className="rounded-md border px-3 py-2 text-sm">
                <div className="font-medium">
                  {r.lease.unit.building.property.name} · {r.lease.unit.label}
                </div>
                <div className="text-muted-foreground">
                  {t("leases.warmRent")}: {money(warm(r.lease), locale, currency)} · {t("leases.start")}: {date(r.lease.startDate, df)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Mieter: eigene Schadensmeldungen + Status */}
      {myTickets.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("portal.myTickets")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {myTickets.map((tk) => (
              <div key={tk.id} className="space-y-2 rounded-md border px-3 py-2 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium">{tk.title}</div>
                    <div className="text-xs text-muted-foreground">{date(tk.createdAt, df)}</div>
                  </div>
                  <Badge variant={tk.status === "ERLEDIGT" ? "secondary" : "outline"}>
                    {t(`ticketStatus.${tk.status}`)}
                  </Badge>
                </div>
                {tk.visitAt && tk.status !== "ERLEDIGT" && (
                  <div className="text-xs">
                    {t("portal.visitAt")}: <span className="font-medium">{wallTime(tk.visitAt, df)}</span>
                  </div>
                )}
                {/* Verlauf: Status, Termin, Nachrichten der Verwaltung (#100) */}
                {tk.updates.length > 0 && (
                  <ul className="space-y-1 border-l-2 pl-3 text-xs text-muted-foreground">
                    {tk.updates.map((u) => (
                      <li key={u.id}>
                        <span>{dateTime(u.createdAt, df)}</span>
                        {u.status && <> · {t(`ticketStatus.${u.status}`)}</>}
                        {u.visitAt && <> · {t("portal.visitAt")}: {wallTime(u.visitAt, df)}</>}
                        {u.message && <div className="whitespace-pre-line text-foreground">{u.message}</div>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Mieter: offene Posten */}
      {renters.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("portal.myOpenItems")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {openItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("portal.noOpenItems")}</p>
            ) : (
              openItems.map(({ c, open }) => (
                <div key={c.id} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">
                    {t(`chargeType.${c.type}`)} · {date(c.period, df)}
                  </span>
                  <span className="font-medium">{money(open, locale, currency)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Mieter: Zahlungsverlauf */}
      {renters.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("portal.paymentHistory")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {paymentHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("portal.noPayments")}</p>
            ) : (
              paymentHistory.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">
                    {t(`chargeType.${p.type}`)} · {date(p.date, df)}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-medium">{money(p.amount, locale, currency)}</span>
                    <Badge variant="secondary">{t("portal.chargeStatus.paid")}</Badge>
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Eigentümer bzw. Vermieter von Mietobjekten: wirtschaftliche Übersicht (#185) */}
      {dbUser?.personId && <PortalEconomics tenantId={user.tenantId} personId={dbUser.personId} locale={locale} currency={currency} />}

      {/* Eigentümer: Eigentum */}
      {owners.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("portal.myUnits")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {owners.map((o) => (
              <div key={o.id} className="rounded-md border px-3 py-2 text-sm">
                <div className="font-medium">
                  {o.unit.building.property.name} · {o.unit.label}
                </div>
                <div className="text-muted-foreground">
                  MEA {decimal(o.unit.mea, locale)} · {t("weg.share")}: {decimal(o.share, locale)}‰
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Eigentümer: Beschlüsse */}
      {owners.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("portal.resolutions")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {resolutions.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("portal.noResolutions")}</p>
            ) : (
              resolutions.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-sm">
                  <span>
                    #{r.number} · {r.title}
                    {r.subcommunity && ` (${r.subcommunity.name})`}
                  </span>
                  <Badge variant={r.result === "ANGENOMMEN" ? "secondary" : "outline"}>
                    {t(`resolutionResult.${r.result}`)}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Dokumente */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("portal.myDocuments")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {documents.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("portal.noDocuments")}</p>
          ) : (
            documents.map((d) => (
              <a
                key={d.id}
                href={`/api/documents/${d.id}`}
                className="flex justify-between rounded-md border px-3 py-2 text-sm hover:bg-muted"
              >
                <span>{d.name}</span>
                <span className="text-muted-foreground">{t(`documentCategory.${d.category}`)}</span>
              </a>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
