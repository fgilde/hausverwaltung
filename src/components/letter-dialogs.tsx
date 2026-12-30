"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { outboxToast } from "@/components/outbox-toast";
import { FileCheck, FileText, Mailbox, Paperclip, Pencil, Plus, Save, Send, TriangleAlert, RefreshCw, Eye } from "lucide-react";
import { bulkLetter, createLetter, letterStatementToTenants, sendLetter, refreshLetters, updateLetter, uploadLetterProof } from "@/server/actions/letters";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { RichTextEditor } from "@/components/rich-text-editor";
import { templateHtml } from "@/lib/mail-html";
import { GREETING_STYLES, type GreetingStyle } from "@/lib/greeting";

export type ProviderInfo = { id: "PINGEN" | "EPOST"; test: boolean };
type Recipient = { id: string; label: string; address: string[] };
type Tpl = { id: string; name: string; subject: string | null; body: string };
/** Gespeicherter Brief zum Bearbeiten (Entwurf oder fehlgeschlagen). */
export type EditLetter = {
  id: string; personId: string | null; recipient: string; place: string | null; letterDate: string | null;
  subject: string; body: string; attachmentIds: string[];
};

const fieldCls = cn(
  "flex w-full rounded-lg border border-input bg-transparent px-3 text-sm shadow-xs",
  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none dark:bg-input/30",
);

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

/** Geworfene Fehler der Server-Action als Meldung anzeigen statt den Dialog abzubrechen (wie CrudDialog). */
function safe(action: Action, fallback: string): Action {
  return async (prev, fd) => {
    try {
      return await action(prev, fd);
    } catch (e) {
      if (e && typeof e === "object" && "digest" in e && String((e as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
      return { error: e instanceof Error ? e.message : fallback };
    }
  };
}

/** Erfolg genau einmal je Absenden behandeln (wie CrudDialog). */
function useDone(state: ActionState, onOk: () => void) {
  const handled = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state.ok && handled.current !== state) {
      handled.current = state;
      onOk();
    }
  }, [state, onOk]);
}

type PriceResult = { total: number; currency: string; letters: number; pages: number[] } | { error: string } | { none: true };

/**
 * Kosten laut Pingen (Preisrechner) für das umgebende Formular: neu berechnet, sobald sich
 * ein Feld ändert. kind sagt dem Server, welche Briefe das Formular verschicken würde.
 */
function usePingenPrice(box: React.RefObject<HTMLDivElement | null>, active: boolean, kind: string) {
  const [tick, setTick] = useState(0);
  // für welchen Stand (tick) das Ergebnis gilt; weicht er ab, wird gerade gerechnet
  const [state, setState] = useState<{ tick: number; result: PriceResult | null }>({ tick: -1, result: null });
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form || !active) return;
    const bump = () => setTick((n) => n + 1);
    form.addEventListener("input", bump);
    form.addEventListener("change", bump);
    return () => {
      form.removeEventListener("input", bump);
      form.removeEventListener("change", bump);
    };
  }, [box, active]);
  useEffect(() => {
    const form = box.current?.closest("form");
    if (!form || !active) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const fd = new FormData(form);
      fd.set("priceKind", kind);
      try {
        const res = await fetch("/api/letters/price", { method: "POST", body: fd, signal: ctrl.signal });
        setState({ tick, result: res.ok ? ((await res.json()) as PriceResult) : { error: String(res.status) } });
      } catch {
        // abgebrochen (neue Eingabe) oder offline
      }
    }, 700);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [box, active, kind, tick]);
  return active ? { loading: state.tick !== tick, result: state.result } : { loading: false, result: null };
}

function PriceLine({ loading, result }: { loading: boolean; result: PriceResult | null }) {
  const t = useTranslations("letters");
  const locale = useLocale();
  if (!loading && (!result || "none" in result)) return null;
  let text: string;
  let warn = false;
  if (loading && !result) text = t("priceLoading");
  else if (result && "error" in result) {
    text = t("priceError", { error: result.error });
    warn = true;
  } else if (result && "total" in result) {
    const amount = new Intl.NumberFormat(locale, { style: "currency", currency: result.currency || "EUR" }).format(result.total);
    text =
      result.letters > 1
        ? t("priceMany", { amount, letters: result.letters })
        : t("priceOne", { amount, pages: result.pages[0] ?? 0 });
  } else return null;
  return (
    <p data-testid="letter-price" className={cn("text-sm", warn ? "text-amber-600 dark:text-amber-400" : "font-medium", loading && "opacity-60")}>
      {text}
    </p>
  );
}

/** Versandweg und -optionen; ohne eingerichteten Anbieter nur „PDF erstellen“. */
export function ShippingFields({
  providers,
  allowNone,
  onProvider,
  priceKind = "form",
}: {
  providers: ProviderInfo[];
  allowNone: boolean;
  onProvider: (p: string) => void;
  /** Welche Briefe das Formular verschickt (für die Kosten): form | stored | dunning | wohnungsgeber | statement */
  priceKind?: string;
}) {
  const t = useTranslations("letters");
  const [provider, setProvider] = useState(allowNone ? "" : (providers[0]?.id ?? ""));
  useEffect(() => onProvider(provider), [provider, onProvider]);
  const box = useRef<HTMLDivElement>(null);
  const price = usePingenPrice(box, provider === "PINGEN", priceKind);
  if (providers.length === 0) return <p className="text-xs text-muted-foreground">{t("noProvider")}</p>;
  const current = providers.find((p) => p.id === provider);
  return (
    <div ref={box} className="space-y-3 rounded-lg border p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="lProvider">{t("provider")}</Label>
          <select id="lProvider" name="provider" value={provider} onChange={(e) => setProvider(e.target.value)} className={cn(fieldCls, "h-9")}>
            {allowNone && <option value="">{t("providerNone")}</option>}
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {t(`provider_${p.id}`)}
                {p.test ? ` (${t("testMode")})` : ""}
              </option>
            ))}
          </select>
        </div>
        {provider && (
          <div className="space-y-1.5">
            <Label htmlFor="lMode">{t("mode")}</Label>
            <select id="lMode" name="mode" defaultValue="standard" className={cn(fieldCls, "h-9")}>
              <option value="standard">{t("modeStandard")}</option>
              {provider === "PINGEN" && <option value="fast">{t("modeFast")}</option>}
              <option value="registered">{t("modeRegistered")}</option>
            </select>
          </div>
        )}
      </div>
      {provider && (
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="color" className="size-4" /> {t("color")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="duplex" className="size-4" /> {t("duplex")}
          </label>
        </div>
      )}
      {current?.test && <p className="text-xs text-amber-600 dark:text-amber-400">{t("testHint")}</p>}
      <PriceLine {...price} />
    </div>
  );
}

type GreetingPreview = { sample: string; letters: number; missing: string[] };

/** Begrüßung im Dialog (#170): Beispiel und Empfänger ohne Anrede vom Server, kurz entprellt. */
function useGreetingPreview(personId: string, style: GreetingStyle, custom: string) {
  const [result, setResult] = useState<{ key: string; data: GreetingPreview } | null>(null);
  const key = [personId, style, style === "CUSTOM" ? custom : ""].join("|");
  useEffect(() => {
    if (!personId) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const fd = new FormData();
      const [audience, propertyId] = personId.includes(":") ? personId.split(":") : ["", ""];
      if (audience) {
        fd.set("audience", audience);
        fd.set("propertyId", propertyId);
      } else fd.set("personId", personId);
      fd.set("greetingStyle", style);
      fd.set("greetingCustom", custom);
      try {
        const res = await fetch("/api/letters/greeting", { method: "POST", body: fd, signal: ctrl.signal });
        if (res.ok) setResult({ key, data: (await res.json()) as GreetingPreview });
      } catch {
        // abgebrochen oder offline: keine Vorschau
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, personId, style, custom]);
  return result?.key === key ? result.data : null;
}

export function LetterDialog({
  recipients,
  properties = [],
  templates,
  providers,
  documents,
  place,
  today,
  letter,
  greeting = { style: "NEUTRAL", custom: null },
}: {
  /** Bearbeiten-Modus: Brief vorbelegen, ohne Empfängerauswahl/Serienbrief */
  letter?: EditLetter;
  /** Begrüßungsform des Mandanten (#170), im Dialog für diesen Brief änderbar */
  greeting?: { style: GreetingStyle; custom: string | null };
  recipients: Recipient[];
  properties?: { value: string; label: string }[]; // Serienbrief an Mieter/Eigentümer eines Objekts
  documents: { id: string; name: string }[]; // PDF-Dokumente als Anlagen (#66)
  templates: Tpl[];
  providers: ProviderInfo[];
  place: string;
  today: string;
}) {
  const t = useTranslations("letters");
  const tc = useTranslations("common");
  const tRoot = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [personId, setPersonId] = useState(letter?.personId ?? "");
  const [recipient, setRecipient] = useState(letter?.recipient ?? "");
  const [subject, setSubject] = useState(letter?.subject ?? "");
  const [initialBody, setInitialBody] = useState(letter ? templateHtml(letter.body) : "");
  const [editorKey, setEditorKey] = useState(0);
  const [provider, setProvider] = useState("");
  // Begrüßung (#170): bei Serienbriefen standardmäßig automatisch, Form aus den Einstellungen
  const [autoGreeting, setAutoGreeting] = useState(false);
  const [greetStyle, setGreetStyle] = useState<GreetingStyle>(greeting.style);
  const [greetCustom, setGreetCustom] = useState(greeting.custom ?? "");
  // Beim Bearbeiten steht die Begrüßung schon im Text; updateLetter fügt keine weitere ein
  const greetPreview = useGreetingPreview(letter ? "" : personId, greetStyle, greetCustom);
  const [state1, action, pending1] = useActionState<ActionState, FormData>(safe(createLetter, tc("actionFailed")), {});
  const [state2, bulkAction, pending2] = useActionState<ActionState, FormData>(safe(bulkLetter, tc("actionFailed")), {});
  const [state3, editAction, pending3] = useActionState<ActionState, FormData>(safe(updateLetter, tc("actionFailed")), {});
  const pending = pending1 || pending2 || pending3;
  const [lastDraft, setLastDraft] = useState(false); // zuletzt „Als Entwurf speichern“
  const done = (s: ActionState) => () => {
    setOpen(false);
    if (lastDraft) toast.success(t("draftSaved"));
    else outboxToast(tRoot, s.notice, t(provider ? "sent" : letter ? "updated" : "created"));
    if (s.info) toast.warning(s.info);
    router.refresh();
  };
  useDone(state1, done(state1));
  useDone(state2, done(state2));
  useDone(state3, done(state3));
  // Serienbrief: "MIETER:<objekt>" bzw. "EIGENTUEMER:<objekt>"
  const [audience, propertyId] = personId.includes(":") ? personId.split(":") : ["", ""];
  const submitAction = letter ? editAction : audience ? bulkAction : action;
  const state = letter ? state3 : audience ? state2 : state1;
  // Formular-Aktion je Button: „Als Entwurf speichern“ setzt draft in den Formulardaten
  // (name/value des Buttons kommen bei formAction nicht an)
  const submitAs = (draft: boolean) => (fd: FormData) => {
    setLastDraft(draft);
    if (draft) fd.set("draft", "1");
    submitAction(fd);
  };

  function pickPerson(id: string) {
    setPersonId(id);
    setAutoGreeting(id.includes(":"));
    if (id.includes(":")) return;
    const r = recipients.find((x) => x.id === id);
    if (r) setRecipient(r.address.join("\n"));
  }
  function pickTemplate(id: string) {
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    if (tpl.subject) setSubject(tpl.subject);
    setInitialBody(templateHtml(tpl.body));
    setEditorKey((k) => k + 1); // Editor mit Vorlage neu aufbauen
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {letter ? (
        <DialogTrigger render={<Button variant="ghost" size="sm" title={t("edit")} aria-label={t("edit")} />}>
          <Pencil className="size-4" />
        </DialogTrigger>
      ) : (
        <DialogTrigger render={<Button size="sm" variant="outline" />}>
          <Plus className="size-4" /> {t("new")}
        </DialogTrigger>
      )}
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{letter ? t("edit") : t("new")}</DialogTitle>
        </DialogHeader>
        {/* Standard-Absenden = Vorschau (PDF in neuem Tab); Erstellen/Senden über die Server-Action */}
        <form method="post" action="/api/letters/preview" target="_blank" className="space-y-4">
          {audience ? (
            <>
              <input type="hidden" name="audience" value={audience} />
              <input type="hidden" name="propertyId" value={propertyId} />
            </>
          ) : (
            <input type="hidden" name="personId" value={personId} />
          )}
          {letter && <input type="hidden" name="id" value={letter.id} />}          {!letter && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lPerson">{t("recipientPick")}</Label>
              <select id="lPerson" value={personId} onChange={(e) => pickPerson(e.target.value)} className={cn(fieldCls, "h-9")}>
                <option value="">—</option>
                {properties.length > 0 && (
                  <optgroup label={t("serial")}>
                    {properties.flatMap((p) => [
                      <option key={`M${p.value}`} value={`MIETER:${p.value}`}>{t("serialRenters", { name: p.label })}</option>,
                      <option key={`E${p.value}`} value={`EIGENTUEMER:${p.value}`}>{t("serialOwners", { name: p.label })}</option>,
                    ])}
                  </optgroup>
                )}
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>
            {templates.length > 0 && (
              <div className="space-y-1.5">
                <Label htmlFor="lTpl">{t("template")}</Label>
                <select id="lTpl" defaultValue="" onChange={(e) => pickTemplate(e.target.value)} className={cn(fieldCls, "h-9")}>
                  <option value="">—</option>
                  {templates.map((tp) => (
                    <option key={tp.id} value={tp.id}>{tp.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          )}
          {audience ? (
            <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">{t(audience === "MIETER" ? "serialHintRenters" : "serialHintOwners")}</p>
          ) : (
          <div className="space-y-1.5">
            <Label htmlFor="lRecipient">{t("recipient")}</Label>
            <textarea
              id="lRecipient"
              name="recipient"
              rows={4}
              required
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder={t("recipientPlaceholder")}
              className={cn(fieldCls, "py-2 font-mono")}
            />
            <p className="text-xs text-muted-foreground">{t("recipientHint")}</p>
          </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="lPlace">{t("place")}</Label>
              <Input id="lPlace" name="place" defaultValue={letter ? (letter.place ?? "") : place} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lDate">{t("date")}</Label>
              <Input id="lDate" name="date" defaultValue={letter ? (letter.letterDate ?? "") : today} />
            </div>
          </div>
          {personId && !letter && (
            <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/30 p-3">
              <label className="flex h-9 items-center gap-2 text-sm">
                <input type="checkbox" name="autoGreeting" checked={autoGreeting} onChange={(e) => setAutoGreeting(e.target.checked)} className="size-4" />
                {t("autoGreeting")}
              </label>
              <div className="min-w-44 flex-1 space-y-1.5">
                <Label htmlFor="lGreetStyle">{t("greetingStyle")}</Label>
                <select id="lGreetStyle" name="greetingStyle" value={greetStyle} onChange={(e) => setGreetStyle(e.target.value as GreetingStyle)} className={cn(fieldCls, "h-9")}>
                  {GREETING_STYLES.map((s) => (
                    <option key={s} value={s}>{tRoot(`greeting.style_${s}`)}</option>
                  ))}
                </select>
              </div>
              {greetStyle === "CUSTOM" && (
                <div className="min-w-44 flex-1 space-y-1.5">
                  <Label htmlFor="lGreetCustom">{tRoot("greeting.custom")}</Label>
                  <Input id="lGreetCustom" name="greetingCustom" value={greetCustom} onChange={(e) => setGreetCustom(e.target.value)} placeholder="Hallo {anrede} {nachname}" />
                </div>
              )}
              {greetPreview && greetPreview.sample && (
                <p className="w-full text-sm">
                  <span className="text-muted-foreground">{t(greetPreview.letters > 1 ? "greetingPreviewFirst" : "greetingPreview")}:</span> {greetPreview.sample},
                </p>
              )}
              {greetPreview && greetPreview.missing.length > 0 && (
                <p className="flex w-full items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                  <TriangleAlert className="mt-px size-3.5 shrink-0" />
                  <span>
                    {t("greetingMissing", {
                      names: greetPreview.missing.slice(0, 5).join(", ") + (greetPreview.missing.length > 5 ? " …" : ""),
                    })}
                  </span>
                </p>
              )}
              <p className="w-full text-xs text-muted-foreground">{t("greetingHint")}</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="lSubject">{t("subject")}</Label>
            <Input id="lSubject" name="subject" required value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lBody">{t("body")}</Label>
            <RichTextEditor key={editorKey} id="lBody" name="body" initialHtml={initialBody} />
          </div>
          {documents.length > 0 && (
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Paperclip className="size-4" /> {t("attachments")}
              </Label>
              <div className="max-h-40 space-y-1 overflow-auto rounded-lg border p-2">
                {documents.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted">
                    <input type="checkbox" name="documentIds" value={d.id} defaultChecked={letter?.attachmentIds.includes(d.id)} className="size-4" />
                    <span className="truncate">{d.name}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{t("attachmentsHint")}</p>
            </div>
          )}
          <ShippingFields providers={providers} allowNone onProvider={setProvider} />
          {state.error && (
            <p className="flex items-center gap-1 text-sm text-destructive">
              <TriangleAlert className="size-4" /> {state.error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tc("cancel")}
            </Button>
            <Button type="submit" variant="outline">
              <Eye className="size-4" /> {t("preview")}
            </Button>
            {/* Entwurf: speichern ohne PDF und ohne Versand, später bearbeiten */}
            <Button type="submit" variant="outline" formAction={submitAs(true)} disabled={pending}>
              <Save className="size-4" /> {t("saveDraft")}
            </Button>
            <Button type="submit" formAction={submitAs(false)} disabled={pending}>
              {provider ? <Send className="size-4" /> : <FileText className="size-4" />}
              {pending ? t("working") : provider ? t("createSend") : t("create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Erstellten Brief (Entwurf/Fehler) nachträglich versenden. */
export function LetterSendDialog({ id, providers }: { id: string; providers: ProviderInfo[] }) {
  const t = useTranslations("letters");
  const tc = useTranslations("common");
  const tRoot = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ActionState, FormData>(safe(sendLetter, tc("actionFailed")), {});
  useDone(state, () => {
    setOpen(false);
    outboxToast(tRoot, state.notice, t("sent"));
    router.refresh();
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" size="sm" />}>
        <Send className="size-4" /> {t("send")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("send")}</DialogTitle>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <input type="hidden" name="id" value={id} />
          <ShippingFields providers={providers} allowNone={false} onProvider={() => {}} priceKind="stored" />
          {state.error && (
            <p className="flex items-center gap-1 text-sm text-destructive">
              <TriangleAlert className="size-4" /> {state.error}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              <Send className="size-4" /> {pending ? t("working") : t("send")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LetterRefreshButton() {
  const t = useTranslations("letters");
  const router = useRouter();
  const [state, action, pending] = useActionState<ActionState, FormData>(refreshLetters, {});
  useDone(state, () => router.refresh());
  return (
    <form action={action}>
      <Button type="submit" variant="ghost" size="sm" disabled={pending}>
        <RefreshCw className={cn("size-4", pending && "animate-spin")} /> {t("refresh")}
      </Button>
    </form>
  );
}

/** Auslieferungsbeleg am Einschreiben ablegen: Datei wählen lädt sofort hoch. */
export function LetterProofUpload({ id }: { id: string }) {
  const t = useTranslations("letters");
  const tc = useTranslations("common");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, action, pending] = useActionState<ActionState, FormData>(safe(uploadLetterProof, tc("actionFailed")), {});
  useDone(state, () => router.refresh());
  useEffect(() => {
    if (state.error) toast.error(state.error);
  }, [state]);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input ref={input} type="file" name="file" accept="application/pdf,image/png,image/jpeg" className="hidden" aria-label={t("proofUpload")} onChange={(e) => e.target.files?.length && e.target.form?.requestSubmit()} />
      <Button type="button" variant="ghost" size="sm" disabled={pending} title={t("proofUpload")} aria-label={t("proofUpload")} onClick={() => input.current?.click()}>
        <FileCheck className="size-4" />
      </Button>
    </form>
  );
}

/** Betriebskostenabrechnung per Post an die Mieter: Versandweg wählen oder nur als Brief-Entwurf anlegen. */
export function StatementLetterDialog({ propertyId, year, providers }: { propertyId: string; year: number; providers: ProviderInfo[] }) {
  const t = useTranslations("letters");
  const ts = useTranslations("statements");
  const tc = useTranslations("common");
  const tRoot = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState("");
  const [state, action, pending] = useActionState<ActionState, FormData>(safe(letterStatementToTenants, tc("actionFailed")), {});
  useDone(state, () => {
    setOpen(false);
    outboxToast(tRoot, state.notice, t(provider ? "sent" : "created"));
    if (state.info) toast.warning(state.info);
    router.refresh();
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline" />}>
        <Mailbox className="size-4" /> {ts("letterTenants")}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ts("letterTenants")}</DialogTitle>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <input type="hidden" name="propertyId" value={propertyId} />
          <input type="hidden" name="year" value={year} />
          <p className="text-sm text-muted-foreground">{ts("letterTenantsHint")}</p>
          <ShippingFields providers={providers} allowNone onProvider={setProvider} priceKind="statement" />
          {state.error && (
            <p className="flex items-center gap-1 text-sm text-destructive">
              <TriangleAlert className="size-4" /> {state.error}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>
              {provider ? <Send className="size-4" /> : <FileText className="size-4" />}
              {pending ? t("working") : provider ? t("createSend") : t("create")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
