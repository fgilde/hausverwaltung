"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { PageMessage } from "@/components/page-message";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("common");
  useEffect(() => console.error(error), [error]);
  return (
    <PageMessage title={t("errorTitle")} home={t("home")}>
      <Button onClick={reset}>{t("retry")}</Button>
    </PageMessage>
  );
}
