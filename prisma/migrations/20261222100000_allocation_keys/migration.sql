ALTER TYPE "AllocationMethodDb" ADD VALUE 'HEATING_AREA';
ALTER TYPE "AllocationMethodDb" ADD VALUE 'ROOMS';
ALTER TYPE "AllocationMethodDb" ADD VALUE 'KEY';

ALTER TABLE "Unit" ADD COLUMN     "heatingArea" DECIMAL(10,2);

ALTER TABLE "LeaseOccupancy" ADD COLUMN     "note" TEXT;

ALTER TABLE "CostEntry" ADD COLUMN     "key2Id" TEXT,
ADD COLUMN     "keyId" TEXT,
ADD COLUMN     "method2" "AllocationMethodDb",
ADD COLUMN     "share1Pct" INTEGER;

ALTER TABLE "ExpenseRule" ADD COLUMN     "key2Id" TEXT,
ADD COLUMN     "keyFromAccount" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "keyId" TEXT,
ADD COLUMN     "method2" "AllocationMethodDb",
ADD COLUMN     "share1Pct" INTEGER;

ALTER TABLE "CostAccount" ADD COLUMN     "method2" "AllocationMethodDb",
ADD COLUMN     "share1Pct" INTEGER;

CREATE TABLE "AllocationKey" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unitLabel" TEXT,
    "decimals" INTEGER NOT NULL DEFAULT 2,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AllocationKey_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AllocationKeyValue" (
    "id" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "value" DECIMAL(14,3) NOT NULL,
    "note" TEXT,

    CONSTRAINT "AllocationKeyValue_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PropertyKeySetting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "choice" TEXT NOT NULL,
    "method" "AllocationMethodDb" NOT NULL,
    "keyId" TEXT,
    "method2" "AllocationMethodDb",
    "key2Id" TEXT,
    "share1Pct" INTEGER,

    CONSTRAINT "PropertyKeySetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CostTypeSetting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" "CostType" NOT NULL,
    "number" INTEGER,
    "umlagefaehig" BOOLEAN,
    "method" "AllocationMethodDb",
    "method2" "AllocationMethodDb",
    "share1Pct" INTEGER,

    CONSTRAINT "CostTypeSetting_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AllocationKey_tenantId_idx" ON "AllocationKey"("tenantId");

CREATE UNIQUE INDEX "AllocationKey_propertyId_name_key" ON "AllocationKey"("propertyId", "name");

CREATE UNIQUE INDEX "AllocationKeyValue_keyId_unitId_validFrom_key" ON "AllocationKeyValue"("keyId", "unitId", "validFrom");

CREATE INDEX "PropertyKeySetting_tenantId_idx" ON "PropertyKeySetting"("tenantId");

CREATE UNIQUE INDEX "PropertyKeySetting_propertyId_choice_key" ON "PropertyKeySetting"("propertyId", "choice");

CREATE UNIQUE INDEX "CostTypeSetting_tenantId_type_key" ON "CostTypeSetting"("tenantId", "type");

ALTER TABLE "AllocationKey" ADD CONSTRAINT "AllocationKey_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AllocationKeyValue" ADD CONSTRAINT "AllocationKeyValue_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "AllocationKey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AllocationKeyValue" ADD CONSTRAINT "AllocationKeyValue_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PropertyKeySetting" ADD CONSTRAINT "PropertyKeySetting_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PropertyKeySetting" ADD CONSTRAINT "PropertyKeySetting_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "AllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PropertyKeySetting" ADD CONSTRAINT "PropertyKeySetting_key2Id_fkey" FOREIGN KEY ("key2Id") REFERENCES "AllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "AllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_key2Id_fkey" FOREIGN KEY ("key2Id") REFERENCES "AllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ExpenseRule" ADD CONSTRAINT "ExpenseRule_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "AllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ExpenseRule" ADD CONSTRAINT "ExpenseRule_key2Id_fkey" FOREIGN KEY ("key2Id") REFERENCES "AllocationKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
