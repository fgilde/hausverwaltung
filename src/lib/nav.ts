import {
  Import,
  LayoutDashboard,
  Building2,
  DoorOpen,
  Users,
  FileSignature,
  Banknote,
  Calculator,
  Landmark,
  Gavel,
  Wrench,
  FolderOpen,
  StickyNote,
  Settings,
  CalendarDays,
  Mail,
  ScrollText,
  AlertTriangle,
  BarChart3,
  FileText,
  ShieldCheck,
  ClipboardList,
  Handshake,
  Building,
  Percent,
  TrendingUp,
  ArrowLeftRight,
  FileStack,
  ListChecks,
  Receipt,
  Repeat,
  ListTree,
  Hammer,
  type LucideIcon,
} from "lucide-react";

// weg: nur sichtbar, wenn der Mandant ein WEG-Objekt hat (#114)
// children: Unterpunkte, eingerückt unter dem Hauptpunkt; aufgeklappt, wenn einer davon aktiv ist.
export type NavItem = { key: string; href: string; icon: LucideIcon; superAdmin?: boolean; weg?: boolean; children?: NavItem[] };
export type NavGroup = { labelKey: string; items: NavItem[] };

// href ohne Locale-Präfix — <Link> aus next-intl ergänzt es.
export const navGroups: NavGroup[] = [
  {
    labelKey: "nav.groupManagement",
    items: [
      { key: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard },
      {
        key: "nav.properties",
        href: "/properties",
        icon: Building2,
        children: [
          { key: "nav.units", href: "/units", icon: DoorOpen },
          { key: "nav.contracts", href: "/contracts", icon: FileStack },
          { key: "nav.houseFile", href: "/house-file", icon: Hammer },
          { key: "nav.insurance", href: "/insurance", icon: ShieldCheck },
          { key: "nav.zensus", href: "/zensus", icon: ClipboardList },
        ],
      },
      {
        key: "nav.leases",
        href: "/leases",
        icon: FileSignature,
        children: [
          { key: "nav.leasing", href: "/leasing", icon: Handshake },
          { key: "nav.rentIncreases", href: "/rent-increases", icon: TrendingUp },
          { key: "nav.tenantChanges", href: "/tenant-changes", icon: ArrowLeftRight },
        ],
      },
      { key: "nav.persons", href: "/persons", icon: Users },
    ],
  },
  {
    labelKey: "nav.groupFinance",
    items: [
      {
        key: "nav.finances",
        href: "/finances",
        icon: Banknote,
        children: [
          { key: "nav.review", href: "/finances/review", icon: ListChecks },
          { key: "nav.invoices", href: "/finances?tab=invoices", icon: Receipt },
          { key: "nav.recurring", href: "/finances?tab=recurring", icon: Repeat },
          { key: "nav.chart", href: "/finances?tab=chart", icon: ListTree },
          { key: "nav.dunning", href: "/dunning", icon: AlertTriangle },
        ],
      },
      { key: "nav.statements", href: "/statements", icon: Calculator },
      { key: "nav.tax", href: "/tax", icon: Percent },
      { key: "nav.weg", href: "/weg", icon: Landmark, weg: true, children: [{ key: "nav.meetings", href: "/meetings", icon: Gavel, weg: true }] },
    ],
  },
  {
    labelKey: "nav.groupOperations",
    items: [
      { key: "nav.calendar", href: "/calendar", icon: CalendarDays },
      { key: "nav.tickets", href: "/tickets", icon: Wrench },
      { key: "nav.documents", href: "/documents", icon: FolderOpen },
      { key: "nav.notes", href: "/notes", icon: StickyNote },
      { key: "nav.email", href: "/communication", icon: Mail },
    ],
  },
  {
    labelKey: "nav.groupAdmin",
    items: [
      { key: "nav.reports", href: "/reports", icon: BarChart3 },
      { key: "nav.templates", href: "/templates", icon: FileText },
      { key: "nav.audit", href: "/audit", icon: ScrollText },
      { key: "nav.tenants", href: "/tenants", icon: Building, superAdmin: true },
      { key: "nav.import", href: "/import", icon: Import },
      { key: "nav.settings", href: "/settings", icon: Settings },
    ],
  },
];

/** Alle Einträge flach (Hauptpunkte und Unterpunkte). */
export const flatNav = (groups: NavGroup[] = navGroups): NavItem[] => groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])]));

/**
 * Aktiver Eintrag: der längste passende Pfad; Einträge mit Query (z. B. ?tab=chart) nur bei gleichem Parameter.
 * So ist auf /finances/review nur „Umsätze prüfen“ aktiv, nicht zusätzlich „Finanzen“.
 */
export function activeNavHref(items: NavItem[], pathname: string, search: URLSearchParams): string | null {
  let best: { href: string; score: number } | null = null;
  for (const i of items) {
    const [path, query] = i.href.split("?");
    if (!(pathname === path || pathname.startsWith(`${path}/`))) continue;
    if (query) {
      const q = new URLSearchParams(query);
      if ([...q].some(([k, v]) => search.get(k) !== v)) continue;
    }
    const score = path.length * 10 + (query ? 1 : 0);
    if (!best || score > best.score) best = { href: i.href, score };
  }
  return best?.href ?? null;
}
