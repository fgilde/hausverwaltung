"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Check, CheckCheck, Circle, FileText, Flag, History, Paperclip, Pause, Plus, Sparkles, Undo2, UserCheck, X, Zap, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { money } from "@/lib/format";
import type { Currency } from "@/lib/currency";
import { parseAmount } from "@/lib/transactions";
import { allocateRent, type RentMode } from "@/lib/rent-allocate";
import { accountDefaults } from "@/lib/cost-account";
import { splitRest } from "@/lib/cost-split";
import { shiftDue } from "@/lib/flag-due";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ReviewDetail, ReviewView, Target } from "@/server/payment-review";
import type { PaymentState } from "@/lib/payment-suggest";
import {
  acceptNewAmount, confirmAutoAssigned, reviewCost, reviewAttachInvoice, reviewDone, reviewFlag, reviewPartner, reviewRent, reviewSkip, reviewTransfer, reviewUndo, type ReviewResult,
} from "@/server/actions/payment-review";

type State = PaymentState | "suggested" | "flagged";
export type WorkItem = { id: string; date: string; amount: string; inbound: boolean; title: string; text: string; state: State; short: string; /** Notiz, wenn zur Prüfung markiert */ flag: string | null; /** Wiedervorlage */ due: string; dueNow: boolean };
type Options = ReviewDetail & { accountOptions: { value: string; label: string }[] };
type Selected = {
  id: string; inbound: boolean; amount: number; day: string; account: string; iban: string; counterparty: string; reference: string; note: string;
  /** zur Prüfung markiert am */ flag: string | null; flagNote: string; /** Wiedervorlage JJJJ-MM-TT, ohne Markierung der Vorschlag */ flagDue: string; today: string; booked: boolean;
  contractor: string; contract: { id: string; name: string } | null; assigned: boolean; lines: string[];
  /** Belege per Mail: passende offene Rechnungen und schon verknüpfte Belege */
  invoices: { id: string; name: string; why: "ref" | "amount"; text: string }[]; receipts: { id: string; name: string }[];
  deviation: { expected: string; pct: number | null } | null;
  suggestion: { kind: "rent"; leaseId: string; text: string } | { kind: Target["kind"]; target: Target; text: string } | null;
  options: Options;
};
type Kind = "rent" | "cost" | "transfer" | "partner" | "none";
type Action = (fd: FormData) => Promise<ReviewResult>;
type Run = (action: Action, fd: FormData, o?: { undo?: boolean; stay?: boolean }) => void;

const FIELD = "flex h-9 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";
const STATE: Record<State, { icon: LucideIcon; cls: string }> = {
  open: { icon: Circle, cls: "text-muted-foreground" },
  suggested: { icon: Sparkles, cls: "text-amber-600 dark:text-amber-400" },
  deviation: { icon: AlertTriangle, cls: "text-red-600 dark:text-red-400" },
  auto: { icon: Zap, cls: "text-sky-600 dark:text-sky-400" },
  autoDone: { icon: Zap, cls: "text-emerald-600 dark:text-emerald-400" },
  manual: { icon: UserCheck, cls: "text-emerald-600 dark:text-emerald-400" },
  legacy: { icon: History, cls: "text-muted-foreground" },
  flagged: { icon: Flag, cls: "text-orange-700 dark:text-orange-400" },
  skipped: { icon: Pause, cls: "text-violet-600 dark:text-violet-400" },
};

function StateBadge({ state }: { state: State }) {
  const t = useTranslations("review");
  const { icon: Icon, cls } = STATE[state];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-medium", cls)} data-state={state}>
      <Icon className="size-3.5" />
      {t(`state.${state}`)}
    </span>
  );
}

export function ReviewWorkspace({ view, counts, items, selected, locale, currency }: {
  view: ReviewView; counts: Record<ReviewView, number>; items: WorkItem[]; selected: Selected | null; locale: string; currency: Currency;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [last, setLast] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const index = items.findIndex((i) => i.id === selected?.id);
  const href = useCallback((v: ReviewView, id?: string) => {
    const q = new URLSearchParams();
    if (v !== "open") q.set("view", v);
    if (id) q.set("id", id);
    return `/finances/review${q.size ? `?${q}` : ""}`;
  }, []);
  const select = useCallback((id: string) => start(() => router.replace(href(view, id), { scroll: false })), [router, href, view]);

  const run: Run = useCallback((action, fd, o = {}) => {
    const id = String(fd.get("paymentId") ?? "");
    start(async () => {
      const r = await action(fd);
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      if (r.info) toast.success(r.info);
      if (o.undo) setLast(id);
      // gelöste Zuordnung: der Umsatz ist wieder offen und bleibt ausgewählt
      if (o.stay) router.replace(href("open", id), { scroll: false });
      else router.replace(href(view, (items[index + 1] ?? items[index - 1])?.id), { scroll: false });
    });
  }, [items, index, router, href, view]);

  const undo = useCallback(() => {
    if (!last || pending) return;
    const fd = new FormData();
    fd.set("paymentId", last);
    start(async () => {
      const r = await reviewUndo(fd);
      if ("error" in r) {
        toast.error(r.error);
        return;
      }
      router.replace(href("open", last), { scroll: false });
      setLast(null);
    });
  }, [last, pending, router, href]);

  const skip = useCallback((resume = false) => {
    if (!selected) return;
    const fd = new FormData();
    fd.set("paymentId", selected.id);
    if (resume) fd.set("resume", "1");
    run(reviewSkip, fd);
  }, [selected, run]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || pending || el.closest("input, select, textarea, [role=dialog], [contenteditable=true]")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const to = items[index + (e.key === "ArrowDown" ? 1 : -1)];
        if (to) {
          e.preventDefault();
          select(to.id);
        }
      } else if (e.key === "Enter" && !el.closest("a, button, summary")) {
        e.preventDefault();
        formRef.current?.requestSubmit();
      } else if (e.key === "s" && view === "open") skip();
      else if (e.key === "z") undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, index, pending, select, skip, undo, view]);
  useEffect(() => {
    listRef.current?.querySelector("[aria-current=true]")?.scrollIntoView({ block: "nearest" });
  }, [selected?.id]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["open", "auto", "flagged", "skipped", "done"] as const).map((v) => (
          <Button key={v} size="sm" variant={v === view ? "default" : "outline"} render={<Link href={href(v)} />} data-testid={`review-view-${v}`} aria-current={v === view}>
            {t(`review.view.${v}`)}
            <span className="tabular-nums opacity-70">{counts[v]}</span>
          </Button>
        ))}
        <div className="ml-auto flex gap-2">
          {view === "auto" && counts.auto > 0 && (
            <Button
              size="sm" disabled={pending} data-testid="review-confirm-all"
              onClick={() => {
                const fd = new FormData();
                fd.set("all", "1");
                run(confirmAutoAssigned, fd);
              }}
            >
              <CheckCheck className="size-4" />
              {t("review.confirmAll", { count: counts.auto })}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={!last || pending} onClick={undo} data-testid="review-undo">
            <Undo2 className="size-4" />
            {t("review.undo")}
            <Key k="Z" />
          </Button>
        </div>
      </div>

      {!selected ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground" data-testid="review-empty">{t(`review.empty.${view}`)}</CardContent>
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <Card className="py-0">
            <div ref={listRef} className="max-h-72 divide-y overflow-y-auto lg:max-h-[calc(100dvh-13rem)]" data-testid="review-list">
              {items.map((i) => (
                <button
                  key={i.id} type="button" onClick={() => select(i.id)} aria-current={i.id === selected.id} data-testid={`review-item-${i.id}`}
                  className={cn("block w-full space-y-0.5 border-l-2 border-transparent px-3 py-2 text-left text-sm hover:bg-muted/50", i.id === selected.id && "border-primary bg-muted")}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{i.title}</span>
                    <span className={cn("shrink-0 tabular-nums", i.inbound && "text-emerald-600 dark:text-emerald-400")}>{i.amount}</span>
                  </span>
                  {i.text && <span className="block truncate text-xs text-muted-foreground">{i.text}</span>}
                  <span className="flex items-center gap-2 text-xs">
                    <span className="shrink-0 text-muted-foreground tabular-nums">{i.date}</span>
                    <StateBadge state={i.state} />
                    <span className="truncate">{i.short}</span>
                  </span>
                  {i.flag != null && (i.flag || i.due || i.state !== "flagged") && (
                    <span className="flex items-center gap-1 text-xs text-orange-700 dark:text-orange-400">
                      <Flag className="size-3 shrink-0" />
                      {i.due && <span className={cn("shrink-0 tabular-nums", i.dueNow && "font-semibold text-red-600 dark:text-red-400")} data-due-now={i.dueNow}>{i.due}</span>}
                      <span className="truncate">{i.flag || (!i.due && t("review.view.flagged"))}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>
          </Card>
          <Detail key={selected.id} s={selected} item={items[index]} view={view} pending={pending} run={run} skip={skip} formRef={formRef} locale={locale} currency={currency} />
        </div>
      )}
    </div>
  );
}

const Key = ({ k }: { k: string }) => <kbd className="hidden rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground lg:inline">{k}</kbd>;

/** Wiedervorlage um einen Tag bzw. eine Woche schieben. */
function DueButtons({ due, today, pending, onChange }: { due: string; today: string; pending: boolean; onChange: (due: string) => void }) {
  const t = useTranslations("review");
  return ([["Day", 1], ["Week", 7]] as const).map(([k, n]) => (
    <Button key={k} type="button" size="sm" variant="outline" disabled={pending} onClick={() => onChange(shiftDue(due, n, today))} data-testid={`review-flag-plus-${n}`}>
      {t(`plus${k}`)}
    </Button>
  ));
}

function FlagButton({ pending, open, onClick }: { pending: boolean; open: boolean; onClick: () => void }) {
  const t = useTranslations("review");
  return (
    <Button type="button" variant="outline" disabled={pending} aria-expanded={open} onClick={onClick} data-testid="review-flag">
      <Flag className="size-4" />
      {t("view.flagged")}
    </Button>
  );
}

function Detail({ s, item, view, pending, run, skip, formRef, locale, currency }: {
  s: Selected; item: WorkItem; view: ReviewView; pending: boolean; run: Run; skip: (resume?: boolean) => void;
  formRef: React.RefObject<HTMLFormElement | null>; locale: string; currency: Currency;
}) {
  const t = useTranslations();
  const o = s.options;
  const kinds: Kind[] = [
    ...(s.inbound ? (["rent"] as const) : []), "cost",
    ...(o.ownAccounts.length ? (["transfer"] as const) : []),
    ...(o.partners.length ? (["partner"] as const) : []), "none",
  ];
  const [kind, setKind] = useState<Kind>(s.suggestion && kinds.includes(s.suggestion.kind) ? s.suggestion.kind : s.inbound ? "rent" : "cost");
  const [flagging, setFlagging] = useState(false);
  const [flagNote, setFlagNote] = useState(s.flagNote);
  const [flagDue, setFlagDue] = useState(s.flagDue);
  const saveFlag = (on: boolean, stay = false, due = flagDue) => {
    const fd = new FormData();
    fd.set("paymentId", s.id);
    if (on) {
      fd.set("flag", "1");
      fd.set("flagNote", flagNote);
      fd.set("flagDue", due);
    }
    run(reviewFlag, fd, { stay });
    if (stay) setFlagging(false);
  };
  const submit = (action: Action, undo = true) => (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("paymentId", s.id);
    run(action, fd, { undo });
  };
  const single = (action: Action, stay?: boolean) => {
    const fd = new FormData();
    fd.set("paymentId", s.id);
    run(action, fd, { stay });
  };
  const done = s.booked;
  // Notizzeilen, die nur Gegenseite oder IBAN wiederholen (Altimport), nicht doppelt zeigen
  const note = s.note.split("\n").filter((l) => !(s.iban && l.endsWith(s.iban)) && !(s.counterparty && l.endsWith(s.counterparty))).join("\n");
  const foot = (
    <div className="flex flex-wrap items-center gap-2 border-t pt-4">
      {/* „Buchen und markieren“ setzt flag für dieses eine Absenden */}
      <input type="hidden" name="flag" defaultValue="" />
      <input type="hidden" name="flagNote" value={flagNote} />
      <input type="hidden" name="flagDue" value={flagDue} />
      <Button type="submit" disabled={pending} data-testid="review-book">
        <Check className="size-4" />
        {kind === "none" ? t("review.markDone") : t("review.book")}
        <Key k="↵" />
      </Button>
      {!s.flag && (
        <Button type="button" variant="outline" disabled={pending} onClick={() => skip(view === "skipped")} data-testid="review-skip">
          {view === "skipped" ? t("review.resume") : t("review.skip")}
          {view === "open" && <Key k="S" />}
        </Button>
      )}
      {!s.flag && <FlagButton pending={pending} open={flagging} onClick={() => setFlagging(!flagging)} />}
    </div>
  );
  const flagForm = flagging && (
    <div className="space-y-3 rounded-lg border border-orange-500/40 bg-orange-500/10 p-3" data-testid="review-flag-form">
      <label className="grid gap-1 text-sm">
        {t("review.note")}
        <input value={flagNote} onChange={(e) => setFlagNote(e.target.value)} maxLength={500} autoFocus className={cn(FIELD, "bg-background")} data-testid="review-flag-note" />
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          {t("review.flagDue")}
          <input type="date" value={flagDue} min={s.today} onChange={(e) => setFlagDue(e.target.value)} className={cn(FIELD, "w-40 bg-background")} data-testid="review-flag-due" />
        </label>
        <DueButtons due={flagDue} today={s.today} pending={pending} onChange={setFlagDue} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => saveFlag(true, !!s.flag)} data-testid="review-flag-save">
          {s.flag ? t("common.save") : t("review.flagOnly")}
        </Button>
        {!s.flag && !s.booked && (
          <Button
            type="button" size="sm" variant="outline" disabled={pending} data-testid="review-flag-book"
            onClick={() => {
              const flag = formRef.current?.elements.namedItem("flag") as HTMLInputElement | null;
              if (!flag) return;
              flag.value = "1";
              formRef.current?.requestSubmit();
              flag.value = "";
            }}
          >
            {t("review.flagBook")}
          </Button>
        )}
        <Button
          type="button" size="sm" variant="ghost" disabled={pending}
          onClick={() => {
            setFlagging(false);
            setFlagNote(s.flagNote);
            setFlagDue(s.flagDue);
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );

  return (
    <Card data-testid="review-payment">
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className={cn("text-2xl font-semibold tabular-nums", s.inbound && "text-emerald-600 dark:text-emerald-400")}>{item.amount}</div>
            <div className="text-sm text-muted-foreground">{[item.date, s.account].filter(Boolean).join(" · ")}</div>
          </div>
          <StateBadge state={item.state} />
        </div>
        <div className="space-y-1 text-sm">
          {s.counterparty && (
            <div>
              <span className="font-medium">{s.counterparty}</span>
              {s.contractor && s.contractor !== s.counterparty && <span className="text-muted-foreground"> · {s.contractor}</span>}
            </div>
          )}
          {s.iban && <div className="font-mono text-xs text-muted-foreground">{s.iban}</div>}
          {s.reference && <div className="break-words">{s.reference}</div>}
          {note && <div className="whitespace-pre-line text-xs text-muted-foreground">{note}</div>}
        </div>

        {s.flag && !flagging && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-orange-500/40 bg-orange-500/10 p-2 text-sm" data-testid="review-flagged">
            <Flag className="size-4 shrink-0 text-orange-700 dark:text-orange-400" />
            <span className="min-w-0 break-words">
              {s.flagNote || t("review.view.flagged")} <span className="text-muted-foreground">· {s.flag}</span>
              {item.due && (
                <span className={cn("block text-muted-foreground", item.dueNow && "font-medium text-red-600 dark:text-red-400")} data-testid="review-flag-due-text">
                  {t("review.flagDue")}: {item.due}
                </span>
              )}
            </span>
            <span className="ml-auto flex flex-wrap gap-2">
              <DueButtons
                due={s.flagDue} today={s.today} pending={pending}
                onChange={(due) => {
                  setFlagDue(due);
                  saveFlag(true, true, due);
                }}
              />
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setFlagging(true)} data-testid="review-flag-edit">{t("common.edit")}</Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => saveFlag(false)} data-testid="review-flag-clear">
                {s.booked ? t("review.flagDone") : t("review.resume")}
              </Button>
            </span>
          </div>
        )}
        {!s.flag && s.flagNote && <div className="text-xs text-muted-foreground">{s.flagNote}</div>}

        {s.deviation && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-sm" data-testid="review-deviation">
            <AlertTriangle className="size-4 text-amber-600" />
            <span>
              {t("review.expected", { amount: s.deviation.expected })}
              {s.deviation.pct != null && ` (${s.deviation.pct > 0 ? "+" : ""}${s.deviation.pct} %)`}
            </span>
            {s.assigned && <Button size="sm" variant="outline" disabled={pending} onClick={() => single(acceptNewAmount)} data-testid="review-accept-amount">{t("review.acceptAmount")}</Button>}
          </div>
        )}

        {(s.invoices.length > 0 || s.receipts.length > 0) && (
          <div className="space-y-1.5 rounded-lg border border-dashed p-3 text-sm" data-testid="review-invoices">
            {s.receipts.map((d) => (
              <a key={d.id} href={`/api/documents/${d.id}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 hover:underline">
                <Paperclip className="size-4 shrink-0 text-muted-foreground" />
                {d.name}
              </a>
            ))}
            {s.invoices.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-2">
                <FileText className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <a href={`/api/documents/${d.id}`} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">{d.name}</a>
                <span className="text-xs text-muted-foreground">{d.text} · {t(`invoices.why.${d.why}`)}</span>
                {(s.assigned || done) && (
                  <Button
                    size="sm" variant="outline" className="ml-auto" disabled={pending} data-testid="review-attach-invoice"
                    onClick={() => { const fd = new FormData(); fd.set("paymentId", s.id); fd.set("documentId", d.id); run(reviewAttachInvoice, fd, { stay: true }); }}
                  >
                    <Paperclip className="size-4" />
                    {t("invoices.attach")}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
        {s.assigned || done ? (
          <form ref={formRef} onSubmit={submit(reviewDone, false)} className="space-y-4" data-testid="review-assigned">
            <ul className="divide-y rounded-lg border text-sm">
              {(s.lines.length ? s.lines : [t("review.kind.none")]).map((l, i) => <li key={i} className="px-3 py-2">{l}</li>)}
              {s.contract && (
                <li className="px-3 py-2">
                  <Link href={`/contracts/${s.contract.id}`} className="hover:underline">{t("contracts.contract")}: {s.contract.name}</Link>
                </li>
              )}
            </ul>
            <div className="flex flex-wrap gap-2 border-t pt-4">
              {!done && (
                <Button type="submit" disabled={pending} data-testid="review-ok">
                  <Check className="size-4" />
                  {t("review.ok")}
                  <Key k="↵" />
                </Button>
              )}
              <Button type="button" variant="outline" disabled={pending} data-testid="review-unassign" onClick={() => single(reviewUndo, true)}>
                <Undo2 className="size-4" />
                {t("review.unassign")}
              </Button>
              {!s.flag && <FlagButton pending={pending} open={flagging} onClick={() => setFlagging(!flagging)} />}
            </div>
          </form>
        ) : (
          <>
            {s.suggestion && (
              <div className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400" data-testid="review-suggestion">
                <Sparkles className="size-4 shrink-0" />
                {s.suggestion.text}
              </div>
            )}
            <div role="radiogroup" aria-label={t("review.what")} className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
              {kinds.map((k) => (
                <button
                  key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => setKind(k)} data-testid={`review-kind-${k}`}
                  className={cn("rounded-md px-3 py-1.5 text-sm text-muted-foreground", k === kind && "bg-background font-medium text-foreground shadow-sm")}
                >
                  {t(k === "cost" && s.inbound ? "review.kind.credit" : `review.kind.${k}`)}
                </button>
              ))}
            </div>
            {kind === "rent" && <RentForm s={s} formRef={formRef} run={run} foot={foot} locale={locale} currency={currency} />}
            {kind === "cost" && (
              <form ref={formRef} onSubmit={submit(reviewCost)} className="space-y-4" data-testid="review-cost">
                <CostFields s={s} locale={locale} currency={currency} />
                {s.invoices[0] && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="invoiceId" value={s.invoices[0].id} defaultChecked className="size-4 accent-primary" />
                    {t("invoices.attachOnBook", { name: s.invoices[0].name })}
                  </label>
                )}
                {foot}
              </form>
            )}
            {kind === "transfer" && (
              <form ref={formRef} onSubmit={submit(reviewTransfer)} className="space-y-4" data-testid="review-transfer">
                <Select
                  name="transferAccountId" label={t("review.toAccount")} options={o.ownAccounts.map((x) => ({ value: x.id, label: x.name }))}
                  value={s.suggestion?.kind !== "rent" && s.suggestion?.target.kind === "transfer" ? s.suggestion.target.accountId : o.ownAccounts.length === 1 ? o.ownAccounts[0].id : ""}
                />
                {foot}
              </form>
            )}
            {kind === "partner" && (
              <form ref={formRef} onSubmit={submit(reviewPartner)} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    name="partnerId" label={t("review.kind.partner")} options={o.partners.map((x) => ({ value: x.id, label: x.label }))}
                    value={s.suggestion?.kind !== "rent" && s.suggestion?.target.kind === "partner" ? s.suggestion.target.partnerId : ""}
                  />
                  <Select
                    name="type" label={t("review.type")} options={(s.inbound ? ["EINLAGE"] : ["ENTNAHME", "ERSTATTUNG"]).map((k) => ({ value: k, label: t(`partners.type.${k}`) }))}
                    value={s.inbound ? "EINLAGE" : "ENTNAHME"}
                  />
                </div>
                {foot}
              </form>
            )}
            {kind === "none" && (
              <form ref={formRef} onSubmit={submit(reviewDone)} className="space-y-4">
                <label className="grid gap-1 text-sm">
                  {t("review.note")}
                  <input name="note" className={FIELD} />
                </label>
                {foot}
              </form>
            )}
          </>
        )}
        {flagForm}
      </CardContent>
    </Card>
  );
}

function Select({ name, label, options, value = "", required = true, onChange }: {
  name: string; label: string; options: { value: string; label: string }[]; value?: string; required?: boolean; onChange?: (v: string) => void;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <select name={name} required={required} className={FIELD} {...(onChange ? { value, onChange: (e) => onChange(e.target.value) } : { defaultValue: value })}>
        <option value="">—</option>
        {options.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
      </select>
    </label>
  );
}

/** Mieteingang: Vertrag, darunter die offenen Monate mit Kaltmiete und Nebenkosten; Beträge änderbar, Rest live. */
function RentForm({ s, formRef, run, foot, locale, currency }: {
  s: Selected; formRef: React.RefObject<HTMLFormElement | null>; run: Run; foot: React.ReactNode; locale: string; currency: Currency;
}) {
  const t = useTranslations();
  const leases = s.options.rent;
  const m = (x: number) => money(x, locale, currency);
  const de = !locale.startsWith("en");
  const show = (n: number) => (de ? n.toFixed(2).replace(".", ",") : n.toFixed(2));
  const month = s.day.slice(0, 7);
  const fill = (id: string, mode: RentMode = "auto") => {
    const l = leases.find((x) => x.id === id);
    return Object.fromEntries(Object.entries(l ? allocateRent(s.amount, s.day, l.rows, mode) : {}).map(([k, v]) => [k, show(v)]));
  };
  const first = s.suggestion?.kind === "rent" && leases.some((l) => l.id === (s.suggestion as { leaseId: string }).leaseId) ? s.suggestion.leaseId : "";
  const [leaseId, setLease] = useState(first);
  const [vals, setVals] = useState<Record<string, string>>(() => fill(first));
  const [later, setLater] = useState(false);
  const lease = leases.find((l) => l.id === leaseId);
  const num = (id: string) => parseAmount(vals[id]) ?? 0;
  const sum = Math.round((lease?.rows ?? []).reduce((a, r) => a + num(r.id), 0) * 100) / 100;
  const rest = Math.round((s.amount - sum) * 100) / 100;
  const months = [...new Set((lease?.rows ?? []).map((r) => r.month))].filter((x) => later || x <= month || lease?.rows.some((r) => r.month === x && num(r.id) > 0));
  const hasLater = (lease?.rows ?? []).some((r) => r.month > month && !num(r.id));
  const hasArrears = (lease?.rows ?? []).some((r) => r.month < month) && (lease?.rows ?? []).some((r) => r.month === month);
  const monthName = (x: string) => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${x}-01T00:00:00Z`));
  const cols = [
    { key: "MIETE", label: t("review.cold") }, { key: "NEBENKOSTEN", label: t("review.nk") },
    ...(lease?.rows.some((r) => r.type !== "MIETE" && r.type !== "NEBENKOSTEN") ? [{ key: "*", label: t("review.misc") }] : []),
  ];

  return (
    <form
      ref={formRef} className="space-y-4" data-testid="review-rent"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const fd = new FormData();
        for (const k of ["flag", "flagNote", "flagDue"]) fd.set(k, String(form.get(k) ?? ""));
        fd.set("paymentId", s.id);
        fd.set("leaseId", leaseId);
        fd.set("rows", JSON.stringify((lease?.rows ?? []).map((r) => ({ id: r.id, amount: num(r.id) })).filter((r) => r.amount > 0)));
        run(reviewRent, fd, { undo: true });
      }}
    >
      <Select
        name="leaseId" label={t("review.lease")} value={leaseId} options={leases.map((l) => ({ value: l.id, label: [l.label, l.who].filter(Boolean).join(" · ") }))}
        onChange={(id) => {
          setLease(id);
          setVals(fill(id));
        }}
      />
      {lease && (
        <div className="space-y-2">
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-3 py-2 font-normal">{t("review.month")}</th>
                  {cols.map((c) => <th key={c.key} className="px-3 py-2 text-right font-normal">{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {months.map((mo) => {
                  const rows = lease.rows.filter((r) => r.month === mo);
                  return (
                    <tr key={mo} className="border-b last:border-0" data-testid={`rent-${mo}`}>
                      <td className="whitespace-nowrap px-3 py-2">
                        {monthName(mo)}
                        {rows.some((r) => r.isNew) && <span className="ml-2 text-xs text-muted-foreground">{t("review.new")}</span>}
                      </td>
                      {cols.map((c) => (
                        <td key={c.key} className="px-3 py-1.5">
                          {rows.filter((r) => (c.key === "*" ? r.type !== "MIETE" && r.type !== "NEBENKOSTEN" : r.type === c.key)).map((r) => (
                            <div key={r.id} className="flex items-center justify-end gap-2">
                              <span className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">{t("review.of", { amount: m(r.open) })}</span>
                              <input
                                value={vals[r.id] ?? ""} onChange={(e) => setVals({ ...vals, [r.id]: e.target.value })} inputMode="decimal" placeholder="0"
                                aria-label={`${monthName(mo)} ${c.label}`} data-testid={`rent-${mo}-${r.type}`}
                                className="h-8 w-24 rounded-lg border border-input bg-transparent px-2 text-right tabular-nums dark:bg-input/30"
                              />
                            </div>
                          ))}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="flex gap-2">
              {hasArrears && (
                <>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setVals(fill(leaseId, "arrears"))}>{t("review.arrearsFirst")}</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setVals(fill(leaseId, "month"))}>{t("review.onlyMonth", { month: monthName(month) })}</Button>
                </>
              )}
              {hasLater && !later && <Button type="button" size="sm" variant="ghost" onClick={() => setLater(true)}>{t("review.laterMonths")}</Button>}
            </span>
            <span className={cn("tabular-nums", rest < 0 ? "text-destructive" : rest > 0 && "text-amber-600 dark:text-amber-400")} data-testid="rent-rest">
              {t("review.sumRest", { sum: m(sum), rest: m(rest) })}
            </span>
          </div>
        </div>
      )}
      {foot}
    </form>
  );
}

type Line = { account: string; place: string; measureId: string; /** leer = Rest (letzte Zeile) */ amount: string };

/**
 * Kosten: Konto und Objekt/Wohnung, bei Bedarf auf mehrere Zeilen aufgeteilt; Umlage, Schlüssel und Vertrag stehen
 * als Text da und öffnen sich mit „ändern“.
 */
function CostFields({ s, locale, currency }: { s: Selected; locale: string; currency: Currency }) {
  const t = useTranslations();
  const o = s.options;
  const m = (x: number) => money(x, locale, currency);
  const show = (n: number) => (locale.startsWith("en") ? n.toFixed(2) : n.toFixed(2).replace(".", ","));
  const [lines, setLines] = useState<Line[]>(() => o.suggest.lines.map((l) => ({ ...l, amount: l.amount == null || o.suggest.lines.length === 1 ? "" : show(l.amount) })));
  const [more, setMore] = useState(false);
  const [rule, setRule] = useState(false);
  const split = lines.length > 1;
  const set = (i: number, x: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...x } : l)));
  // Maßnahme nur bei Instandhaltung anbieten; eine schon gewählte bleibt sichtbar
  const upkeep = (account: string) => account === "type:INSTANDHALTUNG" || o.accounts.some((a) => `acc:${a.id}` === account && a.costType === "INSTANDHALTUNG");
  const withMeasure = (l: Line) => !s.inbound && o.measures.length > 0 && (upkeep(l.account) || !!l.measureId);

  // das letzte leere Betragsfeld zeigt den Rest, sobald alle anderen ausgefüllt sind
  const given = lines.map((l) => parseAmount(l.amount));
  const empty = lines.map((l, i) => (l.amount.trim() ? -1 : i)).filter((i) => i >= 0);
  const left = splitRest(s.amount, given.map((x) => x ?? 0));
  const amounts = !split ? [s.amount] : given.map((x, i) => x ?? (empty.length === 1 && empty[0] === i && Math.abs(left) >= 0.005 ? left : null));
  const rest = splitRest(s.amount, amounts.map((x) => x ?? 0));

  const { account, place } = lines[0];
  const propertyId = place.startsWith("u:") ? o.properties.find((p) => p.units.some((u) => `u:${u.id}` === place))?.id : place.slice(2);
  const defaults = useMemo(() => accountDefaults(o.accounts, o.types, o.overrides.filter((x) => x.propertyId === propertyId)), [o, propertyId]);
  const d = defaults[account];
  const keyName = (enc: string | null | undefined) =>
    !enc ? t("allocationMethod.AREA") : enc.startsWith("KEY:") ? (o.keys.find((k) => k.id === enc.slice(4))?.name ?? t("allocationMethod.KEY")) : t(`allocationMethod.${enc}`);
  const umlage = d?.umlagefaehig !== "false";
  const text = [
    umlage ? t("review.umlageYes") : t("review.umlageNo"),
    ...(!umlage ? [] : place.startsWith("u:") ? [t("review.onlyUnit")] : [d?.method2 ? `${d.share1Pct ?? 50} % ${keyName(d.method)} / ${100 - Number(d.share1Pct ?? 50)} % ${keyName(d.method2)}` : keyName(d?.method)]),
    ...(d?.s35aKind ? [t("keys.s35aKind")] : []),
    ...(o.suggest.contractId ? [`${t("contracts.contract")}: ${o.contracts.find((c) => c.id === o.suggest.contractId)?.label ?? ""}`] : []),
  ].join(" · ");
  // mit gewählter Maßnahme gilt deren Wohnung bzw. Haus
  const pickMeasure = (i: number, id: string) => set(i, { measureId: id, ...(id ? { place: o.measures.find((x) => x.id === id)!.place } : {}) });

  return (
    <>
      <input type="hidden" name="lines" value={JSON.stringify(lines.map((l, i) => ({ account: l.account, place: l.place, measureId: l.measureId, amount: amounts[i] })))} />
      <div className="space-y-3">
        {lines.map((l, i) => (
          <div key={i} className={cn("grid gap-3 sm:grid-cols-2", split && "rounded-lg border p-3")} data-testid={`cost-line-${i}`}>
            <Select name={i ? `account_${i}` : "account"} label={t("review.costAccount")} options={o.accountOptions} value={l.account} onChange={(v) => set(i, { account: v, ...(upkeep(v) ? {} : { measureId: "" }) })} />
            <label className="grid gap-1 text-sm">
              {t("review.place")}
              <select name={i ? `place_${i}` : "place"} required value={l.place} onChange={(e) => set(i, { place: e.target.value })} className={FIELD}>
                <option value="">—</option>
                {o.properties.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    <option value={`p:${p.id}`}>{o.properties.length > 1 ? `${p.name} · ${t("review.wholeProperty")}` : t("review.wholeProperty")}</option>
                    {p.units.map((u) => <option key={u.id} value={`u:${u.id}`}>{u.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            {withMeasure(l) && (
              <Select name={`measure_${i}`} label={t("review.measure")} required={false} options={o.measures.map((x) => ({ value: x.id, label: x.label }))} value={l.measureId} onChange={(v) => pickMeasure(i, v)} />
            )}
            {split && (
              <div className="flex items-end gap-2">
                <label className="grid flex-1 gap-1 text-sm">
                  {t("review.amount")}
                  <input
                    name={`amount_${i}`} inputMode="decimal" required={amounts[i] == null} value={l.amount} placeholder={amounts[i] != null ? show(amounts[i]!) : ""} onChange={(e) => set(i, { amount: e.target.value })}
                    className={cn(FIELD, "text-right tabular-nums")}
                  />
                </label>
                <Button type="button" size="icon" variant="ghost" aria-label={t("common.delete")} title={t("common.delete")} onClick={() => setLines(lines.filter((_, j) => j !== i))} data-testid={`cost-remove-${i}`}>
                  <X className="size-4" />
                </Button>
              </div>
            )}
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Button
            type="button" size="sm" variant="outline" data-testid="cost-split"
            onClick={() => setLines([...lines, { account: "", place: lines[lines.length - 1].place, measureId: "", amount: "" }])}
          >
            <Plus className="size-4" />
            {t(split ? "review.addLine" : "review.split")}
          </Button>
          {split && (
            <span className={cn("tabular-nums", Math.abs(rest) >= 0.005 && "text-destructive")} data-testid="cost-rest">
              {t("review.sumRest", { sum: m(s.amount - rest), rest: m(rest) })}
            </span>
          )}
        </div>
      </div>
      {!split && account && place && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-testid="review-derived">
          <span>{text}</span>
          {!more && <Button type="button" size="sm" variant="link" className="h-auto p-0" onClick={() => setMore(true)} data-testid="review-more">{t("review.change")}</Button>}
        </div>
      )}
      {more && !split ? (
        <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">
            {t("review.umlage")}
            <select name="umlagefaehig" className={FIELD}>
              <option value="">{t("review.byAccount")}</option>
              <option value="1">{t("common.yes")}</option>
              <option value="0">{t("common.no")}</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            {t("keys.method")}
            <select name="keyMethod" className={FIELD}>
              <option value="">{t("review.byAccount")}</option>
              {["AREA", "HEATING_AREA", "ROOMS", "UNITS", "PERSONS", "CONSUMPTION", "MEA"].map((k) => <option key={k} value={k}>{t(`allocationMethod.${k}`)}</option>)}
            </select>
          </label>
          <Select name="contractId" label={t("contracts.contract")} required={false} value={o.suggest.contractId} options={o.contracts.map((c) => ({ value: c.id, label: c.label }))} />
          <label className="grid gap-1 text-sm sm:col-span-3">
            {t("review.note")}
            <input name="note" className={FIELD} />
          </label>
        </div>
      ) : (
        <input type="hidden" name="contractId" value={o.suggest.contractId} />
      )}
      {!s.inbound && (s.iban || s.counterparty) && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="rule" value="1" className="size-4" checked={rule} onChange={(e) => setRule(e.target.checked)} />
            {t("review.rule")}
          </label>
          {rule && (
            <label className="flex items-center gap-2 text-muted-foreground">
              {t("expenseRule.matchText")}
              <input name="ruleText" defaultValue={o.suggest.ruleText} className={cn(FIELD, "w-48")} />
            </label>
          )}
        </div>
      )}
    </>
  );
}
