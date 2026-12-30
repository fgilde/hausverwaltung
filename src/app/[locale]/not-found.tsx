import { getTranslations } from "next-intl/server";
import { PageMessage } from "@/components/page-message";

export default async function NotFound() {
  const t = await getTranslations("common");
  return <PageMessage title={t("notFound")} home={t("home")} />;
}
