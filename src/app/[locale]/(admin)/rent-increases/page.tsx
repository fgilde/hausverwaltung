import { getTenantCurrency } from "@/lib/tenant-currency";
import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DeleteButton } from "@/components/delete-button";
import { RentIncreaseDialog } from "@/components/lease-dialogs";
import { reasonFor, RentIndexDialog, RentTraitsDialog } from "@/components/rent-index-check";
import { deleteRentIndex } from "@/server/actions/rent-index";
import { rentIncreaseCandidates } from "@/server/rent-index";

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Mieterhöhung nach Mietspiegel (Issue 04): Mietspiegel pflegen, Kandidaten prüfen, Verlangen vorbereiten. */
export default async function RentIncreasesPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const currency = await getTenantCurrency(user.tenantId);
  const df = await getDateLocale(locale);
  const now = new Date();
  const m = (x: number) => money(x, locale, currency);

  const [indexes, candidates] = await Promise.all([
    prisma.rentIndex.findMany({
      where: { tenantId: user.tenantId },
      include: { _count: { select: { fields: true, modifiers: true } } },
      orderBy: [{ city: "asc" }, { validFrom: "desc" }],
    }),
    rentIncreaseCandidates(user.tenantId, now),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("rentIndex.title")}
          </h1>
        </div>
        <RentIndexDialog />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("rentIndex.indexes")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {indexes.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {t("rentIndex.emptyIndexes")}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("rentIndex.name")}</TableHead>
                  <TableHead>{t("rentIndex.city")}</TableHead>
                  <TableHead>{t("rentIndex.validity")}</TableHead>
                  <TableHead className="text-right">
                    {t("rentIndex.fieldCount")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("rentIndex.modifierCount")}
                  </TableHead>
                  <TableHead className="w-16 text-right">
                    {t("common.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {indexes.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium">
                      {i.name}{" "}
                      {i.qualified && (
                        <Badge variant="outline">
                          {t("rentIndex.qualifiedYes")}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>{i.city}</TableCell>
                    <TableCell>
                      {date(i.validFrom, df)} –{" "}
                      {i.validTo ? date(i.validTo, df) : t("leases.unlimited")}
                    </TableCell>
                    <TableCell className="text-right">
                      {i._count.fields}
                    </TableCell>
                    <TableCell className="text-right">
                      {i._count.modifiers}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <DeleteButton action={deleteRentIndex} id={i.id} />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("rentIndex.candidates")}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {candidates.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {t("rentIndex.emptyCandidates")}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("rentIndex.lease")}</TableHead>
                  <TableHead className="text-right">
                    {t("rentIndex.current")}
                  </TableHead>
                  <TableHead className="text-right">
                    {t("rentIndex.perM2")}
                  </TableHead>
                  <TableHead>{t("rentIndex.span")}</TableHead>
                  <TableHead className="text-right">
                    {t("rentIndex.capShort")}
                  </TableHead>
                  <TableHead>{t("rentIndex.requestFrom")}</TableHead>
                  <TableHead className="text-right">
                    {t("rentIndex.suggestion")}
                  </TableHead>
                  <TableHead className="w-64 text-right">
                    {t("common.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {candidates.map((c) => {
                  const l = c.lease;
                  const names = l.renters
                    .map((r) =>
                      [r.person.firstName, r.person.lastName]
                        .filter(Boolean)
                        .join(" "),
                    )
                    .join(", ");
                  return (
                    <TableRow key={l.id}>
                      <TableCell>
                        <Link
                          href={`/leases/${l.id}`}
                          className="font-medium hover:underline"
                        >
                          {l.unit.building.property.name} · {l.unit.label}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {names}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        {m(c.current)}
                      </TableCell>
                      <TableCell className="text-right">
                        {c.perM2 != null ? m(c.perM2) : "–"}
                      </TableCell>
                      <TableCell>
                        {c.comp ? (
                          `${m(c.comp.perM2.low)} – ${m(c.comp.perM2.high)}`
                        ) : (
                          <span className="text-muted-foreground">
                            {c.index
                              ? t("rentIndex.noFieldShort")
                              : t("rentIndex.noIndexShort")}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {c.capMax != null ? m(c.capMax) : "–"}
                      </TableCell>
                      <TableCell>
                        <span
                          className={
                            c.requestFrom > now ? "text-muted-foreground" : ""
                          }
                        >
                          {date(c.requestFrom, df)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {c.suggestion != null
                          ? `+${m(c.suggestion - c.current)}`
                          : "–"}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-2">
                          {c.index && <RentTraitsDialog check={c} locale={locale} currency={currency} />}
                          {c.pending ? (
                            <Badge variant="outline">
                              {t("rentIndex.pendingShort")}
                            </Badge>
                          ) : c.suggestion != null && c.requestFrom <= now ? (
                            <RentIncreaseDialog
                              leaseId={l.id}
                              effectiveGuess={iso(c.effectiveFrom)}
                              capBase={c.capBase}
                              capPercent={
                                l.unit.building.property.rentCapPercent
                              }
                              newRent={c.suggestion}
                              reason={reasonFor(c, locale, currency)}
                              triggerLabel={t("rentIndex.prepare")}
                            />
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
