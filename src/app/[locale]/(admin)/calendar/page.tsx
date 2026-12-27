import { getTranslations, getLocale } from "next-intl/server";
import { ChevronLeft, ChevronRight, CalendarDays, FileText, User } from "lucide-react";
import { requireUser, roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { loadDeadlines } from "@/server/deadlines";
import { CALENDAR_GROUPS, deadlineGroup, type CalendarGroup } from "@/lib/deadlines";
import { cn } from "@/lib/utils";
import { CalendarFeedCard } from "@/components/calendar-feed-card";
import { prisma } from "@/lib/prisma";
import { date, intlLocale } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import { Link } from "@/i18n/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AppointmentDialog } from "@/components/appointment-dialog";
import { DeleteButton } from "@/components/delete-button";
import { deleteAppointment } from "@/server/actions/appointments";

type CalEvent = { id: string; date: Date; label: string; group: CalendarGroup; href: string };

const DOT: Record<CalendarGroup, string> = {
  appointment: "bg-primary",
  lease: "bg-sky-500",
  maintenance: "bg-amber-500",
  meeting: "bg-violet-500",
  deadline: "bg-red-500",
};
const SHOWN = 3; // Einträge je Tag, der Rest klappt auf

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; month?: string; hide?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const tenantId = user.tenantId;
  const now = new Date();

  const year = Number(sp.year) || now.getFullYear();
  const month = sp.month != null ? Number(sp.month) : now.getMonth(); // 0-basiert
  const first = new Date(Date.UTC(year, month, 1));
  const last = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59));
  const daysInMonth = last.getUTCDate();

  const writer = roleAllows(user.role, WRITE_ROLES);
  const [allAppointments, meetings, properties, persons, documents, allDeadlines, feedUser] = await Promise.all([
    prisma.appointment.findMany({
      where: { tenantId, start: { gte: first, lte: last } },
      include: {
        property: { select: { name: true } },
        persons: { select: { id: true, firstName: true, lastName: true }, orderBy: { lastName: "asc" } },
        documents: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      },
      orderBy: { start: "asc" },
    }),
    prisma.meeting.findMany({
      where: { tenantId, date: { gte: first, lte: last } },
      include: { property: { select: { name: true } } },
    }),
    prisma.property.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.person.findMany({ where: { tenantId }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    prisma.document.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 500, select: { id: true, name: true } }),
    loadDeadlines(tenantId, first, last, writer),
    prisma.user.findUnique({ where: { id: user.id }, select: { calendarTokenHash: true } }),
  ]);
  // ausgeblendete Gruppen stehen in der URL und gelten beim Blättern weiter
  const hidden = new Set((sp.hide ?? "").split(",").filter((g): g is CalendarGroup => (CALENDAR_GROUPS as string[]).includes(g)));
  const appointments = hidden.has("appointment") ? [] : allAppointments;
  const calHref = (at: { year: number; month: number } | null, hide: Iterable<string> = hidden) => {
    const q = new URLSearchParams(at ? { year: String(at.year), month: String(at.month) } : {});
    const h = [...hide].join(",");
    if (h) q.set("hide", h);
    return `/calendar${q.size ? `?${q}` : ""}`;
  };
  const personOpts = persons.map((p) => ({ value: p.id, label: `${p.lastName}${p.firstName ? `, ${p.firstName}` : ""}` }));
  const documentOpts = documents.map((d) => ({ value: d.id, label: d.name }));

  const propertyOpts = properties.map((p) => ({ value: p.id, label: p.name }));

  const events: CalEvent[] = [
    ...allAppointments.map((a) => ({ id: a.id, date: a.start, label: `${a.title}${a.property ? ` · ${a.property.name}` : ""}`, group: "appointment" as const, href: `#termin-${a.id}` })),
    ...meetings.map((m) => ({ id: m.id, date: m.date, label: `${t("appointmentType.VERSAMMLUNG")}: ${m.title}`, group: "meeting" as const, href: "/meetings" })),
    ...allDeadlines.map((d) => ({ id: d.id, date: d.date, label: t(`deadline.${d.kind}`, d.params), group: deadlineGroup(d.kind), href: d.href })),
  ]
    .filter((e) => !hidden.has(e.group))
    .sort((a, b) => +a.date - +b.date);
  const deadlines = events.filter((e) => e.group !== "appointment");
  const byDay = new Map<number, CalEvent[]>();
  for (const e of events) byDay.set(e.date.getUTCDate(), [...(byDay.get(e.date.getUTCDate()) ?? []), e]);

  // Monatsraster, Woche beginnt Montag.
  const firstWeekday = (first.getUTCDay() + 6) % 7; // 0 = Montag
  const cells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const prev = month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 };
  const next = month === 11 ? { year: year + 1, month: 0 } : { year, month: month + 1 };
  const monthName = new Intl.DateTimeFormat(intlLocale(locale), {
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month, 1)));
  const weekdays =
    locale === "de"
      ? ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
      : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  const entry = (e: CalEvent) => {
    const cls = "flex items-center gap-1 rounded text-[11px] hover:bg-muted hover:underline max-sm:justify-center max-sm:py-0.5";
    const inner = (
      <>
        <span className={cn("size-1.5 shrink-0 rounded-full max-sm:size-2", DOT[e.group])} />
        <span className="truncate max-sm:sr-only">{e.label}</span>
      </>
    );
    return e.href.startsWith("#") ? (
      <a key={e.id} href={e.href} title={e.label} className={cls}>{inner}</a>
    ) : (
      <Link key={e.id} href={e.href} title={e.label} className={cls}>{inner}</Link>
    );
  };

  const isToday = (d: number) =>
    now.getUTCFullYear() === year && now.getUTCMonth() === month && now.getUTCDate() === d;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("calendar.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("calendar.subtitle")}</p>
        </div>
        <AppointmentDialog properties={propertyOpts} persons={personOpts} documents={documentOpts} />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base capitalize">{monthName}</CardTitle>
          <div className="flex gap-1">
            <Button variant="outline" size="icon" render={<Link href={calHref(prev)} />}>
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="outline" size="sm" render={<Link href={calHref(null)} />}>
              {t("calendar.today")}
            </Button>
            <Button variant="outline" size="icon" render={<Link href={calHref(next)} />}>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-3 flex flex-wrap gap-1.5" data-testid="calendar-groups">
            {CALENDAR_GROUPS.map((g) => {
              const on = !hidden.has(g);
              return (
                <Link
                  key={g} href={calHref({ year, month }, on ? [...hidden, g] : [...hidden].filter((x) => x !== g))} scroll={false} data-testid={`calendar-group-${g}`} data-on={on}
                  className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs hover:bg-muted", !on && "text-muted-foreground line-through opacity-60")}
                >
                  <span className={cn("size-2 rounded-full", DOT[g])} />
                  {t(`calendar.group.${g}`)}
                </Link>
              );
            })}
          </div>
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border text-sm">
            {weekdays.map((w) => (
              <div key={w} className="bg-muted px-2 py-1.5 text-center text-xs font-medium text-muted-foreground">
                {w}
              </div>
            ))}
            {cells.map((d, i) => (
              <div key={i} className="min-h-24 min-w-0 bg-card p-1.5 align-top max-sm:min-h-14">
                {d && (
                  <>
                    <div className={`mb-1 text-xs ${isToday(d) ? "font-bold text-primary" : "text-muted-foreground"}`}>
                      {isToday(d) ? (
                        <span className="inline-flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                          {d}
                        </span>
                      ) : (
                        d
                      )}
                    </div>
                    <div className="space-y-0.5">
                      {(byDay.get(d) ?? []).slice(0, SHOWN).map(entry)}
                      {(byDay.get(d)?.length ?? 0) > SHOWN && (
                        <details className="group/more">
                          <summary className="cursor-pointer list-none text-[11px] font-medium text-muted-foreground hover:text-foreground group-open/more:hidden max-sm:text-center">
                            +{byDay.get(d)!.length - SHOWN}
                          </summary>
                          <div className="space-y-0.5">{byDay.get(d)!.slice(SHOWN).map(entry)}</div>
                        </details>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Fristen dieses Monats */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("deadline.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {deadlines.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("deadline.empty")}</p>
          ) : (
            deadlines.map((d) => (
              <Link key={d.id} href={d.href} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted/50">
                <span className={cn("size-2 shrink-0 rounded-full", DOT[d.group])} />
                <span className="w-24 shrink-0 text-muted-foreground">{date(d.date, df)}</span>
                <span>{d.label}</span>
              </Link>
            ))
          )}
        </CardContent>
      </Card>

      {/* Kommende Termine (Liste) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("calendar.upcoming")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {appointments.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("calendar.empty")}</p>
          ) : (
            appointments.map((a) => (
              <div key={a.id} id={`termin-${a.id}`} className="flex scroll-mt-20 items-center justify-between rounded-md border px-3 py-2 target:border-primary">
                <div className="flex items-center gap-2 text-sm">
                  <CalendarDays className="size-4 text-muted-foreground" />
                  <div>
                    <span className="font-medium">{a.title}</span>
                    <span className="ml-2">
                      <Badge variant="outline">{t(`appointmentType.${a.type}`)}</Badge>
                    </span>
                    <div className="text-xs text-muted-foreground">
                      {date(a.start, df)}
                      {a.property ? ` · ${a.property.name}` : ""}
                      {a.location ? ` · ${a.location}` : ""}
                    </div>
                    {(a.persons.length > 0 || a.documents.length > 0) && (
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                        {a.persons.map((p) => (
                          <Link key={p.id} href={`/persons/${p.id}`} className="flex items-center gap-1 hover:underline">
                            <User className="size-3" />{p.firstName} {p.lastName}
                          </Link>
                        ))}
                        {a.documents.map((d) => (
                          <a key={d.id} href={`/api/documents/${d.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 hover:underline">
                            <FileText className="size-3" />{d.name}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <AppointmentDialog
                    properties={propertyOpts}
                    persons={personOpts}
                    documents={documentOpts}
                    appointment={{
                      id: a.id,
                      title: a.title,
                      type: a.type,
                      start: a.start.toISOString(),
                      end: a.end ? a.end.toISOString() : null,
                      location: a.location,
                      propertyId: a.propertyId,
                      note: a.note,
                      personIds: a.persons.map((p) => p.id),
                      documentIds: a.documents.map((d) => d.id),
                    }}
                  />
                  <DeleteButton action={deleteAppointment} id={a.id} />
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {writer && <CalendarFeedCard active={!!feedUser?.calendarTokenHash} />}
    </div>
  );
}
