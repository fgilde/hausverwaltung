import { trackDownload } from "@/server/security-alerts";
import { getTenantCurrency } from "@/lib/tenant-currency";
import { auth } from "@/auth";
import { roleAllows, WRITE_ROLES } from "@/lib/rbac";
import { actingTenantId } from "@/lib/acting-tenant";
import { prisma } from "@/lib/prisma";
import { toCsv, csvResponse } from "@/lib/csv";
import { showCurrencyColumn } from "@/lib/currency";
import { recurringComponentAmountAt } from "@/lib/rent-components";

export async function GET() {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  // Portal-Rollen (Mieter/Eigentümer/Handwerker) bekommen keine Mandanten-Exporte.
  if (!roleAllows(session.user.role, WRITE_ROLES)) return new Response("Forbidden", { status: 403 });
  await trackDownload(session.user, "export", "tenants");
  const tenantId = await actingTenantId(session.user);
  const currency = await getTenantCurrency(tenantId);

  const renters = await prisma.renter.findMany({
    where: { tenantId },
    include: {
      person: true,
      lease: { include: { unit: { include: { building: { include: { property: true } } } }, components: { select: { type: true, amount: true, effectiveDate: true, endDate: true } } } },
    },
  });

  const rows = renters.map((r) => {
    const warm = Number(r.lease.rentCold) + recurringComponentAmountAt(r.lease.components, new Date());
    return [
      `${r.person.firstName} ${r.person.lastName}`.trim(),
      r.person.email ?? "",
      r.person.phone ?? "",
      r.lease.unit.building.property.name,
      r.lease.unit.label,
      warm.toFixed(2).replace(".", ","),
      r.lease.startDate.toISOString().slice(0, 10),
      ...(showCurrencyColumn(currency) ? [currency] : []),
    ];
  });
  return csvResponse("mieter.csv", toCsv(["Name", "E-Mail", "Telefon", "Objekt", "Einheit", "Warmmiete", "Beginn", ...(showCurrencyColumn(currency) ? ["Währung"] : [])], rows));
}
