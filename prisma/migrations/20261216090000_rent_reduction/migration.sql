-- CreateTable
CREATE TABLE "RentReduction" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "from" TIMESTAMP(3) NOT NULL,
    "to" TIMESTAMP(3),
    "pct" DECIMAL(5,2),
    "amount" DECIMAL(10,2),
    "warm" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RentReduction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RentReduction_tenantId_idx" ON "RentReduction"("tenantId");

-- CreateIndex
CREATE INDEX "RentReduction_leaseId_idx" ON "RentReduction"("leaseId");

-- AddForeignKey
ALTER TABLE "RentReduction" ADD CONSTRAINT "RentReduction_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

