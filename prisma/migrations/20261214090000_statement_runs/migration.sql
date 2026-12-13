-- CreateEnum
CREATE TYPE "StatementCredit" AS ENUM ('OFFEN', 'VERRECHNET', 'AUSGEZAHLT');

-- CreateTable
CREATE TABLE "StatementRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "finalizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalizedBy" TEXT,
    "sentAt" TIMESTAMP(3),
    "totalUmlage" DECIMAL(12,2) NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "StatementRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatementRunLine" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "leaseId" TEXT,
    "label" TEXT NOT NULL,
    "allocated" DECIMAL(12,2) NOT NULL,
    "prepayment" DECIMAL(12,2) NOT NULL,
    "balance" DECIMAL(12,2) NOT NULL,
    "flatRate" BOOLEAN NOT NULL DEFAULT false,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "chargeId" TEXT,
    "creditStatus" "StatementCredit",
    "creditPaymentId" TEXT,
    "creditSettledAt" TIMESTAMP(3),
    "prepaymentNew" DECIMAL(10,2),
    "prepaymentFrom" TIMESTAMP(3),

    CONSTRAINT "StatementRunLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatementRun_tenantId_idx" ON "StatementRun"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "StatementRun_propertyId_year_key" ON "StatementRun"("propertyId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "StatementRunLine_chargeId_key" ON "StatementRunLine"("chargeId");

-- CreateIndex
CREATE UNIQUE INDEX "StatementRunLine_creditPaymentId_key" ON "StatementRunLine"("creditPaymentId");

-- CreateIndex
CREATE INDEX "StatementRunLine_leaseId_idx" ON "StatementRunLine"("leaseId");

-- CreateIndex
CREATE UNIQUE INDEX "StatementRunLine_runId_key_key" ON "StatementRunLine"("runId", "key");

-- AddForeignKey
ALTER TABLE "StatementRun" ADD CONSTRAINT "StatementRun_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementRunLine" ADD CONSTRAINT "StatementRunLine_runId_fkey" FOREIGN KEY ("runId") REFERENCES "StatementRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementRunLine" ADD CONSTRAINT "StatementRunLine_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementRunLine" ADD CONSTRAINT "StatementRunLine_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatementRunLine" ADD CONSTRAINT "StatementRunLine_creditPaymentId_fkey" FOREIGN KEY ("creditPaymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

