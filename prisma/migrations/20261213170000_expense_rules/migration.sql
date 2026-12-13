-- AlterTable
ALTER TABLE "CostEntry" ADD COLUMN     "paymentId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "expenseRuleId" TEXT;

-- CreateTable
CREATE TABLE "ExpenseRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "costType" "CostType" NOT NULL,
    "method" "AllocationMethodDb" NOT NULL DEFAULT 'AREA',
    "umlagefaehig" BOOLEAN NOT NULL DEFAULT true,
    "matchIban" TEXT,
    "matchName" TEXT,
    "matchText" TEXT,
    "expectedAmount" DECIMAL(12,2),
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExpenseRule_tenantId_idx" ON "ExpenseRule"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CostEntry_paymentId_key" ON "CostEntry"("paymentId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_expenseRuleId_fkey" FOREIGN KEY ("expenseRuleId") REFERENCES "ExpenseRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRule" ADD CONSTRAINT "ExpenseRule_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

