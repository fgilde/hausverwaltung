import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { date } from "@/lib/format";
import { HOUSE_PARTS, houseStatus } from "@/lib/house-status";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Measure = {
  id: string; title: string; component: string | null; startDate: Date; endDate: Date | null; unitId: string | null;
  unit: { label: string } | null; contractor: { name: string } | null; contractorId: string | null;
};

/** Hausstatus: je Bauteil die letzte Maßnahme, am Haus mit Wohnung. */
export async function HouseStatusCard({ measures, house, df }: { measures: Measure[]; house: boolean; df: string }) {
  const t = await getTranslations();
  const rows = houseStatus(measures, new Date());
  if (rows.length === 0) return null;
  return (
    <Card data-testid="house-status">
      <CardHeader>
        <CardTitle className="text-base">{t(house ? "houseStatus.house" : "houseStatus.unit")}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("houseStatus.part")}</TableHead>
              {house && <TableHead>{t("houseStatus.place")}</TableHead>}
              <TableHead>{t("houseStatus.last")}</TableHead>
              <TableHead>{t("houseStatus.measure")}</TableHead>
              <TableHead>{t("unitFile.contractor")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => (
              <TableRow key={r.measure.id + r.part}>
                <TableCell className="font-medium">
                  {rows[i - 1]?.part === r.part ? "" : HOUSE_PARTS.includes(r.part) ? t(`houseStatus.parts.${r.part}`) : r.part}
                </TableCell>
                {house && (
                  <TableCell>
                    {r.measure.unitId ? <Link href={`/units/${r.measure.unitId}`} className="hover:underline">{r.measure.unit?.label}</Link> : t("unitFile.house")}
                  </TableCell>
                )}
                <TableCell className="tabular-nums">{date(r.date, df)}</TableCell>
                <TableCell className="whitespace-normal">
                  <a href={`#measure-${r.measure.id}`} className="hover:underline">{r.measure.title}</a>
                </TableCell>
                <TableCell>
                  {r.measure.contractorId ? <Link href={`/contractors/${r.measure.contractorId}`} className="hover:underline">{r.measure.contractor?.name}</Link> : "–"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
