-- CreateTable
CREATE TABLE "CostBooking" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "costEntryId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "text" TEXT,
    "paymentId" TEXT,
    "externalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostBooking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CostBooking_costEntryId_idx" ON "CostBooking"("costEntryId");

-- CreateIndex
CREATE INDEX "CostBooking_paymentId_idx" ON "CostBooking"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "CostBooking_tenantId_externalId_key" ON "CostBooking"("tenantId", "externalId");

-- AddForeignKey
ALTER TABLE "CostBooking" ADD CONSTRAINT "CostBooking_costEntryId_fkey" FOREIGN KEY ("costEntryId") REFERENCES "CostEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CostBooking" ADD CONSTRAINT "CostBooking_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

