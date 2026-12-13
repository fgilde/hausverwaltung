-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "rentIndexModifiers" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "RentIndexModifier" (
    "id" TEXT NOT NULL,
    "rentIndexId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "group" TEXT,
    "kind" TEXT NOT NULL,
    "low" DECIMAL(8,2),
    "high" DECIMAL(8,2),
    "sort" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RentIndexModifier_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RentIndexModifier_rentIndexId_idx" ON "RentIndexModifier"("rentIndexId");

-- AddForeignKey
ALTER TABLE "RentIndexModifier" ADD CONSTRAINT "RentIndexModifier_rentIndexId_fkey" FOREIGN KEY ("rentIndexId") REFERENCES "RentIndex"("id") ON DELETE CASCADE ON UPDATE CASCADE;

