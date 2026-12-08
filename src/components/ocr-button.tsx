"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2, ScanText } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { ocrDocumentAction } from "@/server/actions/documents";

/** Texterkennung für ein gespeichertes PDF starten (#148). */
export function OcrButton({ id }: { id: string }) {
  const t = useTranslations("ocr");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t("run")}
      title={t("run")}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await ocrDocumentAction(id);
          if (r.error) toast.error(r.error);
          else {
            toast.success(t("done", { pages: Number(r.info ?? 0) }));
            router.refresh();
          }
        })
      }
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : <ScanText className="size-4" />}
    </Button>
  );
}
