-- Kaltmiete vor der ersten Anpassung (#305) und freie Anpassung für Einheiten ohne Wohnraum (#306)
ALTER TYPE "AdjustmentType" ADD VALUE 'FREI';

ALTER TABLE "Lease" ADD COLUMN "rentColdStart" DECIMAL(10,2);
