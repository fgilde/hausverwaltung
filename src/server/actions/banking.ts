"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireRole, requireWriter } from "@/lib/rbac";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import { bankConnector, syncTenantBank } from "@/lib/bank-sync";
import * as eb from "@/lib/adapters/enablebanking";
import type { ActionState } from "@/lib/schemas";

async function originUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Redirect-URI, die beim Enable-Banking-App-Setup hinterlegt werden muss. */
export async function bankRedirectUrl() {
  return `${await originUrl()}/api/banking/callback`;
}

const connectorFor = bankConnector;

export async function saveBankConnector(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const applicationId = String(fd.get("applicationId") ?? "").trim();
  const privateKey = String(fd.get("privateKey") ?? "").trim();
  const baseUrl = String(fd.get("baseUrl") ?? "").trim() || null;
  const psuType = String(fd.get("psuType") ?? "business").trim() || "business";
  const autoSync = fd.get("autoSync") === "on"; // täglich automatisch (#54)
  if (!applicationId) return { error: "Application ID fehlt" };

  const existing = await prisma.bankConnector.findUnique({ where: { tenantId: user.tenantId } });
  // Private Key nur überschreiben, wenn ein neuer eingegeben wurde.
  if (!existing && !privateKey) return { error: "Private Key fehlt" };
  const privateKeyEnc = privateKey ? encryptSecret(privateKey) : existing!.privateKeyEnc;

  await prisma.bankConnector.upsert({
    where: { tenantId: user.tenantId },
    create: { tenantId: user.tenantId, applicationId, privateKeyEnc, baseUrl, psuType, autoSync },
    update: { applicationId, privateKeyEnc, baseUrl, psuType, autoSync },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteBankConnector(): Promise<void> {
  const user = await requireRole(["ADMIN"]);
  await prisma.bankConnector.deleteMany({ where: { tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}

/** Banken (ASPSPs) für die Auswahl laden. */
export async function listBankAspsps(country: string): Promise<{ ok?: boolean; error?: string; banks?: string[] }> {
  const user = await requireWriter();
  const conn = await connectorFor(user.tenantId);
  if (!conn) return { error: "Kein Bank-Connector konfiguriert" };
  try {
    const res = await eb.listAspsps(conn, country || undefined);
    const banks = [...new Set((res.aspsps ?? []).map((a) => a.name))].sort();
    return { ok: true, banks };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Bankliste fehlgeschlagen" };
  }
}

/** Consent-Flow starten → Weiterleitung zur Bank. */
export async function startBankAuth(fd: FormData): Promise<void> {
  const user = await requireWriter();
  const aspspName = String(fd.get("aspspName") ?? "").trim();
  const aspspCountry = String(fd.get("aspspCountry") ?? "DE").trim().toUpperCase();
  if (!aspspName) return;
  const row = await prisma.bankConnector.findUnique({ where: { tenantId: user.tenantId } });
  if (!row) return;
  const conn: eb.Connector = { applicationId: row.applicationId, privateKeyPem: decryptSecret(row.privateKeyEnc), baseUrl: row.baseUrl ?? undefined };

  const state = randomUUID();
  await prisma.bankAuthState.create({ data: { state, tenantId: user.tenantId, aspspName, aspspCountry } });
  // So lange freigeben, wie die Bank erlaubt (oft 180 Tage); Bankliste nicht erreichbar → 90 Tage
  const bank = (await eb.listAspsps(conn, aspspCountry).catch(() => null))?.aspsps?.find((a) => a.name === aspspName);
  const validUntil = eb.consentValidUntilFor(bank?.maximum_consent_validity).toISOString().replace("Z", "000+00:00");
  const res = await eb.startAuth(conn, {
    aspspName,
    country: aspspCountry,
    redirectUrl: `${await originUrl()}/api/banking/callback`,
    state,
    psuType: row.psuType,
    validUntil,
  });
  redirect(res.url);
}

/** Alle verbundenen Konten auf einmal synchronisieren (#53), unabhängig vom Auto-Sync (#54). */
export async function syncAllBankLinks(_p: ActionState, _fd: FormData): Promise<ActionState> {
  const user = await requireWriter();
  const res = await syncTenantBank(user.tenantId);
  if ("error" in res) return { error: res.error };
  revalidatePath("/", "layout");
  const skipped = res.skippedCurrency ? `, ${res.skippedCurrency} wegen abweichender Währung übersprungen` : "";
  const summary = `${res.imported} Buchungen importiert, ${res.matched} zugeordnet${skipped}`;
  if (res.failed.length) return { error: `${summary}. Fehler: ${res.failed.join("; ")}` };
  return { ok: true, error: summary };
}

export async function deleteBankLink(fd: FormData): Promise<void> {
  const user = await requireWriter();
  await prisma.bankLink.deleteMany({ where: { id: String(fd.get("id") ?? ""), tenantId: user.tenantId } });
  revalidatePath("/", "layout");
}
