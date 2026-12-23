-- Aufteilung einer wiederkehrenden Ausgabe auf mehrere Konten
CREATE TABLE "ExpenseRulePart" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "costType" "CostType" NOT NULL,
    "accountId" TEXT,
    "unitId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "ExpenseRulePart_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ExpenseRulePart_ruleId_idx" ON "ExpenseRulePart"("ruleId");
ALTER TABLE "ExpenseRulePart" ADD CONSTRAINT "ExpenseRulePart_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "ExpenseRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExpenseRulePart" ADD CONSTRAINT "ExpenseRulePart_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "CostAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ExpenseRulePart" ADD CONSTRAINT "ExpenseRulePart_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Eine aufgeteilte Buchung kann mehrere Maßnahmen betreffen
DROP INDEX "MeasureCost_paymentId_key";
CREATE INDEX "MeasureCost_paymentId_idx" ON "MeasureCost"("paymentId");
