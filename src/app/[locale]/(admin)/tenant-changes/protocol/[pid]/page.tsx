import { notFound } from "next/navigation";
import { getTranslations, getLocale } from "next-intl/server";
import { ArrowLeft, FileText } from "lucide-react";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { date } from "@/lib/format";
import { getDateLocale } from "@/lib/date-locale";
import type {
  ProtocolKey,
  ProtocolMeter,
  ProtocolRoom,
} from "@/lib/tenant-change";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { HandoverEditor } from "@/components/handover-editor";

const fullName = (p: { firstName: string; lastName: string }) =>
  [p.firstName, p.lastName].filter(Boolean).join(" ");

/** Übergabeprotokoll bearbeiten bzw. ansehen (Issue 06). */
export default async function ProtocolPage({
  params,
}: {
  params: Promise<{ pid: string }>;
}) {
  const { pid } = await params;
  const user = await requireUser();
  const t = await getTranslations();
  const locale = await getLocale();
  const df = await getDateLocale(locale);
  const p = await prisma.handoverProtocol.findFirst({
    where: { id: pid, tenantId: user.tenantId },
    include: {
      lease: {
        include: {
          renters: { include: { person: true } },
          unit: { include: { building: { include: { property: true } } } },
        },
      },
    },
  });
  if (!p) notFound();
  const unit = p.lease.unit;
  const saved = (p.meters as ProtocolMeter[]) ?? [];
  const meters = await prisma.meter.findMany({
    where: {
      tenantId: user.tenantId,
      unitId: unit.id,
      AND: [
        { OR: [{ installedAt: null }, { installedAt: { lte: p.date } }] },
        { OR: [{ removedAt: null }, { removedAt: { gte: p.date } }] },
      ],
    },
    include: {
      readings: {
        where: { date: { lt: p.date } },
        orderBy: { date: "desc" },
        take: 1,
      },
    },
    orderBy: [{ type: "asc" }, { serialNo: "asc" }],
  });
  const tm = await getTranslations("meterType");
  const back = p.changeId
    ? `/tenant-changes/${p.changeId}`
    : `/leases/${p.leaseId}`;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Button variant="ghost" size="sm" render={<Link href={back} />}>
          <ArrowLeft className="size-4" />
          {p.changeId ? t("tenantChange.title") : t("leases.title")}
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">
          {t(`tenantChange.kind.${p.kind}`)} · {unit.building.property.name} ·{" "}
          {unit.label}
        </h1>
        <p className="text-sm text-muted-foreground">
          <Link href={`/leases/${p.leaseId}`} className="hover:underline">
            {t("tenantChange.lease")}:{" "}
            {p.lease.renters.map((r) => fullName(r.person)).join(", ")}
          </Link>
        </p>
      </div>
      {p.finalizedAt ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 pt-6 text-sm">
            <Badge variant="outline">{t("tenantChange.finalized")}</Badge>
            <span>
              {t("tenantChange.finalizedOn", { date: date(p.finalizedAt, df) })}
            </span>
            {p.documentId && (
              <a
                href={`/api/documents/${p.documentId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                <FileText className="size-4" /> {t("tenantChange.openPdf")}
              </a>
            )}
          </CardContent>
        </Card>
      ) : (
        <HandoverEditor
          protocol={{
            id: p.id,
            kind: p.kind as "AUSZUG" | "EINZUG",
            date: p.date.toISOString().slice(0, 10),
            participants: p.participants ?? "",
            newAddress: p.newAddress ?? "",
            measures: p.measures ?? "",
            rooms: p.rooms as ProtocolRoom[],
            keys: p.keys as ProtocolKey[],
            signedTenant: !!p.signTenant,
            signedLandlord: !!p.signLandlord,
          }}
          meters={meters.map((mt) => {
            const s = saved.find((x) => x.meterId === mt.id);
            const last = mt.readings[0];
            return {
              id: mt.id,
              label: `${tm(mt.type)} · ${mt.serialNo}${mt.location ? ` · ${mt.location}` : ""}`,
              value: s?.value ?? null,
              photoId: s?.photoId ?? null,
              last: last
                ? `${String(Number(last.value)).replace(".", ",")} (${date(last.date, df)})`
                : null,
            };
          })}
        />
      )}
    </div>
  );
}
