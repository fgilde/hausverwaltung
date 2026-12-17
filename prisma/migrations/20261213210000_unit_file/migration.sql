-- CreateEnum
CREATE TYPE "MeasureKind" AS ENUM ('INSTANDHALTUNG', 'INSTANDSETZUNG', 'MODERNISIERUNG', 'RENOVIERUNG', 'EINBAU');

-- CreateEnum
CREATE TYPE "MeasureTax" AS ENUM ('SOFORT', 'VERTEILT', 'HERSTELLUNG');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentCategory" ADD VALUE 'FOTO';
ALTER TYPE "DocumentCategory" ADD VALUE 'GRUNDRISS';
ALTER TYPE "DocumentCategory" ADD VALUE 'ENERGIEAUSWEIS';
ALTER TYPE "DocumentCategory" ADD VALUE 'ANGEBOT';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "coverPhoto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "forListing" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "measureId" TEXT,
ADD COLUMN     "photoPhase" TEXT,
ADD COLUMN     "photoRoom" TEXT,
ADD COLUMN     "photoTakenAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "features" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "UnitMeasure" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "MeasureKind" NOT NULL,
    "component" TEXT,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "contractorId" TEXT,
    "ticketId" TEXT,
    "tax" "MeasureTax" NOT NULL DEFAULT 'SOFORT',
    "spreadYears" INTEGER,
    "modernization" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnitMeasure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeasureCost" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "measureId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "paymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeasureCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UnitMeasure_tenantId_idx" ON "UnitMeasure"("tenantId");

-- CreateIndex
CREATE INDEX "UnitMeasure_unitId_idx" ON "UnitMeasure"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "MeasureCost_paymentId_key" ON "MeasureCost"("paymentId");

-- CreateIndex
CREATE INDEX "MeasureCost_measureId_idx" ON "MeasureCost"("measureId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_measureId_fkey" FOREIGN KEY ("measureId") REFERENCES "UnitMeasure"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitMeasure" ADD CONSTRAINT "UnitMeasure_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitMeasure" ADD CONSTRAINT "UnitMeasure_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitMeasure" ADD CONSTRAINT "UnitMeasure_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeasureCost" ADD CONSTRAINT "MeasureCost_measureId_fkey" FOREIGN KEY ("measureId") REFERENCES "UnitMeasure"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeasureCost" ADD CONSTRAINT "MeasureCost_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

