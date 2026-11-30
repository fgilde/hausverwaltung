-- Abrechnung mit gezahlten Vorauszahlungen (#113), Aufteilen von Bankbuchungen (#106).
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "splitFromId" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "paidPrepayments" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_splitFromId_fkey" FOREIGN KEY ("splitFromId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
