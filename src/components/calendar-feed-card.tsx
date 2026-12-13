"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarSync, Copy, Check } from "lucide-react";
import { createCalendarFeed, revokeCalendarFeed, type FeedState } from "@/server/actions/calendar-feed";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Kalender-Abo: geheimen ICS-Link erzeugen (einmal sichtbar), erneuern oder beenden. */
export function CalendarFeedCard({ active }: { active: boolean }) {
  const t = useTranslations("calendarFeed");
  const [state, action, pending] = useActionState<FeedState, FormData>(createCalendarFeed, {});
  const [copied, setCopied] = useState(false);
  const url = state.token && typeof window !== "undefined" ? `${window.location.origin}/api/calendar/${state.token}.ics` : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarSync className="size-4" />
          {t("title")}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {url && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
            <p className="mb-1 text-xs font-medium text-primary">{t("created")}</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 break-all rounded bg-background px-2 py-1 text-xs" data-testid="feed-url">{url}</code>
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label={t("copy")}
                onClick={() => {
                  navigator.clipboard?.writeText(url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              </Button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{t("onceHint")}</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t("howto")}</p>
        <div className="flex flex-wrap gap-2">
          <form action={action}>
            <Button type="submit" size="sm" disabled={pending}>
              {active || url ? t("renew") : t("create")}
            </Button>
          </form>
          {(active || url) && (
            <form action={revokeCalendarFeed}>
              <Button type="submit" size="sm" variant="outline">
                {t("revoke")}
              </Button>
            </form>
          )}
        </div>
        {(active || url) && !url && <p className="text-xs text-muted-foreground">{t("activeHint")}</p>}
        {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      </CardContent>
    </Card>
  );
}
