-- Zustellung und Auslieferungsbeleg am Brief (#389)
ALTER TABLE "Letter" ADD COLUMN "deliveredAt" TIMESTAMP(3),
ADD COLUMN "deliveryPlace" TEXT,
ADD COLUMN "proofId" TEXT;

ALTER TABLE "Letter" ADD CONSTRAINT "Letter_proofId_fkey" FOREIGN KEY ("proofId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
