-- Überholte Fassungen einer Abrechnung behalten (#272)
ALTER TABLE "StatementRun" ADD COLUMN "active" BOOLEAN DEFAULT true,
ADD COLUMN "supersededAt" TIMESTAMP(3);

DROP INDEX "StatementRun_propertyId_year_key";

CREATE UNIQUE INDEX "StatementRun_propertyId_year_active_key" ON "StatementRun"("propertyId", "year", "active");
