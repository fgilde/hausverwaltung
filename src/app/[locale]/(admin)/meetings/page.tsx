import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { csvDate } from "@/lib/data-table";
import { MeetingDialog } from "@/components/meeting-dialogs";

export default async function MeetingsPage({
  searchParams,
}: {
  searchParams: Promise<{ propertyId?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;

  const wegProps = await prisma.property.findMany({
    where: { tenantId, management: "WEG" },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  const propertyId = sp.propertyId || wegProps[0]?.id;

  if (!propertyId) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("meetings.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("meetings.subtitle")}</p>
        </div>
        <p className="text-sm text-muted-foreground">{t("weg.noWeg")}</p>
      </div>
    );
  }

  const [meetings, resolutions] = await Promise.all([
    prisma.meeting.findMany({
      where: { tenantId, propertyId },
      include: { _count: { select: { agendaItems: true, resolutions: true } } },
      orderBy: { date: "desc" },
    }),
    prisma.resolution.findMany({ where: { tenantId, propertyId }, orderBy: { number: "asc" }, include: { subcommunity: { select: { name: true } } } }),
  ]);

  const propertyOpts = wegProps.map((p) => ({ value: p.id, label: p.name }));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("meetings.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("meetings.subtitle")}</p>
        </div>
        <MeetingDialog properties={propertyOpts} />
      </div>

      <form className="flex items-end gap-3">
        <div className="space-y-1">
          <label className="text-xs text-muted-foreground">{t("meetings.property")}</label>
          <select name="propertyId" defaultValue={propertyId} className="flex h-9 rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30">
            {wegProps.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}
          </select>
        </div>
        <Button type="submit" size="sm" variant="outline">{t("common.search")}</Button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("meetings.title")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {meetings.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("meetings.empty")}</p>
          ) : (
            <DataTable id="mtg" search={false} defaultSort="date:desc">
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="title">{t("fields.name")}</SortHead>
                  <SortHead col="date" firstDir="desc">{t("fields.date")}</SortHead>
                  <SortHead col="status">{t("leases.status")}</SortHead>
                  <SortHead col="agenda" firstDir="desc" className="text-right">{t("meetings.agenda")}</SortHead>
                  <SortHead col="res" firstDir="desc" className="text-right">{t("meetings.resolutions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={5}>
                {meetings.map((m) => (
                  <DataRow key={m.id} sort={{ title: m.title, date: m.date.getTime(), status: m.status, agenda: m._count.agendaItems, res: m._count.resolutions }} search={m.title}>
                    <TableCell className="font-medium">
                      <Link href={`/meetings/${m.id}`} className="hover:underline">
                        {m.title}
                      </Link>
                    </TableCell>
                    <TableCell>{date(m.date, df)}</TableCell>
                    <TableCell>
                      <Badge variant={m.status === "DURCHGEFUEHRT" ? "secondary" : "outline"}>
                        {t(`meetingStatus.${m.status}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">{m._count.agendaItems}</TableCell>
                    <TableCell className="text-right">{m._count.resolutions}</TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>

      {/* Beschlusssammlung */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("meetings.collection")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {resolutions.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("meetings.noResolutions")}</p>
          ) : (
            <DataTable id="res" csvName={t("meetings.resolutions")} csvColumns={[t("meetings.number"), t("fields.name"), t("weg.subcommunity"), t("fields.date"), t("meetings.result"), t("meetings.yes"), t("meetings.no"), t("meetings.abstain")]} defaultSort="date:desc" filters={[{ col: "result", label: t("meetings.result"), options: [...new Set(resolutions.map((x) => x.result))].map((k) => ({ value: k, label: t(`resolutionResult.${k}`) })) }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="no" className="w-16">{t("meetings.number")}</SortHead>
                  <SortHead col="title">{t("fields.name")}</SortHead>
                  <SortHead col="date" firstDir="desc">{t("fields.date")}</SortHead>
                  <SortHead col="result">{t("meetings.result")}</SortHead>
                  <SortHead className="text-right">{t("meetings.votes")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={5}>
                {resolutions.map((r) => (
                  <DataRow key={r.id} sort={{ no: r.number, title: r.title, date: r.date.getTime(), result: r.result }} search={`${r.number} ${r.title} ${r.subcommunity?.name ?? ""}`} filter={{ result: r.result }}
                    csv={[String(r.number), r.title, r.subcommunity?.name ?? "", csvDate(r.date), t(`resolutionResult.${r.result}`), String(r.votesYes), String(r.votesNo), String(r.votesAbstain)]}>
                    <TableCell className="font-mono">{r.number}</TableCell>
                    <TableCell className="font-medium">
                      {r.title}
                      {r.subcommunity && <Badge variant="outline" className="ml-2">{r.subcommunity.name}</Badge>}
                    </TableCell>
                    <TableCell>{date(r.date, df)}</TableCell>
                    <TableCell>
                      <Badge variant={r.result === "ANGENOMMEN" ? "secondary" : r.result === "ABGELEHNT" ? "destructive" : "outline"}>
                        {t(`resolutionResult.${r.result}`)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {r.votesYes}/{r.votesNo}/{r.votesAbstain}
                    </TableCell>
                  </DataRow>
                ))}
              </DataBody>
            </Table>
</DataTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
