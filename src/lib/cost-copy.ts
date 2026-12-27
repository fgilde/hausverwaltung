import type { CostEntry, CostUnitShare } from "@prisma/client";

// Kostenpositionen des Vorjahres als Vorlage (#290). Betrag 0 heißt „noch offen“: die Position geht nirgends in
// eine Summe ein, bis der neue Betrag eingetragen ist.

const nextYear = (d: Date | null) => {
  if (!d) return null;
  const last = new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth() + 1, 0)).getUTCDate();
  const monthEnd = new Date(+d + 86_400_000).getUTCDate() === 1;
  return new Date(Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), monthEnd ? last : Math.min(d.getUTCDate(), last)));
};

const keyOf = (c: Pick<CostEntry, "type" | "accountId" | "subcommunityId" | "buildingId" | "unitTypes">) =>
  [c.type, c.accountId, c.subcommunityId, c.buildingId, [...c.unitTypes].sort().join()].join("|");

/** Vorlagen für alle Positionen des Vorjahres, zu denen es im neuen Jahr noch keine passende gibt. */
export function missingFromPrevYear(prev: (CostEntry & { unitShares: CostUnitShare[] })[], cur: CostEntry[]) {
  // je Schlüssel so viele übernehmen, wie im neuen Jahr fehlen (z. B. zwei Versicherungen)
  const have = new Map<string, number>();
  for (const c of cur) have.set(keyOf(c), (have.get(keyOf(c)) ?? 0) + 1);
  return prev.flatMap((c) => {
    const n = have.get(keyOf(c)) ?? 0;
    if (n) {
      have.set(keyOf(c), n - 1);
      return [];
    }
    // Euro-Beträge je Einheit gehören zur alten Rechnung, echte Anteile bleiben
    const sum = c.unitShares.reduce((a, s) => a + Number(s.value), 0);
    const euros = !!c.externalProvider || Math.abs(sum - Number(c.amount)) < 0.05;
    // Notiz einer Bankregel („… · 2025-03-05“) gehört zur alten Zahlung
    const note = c.note && /\d{4}-\d{2}-\d{2}/.test(c.note) ? null : c.note;
    return [{
      type: c.type, accountId: c.accountId, amount: 0, umlagefaehig: c.umlagefaehig, note, internalNote: c.internalNote,
      method: c.method, keyId: c.keyId, method2: c.method2, key2Id: c.key2Id, share1Pct: c.share1Pct,
      subcommunityId: c.subcommunityId, buildingId: c.buildingId, unitTypes: c.unitTypes, consumptionSharePct: c.consumptionSharePct,
      s35aKind: c.s35aKind, externalProvider: c.externalProvider,
      serviceStart: nextYear(c.serviceStart), serviceEnd: nextYear(c.serviceEnd),
      ...(c.unitShares.length && !euros ? { unitShares: { create: c.unitShares.map((s) => ({ unitId: s.unitId, value: s.value })) } } : {}),
    }];
  });
}
