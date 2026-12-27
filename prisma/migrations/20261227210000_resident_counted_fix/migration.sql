-- Der Auszug wurde bis 0.5.1 oft nicht mitgezählt: ohne Personenstand am Tag danach gilt der Mitbewohner nicht als
-- mitgezählt, sonst würde Löschen oder Ändern den Personenstand nach dem Auszug erhöhen.
UPDATE "LeaseResident" r SET "counted" = false
WHERE r."counted" AND r."moveOut" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "LeaseOccupancy" o WHERE o."leaseId" = r."leaseId" AND o."validFrom" = r."moveOut" + INTERVAL '1 day');
