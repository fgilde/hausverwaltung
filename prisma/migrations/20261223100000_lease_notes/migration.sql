-- AlterTable
ALTER TABLE "Note" ADD COLUMN     "leaseId" TEXT;

-- CreateIndex
CREATE INDEX "Note_leaseId_idx" ON "Note"("leaseId");

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE SET NULL ON UPDATE CASCADE;
