import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** Steuer (#152): Anlage V und Grundsteuer unter einem Menüpunkt. */
export async function TaxTabs({ active }: { active: "anlageV" | "grundsteuer" }) {
  const t = await getTranslations();
  const tabs = [
    { key: "anlageV", href: "/tax", label: t("tax.tabAnlageV") },
    { key: "grundsteuer", href: "/tax/grundsteuer", label: t("nav.grundsteuer") },
  ] as const;
  return (
    <div className="flex gap-1 border-b">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={cn(
            "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
            active === tab.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </div>
  );
}
