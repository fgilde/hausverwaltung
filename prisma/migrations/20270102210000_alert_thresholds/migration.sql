-- Warnschwellen für viele Abrufe je Mandant
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "alertDocuments" INTEGER NOT NULL DEFAULT 200,
ADD COLUMN IF NOT EXISTS "alertExports" INTEGER NOT NULL DEFAULT 15;
