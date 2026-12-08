-- AlterTable
ALTER TABLE "RentAdjustment" ADD COLUMN     "notifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "autoCharges" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoChargesMonth" TEXT;

