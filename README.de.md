# HaVeWa — Hausverwaltung

_🇬🇧 [English](README.md) · 🇩🇪 Deutsch_

📖 **[Dokumentation & Hilfe](https://fgilde.github.io/hausverwaltung/docs/)** · 🌐 **[Website](https://fgilde.github.io/hausverwaltung/)**

Vollständige Immobilienverwaltungssoftware für **Miet- und WEG-Verwaltung**.
Mandantenfähig, rollenbasiert, zweisprachig (DE/EN).

## Funktionsumfang

Objekte/Einheiten/Personen · Zähler (Übersicht je Objekt, Haupt-/Allgemeinzähler, Einbauort, Eichfrist,
Ablesegrund, CSV-Import, Verbrauch nach Zwischenablesung bei Mieterwechsel) · Mietverwaltung (Verträge,
Staffel-/Indexmiete, Mieterhöhung mit Zustimmung nach § 558 BGB, Kaution) · Volltextsuche in Dokumenten · Finanzen (Sollstellung, Zahlungen, offene Posten, SEPA-Mandate,
Mahnwesen, objektübergreifendes Mahn-Dashboard) · Betriebskostenabrechnung
(BetrKV, Verteilerschlüssel-Engine) · WEG (MEA, Wirtschaftsplan, Hausgeld,
Jahresabrechnung, Rücklagen, Vermögensbericht) · Eigentümerversammlung (Agenda,
Abstimmung, Beschlusssammlung §24) · Dokumente (GoBD, E-Rechnung, Texterkennung für Scans) · Instandhaltung
(Tickets mit Workflow/Zeiterfassung, Handwerker, Wartung) · Verwalterhonorar ·
Kautionskonten · Vorlagen/Serienbriefe · benutzerdefinierte Felder · Report-Manager ·
Versicherungen · Grundsteuer · Zensus · Mieter-/Eigentümer-Portale ·
camt.053-Import + DATEV-/SEPA-Export · Datenübernahme aus anderen Systemen (Domus 1000, Excel, CSV, Zensus-Export) · Kalender · E-Mail (Ein-/Ausgang) · Briefe (DIN 5008, Versand per Pingen oder Deutsche Post) · Dashboard ·
**REST-API + MCP-Server für KI-Agenten** (Token je Benutzer).

## Tech-Stack

Next.js 16 (App Router) · TypeScript · PostgreSQL · Prisma · shadcn/ui + Tailwind ·
next-intl · Auth.js · OpenAPI 3.1 + Scalar · Vitest.

## Lokale Entwicklung

Voraussetzungen: Node 20+, Docker (für Postgres).

```bash
npm install
cp .env.example .env        # DATABASE_URL zeigt auf localhost:5432
npm run db:up               # Postgres via docker-compose.yml
npm run db:migrate          # Migrationen anwenden
npm run dev                 # http://localhost:3000
```

Dev-Server von einem anderen Rechner aus öffnen (Server, VM, Handy)? Dessen Hostnamen oder IPs in
`.env` unter `ALLOWED_DEV_ORIGINS` eintragen (kommagetrennt), sonst blockiert Next.js die
Dev-Ressourcen und die Seite reagiert nicht.

## Ersteinrichtung — mit oder ohne Demo-Daten

Nach `db:migrate` ist die Datenbank leer (keine Benutzer). Beim ersten Aufruf
erscheint automatisch ein **Setup-Assistent** (`/setup`), der den ersten Mandanten
und den Administrator anlegt (inkl. optionaler Theme-Farbe). Danach ist der
Assistent gesperrt.

- **Ohne Demo-Daten (Produktion):** nur `db:migrate`, dann Setup-Assistent durchlaufen.
- **Mit Demo-Daten (zum Ausprobieren):** zusätzlich `npm run db:seed` —
  legt einen Muster-Mandanten samt Objekten und drei Demo-Logins an:

| Rolle | E-Mail | Passwort | Bereich |
|---|---|---|---|
| Administrator | `admin@havewa.app` | `admin` | Verwalter-App (Vollzugriff) |
| Mieter | `mieter@havewa.app` | `mieter` | Mieter-Portal (`/portal`) |
| Eigentümer | `eigentuemer@havewa.app` | `eigentuemer` | Eigentümer-Portal (`/portal`) |

Weitere Zugänge legt der Administrator unter **Einstellungen → Benutzer** an.

> Im Docker-Betrieb lässt sich der Wizard überspringen und Mandant + Admin (oder
> Demo-Daten) per Umgebungsvariablen vorbelegen — siehe [Optionaler Bootstrap beim
> ersten Start](#optionaler-bootstrap-beim-ersten-start-alles-optional).

## Konfiguration (KI, E-Mail, Branding)

**Einstellungen** ist in Tabs gegliedert (Allgemein · KI & API · E-Mail · Benutzer ·
Erweitert), pro Mandant, nur Administrator:

- **KI-Assistent** — Anbieter wählbar: **Anthropic (Claude)** oder ein beliebiger
  **OpenAI-kompatibler** Endpunkt (OpenAI, OpenRouter, Groq, Ollama …) via Base-URL +
  Modell. Ohne Schlüssel liefert der Assistent eine regelbasierte Zusammenfassung.
- **E-Mail** — SMTP-Postausgang; ohne SMTP wird nur lokal geführt.
- **Branding** — Mandantenname, Theme-Farbe und Logo.

Alternativ greifen die Adapter auf `ANTHROPIC_API_KEY`, `SMTP_HOST` etc. aus der
Umgebung zurück.

## API & MCP (für Integrationen und KI-Agenten)

Jeder Benutzer erzeugt persönliche **API-Tokens** unter **Einstellungen → KI & API**
(ein Admin kann auch Token für andere Benutzer ausstellen). Authentifizierung per
`Authorization: Bearer <token>`.

- **REST-API** unter `/api/v1` — Lesen + Schreiben über alle Module (Objekte,
  Einheiten, Verträge, Finanzen, Versammlungen, Beschlüsse, Dokumente, WEG-Pläne,
  Versicherung, Grundsteuer …). Jede Tabelle lässt sich auflisten und lesen
  (`/records/{entity}`, mit Filtern, Suche, Sortierung und Seiten); Operationen decken
  ab, was die Oberfläche über einfache Datensätze hinaus kann (Umsätze prüfen,
  Abrechnung festschreiben, Mieterwechsel, Briefe, E-Mails, Einstellungen …),
  `/files/{name}` liefert PDFs und Exporte. Unbekannte Felder und Parameter werden abgelehnt.
  Interaktive Referenz (Scalar) unter `/api-reference`, OpenAPI-Spec unter
  `/api/v1/openapi.json`.
- **MCP-Server** (Model Context Protocol) unter `/api/mcp` — Claude Desktop, ChatGPT
  oder beliebigen MCP-Client verbinden, damit eine KI den Bestand **lesen und
  verwalten** kann. Die genauen URLs und eine fertige Client-Konfiguration zum
  Kopieren stehen unter **Einstellungen → KI & API**.

Token werden gehasht gespeichert (nur ein `hvw_…`-Präfix bleibt sichtbar); Schreiben
erfordert eine Schreibrolle, Konfigurations-Operationen einen Admin. Aller Zugriff
ist auf den Mandanten des Tokens beschränkt.

## Scripts

| Script | Zweck |
|---|---|
| `npm run dev` | Dev-Server |
| `npm run build` / `npm start` | Produktions-Build / -Start |
| `npm test` | Vitest (Engine, Abrechnung, Validierung …) |
| `npm run db:up` | Postgres-Container (lokal) |
| `npm run db:migrate` | Prisma-Migration (dev) |
| `npm run db:seed` | Demo-Daten (optional) |
| `npm run db:studio` | Prisma Studio |

## Deployment (VPS + Docker)

Ein Server mit Docker: Caddy (automatisches HTTPS) + App + Postgres per Compose.
Voraussetzung: Domain mit DNS-A-Record auf den Server, Ports **80 + 443** offen.

```bash
git clone https://github.com/fgilde/hausverwaltung.git && cd hausverwaltung
cp .env.prod.example .env    # DB_PASSWORD, AUTH_SECRET (openssl rand -base64 32), DOMAIN
docker compose -f docker-compose.prod.yml up -d --build
```

Migrationen laufen beim Container-Start automatisch. Persistenz über die Volumes
`havewa-db`, `havewa-storage` (Dokumente/Logo) und `caddy-data` (Zertifikate).
Erste Einrichtung anschließend über den Setup-Assistenten unter `https://<DOMAIN>/setup`.

#### Optionaler Bootstrap beim ersten Start (alles optional)

Wird einmalig beim Container-Start ausgeführt, solange das System noch leer ist:

| Variable | Wirkung |
|---|---|
| `SEED_DEMO=true` | Demo-Datensatz einspielen (Admin `admin@havewa.app` / `admin`). `ADMIN_*`/`TENANT_NAME` werden ignoriert. |
| `ADMIN_EMAIL` + `ADMIN_PASSWORD` | Mandant + Admin direkt anlegen — **der Wizard entfällt**. |
| `ADMIN_NAME` | Anzeigename des Admins (Standard `Admin`). |
| `TENANT_NAME` | Mandantenname (Standard `HaVeWa`). |

Ist nichts gesetzt, erscheint beim ersten Login der Setup-Assistent (wie bisher).

#### Single Sign-On (OIDC, optional)

`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` (optional `OIDC_NAME`) setzen,
um SSO über einen Identity-Provider (Authentik, Keycloak, …) zu aktivieren. Im
Login erscheint dann ein „Mit &lt;Name&gt; anmelden"-Button. Aus Sicherheitsgründen
melden sich **nur bereits angelegte Benutzer** an (Abgleich per E-Mail) — Rolle und
Mandant stammen aus dem vorhandenen Benutzer, kein Auto-Provisioning. Redirect-URI
beim IdP: `https://<DOMAIN>/api/auth/callback/oidc`.

`AUTH_PASSWORD_LOGIN=false` schaltet die Anmeldung per E-Mail/Passwort ab, dann bleibt nur
SSO (ohne OIDC wirkungslos, sonst käme niemand hinein; Mieter im Portal brauchen dann auch
einen Zugang beim IdP). `OIDC_AUTO_LOGIN=true` leitet die Login-Seite sofort zum Identity
Provider weiter; `/login?local=1` zeigt die normale Seite, z. B. für einen lokalen Admin.

Single Logout: Abmelden in HaVeWa beendet auch die Sitzung beim Identity Provider (über dessen
`end_session_endpoint`). Als Post-Logout-Redirect-URI `https://<DOMAIN>/<sprache>/login` eintragen
(z. B. `/de/login`). Umgekehrt beim IdP `https://<DOMAIN>/api/auth/backchannel-logout` als
Back-Channel-Logout-URL eintragen; eine Abmeldung dort beendet die HaVeWa-Sitzung beim nächsten Seitenaufruf.

#### Texterkennung (OCR, optional)

Das Image enthält `ocrmypdf` mit Tesseract (Deutsch/Englisch, rund 190 MB). Gescannte PDFs werden
beim Hochladen im Hintergrund erkannt und bekommen einen Textlayer; vorhandene Dokumente über den
Button in der Dokumentenliste oder per API (`ocr_document`). Einstellungen → Erweitert: Sprachen,
automatisch beim Upload, oder ein externer OCR-Dienst (z. B. Stirling-PDF), der Vorrang hat. Ohne OCR
bauen: `docker build --build-arg OCR=false .`; dann optional `HAVEWA_OCR_URL` setzen.

#### Bank-Sync via Open Banking (optional)

Unter **Finanzen → Bank-Sync** hinterlegt ein Admin eigene **Enable-Banking**-Zugangsdaten
(Application ID + Private Key, verschlüsselt gespeichert) — jede Self-Hosting-Instanz
bringt ihre eigene App mit. Bank per Consent verbinden, dann synchronisieren: Umsätze
werden als Zahlungen gebucht und Eingänge automatisch offenen Posten zugeordnet.
Redirect-URL für Enable Banking: `https://<DOMAIN>/api/banking/callback`. Ohne Connector
funktioniert weiterhin der `camt.053`-Import offline. Siehe
[Doku](https://fgilde.github.io/hausverwaltung/docs/).

#### Mehrere Mandanten (optional)

Eine Instanz kann mehrere datengetrennte Mandanten verwalten. Der erste Admin ist
**Instanz-Admin** und bekommt eine **Mandanten**-Seite: Mandanten anlegen (je eigener
erster Admin), wechseln und verwalten. Bestehende Installationen befördern beim
nächsten Start automatisch ihren ältesten Admin. Alternativ eine Instanz pro Firma.

**Vorgebautes Image (schneller):** jeder Push auf `main` baut per GitHub Actions ein
Image nach `ghcr.io/fgilde/hausverwaltung:latest`. Jedes Image trägt zusätzlich seine
Version als Tag: `0.4.0.92` (Version aus `package.json` + Build-Nummer, wie in der App
angezeigt), `0.4.0`, `0.4` und `sha-<commit>`, so lässt sich eine Version fest pinnen.
Deploy ohne Bauen auf dem Server via `docker-compose.registry.yml`:

```bash
docker compose -f docker-compose.registry.yml pull
docker compose -f docker-compose.registry.yml up -d
```

## Heimserver-Installation (Unraid · Umbrel · Proxmox)

Die Pakete liegen dort, wo der jeweilige Store sie sucht: [`templates/havewa.xml`](templates/havewa.xml)
und `ca_profile.xml` für Unraid, [`fgilde-havewa/`](fgilde-havewa/) neben `umbrel-app-store.yml` für
Umbrel, [`store/casaos/`](store/casaos/) und [`store/cosmos/`](store/cosmos/) für CasaOS und Cosmos,
[`deploy/proxmox/`](deploy/proxmox/) für Proxmox VE. Alle nutzen das vorgebaute Image
`ghcr.io/fgilde/hausverwaltung:latest`.

### Unraid

1. **Docker → Add Container → Template**, Vorlage laden von
   `https://raw.githubusercontent.com/fgilde/hausverwaltung/main/templates/havewa.xml`
   (oder Datei nach `/boot/config/plugins/dockerMan/templates-user/` kopieren).
2. **PostgreSQL 16** aus den Community Applications installieren (`POSTGRES_USER=havewa`,
   `POSTGRES_DB=havewa`, Passwort setzen).
3. In der HaVeWa-Vorlage `DATABASE_URL` auf diese DB setzen, `AUTH_SECRET` erzeugen
   (`openssl rand -base64 32`), optional `SEED_DEMO=true`. Starten — WebUI auf Port `3000`.

### Umbrel

In Umbrel unter *App Store → ⋯ → Community app stores* den Store
`https://github.com/fgilde/hausverwaltung` hinzufügen und HaVeWa installieren. Das
Wurzelverzeichnis ist der Store: `umbrel-app-store.yml` benennt ihn,
[`fgilde-havewa/`](fgilde-havewa/) ist die App. Postgres, Secrets und Storage werden automatisch verdrahtet;
beim ersten Start kommen Demo-Daten (abschaltbar, indem `SEED_DEMO` in der Compose
entfernt wird).

### CasaOS

*App Store → Add source* mit
`https://github.com/fgilde/hausverwaltung/releases/download/store/casaos-appstore.zip`. Das Archiv
wird bei jedem Push aus [`store/casaos/`](store/casaos/) neu gebaut. Die App bringt ihre eigene
Postgres mit. `AUTH_SECRET` leer lassen, dann erzeugt der Container beim ersten Start ein
zufälliges (im Storage-Verzeichnis abgelegt), oder einen eigenen Wert setzen. Installationen mit dem
Wert aus einem älteren Paket sollten einen neuen setzen: der war öffentlich.

### Cosmos

[`store/cosmos/servapps/HaVeWa/`](store/cosmos/servapps/HaVeWa/) ist eine ServApp mit eigener
Postgres. Ihr Installationsformular fragt das Session-Secret ab und erzeugt das Datenbank-Passwort —
beides kommt also nicht aus einer öffentlichen Datei.

### Proxmox VE

Auf dem **PVE-Host** als root ausführen — legt einen unprivilegierten Debian-LXC mit
PostgreSQL und Node an, baut HaVeWa aus demselben Stand wie das aktuelle Docker-Image (gleiche Version, z. B. 0.4.0.93) und hinterlässt einen
systemd-Dienst:

```bash
bash -c "$(wget -qO- https://raw.githubusercontent.com/fgilde/hausverwaltung/main/deploy/proxmox/havewa.sh)"
```

Anpassbar per Env (`CTID`, `RAM_MB`, `CORES`, `DISK_GB`, `BRIDGE`, `STORAGE`, `PORT`).
Gibt am Ende die Container-URL aus; Update, indem man das Skript im Container erneut
laufen lässt: `pct exec <ctid> -- bash -c "$(wget -qO- .../deploy/proxmox/install.sh)"`.

**Bewusst ohne Docker.** In einem unprivilegierten Container startet auf aktuellem
Proxmox überhaupt kein Docker-Container — runc schreibt
`net.ipv4.ip_unprivileged_port_start`, und `/proc/sys` ist dort read-only —, und ein
privilegierter Container erkauft das mit root auf dem Host.
[`install.sh`](deploy/proxmox/install.sh) ist die Hälfte, die drinnen läuft, und
funktioniert auf jeder Debian-Maschine; Datenbank, Passwort und hochgeladene Dokumente
überleben ein Update.

## Backup & Wiederherstellung

[`deploy/backup.sh`](deploy/backup.sh) sichert alles, was eine Neuinstallation braucht, in einem
Archiv: die Datenbank (`pg_dump`), jede Tabelle als CSV (lesbar ohne HaVeWa), die hochgeladenen
Dokumente und die Konfiguration samt `AUTH_SECRET` — ohne den lassen sich gespeicherte SMTP-,
IMAP-, Banking- und KI-Zugangsdaten nicht mehr entschlüsseln. Ein Manifest hält Zeitpunkt,
App-Version und letzte Migration fest, `SHA256SUMS` deckt jede Datei ab. Jeder Lauf spielt den
Dump probeweise in eine Wegwerf-Datenbank ein und vergleicht Zeilenzahlen und Dokumentdateien —
ein Backup, das sich nicht wiederherstellen lässt, fällt sofort auf.

```bash
deploy/backup.sh                       # sichern + Test-Restore (Docker: dort ausführen, wo die Compose-Dateien liegen)
deploy/backup.sh verify DATEI          # Archiv erneut prüfen
deploy/backup.sh restore DATEI         # zurückspielen; vorher automatisch Sicherheits-Backup
deploy/backup.sh restore DATEI --with-config   # Proxmox/Debian: auch /etc/havewa.env zurückholen
```

Funktioniert mit den Docker-Setups (Container `havewa-app`/`havewa-db`, andere Namen über
`HAVEWA_APP_CONTAINER`/`HAVEWA_DB_CONTAINER`) und der Proxmox/Debian-Installation; die bekommt
einen täglichen systemd-Timer (`havewa-backup.timer`, 03:15, Archive in `/var/lib/havewa/backups`).
Docker: per Cron einplanen, z. B. `15 3 * * * cd /opt/havewa && bash deploy/backup.sh`.
`HAVEWA_BACKUP_PASSWORD` verschlüsselt das Archiv (AES-256), `HAVEWA_BACKUP_KEEP` (14) legt fest,
wie viele bleiben, `HAVEWA_BACKUP_DIR` wohin. Archive vom Rechner wegkopieren (NAS, Proxmox Backup
Server, restic …): ein Backup auf derselben Platte ist kein Backup.

## Bekannte Vereinfachungen

`ponytail:`-Kommentare im Code: Verbrauchsumlage ohne Zählerstände fällt auf Fläche zurück,
Haupt-/Allgemeinzähler werden erfasst, fließen aber nicht in die Abrechnung ein (kein Abgleich mit den
Einheitenzählern) · DATEV-Export ist vereinfachtes CSV · das
zeitabhängige Flächenmodell (`docs/flaechenmodell.md`) ist als Entwurf spezifiziert,
aber noch nicht implementiert.

## Lizenz

HaVeWa ist **dual-lizenziert**: die Open-Source-Lizenz **GNU AGPLv3** (siehe
[`LICENSE`](./LICENSE)) oder eine **kommerzielle Lizenz** für geschlossene/proprietäre
Nutzung. Details und Kontakt in [`LICENSING.md`](./LICENSING.md).

Copyright © 2026 Florian Gilde.
