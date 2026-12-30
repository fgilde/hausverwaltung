import { notFound } from "next/navigation";

// Unbekannte Adressen: „Seite nicht gefunden“ mit Menü statt der englischen Standardseite
export default function UnknownPage() {
  notFound();
}
