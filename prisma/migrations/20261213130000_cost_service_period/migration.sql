-- Leistungszeitraum je Kostenposition (anteilige Zuordnung zum Abrechnungszeitraum)
ALTER TABLE "CostEntry" ADD COLUMN "serviceStart" TIMESTAMP(3);
ALTER TABLE "CostEntry" ADD COLUMN "serviceEnd" TIMESTAMP(3);

CREATE INDEX "CostEntry_propertyId_serviceStart_serviceEnd_idx" ON "CostEntry"("propertyId", "serviceStart", "serviceEnd");
