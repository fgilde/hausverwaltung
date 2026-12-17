-- Kontakt-E-Mail der Verwaltung auf Briefen und Dokumenten (statt der SMTP-Absenderadresse)
ALTER TABLE "Tenant" ADD COLUMN "email" TEXT;
