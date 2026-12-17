-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "transferAccountId" TEXT;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_transferAccountId_fkey" FOREIGN KEY ("transferAccountId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Bestand: bereits zugeordnete Buchungen gelten als geprüft; nicht zugeordnete landen im Umsatz-Assistenten
UPDATE "Payment" p SET "reviewedAt" = p."createdAt"
WHERE p."chargeId" IS NOT NULL
   OR p."splitFromId" IS NOT NULL
   OR p."expenseRuleId" IS NOT NULL
   OR EXISTS (SELECT 1 FROM "Payment" s WHERE s."splitFromId" = p.id)
   OR EXISTS (SELECT 1 FROM "CostEntry" c WHERE c."paymentId" = p.id)
   OR EXISTS (SELECT 1 FROM "MeasureCost" m WHERE m."paymentId" = p.id)
   OR EXISTS (SELECT 1 FROM "PartnerEntry" e WHERE e."paymentId" = p.id)
   OR EXISTS (SELECT 1 FROM "CostBooking" b WHERE b."paymentId" = p.id)
   OR EXISTS (SELECT 1 FROM "StatementRunLine" l WHERE l."creditPaymentId" = p.id);

-- Ältere nicht zugeordnete Buchungen (Altimport) nicht in den Assistenten: nur die letzten 90 Tage bleiben offen
UPDATE "Payment" SET "reviewedAt" = "createdAt" WHERE "reviewedAt" IS NULL AND "date" < CURRENT_DATE - INTERVAL '90 days';
