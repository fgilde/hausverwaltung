import { redirect } from "@/i18n/navigation";
import { getLocale } from "next-intl/server";

// Grundsteuer liegt jetzt unter Steuer (#152); alte Lesezeichen weiterleiten.
export default async function GrundsteuerRedirect() {
  redirect({ href: "/tax/grundsteuer", locale: await getLocale() });
}
