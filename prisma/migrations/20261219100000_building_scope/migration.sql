-- Kosten und Haupt-/Allgemeinzähler einem Gebäude zuordnen (Objekt mit mehreren Häusern):
-- eine Kostenposition mit Gebäude wird nur auf dessen Einheiten umgelegt.
ALTER TABLE "CostEntry" ADD COLUMN "buildingId" TEXT;
ALTER TABLE "Meter" ADD COLUMN "buildingId" TEXT;

CREATE INDEX "Meter_buildingId_idx" ON "Meter"("buildingId");

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;
