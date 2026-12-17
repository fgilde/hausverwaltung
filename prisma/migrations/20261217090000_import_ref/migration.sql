-- Datenübernahme aus anderen Systemen: Nummer/ID des Quellsystems an Objekt und Person
ALTER TABLE "Property" ADD COLUMN "importRef" TEXT;
ALTER TABLE "Person" ADD COLUMN "importRef" TEXT;
