// Stammdaten eines Mandanten (Name, Kontakt-E-Mail, Anschrift, Telefon) aus einem Formular:
// Einstellungen › Allgemein und Mandantenverwaltung (Instanz-Admin) nutzen dieselbe Prüfung.

import { isCreditorId } from "@/lib/adapters/sepa";

export type TenantProfile = { name: string; email: string | null; address: string | null; phone: string | null; sepaCreditorId?: string | null };

const val = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();

export function tenantProfileFrom(fd: FormData): TenantProfile | { error: string } {
  const name = val(fd, "name");
  if (!name) return { error: "Name erforderlich" };
  const email = val(fd, "email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Ungültige E-Mail-Adresse" };
  // Anschrift einzeilig („Straße 1, 12345 Ort“), wie das Feld in den Einstellungen; Zeilenumbrüche werden zu Kommas
  const address = val(fd, "address").split(/\s*\r?\n\s*/).filter(Boolean).join(", ");
  const creditorId = val(fd, "sepaCreditorId").replace(/\s/g, "").toUpperCase();
  if (creditorId && !isCreditorId(creditorId)) return { error: "Ungültige Gläubiger-ID" };
  return {
    name, email: email || null, address: address || null, phone: val(fd, "phone") || null,
    ...(fd.has("sepaCreditorId") ? { sepaCreditorId: creditorId || null } : {}),
  };
}
