import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { prisma } from "@/lib/prisma";
import { date } from "@/lib/format";
import { leaseReadings } from "@/lib/lease-readings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataBody, DataRow, DataTable, SortHead } from "@/components/data-table";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";

/** Zählerstände der Mietzeit mit Verbrauch und Ablesegrund (#368). */
export async function LeaseMetersCard({ tenantId, lease, locale, df }: { tenantId: string; lease: { unitId: string; startDate: Date; endDate: Date | null }; locale: string; df: string }) {
  const t = await getTranslations();
  const meters = await prisma.meter.findMany({ where: { tenantId, unitId: lease.unitId }, include: { readings: true }, orderBy: [{ type: "asc" }, { createdAt: "asc" }] });
  const rows = meters.flatMap((meter) =>
    leaseReadings(meter.readings.map((r) => ({ ...r, value: Number(r.value) })), lease.startDate, lease.endDate).map((x) => ({ meter, ...x })),
  );
  const n = (x: number) => x.toLocaleString(locale, { maximumFractionDigits: 4 });
  return (
    <Card data-testid="lease-meters">
      <CardHeader>
        <CardTitle className="text-base">{t("meters.title")}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">{t("unitDetail.noReadings")}</p>
        ) : (
          <DataTable csvName={t("meters.title")} defaultSort="date:desc">
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="date" firstDir="desc">{t("fields.date")}</SortHead>
                  <SortHead col="type">{t("fields.meterType")}</SortHead>
                  <SortHead col="serial">{t("fields.serialNo")}</SortHead>
                  <SortHead col="location">{t("meters.location")}</SortHead>
                  <SortHead col="value" className="text-right">{t("fields.value")}</SortHead>
                  <SortHead col="used" className="text-right">{t("meters.consumption")}</SortHead>
                  <SortHead col="reason">{t("meters.reason")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={7}>
                {rows.map(({ meter: m, reading: r, used }) => {
                  const reason = [r.reason ? t(`readingReason.${r.reason}`) : "", r.note ?? ""].filter(Boolean).join(" · ");
                  return (
                    <DataRow key={r.id} sort={{ date: r.date.getTime(), type: t(`meterType.${m.type}`), serial: m.serialNo, location: m.location, value: r.value, used, reason: reason || null }} search={`${m.serialNo} ${m.location ?? ""} ${t(`meterType.${m.type}`)} ${reason}`}>
                      <TableCell>{date(r.date, df)}</TableCell>
                      <TableCell>{t(`meterType.${m.type}`)}</TableCell>
                      <TableCell>
                        <Link href={`/units/${lease.unitId}`} className="hover:underline">{m.serialNo}</Link>
                      </TableCell>
                      <TableCell>{m.location}</TableCell>
                      <TableCell className="text-right tabular-nums">{n(r.value)}</TableCell>
                      <TableCell className="text-right tabular-nums">{used == null ? "–" : n(used)}</TableCell>
                      <TableCell className="whitespace-normal text-muted-foreground">{reason}</TableCell>
                    </DataRow>
                  );
                })}
              </DataBody>
            </Table>
          </DataTable>
        )}
      </CardContent>
    </Card>
  );
}
