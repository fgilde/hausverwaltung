import "server-only";
import { prisma } from "@/lib/prisma";
import { chargeOpen, waivedRest } from "@/lib/charge-open";
import { componentActive } from "@/lib/rent-components";
import { nextMonthStart, prepaymentProposal } from "@/lib/statement-run";
import type { StatementRunWithLines } from "@/server/statement-runs";
import type { StatementResult } from "@/server/statements";

export type LineState = {
  // paid: erledigt (gezahlt oder nicht verfolgt); waived: davon nicht verfolgt, also unbezahlt
  charge: { amount: number; paid: number; waived: number; dueDate: Date } | null;
  /** Ausgänge, die als Auszahlung des Guthabens in Frage kommen (gleicher Betrag, nicht zugeordnet) */
  payoutCandidates: { id: string; date: Date; amount: number; counterparty: string | null }[];
  prepayment: {
    hasHeating: boolean;
    current: { heating: number; other: number; total: number };
    proposal: { heating: number; other: number; total: number };
    defaultFrom: Date;
  } | null;
};

/** Zustand je festgeschriebener Zeile: Nachzahlung, Auszahlungs-Kandidaten, Vorauszahlung alt/neu. */
export async function loadLineStates(tenantId: string, st: StatementResult, run: StatementRunWithLines): Promise<Map<string, LineState>> {
  const leaseIds = run.lines.map((l) => l.leaseId).filter((x): x is string => !!x);
  const chargeIds = run.lines.map((l) => l.chargeId).filter((x): x is string => !!x);
  const [leases, charges, outgoing] = await Promise.all([
    prisma.lease.findMany({ where: { tenantId, id: { in: leaseIds } }, select: { id: true, endDate: true, components: true } }),
    prisma.charge.findMany({ where: { tenantId, id: { in: chargeIds } }, select: { id: true, amount: true, waivedAmount: true, dueDate: true, payments: { select: { amount: true } } } }),
    prisma.payment.findMany({
      where: {
        tenantId, direction: "AUSGANG", chargeId: null, statementCredit: null, splits: { none: {} },
        date: { gte: new Date(+run.finalizedAt - 60 * 86_400_000) },
      },
      select: { id: true, date: true, amount: true, counterparty: true },
      orderBy: { date: "desc" },
      take: 500,
    }),
  ]);
  const leaseById = new Map(leases.map((l) => [l.id, l]));
  const chargeById = new Map(charges.map((c) => [c.id, c]));
  const unitByKey = new Map(st.units.map((u) => [u.key, u]));
  const costType = new Map(st.costs.map((c) => [c.id, c.type]));
  const out = new Map<string, LineState>();

  for (const line of run.lines) {
    const balance = Number(line.balance);
    const c = line.chargeId ? chargeById.get(line.chargeId) : undefined;
    const lease = line.leaseId ? leaseById.get(line.leaseId) : undefined;
    const u = unitByKey.get(line.key);
    let prepayment: LineState["prepayment"] = null;
    if (lease && u && !line.flatRate) {
      const from = nextMonthStart(line.deliveredAt ?? line.sentAt ?? new Date());
      const active = !lease.endDate || lease.endDate >= from;
      const proposal = prepaymentProposal(u.items, (id) => costType.get(id), u.monthsActive);
      if (active && proposal) {
        const at = (type: string) =>
          lease.components.filter((x) => x.type === type && componentActive(x, from)).reduce((s, x) => s + Number(x.amount), 0);
        const heating = at("HEIZKOSTEN");
        const other = at("NEBENKOSTEN");
        prepayment = {
          hasHeating: heating > 0,
          current: { heating, other, total: Math.round((heating + other) * 100) / 100 },
          proposal,
          defaultFrom: from,
        };
      }
    }
    out.set(line.id, {
      charge: c ? { amount: Number(c.amount), paid: Number(c.amount) - chargeOpen(c), waived: waivedRest(c), dueDate: c.dueDate } : null,
      payoutCandidates:
        balance > 0 && line.creditStatus === "OFFEN"
          ? outgoing.filter((p) => Math.abs(Math.abs(Number(p.amount)) - balance) < 0.01).map((p) => ({ ...p, amount: Number(p.amount) }))
          : [],
      prepayment,
    });
  }
  return out;
}
