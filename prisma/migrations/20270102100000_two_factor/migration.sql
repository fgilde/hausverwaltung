-- Zwei-Faktor-Anmeldung per Authenticator-App (TOTP, #270)
ALTER TABLE "User" ADD COLUMN "totpSecretEnc" TEXT,
ADD COLUMN "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN "totpLastStep" INTEGER,
ADD COLUMN "totpRecovery" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "Tenant" ADD COLUMN "totpRoles" "UserRole"[] DEFAULT ARRAY[]::"UserRole"[];
