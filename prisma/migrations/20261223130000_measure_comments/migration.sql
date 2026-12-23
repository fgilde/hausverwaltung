-- CreateTable
CREATE TABLE "MeasureComment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "measureId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "text" TEXT NOT NULL,
    "authorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeasureComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MeasureComment_measureId_idx" ON "MeasureComment"("measureId");

-- AddForeignKey
ALTER TABLE "MeasureComment" ADD CONSTRAINT "MeasureComment_measureId_fkey" FOREIGN KEY ("measureId") REFERENCES "UnitMeasure"("id") ON DELETE CASCADE ON UPDATE CASCADE;
