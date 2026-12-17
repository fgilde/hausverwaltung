-- Anrede an der Person und Begrüßungsform je Mandant (#170)
CREATE TYPE "Salutation" AS ENUM ('FRAU', 'HERR', 'DIVERS', 'FIRMA');
ALTER TABLE "Person" ADD COLUMN "salutation" "Salutation";
ALTER TABLE "Tenant" ADD COLUMN "greetingStyle" TEXT;
ALTER TABLE "Tenant" ADD COLUMN "greetingCustom" TEXT;
