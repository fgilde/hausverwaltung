-- AlterEnum
ALTER TYPE "AllocationMethodDb" ADD VALUE 'CUSTOM';

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "letterFooter" TEXT,
ADD COLUMN     "statementTextCredit" TEXT,
ADD COLUMN     "statementTextDue" TEXT;

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "landlordId" TEXT;

-- AlterTable
ALTER TABLE "CostEntry" ADD COLUMN     "co2Cost" DECIMAL(12,2),
ADD COLUMN     "co2Kg" DOUBLE PRECISION,
ADD COLUMN     "externalDate" TIMESTAMP(3),
ADD COLUMN     "externalProvider" TEXT;

-- CreateTable
CREATE TABLE "CostUnitShare" (
    "id" TEXT NOT NULL,
    "costEntryId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "CostUnitShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CostUnitShare_costEntryId_unitId_key" ON "CostUnitShare"("costEntryId", "unitId");

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_landlordId_fkey" FOREIGN KEY ("landlordId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostUnitShare" ADD CONSTRAINT "CostUnitShare_costEntryId_fkey" FOREIGN KEY ("costEntryId") REFERENCES "CostEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostUnitShare" ADD CONSTRAINT "CostUnitShare_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

