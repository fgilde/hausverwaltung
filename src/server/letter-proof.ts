import "server-only";
import type { Letter, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { saveFile } from "@/lib/storage";
import { pingenDelivery, type PingenConfig } from "@/lib/adapters/pingen";
import { proofReminder, proofType } from "@/lib/letter-proof";

// Zustellung und Auslieferungsbeleg am Brief (#389).

const taskKey = (letterId: string) => `letter-proof:${letterId}`;

/**
 * Beleg als Dokument ablegen und am Brief verknüpfen; die Erinnerung ist damit erledigt. Ohne Person am
 * Dokument, sonst sähe der Mieter den Beleg im Portal. Ein ersetzter Beleg bleibt unter Dokumente.
 */
export async function storeProof(l: { id: string; tenantId: string; subject: string; recipient: string; documentId: string | null }, buf: Buffer): Promise<boolean> {
  const type = proofType(buf);
  if (!type) return false;
  const pdf = l.documentId ? await prisma.document.findUnique({ where: { id: l.documentId }, select: { propertyId: true } }) : null;
  const storageKey = await saveFile(buf, type.ext);
  const name = `Auslieferungsbeleg ${l.subject} ${l.recipient.split("\n")[0]}`.replace(/[\\/:*?"<>|]/g, "-").slice(0, 120);
  const doc = await prisma.document.create({
    data: { tenantId: l.tenantId, propertyId: pdf?.propertyId ?? null, category: "BESCHEINIGUNG", name: `${name}${type.ext}`, mime: type.mime, size: buf.length, storageKey },
  });
  await prisma.letter.update({ where: { id: l.id }, data: { proofId: doc.id } });
  await prisma.task.updateMany({ where: { tenantId: l.tenantId, itemKey: taskKey(l.id), done: false }, data: { done: true } });
  return true;
}

/** Zustellung eines Pingen-Einschreibens übernehmen, samt Bild zum Ereignis. Liefert, ob sich etwas geändert hat. */
export async function fetchPingenDelivery(cfg: PingenConfig, l: Letter): Promise<{ delivered: boolean; changed: boolean }> {
  const d = await pingenDelivery(cfg, l.providerId!, !l.proofId);
  if (!d) return { delivered: false, changed: false };
  let changed = false;
  const data: Prisma.LetterUpdateInput = {};
  if (+(l.deliveredAt ?? 0) !== +d.at) data.deliveredAt = d.at;
  if (d.place && d.place !== l.deliveryPlace) data.deliveryPlace = d.place;
  if (Object.keys(data).length) {
    await prisma.letter.update({ where: { id: l.id }, data });
    changed = true;
  }
  if (d.image && (await storeProof(l, d.image))) changed = true;
  return { delivered: true, changed };
}

/** Je Einschreiben ohne Beleg einmal eine Aufgabe anlegen. */
export async function remindProofs(tenantId: string, now = new Date()): Promise<number> {
  const letters = await prisma.letter.findMany({
    where: { tenantId, proofId: null, status: { in: ["VERSENDET", "ZUGESTELLT"] }, sentAt: { not: null } },
    select: { id: true, subject: true, recipient: true, status: true, provider: true, options: true, sentAt: true, deliveredAt: true, proofId: true },
  });
  const due = letters.flatMap((l) => {
    const at = proofReminder(l, now);
    return at ? [{ tenantId, itemKey: taskKey(l.id), title: `Auslieferungsbeleg sichern: ${l.subject}, ${l.recipient.split("\n")[0]}`, dueDate: at }] : [];
  });
  if (!due.length) return 0;
  const known = new Set((await prisma.task.findMany({ where: { tenantId, itemKey: { in: due.map((d) => d.itemKey) } }, select: { itemKey: true } })).map((t) => t.itemKey));
  const fresh = due.filter((d) => !known.has(d.itemKey));
  if (fresh.length) await prisma.task.createMany({ data: fresh });
  return fresh.length;
}

/** Offene Erinnerung zum gelöschten Brief entfernen. */
export const dropProofTask = (tenantId: string, letterId: string) => prisma.task.deleteMany({ where: { tenantId, itemKey: taskKey(letterId), done: false } });
