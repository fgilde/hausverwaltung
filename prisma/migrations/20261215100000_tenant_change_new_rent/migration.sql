-- AlterTable
ALTER TABLE "TenantChange" ADD COLUMN     "newRentBrake" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "newRentCold" DECIMAL(10,2),
ADD COLUMN     "newRentExempt" TEXT;

