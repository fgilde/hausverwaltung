-- CreateEnum
CREATE TYPE "LandRegisterSection" AS ENUM ('ABT2', 'ABT3');

-- CreateEnum
CREATE TYPE "AcquisitionType" AS ENUM ('KAUF', 'SCHENKUNG', 'UEBERTRAGUNG', 'ERBSCHAFT', 'ZWANGSVERSTEIGERUNG', 'SONSTIGES');

-- CreateTable
CREATE TABLE "LandParcel" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "court" TEXT,
    "district" TEXT,
    "sheet" TEXT,
    "entryNo" TEXT,
    "gemarkung" TEXT,
    "flur" TEXT,
    "parcel" TEXT,
    "use" TEXT,
    "area" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LandParcel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LandRegisterEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "section" "LandRegisterSection" NOT NULL,
    "entryNo" TEXT,
    "kind" TEXT NOT NULL,
    "beneficiary" TEXT,
    "amount" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "registeredAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "note" TEXT,
    "documentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LandRegisterEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyAcquisition" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "type" "AcquisitionType",
    "notary" TEXT,
    "deedNo" TEXT,
    "deedDate" TIMESTAMP(3),
    "possessionDate" TIMESTAMP(3),
    "documentId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyAcquisition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LandParcel_tenantId_idx" ON "LandParcel"("tenantId");

-- CreateIndex
CREATE INDEX "LandParcel_propertyId_idx" ON "LandParcel"("propertyId");

-- CreateIndex
CREATE INDEX "LandRegisterEntry_tenantId_idx" ON "LandRegisterEntry"("tenantId");

-- CreateIndex
CREATE INDEX "LandRegisterEntry_propertyId_idx" ON "LandRegisterEntry"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "PropertyAcquisition_propertyId_key" ON "PropertyAcquisition"("propertyId");

-- CreateIndex
CREATE INDEX "PropertyAcquisition_tenantId_idx" ON "PropertyAcquisition"("tenantId");

-- AddForeignKey
ALTER TABLE "LandParcel" ADD CONSTRAINT "LandParcel_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LandRegisterEntry" ADD CONSTRAINT "LandRegisterEntry_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LandRegisterEntry" ADD CONSTRAINT "LandRegisterEntry_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyAcquisition" ADD CONSTRAINT "PropertyAcquisition_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyAcquisition" ADD CONSTRAINT "PropertyAcquisition_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

