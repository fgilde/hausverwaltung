"use client";

import { useActionState, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { outboxToast } from "@/components/outbox-toast";
import { Coins, Mail } from "lucide-react";
import { bookStatementCharges, emailStatementToTenants } from "@/server/actions/statement-actions";
import type { ActionState } from "@/lib/schemas";
import { Button } from "@/components/ui/button";

/** `sentBefore`: Text zum bisherigen Versand; dann fragt „An Mieter mailen“ vor dem erneuten Versand nach (#272). */
export function StatementActions({ propertyId, year, sentBefore }: { propertyId: string; year: number; sentBefore?: string }) {
  const t = useTranslations("statements");
  const tRoot = useTranslations();
  const [bookState, book, booking] = useActionState<ActionState, FormData>(bookStatementCharges, {});
  const [mailState, mail, mailing] = useActionState<ActionState, FormData>(emailStatementToTenants, {});
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (bookState.ok) toast.success(t("charged"));
    else if (bookState.error) toast.error(bookState.error);
  }, [bookState, t]);
  useEffect(() => {
    if (mailState.ok) outboxToast(tRoot, mailState.notice, t("mailed"));
    else if (mailState.error) toast.error(mailState.error);
  }, [mailState, t]);

  return (
    <div className="flex flex-wrap gap-2">
      <form action={book}>
        <input type="hidden" name="propertyId" value={propertyId} />
        <input type="hidden" name="year" value={year} />
        <Button type="submit" size="sm" variant="outline" disabled={booking}>
          <Coins className="size-4" />
          {t("bookCharges")}
        </Button>
      </form>
      <form action={mail} onSubmit={(e) => { if (sentBefore && !confirm) { e.preventDefault(); setConfirm(true); } }} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="propertyId" value={propertyId} />
        <input type="hidden" name="year" value={year} />
        {confirm && <input type="hidden" name="resend" value="1" />}
        {confirm && <span className="text-xs text-amber-700 dark:text-amber-400">{t("resendWarning", { list: sentBefore ?? "" })}</span>}
        <Button type="submit" size="sm" variant={confirm ? "destructive" : "outline"} disabled={mailing}>
          <Mail className="size-4" />
          {confirm ? t("resendConfirm") : t("mailTenants")}
        </Button>
      </form>
    </div>
  );
}
