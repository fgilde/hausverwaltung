import { trackDownload } from "@/server/security-alerts";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { auth } from "@/auth";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { actingTenantId } from "@/lib/acting-tenant";
import { prisma } from "@/lib/prisma";
import { toCsv, csvResponse } from "@/lib/csv";
import { showCurrencyColumn } from "@/lib/currency";

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  // Portal-Rollen (Mieter/Eigentümer/Handwerker) bekommen keine Mandanten-Exporte.
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  await trackDownload(session.user, "export", "openitems");
  const tenantId = await actingTenantId(session.user);
  const currency = await getTenantCurrency(tenantId);

  const charges = await prisma.charge.findMany({
    where: { tenantId },
    include: {
      payments: { select: { amount: true } },
      lease: { include: { unit: { include: { building: { include: { property: true } } } } } },
    },
    orderBy: { dueDate: "asc" },
  });

  const rows = charges
    .map((c) => {
      const open = Number(c.amount) - c.payments.reduce((a, p) => a + Number(p.amount), 0);
      return { c, open };
    })
    .filter((x) => x.open > 0.001)
    .map(({ c, open }) => [
      c.lease ? `${c.lease.unit.building.property.name} · ${c.lease.unit.label}` : "",
      c.type,
      c.period.toISOString().slice(0, 10),
      c.dueDate.toISOString().slice(0, 10),
      Number(c.amount).toFixed(2).replace(".", ","),
      open.toFixed(2).replace(".", ","),
      ...(showCurrencyColumn(currency) ? [currency] : []),
    ]);
  return csvResponse("offene-posten.csv", toCsv(["Einheit", "Art", "Zeitraum", "Faellig", "Betrag", "Offen", ...(showCurrencyColumn(currency) ? ["Währung"] : [])], rows));
}
