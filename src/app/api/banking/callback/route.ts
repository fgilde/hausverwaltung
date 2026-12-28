import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";
import * as eb from "@/lib/adapters/enablebanking";
import { syncLink } from "@/lib/bank-sync";

// Rückleitung von der Bank nach dem Consent. Erstellt Session + verknüpft die
// Bankkonten mit (neu angelegten) HaVeWa-Konten.
export async function GET(req: Request) {
  const user = await requireUser();
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const fail = (r: string) => redirect(`/finances?tab=accounts&bank=${r}`);

  if (!code || !state) return fail("error");
  const pending = await prisma.bankAuthState.findUnique({ where: { state } });
  if (!pending || pending.tenantId !== user.tenantId) return fail("error");
  await prisma.bankAuthState.delete({ where: { state } }).catch(() => {});

  const row = await prisma.bankConnector.findUnique({ where: { tenantId: user.tenantId } });
  if (!row) return fail("error");
  const conn: eb.Connector = {
    applicationId: row.applicationId,
    privateKeyPem: decryptSecret(row.privateKeyEnc),
    baseUrl: row.baseUrl ?? undefined,
  };

  let session;
  try {
    session = await eb.createSession(conn, code);
  } catch {
    return fail("error");
  }

  const created: string[] = [];
  const consentValidUntil = eb.consentUntil(session);
  // Neue Freigabe für ein schon verknüpftes Konto (z. B. nach Ablauf): Verknüpfung erneuern statt
  // die neue Session zu verwerfen oder eine zweite Verknüpfung neben der abgelaufenen anzulegen
  const renew = (id: string, accountUid: string) =>
    prisma.bankLink.update({ where: { id }, data: { sessionId: session.session_id, accountUid, consentValidUntil } });
  for (const acc of session.accounts ?? []) {
    const uid = acc.uid;
    if (!uid) continue;
    const same = await prisma.bankLink.findFirst({ where: { tenantId: user.tenantId, accountUid: uid }, select: { id: true } });
    if (same) {
      await renew(same.id, uid);
      created.push(same.id);
      continue;
    }
    const name = (acc.name as string) || `${pending.aspspName} ${uid.slice(0, 6)}`;
    // IBAN aus den Kontodetails übernehmen, falls die Schnittstelle sie liefert.
    const iban =
      typeof acc.account_id === "object" && acc.account_id
        ? ((acc.account_id as { iban?: string }).iban ?? null)
        : null;
    // Bestehendes Bankkonto mit gleicher IBAN weiterverwenden (z. B. nach Altimport), sonst neu anlegen
    const account =
      (iban &&
        (await prisma.account.findFirst({
          where: { tenantId: user.tenantId, type: "BANK", iban: { equals: iban.replace(/\s/g, ""), mode: "insensitive" } },
          orderBy: { createdAt: "asc" },
        }))) ||
      (await prisma.account.create({ data: { tenantId: user.tenantId, name, type: "BANK", iban } }));
    // Banken vergeben je Freigabe teils neue Konto-IDs: bestehende Verknüpfung desselben Kontos bei derselben Bank erneuern
    const old = await prisma.bankLink.findFirst({
      where: { tenantId: user.tenantId, accountId: account.id, aspspName: pending.aspspName },
      select: { id: true },
    });
    if (old) {
      await renew(old.id, uid);
      created.push(old.id);
      continue;
    }
    const link = await prisma.bankLink.create({
      data: {
        tenantId: user.tenantId,
        connectorId: row.id,
        accountId: account.id,
        aspspName: pending.aspspName,
        aspspCountry: pending.aspspCountry,
        sessionId: session.session_id,
        accountUid: uid,
        consentValidUntil,
      },
    });
    created.push(link.id);
  }
  // Gleich nach dem Verbinden abrufen (neu: 90 Tage, erneuert: ab dem letzten Abruf), statt auf den nächsten Sync zu warten
  for (const id of created) {
    await syncLink(user.tenantId, id, conn).catch((e) => console.warn(`[bank] Erst-Sync ${id}: ${e instanceof Error ? e.message : e}`));
  }
  return fail("connected");
}
