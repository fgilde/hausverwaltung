-- Zählerstände mit 4 Nachkommastellen (#319)
ALTER TABLE "MeterReading" ALTER COLUMN "value" SET DATA TYPE DECIMAL(13,4);
