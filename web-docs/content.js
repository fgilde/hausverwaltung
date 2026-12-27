// Doku-Inhalte DE/EN. window.DOCS[sectionId] = { de: "<html>", en: "<html>" }
window.DOCS = {

overview: {
  de: `
    <h1>HaVeWa — Dokumentation</h1>
    <p class="lead">HaVeWa ist eine vollständige Immobilienverwaltung für <strong>Miet- und WEG-Verwaltung</strong> in einem System — mehrsprachig (DE/EN), mandantenfähig, mit REST-API und MCP-Server für KI-Agenten.</p>
    <p>Diese Doku führt durch alle Bereiche: Objekte und Einheiten anlegen, Mieter und Verträge verwalten, Betriebskosten und WEG abrechnen, Dokumente und Instandhaltung, Portale für Mieter und Eigentümer sowie Betrieb und Installation.</p>
    <h3>Für wen?</h3>
    <ul>
      <li><strong>Verwalter/Buchhaltung</strong> — die volle Verwalter-App.</li>
      <li><strong>Mieter/Eigentümer</strong> — ein schlankes Self-Service-Portal.</li>
      <li><strong>Entwickler/KI</strong> — REST-API + MCP zum Lesen und Verwalten des Bestands.</li>
    </ul>
    <p>Das <strong>Info-Panel</strong> (das <em>i</em>-Symbol oben rechts) zeigt Version und Build, den aktuellen Mandanten sowie Links zu Dokumentation, Webseite und Fehlermeldung — HaVeWa ist aktuell in der <strong>Beta-Phase</strong>.</p>
    <div class="tip">Neu hier? Weiter mit <a href="#start">Erste Schritte</a> und den <a href="#concepts">Grundbegriffen</a>.</div>`,
  en: `
    <h1>HaVeWa — Documentation</h1>
    <p class="lead">HaVeWa is a complete property-management system for <strong>rental and HOA (WEG)</strong> administration — bilingual (DE/EN), multi-tenant, with a REST API and MCP server for AI agents.</p>
    <p>This guide covers every area: creating properties and units, managing tenants and leases, service-charge and HOA statements, documents and maintenance, tenant/owner portals, plus hosting and installation.</p>
    <h3>Who is it for?</h3>
    <ul>
      <li><strong>Managers/accounting</strong> — the full manager app.</li>
      <li><strong>Tenants/owners</strong> — a lightweight self-service portal.</li>
      <li><strong>Developers/AI</strong> — REST API + MCP to read and manage the portfolio.</li>
    </ul>
    <p>The <strong>info panel</strong> (the <em>i</em> icon top right) shows the version and build, the current tenant, and links to the documentation, website and issue tracker — HaVeWa is currently in <strong>beta</strong>.</p>
    <div class="tip">New here? Continue with <a href="#start">Getting started</a> and the <a href="#concepts">Core concepts</a>.</div>`
},

start: {
  de: `
    <h2>Erste Schritte</h2>
    <p>Am einfachsten läuft HaVeWa als Docker-Container mit einer PostgreSQL-Datenbank. Beim ersten Start passiert eines von dreien:</p>
    <ol>
      <li><strong>Demo-Daten</strong> (<code>SEED_DEMO=true</code>): ein Beispiel-Mandant wird angelegt. Login <code>admin@havewa.app</code> / <code>admin</code>.</li>
      <li><strong>Direkt-Einrichtung</strong> (<code>ADMIN_EMAIL</code> + <code>ADMIN_PASSWORD</code>): Mandant + Admin werden angelegt, der Wizard entfällt.</li>
      <li><strong>Wizard</strong> (nichts gesetzt): beim ersten Login führt ein Assistent durch Mandant, Admin und Theme-Farbe.</li>
    </ol>
    <h3>Schnellstart (Docker Compose)</h3>
    <pre><code>git clone https://github.com/fgilde/hausverwaltung.git &amp;&amp; cd hausverwaltung
cp .env.prod.example .env   # DB_PASSWORD, AUTH_SECRET, DOMAIN setzen
docker compose -f docker-compose.prod.yml up -d --build</code></pre>
    <p>Danach die Ersteinrichtung unter <code>https://&lt;DOMAIN&gt;/setup</code> abschließen. Fertige Wege für Unraid, Umbrel und Proxmox stehen unter <a href="#deploy">Installation &amp; Hosting</a>.</p>
    <div class="tip">Zum Ausprobieren genügt lokal <code>SEED_DEMO=true</code> — dann sind Objekte, Verträge und ein Gewerbe-Flächenmodell schon befüllt.</div>`,
  en: `
    <h2>Getting started</h2>
    <p>The easiest way to run HaVeWa is as a Docker container with a PostgreSQL database. On first start one of three things happens:</p>
    <ol>
      <li><strong>Demo data</strong> (<code>SEED_DEMO=true</code>): a sample tenant is created. Login <code>admin@havewa.app</code> / <code>admin</code>.</li>
      <li><strong>Direct setup</strong> (<code>ADMIN_EMAIL</code> + <code>ADMIN_PASSWORD</code>): tenant + admin are created and the wizard is skipped.</li>
      <li><strong>Wizard</strong> (nothing set): on first login an assistant walks you through tenant, admin and theme colour.</li>
    </ol>
    <h3>Quick start (Docker Compose)</h3>
    <pre><code>git clone https://github.com/fgilde/hausverwaltung.git &amp;&amp; cd hausverwaltung
cp .env.prod.example .env   # set DB_PASSWORD, AUTH_SECRET, DOMAIN
docker compose -f docker-compose.prod.yml up -d --build</code></pre>
    <p>Then finish setup at <code>https://&lt;DOMAIN&gt;/setup</code>. Ready-made paths for Unraid, Umbrel and Proxmox are under <a href="#deploy">Install &amp; hosting</a>.</p>
    <div class="tip">To just try it out locally set <code>SEED_DEMO=true</code> — properties, leases and a commercial area model come pre-filled.</div>`
},

concepts: {
  de: `
    <h2>Grundbegriffe</h2>
    <table>
      <tr><th>Begriff</th><th>Bedeutung</th></tr>
      <tr><td>Mandant</td><td>Ein abgeschlossener Datenraum (z. B. eine Hausverwaltung). Alle Daten sind mandanten-getrennt.</td></tr>
      <tr><td>Objekt</td><td>Eine Liegenschaft (Adresse). Verwaltungsart <em>Miet</em> oder <em>WEG</em>.</td></tr>
      <tr><td>Gebäude / Einheit</td><td>Ein Objekt enthält Gebäude, ein Gebäude Einheiten (Wohnung, Gewerbe, Stellplatz …).</td></tr>
      <tr><td>Person</td><td>Kontakt im Adressbuch (Mieter, Eigentümer, Interessent, Handwerker …).</td></tr>
      <tr><td>Mietvertrag</td><td>Verknüpft Einheit ↔ Mieter, mit Kaltmiete, Nebenkosten-Vorauszahlung, Laufzeit.</td></tr>
      <tr><td>Sollstellung</td><td>Eine Forderung (z. B. Monatsmiete). Zahlungen werden dagegen verbucht.</td></tr>
      <tr><td>Verteilerschlüssel</td><td>Regel, wie Kosten umgelegt werden: Fläche, Einheiten, Personen, MEA, Verbrauch.</td></tr>
      <tr><td>MEA</td><td>Miteigentumsanteile (Tausendstel) — Basis der WEG-Umlage.</td></tr>
    </table>
    <h3>Rollen</h3>
    <p><strong>Administrator</strong> und <strong>Verwalter</strong> sehen die volle App, <strong>Buchhaltung</strong> die Finanzbereiche. <strong>Mieter</strong>, <strong>Eigentümer</strong> und <strong>Handwerker</strong> landen im Portal. Rollen werden unter <em>Einstellungen → Benutzer</em> vergeben. Bestehende Benutzer lassen sich dort auch nachträglich bearbeiten (Name, E-Mail, Rolle, verknüpfte Person).</p>
    <h3>Datumsformat</h3>
    <p>Unter <em>Einstellungen → Allgemein</em> lässt sich ein <strong>Datumsformat unabhängig von der UI-Sprache</strong> wählen (TT.MM.JJJJ, TT/MM/JJJJ, MM/TT/JJJJ oder ISO). „Automatisch" folgt der Sprache.</p>`,
  en: `
    <h2>Core concepts</h2>
    <table>
      <tr><th>Term</th><th>Meaning</th></tr>
      <tr><td>Tenant (Mandant)</td><td>An isolated data space (e.g. one property manager). All data is tenant-separated.</td></tr>
      <tr><td>Property</td><td>A real-estate object (address). Management type <em>rental</em> or <em>HOA</em>.</td></tr>
      <tr><td>Building / unit</td><td>A property holds buildings, a building holds units (flat, commercial, parking …).</td></tr>
      <tr><td>Person</td><td>Address-book contact (tenant, owner, prospect, contractor …).</td></tr>
      <tr><td>Lease</td><td>Links unit ↔ tenant, with base rent, service-charge prepayment, term.</td></tr>
      <tr><td>Charge</td><td>A receivable (e.g. monthly rent). Payments are booked against it.</td></tr>
      <tr><td>Distribution key</td><td>How costs are allocated: area, units, persons, co-ownership share, consumption.</td></tr>
      <tr><td>MEA</td><td>Co-ownership shares (per mille) — basis of HOA allocation.</td></tr>
    </table>
    <h3>Roles</h3>
    <p><strong>Administrator</strong> and <strong>Manager</strong> see the full app, <strong>Accounting</strong> the finance areas. <strong>Tenant</strong>, <strong>Owner</strong> and <strong>Contractor</strong> land in the portal. Roles are assigned under <em>Settings → Users</em>.</p>`
},

properties: {
  de: `
    <h2>Objekte &amp; Einheiten</h2>
    <p>Unter <em>Objekte</em> legst du Liegenschaften an (Name, Adresse, Typ, Verwaltungsart Miet/WEG). Auf der Objekt-Detailseite folgen <strong>Gebäude</strong> und darunter <strong>Einheiten</strong>.</p>
    <h3>Einheit</h3>
    <ul>
      <li>Bezeichnung, Typ (Wohnung, Gewerbe, Stellplatz, Keller, Sonstiges), Fläche (m²), Zimmer.</li>
      <li><strong>MEA</strong> (Tausendstel) für WEG-Objekte, auch mit Nachkommastellen (z. B. 53,9 oder 124,55; bis 4 Stellen). Gleiches gilt für die MEA-Sollsumme des Objekts und den Anteil eines Eigentümers an einer Einheit.</li>
      <li>Zähler (Strom, Wasser, Wärme …) mit Ablesungen — Basis für die Verbrauchsumlage.</li>
      <li><strong>Zähler tauschen:</strong> Am Zähler Wechseldatum, Endstand des alten und Nummer und Anfangsstand des neuen Zählers eintragen. Der alte bleibt als „ausgebaut“ mit seinen Ständen sichtbar, der neue ist mit ihm verknüpft. Die Abrechnung zählt beide Teilverbräuche zusammen.</li>
      <li><strong>Nicht von mir vermietet:</strong> Einheiten mit diesem Haken zählen nicht in Belegung und Leerstand auf dem Dashboard, z. B. fremdes Sondereigentum, wenn die ganze WEG erfasst ist, oder ein Stellplatz, der mit der Wohnung vermietet ist. MEA und Eigentümer bleiben für die WEG-Funktionen erhalten.</li>
    </ul>
    <p>In der Einheiten-Liste siehst du je Einheit den <strong>aktuellen Mieter</strong> und den Vermietungsstatus; bei Leerstand kannst du direkt „Mieter zuordnen".</p>
    <div class="warn">Beim <strong>Bearbeiten</strong> der Einheit bleibt die Gebäude-Zuordnung fix — Felder wie Fläche lassen sich jederzeit ändern.</div>
    <h3>Import/Export</h3>
    <p>Einheiten und Objekte lassen sich als CSV exportieren und importieren (siehe <a href="#io">Import &amp; Export</a>).</p>`,
  en: `
    <h2>Properties &amp; units</h2>
    <p>Under <em>Properties</em> you create objects (name, address, type, management rental/HOA). The property detail page holds <strong>buildings</strong> and, below them, <strong>units</strong>.</p>
    <h3>Unit</h3>
    <ul>
      <li>Label, type (flat, commercial, parking, cellar, other), area (m²), rooms.</li>
      <li><strong>MEA</strong> (per mille) for HOA properties, decimals allowed (e.g. 53.9 or 124.55; up to 4 places). The same applies to the property's MEA total and an owner's share of a unit.</li>
      <li>Meters (electricity, water, heat …) with readings — basis for consumption allocation.</li>
      <li><strong>Exchange meter:</strong> enter the exchange date, the final reading of the old meter and the number and start reading of the new one. The old meter stays visible as "removed" with its readings, the new one is linked to it. The statement adds both partial consumptions.</li>
      <li><strong>Not rented out by me:</strong> units with this box ticked do not count in occupancy and vacancy on the dashboard, e.g. other owners' units when the whole HOA is recorded, or a parking space rented with a flat. MEA and owners stay for the HOA functions.</li>
    </ul>
    <p>The units list shows each unit's <strong>current tenant</strong> and occupancy status; for vacant units you can "assign tenant" right there.</p>
    <div class="warn">When <strong>editing</strong> a unit the building assignment stays fixed — fields like area can be changed any time.</div>
    <h3>Import/export</h3>
    <p>Units and properties can be exported and imported as CSV (see <a href="#io">Import &amp; export</a>).</p>`
},

people: {
  de: `
    <h2>Personen &amp; Adressbuch</h2>
    <p>Alle Kontakte liegen unter <em>Personen</em>, gruppiert nach Kontaktart: Mieter, Eigentümer, <strong>Interessent</strong>, Handwerker, Makler, Bank, Sonstige. Über die Gruppen-Filter findest du z. B. schnell alle Mietinteressenten.</p>
    <ul>
      <li>Interessenten mit Notiz (Mietgesuch) tauchen in der <a href="#leasing">Vermarktung</a> auf.</li>
      <li>Personen können mit einem Portal-Zugang verknüpft werden (Einstellungen → Benutzer).</li>
      <li>Optional lässt sich eine <strong>Bankverbindung</strong> hinterlegen: IBAN (mit Prüfsummen-Check) und ein eigener <strong>Kontoinhaber</strong>, falls dieser vom Kontaktnamen abweicht (z.B. bei Firmen oder Handwerkern).</li>
      <li>Unter <strong>Kommunikation</strong> liegen Posteingang und Postausgang zusammen. Der Posteingang zeigt alle per IMAP abgerufenen Mails, ungelesene hervorgehoben und als Zähler am Reiter. Mails lassen sich als gelesen/ungelesen und erledigt/offen markieren (beim Öffnen automatisch gelesen) und direkt <strong>beantworten</strong>: Empfänger, „Re:“-Betreff und zitierter Text sind vorbelegt, die Antwort landet im Postausgang.</li>
      <li>Der Reiter <strong>Unterhaltungen</strong> bündelt zusammengehörige Mails als Thread: Antworten werden über die Mail-Header (Message-ID, In-Reply-To, References) zugeordnet, ohne Header über den Betreff („Re:“/„AW:“) und dieselbe Adresse. Eine Unterhaltung zeigt alle Nachrichten chronologisch, lässt sich als Ganzes beantworten und als erledigt markieren; Öffnen markiert sie als gelesen. Ausgehende Antworten tragen die passenden Header, damit auch das Mailprogramm des Empfängers den Verlauf erkennt.</li>
      <li>Beim Öffnen einer Person zeigt der <strong>E-Mail-Verlauf</strong> gesendete und eingegangene Nachrichten chronologisch (Ein-/Ausgang), inklusive Anhängen und Status. Eingehende Mails werden per <strong>IMAP</strong> abgerufen (Einstellungen → E-Mail → Posteingang): manuell über „Postfach synchronisieren" oder mit <strong>„Automatisch synchronisieren"</strong> im eingestellten Intervall (Standard alle 30 Minuten) im Hintergrund. Die Zuordnung erfolgt über die Absenderadresse. Jede Mail zeigt Datum und Uhrzeit; über das Auge-Symbol öffnen sich Absender, Empfänger, Text und Anhänge, ein- wie ausgehend gleich. Ausgehende Mails zeigen den HaVeWa-Benutzer, der sie versendet hat. Über <strong>„Neue Nachricht"</strong> lässt sich dem Kontakt direkt eine Mail schreiben (landet als Entwurf im Verlauf und kann dort gesendet werden).</li>
      <li><strong>Formatierte E-Mails</strong>: Im Feld „Nachricht“ (neue E-Mail, Antwort, Serien-Mail) lassen sich Texte <strong>fett</strong>, <em>kursiv</em> und unterstrichen formatieren, Aufzählungen, nummerierte Listen, Zitate und Links einfügen. Versendet wird eine HTML-Mail mit zusätzlicher Text-Fassung für Programme ohne HTML.</li>
      <li><strong>Briefe</strong>: Unter Kommunikation → „Neuer Brief“ entsteht ein Brief als PDF nach <strong>DIN 5008</strong> (Absender rechts oben, Anschriftfeld passend für Fensterumschläge, Ort/Datum, Betreff, Text; mehrseitig mit Seitenzahlen, PDF/A). Die Anschrift kommt aus dem Kontakt (Feld „Anschrift“ an der Person, bei Mietern sonst die Objektadresse) und lässt sich anpassen; Vorlagen können Betreff und Text vorbelegen. Mit „Vorschau“ lässt sich das PDF vorab prüfen. Jeder Brief wird als Dokument (Kategorie „Brief“) beim Kontakt abgelegt und erscheint im Reiter <strong>Briefe</strong>.</li>
      <li><strong>Briefversand per Post</strong>: Unter Einstellungen → Briefversand lassen sich <strong>Pingen</strong> (Client-ID/Secret) und/oder die <strong>Deutsche Post E-POSTBUSINESS</strong> (Vendor-ID, EKP, Passwort, Secret) hinterlegen, je mit Verbindungstest und Testmodus (nichts wird gedruckt). Sind beide eingerichtet, wählt man je Brief den Versandweg, dazu Versandart (Standard, Express bei Pingen, Einschreiben), Farbdruck und beidseitigen Druck. Der Status (eingereicht, versendet, zugestellt, Fehler) steht am Brief und lässt sich über „Status aktualisieren“ abrufen; fehlgeschlagene oder nur erstellte Briefe können später versendet werden.</li>
      <li><strong>Anhänge eingehender Mails</strong> werden gespeichert, wenn „Anhänge speichern“ aktiv ist (Standard), und zwar unabhängig vom Absender. Sie liegen zunächst nur an der Mail und lassen sich dort ansehen und herunterladen. Über <strong>„Übernehmen“</strong> wird ein Anhang zum regulären Dokument: Kategorie „E-Mail-Anhang“, Kontakt sowie Objekt und Einheit aus dem laufenden Mietvertrag (bzw. der Eigentumseinheit) sind vorbelegt und änderbar. Nicht übernommene Anhänge gelangen nie in die Dokumentenablage. Grenzen: einstellbare Maximalgröße je Datei (Standard 10 MB, 1 bis 50 MB), höchstens 20 Anhänge je Mail; eingebettete Bilder (z. B. Signatur-Logos) werden übersprungen.</li>
      <li><strong>Löschen</strong>: Einzelne eingegangene Mails lassen sich im Posteingang löschen, ganze Unterhaltungen (ein- und ausgehend) auf ihrer Seite, z. B. für Spam oder nach Ablauf der Aufbewahrungsfrist. Nicht übernommene Anhänge werden dabei mit entfernt, bereits übernommene Dokumente bleiben erhalten.</li>
      <li>CSV-Import fürs Adressbuch: Spalten <code>firstName, lastName</code> Pflicht, optional <code>email, phone, type, note</code>.</li>
    </ul>
    <p><strong>Vorlagen formatieren:</strong> Vorlagentexte haben denselben Editor wie E-Mails und Briefe: Überschriften, fett, kursiv, unterstrichen, Listen, Zitate und Links. Die Formatierung bleibt beim Einfügen in E-Mail und Brief erhalten.</p>`,
  en: `
    <h2>People &amp; address book</h2>
    <p>All contacts live under <em>People</em>, grouped by contact type: tenant, owner, <strong>prospect</strong>, contractor, broker, bank, other. Group filters let you quickly find, say, all prospective tenants.</p>
    <ul>
      <li>Prospects with a note (housing request) show up in <a href="#leasing">Leasing</a>.</li>
      <li>People can be linked to a portal login (Settings → Users).</li>
      <li>Optionally store <strong>bank details</strong>: IBAN (checksum validated) and a separate <strong>account holder</strong> if it differs from the contact name (e.g. companies or tradespeople).</li>
      <li><strong>Communication</strong> combines inbox and outbox. The inbox lists all mail fetched via IMAP, unread ones highlighted and counted on the tab. Mail can be marked read/unread and done/open (opening marks it read) and <strong>replied</strong> to directly: recipient, "Re:" subject and quoted text are prefilled, the reply goes to the outbox.</li>
      <li>The <strong>Conversations</strong> tab groups related mail into threads: replies are matched via mail headers (Message-ID, In-Reply-To, References), without headers via the subject ("Re:"/"AW:") and the same address. A conversation shows all messages in order, can be replied to and marked done as a whole; opening it marks it read. Outgoing replies carry the matching headers so the recipient's mail client threads them too.</li>
      <li>Opening a person shows an <strong>email history</strong>: sent and received messages in chronological order (incoming/outgoing), with attachments and status. Incoming mail is fetched via <strong>IMAP</strong> (Settings → Email → Inbox): manually with "Sync mailbox" or with <strong>"Sync automatically"</strong> in the background at the configured interval (default every 30 minutes). Matching is by sender address. Every email shows date and time; the eye icon opens sender, recipient, text and attachments, the same for incoming and outgoing. Outgoing mail shows the HaVeWa user who sent it. <strong>"New message"</strong> writes the contact an email directly (stored as a draft in the history and sendable from there).</li>
      <li><strong>Formatted emails</strong>: in the "Message" field (new email, reply, bulk email) text can be made <strong>bold</strong>, <em>italic</em> or underlined, and bulleted lists, numbered lists, quotes and links can be added. The email is sent as HTML with an additional plain-text version for clients without HTML.</li>
      <li><strong>Letters</strong>: Communication → "New letter" creates a letter as a PDF following <strong>DIN 5008</strong> (sender top right, address field for window envelopes, place/date, subject, text; multi-page with page numbers, PDF/A). The address comes from the contact (the person's "Address" field, for tenants otherwise the property address) and can be edited; templates can prefill subject and text. "Preview" shows the PDF first. Every letter is filed as a document (category "Letter") on the contact and listed under the <strong>Letters</strong> tab.</li>
      <li><strong>Sending by post</strong>: under Settings → Letters you can set up <strong>Pingen</strong> (client ID/secret) and/or <strong>Deutsche Post E-POSTBUSINESS</strong> (vendor ID, EKP, password, secret), each with a connection test and test mode (nothing is printed). With both configured you pick the provider per letter, plus shipping (standard, express with Pingen, registered), colour and double-sided printing. The status (submitted, mailed, delivered, error) is shown on the letter and refreshed via "Refresh status"; letters that failed or were only created can be sent later.</li>
      <li><strong>Attachments of incoming mail</strong> are saved when "Save attachments" is enabled (default), regardless of the sender. They are first kept with the email only, where they can be viewed and downloaded. <strong>"Import"</strong> turns an attachment into a regular document: category "Email attachment", the contact plus property and unit from the current lease (or owned unit) are prefilled and can be changed. Attachments that are not imported never reach the document store. Limits: configurable maximum size per file (default 10 MB, 1 to 50 MB), at most 20 attachments per email; embedded images (e.g. signature logos) are skipped.</li>
      <li><strong>Deleting</strong>: single incoming emails can be deleted in the inbox, whole conversations (incoming and outgoing) on their page, e.g. for spam or once the retention period has ended. Attachments that were not imported are removed as well; documents already imported are kept.</li>
      <li>Address-book CSV import: columns <code>firstName, lastName</code> required, optional <code>email, phone, type, note</code>.</li>
    </ul>
    <p><strong>Formatted templates:</strong> template texts use the same editor as emails and letters: headings, bold, italic, underline, lists, quotes and links. Formatting carries over into emails and letters.</p>`
},

leases: {
  de: `
    <h2>Mietverträge</h2>
    <p>Ein Vertrag verbindet eine <strong>Einheit</strong> mit einem oder mehreren <strong>Mietern</strong>. Er trägt Kaltmiete, Nebenkosten-/Heizkosten-Vorauszahlung (als Miet-Bestandteile), Laufzeit, Personenzahl und Kündigungsfrist.</p>
    <h3>Anlegen &amp; zuordnen</h3>
    <ul>
      <li>Aus der Einheit heraus: „Mieter zuordnen" (Einheit vorbelegt).</li>
      <li>Aus der Person heraus: „Vertrag anlegen" (Person vorbelegt).</li>
      <li>Schon beim Anlegen lassen sich <strong>mehrere Mieter</strong> auswählen; später weitere über „Mieter hinzufügen".</li>
    </ul>
    <h3>Staffel- und Indexmiete</h3>
    <p>Mietanpassungen werden geplant (Staffel oder Index) und per Klick <strong>angewandt</strong> — die Kaltmiete des Vertrags wird gesetzt und die Anpassung als erledigt markiert.</p>
    <h3>Kaution</h3>
    <p>Kaution je Vertrag (Bar, Bürgschaft, verpfändet, Kautionskonto) inkl. optionaler Verzinsung und Verknüpfung zu einem Konto.</p>
    <h3>Wohnungsgeberbestätigung</h3>
    <p>Über „Wohnungsgeberbestätigung" wird eine PDF nach <strong>§ 19 BMG</strong> erzeugt — Mieter, Wohnung, Einzugsdatum und Wohnungsgeber werden automatisch übernommen. Der Mieter braucht sie für die An-/Ummeldung beim Amt.</p>
    <p>Vor dem Erzeugen öffnet ein Dialog mit <strong>Name und Anschrift des Wohnungsgebers</strong>. Vorbelegt sind Name und Anschrift der Verwaltung (Einstellungen → Allgemein → „Anschrift der Verwaltung“). Ist der Eigentümer oder eine andere Stelle Wohnungsgeber, lassen sich die Angaben dort für diese Bestätigung ändern.</p>
    <p><strong>Ort und Datum</strong> sind vorausgefüllt, unterschrieben wird direkt im Dialog mit Maus, Finger oder Stift. Danach entweder <strong>„PDF erstellen“</strong> (zum Drucken/Speichern) oder <strong>„Per E-Mail senden“</strong>: Die Bestätigung geht als PDF-Anhang an alle Mieter mit E-Mail-Adresse und wird als Dokument beim Vertrag abgelegt.</p>
    <p><strong>Personenzahl:</strong> darf 0 sein (Stellplatz, Garage). Ändert sie sich im laufenden Vertrag (Partner zieht ein), unter <em>Personenzahl → Änderung</em> mit Datum eintragen. Halbe Personen sind möglich (z. B. 2,5). Die Abrechnung rechnet in Personenmonaten, angefangene Monate nach Tagen, auch bei Mieterwechsel. Stellplätze und Keller zählen dabei nicht mit. Unter <em>Dokumente</em> lassen sich Vertrag, Nachträge und Übergabeprotokolle direkt am Mietverhältnis hinterlegen.</p>
    <p><strong>Vorauszahlung ändert sich:</strong> Am Bestandteil (z. B. Nebenkosten) über das Kalender-Symbol <em>Betrag ab Datum ändern</em> wählen. Der bisherige Betrag gilt bis zum Vortag, der neue ab dem Datum. Sollstellungen, Warmmiete und die Vorauszahlungen in der Abrechnung rechnen monatsweise mit dem jeweils gültigen Betrag. Bestandteile können auch direkt mit <em>Gültig ab/bis</em> angelegt werden; mehrere gültige Bestandteile gleicher Art addieren sich (z. B. Nebenkosten 150 € + Kabel 20 €).</p>
    <p><strong>Betriebskostenpauschale:</strong> Bestandteil <em>Betriebskostenpauschale</em> statt Vorauszahlung anlegen. Der Vertrag wird dann nicht abgerechnet: keine Nachzahlung, kein Guthaben, keine Einzelabrechnung, den Kostenanteil trägt der Vermieter. Für WG-Zimmer gibt es den Einheitentyp <em>Zimmer</em>.</p>`,
  en: `
    <h2>Leases</h2>
    <p>A lease links a <strong>unit</strong> to one or more <strong>tenants</strong>. It carries base rent, service-charge/heating prepayment (as rent components), term, occupant count and notice period.</p>
    <h3>Create &amp; assign</h3>
    <ul>
      <li>From a unit: "assign tenant" (unit prefilled).</li>
      <li>From a person: "create lease" (person prefilled).</li>
      <li><strong>Multiple tenants</strong> can be picked right when creating the lease; add more later via "add tenant".</li>
    </ul>
    <h3>Stepped &amp; index rent</h3>
    <p>Rent adjustments are planned (stepped or index) and <strong>applied</strong> with one click — the lease's base rent is set and the adjustment marked done.</p>
    <h3>Deposit</h3>
    <p>Deposit per lease (cash, guarantee, pledged, deposit account) incl. optional interest and a link to an account.</p>
    <h3>Landlord confirmation</h3>
    <p>"Landlord confirmation" generates a PDF per <strong>§ 19 BMG</strong> (German residence registration) — tenant, dwelling, move-in date and landlord are filled in automatically. Tenants need it to register their address with the authorities.</p>
    <p>Before generating, a dialog shows the <strong>landlord name and address</strong>. They are prefilled with the management name and address (Settings → General → "Management address"). If the owner or another party is the landlord, adjust the details there for this confirmation.</p>
    <p><strong>Place and date</strong> are prefilled, and you sign right in the dialog with mouse, finger or pen. Then either <strong>"Create PDF"</strong> (to print/save) or <strong>"Send by email"</strong>: the confirmation goes as a PDF attachment to all tenants with an email address and is filed as a document on the lease.</p>
    <p><strong>Occupants:</strong> may be 0 (parking space, garage). If the number changes during a lease (a partner moves in), add it under <em>Occupants → Change</em> with a date. The statement uses person-years per day, also across tenant changes. Under <em>Documents</em> you can attach the lease, addenda and handover reports right on the lease.</p>
    <p><strong>Prepayment changes:</strong> on the component (e.g. service charges) use the calendar icon <em>Change amount from date</em>. The current amount applies until the day before, the new one from the date. Charges, warm rent and the prepayments in the statement use the amount valid in each month. Components can also be created with <em>valid from/until</em>; several valid components of the same type add up (e.g. service charges 150 € + cable 20 €).</p>
    <p><strong>Flat-rate service charges:</strong> add the component <em>Flat-rate service charges</em> instead of a prepayment. The lease is then not included in the statement: no back payment, no credit, no individual statement; the landlord bears its share. Shared-flat rooms have their own unit type <em>Room</em>.</p>`
},

area: {
  de: `
    <h2>Flächenmodell (Gewerbe)</h2>
    <p>Für Gewerbeobjekte, in denen <strong>Fläche aus einem Pool</strong> vermietet wird (z. B. Lagerhalle), aktivierst du am Objekt das Flächenmodell und setzt die <strong>Gesamtfläche</strong>.</p>
    <h3>Teilflächen</h3>
    <ul>
      <li>Teilflächen hängen direkt am Objekt (keine festen Einheiten nötig), mit m², optionalem <strong>€/m²-Preis</strong> und Zeitraum (von–bis).</li>
      <li>Ein Mieter (Person) oder ein Label wird zugeordnet; ohne Zuordnung zählt die Fläche als <strong>Leerstand</strong>.</li>
      <li><strong>Außenflächen</strong> (z. B. Stellplätze) werden separat ausgewiesen und zählen nicht zur Pool-Summe/NK.</li>
    </ul>
    <h3>Warum „die Summe stimmt immer"</h3>
    <p>Die Umlage ist <strong>m²·Tage-gewichtet</strong>: belegte Fläche·Zeit + Leerstand·Zeit = Gesamtfläche·Zeit. Unterjährige Zu-/Abgänge werden korrekt anteilig verteilt; der Leerstand trägt seinen Anteil (Eigentümer).</p>
    <h3>Miete</h3>
    <p>Beim <a href="#finance">Sollstellungslauf</a> wird je aktiver Teilfläche mit €/m² automatisch die Monatsmiete (Fläche · Preis) erzeugt.</p>
    <div class="tip">Auf der Objekt-Detailseite siehst du Pool/belegt/Leerstand mit ✓/✗ und die Jahres-Flächenabrechnung mit Jahres-Auswahl.</div>`,
  en: `
    <h2>Area model (commercial)</h2>
    <p>For commercial objects where <strong>area is let from a pool</strong> (e.g. a warehouse), enable the area model on the property and set the <strong>total area</strong>.</p>
    <h3>Sub-areas</h3>
    <ul>
      <li>Sub-areas attach directly to the property (no fixed units needed), with m², an optional <strong>€/m² price</strong> and a period (from–to).</li>
      <li>A tenant (person) or a label is assigned; without one the area counts as <strong>vacancy</strong>.</li>
      <li><strong>Outdoor areas</strong> (e.g. parking) are shown separately and excluded from the pool total / service charges.</li>
    </ul>
    <h3>Why "the total always adds up"</h3>
    <p>Allocation is <strong>m²·days weighted</strong>: occupied area·time + vacancy·time = total area·time. Mid-year changes are prorated correctly; vacancy carries its share (owner).</p>
    <h3>Rent</h3>
    <p>During the <a href="#finance">charge run</a> each active sub-area with a €/m² price gets its monthly rent (area · price) automatically.</p>
    <div class="tip">The property detail page shows pool/occupied/vacancy with ✓/✗ and the annual area statement with a year selector.</div>`
},

finance: {
  de: `
    <h2>Konten, Sollstellung, Zahlungen</h2>
    <p>Unter <em>Finanzen</em> verwaltest du Konten, erzeugst Sollstellungen und verbuchst Zahlungen. Positiv = Guthaben, negativ = Nachzahlung.</p>
    <h3>Kontenrahmen</h3>
    <p>Beim Ersteinrichten wird ein <strong>Standard-Kontenrahmen</strong> angelegt (Giro, Kaution, Rücklage, Mieteinnahmen, Betriebskosten, Instandhaltung, Verwaltung). Fehlt er, legt ihn ein Button auf der Finanzen-Seite an.</p>
    <h3>Sollstellungslauf</h3>
    <p>Monat wählen → für alle aktiven Verträge wird die Miet-Sollstellung (Kaltmiete + Bestandteile) erzeugt, Doppelbuchungen werden übersprungen. Flächenmodell-Objekte werden mit einbezogen.</p>
    <h3>Zahlungen &amp; Bank-Import</h3>
    <ul>
      <li>Zahlungen manuell einer Sollstellung zuordnen.</li>
      <li>Sollstellung bearbeiten (Stift-Symbol): Zeitraum, Fälligkeit, Betrag und Text korrigieren, zugeordnete Zahlungen und Mahnungen bleiben erhalten.</li>
      <li><strong>camt.053</strong>-Import: Kontoauszug einlesen, Eingänge werden offenen Posten automatisch zugeordnet (Betragsabgleich).</li>
    </ul>
    <h3>Aufbau</h3>
    <p>Die Finanzen sind in Reiter gegliedert: <strong>Sollstellungen</strong>, <strong>Kontobewegungen</strong>, <strong>Konten</strong>, <strong>SEPA-Mandate</strong> und <strong>Import/Export</strong>. Lange Listen werden seitenweise angezeigt (50 je Seite); die offenen Posten gesamt stehen neben den Reitern.</p>
    <h3>Übersicht &amp; Filter</h3>
    <p>Die Postenliste zeigt bei wohnungsbezogenen Buchungen den/die <strong>Mieter</strong>; die Einheit verlinkt auf die Wohnungsübersicht, der Mietername auf den Vertrag. Filter nach <strong>Status, Typ, Mieter/Einheit und Jahr</strong> grenzen große Bestände schnell ein.</p>
    <h3>Konten bearbeiten</h3>
    <p>Konten lassen sich über das Stift-Symbol nachträglich bearbeiten (Name, Typ, IBAN). Beim Bank-Sync wird die IBAN — sofern die Schnittstelle sie liefert — automatisch übernommen.</p>
    <h3>Kontobewegungen</h3>
    <p>Die Liste <strong>Kontobewegungen</strong> zeigt alle Zahlungen (Ein- und Ausgänge, auch aus dem Bank-Sync) mit Konto, Betrag, Verwendungszweck und Saldo. Je Buchung lassen sich eine <strong>Notiz</strong> hinterlegen und <strong>Belege/Dokumente</strong> aus der Dokumentenverwaltung verknüpfen (z. B. Rechnungen). <strong>Zahler/Empfänger</strong> (Name, IBAN) kommen aus Bank-Sync bzw. camt.053; darüber lässt sich nach Text, Konto, Datum, Betrag und Ein-/Ausgang filtern.</p>
    <h3>Kaution in Raten</h3>
    <p>Für Kautionszahlungen in Raten legt man je Rate eine Sollstellung vom Typ <strong>Kaution</strong> an (mit Betrag und Fälligkeit). Die Raten erscheinen als offene Posten und Zahlungseingänge werden ihnen zugeordnet — wie bei Miete.</p>
    <p><strong>Bankbuchung zuordnen:</strong> Kam eine Zahlung schon per Bank-Sync oder Import herein, wählt man sie unter <em>Zahlung erfassen</em> an der Sollstellung aus, statt sie doppelt zu buchen (passende Beträge stehen oben). Eine falsche Zuordnung lässt sich an der Kontobewegung über <em>Bearbeiten</em> ändern oder lösen. Legt der Sollstellungslauf nichts an, sagt der Dialog warum (kein aktiver Vertrag im Monat oder schon alles vorhanden).</p>
    <p><strong>Bankimport ohne Doppelte:</strong> Einen camt.053-Auszug erneut oder überlappend zu importieren legt keine Buchungen doppelt an: Buchungen mit gleicher Bankreferenz oder mit gleichem Tag, Betrag, Richtung und Verwendungszweck auf demselben Konto werden übersprungen. Beim Verwendungszweck sind Umlaut-Schreibweisen (ö, oe, o; ß, ss), Groß-/Kleinschreibung, Leerzeichen und Zeilenumbrüche egal, so wird dieselbe Buchung aus camt-Datei und FinTS-Programm erkannt. Eingänge werden einer offenen Sollstellung nur noch automatisch zugeordnet, wenn neben dem Betrag auch der Zahler passt (IBAN oder Name des Mieters bzw. Kontoinhaber an der Person). Alles andere bleibt unzugeordnet und lässt sich an der Sollstellung oder Kontobewegung zuordnen.</p>
    <p><strong>Anteilige Miete:</strong> Beginnt oder endet ein Vertrag im Laufe eines Monats, legt der Sollstellungslauf die Miete anteilig nach Tagen an (z. B. Einzug am 15.08.: 17/31). Unter <em>Einstellungen → Abrechnungs-Standards</em> lässt sich einstellen, dass Kaltmiete und Nebenkosten als zwei getrennte Sollstellungen entstehen, etwa wenn beide auf verschiedene Konten gehen.</p>
    <p><strong>Überzahlung aufteilen:</strong> Im Dialog <em>Buchung bearbeiten</em> lässt sich ein Teilbetrag einer weiteren Sollstellung zuordnen. Er wird eine eigene Buchung, das Original behält den Rest; ein erneuter Bankimport erkennt die Buchung trotzdem. <strong>Zahlungskennung:</strong> Steht am Mietvertrag eine Zahlungskennung (z. B. tschechischer VS), ordnet der Bankimport Eingänge mit dieser Kennung im Verwendungszweck vorrangig zu.</p>`,
  en: `
    <h2>Accounts, charges, payments</h2>
    <p>Under <em>Finances</em> you manage accounts, generate charges and book payments. Positive = credit, negative = arrears.</p>
    <h3>Chart of accounts</h3>
    <p>On first setup a <strong>default chart of accounts</strong> is created (bank, deposit, reserve, rent income, operating costs, maintenance, admin). If missing, a button on the finances page creates it.</p>
    <h3>Charge run</h3>
    <p>Pick a month → the rent charge (base rent + components) is generated for all active leases; duplicates are skipped. Area-model properties are included.</p>
    <h3>Payments &amp; bank import</h3>
    <ul>
      <li>Assign payments to a charge manually.</li>
      <li>Edit a charge (pencil icon): correct period, due date, amount and text; assigned payments and dunning notices stay attached.</li>
      <li><strong>camt.053</strong> import: read a bank statement; incoming payments are auto-matched to open items (by amount).</li>
    </ul>
    <h3>Layout</h3>
    <p>Finances are organised in tabs: <strong>Charges</strong>, <strong>Transactions</strong>, <strong>Accounts</strong>, <strong>SEPA mandates</strong> and <strong>Import/Export</strong>. Long lists are paginated (50 per page); the total of open items is shown next to the tabs.</p>
    <h3>Overview &amp; filters</h3>
    <p>For unit-linked bookings the open-items list shows the <strong>tenant(s)</strong>; the unit links to the unit overview and the tenant name to the lease. Filters by <strong>status, type, tenant/unit and year</strong> narrow large portfolios quickly.</p>
    <h3>Editing accounts</h3>
    <p>Accounts can be edited later via the pencil icon (name, type, IBAN). On bank sync the IBAN is imported automatically where the interface provides it.</p>
    <h3>Account transactions</h3>
    <p>The <strong>account transactions</strong> list shows all payments (incoming and outgoing, including those from bank sync) with account, amount, reference and running balance. Each entry can carry a <strong>note</strong> and be linked to <strong>documents</strong> from the document store (e.g. invoices/receipts).</p>
    <h3>Deposit in instalments</h3>
    <p>For a deposit paid in instalments, create one charge of type <strong>Deposit</strong> per instalment (amount + due date). They show as open items and incoming payments are matched to them — just like rent.</p>
    <p><strong>Assign bank transactions:</strong> if a payment already came in via bank sync or import, pick it under <em>Record payment</em> on the charge instead of booking it twice (matching amounts first). A wrong assignment can be changed or removed via <em>Edit</em> on the transaction. If the charge run creates nothing, the dialog says why (no active lease that month, or everything exists already).</p>
    <p><strong>Bank import without duplicates:</strong> importing a camt.053 statement again or overlapping does not create duplicate rows: bookings with the same bank reference, or with the same day, amount, direction and reference on the same account, are skipped. In the reference, umlaut spellings (ö, oe, o; ß, ss), case, spaces and line breaks do not matter, so the same booking from a camt file and a FinTS client is recognised. Receipts are only assigned to an open charge automatically if the payer matches as well as the amount (IBAN or name of the tenant, or the account holder on the person). Everything else stays unassigned and can be assigned on the charge or the transaction.</p>
    <p><strong>Pro-rata rent:</strong> if a lease starts or ends during a month, the charge run creates the rent pro rata by days (e.g. move-in on 15 August: 17/31). Under <em>Settings → Statement defaults</em> cold rent and service charges can be created as two separate charges, e.g. if they go to different accounts.</p>
    <p><strong>Split an overpayment:</strong> in <em>Edit transaction</em> a partial amount can be assigned to another charge. It becomes its own transaction, the original keeps the rest; a later bank import still recognises the booking. <strong>Payment reference:</strong> if a lease has a payment reference (e.g. a Czech VS), bank imports assign receipts quoting it first.</p>`
},

bank: {
  de: `
    <h2>Bank-Sync (Open Banking)</h2>
    <p>Optional lassen sich Kontoumsätze automatisch über den Open-Banking-Aggregator <strong>Enable Banking</strong> abrufen — jede selbst gehostete Instanz nutzt <strong>eigene Zugangsdaten</strong> (kein zentraler Dienst).</p>
    <h3>Einrichten (einmalig, Admin)</h3>
    <ol>
      <li>Bei <a href="https://enablebanking.com" target="_blank" rel="noreferrer">enablebanking.com</a> kostenlos registrieren und eine Anwendung anlegen.</li>
      <li>Als „Allowed Redirect URL" die in HaVeWa angezeigte URL eintragen: <code>https://&lt;DOMAIN&gt;/api/banking/callback</code>.</li>
      <li>In HaVeWa unter <em>Einstellungen → Bank</em> die <strong>Application ID</strong> und den <strong>Private Key</strong> hinterlegen (Nutzertyp business/personal, optional abweichende API-Basis). Der Private Key wird <strong>verschlüsselt</strong> gespeichert.</li>
    </ol>
    <h3>Bank verbinden &amp; synchronisieren</h3>
    <ol>
      <li><em>Finanzen → Konten → „Konto verbinden"</em> → Land wählen, Banken laden, Bank auswählen → Weiterleitung zur Bank für die Zustimmung (Consent).</li>
      <li>Nach der Rückkehr werden die Bankkonten als HaVeWa-Konten angelegt und verknüpft; sie stehen zusammen mit den manuellen Konten im Reiter <em>Konten</em> (Kennzeichen „verbunden"). Der Papierkorb trennt bei verbundenen Konten nur die Verbindung, Konto und Buchungen bleiben.</li>
      <li><em>Import/Export → „Konten synchronisieren"</em> holt die Umsätze aller verbundenen Konten, bucht sie als Zahlungen und ordnet Eingänge automatisch offenen Posten zu (wie beim camt.053-Import). Doppelte werden über die Transaktions-ID vermieden. Dabei wird auch der <strong>aktuelle Kontostand</strong> laut Bank abgerufen und im Reiter <em>Konten</em> mit Datum angezeigt.</li>
      <li>Optional unter <em>Einstellungen → Bank</em>: <strong>„Automatisch synchronisieren (täglich)"</strong>. Die Konten werden dann einmal pro Tag im Hintergrund abgerufen; kürzere Intervalle gibt es bewusst nicht, weil der Anbieter die Abrufe pro Tag begrenzt. Manuell synchronisieren geht weiterhin jederzeit.</li>
    </ol>
    <div class="tip">Ohne Connector bleibt alles wie gehabt: Kontoauszüge als <strong>camt.053</strong> importieren (Finanzen → Import/Export).</div>
    <div class="warn">Der Bank-Consent läuft nach ~90 Tagen ab und muss erneuert werden (Bank erneut verbinden).</div>`,
  en: `
    <h2>Bank sync (open banking)</h2>
    <p>Optionally fetch account transactions automatically via the open-banking aggregator <strong>Enable Banking</strong> — each self-hosted instance uses its <strong>own credentials</strong> (no central service).</p>
    <h3>Setup (once, admin)</h3>
    <ol>
      <li>Register for free at <a href="https://enablebanking.com" target="_blank" rel="noreferrer">enablebanking.com</a> and create an application.</li>
      <li>Set the "Allowed Redirect URL" to the one HaVeWa shows: <code>https://&lt;DOMAIN&gt;/api/banking/callback</code>.</li>
      <li>In HaVeWa under <em>Settings → Bank</em> store the <strong>Application ID</strong> and <strong>private key</strong> (user type business/personal, optional custom API base). The private key is stored <strong>encrypted</strong>.</li>
    </ol>
    <h3>Connect a bank &amp; sync</h3>
    <ol>
      <li><em>Finances → Accounts → "Connect account"</em> → pick country, load banks, choose a bank → redirect to the bank for consent.</li>
      <li>On return the bank accounts are created as HaVeWa accounts and linked; they appear with the manual accounts in the <em>Accounts</em> tab (marked "connected"). For connected accounts the trash icon only disconnects; account and transactions are kept.</li>
      <li><em>Import/Export → "Sync accounts"</em> fetches the transactions of all connected accounts, books them as payments and auto-matches incoming ones to open items (like the camt.053 import). Duplicates are avoided via the transaction id. The <strong>current account balance</strong> reported by the bank is fetched as well and shown in the <em>Accounts</em> tab with its date.</li>
      <li>Optionally under <em>Settings → Bank</em>: <strong>"Sync automatically (daily)"</strong>. Accounts are then fetched once a day in the background; shorter intervals are intentionally not offered because the provider limits requests per day. Manual sync stays available at any time.</li>
    </ol>
    <div class="tip">Without a connector everything works as before: import bank statements as <strong>camt.053</strong> (Finances → Import/Export).</div>
    <div class="warn">The bank consent expires after ~90 days and must be renewed (connect the bank again).</div>`
},

dunning: {
  de: `
    <h2>Mahnwesen</h2>
    <p>Überfällige, nicht voll bezahlte Sollstellungen werden gemahnt — objektübergreifend unter <em>Mahnwesen</em>. Der <strong>Mahnlauf</strong> erzeugt für jede überfällige Forderung die nächste Mahnstufe (max. 3) inkl. Mahngebühr (2,50 € ab der 1. Mahnung; die Zahlungserinnerung ist kostenlos). Das PDF ist ein Brief mit Absender, Anschrift des Mieters, Datum und Bankverbindung.</p>
    <p>In der Finanzübersicht öffnet „Mahnen" ein <strong>zentrales Popup</strong>: Es bestätigt die Erstellung und bietet direkt <strong>Drucken</strong> (erstellt die Mahnung und öffnet das PDF im neuen Tab) und <strong>E-Mail senden</strong> (erstellt die Mahnung und legt einen Entwurf an). Fehlt eine Mieter-E-Mail, weist ein Hinweis darauf hin. Bereits erstellte Mahnungen lassen sich über das Drucker-Symbol erneut als PDF öffnen.</p>
    <div class="tip">Die nächste Mahnstufe ist erst <strong>14 Tage</strong> nach der letzten möglich; ein zu früher Versuch zeigt einen Hinweis mit den verbleibenden Tagen.</div>`,
  en: `
    <h2>Dunning</h2>
    <p>Overdue, not fully paid charges are dunned — across properties under <em>Dunning</em>. The <strong>dunning run</strong> creates the next level (max 3) incl. a fee for every overdue receivable.</p>
    <p>In the finances overview "Dun" opens a <strong>single popup</strong>: it confirms creation and offers <strong>Print</strong> (creates the notice and opens the PDF in a new tab) and <strong>Send email</strong> (creates the notice and saves a draft) right there. If the tenant has no email address, a note is shown. Already-created notices can be reopened as PDF via the printer icon.</p>
    <div class="tip">The next dunning level is only possible <strong>14 days</strong> after the previous one; an early attempt shows a note with the remaining days.</div>`
},

statements: {
  de: `
    <h2>Betriebskostenabrechnung</h2>
    <p>Unter <em>Abrechnungen</em> erfasst du je Objekt/Jahr Kostenpositionen (BetrKV) und legst sie per <strong>Verteilerschlüssel</strong> auf die Einheiten um.</p>
    <h3>Verteilerschlüssel</h3>
    <table>
      <tr><th>Schlüssel</th><th>Verteilung nach</th></tr>
      <tr><td>Fläche</td><td>m² der Einheit</td></tr>
      <tr><td>Einheiten</td><td>gleich je Einheit</td></tr>
      <tr><td>Personen</td><td>Personenzahl</td></tr>
      <tr><td>MEA</td><td>Miteigentumsanteile; haben die Einheiten zusammen weniger als die Gesamt-MEA des Objekts (einzelne vermietete ETW), wird durch die Gesamt-MEA geteilt</td></tr>
      <tr><td>Festanteil / Direktbetrag</td><td>Wert je Einheit; ergibt die Summe den Betrag der Position, sind es Euro-Beträge (z. B. Ergebnis der Heizkostenabrechnung von ista/Techem je Wohnung)</td></tr>
      <tr><td>Verbrauch</td><td>gemessene Zählerdifferenz</td></tr>
    </table>
    <div class="warn">Steht „Verbrauch", sind aber keine Zählerstände hinterlegt, fällt die Position automatisch auf <strong>Fläche</strong> zurück. Die Abrechnung kennzeichnet das („keine Verbrauchswerte“) und die Abrechnungsseite warnt: Bei Heiz- und Warmwasserkosten darf der Mieter dann um 15 % kürzen (§ 12 HeizkostenV).</div>
    <h3>HeizkostenV</h3>
    <p>Heiz-/Warmwasserkosten werden nach HeizkostenV aufgeteilt: standardmäßig <strong>30 % nach Fläche, 70 % nach Verbrauch</strong>. Der Verbrauchsanteil ist einstellbar — als Mandanten-Standard (Einstellungen → Erweitert) und je Kostenposition; 100 % = rein nach gemessenem Verbrauch. Unterjährige Ableseperioden werden per <strong>Gradtagszahl (§9b)</strong> auf einen Jahreswert hochgerechnet.</p>
    <h3>Vorauszahlungen (anteilig)</h3>
    <p>Bei unterjährigem Miet-Beginn oder -Ende werden die Nebenkosten-Vorauszahlungen nur für die tatsächlichen Monate des Mietverhältnisses im Abrechnungsjahr angesetzt (nicht pauschal 12).</p>
    <h3>Umlage (zeitanteilig)</h3>
    <p>Auch die umgelegten Kosten werden bei unterjährigem Mietverhältnis zeitanteilig gekürzt: Der Mieter zahlt nur den Anteil seiner aktiven Mietmonate, den <strong>Leerstand trägt der Vermieter</strong>. Verbrauchskosten (Zähler) bleiben ungekürzt, da die Ablesedifferenz bereits nur die Nutzungszeit abdeckt.</p>
    <h3>Mieterwechsel</h3>
    <p>Wechselt der Mieter innerhalb des Abrechnungsjahres, erscheint <strong>je Mietverhältnis eine eigene Zeile</strong> (Vor- und Nachmieter) mit eigener Vorauszahlung und zeitanteiligem Kostenanteil — die Summe ergibt wieder die vollen Kosten (etwaiger Leerstand bleibt beim Vermieter).</p>
    <h3>Grundsteuer &amp; Versicherung</h3>
    <p>Diese liegen als Referenz in eigenen Reitern und lassen sich per „Als Kosten buchen" direkt als Kostenposition ins Abrechnungsjahr übernehmen. Bei <strong>Versicherungen</strong> wird der auf das Kalenderjahr entfallende Anteil <strong>aller</strong> Policen des Objekts gebucht — unterjährig laufende Policen (12 Monate ab Beginn) werden zeitanteilig berücksichtigt (z. B. zwei sich überlappende Jahresprämien anteilig summiert).</p>
    <p><strong>Einzelabrechnung als PDF:</strong> <em>Druckansicht / PDF</em> liefert eine Übersicht plus je Mietverhältnis eine Einzelabrechnung mit allen Kostenarten, Gesamtkosten, Schlüssel, Gesamt- und eigener Verteilungsgrundlage, Zeitanteil und Ergebnis; das Dokumentsymbol in der Ergebnistabelle nur die eines Mieters. <em>An Mieter mailen</em> hängt diese Einzelabrechnung an. Kostenpositionen lassen sich nachträglich bearbeiten und auf Einheitstypen beschränken (z. B. Garagentor nur auf Stellplätze, Treppenhausreinigung nur auf Wohnungen); Rechnungen hängt man über das Büroklammer-Symbol direkt an die Position.</p>
    <p><strong>Mieterwechsel im Monat:</strong> Verträge, die an Monatsgrenzen beginnen und enden, rechnen wie bisher nach Monaten (z. B. 7/12). Bei Ein- oder Auszug im Laufe eines Monats zählt der Zeitanteil nach Tagen (z. B. 139/365 Tage), sodass bei einem Wechsel am 14./15. die Einheit genau ein Jahr trägt. Vorauszahlungen im angebrochenen Monat zählen ebenfalls anteilig.</p>
    <p><strong>Gezahlte Vorauszahlungen:</strong> Unter <em>Einstellungen → Erweitert → Abrechnungs-Standards</em> kann die Abrechnung statt der vereinbarten die tatsächlich gezahlten Vorauszahlungen ansetzen. Gezählt werden die Zahlungen, die den Sollstellungen des Jahres zugeordnet sind; steckt die Vorauszahlung in der Miete, zählt sie im Verhältnis zur gezahlten Miete.</p>
    <p><strong>Gutschriften:</strong> Erstattungen als negative Kostenposition erfassen (z. B. Stromerstattung −144,99 €); sie werden wie Kosten umgelegt und mindern den Anteil der Mieter.</p>
    <p><strong>CO2-Kosten (CO2KostAufG):</strong> An Heizung/Warmwasser CO2-Kosten (€) und CO2-Ausstoß (kg im Jahr) aus der Brennstoffrechnung eintragen. HaVeWa ermittelt kg CO2 je m² Wohnfläche, die Stufe (1–10) und den Vermieteranteil, legt diesen Anteil nicht um und weist alles in der Einzelabrechnung aus. Bei Objekten vom Typ Gewerbe gilt nach § 8 CO2KostAufG die hälftige Teilung. Fehlen die Angaben, warnt die Abrechnungsseite: Der Mieter darf die Heizkosten sonst um 3 % kürzen.</p>
    <p><strong>Externe Heizkostenabrechnung:</strong> Schlüssel <em>Festanteil / Direktbetrag</em> wählen, die Beträge je Einheit eintragen und Anbieter und Datum angeben. Die Einzelabrechnung zeigt dann „Heizung lt. Abrechnung ista vom …“.</p>
    <p><strong>Vermieter und Zahlungstext:</strong> Am Objekt lässt sich ein Eigentümer/Vermieter hinterlegen, wenn die Verwaltung für jemand anderen abrechnet; er steht in der Einzelabrechnung und in der Wohnungsgeberbestätigung. Unter dem Saldo steht ein Zahlungstext mit Frist (30 Tage), Bankverbindung (erstes Bankkonto mit IBAN) und Verwendungszweck. Eigene Texte für Nachzahlung und Guthaben sowie ein Brieffuß mit Pflichtangaben (Registergericht, HRB, Geschäftsführer) gehen unter <em>Einstellungen → Erweitert → Abrechnungs-Standards</em>.</p>`,
  en: `
    <h2>Service-charge statements</h2>
    <p>Under <em>Statements</em> you record cost items per property/year (German BetrKV) and allocate them to units by <strong>distribution key</strong>.</p>
    <h3>Distribution keys</h3>
    <table>
      <tr><th>Key</th><th>Allocated by</th></tr>
      <tr><td>Area</td><td>unit m²</td></tr>
      <tr><td>Units</td><td>equal per unit</td></tr>
      <tr><td>Persons</td><td>occupant count</td></tr>
      <tr><td>MEA</td><td>co-ownership share; if the units together hold less than the property's total MEA (a single rented condo), the total MEA is the divisor</td></tr>
      <tr><td>Fixed share / direct amount</td><td>value per unit; if the values add up to the item's amount they are euro amounts (e.g. per-flat result of an ista/Techem heating bill)</td></tr>
      <tr><td>Consumption</td><td>metered difference</td></tr>
    </table>
    <div class="warn">If "consumption" is chosen but no meter readings exist, the item falls back to <strong>area</strong> automatically. The statement marks this ("no consumption values") and the statements page warns: for heating and hot water the tenant may then deduct 15 % (§ 12 HeizkostenV).</div>
    <h3>Heating costs ordinance</h3>
    <p>Heating/hot-water costs are split per the German ordinance: by default <strong>30% by area, 70% by consumption</strong>. The consumption share is configurable — as a tenant default (Settings → Advanced) and per cost item; 100% = purely by metered consumption. Part-year reading periods are extrapolated to a full year via <strong>degree-days (§9b)</strong>.</p>
    <h3>Prepayments (prorated)</h3>
    <p>For a mid-year lease start or end, the service-charge prepayments count only the months the lease actually exists within the statement year (not a flat 12).</p>
    <h3>Allocation (prorated)</h3>
    <p>The allocated costs are prorated too for a part-year lease: the tenant pays only the share of their active lease months, and the <strong>landlord bears the vacancy</strong>. Consumption costs (meters) are not prorated, since the reading difference already covers only the period of use.</p>
    <h3>Tenant change</h3>
    <p>If the tenant changes within the statement year, there is <strong>one line per lease</strong> (previous and new tenant) with its own prepayment and time-share of the costs — the sum adds back up to the full costs (any vacancy stays with the landlord).</p>
    <h3>Property tax &amp; insurance</h3>
    <p>These sit as a reference in their own tabs and can be pulled into the statement year directly via "book as cost". For <strong>insurance</strong> the amount booked is the calendar-year share of <strong>all</strong> of the property's policies — part-year policies (12 months from their start) are prorated (e.g. two overlapping annual premiums summed proportionally).</p>
    <p><strong>Individual statement as PDF:</strong> <em>Print / PDF</em> returns an overview plus one statement per lease with every cost type, total, key, total and own basis, time share and result; the document icon in the result table returns just one tenant's. <em>Email tenants</em> attaches that statement. Cost items can be edited later and limited to unit types (e.g. garage door only on parking spaces, stairwell cleaning only on apartments); attach invoices to an item via the paperclip.</p>
    <p><strong>Tenant change during a month:</strong> leases starting and ending at month boundaries are still counted in months (e.g. 7/12). With a move-in or move-out during a month the time share is counted in days (e.g. 139/365 days), so a change on the 14th/15th bills the unit for exactly one year. Prepayments in the partial month count pro rata as well.</p>
    <p><strong>Prepayments actually paid:</strong> under <em>Settings → Advanced → Statement defaults</em> the statement can use the prepayments actually paid instead of the agreed ones. It counts the payments assigned to the year's charges; if the prepayment is part of the rent, it counts in proportion to the rent paid.</p>
    <p><strong>Credits:</strong> enter refunds as a negative cost item (e.g. electricity refund −144.99 €); they are allocated like costs and reduce the tenants' share.</p>
    <p><strong>CO2 costs (CO2KostAufG):</strong> on heating/hot water enter the CO2 costs and emissions (kg per year) from the fuel invoice. HaVeWa works out kg CO2 per m², the stage (1–10) and the landlord share, does not pass that share on and shows the split in the statement. Commercial properties use the 50/50 split of § 8 CO2KostAufG. Without these values the statements page warns that the tenant may cut heating costs by 3 %.</p>
    <p><strong>External heating bill:</strong> choose the key <em>Fixed share / direct amount</em>, enter the amount per unit plus provider and date. The statement then reads "Heating as per ista bill dated …".</p>
    <p><strong>Landlord and payment text:</strong> a property can name an owner/landlord when the management bills on someone else's behalf; it appears in the statement and the landlord confirmation. Below the balance there is a payment text with a 30-day deadline, bank account (first bank account with an IBAN) and reference. Custom texts for additional payment and credit, plus a letter footer with legal details, live under <em>Settings → Advanced → Statement defaults</em>.</p>`
},

tax: {
  de: `
    <h2>Steuer (Anlage V)</h2>
    <p>Unter <em>Steuer</em> steht je Objekt und Jahr eine Übersicht der Einkünfte aus Vermietung zum Übertragen in die Anlage V (Mein ELSTER oder Steuerberater), als CSV und Druckansicht.</p>
    <ul>
      <li><strong>Einnahmen</strong> nach Zahlungsdatum (Zuflussprinzip): Eingänge, die Sollstellungen des Objekts zugeordnet sind. Miete-Sollstellungen werden anteilig in Kaltmiete und Umlagen aufgeteilt (nach Kaltmiete und Vorauszahlungen bzw. Pauschale des Vertrags im Sollmonat), Nebenkosten-Sollstellungen zählen als Umlagen, Erstattungen an Mieter mindern sie. Kautionen zählen nicht. Wohnungen und Zimmer stehen getrennt von anderen Räumen (Gewerbe, Stellplätze, Teilflächen). Nicht zugeordnete Eingänge zählen nicht mit, die Seite nennt ihre Anzahl.</li>
      <li><strong>Werbungskosten:</strong> AfA und die Kostenpositionen des Jahres nach Kostenart (nach Kostenjahr, nicht Zahlungsdatum). Darlehenszinsen als Kostenart <em>Schuldzinsen</em> erfassen, nicht umlagefähig.</li>
      <li><strong>AfA:</strong> am Objekt unter <em>Steuer (AfA)</em> Bemessungsgrundlage des Gebäudes, Beginn (Anschaffung bzw. Fertigstellung), Baujahr und optional den Satz eintragen. Ohne Satz: linear 2 %, vor 1925 2,5 %, ab Baujahr 2023 3 %; degressiv (§ 7 Abs. 5a EStG) 5 % vom Restwert. Im ersten Jahr monatsgenau, der Anschaffungsmonat zählt voll.</li>
    </ul>
    <p>Die Übersicht bereitet vor und ersetzt keine Steuerberatung. Zeilennummern der Anlage V ändern sich jährlich und stehen deshalb nicht dabei. Eine direkte Übermittlung an ELSTER gibt es bewusst nicht: Dafür bräuchte jede Installation eine eigene Hersteller-ID und jeder Steuerpflichtige ein eigenes Zertifikat, und die Anlage V gehört zur ganzen Einkommensteuererklärung.</p>`,
  en: `
    <h2>Tax (Anlage V)</h2>
    <p>Under <em>Tax</em> you get an overview of rental income per property and year for the German Anlage V (Mein ELSTER or your tax advisor), as CSV and print view.</p>
    <ul>
      <li><strong>Income</strong> by payment date (cash basis): receipts assigned to charges of the property. Rent charges are split into cold rent and service charges (by the lease's cold rent and prepayments or flat rate in that month), service charge items count as service charges, refunds to tenants reduce them. Deposits are excluded. Apartments and rooms are listed apart from other premises (commercial, parking, partial areas). Unassigned receipts are not counted; the page shows how many there are.</li>
      <li><strong>Expenses:</strong> depreciation and the cost items of the year by type (by cost year, not payment date). Record loan interest as cost type <em>Loan interest</em>, not allocable.</li>
      <li><strong>Depreciation:</strong> on the property under <em>Tax (depreciation)</em> enter the building basis, start (acquisition or completion), year built and optionally the rate. Without a rate: straight-line 2 %, before 1925 2.5 %, built from 2023 3 %; declining balance (§ 7 (5a) EStG) 5 % of the remaining value. First year by month, the month of acquisition counts in full.</li>
    </ul>
    <p>The overview is for preparation and is not tax advice. Anlage V line numbers change every year and are not shown. There is deliberately no direct ELSTER submission: every installation would need its own manufacturer ID and every taxpayer their own certificate, and Anlage V is part of the full income tax return.</p>`
},
weg: {
  de: `
    <h2>WEG-Verwaltung</h2>
    <p>Für WEG-Objekte bildet HaVeWa den Wirtschaftsplan, das Hausgeld und die Jahresabrechnung nach <strong>Miteigentumsanteilen (MEA)</strong> ab.</p>
    <ul>
      <li><strong>Wirtschaftsplan</strong> (§28): Gesamtkosten je Jahr → Hausgeld je Eigentümer nach MEA, monatlich = /12.</li>
      <li><strong>Erhaltungsrücklage</strong> mit Zu-/Entnahmen und Saldo.</li>
      <li><strong>Jahresabrechnung</strong> + Vermögensbericht: Jede Kostenposition wird nach ihrem eigenen Verteilerschlüssel umgelegt (Wohnfläche, Einheiten, MEA, Verbrauch; Heizung/Warmwasser nach HeizkostenV), mit Kostenaufstellung in der Druckansicht.</li>
      <li>MEA-Prüfung: Summe der Anteile wird gegen die Objekt-Sollsumme (Tausendstel) validiert (✓/✗).</li>
      <li><strong>Untergemeinschaften</strong> (z. B. Vorderhaus/Hinterhaus): Einheiten werden einer UG zugeordnet. Kostenpositionen, Erhaltungsrücklagen, Beschlüsse und ein eigener Wirtschaftsplan lassen sich einer UG zuordnen, ohne Zuordnung gelten sie für die Gesamt-WEG. Verteilt wird dann nur unter den Einheiten der UG, Nenner ist deren MEA-Summe (z. B. 280/720). Bei UG-Beschlüssen zeigt HaVeWa die Stimmbasis an.</li>
    </ul>`,
  en: `
    <h2>HOA management</h2>
    <p>For HOA properties HaVeWa models the economic plan, the monthly fee and the annual statement by <strong>co-ownership shares (MEA)</strong>.</p>
    <ul>
      <li><strong>Economic plan</strong> (§28): total yearly costs → fee per owner by MEA, monthly = /12.</li>
      <li><strong>Maintenance reserve</strong> with contributions/withdrawals and balance.</li>
      <li><strong>Annual statement</strong> + asset report: every cost item is allocated by its own key (area, units, MEA, consumption; heating/hot water per HeizkostenV), with a cost breakdown in the print view.</li>
      <li>MEA check: the sum of shares is validated against the property target (per mille) (✓/✗).</li>
      <li><strong>Sub-communities</strong> (e.g. front/rear building): units are assigned to a sub-community. Cost items, reserves, resolutions and a separate economic plan can belong to one; without assignment they apply to the whole community. They are then shared only among the sub-community's units, with its MEA sum as denominator (e.g. 280/720). Resolutions of a sub-community show the voting basis.</li>
    </ul>`
},

meetings: {
  de: `
    <h2>Versammlungen &amp; Beschlüsse</h2>
    <p>Unter <em>Versammlungen</em> planst du Eigentümerversammlungen mit Tagesordnung (TOPs) und protokollierst <strong>Beschlüsse</strong>. Jeder Beschluss erhält eine fortlaufende Nummer je Objekt — die <strong>Beschlusssammlung nach §24 Abs. 7 WEG</strong>.</p>
    <p>Erfasst werden Titel, Text, Datum, Ergebnis (angenommen/abgelehnt/vertagt) und die Stimmen (Ja/Nein/Enthaltung).</p>`,
  en: `
    <h2>Meetings &amp; resolutions</h2>
    <p>Under <em>Meetings</em> you plan owners' meetings with an agenda and record <strong>resolutions</strong>. Each resolution gets a running number per property — the <strong>resolution register (§24 WEG)</strong>.</p>
    <p>Captured: title, text, date, result (accepted/rejected/deferred) and votes (yes/no/abstain).</p>`
},

documents: {
  de: `
    <h2>Dokumente</h2>
    <p>Unter <em>Dokumente</em> legst du Dateien ab (Verträge, Rechnungen, Protokolle, Abrechnungen), verknüpfst sie mit Objekt/Einheit/Person und filterst nach Kategorie. Über das <strong>Augen-Symbol</strong> öffnet sich eine Datei-Vorschau direkt im Dialog (PDF, Bilder, Office-Dokumente, Markdown und Audio).</p>
    <p>Angelegte Dokumente lassen sich über das <strong>Stift-Symbol</strong> nachträglich bearbeiten (Name, Kategorie, Zuordnung zu Objekt/Einheit/Person). Die Filterleiste sucht nach Name, Kategorie, Objekt, Einheit und Person; Dokumente erscheinen zusätzlich in der <strong>globalen Suche</strong> (⌘K) und lassen sich von dort direkt öffnen.</p>
    <p><strong>E-Rechnungen</strong> (ZUGFeRD/XRechnung, XML-Syntaxen) werden beim Upload automatisch ausgelesen (Rechnungsnummer, Betrag). Ablage GoBD-orientiert.</p>
    <p><strong>Am Vorgang hinterlegen:</strong> Dokumente lassen sich zusätzlich einem Vorgang zuordnen: Mietvertrag, Ticket, Wartungsvertrag, Versicherung, Kostenposition oder Notiz. Das Büroklammer-Symbol am jeweiligen Eintrag lädt direkt dorthin hoch, die Zahl daneben öffnet die passende Dokumentenliste.</p>`,
  en: `
    <h2>Documents</h2>
    <p>Under <em>Documents</em> you store files (contracts, invoices, minutes, statements), link them to property/unit/person and filter by category. The <strong>eye icon</strong> opens a file preview right in the dialog (PDF, images, office documents, markdown and audio).</p>
    <p>Existing documents can be edited later via the <strong>pencil icon</strong> (name, category, link to property/unit/person). The filter bar searches by name, category, property, unit and person; documents also appear in the <strong>global search</strong> (⌘K) and open straight from there.</p>
    <p><strong>E-invoices</strong> (ZUGFeRD/XRechnung XML syntaxes) are parsed on upload (invoice number, total). Storage is GoBD-oriented.</p>
    <p><strong>Attach to a record:</strong> documents can also belong to a record: lease, ticket, maintenance contract, insurance, cost item or note. The paperclip on the record uploads right there, the number next to it opens the matching document list.</p>`
},

notes: {
  de: `
    <h2>Notizen</h2>
    <p>Unter <em>Notizen</em> hält man Besonderheiten fest: technische Anlagen, Zugänge und Sanierungen am Objekt, Zustand und Ausstattung der Einheit, Absprachen und Gesprächsnotizen bei Personen. Notizen haben Überschriften, Hervorhebungen und Listen, lassen sich oben anheften und einem Objekt, einer Einheit oder Person zuordnen; dort erscheinen sie auch auf der Detailseite. Bilder und Dateien hängt man über die Büroklammer als Dokumente an.</p>`,
  en: `
    <h2>Notes</h2>
    <p>Use <em>Notes</em> to keep details: technical equipment, access and renovations of a property, condition and fittings of a unit, agreements and conversation notes for people. Notes support headings, emphasis and lists, can be pinned, and belong to a property, unit or person, where they also show on the detail page. Attach images and files as documents via the paperclip.</p>`
},
tickets: {
  de: `
    <h2>Instandhaltung</h2>
    <p>Unter <em>Instandhaltung</em> verwaltest du Tickets (Störung, Schaden, Wartung …) mit Status (offen, in Arbeit, wartend, erledigt), Priorität, Zuständigkeit, Fälligkeit/Wiedervorlage und <strong>Zeiterfassung</strong>.</p>
    <ul>
      <li><strong>Handwerker</strong> als Kontakte, <strong>Wartungsverträge</strong> mit Intervall und nächster Fälligkeit („fortschreiben").</li>
      <li>Schadensmeldungen aus dem Portal landen hier als Ticket (Kategorie Störung) — der/die Verwalter werden benachrichtigt.</li>
      <li>Statusänderung benachrichtigt den meldenden Mieter im Portal.</li>
    </ul>
    <p>Handwerker und Wartungsverträge lassen sich nachträglich bearbeiten. Bei Meldungen aus dem Mieterportal gibt es im Ticket <em>Handwerkertermin</em> und <em>Nachricht an den Melder</em>: Statuswechsel, Termin und Nachricht sieht der Mieter als Verlauf im Portal und bekommt sie per E-Mail, wenn das unter E-Mail-Benachrichtigungen eingeschaltet ist.</p>
    <p><strong>Verlauf:</strong> Das Sprechblasen-Symbol in der Ticketliste zeigt alle Einträge, auch die aus der REST-API und von KI-Assistenten (MCP), mit Zeit und Autor. Dort lassen sich interne Kommentare ergänzen; bei Meldungen aus dem Portal auf Wunsch mit Benachrichtigung an den Melder.</p>`,
  en: `
    <h2>Maintenance</h2>
    <p>Under <em>Maintenance</em> you manage tickets (fault, damage, servicing …) with status (open, in progress, waiting, done), priority, assignee, due/follow-up date and <strong>time tracking</strong>.</p>
    <ul>
      <li><strong>Contractors</strong> as contacts, <strong>service contracts</strong> with interval and next-due ("advance").</li>
      <li>Issues reported from the portal arrive here as a ticket (category fault) — managers get notified.</li>
      <li>A status change notifies the reporting tenant in the portal.</li>
    </ul>
    <p>Contractors and maintenance contracts can be edited later. For reports from the tenant portal the ticket has <em>Contractor visit</em> and <em>Message to the reporter</em>: the tenant sees status changes, visit and message as a history in the portal and gets them by email if enabled under email notifications.</p>
    <p><strong>History:</strong> the speech-bubble icon in the ticket list shows every entry, including those from the REST API and AI assistants (MCP), with time and author. You can add internal comments there; for portal reports optionally notifying the reporter.</p>`
},

leasing: {
  de: `
    <h2>Vermarktung</h2>
    <p>Die Seite <em>Vermarktung</em> stellt <strong>Leerstand</strong> und auslaufende Verträge den <strong>Mietinteressenten</strong> gegenüber — damit sich künftiger Leerstand vor Übergabe nahtlos weitervermieten lässt.</p>
    <ul>
      <li>Aktuell leere Einheiten und freie Fläche (Flächenmodell).</li>
      <li>Verträge, die in ≤ 90 Tagen auslaufen.</li>
      <li>Interessenten aus dem Adressbuch inkl. Gesuch-Notiz und Kontakt.</li>
    </ul>`,
  en: `
    <h2>Leasing</h2>
    <p>The <em>Leasing</em> page contrasts <strong>vacancy</strong> and expiring leases with <strong>prospective tenants</strong> — so upcoming vacancy can be re-let seamlessly before handover.</p>
    <ul>
      <li>Currently vacant units and free area (area model).</li>
      <li>Leases expiring within ≤ 90 days.</li>
      <li>Prospects from the address book incl. their request note and contact.</li>
    </ul>`
},

portals: {
  de: `
    <h2>Portale</h2>
    <p>Mieter und Eigentümer bekommen ein eigenes, schlankes Portal (Login mit ihrem Personen-verknüpften Zugang). Dort sehen sie nur ihre Daten:</p>
    <ul>
      <li><strong>Mieter</strong>: eigene Mietverhältnisse, offene Posten, <strong>Zahlungsverlauf</strong> (alle erfassten Forderungen mit Status Bezahlt/Teilweise/Offen), Beschlüsse, Dokumente, <strong>Schaden melden</strong> und der Status eigener Meldungen.</li>
      <li><strong>Eigentümer</strong>: eigene Einheiten, Beschlüsse und Dokumente (lesend).</li>
    </ul>
    <p>Zugänge legt der Verwalter unter <em>Einstellungen → Benutzer</em> an und verknüpft sie mit einer Person.</p>
    <div class="warn">Im Portal (Liste und Download) erscheinen nur Dokumente, die <strong>ausdrücklich der Person</strong> zugeordnet sind. Reine Objekt-, Gebäude- oder Wohnungs-Dokumente ohne Personenbezug (Steuer, Versicherung, Kauf, interne Rechnungen …) bleiben intern. Soll ein Mieter ein Dokument sehen, ordne es seiner Person zu.</div>`,
  en: `
    <h2>Portals</h2>
    <p>Tenants and owners get their own lightweight portal (login via their person-linked account). They only see their own data:</p>
    <ul>
      <li><strong>Tenant</strong>: own leases, open items, <strong>payment history</strong> (all recorded charges with status paid/partial/open), resolutions, documents, <strong>report an issue</strong> and the status of their reports.</li>
      <li><strong>Owner</strong>: own units, resolutions and documents (read-only).</li>
    </ul>
    <p>The manager creates logins under <em>Settings → Users</em> and links them to a person.</p>
    <div class="warn">The portal (list and download) only shows documents <strong>explicitly assigned to the person</strong>. Property-, building- or unit-level documents without a person link (tax, insurance, purchase, internal invoices …) stay internal. To let a tenant see a document, assign it to their person.</div>`
},

notifications: {
  de: `
    <h2>Benachrichtigungen</h2>
    <p>Oben rechts zeigt eine <strong>Glocke</strong> ungelesene Hinweise mit Zähler. Ereignisse erzeugen In-App-Benachrichtigungen an die betroffenen Nutzer:</p>
    <ul>
      <li>Meldet ein Mieter einen Schaden, werden alle Verwalter benachrichtigt (Klick → Instandhaltung).</li>
      <li>Ändert sich der Status einer Meldung, wird der meldende Mieter im Portal benachrichtigt.</li>
    </ul>
    <p>Klick markiert gelesen und springt zum Ziel; „Alle gelesen" leert den Zähler. Einzelne Hinweise lassen sich per <strong>×</strong> entfernen (z. B. eine Meldung zu einem bereits gelöschten Ticket).</p>
    <p><strong>Mieter zu ihren Schadensmeldungen:</strong> eigene Option unter E-Mail-Benachrichtigungen. Melder erhalten Statuswechsel, Handwerkertermin und Nachrichten der Verwaltung an ihre Login-Adresse.</p>`,
  en: `
    <h2>Notifications</h2>
    <p>Top right a <strong>bell</strong> shows unread hints with a counter. Events create in-app notifications for the affected users:</p>
    <ul>
      <li>When a tenant reports an issue, all managers are notified (click → Maintenance).</li>
      <li>When a report's status changes, the reporting tenant is notified in the portal.</li>
    </ul>
    <p>Clicking marks it read and jumps to the target; "mark all read" clears the counter. Single hints can be removed with <strong>×</strong> (e.g. a notice for an already-deleted ticket).</p>
    <p><strong>Tenants about their reports:</strong> separate option under email notifications. Reporters get status changes, contractor visits and messages from the management at their login address.</p>`
},

ai: {
  de: `
    <h2>KI-Assistent</h2>
    <p>Der Assistent im Dashboard beantwortet Fragen zum Bestand. Anbieter frei wählbar unter <em>Einstellungen → KI &amp; API</em>:</p>
    <ul>
      <li><strong>Anthropic (Claude)</strong> oder ein beliebiger <strong>OpenAI-kompatibler</strong> Endpunkt (OpenAI, OpenRouter, Groq, Ollama …) via Base-URL + Modell.</li>
      <li>Ohne Schlüssel liefert der Assistent eine regelbasierte Kennzahlen-Zusammenfassung.</li>
    </ul>
    <p>Für echtes Lesen/Bearbeiten durch KI-Agenten siehe <a href="#api">API &amp; MCP</a>.</p>`,
  en: `
    <h2>AI assistant</h2>
    <p>The dashboard assistant answers questions about your portfolio. Provider is free to choose under <em>Settings → AI &amp; API</em>:</p>
    <ul>
      <li><strong>Anthropic (Claude)</strong> or any <strong>OpenAI-compatible</strong> endpoint (OpenAI, OpenRouter, Groq, Ollama …) via base URL + model.</li>
      <li>Without a key the assistant returns a rule-based metrics summary.</li>
    </ul>
    <p>For real read/write by AI agents see <a href="#api">API &amp; MCP</a>.</p>`
},

api: {
  de: `
    <h2>API &amp; MCP</h2>
    <p>Jeder Benutzer erzeugt persönliche <strong>API-Tokens</strong> unter <em>Einstellungen → KI &amp; API</em> (Admins auch für andere). Authentifizierung per <code>Authorization: Bearer &lt;token&gt;</code>. Aller Zugriff ist auf den Mandanten des Tokens beschränkt.</p>
    <h3>REST-API</h3>
    <ul>
      <li>Basis <code>/api/v1</code> — Lesen und Schreiben über alle Module (Objekte, Einheiten, Verträge, Finanzen, Versammlungen, Beschlüsse, Dokumente, WEG, Versicherung, Grundsteuer …).</li>
      <li>Operationen (Sollstellungslauf, Mahnlauf, Mietanpassung anwenden, Bank-Import, E-Mail senden, Dokument-Upload).</li>
      <li>Dokumente: anlegen über die Operation Dokument-Upload, umhängen und umbenennen per <code>PATCH /api/v1/records/document/{id}</code> (<code>null</code> löst eine Zuordnung), löschen per <code>DELETE</code> (Datei wird mit gelöscht).</li>
      <li>Interaktive Referenz (Scalar) unter <code>/api-reference</code>, OpenAPI unter <code>/api/v1/openapi.json</code>.</li>
    </ul>
    <h3>MCP-Server</h3>
    <p>Unter <code>/api/mcp</code> (Model Context Protocol). Claude Desktop, ChatGPT o. Ä. verbinden, damit eine KI den Bestand <strong>lesen und verwalten</strong> kann. Die genauen URLs und eine fertige Client-Konfiguration zeigt die Einstellungsseite.</p>
    <pre><code>{ "mcpServers": { "havewa": {
  "url": "https://DEINE-DOMAIN/api/mcp",
  "headers": { "Authorization": "Bearer DEIN_TOKEN" }
} } }</code></pre>
    <p>Dokumente lassen sich per <code>PATCH</code> auch einem Vorgang zuordnen (<code>leaseId</code>, <code>ticketId</code>, <code>maintenanceContractId</code>, <code>insuranceId</code>, <code>costEntryId</code>, <code>noteId</code>). Neue Entitäten: <code>note</code> (Notizen) und <code>occupancy</code> (Personenzahl ab Datum).</p>
    <p><strong>Wiederholbare Importe:</strong> <code>POST /api/v1/records/payment</code> speichert <code>externalId</code>; ein zweiter Aufruf mit derselben ID legt nichts an und liefert die vorhandene Zahlung (<code>existing: true</code>). <code>PATCH</code> ändert nur die gesendeten Felder. Die Listen liefern zusätzlich <code>leaseId</code> (Sollstellungen), <code>chargeId</code>, <code>accountId</code>, <code>externalId</code> (Zahlungen), <code>unitId</code>, <code>personIds</code>, Bestandteile und <code>custom</code> (Verträge) sowie <code>buildingId</code> und <code>custom</code> (Einheiten).</p>
    <p><strong>Zahlungen, Sollstellungen, Kosten, Zähler:</strong> <code>PATCH /api/v1/records/payment/{id}</code> ordnet zu (<code>chargeId</code>, <code>null</code> löst), dazu <code>note</code> und <code>documentIds</code>; die Operation <code>split_payment</code> teilt eine Zahlung auf. Sollstellungen lassen sich ändern (<code>period</code>, <code>dueDate</code>, <code>amount</code>, <code>description</code>), Kostenpositionen mit Schlüssel CUSTOM nehmen <code>unitShares</code>. <code>GET /api/v1/costs</code> bzw. MCP <code>list_costs</code> liest Kostenpositionen, MCP <code>get_statement</code> rechnet die Abrechnung zur Kontrolle. Zähler und Ablesungen sind änderbar, <code>list_meters</code> liefert die Ablesehistorie und Zählerwechsel, die Operation <code>exchange_meter</code> erfasst einen Wechsel. Untergemeinschaften: Entität <code>subcommunity</code>, Einheiten über <code>assign_subcommunity_units</code>, <code>get_property</code> zeigt sie. Mietminderungen: Entität <code>rent-reduction</code> (<code>leaseId</code>, <code>from</code>, <code>to</code>, <code>pct</code> oder <code>amount</code>, <code>warm</code>, <code>reason</code>), <code>list_leases</code> zeigt sie als <code>reductions</code>; erzeugte Sollstellungen werden nachgezogen. <code>list_entities</code> meldet je Entität <code>creatable</code> und <code>updatable</code>. MCP <code>get_document_text</code> liest den Text einer PDF oder Textdatei seitenweise, etwa die Teilungserklärung (eigene Dokumentkategorie); gescannte PDFs ohne Textlayer liefern keinen Text.</p>`,
  en: `
    <h2>API &amp; MCP</h2>
    <p>Every user creates personal <strong>API tokens</strong> under <em>Settings → AI &amp; API</em> (admins also for others). Auth via <code>Authorization: Bearer &lt;token&gt;</code>. All access is scoped to the token's tenant.</p>
    <h3>REST API</h3>
    <ul>
      <li>Base <code>/api/v1</code> — read and write across all modules (properties, units, leases, finances, meetings, resolutions, documents, HOA, insurance, property tax …).</li>
      <li>Operations (charge run, dunning run, apply rent adjustment, bank import, send email, upload document).</li>
      <li>Documents: create via the upload operation, reassign and rename via <code>PATCH /api/v1/records/document/{id}</code> (<code>null</code> removes a link), delete via <code>DELETE</code> (the file is deleted too).</li>
      <li>Interactive reference (Scalar) at <code>/api-reference</code>, OpenAPI at <code>/api/v1/openapi.json</code>.</li>
    </ul>
    <h3>MCP server</h3>
    <p>At <code>/api/mcp</code> (Model Context Protocol). Connect Claude Desktop, ChatGPT etc. so an AI can <strong>read and manage</strong> the portfolio. The exact URLs and a ready-to-paste client config are on the settings page.</p>
    <pre><code>{ "mcpServers": { "havewa": {
  "url": "https://YOUR-DOMAIN/api/mcp",
  "headers": { "Authorization": "Bearer YOUR_TOKEN" }
} } }</code></pre>
    <p>Documents can also be linked to a record via <code>PATCH</code> (<code>leaseId</code>, <code>ticketId</code>, <code>maintenanceContractId</code>, <code>insuranceId</code>, <code>costEntryId</code>, <code>noteId</code>). New entities: <code>note</code> and <code>occupancy</code> (number of occupants from a date).</p>
    <p><strong>Repeatable imports:</strong> <code>POST /api/v1/records/payment</code> stores <code>externalId</code>; a second call with the same ID creates nothing and returns the existing payment (<code>existing: true</code>). <code>PATCH</code> only changes the fields sent. The lists also return <code>leaseId</code> (charges), <code>chargeId</code>, <code>accountId</code>, <code>externalId</code> (payments), <code>unitId</code>, <code>personIds</code>, components and <code>custom</code> (leases) as well as <code>buildingId</code> and <code>custom</code> (units).</p>
    <p><strong>Payments, charges, costs, meters:</strong> <code>PATCH /api/v1/records/payment/{id}</code> assigns a payment (<code>chargeId</code>, <code>null</code> unassigns), plus <code>note</code> and <code>documentIds</code>; the <code>split_payment</code> operation splits a payment. Charges can be edited (<code>period</code>, <code>dueDate</code>, <code>amount</code>, <code>description</code>), cost entries with key CUSTOM take <code>unitShares</code>. <code>GET /api/v1/costs</code> or MCP <code>list_costs</code> reads cost entries, MCP <code>get_statement</code> computes the statement for checking. Meters and readings can be edited, <code>list_meters</code> returns the reading history and meter exchanges, the <code>exchange_meter</code> operation records an exchange. Subcommunities: entity <code>subcommunity</code>, units via <code>assign_subcommunity_units</code>, shown by <code>get_property</code>. Rent reductions: entity <code>rent-reduction</code> (<code>leaseId</code>, <code>from</code>, <code>to</code>, <code>pct</code> or <code>amount</code>, <code>warm</code>, <code>reason</code>), listed as <code>reductions</code> in <code>list_leases</code>; existing charges are adjusted. <code>list_entities</code> reports <code>creatable</code> and <code>updatable</code> per entity. MCP <code>get_document_text</code> reads the text of a PDF or text file page by page, e.g. the declaration of division (its own document category); scanned PDFs without a text layer return no text.</p>`
},

io: {
  de: `
    <h2>Import &amp; Export</h2>
    <h3>CSV</h3>
    <ul>
      <li><strong>Export</strong> auf den Listen: Objekte, Einheiten, Personen, Tickets, offene Posten.</li>
      <li><strong>Import</strong>: Personen, Objekte, Einheiten (Objekt per Name, Gebäude wird bei Bedarf angelegt). Ungültige Zeilen werden übersprungen. Trenner „;" oder „,".</li>
      <li>Spaltenüberschriften werden <strong>deutsch oder englisch</strong> erkannt (z. B. <code>Objekt/property</code>, <code>Straße/street</code>, <code>Fläche/area</code>). Im Import-Dialog gibt es „<strong>Vorlage herunterladen</strong>" mit der erwarteten Struktur.</li>
      <li><strong>Mapping-Assistent</strong>: Nach dem Datei-Upload lassen sich die CSV-Spalten den Zielfeldern frei zuordnen (mit Vorschau), auch bei abweichenden Überschriften. Zuordnungen können als <strong>Vorlage gespeichert</strong> und wiederverwendet werden.</li>
    </ul>
    <h3>Buchhaltung &amp; Bank</h3>
    <ul>
      <li><strong>DATEV</strong>: Buchungsstapel im EXTF-Format (Format 700).</li>
      <li><strong>SEPA</strong>: Lastschriften als pain.008.</li>
      <li><strong>camt.053</strong>: Kontoauszug importieren mit Auto-Zuordnung.</li>
    </ul>`,
  en: `
    <h2>Import &amp; export</h2>
    <h3>CSV</h3>
    <ul>
      <li><strong>Export</strong> on the lists: properties, units, people, tickets, open items.</li>
      <li><strong>Import</strong>: people, properties, units (property by name, building created if needed). Invalid rows are skipped. Delimiter ";" or ",".</li>
      <li>Column headers are recognized in <strong>German or English</strong> (e.g. <code>Objekt/property</code>, <code>Straße/street</code>, <code>Fläche/area</code>). The import dialog offers "<strong>Download template</strong>" with the expected structure.</li>
      <li><strong>Mapping wizard</strong>: after uploading a file you can freely map the CSV columns to the target fields (with a preview), even with different headers. Mappings can be <strong>saved as a template</strong> and reused.</li>
    </ul>
    <h3>Accounting &amp; bank</h3>
    <ul>
      <li><strong>DATEV</strong>: posting batch in EXTF format (format 700).</li>
      <li><strong>SEPA</strong>: direct debits as pain.008.</li>
      <li><strong>camt.053</strong>: import a bank statement with auto-matching.</li>
    </ul>`
},

tenants: {
  de: `
    <h2>Mandanten (Instanz-Admin)</h2>
    <p>Eine Instanz kann mehrere <strong>Mandanten</strong> verwalten (z. B. mehrere Hausverwaltungen/Firmen), strikt datengetrennt. Verwaltet wird das von einem <strong>Instanz-Admin</strong> (Super-Admin).</p>
    <h3>Wer ist Instanz-Admin?</h3>
    <p>Der erste Admin (aus Setup-Wizard, Env-Bootstrap oder Demo-Seed) ist automatisch Instanz-Admin. Bei bestehenden Installationen wird beim nächsten Start der älteste Admin automatisch dazu befördert.</p>
    <h3>Mandanten anlegen &amp; wechseln</h3>
    <ol>
      <li>Als Instanz-Admin erscheint links <em>Mandanten</em>.</li>
      <li>„Mandant anlegen" erstellt den Mandanten samt erstem Admin (E-Mail + Passwort) und einem Standard-Kontenrahmen.</li>
      <li>„Wechseln" arbeitet ab sofort in diesem Mandanten — die ganze App (Objekte, Finanzen, Abrechnungen …) folgt dem gewählten Mandanten. Ein Hinweis oben zeigt den aktiven Mandanten; „Eigener" führt zurück.</li>
    </ol>
    <div class="tip">Alternativ: pro Firma eine eigene Instanz betreiben — beides wird unterstützt.</div>
    <div class="warn">Mandant löschen entfernt <strong>alle</strong> Daten dieses Mandanten unwiderruflich. Der eigene Mandant kann nicht gelöscht werden.</div>`,
  en: `
    <h2>Tenants (instance admin)</h2>
    <p>One instance can manage multiple <strong>tenants</strong> (e.g. several property-management companies), strictly data-separated. This is handled by an <strong>instance admin</strong> (super-admin).</p>
    <h3>Who is instance admin?</h3>
    <p>The first admin (from the setup wizard, env bootstrap or demo seed) is the instance admin automatically. On existing installations the oldest admin is promoted automatically on the next start.</p>
    <h3>Create &amp; switch tenants</h3>
    <ol>
      <li>As instance admin a <em>Tenants</em> entry appears in the sidebar.</li>
      <li>"Create tenant" creates the tenant with its first admin (email + password) and a default chart of accounts.</li>
      <li>"Switch" then works inside that tenant — the whole app (properties, finances, statements …) follows the selected tenant. A badge at the top shows the active tenant; "Own" switches back.</li>
    </ol>
    <div class="tip">Alternatively run one instance per company — both are supported.</div>
    <div class="warn">Deleting a tenant removes <strong>all</strong> of its data irreversibly. Your own tenant cannot be deleted.</div>`
},

deploy: {
  de: `
    <h2>Installation &amp; Hosting</h2>
    <p>HaVeWa läuft als Docker-Image (<code>ghcr.io/fgilde/hausverwaltung:latest</code>) mit PostgreSQL. Migrationen und der optionale Bootstrap laufen beim Start automatisch.</p>
    <p>Neben <code>latest</code> trägt jedes Image seine Version als Tag, z. B. <code>0.4.0.92</code> (Version + Build-Nummer, genau wie unten links in der App angezeigt) sowie <code>0.4.0</code>, <code>0.4</code> und <code>sha-&lt;commit&gt;</code>. Wer Updates selbst steuern will, pinnt eine dieser Versionen statt <code>latest</code>.</p>
    <h3>Umgebungsvariablen</h3>
    <table>
      <tr><th>Variable</th><th>Zweck</th></tr>
      <tr><td><code>DATABASE_URL</code></td><td>Postgres-Verbindung</td></tr>
      <tr><td><code>AUTH_SECRET</code></td><td>Session-Secret (<code>openssl rand -base64 32</code>)</td></tr>
      <tr><td><code>SEED_DEMO</code></td><td><code>true</code> = Demo-Daten beim ersten Start</td></tr>
      <tr><td><code>ADMIN_EMAIL</code> / <code>ADMIN_PASSWORD</code></td><td>Admin direkt anlegen (Wizard entfällt)</td></tr>
      <tr><td><code>TENANT_NAME</code></td><td>Name der Hausverwaltung</td></tr>
      <tr><td><code>OIDC_ISSUER</code> / <code>OIDC_CLIENT_ID</code> / <code>OIDC_CLIENT_SECRET</code> / <code>OIDC_NAME</code></td><td>Optionales OIDC/SSO (siehe unten)</td></tr>
    </table>
    <h3>OIDC / SSO</h3>
    <p>Mit einem Identity-Provider (Authentik, Keycloak …) meldet man sich per SSO an. Sind die <code>OIDC_*</code>-Variablen gesetzt, erscheint im Login ein „Mit &lt;Name&gt; anmelden"-Button. Aus Sicherheitsgründen melden sich <strong>nur bereits angelegte Benutzer</strong> an (Abgleich per E-Mail); Rolle und Mandant stammen aus dem vorhandenen Benutzer — kein automatisches Anlegen. Redirect-URI beim IdP: <code>https://&lt;DOMAIN&gt;/api/auth/callback/oidc</code>.</p>
    <h3>Heimserver</h3>
    <ul>
      <li><strong>Unraid</strong>: Docker-Template <code>deploy/unraid/havewa.xml</code> + Postgres aus Community Apps.</li>
      <li><strong>Umbrel</strong>: App-Definition unter <code>deploy/umbrel/</code>.</li>
      <li><strong>Proxmox VE</strong>: Einzeiler auf dem Host legt einen Debian-LXC an:</li>
    </ul>
    <pre><code>bash -c "$(wget -qO- https://raw.githubusercontent.com/fgilde/hausverwaltung/main/deploy/proxmox/install.sh)"</code></pre>
    <h3>Backup &amp; Wiederherstellung</h3>
    <p><code>deploy/backup.sh</code> sichert Datenbank, alle Tabellen als CSV, Dokumente und Konfiguration (inkl. <code>AUTH_SECRET</code>) in ein Archiv mit Manifest und Prüfsummen und spielt jedes Backup probeweise in eine Wegwerf-Datenbank ein. <code>backup.sh restore DATEI</code> stellt wieder her (mit Sicherheits-Backup vorher). Die Proxmox-Installation sichert täglich automatisch nach <code>/var/lib/havewa/backups</code>; bei Docker per Cron einplanen. Archive vom Rechner wegkopieren.</p>
    <p>Details in der <a href="https://github.com/fgilde/hausverwaltung#readme" target="_blank" rel="noreferrer">README</a>.</p>
    <p><strong>Nur SSO:</strong> <code>AUTH_PASSWORD_LOGIN=false</code> schaltet die Anmeldung per E-Mail/Passwort ab (wirkt nur mit eingerichtetem OIDC). <code>OIDC_AUTO_LOGIN=true</code> leitet die Login-Seite sofort zum Identity Provider weiter; <code>/login?local=1</code> zeigt die normale Seite.</p>
    <p>Der OIDC-Login sendet <code>state</code> und PKCE mit (z. B. für Pocket ID).</p>`,
  en: `
    <h2>Install &amp; hosting</h2>
    <p>HaVeWa runs as a Docker image (<code>ghcr.io/fgilde/hausverwaltung:latest</code>) with PostgreSQL. Migrations and the optional bootstrap run automatically on start.</p>
    <p>Besides <code>latest</code>, every image is tagged with its version, e.g. <code>0.4.0.92</code> (version + build number, exactly as shown at the bottom left of the app), plus <code>0.4.0</code>, <code>0.4</code> and <code>sha-&lt;commit&gt;</code>. To control updates yourself, pin one of these instead of <code>latest</code>.</p>
    <h3>Environment variables</h3>
    <table>
      <tr><th>Variable</th><th>Purpose</th></tr>
      <tr><td><code>DATABASE_URL</code></td><td>Postgres connection</td></tr>
      <tr><td><code>AUTH_SECRET</code></td><td>Session secret (<code>openssl rand -base64 32</code>)</td></tr>
      <tr><td><code>SEED_DEMO</code></td><td><code>true</code> = demo data on first start</td></tr>
      <tr><td><code>ADMIN_EMAIL</code> / <code>ADMIN_PASSWORD</code></td><td>create admin directly (skip wizard)</td></tr>
      <tr><td><code>TENANT_NAME</code></td><td>property-management name</td></tr>
      <tr><td><code>OIDC_ISSUER</code> / <code>OIDC_CLIENT_ID</code> / <code>OIDC_CLIENT_SECRET</code> / <code>OIDC_NAME</code></td><td>optional OIDC/SSO (see below)</td></tr>
    </table>
    <h3>OIDC / SSO</h3>
    <p>Sign in via an identity provider (Authentik, Keycloak …). When the <code>OIDC_*</code> variables are set, the login shows a "Sign in with &lt;name&gt;" button. For safety <strong>only existing users</strong> can sign in (matched by email); role and tenant come from the existing user — no auto-provisioning. IdP redirect URI: <code>https://&lt;DOMAIN&gt;/api/auth/callback/oidc</code>.</p>
    <h3>Home servers</h3>
    <ul>
      <li><strong>Unraid</strong>: Docker template <code>deploy/unraid/havewa.xml</code> + Postgres from Community Apps.</li>
      <li><strong>Umbrel</strong>: app definition under <code>deploy/umbrel/</code>.</li>
      <li><strong>Proxmox VE</strong>: one-liner on the host creates a Debian LXC:</li>
    </ul>
    <pre><code>bash -c "$(wget -qO- https://raw.githubusercontent.com/fgilde/hausverwaltung/main/deploy/proxmox/install.sh)"</code></pre>
    <h3>Backup &amp; restore</h3>
    <p><code>deploy/backup.sh</code> saves the database, every table as CSV, the documents and the configuration (incl. <code>AUTH_SECRET</code>) into one archive with a manifest and checksums, and test-restores every backup into a scratch database. <code>backup.sh restore FILE</code> puts it back (after a safety backup). The Proxmox install backs up daily to <code>/var/lib/havewa/backups</code>; with Docker, schedule it via cron. Copy the archives off the machine.</p>
    <p>Details in the <a href="https://github.com/fgilde/hausverwaltung#readme" target="_blank" rel="noreferrer">README</a>.</p>
    <p><strong>SSO only:</strong> <code>AUTH_PASSWORD_LOGIN=false</code> disables email/password sign-in (only with OIDC configured). <code>OIDC_AUTO_LOGIN=true</code> sends the login page straight to the identity provider; <code>/login?local=1</code> shows the normal page.</p>
    <p>OIDC sign-in sends <code>state</code> and PKCE (e.g. for Pocket ID).</p>`
},

faq: {
  de: `
    <h2>FAQ</h2>
    <h3>Miete oder WEG — beides?</h3>
    <p>Ja. Pro Objekt wählst du die Verwaltungsart. Miet- und WEG-Objekte laufen im selben Mandanten nebeneinander.</p>
    <h3>Kann ich ohne Internet/Cloud betreiben?</h3>
    <p>Ja — komplett selbst gehostet (Docker, Unraid, Umbrel, Proxmox). Es werden keine externen Dienste benötigt; KI und E-Mail sind optional.</p>
    <h3>Sind meine Daten getrennt?</h3>
    <p>Ja, alles ist mandanten-getrennt; API/MCP-Zugriff ist auf den Mandanten des Tokens beschränkt.</p>
    <h3>Wo ändere ich Sprache/Design?</h3>
    <p>Sprache oben rechts (DE/EN). Theme-Farbe und Logo unter <em>Einstellungen → Allgemein</em>; „Zurücksetzen“ entfernt die eigene Farbe wieder.</p>
    <h3>Etwas fehlt oder klemmt?</h3>
    <p>Bitte ein <a href="https://github.com/fgilde/hausverwaltung/issues" target="_blank" rel="noreferrer">GitHub-Issue</a> öffnen.</p>`,
  en: `
    <h2>FAQ</h2>
    <h3>Rental or HOA — both?</h3>
    <p>Yes. You pick the management type per property. Rental and HOA properties live side by side in one tenant.</p>
    <h3>Can I run it without internet/cloud?</h3>
    <p>Yes — fully self-hosted (Docker, Unraid, Umbrel, Proxmox). No external services required; AI and email are optional.</p>
    <h3>Is my data separated?</h3>
    <p>Yes, everything is tenant-separated; API/MCP access is scoped to the token's tenant.</p>
    <h3>Where do I change language/theme?</h3>
    <p>Language top right (DE/EN). Theme colour and logo under <em>Settings → General</em>.</p>
    <h3>Something missing or broken?</h3>
    <p>Please open a <a href="https://github.com/fgilde/hausverwaltung/issues" target="_blank" rel="noreferrer">GitHub issue</a>.</p>`
}

};
