CREATE TYPE "WegOwnerObligationType" AS ENUM ('UMLAGEN', 'RUECKLAGE');

CREATE TABLE "WegOwnerObligation" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "unitLabel" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "type" "WegOwnerObligationType" NOT NULL,
    "period" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WegOwnerObligation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WegOwnerObligation_positive_amount" CHECK ("amount" > 0),
    CONSTRAINT "WegOwnerObligation_first_of_month" CHECK (EXTRACT(DAY FROM "period") = 1)
);

CREATE UNIQUE INDEX "WegOwnerObligation_period_unit_person_type_key"
ON "WegOwnerObligation"("propertyId", "period", "unitId", "personId", "type");

ALTER TABLE "WegOwnerObligation" ADD CONSTRAINT "WegOwnerObligation_propertyId_fkey"
FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
