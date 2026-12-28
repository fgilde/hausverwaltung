-- Kontoinhaber und Objektzuordnung der Konten (#322)
-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "holder" TEXT;

-- CreateTable
CREATE TABLE "_AccountProperties" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_AccountProperties_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "_AccountProperties_B_index" ON "_AccountProperties"("B");

-- AddForeignKey
ALTER TABLE "_AccountProperties" ADD CONSTRAINT "_AccountProperties_A_fkey" FOREIGN KEY ("A") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_AccountProperties" ADD CONSTRAINT "_AccountProperties_B_fkey" FOREIGN KEY ("B") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

