"use client";

import * as React from "react";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { outboxToast } from "@/components/outbox-toast";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export function CrudDialog({
  trigger,
  title,
  action,
  submitLabel,
  extraActions,
  defaultOpen,
  children,
}: {
  trigger: React.ReactElement;
  title: string;
  action: Action;
  submitLabel?: string;
  extraActions?: React.ReactNode; // weitere Submit-Buttons, z. B. „Als Entwurf speichern“
  defaultOpen?: boolean; // beim Laden offen, z. B. E-Mail an Kontakt aus der Personenliste (#159)
  children: React.ReactNode;
}) {
  const t = useTranslations("common");
  const tRoot = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(!!defaultOpen);
  // Wirft die Server-Action (statt {error} zurückzugeben), blieb der Dialog
  // sonst offen ohne Hinweis. Fehler abfangen und anzeigen; echte Redirects
  // (NEXT_REDIRECT, z. B. Login-Guard) müssen durchgereicht werden.
  const safeAction: Action = async (prev, fd) => {
    try {
      const res = await action(prev, fd);
      // Hier statt im Effekt: Neuladen kann den Dialog samt Zeile entfernen (z. B. Entwurf gesendet)
      if (res.ok) outboxToast(tRoot, res.notice, res.error ?? t("saved")); // ok + error = Zusammenfassung (Import)
      return res;
    } catch (e) {
      if (e && typeof e === "object" && "digest" in e && String((e as { digest?: unknown }).digest).startsWith("NEXT_REDIRECT")) {
        throw e;
      }
      return { error: e instanceof Error ? e.message : t("actionFailed") };
    }
  };
  const [state, formAction, pending] = useActionState<ActionState, FormData>(safeAction, {});

  const initial = useRef<string | null>(null);

  // Erfolg genau EINMAL je Absenden behandeln. Ohne den Ref-Guard feuerte der
  // Effekt bei jedem Re-Render (durch router.refresh) erneut → Toast-Endlosschleife.
  const handledState = useRef<ActionState | null>(null);
  useEffect(() => {
    if (state.ok && handledState.current !== state) {
      handledState.current = state;
      setOpen(false);
      initial.current = null;
      router.refresh(); // abhängige Übersichten sofort aktualisieren
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Escape, Klick daneben oder X mit geänderten Feldern: erst nachfragen. Vergleichsstand ist der bei der ersten Bedienung.
  const form = useRef<HTMLFormElement>(null);
  const content = () => (form.current ? JSON.stringify([...new FormData(form.current)].map(([k, v]) => [k, v instanceof File ? v.name : v])) : null);
  const remember = () => { initial.current ??= content(); };
  function onOpenChange(next: boolean) {
    if (!next && !pending && initial.current !== null && initial.current !== content() && !window.confirm(t("discard"))) return;
    initial.current = null;
    setOpen(next);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={trigger} />
      {/* nie höher als das Fenster: lange Formulare (z. B. Ticket mit Melder-Nachricht) scrollen */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {/* key remountet Formular je Öffnung → frische Felder. Absenden per onSubmit statt action={…}:
            React setzt sonst nach jeder Action alle Felder zurück, auch wenn sie mit Fehler endet. */}
        <form
          key={open ? "open" : "closed"}
          ref={form}
          onFocusCapture={remember}
          onPointerDownCapture={remember}
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            // submitter mitnehmen: weitere Submit-Knöpfe mit name/value (z. B. „Als Entwurf speichern“)
            const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
            startTransition(() => formAction(fd));
          }}
        >
          {children}
          {!state.ok && state.error && <p className="text-sm text-destructive">{state.error}</p>}
          {!state.ok && state.confirm && (
            <div className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm" role="alert" data-testid="dialog-confirm">
              <p>{state.confirm}</p>
              <label className="flex items-center gap-2 font-medium">
                {/* key: neue Rückfrage muss neu bestätigt werden */}
                <input key={state.confirm} type="checkbox" name="confirm" value={state.confirm} required className="size-4" />
                {t("saveAnyway")}
              </label>
            </div>
          )}
          <DialogFooter>
            {extraActions}
            <Button type="submit" disabled={pending}>
              {submitLabel ?? t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
