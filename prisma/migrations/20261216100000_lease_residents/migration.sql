-- CreateTable
CREATE TABLE "LeaseResident" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "personId" TEXT,
    "name" TEXT,
    "moveIn" TIMESTAMP(3),
    "moveOut" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaseResident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LeaseResident_tenantId_idx" ON "LeaseResident"("tenantId");

-- CreateIndex
CREATE INDEX "LeaseResident_leaseId_idx" ON "LeaseResident"("leaseId");

-- AddForeignKey
ALTER TABLE "LeaseResident" ADD CONSTRAINT "LeaseResident_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseResident" ADD CONSTRAINT "LeaseResident_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

