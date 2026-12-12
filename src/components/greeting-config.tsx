"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, TriangleAlert, MessageSquareQuote } from "lucide-react";
import { updateGreetingConfig } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { GREETING_STYLES, greeting, type GreetingStyle } from "@/lib/greeting";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const selectCls = "flex h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm";

// Beispiele für die Vorschau der gewählten Form
const SAMPLE = [
  { firstName: "Anna", lastName: "Alt", salutation: "FRAU" as const },
  { firstName: "Bert", lastName: "Alt", salutation: "HERR" as const },
];

/** Begrüßung in Briefen und Mails (#170): Standardform des Mandanten. */
export function GreetingConfig({ style, custom }: { style: GreetingStyle; custom: string | null }) {
  const t = useTranslations("greeting");
  const [state, action, pending] = useActionState<ActionState, FormData>(updateGreetingConfig, {});
  const [current, setCurrent] = useState<GreetingStyle>(style);
  const [customText, setCustomText] = useState(custom ?? "");
  const example = greeting(SAMPLE, { style: current, custom: customText });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageSquareQuote className="size-4" /> {t("title")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="greetingStyle">{t("style")}</Label>
              <select
                id="greetingStyle"
                name="greetingStyle"
                value={current}
                onChange={(e) => setCurrent(e.target.value as GreetingStyle)}
                className={selectCls}
              >
                {GREETING_STYLES.map((s) => (
                  <option key={s} value={s}>{t(`style_${s}`)}</option>
                ))}
              </select>
            </div>
            {current === "CUSTOM" && (
              <div className="space-y-1.5">
                <Label htmlFor="greetingCustom">{t("custom")}</Label>
                <Input
                  id="greetingCustom"
                  name="greetingCustom"
                  value={customText}
                  onChange={(e) => setCustomText(e.target.value)}
                  placeholder="Hallo {anrede} {nachname}"
                />
              </div>
            )}
          </div>
          {current === "CUSTOM" && <p className="text-xs text-muted-foreground">{t("customHint")}</p>}
          <p className="text-sm">
            <span className="text-muted-foreground">{t("example")}:</span> {example},
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>{t("save")}</Button>
            {state.error && (
              <span className="flex items-center gap-1.5 text-sm text-destructive">
                <TriangleAlert className="size-4" /> {state.error}
              </span>
            )}
            {state.ok && (
              <span className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
                <Check className="size-4" /> {t("saved")}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
