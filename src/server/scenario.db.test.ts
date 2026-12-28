// Durchlauf gegen die echte Datenbank mit von Hand gerechneten Beträgen: Sollstellungen, Zahlungen,
// Betriebskostenabrechnung (Soll und Ist), Festschreiben, Anlage V, Rendite, Mietminderung.
// Läuft nur mit HAVEWA_DB_TEST=1 (braucht DATABASE_URL); legt einen eigenen Mandanten an und löscht ihn wieder.
//   HAVEWA_DB_TEST=1 npx vitest run src/server/scenario.db.test.ts
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { chargeMonth, syncReductionCharges } from "@/lib/api-ops";
import { computeStatement } from "@/server/statements";
import { ensureStatementRun } from "@/server/statement-runs";
import { computeAnlageV } from "@/server/tax";
import { computePropertyYield } from "@/server/yield";

// Anmeldung wird hier nicht gebraucht; next-auth lässt sich außerhalb von Next nicht laden
vi.mock("@/lib/rbac", () => ({ roleAllows: () => true, WRITE_ROLES: [] }));
vi.mock("@/auth", () => ({}));
vi.mock("server-only", () => ({}));

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const on = process.env.HAVEWA_DB_TEST === "1";

describe.skipIf(!on)("Szenario gegen die Datenbank", () => {
  let tenantId = "";
  let propertyId = "";
  let leaseA = "";
  let leaseB = "";

  beforeAll(async () => {
    // gemeinsame Miet-Sollstellung (die Fälle unten rechnen damit); neue Mandanten sind sonst getrennt (#304)
    const tenant = await prisma.tenant.create({ data: { name: "ZZ Szenario-Test", splitRentCharges: false } });
    tenantId = tenant.id;
    const property = await prisma.property.create({ data: { tenantId, name: "Szenariohaus", street: "Testweg 1", zip: "12345", city: "Teststadt" } });
    propertyId = property.id;
    const building = await prisma.building.create({ data: { tenantId, propertyId, name: "Haus" } });
    const unitA = await prisma.unit.create({ data: { tenantId, buildingId: building.id, label: "A", area: 60 } });
    const unitB = await prisma.unit.create({ data: { tenantId, buildingId: building.id, label: "B", area: 40 } });
    const anna = await prisma.person.create({ data: { tenantId, firstName: "Anna", lastName: "Alt" } });
    const bert = await prisma.person.create({ data: { tenantId, firstName: "Bert", lastName: "Neu" } });
    // A: ganzes Jahr, 600 kalt + 100 NK. B: ab 01.07., 400 kalt + 80 NK, davor Leerstand.
    leaseA = (await prisma.lease.create({ data: { tenantId, unitId: unitA.id, startDate: d("2025-01-01"), rentCold: 600 } })).id;
    leaseB = (await prisma.lease.create({ data: { tenantId, unitId: unitB.id, startDate: d("2025-07-01"), rentCold: 400 } })).id;
    await prisma.renter.createMany({ data: [{ tenantId, leaseId: leaseA, personId: anna.id }, { tenantId, leaseId: leaseB, personId: bert.id }] });
    await prisma.rentComponent.createMany({
      data: [
        { tenantId, leaseId: leaseA, type: "NEBENKOSTEN", amount: 100 },
        { tenantId, leaseId: leaseB, type: "NEBENKOSTEN", amount: 80 },
      ],
    });
    await prisma.costEntry.createMany({
      data: [
        { tenantId, propertyId, year: 2025, type: "GRUNDSTEUER", amount: 1000 },
        { tenantId, propertyId, year: 2025, type: "MUELL", amount: 600 },
        { tenantId, propertyId, year: 2025, type: "INSTANDHALTUNG", amount: 500, umlagefaehig: false },
      ],
    });
  });

  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  it("Sollstellungslauf: 12 × 700 für A, 6 × 480 für B, zweiter Lauf legt nichts doppelt an", async () => {
    for (let m = 1; m <= 12; m++) await chargeMonth(tenantId, 2025, m);
    expect(await chargeMonth(tenantId, 2025, 3)).toBe(0);
    const sum = async (leaseId: string) => {
      const r = await prisma.charge.aggregate({ where: { tenantId, leaseId }, _sum: { amount: true }, _count: true });
      return [r._count, Number(r._sum.amount)];
    };
    expect(await sum(leaseA)).toEqual([12, 8400]);
    expect(await sum(leaseB)).toEqual([6, 2880]);
  });

  it("Abrechnung nach Soll: Fläche und Zeitanteil, Leerstand trägt der Eigentümer", async () => {
    const st = await computeStatement(tenantId, propertyId, 2025);
    const a = st.units.find((u) => u.leaseId === leaseA)!;
    const b = st.units.find((u) => u.leaseId === leaseB)!;
    // umlagefähig 1600: A 60/100 = 960; B 40/100 × 6/12 = 320; Leerstand 320
    expect([a.allocated, a.prepayment, a.balance]).toEqual([960, 1200, 240]);
    expect([b.allocated, b.prepayment, b.balance]).toEqual([320, 480, 160]);
    const total = st.units.reduce((s, u) => s + u.allocated, 0);
    expect(Math.round(total * 100) / 100).toBe(1280); // 320 Leerstand bleiben beim Eigentümer
  });

  it("Abrechnung nach Ist: Teilzahlung zählt anteilig als Vorauszahlung", async () => {
    await prisma.tenant.update({ where: { id: tenantId }, data: { paidPrepayments: true } });
    const charges = await prisma.charge.findMany({ where: { tenantId }, orderBy: { period: "asc" } });
    let halfDone = false;
    for (const c of charges) {
      // B zahlt den Dezember nur zur Hälfte, alles andere wird voll gezahlt
      const half = c.leaseId === leaseB && c.period.getUTCMonth() === 11 && !halfDone;
      if (half) halfDone = true;
      await prisma.payment.create({ data: { tenantId, chargeId: c.id, date: c.dueDate, amount: half ? 240 : Number(c.amount), direction: "EINGANG" } });
    }
    const st = await computeStatement(tenantId, propertyId, 2025);
    const a = st.units.find((u) => u.leaseId === leaseA)!;
    const b = st.units.find((u) => u.leaseId === leaseB)!;
    expect([a.prepayment, a.balance]).toEqual([1200, 240]);
    // B: 5 × 80 + halbe Zahlung 40 = 440; 440 − 320 = 120 Guthaben
    expect([b.prepayment, b.balance]).toEqual([440, 120]);
  });

  it("Anlage V und Rendite: Kaltmiete und Umlagen nach Zufluss", async () => {
    const av = (await computeAnlageV(tenantId, propertyId, 2025))!;
    const inc = (k: string) => av.income.find((r) => r.key === k)?.amount ?? 0;
    // A 12 × 600 = 7200; B 5 × 400 + 200 = 2200. Umlagen A 1200, B 440.
    expect(inc("rentResidential")).toBe(9400);
    expect(inc("umlagen")).toBe(1640);
    const y = (await computePropertyYield(tenantId, propertyId, d("2026-06-01")))!.years.find((r) => r.year === 2025)!;
    expect([y.rentCold, y.costsAllocable, y.costsOther, y.noi, y.nkBalance]).toEqual([9400, 1600, 500, 8900, 40]);
  });

  it("Festschreiben und Guthaben: Auszahlung mindert die Umlagen im Jahr der Auszahlung", async () => {
    const { run } = await ensureStatementRun(tenantId, propertyId, 2025, "test");
    const a = run.lines.find((l) => l.leaseId === leaseA)!;
    expect([Number(a.balance), a.creditStatus]).toEqual([240, "OFFEN"]);
    await prisma.statementRunLine.update({ where: { id: a.id }, data: { creditStatus: "AUSGEZAHLT", creditSettledAt: d("2026-03-01") } });
    const av = (await computeAnlageV(tenantId, propertyId, 2026))!;
    expect(av.income.find((r) => r.key === "umlagen")?.amount).toBe(-240);
    // spätere Kostenänderung ändert den festgeschriebenen Stand nicht
    await prisma.costEntry.create({ data: { tenantId, propertyId, year: 2025, type: "WASSER", amount: 999 } });
    const again = await ensureStatementRun(tenantId, propertyId, 2025, "test");
    expect(Number(again.run.lines.find((l) => l.leaseId === leaseA)!.balance)).toBe(240);
  });

  it("Mietminderung zieht vorhandene Sollstellungen nach, von Hand geänderte bleiben", async () => {
    await chargeMonth(tenantId, 2026, 1);
    await chargeMonth(tenantId, 2026, 2);
    const amount = async (leaseId: string, month: number) =>
      Number((await prisma.charge.findFirst({ where: { tenantId, leaseId, period: new Date(Date.UTC(2026, month, 1)) } }))!.amount);
    // B im Februar von Hand geändert
    await prisma.charge.updateMany({ where: { tenantId, leaseId: leaseB, period: d("2026-02-01") }, data: { amount: 450 } });
    for (const leaseId of [leaseA, leaseB]) {
      const r = await prisma.rentReduction.create({ data: { tenantId, leaseId, from: d("2026-01-16"), to: d("2026-02-28"), pct: 20, warm: true } });
      await syncReductionCharges(tenantId, leaseId, []);
      if (leaseId === leaseA) {
        // Abrechnung 2026 nach Soll: Vorauszahlung 12 × 100 − 20 % für 16/31 und einen vollen Monat = 1169,68
        await prisma.tenant.update({ where: { id: tenantId }, data: { paidPrepayments: false } });
        await prisma.costEntry.create({ data: { tenantId, propertyId, year: 2026, type: "GRUNDSTEUER", amount: 1000 } });
        const a = (await computeStatement(tenantId, propertyId, 2026)).units.find((u) => u.leaseId === leaseA)!;
        // Kosten 600; Quote (16 + 28) Tage × 20 % / 365 = 2,411 % → 14,47 Minderung
        expect([a.allocated, a.reduction, a.prepayment, a.balance]).toEqual([600, 14.47, 1169.68, 584.15]);
        // Januar: 20 % von 700 für 16 von 31 Tagen = 72,26; Februar voll: 140
        expect([await amount(leaseA, 0), await amount(leaseA, 1)]).toEqual([627.74, 560]);
        await prisma.rentReduction.delete({ where: { id: r.id } });
        await syncReductionCharges(tenantId, leaseA, [r]);
        expect([await amount(leaseA, 0), await amount(leaseA, 1)]).toEqual([700, 700]);
      } else {
        // 20 % von 480 für 16/31 Tage = 49,55; Februar bleibt bei 450
        expect([await amount(leaseB, 0), await amount(leaseB, 1)]).toEqual([430.45, 450]);
      }
    }
  });
});

describe.skipIf(!on)("Szenario: abweichender Zeitraum, Mieterwechsel im Monat, getrennte Sollstellungen, Bankimport", () => {
  let tenantId = "";
  let propertyId = "";
  let leaseC = "";
  let leaseD = "";

  beforeAll(async () => {
    const tenant = await prisma.tenant.create({
      data: { name: "ZZ Szenario-Test 2", splitRentCharges: true, paidPrepayments: true, partialAuto: true, partialNkFirst: true, partialArrearsFirst: true, partialOverpayToNk: true },
    });
    tenantId = tenant.id;
    // Abrechnungszeitraum 01.05.–30.04.
    propertyId = (await prisma.property.create({ data: { tenantId, name: "Wechselhaus", street: "Testweg 2", zip: "12345", city: "Teststadt", billingStartMonth: 5 } })).id;
    const building = await prisma.building.create({ data: { tenantId, propertyId, name: "Haus" } });
    const unit = await prisma.unit.create({ data: { tenantId, buildingId: building.id, label: "C", area: 50 } });
    const clara = await prisma.person.create({ data: { tenantId, firstName: "Clara", lastName: "Cee", iban: "DE02120300000000202051" } });
    const dora = await prisma.person.create({ data: { tenantId, firstName: "Dora", lastName: "Dee", iban: "DE89370400440532013000" } });
    leaseC = (await prisma.lease.create({ data: { tenantId, unitId: unit.id, startDate: d("2024-01-01"), endDate: d("2025-10-15"), rentCold: 500 } })).id;
    leaseD = (await prisma.lease.create({ data: { tenantId, unitId: unit.id, startDate: d("2025-10-16"), rentCold: 550 } })).id;
    await prisma.renter.createMany({ data: [{ tenantId, leaseId: leaseC, personId: clara.id }, { tenantId, leaseId: leaseD, personId: dora.id }] });
    await prisma.rentComponent.createMany({
      data: [
        { tenantId, leaseId: leaseC, type: "NEBENKOSTEN", amount: 100 },
        { tenantId, leaseId: leaseD, type: "NEBENKOSTEN", amount: 120 },
      ],
    });
    await prisma.costEntry.create({ data: { tenantId, propertyId, year: 2025, type: "GRUNDSTEUER", amount: 730 } });
  });

  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
  });

  const paid = async (leaseId: string, month: string, type: "MIETE" | "NEBENKOSTEN") => {
    const c = await prisma.charge.findFirst({ where: { tenantId, leaseId, type, period: d(`${month}-01`) }, include: { payments: true } });
    return c ? [Number(c.amount), Math.round(c.payments.reduce((s, p) => s + Number(p.amount), 0) * 100) / 100] : null;
  };

  it("Sollstellungen getrennt, im Wechselmonat anteilig nach Tagen", async () => {
    for (let i = 0; i < 12; i++) await chargeMonth(tenantId, 2025 + Math.floor((4 + i) / 12), ((4 + i) % 12) + 1);
    // Oktober: C 15/31, D 16/31
    expect([await paid(leaseC, "2025-10", "MIETE"), await paid(leaseC, "2025-10", "NEBENKOSTEN")]).toEqual([[241.94, 0], [48.39, 0]]);
    expect([await paid(leaseD, "2025-10", "MIETE"), await paid(leaseD, "2025-10", "NEBENKOSTEN")]).toEqual([[283.87, 0], [61.94, 0]]);
    expect(await paid(leaseC, "2025-11", "MIETE")).toBeNull();
    expect(await paid(leaseD, "2025-11", "MIETE")).toEqual([550, 0]);
  });

  const entry = (date: string, amount: number) =>
    `<Ntry><Amt Ccy="EUR">${amount.toFixed(2)}</Amt><CdtDbtInd>CRDT</CdtDbtInd><BookgDt><Dt>${date}</Dt></BookgDt>
      <NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Clara Cee</Nm></Dbtr><DbtrAcct><Id><IBAN>DE02120300000000202051</IBAN></Id></DbtrAcct></RltdPties>
      <RmtInf><Ustrd>Miete</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`;
  const camt = `<Document><BkToCstmrStmt><Stmt>${entry("2025-05-03", 600)}${entry("2025-06-03", 350)}${entry("2025-07-03", 900)}</Stmt></BkToCstmrStmt></Document>`;

  it("Bankimport: passende Zahlung, Teilzahlung (NK zuerst), Rückstand und Überzahlung auf die Vorauszahlung", async () => {
    const { importCamtStatement } = await import("@/lib/bank-booking");
    expect(await importCamtStatement(tenantId, null, camt)).toMatchObject({ imported: 3, matched: 3 });
    // Mai: 600 passt genau auf Kaltmiete + NK
    expect([await paid(leaseC, "2025-05", "MIETE"), await paid(leaseC, "2025-05", "NEBENKOSTEN")]).toEqual([[500, 500], [100, 100]]);
    // Juni: 350 = NK 100 + Kaltmiete 250; Juli: 900 = Rückstand Juni 250 + NK 100 + Kaltmiete 500 + 50 Überzahlung auf NK
    expect([await paid(leaseC, "2025-06", "MIETE"), await paid(leaseC, "2025-06", "NEBENKOSTEN")]).toEqual([[500, 500], [100, 100]]);
    expect([await paid(leaseC, "2025-07", "MIETE"), await paid(leaseC, "2025-07", "NEBENKOSTEN")]).toEqual([[500, 500], [100, 150]]);
    const all = await prisma.payment.aggregate({ where: { tenantId }, _sum: { amount: true } });
    expect(Number(all._sum.amount)).toBe(1850);
    // dieselbe Datei noch einmal: nichts Neues
    expect(await importCamtStatement(tenantId, null, camt)).toMatchObject({ imported: 0 });
  });

  it("Abrechnung 2025/26: Zeitanteil nach Tagen, Vorauszahlung nach Zahlung", async () => {
    const st = await computeStatement(tenantId, propertyId, 2025);
    const c = st.units.find((u) => u.leaseId === leaseC)!;
    const dd = st.units.find((u) => u.leaseId === leaseD)!;
    // 730 über 365 Tage: C 01.05.–15.10. = 168 Tage = 336; D 16.10.–30.04. = 197 Tage = 394
    expect([c.allocated, c.prepayment, c.balance]).toEqual([336, 350, 14]);
    expect([dd.allocated, dd.prepayment, dd.balance]).toEqual([394, 0, -394]);
  });
});

describe.skipIf(!on)("Sollstellungslauf getrennt mit Heizkosten (#304)", () => {
  let tenantId = "";
  afterAll(async () => {
    if (tenantId) await prisma.tenant.delete({ where: { id: tenantId } });
  });

  it("neuer Mandant: Kaltmiete, Stellplatz, NK und Heizkosten getrennt, zweiter Lauf ohne Doppel", async () => {
    const tenant = await prisma.tenant.create({ data: { name: "ZZ Szenario-Test HK" } });
    tenantId = tenant.id;
    expect(tenant.splitRentCharges).toBe(true);
    const property = await prisma.property.create({ data: { tenantId, name: "Testhaus", street: "Testweg 2", zip: "12345", city: "Teststadt" } });
    const building = await prisma.building.create({ data: { tenantId, propertyId: property.id, name: "Haus" } });
    const unit = await prisma.unit.create({ data: { tenantId, buildingId: building.id, label: "A", area: 50 } });
    const lease = await prisma.lease.create({ data: { tenantId, unitId: unit.id, startDate: d("2026-01-01"), rentCold: 500 } });
    await prisma.rentComponent.createMany({
      data: [
        { tenantId, leaseId: lease.id, type: "NEBENKOSTEN", amount: 90 },
        { tenantId, leaseId: lease.id, type: "HEIZKOSTEN", amount: 70 },
        { tenantId, leaseId: lease.id, type: "STELLPLATZ", amount: 40 },
      ],
    });
    await chargeMonth(tenantId, 2026, 3);
    await chargeMonth(tenantId, 2026, 3);
    const charges = await prisma.charge.findMany({ where: { tenantId, leaseId: lease.id }, orderBy: { amount: "desc" }, select: { type: true, amount: true, description: true } });
    expect(charges.map((c) => [c.type, Number(c.amount), c.description])).toEqual([
      ["MIETE", 500, null],
      ["NEBENKOSTEN", 90, "Nebenkosten-Vorauszahlung"],
      ["NEBENKOSTEN", 70, "Heizkosten-Vorauszahlung"],
      ["MIETE", 40, "Stellplatz"],
    ]);
  });
});
