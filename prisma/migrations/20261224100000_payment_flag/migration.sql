-- Umsätze zur Prüfung markieren, mit Notiz
ALTER TABLE "Payment" ADD COLUMN "flaggedAt" TIMESTAMP(3), ADD COLUMN "flagNote" TEXT;
