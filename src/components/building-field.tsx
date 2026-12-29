import { useTranslations } from "next-intl";
import { SelectField } from "@/components/form-fields";

/**
 * Auswahl „Ganzes Objekt“ oder ein Gebäude (Objekt mit mehreren Häusern). Ohne Gebäude zur Auswahl
 * erscheint nichts (ein gespeichertes bleibt erhalten); der Server prüft die Zugehörigkeit zum Objekt.
 * Ohne async, damit es auch in Client-Dialogen geht.
 */
export function BuildingField({ buildings, defaultValue, hint }: { buildings: { value: string; label: string }[]; defaultValue?: string | null; hint?: string }) {
  const t = useTranslations();
  // keine Auswahl (z. B. nur noch ein Haus): gespeichertes Gebäude unverändert mitschicken
  if (!buildings.length) return defaultValue ? <input type="hidden" name="buildingId" value={defaultValue} /> : null;
  return (
    <div className="space-y-1">
      <SelectField
        name="buildingId"
        label={t("statements.building")}
        defaultValue={defaultValue ?? ""}
        options={[{ value: "", label: t("statements.wholeProperty") }, ...buildings]}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
