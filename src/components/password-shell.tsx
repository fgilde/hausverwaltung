import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Schlichter Rahmen für Seiten außerhalb der App-Navigation, z. B. zum Einrichten der Zwei-Faktor-Anmeldung. */
export async function PasswordShell({ title, children }: { title: string; children: React.ReactNode }) {
  const tenant = await prisma.tenant.findFirst({ orderBy: { createdAt: "asc" }, select: { name: true, logoKey: true } });
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted/30 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader className="space-y-3 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={tenant?.logoKey ? "/api/logo" : "/logo.png"} alt={tenant?.name ?? "HaVeWa"} className="mx-auto h-20 w-auto object-contain" />
          <CardTitle className="text-xl">{title}</CardTitle>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  );
}
