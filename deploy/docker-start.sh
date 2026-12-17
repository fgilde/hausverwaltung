#!/bin/sh
# Container-Start: AUTH_SECRET sicherstellen, Migrationen, optionaler Bootstrap, Server.
set -e

# Ohne gesetztes AUTH_SECRET (z. B. CasaOS-Vorlage) einmalig ein zufälliges erzeugen und im
# Storage-Volume ablegen, damit es Neustarts und Updates übersteht. Es signiert die Sitzungen und
# verschlüsselt gespeicherte Zugangsdaten, darf sich also nicht bei jedem Start ändern.
if [ -z "$AUTH_SECRET" ]; then
  f=storage/.auth_secret
  if [ ! -s "$f" ]; then
    umask 077
    openssl rand -base64 32 > "$f"
    echo "AUTH_SECRET war nicht gesetzt: neues Secret in $f erzeugt."
  fi
  AUTH_SECRET="$(cat "$f")"
  export AUTH_SECRET
fi

# Werte, die öffentlich in Vorlagen dieses Repos standen. Bestehende Installationen laufen weiter
# (ein Wechsel beendet alle Sitzungen und macht gespeicherte SMTP-/IMAP-/Bank-/KI-Zugangsdaten
# unlesbar), sollen aber laut darauf hingewiesen werden.
case "$AUTH_SECRET" in
  ezn9ife4ho05wehv7ljwwbd3pg59tx4p|havewa-dev-secret-change-me)
    echo "WARNUNG: AUTH_SECRET ist ein öffentlich bekannter Wert. Jeder kann damit Sitzungen" >&2
    echo "         fälschen. Neuen Wert setzen (openssl rand -base64 32) oder leer lassen, dann" >&2
    echo "         erzeugt der Container einen. Gespeicherte Zugangsdaten danach neu eingeben." >&2
    ;;
esac

npx prisma migrate deploy
npx tsx prisma/bootstrap.ts
exec npm start
