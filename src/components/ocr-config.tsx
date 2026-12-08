"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Check, ScanText, TriangleAlert } from "lucide-react";
import { updateOcrConfig } from "@/server/actions/config";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Texterkennung (#148): integriert (ocrmypdf im Image) oder externer Dienst, Sprachen, automatisch beim Upload. */
export function OcrConfig({
  ocrUrl, ocrLanguages, ocrOnUpload, builtin, envUrl,
}: {
  ocrUrl: string | null; ocrLanguages: string | null; ocrOnUpload: boolean;
  /** ocrmypdf-Version im Image, null = ohne OCR gebaut */
  builtin: string | null;
  /** HAVEWA_OCR_URL des Servers */
  envUrl: string | null;
}) {
  const t = useTranslations("ocr");
  const [state, action, pending] = useActionState<ActionState, FormData>(updateOcrConfig, {});
  const active = ocrUrl || envUrl;
  const status = active ? t("statusUrl", { url: active }) : builtin ? t("statusBuiltin", { version: builtin }) : t("statusNone");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ScanText className="size-4" /> {t("title")}
        </CardTitle>
        <p className="text-xs text-muted-foreground">{t("hint")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className={`text-sm ${active || builtin ? "" : "text-amber-700 dark:text-amber-400"}`}>{status}</p>
        <form action={action} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ocrUrl">{t("url")}</Label>
              <Input id="ocrUrl" name="ocrUrl" type="url" defaultValue={ocrUrl ?? ""} placeholder={envUrl ?? (builtin ? t("urlBuiltinPlaceholder") : "http://stirling-pdf:8080/api/v1/misc/ocr-pdf")} />
              <p className="text-xs text-muted-foreground">{t("urlHint")}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ocrLanguages">{t("languages")}</Label>
              <Input id="ocrLanguages" name="ocrLanguages" defaultValue={ocrLanguages ?? ""} placeholder="deu+eng" />
              <p className="text-xs text-muted-foreground">{t("languagesHint")}</p>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="ocrOnUpload" defaultChecked={ocrOnUpload} className="size-4" />
            {t("onUpload")}
          </label>
          <div className="flex items-center gap-3">
            <Button type="submit" size="sm" disabled={pending}>
              {t("save")}
            </Button>
            {state.ok && (
              <span className="flex items-center gap-1 text-sm text-green-600">
                <Check className="size-4" /> {t("saved")}
              </span>
            )}
            {state.error && (
              <span className="flex items-center gap-1 text-sm text-destructive">
                <TriangleAlert className="size-4" /> {state.error}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
