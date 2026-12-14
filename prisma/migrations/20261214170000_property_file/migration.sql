-- Hausakte: Ausstattung und Wohnlage am Objekt, Maßnahmen am Haus
ALTER TABLE "Property" ADD COLUMN "features" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN "wohnlage" TEXT;

ALTER TABLE "UnitMeasure" ADD COLUMN "propertyId" TEXT;
UPDATE "UnitMeasure" m SET "propertyId" = b."propertyId"
  FROM "Unit" u JOIN "Building" b ON b.id = u."buildingId" WHERE u.id = m."unitId";
ALTER TABLE "UnitMeasure" ALTER COLUMN "propertyId" SET NOT NULL,
ALTER COLUMN "unitId" DROP NOT NULL;
CREATE INDEX "UnitMeasure_propertyId_idx" ON "UnitMeasure"("propertyId");
ALTER TABLE "UnitMeasure" ADD CONSTRAINT "UnitMeasure_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Handwerker: Anschrift, Webseite, Name in Bankbuchungen, Notiz
ALTER TABLE "Contractor" ADD COLUMN "address" TEXT,
ADD COLUMN "website" TEXT,
ADD COLUMN "bankName" TEXT,
ADD COLUMN "note" TEXT;
