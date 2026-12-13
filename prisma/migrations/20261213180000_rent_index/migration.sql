-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "rentIndexAdjust" DECIMAL(5,2),
ADD COLUMN     "rentIndexNote" TEXT,
ADD COLUMN     "wohnlage" TEXT;

-- CreateTable
CREATE TABLE "RentIndex" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),
    "qualified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentIndex_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RentIndexField" (
    "id" TEXT NOT NULL,
    "rentIndexId" TEXT NOT NULL,
    "yearFrom" INTEGER,
    "yearTo" INTEGER,
    "areaFrom" DECIMAL(8,2),
    "areaTo" DECIMAL(8,2),
    "location" TEXT,
    "low" DECIMAL(8,2) NOT NULL,
    "mid" DECIMAL(8,2) NOT NULL,
    "high" DECIMAL(8,2) NOT NULL,

    CONSTRAINT "RentIndexField_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RentIndex_tenantId_idx" ON "RentIndex"("tenantId");

-- CreateIndex
CREATE INDEX "RentIndexField_rentIndexId_idx" ON "RentIndexField"("rentIndexId");

-- AddForeignKey
ALTER TABLE "RentIndexField" ADD CONSTRAINT "RentIndexField_rentIndexId_fkey" FOREIGN KEY ("rentIndexId") REFERENCES "RentIndex"("id") ON DELETE CASCADE ON UPDATE CASCADE;

