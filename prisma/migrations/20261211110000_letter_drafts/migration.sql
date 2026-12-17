-- Brief-Entwürfe: Ort und Datumszeile speichern, damit Entwürfe ohne PDF bearbeitet und später
-- erzeugt werden können; fixedPdf = PDF stammt nicht aus dem Brieftext (z. B. Abrechnung per Post).
ALTER TABLE "Letter" ADD COLUMN "place" TEXT;
ALTER TABLE "Letter" ADD COLUMN "letterDate" TEXT;
ALTER TABLE "Letter" ADD COLUMN "fixedPdf" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Letter" l SET "fixedPdf" = true
FROM "Document" d
WHERE l."documentId" = d."id" AND d."category" <> 'BRIEF';
