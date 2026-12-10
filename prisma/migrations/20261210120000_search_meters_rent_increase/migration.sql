-- CreateEnum
CREATE TYPE "RentIncreaseStatus" AS ENUM ('ENTWURF', 'ANGEFRAGT', 'ZUGESTIMMT', 'ABGELEHNT');

-- AlterEnum
ALTER TYPE "AdjustmentType" ADD VALUE 'ZUSTIMMUNG';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "content" TEXT,
ADD COLUMN     "contentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Meter" ADD COLUMN     "location" TEXT,
ADD COLUMN     "propertyId" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ALTER COLUMN "unitId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "rentCapPercent" INTEGER NOT NULL DEFAULT 20;

-- AlterTable
ALTER TABLE "RentAdjustment" ADD COLUMN     "reason" TEXT,
ADD COLUMN     "receivedAt" TIMESTAMP(3),
ADD COLUMN     "requestedAt" TIMESTAMP(3),
ADD COLUMN     "status" "RentIncreaseStatus";

-- CreateIndex
CREATE INDEX "Meter_propertyId_idx" ON "Meter"("propertyId");

-- AddForeignKey
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

