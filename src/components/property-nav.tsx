import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "overview", path: "" },
  { key: "keys", path: "/keys" },
  { key: "meters", path: "/meters" },
  { key: "contracts", path: "/contracts" },
] as const;

/** Reiter eines Objekts: Übersicht, Umlageschlüssel, Zähler, Verträge. */
export async function PropertyNav({ propertyId, active }: { propertyId: string; active: (typeof TABS)[number]["key"] }) {
  const t = await getTranslations("propertyNav");
  return (
    <nav className="flex gap-1 overflow-x-auto border-b" data-testid="property-nav">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={`/properties/${propertyId}${tab.path}`}
          data-testid={`property-tab-${tab.key}`}
          className={cn(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            active === tab.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {t(tab.key)}
        </Link>
      ))}
    </nav>
  );
}
