BEGIN;

ALTER TABLE "WegOwnerObligation" ADD COLUMN "tenantId" TEXT;

UPDATE "WegOwnerObligation" AS obligation
SET "tenantId" = property."tenantId"
FROM "Property" AS property
WHERE property."id" = obligation."propertyId";

ALTER TABLE "WegOwnerObligation" ALTER COLUMN "tenantId" SET NOT NULL;

CREATE INDEX "WegOwnerObligation_tenantId_idx" ON "WegOwnerObligation"("tenantId");

COMMIT;
