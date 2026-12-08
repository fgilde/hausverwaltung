-- CreateEnum
CREATE TYPE "MeterReadingReason" AS ENUM ('JAHRESABLESUNG', 'MIETERWECHSEL', 'EIGENTUEMERWECHSEL', 'ZAEHLERTAUSCH', 'ZWISCHENABLESUNG');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "ocrAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Meter" ADD COLUMN     "calibratedUntil" TIMESTAMP(3),
ADD COLUMN     "radioId" TEXT;

-- AlterTable
ALTER TABLE "MeterReading" ADD COLUMN     "note" TEXT,
ADD COLUMN     "reason" "MeterReadingReason";

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "ocrLanguages" TEXT,
ADD COLUMN     "ocrOnUpload" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "ocrUrl" TEXT;

