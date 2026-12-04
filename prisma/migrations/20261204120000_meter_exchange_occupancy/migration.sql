-- AlterEnum
ALTER TYPE "DocumentCategory" ADD VALUE 'TEILUNGSERKLAERUNG';

-- AlterTable
ALTER TABLE "Meter" ADD COLUMN     "installedAt" TIMESTAMP(3),
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "replacesId" TEXT;

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "excludeFromOccupancy" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "Meter_replacesId_key" ON "Meter"("replacesId");

-- AddForeignKey
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "Meter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

