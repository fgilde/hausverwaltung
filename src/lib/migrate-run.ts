import "server-only";
import type { Prisma, PersonType, PropertyType, ManagementType, UnitType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeEnum, PROPERTY_TYPE_MAP, MANAGEMENT_MAP, UNIT_TYPE_MAP } from "@/lib/import-columns";
import { parseSalutation } from "@/lib/greeting";
import { type Mapping, type MigrateField, parseImportDate, parseImportNumber, splitName } from "@/lib/migrate-fields";

// Datenübernahme: eine Tabelle zeilenweise übernehmen. Jede Zeile legt an, was in ihr steht und noch fehlt
// (Objekt → Gebäude → Einheit → Person → Mietvertrag bzw. Eigentum). Vorhandenes wird wiederverwendet,
// nie überschrieben: derselbe Export lässt sich gefahrlos erneut einlesen.

export type MigrateIssue = {
  row: number; // Zeilennummer in der Datei (Kopf = 1)
  code: "propertyMissing" | "unitMissing" | "invalid" | "assumedStart" | "empty";
  field?: MigrateField;
  value?: string;
};
const KINDS = ["properties", "units", "persons", "leases", "owners"] as const;
type Kind = (typeof KINDS)[number];
export type MigrateResult = { created: Record<Kind, number>; existing: Record<Kind, number>; issues: MigrateIssue[]; rows: number };
export type MigrateOptions = {
  defaultBuilding: string;
  /** Objekt für Zeilen ohne Objektspalte (z. B. Mieterliste eines Hauses) */
  propertyId?: string | null;
  /** Probelauf: alles rechnen, nichts speichern */
  dryRun?: boolean;
};

const PERSON_TYPE_MAP: Record<string, PersonType> = {
  mieter: "MIETER", mieterin: "MIETER", tenant: "MIETER", bewohner: "MIETER", nutzer: "MIETER",
  eigentuemer: "EIGENTUEMER", eigentümer: "EIGENTUEMER", eigentümerin: "EIGENTUEMER", owner: "EIGENTUEMER", weg: "EIGENTUEMER",
  interessent: "INTERESSENT", handwerker: "HANDWERKER", dienstleister: "HANDWERKER", lieferant: "HANDWERKER", firma: "HANDWERKER",
  makler: "MAKLER", bank: "BANK",
};

const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
class Rollback extends Error {}

export async function runMigration(rows: string[][], map: Mapping, tenantId: string, opts: MigrateOptions): Promise<MigrateResult> {
  const zero = () => Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
  const res: MigrateResult = { created: zero(), existing: zero(), issues: [], rows: Math.max(0, rows.length - 1) };
  try {
    await prisma.$transaction((tx) => run(tx, rows, map, tenantId, opts, res), { timeout: 600_000, maxWait: 20_000 });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return res;
}

async function run(tx: Prisma.TransactionClient, rows: string[][], map: Mapping, tenantId: string, opts: MigrateOptions, res: MigrateResult) {
  // Bestand einmal laden, danach im Speicher fortschreiben
  const [properties, units, persons, leases, owners] = await Promise.all([
    tx.property.findMany({ where: { tenantId }, select: { id: true, name: true, importRef: true, management: true, buildings: { select: { id: true, name: true } } } }),
    tx.unit.findMany({ where: { tenantId }, select: { id: true, label: true, buildingId: true, building: { select: { propertyId: true } } } }),
    tx.person.findMany({ where: { tenantId }, select: { id: true, firstName: true, lastName: true, email: true, importRef: true } }),
    tx.lease.findMany({ where: { tenantId }, select: { id: true, unitId: true, startDate: true, renters: { select: { personId: true } } } }),
    tx.owner.findMany({ where: { tenantId }, select: { unitId: true, personId: true } }),
  ]);
  type Prop = { id: string; management: ManagementType };
  const propByRef = new Map<string, Prop>();
  const propByName = new Map<string, Prop>();
  const buildingId = new Map<string, string>(); // propertyId|name
  for (const p of properties) {
    if (p.importRef) propByRef.set(key(p.importRef), p);
    propByName.set(key(p.name), p);
    for (const b of p.buildings) buildingId.set(`${p.id}|${key(b.name)}`, b.id);
  }
  const unitByLabel = new Map(units.map((u) => [`${u.building.propertyId}|${key(u.label)}`, u.id])); // propertyId|label
  const personByRef = new Map(persons.filter((p) => p.importRef).map((p) => [key(p.importRef!), p.id]));
  const personKey = (first: string, last: string, email?: string | null) => `${key(last)}|${key(first)}|${key(email ?? "")}`;
  const personByName = new Map<string, string>();
  for (const p of persons) {
    personByName.set(personKey(p.firstName, p.lastName, p.email), p.id);
    if (!personByName.has(personKey(p.firstName, p.lastName))) personByName.set(personKey(p.firstName, p.lastName), p.id);
  }
  const leaseKey = (unitId: string, start: Date) => `${unitId}|${start.toISOString().slice(0, 10)}`;
  const leaseBy = new Map(leases.map((l) => [leaseKey(l.unitId, l.startDate), { id: l.id, renters: new Set(l.renters.map((r) => r.personId)) }]));
  const rentedBy = new Set(leases.flatMap((l) => l.renters.map((r) => `${l.unitId}|${r.personId}`)));
  const ownedBy = new Set(owners.map((o) => `${o.unitId}|${o.personId}`));
  const fallbackProperty = opts.propertyId ? (properties.find((p) => p.id === opts.propertyId) ?? null) : null;
  const firstOfMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));

  for (const [i, r] of rows.entries()) {
    if (i === 0) continue;
    const row = i + 1;
    const get = (f: MigrateField) => {
      const c = map[f];
      return c !== undefined && c >= 0 ? (r[c] ?? "").trim() : "";
    };
    const issue = (code: MigrateIssue["code"], field?: MigrateField, value?: string) => res.issues.push({ row, code, ...(field ? { field } : {}), ...(value ? { value } : {}) });
    const num = (f: MigrateField): number | null => {
      const raw = get(f);
      if (!raw) return null;
      const n = parseImportNumber(raw);
      if (n == null || n < 0) issue("invalid", f, raw);
      return n != null && n >= 0 ? n : null;
    };
    const date = (f: MigrateField): Date | null => {
      const raw = get(f);
      if (!raw) return null;
      const d = parseImportDate(raw);
      if (!d) issue("invalid", f, raw);
      return d;
    };
    let touched = false;

    // --- Objekt ---
    const pRef = get("propertyRef");
    const pName = get("propertyName");
    let prop: Prop | null = (pRef && propByRef.get(key(pRef))) || (pName && propByName.get(key(pName))) || null;
    if (prop) res.existing.properties++;
    else if (pRef || pName) {
      const name = pName || `Objekt ${pRef}`;
      prop = await tx.property.create({
        data: {
          tenantId, name, importRef: pRef || null,
          street: get("propertyStreet") || "-", zip: get("propertyZip") || "-", city: get("propertyCity") || "-",
          type: normalizeEnum(get("propertyType"), PROPERTY_TYPE_MAP, "WOHNEN") as PropertyType,
          management: normalizeEnum(get("management"), MANAGEMENT_MAP, "MIET") as ManagementType,
        },
        select: { id: true, management: true },
      });
      if (pRef) propByRef.set(key(pRef), prop);
      propByName.set(key(name), prop);
      res.created.properties++;
    } else prop = fallbackProperty;
    if (pRef || pName) touched = true;

    // --- Einheit ---
    const label = get("unitLabel");
    let unitId: string | null = null;
    if (label) {
      touched = true;
      if (!prop) issue("propertyMissing", "unitLabel", label);
      else {
        unitId = unitByLabel.get(`${prop.id}|${key(label)}`) ?? null;
        if (unitId) res.existing.units++;
        else {
          const bName = get("building") || opts.defaultBuilding;
          let bId = buildingId.get(`${prop.id}|${key(bName)}`);
          if (!bId) {
            bId = (await tx.building.create({ data: { tenantId, propertyId: prop.id, name: bName }, select: { id: true } })).id;
            buildingId.set(`${prop.id}|${key(bName)}`, bId);
          }
          const rooms = num("rooms");
          const u = await tx.unit.create({
            data: {
              tenantId, buildingId: bId, label,
              type: normalizeEnum(get("unitType"), UNIT_TYPE_MAP, "WOHNUNG") as UnitType,
              area: num("area") ?? 0, rooms: rooms != null && rooms < 1000 ? rooms : null, mea: num("mea"),
            },
            select: { id: true },
          });
          unitId = u.id;
          unitByLabel.set(`${prop.id}|${key(label)}`, unitId);
          res.created.units++;
        }
      }
    }

    // --- Person ---
    const company = get("company");
    let { firstName, lastName } = { firstName: get("firstName"), lastName: get("lastName") };
    if (!lastName && get("fullName")) ({ firstName, lastName } = firstName ? { firstName, lastName: get("fullName") } : splitName(get("fullName")));
    if (!lastName && company) lastName = company;
    const personRef = get("personRef");
    const wantsLease = !!(get("leaseStart") || get("rentCold") || get("prepayNk") || get("prepayHk"));
    const rawType = PERSON_TYPE_MAP[key(get("personType"))];
    let personId: string | null = null;
    if (lastName) {
      touched = true;
      const email = get("email") || null;
      personId = (personRef && personByRef.get(key(personRef))) || personByName.get(personKey(firstName, lastName, email)) || (!email && personByName.get(personKey(firstName, lastName))) || null;
      if (personId) res.existing.persons++;
      else {
        const address = [get("personStreet"), [get("personZip"), get("personCity")].filter(Boolean).join(" ")].filter(Boolean).join("\n");
        const type: PersonType = rawType ?? (wantsLease ? "MIETER" : unitId && prop?.management === "WEG" ? "EIGENTUEMER" : "SONSTIGE");
        const p = await tx.person.create({
          data: {
            tenantId, firstName, lastName, type, importRef: personRef || null,
            salutation: parseSalutation(get("salutation")) ?? (company && lastName === company ? "FIRMA" : null),
            email: email && /.+@.+\..+/.test(email) ? email : null,
            phone: get("phone") || null, address: address || null,
            iban: get("iban").replace(/\s/g, "") || null, accountHolder: get("accountHolder") || null,
            note: [get("note"), company && lastName !== company ? company : ""].filter(Boolean).join(" · ") || null,
          },
          select: { id: true },
        });
        personId = p.id;
        if (personRef) personByRef.set(key(personRef), personId);
        personByName.set(personKey(firstName, lastName, email), personId);
        if (!personByName.has(personKey(firstName, lastName))) personByName.set(personKey(firstName, lastName), personId);
        res.created.persons++;
      }
    }

    // --- Mietvertrag bzw. Eigentum ---
    const asOwner = rawType === "EIGENTUEMER" || (!wantsLease && !rawType && prop?.management === "WEG");
    if (personId && unitId && asOwner) {
      if (ownedBy.has(`${unitId}|${personId}`)) res.existing.owners++;
      else {
        await tx.owner.create({ data: { tenantId, unitId, personId } });
        ownedBy.add(`${unitId}|${personId}`);
        res.created.owners++;
      }
    } else if (personId && wantsLease) {
      if (!unitId) issue("unitMissing", "unitLabel");
      else if (rentedBy.has(`${unitId}|${personId}`)) res.existing.leases++;
      else {
        let start = date("leaseStart");
        if (!start) {
          // ohne Beginn im Export: laufender Monat, damit Sollstellungen nicht rückwirkend entstehen
          start = firstOfMonth;
          issue("assumedStart", "leaseStart");
        }
        const end = date("leaseEnd");
        const open = leaseBy.get(leaseKey(unitId, start));
        if (open) {
          // weiterer Mieter desselben Vertrags (eine Zeile je Person)
          await tx.renter.create({ data: { tenantId, leaseId: open.id, personId } });
          open.renters.add(personId);
        } else {
          const nk = num("prepayNk");
          const hk = num("prepayHk");
          const deposit = num("deposit");
          const count = num("personCount");
          const l = await tx.lease.create({
            data: {
              tenantId, unitId, startDate: start, endDate: end && end >= start ? end : null,
              rentCold: num("rentCold") ?? 0, personCount: count != null && count >= 1 && count < 100 ? Math.round(count) : 1,
              renters: { create: [{ tenantId, personId }] },
              components: {
                create: [
                  ...(nk ? [{ tenantId, type: "NEBENKOSTEN" as const, amount: nk }] : []),
                  ...(hk ? [{ tenantId, type: "HEIZKOSTEN" as const, amount: hk }] : []),
                ],
              },
              ...(deposit ? { deposit: { create: { tenantId, type: "BAR" as const, amount: deposit, note: "Aus Datenübernahme, Art der Kaution prüfen" } } } : {}),
            },
            select: { id: true },
          });
          leaseBy.set(leaseKey(unitId, start), { id: l.id, renters: new Set([personId]) });
          res.created.leases++;
        }
        rentedBy.add(`${unitId}|${personId}`);
      }
    }
    if (!touched) issue("empty");
  }
  if (opts.dryRun) throw new Rollback();
}
