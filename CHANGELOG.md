# Changelog

Alle nennenswerten Änderungen an HaVeWa. Docker-Images tragen die Version aus `package.json`
plus Build-Nummer (z. B. `0.4.2.170`), dazu `0.4.2`, `0.4` und `latest`.

## 0.6.0 - 2026-12-27

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Die Migrationen laufen beim Start automatisch.
- **Alle Benutzer mit Passwort müssen sich einmal neu anmelden** (#239).
- Neue Passwörter brauchen mindestens 10 Zeichen, bestehende funktionieren weiter.
- Login-Begrenzung: 10 Fehlversuche je Konto und IP, 50 je IP in 15 Minuten. Läuft HaVeWa hinter mehr als einem eigenen
  Reverse-Proxy, `TRUSTED_PROXY_HOPS` auf deren Anzahl setzen.
- Umlage nach Personen rechnet jetzt in **Personenmonaten** statt nach Tagen des Jahres. Beträge noch nicht
  festgeschriebener Abrechnungen mit Wechsel im Jahr können sich um kleine Beträge ändern; bei festgeschriebenen kann
  deshalb der Hinweis auf eine Abweichung erscheinen, ihr Stand bleibt unverändert.
- Stellplätze und Keller zählen bei der Umlage nach Personen nicht mehr mit (außer das Objekt hat nur solche). Das
  verschiebt die Anteile der Wohnungen in offenen Abrechnungen.
- Mitbewohner mit eingetragenem Auszug: bitte einmal prüfen, ob die Personenzahl nach dem Auszug stimmt. In 0.5.x wurde
  der Auszug nur auf Wunsch mitgezählt, das lässt sich nicht in jedem Fall nachträglich erkennen.

### Neu
- **Umlageschlüssel je Objekt:** Übersicht, eigene Schlüssel mit Verlauf, Heizfläche und Zimmer, zwei Schlüssel je
  Kostenart, Vorgabe je Konto (#224, PR #253 von @lupsch)
- **Verträge** mit Versorgern und Dienstleistern: Fristen, Zahlungen, Betragsverlauf (#225, PR #253 von @lupsch)
- **§ 35a EStG** in der Einzelabrechnung (#226, PR #253 von @lupsch)
- **Umsatz-Assistent** neu: Liste und Detail, Status, Vorschläge, Rückgängig, offene Posten je Mieter (PR #254 von @lupsch)
- Umsätze auf mehrere Konten aufteilen, „Zur Prüfung“ mit Wiedervorlage (PR #260 von @lupsch)
- Notizen am Mietvertrag (#249, PR #255 von @lupsch)
- Kosten und Hauptzähler einem Gebäude zuordnen (#245, PR #246 von @Antiheld86)
- Grundbuch in der Hausakte: Flurstücke, Abteilung II/III, Erwerb, Bodenrichtwert (#274, PR #275 von @lupsch)
- Fotos, Rechnungen und Kommentare an der Maßnahme, Hausakte im Menü (PR #259 von @lupsch)
- Dashboard-Kacheln führen zu ihren Listen, Zeilen anklickbar, Summen bei Mietverträgen (PR #258 von @lupsch)
- Mieterhöhung mit Prozent und begrenzendem Faktor (PR #257 von @lupsch)
- Ukrainische Hrywnja (UAH) als Währung (PR #266 von @BFenix)
- `AI_REASONING_EFFORT` für OpenAI-kompatible Anbieter (PR #250 von @timemaster5)
- Abrechnung: Positionen aus dem Vorjahr übernehmen, Betrag direkt in der Tabelle ändern (#290)
- Abrechnung: Zählerstände mit Datum und Zählernummer in der Einzelabrechnung (#283)
- Abrechnung: Spalte Mieter, Summe Mieter gegen Leerstand und Gesamtkosten, Hinweis bei abweichender Summe der
  Festanteile, Mieternamen bei den Festanteilen (#267, #282, #286, #288, #289)
- Abrechnung: interner Kommentar je Kostenposition, der nie beim Mieter erscheint (#267)
- Kostenarten Allgemeinstrom (#279) und Schnee- und Eisbeseitigung (#267); Auswahl alphabetisch (#280)
- Halbe Personen, z. B. 2,5 (#278)
- E-Mail-Entwürfe im Postausgang bearbeiten; API/MCP: `send_email` mit `draft`, `update_email_draft` (#244)
- Mietminderungen über REST-API und MCP (#265)
- Einheit: Zähler filtern (aktiv, ausgebaut, alle), Datumsformat, „Akte der Einheit“ (#240)
- Objekt: Spalte „Mieter aktuell“ (#271)
- Briefkopf mit Name und Kontakt lässt sich abschalten (Einstellungen → Abrechnungs-Standards) (#242)

### Geändert
- „Personen“ ist wieder ein eigener Hauptmenüpunkt (#241, PR #251 von @lupsch)
- Einzelabrechnung ohne interne Kontoverweise, Zeitanteil nur bei unterjähriger Mietzeit (PR #252 von @lupsch)

### Behoben
- Sicherheit: Sitzungen werden bei jeder Anfrage gegen die Datenbank geprüft, Anmeldung begrenzt, HTML aus der API
  bereinigt (PR #239 von @Antiheld86)
- Abrechnung warnt, wenn alle Mieter ausgezogen sind, der Mietvertrag aber kein Ende hat (#287)
- Mitbewohner löschen nimmt die Personenzahl zurück (#227, PR #256 von @lupsch)
- Brief bearbeiten: kein Begrüßungs-Kasten ohne Wirkung (#236, PR #237 von @Antiheld86)
- API speichert Listen wie `tags` nicht mehr als JSON-Text (PR #273 von @lupsch)
- Ausgabenregeln: „nicht umlagefähig“ an der Regel gilt immer; die Jahresrechnung zu Abschlägen übernimmt den Schlüssel
- Gutschrift nur für eine Wohnung kommt beim Mieter an (wurde bisher nicht verteilt)
- Ein Gebäude mit eigenen Kostenpositionen lässt sich nicht löschen, sonst trügen die übrigen Häuser dessen Kosten

## 0.5.1 – 2026-12-17

### Behoben
- Mietminderung: schon erzeugte Sollstellungen werden beim Anlegen, Ändern und Löschen einer Minderung nachgezogen
  (von Hand geänderte bleiben) (#228)
- Mietminderung der Warmmiete wirkt auf die ganze Bruttomiete (BGH VIII ZR 223/10): Kaltmiete und Vorauszahlung
  sinken im gleichen Verhältnis, und in der Betriebskostenabrechnung werden die Kosten des Mieters um dieselbe Quote
  gekürzt (eigene Zeile in der Einzelabrechnung). Vorher wurde die Minderung über die Abrechnung wieder aufgehoben.
  Minderung nur der Kaltmiete lässt Vorauszahlung und Betriebskosten unberührt. Betrifft nur noch nicht
  festgeschriebene Abrechnungen.
- Mitbewohner: Ein geändertes Ein- oder Auszugsdatum verschiebt die Personenzahl nicht mehr doppelt (#227)
- Anlage V und Rendite: verrechnete oder ausgezahlte Guthaben aus der Betriebskostenabrechnung mindern die Umlagen
  im Jahr der Erstattung (#201)
- Abrechnung per E-Mail geht an die aktuelle Adresse des Mieters, nicht an die vom Tag des Festschreibens (#201)
- Ausgabenregeln rückwirkend anwenden: festgeschriebene Abrechnungsjahre bleiben unberührt, eine von Hand erfasste
  Kostenposition gleicher Art und Höhe wird übernommen statt doppelt angelegt (#192)
- Bankimport: Eine Zahlung, die nicht verteilt werden konnte, verbraucht keine offenen Beträge mehr für die nächste
  Buchung desselben Laufs

### Intern
- Szenario-Test gegen eine echte Datenbank mit von Hand gerechneten Beträgen (Sollstellungen, Bankimport,
  Abrechnung nach Soll und Ist, abweichender Zeitraum, Mieterwechsel im Monat, Anlage V, Rendite):
  `HAVEWA_DB_TEST=1 npx vitest run src/server/scenario.db.test.ts`

## 0.5.0 – 2026-12-17

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Diese Version bringt viele neue Migrationen mit, sie laufen beim Start automatisch.
- Sicherheits-Update: `next` 16.5, `next-auth` beta.32, `nodemailer` 10 und weitere Abhängigkeiten; das Image spielt beim
  Bau die Debian-Sicherheitsupdates ein (#183, PR #169 von @Antiheld86).
- CasaOS: Das Paket liefert kein gemeinsames `AUTH_SECRET` mehr aus. Neue Installationen erzeugen beim ersten Start ein
  eigenes (`storage/.auth_secret`, mitsichern). Wer noch den alten mitgelieferten Wert nutzt, bekommt eine Warnung im Log
  und sollte selbst ein neues Secret setzen; danach neu anmelden und SMTP-, IMAP-, Bank- und KI-Zugangsdaten neu eingeben.
- Seitenleiste: Hauptpunkte mit aufklappbaren Unterpunkten, einige Seiten sind umgezogen (z. B. Einheiten unter Objekte,
  Personen unter Mietverträge).
- Personen und Mietverträge öffnen mit den aktiven Einträgen; „Alle“ steht als Filter daneben.
- Kündigungsfrist im Mieterwechsel: Samstage zählen bei den drei Werktagen mit (BGH VIII ZR 206/04).
- Gelöschte Bankumsätze aus dem automatischen Abruf kommen beim nächsten Abruf wieder. Dauerhaft ausblenden über
  „ohne Zuordnung erledigt“ im Umsatz-Assistenten.
- Gezahlte NK-Vorauszahlungen zählen in der Abrechnung in voller Höhe, auch wenn mehr als die Sollstellung gezahlt wurde.

### Neu
- **Datenübernahme aus anderen Systemen:** Assistent unter Verwaltung → Datenübernahme und direkt aus der Ersteinrichtung.
  Liest die Access-Datenbank von Domus 1000 (`HV-DAT.mdb`/`.accdb`, alle Tabellen), Excel (.xlsx), CSV/TXT und den
  Zensus-2022-Export; Hinweise zum Export für Domus 4000, Immoware24, Win-CASA, casavi und andere. Spalten werden erkannt
  und lassen sich zuordnen; eine Zeile kann Objekt, Einheit, Person und Mietvertrag zugleich enthalten. Probelauf ohne
  Speichern, Vorhandenes wird nie überschrieben, erneutes Einlesen erzeugt keine Dubletten.
- Abweichender Abrechnungszeitraum je Objekt (z. B. 01.05.–30.04.), Leistungszeitraum je Kostenposition (#154, @lupsch)
- Fristenkalender und Kalender-Abo (ICS) für Outlook, Google und Apple (#188, @lupsch)
- Kaution: Raten als Sollstellungen, Obergrenze, Kautionsabrechnung und Übersicht (#189, @lupsch)
- Rendite und Finanzierung je Objekt: Kaufpreis, Darlehen, Cashflow, Kennzahlen (#190, @lupsch)
- Gesellschafter einer GbR bzw. Eigentümergemeinschaft: Anteile, Einlagen, Entnahmen, Auslagen (#191, @lupsch)
- Regeln für wiederkehrende Ausgaben beim Bankabruf (#192, @lupsch)
- Mieterhöhung nach Mietspiegel: Vergleichsmiete, Vorschlag und Begründung (#193, @lupsch)
- Wohnungsakte (Ausstattung, Maßnahmen mit Kosten, Fotos, Grundrisse) und Hausakte am Objekt, Handwerker mit Anschrift
  und Buchungen (#194, #207, @lupsch)
- Mieterwechsel-Assistent mit Checkliste und Übergabeprotokollen samt Zählerständen; neue Miete mit Vormiete,
  Mietspiegel und Mietpreisbremse (#195, #210, @lupsch)
- Sortieren, Suchen und Filtern in allen Tabellen, CSV-Export der Ansicht (#196, @lupsch)
- Teil- und Überzahlungen automatisch auf Miete und Nebenkosten verteilen (#197, @lupsch)
- Betriebskostenabrechnung festschreiben, Guthaben verrechnen oder auszahlen, neue Vorauszahlung, Prüfung vor dem
  Versand und Jahresübersicht (#201, @lupsch)
- Eigener Kontenplan, Einnahmen-Ausgaben-Übersicht je Objekt, Einzelbuchungen unter einer Kostenposition, abziehbarer
  Anteil für die Anlage V, Vorgaben für Umlagefähigkeit und Schlüssel je Konto; Kontenplan über MCP (#202–#206, @lupsch)
- Umsatz-Assistent: Bankumsätze einzeln zuordnen, automatisch übernommene getrennt bestätigen (#223, @lupsch)
- Mitbewohner am Mietvertrag mit Ein- und Auszug (#227), Mietminderung, die auf die Sollstellung wirkt (#228, @lupsch)
- Dashboard-Kacheln je Benutzer wählen und sortieren (#229), Seitenleiste mit Unterpunkten (#230, @lupsch)
- Briefe als Entwurf speichern und vor dem Versand bearbeiten (#172), Mandanten in der Liste bearbeiten und eigene
  Kontakt-E-Mail auf Briefen (#171), Anrede an Personen und anpassbare Begrüßung in Briefen, Serienbriefen und Mails
  (#170, alle @Antiheld86)
- Schweizer Franken (CHF) als Währung (#208, @554cxe92)
- Standardsprache der Instanz über `HAVEWA_DEFAULT_LOCALE` (@timemaster5)
- Eigentümerportal: wirtschaftliche Übersicht je Mietobjekt für den eingetragenen Vermieter bzw. Beteiligte
  (Kaltmiete, nicht umlagefähige Kosten, Reinertrag, Cashflow, Belegung) (#185, erster Schritt)
- Suche öffnet die Personenseite; Dev-Server im Netzwerk über `ALLOWED_DEV_ORIGINS` (@ronetix)

### Behoben
- Betriebskostenabrechnung erscheint im Mieterportal, auch für Mitmieter (#198)
- Veraltete Sitzung nach Zurücksetzen der Datenbank: Abmeldung mit Hinweis statt Serverfehler (#187)
- Hydration-Fehler bei Dialog- und Menü-Triggern: Base UI 1.9 (#173, @ronetix)
- Bank-Abruf: Eine schon erfasste Zahlung verdeckt nicht mehr die gleich hohe Zahlung eines anderen Zahlers am selben
  Tag; auch von Hand erfasste Zahlungen werden als schon vorhanden erkannt
- CSV-Import von Personen: unbekannte Anrede (Dr., Eheleute …) überspringt die Zeile nicht mehr

## 0.4.10 – 2026-12-10

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Zwei neue Migrationen laufen beim Start automatisch.
- Volltextsuche: Nach dem Start liest HaVeWa den Text aller vorhandenen Dokumente einmal im Hintergrund ein
  (PDF-Textlayer und Textdateien). Bei vielen Dokumenten dauert das ein paar Minuten, die Suche findet sie danach (#157).
- Zähler können jetzt auch direkt am Objekt hängen (`unitId` leer, `propertyId` gesetzt). Wer die API nutzt: `list_meters`
  liefert für diese Zähler `unit: null` (#162).

### Neu
- Mieterhöhung mit Zustimmung (§ 558 BGB) am Mietvertrag: Begründung Pflicht, Prüfung von Sperrfrist (15 Monate) und
  Kappungsgrenze (20 %, je Objekt auf 15 % umstellbar), Anfrage per E-Mail oder Brief, Zugang aus E-Mail-Versand bzw.
  Briefzustellung oder von Hand, Überlegungsfrist und Beginn der neuen Miete berechnet, Status Entwurf/angefragt/
  zugestimmt/abgelehnt/keine Antwort; nach Zustimmung gilt die neue Miete automatisch ab dem berechneten Tag.
  API/MCP: `create_rent_increase`, `answer_rent_increase` (#155)
- Personen direkt im Vertragsdialog anlegen, sie werden als Mieter zugeordnet (#156)
- Volltextsuche in Dokumenten (auch nach Texterkennung): globale Suche mit Textausschnitt, Dokumentenliste,
  API `GET /api/v1/documents?q=` und MCP `list_documents {q}` (#157)
- Personen nach Objekt filtern (#158); Mieter nach aktiven/beendeten Verträgen filtern und Spalte Objekt/Einheit
  (PR #166 von @ronetix)
- Klick auf eine E-Mail-Adresse in Personen öffnet unter Kommunikation eine neue Nachricht an diese Adresse (#159)
- Versicherungen bearbeiten (#160)
- Haupt- und Allgemeinzähler direkt am Objekt; Einbauort (mit Vorschlägen) und Schlagworte je Zähler, beim Tausch
  übernommen; Eichfrist aus dem Eichjahr berechnen (31.12. des Ablaufjahres, Frist je Zählerart als Vorschlag);
  Ablesedialog zeigt Ort und Zählernummer (#162)
- Eine Zahlung mehreren Sollstellungen zuordnen, z. B. Kaltmiete und Nebenkosten getrennt; Zuordnung aus der
  Sollstellung teilt größere Buchungen auf; camt.053-Import und Bank-Sync ordnen Sammelzahlungen eines Vertrags
  und Monats zu; API `assign_payment` (#167, PR #168 von @Antiheld86)
- Anschrift einzeilig eingeben („Musterstraße 1, 12345 Musterort“), wird in Zeilen aufgeteilt gespeichert (#164)

### Behoben
- Betriebskostenabrechnung (PDF): Summenblock wird nicht mehr über zwei Seiten getrennt, keine fast leeren Seiten
  mehr; Schlüsseltext kürzer („MEA: 61,32 von 1.000,00“), damit Zeilen seltener umbrechen (#163)
- Zähler-Seiten zeigen Datumsangaben im eingestellten Format statt JJJJ-MM-TT (#162)
- Dialoge behalten bei einer Fehlermeldung die Eingaben, vorher waren alle Felder danach leer

## 0.4.9 – 2026-12-08

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Eine neue Migration läuft beim Start automatisch.
- Das Image ist durch die Texterkennung (ocrmypdf + Tesseract) rund 190 MB größer. Gescannte PDFs werden ab jetzt
  beim Hochladen automatisch erkannt; abschalten unter Einstellungen → Erweitert. Eigenes Image ohne OCR:
  `docker build --build-arg OCR=false .` (#148)
- Abrechnung: Wasser und Abwasser mit Schlüssel „Verbrauch“ nehmen jetzt die Wasserzähler (kalt + warm), vorher
  die Heiz-/Warmwasserzähler. Gibt es eine Ablesung beim Mieterwechsel, wird der Verbrauch danach geteilt statt
  nach Zeitanteil; Verbrauch im Leerstand trägt dann der Vermieter (#145). Abrechnungen früherer Jahre vor dem
  Versand neu prüfen, wenn dort Zwischenablesungen erfasst sind.

### Neu
- Zählerübersicht je Objekt (Objekt → „Zähler“): alle Zähler, Filter aktiv/ausgebaut, Eichfrist mit Warnung,
  letzte Ablesung, Ablesung erfassen, tauschen, bearbeiten (#145)
- Zähler: Funk-ID, Einbaudatum, Eichfrist; Ablesungen mit Grund (Jahresablesung, Mieterwechsel, Eigentümerwechsel,
  Zählertausch, Zwischenablesung) und Notiz (#145)
- Abrechnung: Verbrauch bei Mieterwechsel nach Zwischenablesung (± 7 Tage um den Wechsel) statt nach Zeitanteil,
  in der Einzelabrechnung als „lt. Ablesung“ ausgewiesen (#145)
- Zählerstände per CSV importieren (Zählernummer oder Funk-ID, Datum, Stand, Grund) mit Spaltenzuordnung und
  Vorlagen; per API/MCP `record_readings` z. B. für Gateways, erneutes Senden legt nichts doppelt an (#146)
- Texterkennung (OCR) für gescannte PDFs: integriert oder externer Dienst (Stirling-PDF wird erkannt), beim
  Upload automatisch, Button in der Dokumentenliste, Operation `ocr_document`; `get_document_text` meldet `ocr: true` (#148)
- `upload_document {url}`: Datei von einer http(s)-URL laden; interne Adressen gesperrt, freigeben mit
  `HAVEWA_UPLOAD_URL_ALLOW_PRIVATE=1` (#148)
- Telefonnummern als `tel:`-Link (Personen, Handwerker), öffnen Telefon-App oder Softphone (#153)

### Behoben
- Aus einer E-Mail übernommene Dokumente: Löschen oder Ersetzen der Datei hat auch den Anhang der E-Mail entfernt

## 0.4.8 – 2026-12-08

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Zwei neue Migrationen laufen beim Start automatisch.
- Staffelmieten gelten jetzt ab ihrem Datum automatisch: Der Hintergrundjob setzt fällige, noch nicht
  angewandte Staffeln beim ersten Lauf nach dem Update auf den Vertrag (#151). Indexanpassungen bleiben manuell.
- Grundsteuer ist jetzt ein Reiter unter „Steuer“ (`/tax/grundsteuer`), der alte Pfad leitet weiter (#152).
- Single Logout mit SSO (#149): Beim IdP die Post-Logout-Redirect-URI `https://<DOMAIN>/de/login` (je Sprache)
  und für die Gegenrichtung die Back-Channel-Logout-URL `https://<DOMAIN>/api/auth/backchannel-logout` eintragen.

### Neu
- Serienbrief: „Neuer Brief“ an alle Mieter (je laufendem Vertrag ein Brief) oder alle Eigentümer eines Objekts,
  Platzhalter je Empfänger, Versand über Pingen oder Deutsche Post oder nur als PDF. Empfänger ohne vollständige
  Anschrift werden übersprungen und genannt.
- Betriebskostenabrechnung per Post: die Einzelabrechnungen eines Objekts als Briefe anlegen und versenden
- Sollstellungen monatlich automatisch anlegen, einmal je Monat (Einstellung unter Erweitert) (#150)
- Staffelmiete: Sollstellungen nehmen die zum Monat gültige Kaltmiete; Mieter bekommen 14 Tage vorher eine
  E-Mail mit dem neuen Betrag (Benachrichtigung „Mieter vor einer Staffelmiete“) (#151)
- Single Logout: Abmelden beendet auch die Sitzung beim Identity Provider, eine Abmeldung beim IdP beendet die
  HaVeWa-Sitzung (OpenID Back-Channel Logout) (#149)
- Dokumente: Datei ersetzen (z. B. nach OCR), id und Verknüpfungen bleiben; in der Oberfläche, per
  `PUT /api/v1/documents/{id}/content` und Operation `replace_document_file`. Datei laden mit API-Token:
  `GET /api/v1/documents/{id}/content`, MCP `get_document_content` (#148)
- Steuer und Grundsteuer in einem Menüpunkt (#152)

## 0.4.7 – 2026-12-04

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Eine neue Migration läuft beim Start automatisch.
- Das Dashboard-Diagramm „Zahlung“ zählt nur noch Eingänge, die einer Sollstellung zugeordnet sind (#137).
- Der camt-Import speichert die Bankreferenz und erkennt Dubletten auch bei anderer Umlaut-Schreibweise (#136).

### Neu
- Sollstellungen bearbeiten: Zeitraum, Fälligkeit, Betrag, Text; Zahlungen und Mahnungen bleiben (#132)
- Zählerwechsel: Endstand alt, Anfangsstand neu, beide verknüpft; die Abrechnung addiert beide Teilverbräuche (#141)
- Einheiten „nicht von mir vermietet“ zählen nicht in Belegung und Leerstand (#138)
- Dokumentkategorie Teilungserklärung (#142)
- API/MCP: Zahlungen zuordnen, lösen und aufteilen (#131), Sollstellungen ändern (#132), Festanteile `unitShares`
  bei Schlüssel CUSTOM (#133), Untergemeinschaften anlegen und Einheiten zuordnen (#134), Kostenpositionen lesen
  (`list_costs`, `GET /api/v1/costs`) und Abrechnung prüfen (`get_statement`) (#135), Zähler und Ablesungen ändern,
  `list_entities` mit `creatable`/`updatable` (#139), Ablesehistorie und Zählerwechsel (`exchange_meter`) (#141),
  Text eines Dokuments lesen (`get_document_text`) (#142)

### Behoben
- Bankimport: dieselbe Buchung aus camt-Datei und FinTS-Programm (Mösingen/Mosingen/Moesingen, ß/ss) wurde doppelt gebucht (#136)
- Breiter Inhalt schob die Kopfzeile aus dem Bild (#140)
- Abrechnung: bei einem Zählerwechsel wurde jeder Teil einzeln aufs Jahr hochgerechnet (#141)
- API: Löschen eines Teilbetrags gibt ihn wie in der Oberfläche an die ursprüngliche Zahlung zurück (#131)

## 0.4.6 – 2026-12-01

### Behoben
- Dialoge blieben nach dem Speichern oft offen, der Speichern-Button hing auf „läuft“, obwohl die
  Änderung gespeichert war. Ursache war die Lade-Anzeige der Verwaltungsseiten (eine Suspense-Grenze),
  an der die Aktualisierung nach dem Speichern hängen blieb. Sie ist entfernt; beim Seitenwechsel
  dreht stattdessen ein kleiner Spinner am angeklickten Menüpunkt.

## 0.4.5 – 2026-12-01

### Update-Hinweise
- Keine Migration. Bei Objekten vom Typ Gewerbe rechnet die CO2-Kostenaufteilung jetzt 50/50 statt
  nach Stufen; Abrechnungen solcher Objekte mit CO2-Angaben können sich ändern (#125).

### Neu
- Ticket-Verlauf in der Instandhaltung: alle Einträge (Oberfläche, Portal, REST-API, MCP) mit Zeit und
  Autor, dazu interne Kommentare, wahlweise mit Benachrichtigung des Melders (#119)

### Behoben
- CO2KostAufG: Nichtwohngebäude (Objekttyp Gewerbe) hälftig nach § 8 statt Stufenmodell (#125)

## 0.4.4 – 2026-12-01

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Eine neue Migration läuft beim Start automatisch und
  ordnet bestehende WEG-Sollstellungen ihrem Mandanten zu.

### Verbessert
- WEG-Sollstellungen je Eigentümer sind direkt dem Mandanten zugeordnet; Liste, Bearbeiten und
  Löschen prüfen den Mandanten unmittelbar (#117, #93)

## 0.4.3 – 2026-12-01

### Sicherheit
- CSV-Exporte (Personen, Mieter, offene Posten, Einheiten, Tickets, Objekte), Import-Vorlagen und die
  Druckansichten von Mahnung und WEG-Abrechnung sind nur noch für die Verwaltung erreichbar. Vorher
  konnten Portal-Konten (Mieter, Eigentümer, Handwerker) über die Export-Adressen die Daten des
  ganzen Mandanten laden, inklusive IBAN und Notizen. **Bitte zeitnah updaten.**

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Eine neue Migration läuft beim Start automatisch.
- Gutschriften (negative Kostenpositionen) werden jetzt umgelegt statt ignoriert (#123).
- Bei Schlüssel MEA wird durch die Gesamt-MEA des Objekts geteilt, wenn die Einheiten zusammen weniger
  haben (#124). Prüft bei Mietobjekten mit MEA-Schlüssel, ob die MEA der Einheiten stimmen.
- Kautionszinsen werden jährlich mitverzinst (§ 551 Abs. 3 BGB) und fallen dadurch etwas höher aus (#129).
- Mahngebühr ab der 1. Mahnung 2,50 € statt 5 €/10 € (#128). Schon erstellte Mahnungen behalten ihre Gebühr.

### Neu
- CO2-Kostenaufteilung nach CO2KostAufG an Heizkosten, mit Ausweis in der Einzelabrechnung (#125)
- Schlüssel Festanteil/Direktbetrag je Einheit und externe Heizkostenabrechnung (ista, Techem …) (#120)
- Eigentümer/Vermieter am Objekt, in Einzelabrechnung und Wohnungsgeberbestätigung (#121, #127)
- Zahlungstext mit Frist, Bankverbindung und Verwendungszweck in der Einzelabrechnung, eigene Texte
  und Brieffuß mit Pflichtangaben in den Einstellungen (#122)
- Warnhinweise bei Heizkosten ohne Verbrauchswerte und ohne CO2-Angaben (#126)
- Mahnung als richtiger Brief mit Absender, Anschrift, Datum und Bankverbindung (#128)
- Platzhalter in Briefvorlagen werden ersetzt, inkl. Anrede, Einheit und Kaltmiete (#130)
- API/MCP: Mitmieter anlegen/entfernen (#118), Ticket-Verlauf, Kommentare und reichere Lesemodelle,
  Personensuche nach Telefon/E-Mail (#119)

## 0.4.2 – 2026-11-30

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Vier neue Migrationen laufen beim Start automatisch.
- Bestehende Mandanten führen weiter Euro, Abrechnungen rechnen weiter mit den vereinbarten Vorauszahlungen.

### Neu
- Abrechnung wahlweise mit tatsächlich gezahlten Vorauszahlungen (Einstellungen → Erweitert) (#113)
- Bankbuchung aufteilen: Überzahlung als Teilbetrag einer weiteren Sollstellung zuordnen (#106)
- Zahlungskennung (z. B. VS) am Mietvertrag, Bankimport ordnet danach zu (#115)
- Buchhaltungswährung je Mandant, Euro oder Tschechische Kronen (#96)
- WEG: monatliche Sollstellungen je Eigentümer für Hausgeld und Rücklage (#116, #93)
- WEG und Eigentümerversammlungen erscheinen im Menü nur, wenn es ein WEG-Objekt gibt (#114)

## 0.4.1 – 2026-11-28

### Update-Hinweise
- Vor dem Update sichern (`deploy/backup.sh`). Neue Migrationen laufen beim Start automatisch.
- Betriebskostenabrechnung: Umlage nach Personen rechnet tagesgenau je Mietverhältnis (#90). Bei
  Ein- oder Auszug mitten im Monat zählt der Zeitanteil nach Tagen statt nach vollen Monaten (#108).
  Abrechnungen mit Mieterwechsel oder Leerstand können deshalb anders ausfallen als vorher.
  Verträge an Monatsgrenzen rechnen unverändert.
- Der Sollstellungslauf stellt angebrochene Monate anteilig nach Tagen (#108).
- Bankimport ordnet Eingänge nur noch automatisch zu, wenn Betrag und Zahler passen (#92).

### Abrechnung
- Einzelabrechnung je Mietverhältnis als PDF mit allen Kostenarten, Schlüsseln, Verteilungsgrundlagen,
  Zeitanteil und Ergebnis; ersetzt die Druckansicht und hängt an der Mail an Mieter (#94, #102)
- Personenzahl mit Änderungen im laufenden Vertrag, Personenzahl 0 möglich (#90, #104)
- Kostenpositionen auf Einheitstypen beschränken, nachträglich bearbeiten (#105, #97)
- Tagesgenauer Zeitanteil bei Mieterwechsel im Monat (#108)
- Betriebskostenpauschale ohne Jahresabrechnung (#110)
- WEG-Vermögensbericht zeigt den Rücklagenstand zum Jahresende (#91)

### Miete und Finanzen
- Mietbestandteile mit „gültig ab/bis“, Vorauszahlung ab Datum ändern (#87, #88)
- Anteilige Miete bei Ein-/Auszug im Monat, Kaltmiete und Nebenkosten auf Wunsch als getrennte Sollstellungen (#108, #109)
- Vorhandene Bankbuchung einer Sollstellung zuordnen, Hinweis wenn der Sollstellungslauf nichts anlegt (#106)
- camt.053-Import überspringt bereits gebuchte Umsätze (#92)
- Steuer: Anlage-V-Übersicht je Objekt und Jahr mit CSV und Druckansicht, AfA am Objekt, Kostenart Schuldzinsen (#103)

### Verwaltung
- Einheitentyp „Zimmer“ (#107)
- Zentrale Notizen mit Formatierung, Anheften und Zuordnung (#89)
- Dokumente an Mietvertrag, Ticket, Wartungsvertrag, Versicherung, Kostenposition oder Notiz (#99)
- Handwerker und Wartungsverträge bearbeitbar (#97)
- Schadensmeldungen: Verlauf, Handwerkertermin und Nachricht an den Melder im Portal (#100)
- Vorlagen mit Formatierung und Überschriften (#98)
- E-Mail-Benachrichtigungen einzeln schaltbar (#80)
- Dokumente bis 100 MB (#85)

### API, Login, Betrieb
- API: `externalId` bei Zahlungen für wiederholbare Importe, PATCH als Teil-Update, mehr Felder beim Lesen (#111)
- Dokumente per API/MCP umhängen, umbenennen, löschen (#86)
- Nur SSO (`AUTH_PASSWORD_LOGIN=false`) und automatische SSO-Weiterleitung (`OIDC_AUTO_LOGIN=true`) (#101)
- OIDC sendet `state` (#112)
- `deploy/backup.sh`: Sicherung mit Testwiederherstellung, Wiederherstellen, Verschlüsselung, Aufbewahrung (#82)

## 0.4.0 – 2026-10-02

- Versionierte Docker-Images (`0.4.0.<build>`, `0.4.0`, `0.4`)
- Finanzen in Tabs mit Seitenumbruch, Bank-Sync mit täglichem Abgleich (Enable Banking)
- Kommunikation: Posteingang per IMAP, Konversationen, Anhänge übernehmen, E-Mail-Verlauf je Kontakt
- WEG: Untergemeinschaften, MEA mit Nachkommastellen, Eigentümeranteile
- Mietverhältnisse je Zeitraum in der Abrechnung (Mieterwechsel im Jahr), anteilige Vorauszahlungen
- Wohnungsgeberbestätigung, gebündelte Mahnungen, Serienmail mit Anhängen
- Kontobewegungen mit Notizen und Belegen, CSV-Import mit Zuordnungsassistent, Postausgang
- Dokumentvorschau, Mehrfachmandanten mit Instanz-Admin, optionaler OIDC/SSO-Login
- Portugiesisch (pt-BR) als Sprache registriert, Dunkelmodus-Korrekturen

## 0.3.0 – 2026-08-16

Erste getaggte Version.

- Miet- und WEG-Verwaltung: Objekte, Einheiten, Personen, Mietverträge, Sollstellungen, Mahnwesen
- Betriebskostenabrechnung (BetrKV, HeizkostenV mit einstellbarem Verbrauchsanteil, Gradtagszahlen)
- Flächenmodell für Gewerbe (m²·Tage), Leerstand und Interessenten
- Kaution, Versicherungen, Grundsteuer, Zensus, Tickets, Kalender, Dokumente, Vorlagen, Zusatzfelder
- DATEV-Export, CSV-Import und -Export
- REST-API mit Bearer-Token, OpenAPI-Referenz und MCP-Server, KI-Assistent mit mehreren Anbietern
- Mieter- und Eigentümerportal, Benachrichtigungen, Audit-Log, DE/EN
