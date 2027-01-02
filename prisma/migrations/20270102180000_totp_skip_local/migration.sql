-- Zwei-Faktor-Anmeldung im lokalen Netz nicht verlangen (#270)
ALTER TABLE "Tenant" ADD COLUMN "totpSkipLocal" BOOLEAN NOT NULL DEFAULT false;
