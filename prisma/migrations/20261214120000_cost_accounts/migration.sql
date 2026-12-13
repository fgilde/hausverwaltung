-- AlterTable
ALTER TABLE "CostEntry" ADD COLUMN     "accountId" TEXT;

-- AlterTable
ALTER TABLE "ExpenseRule" ADD COLUMN     "accountId" TEXT;

-- CreateTable
CREATE TABLE "CostAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "number" INTEGER,
    "name" TEXT NOT NULL,
    "costType" "CostType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CostAccount_tenantId_idx" ON "CostAccount"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CostAccount_tenantId_number_key" ON "CostAccount"("tenantId", "number");

-- AddForeignKey
ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CostAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRule" ADD CONSTRAINT "ExpenseRule_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CostAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

