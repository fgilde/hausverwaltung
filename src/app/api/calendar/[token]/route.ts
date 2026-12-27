// Kalender-Abo (ICS): geheimer Link pro Benutzer, für Outlook, Google, Apple Kalender, Thunderbird.
// Enthält Termine, Versammlungen und Fristen der letzten 3 und nächsten 18 Monate.
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/api-auth";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { buildIcs, type IcsEvent } from "@/lib/ics";
import { loadDeadlines } from "@/server/deadlines";
import { routing } from "@/i18n/routing";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const raw = token.replace(/\.ics$/, "");
  const user = await prisma.user.findUnique({
    where: { calendarTokenHash: hashToken(raw) },
    select: { tenantId: true, role: true, locale: true, tenant: { select: { name: true } } },
  });
  if (!user || !roleAllows(user.role, WRITE_ROLES)) return new Response("Not found", { status: 404 });

  const locale = (routing.locales as readonly string[]).includes(user.locale) ? user.locale : routing.defaultLocale;
  const t = await getTranslations({ locale });
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 18, 0));
  const origin = new URL(req.url).origin;
  const tenantId = user.tenantId;

  const [appointments, meetings, deadlines] = await Promise.all([
    prisma.appointment.findMany({
      where: { tenantId, start: { gte: from, lte: to } },
      select: { id: true, title: true, type: true, start: true, end: true, location: true, note: true, property: { select: { name: true } } },
    }),
    prisma.meeting.findMany({
      where: { tenantId, date: { gte: from, lte: to } },
      select: { id: true, title: true, date: true, location: true, property: { select: { name: true } } },
    }),
    loadDeadlines(tenantId, from, to, true),
  ]);

  const events: IcsEvent[] = [
    ...appointments.map((a) => ({
      uid: `appointment-${a.id}@havewa`,
      title: `${a.title}${a.property ? ` · ${a.property.name}` : ""}`,
      start: a.start,
      end: a.end,
      location: a.location,
      description: a.note,
      url: `${origin}/${locale}/calendar`,
    })),
    ...meetings.map((m) => ({
      uid: `meeting-${m.id}@havewa`,
      title: `${t("appointmentType.VERSAMMLUNG")}: ${m.title} · ${m.property.name}`,
      start: m.date,
      location: m.location,
      url: `${origin}/${locale}/meetings`,
    })),
    ...deadlines.map((d) => ({
      uid: `${d.id}@havewa`,
      title: t(`deadline.${d.kind}`, d.params),
      start: d.date,
      allDay: true,
      url: `${origin}/${locale}${d.href}`,
    })),
  ];

  return new Response(buildIcs(`HaVeWa · ${user.tenant.name}`, events, now), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" },
  });
}
