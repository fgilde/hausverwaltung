-- Erwerbsnebenkosten als Einzelposten (Grunderwerbsteuer, Notar, Grundbuch, Makler …), auch aus Bankbuchungen;
-- Gebäudeanteil am Kaufpreis für den AfA-Vorschlag; Belege über Document.acquisitionCostId.

-- CreateEnum
CREATE TYPE "AcquisitionCostKind" AS ENUM ('GRUNDERWERBSTEUER', 'NOTAR', 'GRUNDBUCH', 'MAKLER', 'GUTACHTEN', 'FINANZIERUNG', 'SONSTIGES');

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "buildingSharePct" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "acquisitionCostId" TEXT;

-- CreateTable
CREATE TABLE "AcquisitionCost" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "kind" "AcquisitionCostKind" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "paymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcquisitionCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AcquisitionCost_paymentId_key" ON "AcquisitionCost"("paymentId");

-- CreateIndex
CREATE INDEX "AcquisitionCost_tenantId_idx" ON "AcquisitionCost"("tenantId");

-- CreateIndex
CREATE INDEX "AcquisitionCost_propertyId_idx" ON "AcquisitionCost"("propertyId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_acquisitionCostId_fkey" FOREIGN KEY ("acquisitionCostId") REFERENCES "AcquisitionCost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcquisitionCost" ADD CONSTRAINT "AcquisitionCost_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcquisitionCost" ADD CONSTRAINT "AcquisitionCost_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Bisheriges Summenfeld „Kaufnebenkosten“ als ein Posten übernehmen (Spalte bleibt bestehen)
INSERT INTO "AcquisitionCost" ("id", "tenantId", "propertyId", "kind", "date", "amount", "note")
SELECT 'acq' || substr(md5(random()::text || p."id"), 1, 22), p."tenantId", p."id", 'SONSTIGES', COALESCE(p."purchaseDate", p."createdAt"), p."purchaseCosts", 'Übernommen aus „Kaufnebenkosten“'
FROM "Property" p
WHERE p."purchaseCosts" IS NOT NULL AND p."purchaseCosts" > 0;
-- übernommen: Summenfeld leeren, sonst gälte es nach Löschen des Postens wieder
UPDATE "Property" SET "purchaseCosts" = NULL WHERE "purchaseCosts" IS NOT NULL;
