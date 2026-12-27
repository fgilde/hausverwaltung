-- Offener Rest einer Sollstellung wird nicht weiter verfolgt (Betrag, Zeitpunkt, Notiz, auslösender Umsatz)
ALTER TABLE "Charge" ADD COLUMN "waivedAmount" DECIMAL(10,2),
ADD COLUMN "waivedAt" TIMESTAMP(3),
ADD COLUMN "waivedNote" TEXT,
ADD COLUMN "waivedPaymentId" TEXT;
