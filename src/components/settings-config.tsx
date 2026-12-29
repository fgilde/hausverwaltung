"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Sparkles, Mail, Check, TriangleAlert, Inbox, RefreshCw } from "lucide-react";
import {
  updateAiConfig,
  testAiConfig,
  updateSmtpConfig,
  testSmtpConfig,
  updateImapConfig,
  testImapConfig,
} from "@/server/actions/config";
import { syncInbox } from "@/server/actions/inbound";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

function Feedback({ state, okLabel }: { state: ActionState; okLabel: string }) {
  if (state.error)
    return (
      <span className="flex items-center gap-1.5 text-sm text-destructive">
        <TriangleAlert className="size-4" /> {state.error}
      </span>
    );
  if (state.ok)
    return (
      <span className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
        <Check className="size-4" /> {okLabel}
      </span>
    );
  return null;
}

function Field({
  name,
  label,
  type = "text",
  defaultValue,
  placeholder,
}: {
  name: string;
  label: string;
  type?: string;
  defaultValue?: string | number;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} type={type} defaultValue={defaultValue} placeholder={placeholder} />
    </div>
  );
}

export function SettingsConfig({
  ai,
  smtp,
  imap,
  section,
}: {
  ai: { provider: string | null; baseUrl: string | null; model: string | null; hasKey: boolean };
  smtp: {
    host: string | null;
    port: number | null;
    user: string | null;
    from: string | null;
    secure: boolean;
    hasPassword: boolean;
  };
  imap?: {
    host: string | null;
    port: number | null;
    user: string | null;
    mailbox: string | null;
    secure: boolean;
    hasPassword: boolean;
    autoSync: boolean;
    intervalMin: number;
    attachments: boolean;
    attachMaxMb: number;
    deleteRemote: boolean;
    lastSyncAt: string | null;
  };
  section?: "ai" | "smtp" | "imap";
}) {
  const t = useTranslations("config");
  const [aiSave, aiSaveAction, aiSaving] = useActionState<ActionState, FormData>(updateAiConfig, {});
  const [aiTest, aiTestAction, aiTesting] = useActionState<ActionState, FormData>(testAiConfig, {});
  const [smSave, smSaveAction, smSaving] = useActionState<ActionState, FormData>(updateSmtpConfig, {});
  const [smTest, smTestAction, smTesting] = useActionState<ActionState, FormData>(testSmtpConfig, {});
  const [imSave, imSaveAction, imSaving] = useActionState<ActionState, FormData>(updateImapConfig, {});
  const [imTest, imTestAction, imTesting] = useActionState<ActionState, FormData>(testImapConfig, {});
  const [imSync, imSyncAction, imSyncing] = useActionState<ActionState, FormData>(syncInbox, {});
  const imapPwPlaceholder = imap?.hasPassword ? t("keySet") : "";

  const keyPlaceholder = ai.hasKey ? t("keySet") : "sk-ant-…";
  const pwPlaceholder = smtp.hasPassword ? t("keySet") : "";

  const aiCard = (
    <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4" /> {t("aiTitle")}
          </CardTitle>
          <p className="text-xs text-muted-foreground">{t("aiHint")}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <form action={aiSaveAction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="aiProvider">{t("provider")}</Label>
              <select
                id="aiProvider"
                name="aiProvider"
                defaultValue={ai.provider ?? "anthropic"}
                className={cn(
                  "flex h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm dark:bg-input/30",
                )}
              >
                <option value="anthropic">Anthropic (Claude)</option>
                <option value="openai">OpenAI-kompatibel (OpenAI, OpenRouter, Groq, Ollama …)</option>
              </select>
            </div>
            <Field name="aiBaseUrl" label={t("baseUrl")} defaultValue={ai.baseUrl ?? ""} placeholder="https://openrouter.ai/api/v1" />
            <Field name="aiApiKey" label={t("apiKey")} type="password" placeholder={keyPlaceholder} />
            <Field name="aiModel" label={t("model")} defaultValue={ai.model ?? ""} placeholder="claude-opus-4-8 / gpt-4o-mini / …" />
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={aiSaving}>{t("save")}</Button>
              <Feedback state={aiSave} okLabel={t("saved")} />
            </div>
          </form>
          <form action={aiTestAction} className="flex items-center gap-3 border-t pt-4">
            <Button type="submit" variant="outline" disabled={aiTesting}>
              {aiTesting ? t("testing") : t("test")}
            </Button>
            <Feedback state={aiTest} okLabel={t("aiOk")} />
          </form>
        </CardContent>
      </Card>

  );

  const smtpCard = (
    <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="size-4" /> {t("smtpTitle")}
          </CardTitle>
          <p className="text-xs text-muted-foreground">{t("smtpHint")}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <form action={smSaveAction} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field name="smtpHost" label={t("host")} defaultValue={smtp.host ?? ""} placeholder="smtp.example.de" />
              <Field name="smtpPort" label={t("port")} type="number" defaultValue={smtp.port ?? 587} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field name="smtpUser" label={t("user")} defaultValue={smtp.user ?? ""} />
              <Field name="smtpPassword" label={t("password")} type="password" placeholder={pwPlaceholder} />
            </div>
            <Field name="smtpFrom" label={t("from")} type="email" defaultValue={smtp.from ?? ""} placeholder="verwaltung@example.de" />
            <div className="space-y-1.5">
              <Label htmlFor="smtpSecure">{t("secure")}</Label>
              <select
                id="smtpSecure"
                name="smtpSecure"
                defaultValue={smtp.secure ? "true" : "false"}
                className={cn(
                  "flex h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm shadow-xs",
                  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none dark:bg-input/30",
                )}
              >
                <option value="false">{t("secureNo")}</option>
                <option value="true">{t("secureYes")}</option>
              </select>
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={smSaving}>{t("save")}</Button>
              <Feedback state={smSave} okLabel={t("saved")} />
            </div>
          </form>
          <form action={smTestAction} className="flex items-center gap-3 border-t pt-4">
            <Button type="submit" variant="outline" disabled={smTesting}>
              {smTesting ? t("testing") : t("test")}
            </Button>
            <Feedback state={smTest} okLabel={t("smtpOk")} />
          </form>
        </CardContent>
      </Card>
  );

  const imapCard = imap ? (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Inbox className="size-4" /> {t("imapTitle")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("imapHint")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <form action={imSaveAction} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field name="imapHost" label={t("host")} defaultValue={imap.host ?? ""} placeholder="imap.example.de" />
            <Field name="imapPort" label={t("port")} type="number" defaultValue={imap.port ?? 993} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field name="imapUser" label={t("user")} defaultValue={imap.user ?? ""} />
            <Field name="imapPassword" label={t("password")} type="password" placeholder={imapPwPlaceholder} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field name="imapMailbox" label={t("mailbox")} defaultValue={imap.mailbox ?? ""} placeholder="INBOX" />
            <div className="space-y-1.5">
              <Label htmlFor="imapSecure">{t("secure")}</Label>
              <select
                id="imapSecure"
                name="imapSecure"
                defaultValue={imap.secure ? "true" : "false"}
                className={cn(
                  "flex h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm shadow-xs",
                  "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none dark:bg-input/30",
                )}
              >
                <option value="true">{t("secureYes")}</option>
                <option value="false">{t("secureNo")}</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 items-end gap-3">
            <label className="flex h-9 items-center gap-2 text-sm">
              <input type="checkbox" name="imapAutoSync" defaultChecked={imap.autoSync} className="size-4" />
              {t("autoSync")}
            </label>
            <Field name="imapSyncIntervalMin" label={t("syncInterval")} type="number" defaultValue={imap.intervalMin ?? 30} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("autoSyncHint")}
            {imap.lastSyncAt ? ` ${t("lastSync")}: ${imap.lastSyncAt}` : ""}
          </p>
          <div className="grid grid-cols-2 items-end gap-3">
            <label className="flex h-9 items-center gap-2 text-sm">
              <input type="checkbox" name="imapAttachments" defaultChecked={imap.attachments} className="size-4" />
              {t("attachSave")}
            </label>
            <Field name="imapAttachMaxMb" label={t("attachMaxMb")} type="number" defaultValue={imap.attachMaxMb ?? 10} />
          </div>
          <p className="text-xs text-muted-foreground">{t("attachHint")}</p>
          <div className="space-y-1.5">
            <Label htmlFor="imapDeleteRemote">{t("deleteMode")}</Label>
            <select
              id="imapDeleteRemote"
              name="imapDeleteRemote"
              defaultValue={imap.deleteRemote ? "true" : "false"}
              className={cn(
                "flex h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm shadow-xs",
                "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none dark:bg-input/30",
              )}
              data-testid="imap-delete-mode"
            >
              <option value="true">{t("deleteRemote")}</option>
              <option value="false">{t("deleteLocal")}</option>
            </select>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={imSaving}>{t("save")}</Button>
            <Feedback state={imSave} okLabel={t("saved")} />
          </div>
        </form>
        <form action={imTestAction} className="flex items-center gap-3 border-t pt-4">
          <Button type="submit" variant="outline" disabled={imTesting}>
            {imTesting ? t("testing") : t("test")}
          </Button>
          <Feedback state={imTest} okLabel={t("imapOk")} />
        </form>
        <form action={imSyncAction} className="flex items-center gap-3 border-t pt-4">
          <Button type="submit" variant="outline" disabled={imSyncing}>
            <RefreshCw className={cn("size-4", imSyncing && "animate-spin")} /> {imSyncing ? t("syncing") : t("syncNow")}
          </Button>
          {/* Sync gibt die Trefferzahl über error-Feld als neutralen Hinweis zurück. */}
          {imSync.ok && imSync.error && <span className="text-sm text-muted-foreground">{imSync.error}</span>}
          {imSync.error && !imSync.ok && (
            <span className="flex items-center gap-1.5 text-sm text-destructive">
              <TriangleAlert className="size-4" /> {imSync.error}
            </span>
          )}
        </form>
      </CardContent>
    </Card>
  ) : null;

  if (section === "ai") return aiCard;
  if (section === "smtp") return smtpCard;
  if (section === "imap") return imapCard;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {aiCard}
      {smtpCard}
    </div>
  );
}
