import { auth } from "@/auth";
import { actingTenantId } from "@/lib/acting-tenant";
import { prisma } from "@/lib/prisma";
import { roleAllows } from "@/lib/rbac";
import { ibanValid, toPain001, type Transfer } from "@/lib/adapters/transfer";

// Überweisungsdatei (pain.001) für die angehakten offenen Rechnungen; zum Hochladen im Online-Banking.
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  if (!roleAllows(session.user.role, ["VERWALTER", "BUCHHALTUNG"])) return new Response("Forbidden", { status: 403 });
  const tenantId = await actingTenantId(session.user);
  const url = new URL(req.url);
  const ids = url.searchParams.getAll("id").filter(Boolean);
  const [tenant, account, docs] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    prisma.account.findFirst({ where: { id: url.searchParams.get("account") ?? "", tenantId }, select: { name: true, iban: true } }),
    prisma.document.findMany({
      where: { tenantId, id: { in: ids }, invoiceDue: { gt: 0 }, invoiceIban: { not: null } },
      select: { id: true, name: true, invoiceNo: true, invoiceRef: true, invoiceSeller: true, invoiceIban: true, invoiceBic: true, invoiceDue: true, invoiceDueDate: true, invoiceCurrency: true },
    }),
  ]);
  if (!account?.iban || !ibanValid(account.iban)) return new Response("Auftraggeberkonto mit gültiger IBAN wählen", { status: 400 });
  const ok = docs.filter((d) => ibanValid(d.invoiceIban!) && (d.invoiceCurrency ?? "EUR") === "EUR");
  if (!ok.length) return new Response("Keine Rechnung mit IBAN und Betrag ausgewählt", { status: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const transfers: Transfer[] = ok.map((d) => {
    const due = d.invoiceDueDate?.toISOString().slice(0, 10);
    return {
      id: d.invoiceNo ?? d.id, name: d.invoiceSeller ?? d.name, iban: d.invoiceIban!, bic: d.invoiceBic, amount: Number(d.invoiceDue),
      reference: d.invoiceRef ?? ([d.invoiceNo && `Rechnung ${d.invoiceNo}`, d.invoiceSeller].filter(Boolean).join(" ") || d.name),
      date: due && due > today ? due : today,
    };
  });
  const now = new Date();
  const msgId = `HV${now.toISOString().replace(/\D/g, "").slice(0, 14)}`;
  const xml = toPain001(transfers, { debtorName: tenant?.name || account.name, debtorIban: account.iban, msgId, createdAt: now.toISOString().slice(0, 19) });
  await prisma.document.updateMany({ where: { id: { in: ok.map((d) => d.id) } }, data: { transferAt: now } });
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="ueberweisungen-${today}.xml"` },
  });
}
