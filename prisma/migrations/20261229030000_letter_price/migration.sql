-- Briefe: Preis, Seiten und Sendungsnummer laut Anbieter
ALTER TABLE "Letter" ADD COLUMN "price" DECIMAL(10,2),
ADD COLUMN "priceCurrency" TEXT,
ADD COLUMN "pages" INTEGER,
ADD COLUMN "trackingNumber" TEXT;
