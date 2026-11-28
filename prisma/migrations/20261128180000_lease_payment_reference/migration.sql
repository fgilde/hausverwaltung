-- Bankzuordnung: Zahlungskennung (VS) am Mietvertrag.
-- AlterTable
ALTER TABLE "Lease" ADD COLUMN     "paymentReference" TEXT;
