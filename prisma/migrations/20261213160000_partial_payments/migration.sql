-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "partialArrearsFirst" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "partialAuto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partialNkFirst" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "partialOverpayToNk" BOOLEAN NOT NULL DEFAULT true;
