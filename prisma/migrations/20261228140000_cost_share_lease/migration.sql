-- Festanteil je Mietverhältnis bei Mieterwechsel im Jahr (#326)
ALTER TABLE "CostUnitShare" ADD COLUMN "leaseId" TEXT;

DROP INDEX "CostUnitShare_costEntryId_unitId_key";

CREATE UNIQUE INDEX "CostUnitShare_costEntryId_unitId_leaseId_key" ON "CostUnitShare"("costEntryId", "unitId", "leaseId");

ALTER TABLE "CostUnitShare" ADD CONSTRAINT "CostUnitShare_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;
