"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Lock, LockOpen, ListChecks } from "lucide-react";
import type { ActionState } from "@/lib/schemas";
import {
  adjustStatementPrepayment,
  finalizeStatement,
  setStatementDelivery,
  settleStatementCredit,
  unfinalizeStatement,
} from "@/server/actions/statement-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Action = (p: ActionState, fd: FormData) => Promise<ActionState>;

/** Formular absenden ohne React-Reset; Erfolg: Meldung + Seite neu laden, Fehler: Meldung, Eingaben bleiben. */
function useSubmit(action: Action, okText: string) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    start(async () => {
      const res = await action({}, fd).catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }) as ActionState);
      if (res.error) toast.error(res.error);
      else {
        toast.success(okText);
        router.refresh();
      }
    });
  };
  return { onSubmit, pending };
}

export function StatementRunButtons({ propertyId, year, finalized }: { propertyId: string; year: number; finalized: boolean }) {
  const t = useTranslations("statementRun");
  const fin = useSubmit(finalizeStatement, t("finalized"));
  const unfin = useSubmit(unfinalizeStatement, t("unfinalized"));
  const [confirm, setConfirm] = useState(false);
  const hidden = (
    <>
      <input type="hidden" name="propertyId" value={propertyId} />
      <input type="hidden" name="year" value={year} />
    </>
  );
  if (!finalized)
    return (
      <form onSubmit={fin.onSubmit}>
        {hidden}
        <Button type="submit" size="sm" variant="outline" disabled={fin.pending}>
          <Lock className="size-4" />
          {t("finalize")}
        </Button>
      </form>
    );
  return (
    <form onSubmit={(e) => (confirm ? unfin.onSubmit(e) : (e.preventDefault(), setConfirm(true)))} className="flex items-center gap-2">
      {hidden}
      {confirm && <span className="text-xs text-muted-foreground">{t("unfinalizeHint")}</span>}
      <Button type="submit" size="sm" variant={confirm ? "destructive" : "ghost"} disabled={unfin.pending}>
        <LockOpen className="size-4" />
        {confirm ? t("unfinalizeConfirm") : t("unfinalize")}
      </Button>
    </form>
  );
}

export type StatementLineInfo = {
  lineId: string;
  label: string;
  balance: number;
  balanceText: string;
  sentAt: string; // YYYY-MM-DD oder ""
  deliveredAt: string;
  credit: { status: "OFFEN" | "VERRECHNET" | "AUSGEZAHLT"; settledText: string; candidates: { id: string; text: string }[] } | null;
  charge: { text: string } | null;
  prepayment: {
    hasHeating: boolean;
    current: { heating: number; other: number; total: number };
    proposal: { heating: number; other: number; total: number };
    defaultFrom: string; // YYYY-MM-DD, Monatserster
    applied: string; // Text, wenn schon übernommen
  } | null;
};

const today = () => new Date().toISOString().slice(0, 10);

export function StatementLineDialog({ info }: { info: StatementLineInfo }) {
  const t = useTranslations("statementRun");
  const delivery = useSubmit(setStatementDelivery, t("saved"));
  const credit = useSubmit(settleStatementCredit, t("saved"));
  const prepay = useSubmit(adjustStatementPrepayment, t("prepaymentApplied"));
  const p = info.prepayment;

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={t("lineTitle", { label: info.label })} title={t("lineTitle", { label: info.label })}>
            <ListChecks className="size-4" />
          </Button>
        }
      />
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("lineTitle", { label: info.label })}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">{info.balanceText}</p>

        {/* Versand und Zugang */}
        <form onSubmit={delivery.onSubmit} className="space-y-2 rounded-lg border p-3">
          <input type="hidden" name="lineId" value={info.lineId} />
          <p className="text-sm font-medium">{t("delivery")}</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label htmlFor={`sent-${info.lineId}`}>{t("sentAt")}</Label>
              <Input id={`sent-${info.lineId}`} type="date" name="sentAt" defaultValue={info.sentAt} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`del-${info.lineId}`}>{t("deliveredAt")}</Label>
              <Input id={`del-${info.lineId}`} type="date" name="deliveredAt" defaultValue={info.deliveredAt} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t("deliveryHint")}</p>
          <Button type="submit" size="sm" disabled={delivery.pending}>{t("save")}</Button>
        </form>

        {info.charge && (
          <div className="rounded-lg border p-3 text-sm">
            <p className="font-medium">{t("arrears")}</p>
            <p className="text-muted-foreground">{info.charge.text}</p>
          </div>
        )}

        {info.credit && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">{t("credit")}</p>
            {info.credit.status !== "OFFEN" ? (
              <form onSubmit={credit.onSubmit} className="flex items-center justify-between gap-2">
                <input type="hidden" name="lineId" value={info.lineId} />
                <input type="hidden" name="mode" value="OFFEN" />
                <span className="text-sm text-muted-foreground">{info.credit.settledText}</span>
                <Button type="submit" size="sm" variant="ghost" disabled={credit.pending}>{t("creditReset")}</Button>
              </form>
            ) : (
              <>
                <form onSubmit={credit.onSubmit} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="lineId" value={info.lineId} />
                  <input type="hidden" name="mode" value="VERRECHNET" />
                  <div className="space-y-1">
                    <Label htmlFor={`off-${info.lineId}`}>{t("date")}</Label>
                    <Input id={`off-${info.lineId}`} type="date" name="date" defaultValue={today()} />
                  </div>
                  <Button type="submit" size="sm" variant="outline" disabled={credit.pending}>{t("creditOffset")}</Button>
                </form>
                <p className="text-xs text-muted-foreground">{t("creditOffsetHint")}</p>
                <form onSubmit={credit.onSubmit} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="lineId" value={info.lineId} />
                  <input type="hidden" name="mode" value="AUSGEZAHLT" />
                  <div className="space-y-1">
                    <Label htmlFor={`pay-${info.lineId}`}>{t("payoutPayment")}</Label>
                    <select id={`pay-${info.lineId}`} name="paymentId" className="flex h-9 max-w-64 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30">
                      <option value="">{t("payoutManual")}</option>
                      {info.credit.candidates.map((c) => (
                        <option key={c.id} value={c.id}>{c.text}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`pd-${info.lineId}`}>{t("date")}</Label>
                    <Input id={`pd-${info.lineId}`} type="date" name="date" defaultValue={today()} />
                  </div>
                  <Button type="submit" size="sm" variant="outline" disabled={credit.pending}>{t("creditPaidOut")}</Button>
                </form>
              </>
            )}
          </div>
        )}

        {p && (
          // key: nach Speichern des Zugangs frisch vorbelegen (neuer Standard „ab“)
          <form key={p.defaultFrom} onSubmit={prepay.onSubmit} className="space-y-2 rounded-lg border p-3">
            <input type="hidden" name="lineId" value={info.lineId} />
            <p className="text-sm font-medium">{t("prepayment")}</p>
            <p className="text-xs text-muted-foreground">
              {t("prepaymentCurrent", { amount: p.current.total.toFixed(2) })} · {t("prepaymentProposal", { amount: p.proposal.total.toFixed(2) })}
            </p>
            {p.applied && <p className="text-xs text-emerald-700 dark:text-emerald-400">{p.applied}</p>}
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor={`from-${info.lineId}`}>{t("from")}</Label>
                <Input id={`from-${info.lineId}`} type="date" name="from" defaultValue={p.defaultFrom} />
              </div>
              {p.hasHeating ? (
                <>
                  <div className="space-y-1">
                    <Label htmlFor={`h-${info.lineId}`}>{t("heating")}</Label>
                    <Input id={`h-${info.lineId}`} name="heating" inputMode="decimal" defaultValue={p.proposal.heating.toFixed(2)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`o-${info.lineId}`}>{t("other")}</Label>
                    <Input id={`o-${info.lineId}`} name="other" inputMode="decimal" defaultValue={p.proposal.other.toFixed(2)} />
                  </div>
                </>
              ) : (
                <div className="col-span-2 space-y-1">
                  <Label htmlFor={`t-${info.lineId}`}>{t("monthly")}</Label>
                  <Input id={`t-${info.lineId}`} name="total" inputMode="decimal" defaultValue={p.proposal.total.toFixed(2)} />
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t("prepaymentHint")}</p>
            <Button type="submit" size="sm" disabled={prepay.pending}>{t("prepaymentApply")}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
