import { getTranslations } from "next-intl/server";
import { Building2, DoorOpen, Users, FileSignature, FileText } from "lucide-react";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Link } from "@/i18n/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { contentSnippet } from "@/lib/search-snippet";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const sp = await searchParams;
  const user = await requireUser();
  const t = await getTranslations();
  const tenantId = user.tenantId;
  const q = (sp.q ?? "").trim();

  const like = { contains: q, mode: "insensitive" as const };

  const [properties, units, persons, leases, documents] = q
    ? await Promise.all([
        prisma.property.findMany({
          where: { tenantId, OR: [{ name: like }, { street: like }, { city: like }, { zip: like }] },
          take: 20,
        }),
        prisma.unit.findMany({
          where: { tenantId, label: like },
          include: { building: { include: { property: { select: { name: true } } } } },
          take: 20,
        }),
        prisma.person.findMany({
          where: { tenantId, OR: [{ firstName: like }, { lastName: like }, { email: like }] },
          take: 20,
        }),
        prisma.lease.findMany({
          where: {
            tenantId,
            OR: [
              { unit: { label: like } },
              { renters: { some: { person: { OR: [{ firstName: like }, { lastName: like }] } } } },
            ],
          },
          include: { unit: { select: { label: true } } },
          take: 20,
        }),
        prisma.document.findMany({
          where: {
            tenantId,
            OR: [
              { name: like },
              { property: { name: like } },
              { unit: { label: like } },
              { person: { OR: [{ firstName: like }, { lastName: like }] } },
              { content: like }, // Volltext (#157), auch nach Texterkennung
            ],
          },
          include: {
            property: { select: { name: true } },
            unit: { select: { label: true } },
            person: { select: { firstName: true, lastName: true } },
          },
          omit: { content: false },
          take: 20,
        }),
      ])
    : [[], [], [], [], []];

  const total = properties.length + units.length + persons.length + leases.length + documents.length;

  const groups = [
    {
      key: "properties",
      icon: Building2,
      items: properties.map((p) => ({ id: p.id, label: p.name, sub: `${p.zip} ${p.city}`, href: `/properties/${p.id}` })),
    },
    {
      key: "units",
      icon: DoorOpen,
      items: units.map((u) => ({ id: u.id, label: u.label, sub: u.building.property.name, href: `/units/${u.id}` })),
    },
    {
      key: "persons",
      icon: Users,
      items: persons.map((p) => ({ id: p.id, label: `${p.firstName} ${p.lastName}`.trim(), sub: p.email ?? "", href: `/persons/${p.id}` })),
    },
    {
      key: "leases",
      icon: FileSignature,
      items: leases.map((l) => ({ id: l.id, label: l.unit.label, sub: t("nav.leases"), href: `/leases/${l.id}` })),
    },
    {
      key: "documents",
      icon: FileText,
      items: documents.map((d) => ({
        id: d.id,
        label: d.name,
        sub: [d.property?.name, d.unit?.label, d.person ? `${d.person.firstName} ${d.person.lastName}`.trim() : null]
          .filter(Boolean)
          .join(" · "),
        snippet: contentSnippet(d.content, q),
        href: `/api/documents/${d.id}?inline=1`,
        raw: true, // externer API-Pfad → normaler <a> ohne Locale-Präfix
      })),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("search.title")}</h1>
        <p className="text-sm text-muted-foreground">
          {q ? t("search.resultsFor", { q, count: total }) : t("search.prompt")}
        </p>
      </div>

      {q && total === 0 && <p className="text-sm text-muted-foreground">{t("search.noResults")}</p>}

      <div className="grid gap-6 md:grid-cols-2">
        {groups.map((g) => (
          <Card key={g.key}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <g.icon className="size-4" />
                {t(`nav.${g.key}`)} ({g.items.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {g.items.map((it) => {
                const cls = "flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-muted";
                const snippet = "snippet" in it ? (it.snippet as string | null) : null;
                const inner = (
                  <>
                    <span className="min-w-0">
                      <span className="font-medium">{it.label}</span>
                      {snippet && (
                        <span className="line-clamp-2 block text-xs text-muted-foreground">
                          {/* Treffer hervorheben (#157) */}
                          {snippet.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "i")).map((part, i) =>
                            i % 2 ? <mark key={i} className="rounded bg-amber-200 px-0.5 text-foreground dark:bg-amber-500/40">{part}</mark> : part,
                          )}
                        </span>
                      )}
                    </span>
                    {it.sub && <span className="shrink-0 text-xs text-muted-foreground">{it.sub}</span>}
                  </>
                );
                return "raw" in it && it.raw ? (
                  <a key={it.id} href={it.href} target="_blank" rel="noopener" className={cls}>
                    {inner}
                  </a>
                ) : (
                  <Link key={it.id} href={it.href} className={cls}>
                    {inner}
                  </Link>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
