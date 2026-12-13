-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "changeId" TEXT,
ADD COLUMN     "itemKey" TEXT,
ADD COLUMN     "phase" TEXT;

-- CreateTable
CREATE TABLE "TenantChange" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "oldLeaseId" TEXT,
    "newLeaseId" TEXT,
    "noticeReceived" TIMESTAMP(3),
    "noticeEnd" TIMESTAMP(3),
    "moveOut" TIMESTAMP(3),
    "moveIn" TIMESTAMP(3),
    "note" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HandoverProtocol" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "changeId" TEXT,
    "leaseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "participants" TEXT,
    "newAddress" TEXT,
    "rooms" JSONB NOT NULL DEFAULT '[]',
    "keys" JSONB NOT NULL DEFAULT '[]',
    "meters" JSONB NOT NULL DEFAULT '[]',
    "measures" TEXT,
    "signTenant" TEXT,
    "signLandlord" TEXT,
    "documentId" TEXT,
    "finalizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HandoverProtocol_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TenantChange_tenantId_idx" ON "TenantChange"("tenantId");

-- CreateIndex
CREATE INDEX "TenantChange_unitId_idx" ON "TenantChange"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "HandoverProtocol_documentId_key" ON "HandoverProtocol"("documentId");

-- CreateIndex
CREATE INDEX "HandoverProtocol_tenantId_idx" ON "HandoverProtocol"("tenantId");

-- CreateIndex
CREATE INDEX "HandoverProtocol_leaseId_idx" ON "HandoverProtocol"("leaseId");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "TenantChange"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantChange" ADD CONSTRAINT "TenantChange_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantChange" ADD CONSTRAINT "TenantChange_oldLeaseId_fkey" FOREIGN KEY ("oldLeaseId") REFERENCES "Lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantChange" ADD CONSTRAINT "TenantChange_newLeaseId_fkey" FOREIGN KEY ("newLeaseId") REFERENCES "Lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoverProtocol" ADD CONSTRAINT "HandoverProtocol_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "TenantChange"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoverProtocol" ADD CONSTRAINT "HandoverProtocol_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

