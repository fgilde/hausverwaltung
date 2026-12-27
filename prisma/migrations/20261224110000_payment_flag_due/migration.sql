-- Wiedervorlage für Umsätze „Zur Prüfung“ und Standardfrist in Tagen
ALTER TABLE "Payment" ADD COLUMN "flagDueAt" TIMESTAMP(3);
ALTER TABLE "Tenant" ADD COLUMN "flagDays" INTEGER NOT NULL DEFAULT 7;
UPDATE "Payment" SET "flagDueAt" = date_trunc('day', "flaggedAt") + interval '7 days' WHERE "flaggedAt" IS NOT NULL;
