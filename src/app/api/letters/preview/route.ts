import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { buildLetterPdf, fillPersonPlaceholders, greetingFromForm, letterAttachmentDocs, serialLetterRecipients, withAttachments, withGreeting } from "@/server/letters";

// Vorschau eines Briefs (#58) aus dem Dialog: PDF erzeugen, nichts speichern.
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  const fd = await req.formData();
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  const tenantId = await actingTenantId(session.user);
  // Serienbrief: Vorschau für den ersten Empfänger (fremdes Objekt: keine Empfänger)
  const serial = s("audience") ? (await serialLetterRecipients(tenantId, s("propertyId"), s("audience") === "EIGENTUEMER" ? "EIGENTUEMER" : "MIETER")).letters[0] : null;
  // Platzhalter wie beim Erstellen (#130); fremde personId → nichts ersetzt
  const greet = greetingFromForm(fd);
  const filled = await fillPersonPlaceholders(tenantId, serial?.personId ?? (s("personId") || null), s("subject"), s("body"), { ...greet, personIds: serial?.personIds });
  const letter = await buildLetterPdf(tenantId, {
    recipient: serial?.recipient ?? s("recipient").split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
    subject: filled.subject,
    body: greet.auto ? withGreeting(filled.body, filled.greeting) : filled.body,
    place: s("place"),
    date: s("date"),
  });
  // Vorschau zeigt das Versand-PDF inkl. Anlagen (#66)
  const pdf = await withAttachments(letter, await letterAttachmentDocs(tenantId, fd.getAll("documentIds").map(String)), fd.get("duplex") === "on");
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Brief-Vorschau.pdf"` },
  });
}
