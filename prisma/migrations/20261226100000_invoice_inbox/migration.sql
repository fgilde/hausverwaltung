-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "invoiceBic" TEXT,
ADD COLUMN     "invoiceDate" TIMESTAMP(3),
ADD COLUMN     "invoiceDebit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "invoiceDoneAt" TIMESTAMP(3),
ADD COLUMN     "invoiceDue" DECIMAL(12,2),
ADD COLUMN     "invoiceDueDate" TIMESTAMP(3),
ADD COLUMN     "invoiceFrom" TIMESTAMP(3),
ADD COLUMN     "invoiceIban" TEXT,
ADD COLUMN     "invoiceRef" TEXT,
ADD COLUMN     "invoiceSeller" TEXT,
ADD COLUMN     "invoiceTo" TIMESTAMP(3),
ADD COLUMN     "transferAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "InboundRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "autoImport" BOOLEAN NOT NULL DEFAULT true,
    "category" "DocumentCategory" NOT NULL DEFAULT 'RECHNUNG',
    "propertyId" TEXT,
    "accountId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboundRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InboundRule_tenantId_idx" ON "InboundRule"("tenantId");

-- AddForeignKey
ALTER TABLE "InboundRule" ADD CONSTRAINT "InboundRule_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InboundRule" ADD CONSTRAINT "InboundRule_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CostAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

