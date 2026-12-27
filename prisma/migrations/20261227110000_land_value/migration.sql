-- AlterTable
ALTER TABLE "LandParcel" ADD COLUMN     "landValue" DECIMAL(10,2),
ADD COLUMN     "landValueDate" TIMESTAMP(3),
ADD COLUMN     "landValueZone" TEXT;

