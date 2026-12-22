CREATE TYPE "ContractKind" AS ENUM ('VERSORGUNG', 'DIENSTLEISTUNG', 'WARTUNG', 'VERSICHERUNG', 'DARLEHEN', 'SONSTIGES');

ALTER TABLE "Note" ADD COLUMN     "contractId" TEXT;

ALTER TABLE "Payment" ADD COLUMN     "autoAssigned" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "contractId" TEXT,
ADD COLUMN     "expectedAmount" DECIMAL(12,2);

ALTER TABLE "Document" ADD COLUMN     "contractId" TEXT;

ALTER TABLE "ExpenseRule" ADD COLUMN     "contractId" TEXT,
ADD COLUMN     "tolerancePct" INTEGER;

CREATE TABLE "Contract" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT,
    "kind" "ContractKind" NOT NULL DEFAULT 'DIENSTLEISTUNG',
    "name" TEXT NOT NULL,
    "contractorId" TEXT,
    "customerNo" TEXT,
    "contractNo" TEXT,
    "iban" TEXT,
    "amount" DECIMAL(12,2),
    "interval" INTEGER,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "noticeMonths" INTEGER,
    "accountChoice" TEXT,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Contract_tenantId_idx" ON "Contract"("tenantId");

CREATE INDEX "Contract_propertyId_idx" ON "Contract"("propertyId");

ALTER TABLE "Note" ADD CONSTRAINT "Note_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Contract" ADD CONSTRAINT "Contract_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Contract" ADD CONSTRAINT "Contract_contractorId_fkey" FOREIGN KEY ("contractorId") REFERENCES "Contractor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Document" ADD CONSTRAINT "Document_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ExpenseRule" ADD CONSTRAINT "ExpenseRule_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE SET NULL ON UPDATE CASCADE;
