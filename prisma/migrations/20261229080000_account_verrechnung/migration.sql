-- Verrechnungskonto für Überzahlungen und Rückzahlungen (#308)
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'VERRECHNUNG';
