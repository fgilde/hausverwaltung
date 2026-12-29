// Anschrift eines Hauses: eigene Angaben des Gebäudes (z. B. Nr. 12a), sonst die des Objekts.
// Gilt für alles, was an Mieter oder Behörden geht (Wohnungsgeberbestätigung, Abrechnung, Briefe).

export type Address = { street: string; zip: string; city: string };
type BuildingLike = { street?: string | null; zip?: string | null; city?: string | null; property: Address };

export function buildingAddress(b: BuildingLike): Address {
  return {
    street: b.street?.trim() || b.property.street,
    zip: b.zip?.trim() || b.property.zip,
    city: b.city?.trim() || b.property.city,
  };
}

export const addressLine = (a: Address) => `${a.street}, ${a.zip} ${a.city}`;
