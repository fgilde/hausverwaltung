import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";

/** Ganzseitige Meldung (nicht gefunden, Fehler) mit Weg zurück. */
export function PageMessage({ title, home, children }: { title: string; home: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="flex flex-wrap justify-center gap-2">
        {children}
        <Button variant="outline" render={<Link href="/" />}>{home}</Button>
      </div>
    </div>
  );
}
