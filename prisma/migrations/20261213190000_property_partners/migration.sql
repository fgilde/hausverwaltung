-- CreateEnum
CREATE TYPE "PartnerEntryType" AS ENUM ('FORDERUNG', 'EINLAGE', 'AUSLAGE', 'ERSTATTUNG', 'ENTNAHME');

-- CreateTable
CREATE TABLE "PropertyPartner" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "share" DECIMAL(7,4) NOT NULL,
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyPartner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "type" "PartnerEntryType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT,
    "callId" TEXT,
    "paymentId" TEXT,
    "costEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropertyPartner_tenantId_idx" ON "PropertyPartner"("tenantId");

-- CreateIndex
CREATE INDEX "PropertyPartner_propertyId_idx" ON "PropertyPartner"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerEntry_paymentId_key" ON "PartnerEntry"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerEntry_costEntryId_key" ON "PartnerEntry"("costEntryId");

-- CreateIndex
CREATE INDEX "PartnerEntry_tenantId_idx" ON "PartnerEntry"("tenantId");

-- CreateIndex
CREATE INDEX "PartnerEntry_partnerId_idx" ON "PartnerEntry"("partnerId");

-- AddForeignKey
ALTER TABLE "PropertyPartner" ADD CONSTRAINT "PropertyPartner_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyPartner" ADD CONSTRAINT "PropertyPartner_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerEntry" ADD CONSTRAINT "PartnerEntry_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "PropertyPartner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerEntry" ADD CONSTRAINT "PartnerEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerEntry" ADD CONSTRAINT "PartnerEntry_costEntryId_fkey" FOREIGN KEY ("costEntryId") REFERENCES "CostEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

