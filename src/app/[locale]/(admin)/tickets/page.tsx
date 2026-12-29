import { getTranslations, getLocale } from "next-intl/server";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { buildingOptions } from "@/server/building-options";
import { date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DataTable, DataBody, DataRow, SortHead } from "@/components/data-table";
import { Clock } from "lucide-react";
import { TicketDialog, TicketHistoryDialog, ContractorDialog, MaintenanceDialog } from "@/components/ticket-dialogs";
import { DeleteButton } from "@/components/delete-button";
import { LinkedDocs } from "@/components/document-dialog";
import {
  deleteTicket,
  deleteContractor,
  deleteMaintenance,
  advanceMaintenance,
  addTicketTime,
} from "@/server/actions/maintenance";
import { PhoneLink } from "@/components/phone-link";
import { Link } from "@/i18n/navigation";

export default async function TicketsPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;

  const [tickets, contractors, maintenance, properties, units, users] = await Promise.all([
    prisma.ticket.findMany({
      where: { tenantId },
      include: {
        property: true, building: { select: { name: true } }, unit: { include: { building: { select: { name: true } } } }, contractor: true, assignee: true, _count: { select: { documents: true } },
        // Verlauf (#119): Oberfläche, Portal, REST-API und MCP
        updates: { orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, author: true, status: true, visitAt: true, message: true } },
      },
      orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
    }),
    prisma.contractor.findMany({ where: { tenantId }, orderBy: { name: "asc" } }),
    prisma.maintenanceContract.findMany({
      where: { tenantId },
      include: { property: true, building: { select: { name: true } }, contractor: true, _count: { select: { documents: true } } },
      orderBy: { nextDue: "asc" },
    }),
    prisma.property.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
    prisma.unit.findMany({ where: { tenantId }, include: { building: { include: { property: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const buildingOpts = await buildingOptions(tenantId);

  const propertyOpts = properties.map((p) => ({ value: p.id, label: p.name }));
  const unitOpts = units.map((u) => ({ value: u.id, label: `${u.building.property.name} · ${u.label}` }));
  const contractorOpts = contractors.map((c) => ({ value: c.id, label: `${c.name} (${c.trade})` }));
  const userOpts = users.map((u) => ({ value: u.id, label: u.name }));

  const now = new Date();
  const prioVariant = (p: string) => (p === "HOCH" ? "destructive" : p === "MITTEL" ? "secondary" : "outline");
  const statusVariant = (s: string) =>
    s === "ERLEDIGT" ? "secondary" : s === "IN_ARBEIT" ? "default" : s === "WARTEND" ? "outline" : "outline";
  const fmtTime = (min: number) => `${Math.floor(min / 60)}h ${min % 60}m`;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("tickets.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("tickets.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" render={<a href="/api/export/tickets" />}>
            {t("common.exportCsv")}
          </Button>
          <TicketDialog properties={propertyOpts} buildings={buildingOpts} units={unitOpts} contractors={contractorOpts} users={userOpts} />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {tickets.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">{t("tickets.empty")}</p>
          ) : (
            <DataTable csvName={t("tickets.title")} defaultSort="status:asc" filters={[{ col: "status", label: t("tickets.status"), options: ["OFFEN", "IN_ARBEIT", "WARTEND", "ERLEDIGT"].map((k) => ({ value: k, label: t(`ticketStatus.${k}`) })) }, { col: "prio", label: t("tickets.priority"), options: ["HOCH", "MITTEL", "NIEDRIG"].map((k) => ({ value: k, label: t(`ticketPriority.${k}`) })) }, { col: "cat", label: t("tickets.category"), options: [...new Set(tickets.map((x) => x.category))].map((k) => ({ value: k, label: t(`ticketCategory.${k}`) })) }]}>
<Table>
              <TableHeader>
                <TableRow>
                  <SortHead col="title">{t("fields.name")}</SortHead>
                  <SortHead col="cat">{t("tickets.category")}</SortHead>
                  <SortHead col="prio" firstDir="desc">{t("tickets.priority")}</SortHead>
                  <SortHead col="status">{t("tickets.status")}</SortHead>
                  <SortHead col="due">{t("tickets.dueDate")}</SortHead>
                  <SortHead col="assignee">{t("tickets.assignee")}</SortHead>
                  <SortHead col="time" firstDir="desc" className="text-right">{t("tickets.time")}</SortHead>
                  <SortHead csv={false} className="w-32 text-right">{t("common.actions")}</SortHead>
                </TableRow>
              </TableHeader>
              <DataBody colSpan={8}>
                {tickets.map((tk) => {
                  const overdue = tk.dueDate && tk.dueDate < now && tk.status !== "ERLEDIGT";
                  // Standard: offen → in Arbeit → wartend → erledigt, darin Priorität hoch zuerst, dann Fälligkeit
                  const stRank = ["OFFEN", "IN_ARBEIT", "WARTEND", "ERLEDIGT"].indexOf(tk.status);
                  const prRank = ["NIEDRIG", "MITTEL", "HOCH"].indexOf(tk.priority);
                  const dueKey = tk.dueDate ? tk.dueDate.toISOString().slice(0, 10) : "9999";
                  return (
                    <DataRow key={tk.id} sort={{ title: tk.title, cat: t(`ticketCategory.${tk.category}`), prio: prRank, status: `${stRank}|${2 - prRank}|${dueKey}`, due: tk.dueDate?.getTime() ?? null, assignee: tk.assignee?.name ?? null, time: tk.timeSpentMin }} search={`${tk.title} ${tk.description ?? ""} ${t(`ticketCategory.${tk.category}`)} ${t(`ticketStatus.${tk.status}`)} ${tk.assignee?.name ?? ""}`} filter={{ status: tk.status, prio: tk.priority, cat: tk.category }}>
                      <TableCell className="font-medium">
                        {tk.title}
                        {/* wo: Objekt · Haus bzw. Wohnung */}
                        {tk.property && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {[tk.property.name, tk.unit ? tk.unit.label : tk.building?.name].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{t(`ticketCategory.${tk.category}`)}</TableCell>
                      <TableCell>
                        <Badge variant={prioVariant(tk.priority)}>{t(`ticketPriority.${tk.priority}`)}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(tk.status)}>{t(`ticketStatus.${tk.status}`)}</Badge>
                      </TableCell>
                      <TableCell className={overdue ? "font-medium text-destructive" : "text-muted-foreground"}>
                        {tk.dueDate ? date(tk.dueDate, df) : t("common.none")}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {tk.assignee?.name ?? t("tickets.unassigned")}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">{fmtTime(tk.timeSpentMin)}</TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {/* Fotos, Kostenvoranschläge, Rechnungen am Ticket (#99) */}
                          <LinkedDocs
                            link={`ticket:${tk.id}`}
                            count={tk._count.documents}
                            preset={{ propertyId: tk.propertyId, unitId: tk.unitId }}
                          />
                          <TicketHistoryDialog ticketId={tk.id} title={tk.title} hasReporter={!!tk.reporterId} updates={tk.updates} />
                          {/* Zeit erfassen: +15 min Schnellbuchung */}
                          <form action={addTicketTime}>
                            <input type="hidden" name="id" value={tk.id} />
                            <input type="hidden" name="minutes" value="15" />
                            <Button type="submit" variant="ghost" size="icon" aria-label={t("tickets.addTime")}>
                              <Clock className="size-4" />
                            </Button>
                          </form>
                          <TicketDialog
                            properties={propertyOpts}
                            buildings={buildingOpts}
                            units={unitOpts}
                            contractors={contractorOpts}
                            users={userOpts}
                            ticket={{
                              id: tk.id,
                              title: tk.title,
                              description: tk.description,
                              category: tk.category,
                              priority: tk.priority,
                              status: tk.status,
                              propertyId: tk.propertyId,
                              buildingId: tk.buildingId,
                              unitId: tk.unitId,
                              contractorId: tk.contractorId,
                              assigneeId: tk.assigneeId,
                              dueDate: tk.dueDate,
                              reminderDate: tk.reminderDate,
                              visitAt: tk.visitAt,
                              hasReporter: !!tk.reporterId,
                            }}
                          />
                          <DeleteButton action={deleteTicket} id={tk.id} />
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

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Handwerker */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("tickets.contractors")}</CardTitle>
            <ContractorDialog />
          </CardHeader>
          <CardContent className="space-y-2">
            {contractors.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("tickets.noContractors")}</p>
            ) : (
              contractors.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                  <div className="text-sm">
                    <Link href={`/contractors/${c.id}`} className="font-medium hover:underline" data-testid={`contractor-${c.id}`}>
                      {c.name}
                    </Link>
                    <span className="text-muted-foreground"> · {c.trade}</span>
                    {c.phone || c.email ? (
                      <div className="text-xs text-muted-foreground">
                        {c.phone && <PhoneLink phone={c.phone} />}
                        {c.phone && c.email ? " · " : ""}
                        {c.email}
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center">
                    <ContractorDialog contractor={c} />
                    <DeleteButton action={deleteContractor} id={c.id} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Wartung */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{t("tickets.maintenance")}</CardTitle>
            <MaintenanceDialog properties={propertyOpts} buildings={buildingOpts} contractors={contractorOpts} />
          </CardHeader>
          <CardContent className="space-y-2">
            {maintenance.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("tickets.noMaintenance")}</p>
            ) : (
              maintenance.map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-md border px-3 py-2">
                  <div className="text-sm">
                    <span className="font-medium">{m.title}</span>
                    <div className="text-xs text-muted-foreground">
                      {m.property.name}{m.building && ` · ${m.building.name}`} · {t("tickets.nextDue")}: {date(m.nextDue, df)}
                      {m.nextDue < now && (
                        <Badge variant="destructive" className="ml-2">
                          {t("tickets.overdue")}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <form action={advanceMaintenance}>
                      <input type="hidden" name="id" value={m.id} />
                      <Button type="submit" variant="ghost" size="sm">
                        {t("tickets.markNext")}
                      </Button>
                    </form>
                    <LinkedDocs link={`maintenance:${m.id}`} count={m._count.documents} preset={{ propertyId: m.propertyId, category: "PROTOKOLL" }} />
                    <MaintenanceDialog properties={propertyOpts} buildings={buildingOpts} contractors={contractorOpts} contract={m} />
                    <DeleteButton action={deleteMaintenance} id={m.id} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
