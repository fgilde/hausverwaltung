import type { TicketStatus } from "@prisma/client";
import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { notifyByEmail, notifyUsers } from "@/lib/notify";
import { wallTime } from "@/lib/format";

// Ticket-Verlauf (#100) für Oberfläche, REST-API und MCP (#119): Eintrag schreiben
// und den Melder (Portal-Mieter) über Glocke und, wenn eingeschaltet, E-Mail informieren.

/** status nur bei Wechsel; visitAt zählt nur mit visitChanged (null = Termin abgesagt). */
export type TicketChange = { status?: TicketStatus; visitChanged?: boolean; visitAt?: Date | null; message?: string };
type TicketRef = { id: string; title: string; reporterId: string | null; reporter?: { email: string } | null };

export async function recordTicketUpdate(tenantId: string, author: string | null | undefined, t: TicketRef, c: TicketChange, notify = true) {
  const entry = await prisma.ticketUpdate.create({
    data: {
      tenantId,
      ticketId: t.id,
      status: c.status ?? null,
      visitAt: c.visitChanged ? (c.visitAt ?? null) : null,
      message: c.message ?? null,
      author: author ?? null,
    },
  });
  if (notify && t.reporterId) {
    const label = await getTranslations({ locale: "de", namespace: "ticketStatus" });
    const body = [
      c.status ? `Neuer Status: ${label(c.status)}` : "",
      c.visitChanged ? (c.visitAt ? `Handwerkertermin: ${wallTime(c.visitAt)}` : "Der Handwerkertermin wurde abgesagt.") : "",
      c.message ? `\n${c.message}` : "",
    ].filter(Boolean).join("\n");
    const n = {
      title: c.status === "ERLEDIGT" ? `Erledigt: ${t.title}` : `Ihre Meldung „${t.title}“ wurde aktualisiert`,
      body,
      link: "/portal",
    };
    await notifyUsers(tenantId, [t.reporterId], n);
    await notifyByEmail(tenantId, "TICKET_REPORTER", [t.reporter?.email ?? ""], n);
  }
  return entry;
}
