-- Zu-/Abschläge je Mietspiegel entfallen: es bleibt der eine Zu-/Abschlag in % je Einheit.
-- Bereits gewählte Prozent-Merkmale werden in "rentIndexAdjust" übernommen (Summe), €/m²-Merkmale entfallen.
UPDATE "Unit" u
SET "rentIndexAdjust" = COALESCE(u."rentIndexAdjust", 0) + s.pct
FROM (
  SELECT u2.id, SUM((e.value #>> '{}')::numeric) AS pct
  FROM "Unit" u2
  CROSS JOIN LATERAL jsonb_each(u2."rentIndexModifiers") e
  WHERE jsonb_typeof(e.value) = 'number'
    AND EXISTS (SELECT 1 FROM "RentIndexModifier" m WHERE m.label = e.key AND m.kind = 'PROZENT')
  GROUP BY u2.id
) s
WHERE u.id = s.id AND s.pct <> 0;

-- DropForeignKey
ALTER TABLE "RentIndexModifier" DROP CONSTRAINT "RentIndexModifier_rentIndexId_fkey";

-- AlterTable
ALTER TABLE "Unit" DROP COLUMN "rentIndexModifiers";

-- DropTable
DROP TABLE "RentIndexModifier";
