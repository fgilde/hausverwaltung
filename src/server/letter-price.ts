import "server-only";
import { PDFDocument } from "pdf-lib";
import { prisma } from "@/lib/prisma";
import { readFile } from "@/lib/storage";
import { mergeLetterPdf } from "@/lib/pdf-merge";
import { letterCountry, pingenPrice, type PingenOptions, type PingenPrice } from "@/lib/adapters/pingen";
import { dunningLetter, wohnungsgeberLetter } from "@/server/letter-drafts";
import { statementFor } from "@/server/statement-runs";
import { statementPdfFor } from "@/server/statement-pdf";
import {
  buildLetterPdf, fillPersonPlaceholders, greetingFromForm, letterAttachmentDocs, letterProviders, letterRecipients,
  serialLetterRecipients, serialLetters, withAttachments, withGreeting,
} from "@/server/letters";

// Kosten eines Briefversands vor dem Absenden (Pingen-Preisrechner): dieselben PDFs wie beim
// Versand, je Brief Seitenzahl und Land. Nichts wird gespeichert.

type Item = { country: string; pages: number };

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

async function pageCount(pdf: Buffer | Uint8Array) {
  return (await PDFDocument.load(pdf, { ignoreEncryption: true })).getPageCount();
}

/** Versandoptionen wie beim Absenden (Versandart → Pingen-Produkt). */
export function pingenOptionsOf(fd: FormData): PingenOptions {
  const mode = s(fd, "mode");
  return {
    color: fd.get("color") === "on",
    duplex: fd.get("duplex") === "on",
    product: mode === "fast" ? "fast" : mode === "registered" ? "registered" : "cheap",
  };
}

async function item(recipient: string[], pdf: Buffer, attachments: { storageKey: string }[], duplex: boolean): Promise<Item> {
  return { country: letterCountry(recipient), pages: await pageCount(await withAttachments(pdf, attachments, duplex)) };
}

/** Neuer Brief aus dem Dialog (auch Serienbrief), wie die Vorschau. */
async function formItems(tenantId: string, fd: FormData, duplex: boolean): Promise<Item[]> {
  const attachments = await letterAttachmentDocs(tenantId, fd.getAll("documentIds").map(String));
  const greet = greetingFromForm(fd);
  const one = async (personId: string | null, recipient: string[], personIds?: string[]) => {
    const filled = await fillPersonPlaceholders(tenantId, personId, s(fd, "subject"), s(fd, "body"), { ...greet, personIds });
    const pdf = await buildLetterPdf(tenantId, {
      recipient, subject: filled.subject, body: greet.auto ? withGreeting(filled.body, filled.greeting) : filled.body, place: s(fd, "place"), date: s(fd, "date"),
    });
    return item(recipient, pdf, attachments, duplex);
  };
  if (s(fd, "audience")) {
    const { letters } = await serialLetterRecipients(tenantId, s(fd, "propertyId"), s(fd, "audience") === "EIGENTUEMER" ? "EIGENTUEMER" : "MIETER");
    const out: Item[] = [];
    for (const l of letters) out.push(await one(l.personId, l.recipient, l.personIds));
    return out;
  }
  const recipient = s(fd, "recipient").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return [await one(s(fd, "personId") || null, recipient)];
}

/** Gespeicherter Brief (Entwurf/Fehler): abgelegtes PDF oder aus den Feldern erzeugt. */
async function storedItems(tenantId: string, id: string, duplex: boolean): Promise<Item[]> {
  const l = await prisma.letter.findFirst({
    where: { id, tenantId },
    include: { document: { select: { storageKey: true } }, attachments: { select: { storageKey: true } } },
  });
  if (!l) return [];
  const recipient = l.recipient.split("\n");
  const pdf = l.document
    ? await readFile(l.document.storageKey)
    : await buildLetterPdf(tenantId, { recipient, subject: l.subject, body: l.body, place: l.place ?? "", date: l.letterDate ?? "" });
  return [await item(recipient, pdf, l.attachments, duplex)];
}

/** Betriebskostenabrechnung per Post: je Vertrag die Einzelabrechnung, wie beim Versand. */
async function statementItems(tenantId: string, propertyId: string, year: number): Promise<Item[]> {
  const { st } = await statementFor(tenantId, propertyId, year);
  if (!st.property) return [];
  const units = st.units.filter((u) => u.leaseId && !u.flatRate && u.renterPersonIds.length);
  const addressees = new Map((await letterRecipients(tenantId, [...new Set(units.flatMap((u) => u.renterPersonIds))])).map((r) => [r.id, r]));
  const out: Item[] = [];
  for (const u of units) {
    const { letters } = serialLetters([u.renterPersonIds], addressees);
    if (!letters.length) continue;
    const pdf = (await statementPdfFor(tenantId, propertyId, year, u.key))?.pdf;
    if (!pdf) continue;
    out.push({ country: letterCountry(letters[0].recipient), pages: await pageCount(pdf) });
  }
  return out;
}

/** Briefe, die der Dialog verschicken würde: je Brief Land und Seiten. */
async function letterItems(tenantId: string, fd: FormData, duplex: boolean): Promise<Item[]> {
  switch (s(fd, "priceKind")) {
    case "stored":
      return storedItems(tenantId, s(fd, "id"), duplex);
    case "dunning": {
      const built = await dunningLetter(tenantId, s(fd, "chargeId"));
      if ("error" in built) throw new Error(built.error);
      return [await item(built.recipient, await buildLetterPdf(tenantId, built), [], duplex)];
    }
    case "wohnungsgeber": {
      const opt = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
      const built = await wohnungsgeberLetter(tenantId, s(fd, "leaseId"), opt);
      if ("error" in built) throw new Error(built.error);
      const pdf = await mergeLetterPdf(await buildLetterPdf(tenantId, built.letter), [built.res.pdf], duplex);
      return [{ country: letterCountry(built.letter.recipient), pages: await pageCount(pdf) }];
    }
    case "statement":
      return statementItems(tenantId, s(fd, "propertyId"), Number(s(fd, "year")) || new Date().getFullYear());
    default:
      return formItems(tenantId, fd, duplex);
  }
}

/** Kosten laut Pingen; null, wenn Pingen nicht eingerichtet ist oder nichts zu versenden ist. */
export async function estimateLetterPrice(tenantId: string, fd: FormData): Promise<PingenPrice | null> {
  const { pingen } = await letterProviders(tenantId);
  if (!pingen) return null;
  const o = pingenOptionsOf(fd);
  const items = await letterItems(tenantId, fd, !!o.duplex);
  if (items.length === 0) return null;
  return pingenPrice(pingen, items, o);
}
