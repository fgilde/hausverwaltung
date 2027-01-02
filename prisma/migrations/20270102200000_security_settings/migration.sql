-- Einstellungen zur Sicherheit: Wartezeit und Sperre bei Fehlversuchen, Sitzungsdauer, Passwortlänge (#270)
ALTER TABLE "Tenant" ADD COLUMN "loginFreeAttempts" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN "loginWaitSeconds" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "loginWaitMaxMinutes" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "loginLockAfter" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "sessionMaxDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "passwordMinLength" INTEGER NOT NULL DEFAULT 10;

ALTER TABLE "User" ADD COLUMN "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lockedAt" TIMESTAMP(3);
