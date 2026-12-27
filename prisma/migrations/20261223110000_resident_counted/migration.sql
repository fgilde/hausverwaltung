-- AlterTable
ALTER TABLE "LeaseResident" ADD COLUMN     "counted" BOOLEAN NOT NULL DEFAULT false;

-- Bisher mitgeführte Mitbewohner: „Personenzahl anpassen“ hat einen Personenstand zum Einzugstag angelegt
UPDATE "LeaseResident" r SET "counted" = true
WHERE r."moveIn" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "LeaseOccupancy" o WHERE o."leaseId" = r."leaseId" AND o."validFrom" = r."moveIn");
