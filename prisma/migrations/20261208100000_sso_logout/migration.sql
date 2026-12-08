-- AlterTable
ALTER TABLE "User" ADD COLUMN     "sessionsRevokedAt" TIMESTAMP(3),
ADD COLUMN     "ssoSid" TEXT,
ADD COLUMN     "ssoSub" TEXT;

