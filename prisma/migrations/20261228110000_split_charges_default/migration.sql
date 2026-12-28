-- Neue Mandanten: Kaltmiete und Nebenkosten getrennt (#304); bestehende behalten ihre Einstellung
ALTER TABLE "Tenant" ALTER COLUMN "splitRentCharges" SET DEFAULT true;
