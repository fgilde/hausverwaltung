import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/prisma";
import { money } from "@/lib/format";
import { computePropertyYield } from "@/server/yield";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// Eigentümerportal für Mietobjekte (#185): wirtschaftliche Übersicht je Objekt, nur lesend.
// Sichtbar für die Person, die am Objekt als Vermieter eingetragen oder daran beteiligt ist.
// ponytail: Jahreswerte aus der Rendite-Rechnung (#190); Monatsansicht, Belege und PDF-Bericht fehlen noch.
const ROWS = ["rentCold", "costsOther", "noi", "nkBalance", "interest", "principal", "cashflow"] as const;

export async function PortalEconomics({ tenantId, personId, locale, currency }: { tenantId: string; personId: string; locale: string; currency: string }) {
  const now = new Date();
  const properties = await prisma.property.findMany({
    where: { tenantId, management: "MIET", OR: [{ landlordId: personId }, { partners: { some: { personId } } }] },
    orderBy: { name: "asc" },
    select: {
      id: true, name: true,
      buildings: {
        select: {
          units: {
            where: { excludeFromOccupancy: false },
            select: { leases: { where: { startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gte: now } }] }, select: { id: true }, take: 1 } },
          },
        },
      },
    },
  });
  if (properties.length === 0) return null;
  const t = await getTranslations();
  const m = (n: number) => money(n, locale, currency);

  return (
    <>
      {await Promise.all(
        properties.map(async (p) => {
          const units = p.buildings.flatMap((b) => b.units);
          const y = await computePropertyYield(tenantId, p.id, now);
          const years = (y?.years ?? []).slice(-3);
          return (
            <Card key={p.id} data-testid={`portal-economics-${p.id}`}>
              <CardHeader>
                <CardTitle className="text-base">{t("portal.economics", { property: p.name })}</CardTitle>
                <p className="text-sm text-muted-foreground">{t("portal.occupancy", { rented: units.filter((u) => u.leases.length > 0).length, total: units.length })}</p>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-1 pr-4 font-normal" />
                      {years.map((r) => (
                        <th key={r.year} className="py-1 pl-4 text-right font-normal">
                          {r.year}{r.year === now.getUTCFullYear() ? ` (${t("yield.ytd")})` : ""}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ROWS.filter((k) => (k !== "interest" && k !== "principal") || years.some((r) => r[k] !== 0)).map((k) => (
                      <tr key={k} className={k === "noi" || k === "cashflow" ? "border-t font-medium" : undefined}>
                        <td className="py-1 pr-4">{t(`yield.row.${k}`)}</td>
                        {years.map((r) => (
                          <td key={r.year} className="py-1 pl-4 text-right tabular-nums">{m(r[k])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          );
        }),
      )}
    </>
  );
}
