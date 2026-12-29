"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { countStepsAfterEnd, dropStepsAfterEnd, endBeforeStart, END_BEFORE_START } from "@/lib/lease-end";
import { leaseConfirm } from "@/server/lease-confirm";
import { requireWriter } from "@/lib/rbac";
import { saveFile } from "@/lib/storage";
import { date as fmtDate } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import type { ActionState } from "@/lib/schemas";
import {
  CHECKLIST,
  dueFor,
  noticeEnd,
  parseKeys,
  parseMeterValues,
  parseRooms,
  prefillFrom,
  type ProtocolKey,
  type ProtocolMeter,
  type ProtocolRoom,
} from "@/lib/tenant-change";
import { BRAKE_EXEMPTIONS } from "@/lib/new-letting";
import { signatureJpeg } from "@/server/wohnungsgeber";
import { handoverPdf } from "@/server/handover-pdf";

const str = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const day = (v: FormDataEntryValue | null) => {
  const s = str(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(+d) ? null : d;
};
const name = (p: { firstName: string; lastName: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(" ");
const revalidate = () => revalidatePath("/", "layout");

/** Messgeräte der Einheit, die am Tag eingebaut sind. */
const metersAt = (tenantId: string, unitId: string, at: Date) =>
  prisma.meter.findMany({
    where: {
      tenantId,
      unitId,
      AND: [
        { OR: [{ installedAt: null }, { installedAt: { lte: at } }] },
        { OR: [{ removedAt: null }, { removedAt: { gte: at } }] },
      ],
    },
    orderBy: [{ type: "asc" }, { serialNo: "asc" }],
  });

/** Mieterwechsel starten: Kündigungstermin berechnen, Checkliste als Aufgaben anlegen, optional Vertragsende setzen. */
export async function startTenantChange(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const t = await getTranslations("tenantChange");
  const lease = await prisma.lease.findFirst({
    where: { id: str(fd.get("leaseId")), tenantId: user.tenantId },
    include: { unit: true },
  });
  if (!lease) return { error: "Mietvertrag nicht gefunden" };
  const received = str(fd.get("noticeReceived"))
    ? day(fd.get("noticeReceived"))
    : null;
  if (str(fd.get("noticeReceived")) && !received)
    return { error: "Ungültiges Datum" };
  const end =
    day(fd.get("noticeEnd")) ??
    (received ? noticeEnd(received, lease.noticePeriodM ?? 3) : lease.endDate);
  const moveOut = day(fd.get("moveOut")) ?? end;
  if (!moveOut)
    return { error: "Bitte Kündigungseingang oder Auszugstermin angeben" };
  if (fd.get("setEnd") === "1" && end) {
    const leaseEnd = lease.endDate ?? end; // ein vorhandenes Vertragsende bleibt
    if (endBeforeStart(lease.startDate, leaseEnd)) return { error: END_BEFORE_START };
    const confirm = await leaseConfirm(user.tenantId, fd, { steps: await countStepsAfterEnd(user.tenantId, lease.id, leaseEnd) });
    if (confirm) return { confirm };
  }
  const dates = { received, moveOut, moveIn: null };
  const change = await prisma.$transaction(async (tx) => {
    const c = await tx.tenantChange.create({
      data: {
        tenantId: user.tenantId,
        unitId: lease.unitId,
        oldLeaseId: lease.id,
        noticeReceived: received,
        noticeEnd: end,
        moveOut,
        note: str(fd.get("note")) || null,
      },
    });
    await tx.task.createMany({
      data: CHECKLIST.map((i) => ({
        tenantId: user.tenantId,
        changeId: c.id,
        phase: i.phase,
        itemKey: i.key,
        title: `${t(`item.${i.key}`)} (${lease.unit.label})`,
        dueDate: dueFor(i, dates),
      })),
    });
    if (fd.get("setEnd") === "1" && end && !lease.endDate)
      await tx.lease.update({
        where: { id: lease.id },
        data: { endDate: end },
      });
    return c;
  });
  if (fd.get("setEnd") === "1" && end) await dropStepsAfterEnd(user.tenantId, lease.id);
  revalidate();
  redirect(`/${await getLocale()}/tenant-changes/${change.id}`);
}

/** Termine, Nachmieter-Vertrag und Notiz ändern; Fälligkeiten offener Punkte folgen den Terminen. */
export async function updateTenantChange(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const c = await prisma.tenantChange.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
    include: { tasks: true },
  });
  if (!c) return { error: "Nicht gefunden" };
  const opt = (k: string) => (str(fd.get(k)) ? day(fd.get(k)) : null);
  const newLeaseId = str(fd.get("newLeaseId")) || null;
  if (
    newLeaseId &&
    !(await prisma.lease.findFirst({
      where: { id: newLeaseId, tenantId: user.tenantId, unitId: c.unitId },
    }))
  )
    return { error: "Der neue Vertrag gehört nicht zu dieser Einheit" };
  const data = {
    noticeReceived: opt("noticeReceived"),
    noticeEnd: opt("noticeEnd"),
    moveOut: opt("moveOut"),
    moveIn: opt("moveIn"),
    newLeaseId,
    note: str(fd.get("note")) || null,
  };
  const dates = {
    received: data.noticeReceived,
    moveOut: data.moveOut,
    moveIn: data.moveIn,
  };
  await prisma.$transaction([
    prisma.tenantChange.update({ where: { id: c.id }, data }),
    ...c.tasks
      .filter((tk) => !tk.done && tk.itemKey)
      .flatMap((tk) => {
        const item = CHECKLIST.find((i) => i.key === tk.itemKey);
        return item
          ? [
              prisma.task.update({
                where: { id: tk.id },
                data: { dueDate: dueFor(item, dates) },
              }),
            ]
          : [];
      }),
  ]);
  revalidate();
  return { ok: true };
}

export async function toggleChangeTask(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.task.updateMany({
    where: {
      id: str(fd.get("id")),
      tenantId: user.tenantId,
      changeId: { not: null },
    },
    data: { done: fd.get("done") === "1" },
  });
  revalidate();
}

export async function closeTenantChange(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.tenantChange.updateMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
    data: { closedAt: fd.get("reopen") === "1" ? null : new Date() },
  });
  revalidate();
}

/** Vorgang löschen; Checklisten-Aufgaben gehen mit, Protokolle bleiben am Vertrag. */
export async function deleteTenantChange(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.tenantChange.deleteMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  revalidate();
}

/** Protokoll anlegen: Auszug am alten, Einzug am neuen Vertrag; Einzug aus dem letzten Auszug vorbelegt. */
export async function createProtocol(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const kind = str(fd.get("kind")) === "EINZUG" ? "EINZUG" : "AUSZUG";
  const c = await prisma.tenantChange.findFirst({
    where: { id: str(fd.get("changeId")), tenantId: user.tenantId },
    include: {
      protocols: {
        where: { kind: "AUSZUG" },
        orderBy: { date: "desc" },
        take: 1,
      },
    },
  });
  const leaseId = kind === "AUSZUG" ? c?.oldLeaseId : c?.newLeaseId;
  if (!c || !leaseId) return;
  const date =
    (kind === "AUSZUG" ? c.moveOut : c.moveIn) ??
    new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const last = c.protocols[0];
  const pre =
    kind === "EINZUG" && last
      ? prefillFrom(last.rooms as ProtocolRoom[], last.keys as ProtocolKey[])
      : null;
  const p = await prisma.handoverProtocol.create({
    data: {
      tenantId: user.tenantId,
      changeId: c.id,
      leaseId,
      kind,
      date,
      rooms: (pre?.rooms ?? []) as Prisma.InputJsonValue,
      keys: (pre?.keys ?? []) as Prisma.InputJsonValue,
    },
  });
  revalidate();
  redirect(`/${await getLocale()}/tenant-changes/protocol/${p.id}`);
}

/**
 * Protokoll speichern. Zählerstände werden als Ablesung „Mieterwechsel“ am Übergabetag gespeichert
 * (vorhandene Ablesung am selben Tag wird aktualisiert), Fotos als Dokumente am Vertrag.
 * Mit finalize=1: PDF erzeugen, in den Dokumenten des Vertrags ablegen, Checklistenpunkt erledigen.
 */
export async function saveProtocol(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const p = await prisma.handoverProtocol.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
    include: {
      lease: {
        include: {
          renters: { include: { person: true } },
          unit: {
            include: {
              building: {
                include: {
                  property: { include: { tenant: { select: { name: true } } } },
                },
              },
            },
          },
        },
      },
    },
  });
  if (!p) return { error: "Nicht gefunden" };
  if (p.finalizedAt) return { error: "Das Protokoll ist abgeschlossen" };
  const date = day(fd.get("date"));
  if (!date) return { error: "Datum fehlt" };
  const unit = p.lease.unit;
  const property = unit.building.property;
  const meters = await metersAt(user.tenantId, unit.id, date);
  const values = parseMeterValues(
    [...fd.entries()],
    meters.map((m) => m.id),
  );
  if ("error" in values) return { error: values.error };
  const rooms = parseRooms(str(fd.get("rooms")) || "[]");
  const keys = parseKeys(str(fd.get("keys")) || "[]");
  const prev = new Map(
    ((p.meters as ProtocolMeter[]) ?? []).map((m) => [m.meterId, m]),
  );
  const note =
    p.kind === "AUSZUG"
      ? "Übergabeprotokoll Auszug"
      : "Übergabeprotokoll Einzug";

  // Zählerstände als Ablesung
  const meterOut: ProtocolMeter[] = [];
  for (const m of meters) {
    const v = values.find((x) => x.meterId === m.id);
    const old = prev.get(m.id);
    let readingId = old?.readingId ?? null;
    if (v) {
      const own = readingId
        ? await prisma.meterReading.findFirst({
            where: { id: readingId, tenantId: user.tenantId },
          })
        : null;
      // Fremde Ablesung am selben Tag (z. B. Jahresablesung) nicht überschreiben: gleicher Stand → verknüpfen
      const other = own
        ? null
        : await prisma.meterReading.findFirst({
            where: { meterId: m.id, tenantId: user.tenantId, date },
          });
      if (other && Number(other.value) !== v.value)
        return {
          error: `Zähler ${m.serialNo}: Am ${date.toISOString().slice(0, 10)} gibt es schon eine Ablesung mit Stand ${String(Number(other.value)).replace(".", ",")}`,
        };
      if (own)
        await prisma.meterReading.update({
          where: { id: own.id },
          data: { value: v.value, date },
        });
      readingId =
        own?.id ??
        other?.id ??
        (
          await prisma.meterReading.create({
            data: {
              tenantId: user.tenantId,
              meterId: m.id,
              date,
              value: v.value,
              reason: "MIETERWECHSEL",
              note,
            },
          })
        ).id;
    }
    // Foto des Zählers
    let photoId = old?.photoId ?? null;
    const photo = fd.get(`meterPhoto.${m.id}`);
    if (photo instanceof File && photo.size > 0) {
      if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(photo.type) || photo.size > 15_000_000)
        return { error: "Zählerfoto: nur Bilder bis 15 MB" };
      const buf = Buffer.from(await photo.arrayBuffer());
      const doc = await prisma.document.create({
        data: {
          tenantId: user.tenantId,
          propertyId: property.id,
          unitId: unit.id,
          leaseId: p.leaseId,
          category: "PROTOKOLL",
          name: `Zählerfoto ${m.serialNo} ${date.toISOString().slice(0, 10)}${photo.name.match(/\.\w+$/)?.[0] ?? ".jpg"}`,
          mime: photo.type,
          size: photo.size,
          storageKey: await saveFile(buf, photo.name),
        },
      });
      photoId = doc.id;
    }
    if (v || readingId || photoId)
      meterOut.push({
        meterId: m.id,
        value: v?.value ?? null,
        readingId: v ? readingId : null,
        photoId,
      });
  }

  const signTenant = str(fd.get("signTenant")) || p.signTenant;
  const signLandlord = str(fd.get("signLandlord")) || p.signLandlord;
  const data = {
    date,
    participants: str(fd.get("participants")) || null,
    newAddress: str(fd.get("newAddress")) || null,
    measures: str(fd.get("measures")) || null,
    rooms: rooms as Prisma.InputJsonValue,
    keys: keys as Prisma.InputJsonValue,
    meters: meterOut as Prisma.InputJsonValue,
    signTenant: signatureJpeg(signTenant ?? undefined) ? signTenant : null,
    signLandlord: signatureJpeg(signLandlord ?? undefined)
      ? signLandlord
      : null,
  };
  await prisma.handoverProtocol.update({ where: { id: p.id }, data });

  if (fd.get("finalize") === "1") {
    const [tm, locale] = [
      await getTranslations("meterType"),
      await getLocale(),
    ];
    const df = await getDateLocale(locale);
    const pdf = await handoverPdf({
      kind: p.kind as "AUSZUG" | "EINZUG",
      date: fmtDate(date, df),
      manager: property.tenant.name,
      property: `${property.name}, ${property.street}, ${property.zip} ${property.city}`,
      unit: unit.label,
      renters: p.lease.renters.map((r) => name(r.person)).join(", ") || "–",
      participants: data.participants ?? "",
      newAddress: data.newAddress ?? "",
      meters: meters.map((m) => {
        const v = meterOut.find((x) => x.meterId === m.id)?.value;
        return {
          label: `${tm(m.type)} · Nr. ${m.serialNo}${m.location ? ` · ${m.location}` : ""}`,
          value: v != null ? String(v).replace(".", ",") : "",
        };
      }),
      keys,
      rooms,
      measures: data.measures ?? "",
      signTenant: signatureJpeg(data.signTenant ?? undefined)?.jpeg ?? null,
      signLandlord: signatureJpeg(data.signLandlord ?? undefined)?.jpeg ?? null,
    });
    const title = `${p.kind === "AUSZUG" ? "Übergabeprotokoll Auszug" : "Übergabeprotokoll Einzug"} ${property.name} ${unit.label} ${date.toISOString().slice(0, 10)}.pdf`;
    const doc = await prisma.document.create({
      data: {
        tenantId: user.tenantId,
        propertyId: property.id,
        unitId: unit.id,
        leaseId: p.leaseId,
        personId: p.lease.renters[0]?.personId ?? null,
        category: "PROTOKOLL",
        name: title,
        mime: "application/pdf",
        size: pdf.length,
        storageKey: await saveFile(pdf, "uebergabeprotokoll.pdf"),
      },
    });
    await prisma.handoverProtocol.update({
      where: { id: p.id },
      data: {
        documentId: doc.id,
        finalizedAt: new Date(),
        signTenant: null,
        signLandlord: null,
      },
    });
    if (p.changeId) {
      const keysDone = [
        p.kind === "AUSZUG" ? "protocolOut" : "protocolIn",
        ...(p.kind === "AUSZUG" && data.newAddress ? ["newAddress"] : []),
      ];
      await prisma.task.updateMany({
        where: { changeId: p.changeId, itemKey: { in: keysDone } },
        data: { done: true },
      });
    }
  }
  revalidate();
  return { ok: true };
}

/**
 * Mangel aus dem Protokoll als Ticket an der Einheit anlegen. Raum, Bauteil und Notiz kommen aus dem
 * Formular (auch ungespeichert); ist der Punkt schon gespeichert, wird das Ticket dort vermerkt.
 */
export async function defectToTicket(
  id: string,
  room: string,
  part: string,
  note: string,
): Promise<{ ticketId?: string; error?: string }> {
  const user = await requireWriter();
  const p = await prisma.handoverProtocol.findFirst({
    where: { id, tenantId: user.tenantId },
    include: { lease: { include: { unit: { include: { building: true } } } } },
  });
  if (!p || !room.trim() || !part.trim()) return { error: "Nicht gefunden" };
  const ticket = await prisma.ticket.create({
    data: {
      tenantId: user.tenantId,
      propertyId: p.lease.unit.building.propertyId,
      unitId: p.lease.unitId,
      title: `Mangel ${p.lease.unit.label}, ${room.trim().slice(0, 80)}: ${part.trim().slice(0, 80)}`,
      description: [
        note.trim().slice(0, 500),
        `Aus dem Übergabeprotokoll (${p.kind === "AUSZUG" ? "Auszug" : "Einzug"}) vom ${p.date.toISOString().slice(0, 10)}.`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  });
  const rooms = p.rooms as ProtocolRoom[];
  const item = rooms
    .find((r) => r.name === room)
    ?.items.find((i) => i.part === part);
  if (item && !item.ticketId) {
    item.ticketId = ticket.id;
    await prisma.handoverProtocol.update({
      where: { id: p.id },
      data: { rooms: rooms as Prisma.InputJsonValue },
    });
  }
  revalidate();
  return { ticketId: ticket.id };
}

/** Protokoll löschen (das erzeugte PDF bleibt in den Dokumenten). */
export async function deleteProtocol(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.handoverProtocol.deleteMany({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  revalidate();
}

/** Neue Miete aus dem Assistenten speichern (Entscheidung, Mietpreisbremse und Ausnahme nach § 556f). */
export async function saveNewRent(
  _p: ActionState,
  fd: FormData,
): Promise<ActionState> {
  const user = await requireWriter();
  const c = await prisma.tenantChange.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
  });
  if (!c) return { error: "Nicht gefunden" };
  const raw = str(fd.get("newRentCold")).replace(",", ".");
  const rent = raw ? Number(raw) : null;
  if (rent != null && !(Number.isFinite(rent) && rent > 0 && rent < 1e8))
    return { error: "Ungültige Miete" };
  const exempt = str(fd.get("newRentExempt"));
  if (exempt && !(BRAKE_EXEMPTIONS as readonly string[]).includes(exempt))
    return { error: "Ungültige Ausnahme" };
  await prisma.tenantChange.update({
    where: { id: c.id },
    data: {
      newRentCold: rent != null ? Math.round(rent * 100) / 100 : null,
      newRentBrake: fd.get("newRentBrake") === "1",
      newRentExempt: exempt || null,
    },
  });
  revalidate();
  return { ok: true };
}

/** Entschiedene Miete in den neuen Vertrag übernehmen (nur ohne Mietänderungen am Vertrag). */
export async function applyNewRent(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const c = await prisma.tenantChange.findFirst({
    where: { id: str(fd.get("id")), tenantId: user.tenantId },
    include: { newLease: { include: { adjustments: { select: { id: true } } } } },
  });
  if (!c?.newLease || c.newRentCold == null || c.newLease.adjustments.length) return;
  await prisma.lease.update({
    where: { id: c.newLease.id },
    data: { rentCold: c.newRentCold },
  });
  revalidate();
}
