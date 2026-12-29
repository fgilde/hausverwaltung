-- CreateTable
CREATE TABLE "InboundEmailDeleted" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InboundEmailDeleted_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InboundEmailDeleted_tenantId_messageId_key" ON "InboundEmailDeleted"("tenantId", "messageId");

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "imapDeleteRemote" BOOLEAN NOT NULL DEFAULT true;
