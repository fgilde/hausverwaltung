-- Objekt mit mehreren Häusern: eigene Anschrift, Baujahr und Hausakte je Gebäude; Versicherung,
-- wiederkehrende Ausgabe, Vertrag, Wartung, Ticket, Maßnahme am Haus, Dokument, Termin und Notiz
-- optional einem Gebäude zuordnen (leer = ganzes Objekt, bzw. Anschrift/Angaben des Objekts).

-- AlterTable
ALTER TABLE "Building" ADD COLUMN     "buildYear" INTEGER,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "features" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "street" TEXT,
ADD COLUMN     "zip" TEXT;

-- AlterTable
ALTER TABLE "Note" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "MaintenanceContract" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "ExpenseRule" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "Insurance" ADD COLUMN     "buildingId" TEXT;

-- AlterTable
ALTER TABLE "UnitMeasure" ADD COLUMN     "buildingId" TEXT;

-- CreateIndex
CREATE INDEX "Note_buildingId_idx" ON "Note"("buildingId");

-- CreateIndex
CREATE INDEX "Contract_buildingId_idx" ON "Contract"("buildingId");

-- CreateIndex
CREATE INDEX "Ticket_buildingId_idx" ON "Ticket"("buildingId");

-- CreateIndex
CREATE INDEX "MaintenanceContract_buildingId_idx" ON "MaintenanceContract"("buildingId");

-- CreateIndex
CREATE INDEX "Document_buildingId_idx" ON "Document"("buildingId");

-- CreateIndex
CREATE INDEX "Appointment_buildingId_idx" ON "Appointment"("buildingId");

-- CreateIndex
CREATE INDEX "ExpenseRule_buildingId_idx" ON "ExpenseRule"("buildingId");

-- CreateIndex
CREATE INDEX "Insurance_buildingId_idx" ON "Insurance"("buildingId");

-- CreateIndex
CREATE INDEX "UnitMeasure_buildingId_idx" ON "UnitMeasure"("buildingId");

-- AddForeignKey
ALTER TABLE "Note" ADD CONSTRAINT "Note_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceContract" ADD CONSTRAINT "MaintenanceContract_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRule" ADD CONSTRAINT "ExpenseRule_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Insurance" ADD CONSTRAINT "Insurance_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitMeasure" ADD CONSTRAINT "UnitMeasure_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

