"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isNotifyKind } from "@/lib/notify-kinds";
import { requireRole } from "@/lib/rbac";
import { getTranslations } from "next-intl/server";
import { isCurrency } from "@/lib/currency";
import { audit } from "@/lib/audit";
import { pingAi } from "@/lib/ai";
import { verifyMailer } from "@/lib/adapters/mailer";
import { verifyImap } from "@/lib/adapters/imap";
import { clampSyncInterval, clampAttachMaxMb } from "@/lib/inbound";
import type { ActionState } from "@/lib/schemas";
import { tenantProfileFrom } from "@/lib/tenant-profile";
import { parseGreetingStyle } from "@/lib/greeting";
import { FLAG_DAYS_MAX } from "@/lib/flag-due";

const str = (v: FormDataEntryValue | null) => {
  const x = String(v ?? "").trim();
  return x || undefined;
};

// --- Mandant ---

export async function updateTenantName(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const profile = tenantProfileFrom(fd);
  if ("error" in profile) return profile;
  await prisma.tenant.update({ where: { id: user.tenantId }, data: profile });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Name: ${profile.name}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Postausgang (#79) ---

export async function updateOutboxConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  let outboxDelayMin: number | null = null;
  if (fd.get("manual") !== "on") {
    outboxDelayMin = Number(str(fd.get("outboxDelayMin")) ?? "0");
    if (!Number.isInteger(outboxDelayMin) || outboxDelayMin < 0 || outboxDelayMin > 1440) {
      return { error: "Verzögerung: 0 bis 1440 Minuten" };
    }
  }
  await prisma.tenant.update({ where: { id: user.tenantId }, data: { outboxDelayMin } });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Postausgang: ${outboxDelayMin ?? "manuell"}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Teil-/Überzahlungen beim Bankabgleich (Issue 02) ---

export async function updatePartialConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  // Ausgeschaltet sind die übrigen Felder deaktiviert und kommen nicht mit: dann nur den Schalter speichern
  const partialAuto = fd.get("partialAuto") === "on";
  const data = partialAuto
    ? {
        partialAuto,
        partialNkFirst: fd.get("order") === "NK",
        partialArrearsFirst: fd.get("partialArrearsFirst") === "on",
        partialOverpayToNk: fd.get("overpay") === "NK",
      }
    : { partialAuto };
  await prisma.tenant.update({ where: { id: user.tenantId }, data });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Teilzahlungen: ${data.partialAuto ? "an" : "aus"}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Umsätze „Zur Prüfung“: Standardfrist ---

export async function updateReviewConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const flagDays = Number(str(fd.get("flagDays")) ?? "");
  if (!Number.isInteger(flagDays) || flagDays < 1 || flagDays > FLAG_DAYS_MAX) return { error: `Wiedervorlage: 1 bis ${FLAG_DAYS_MAX} Tage` };
  await prisma.tenant.update({ where: { id: user.tenantId }, data: { flagDays } });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Wiedervorlage Umsätze: ${flagDays} Tage`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- E-Mail-Benachrichtigungen (#77) ---

export async function updateNotifyConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const notifyEmail = fd.getAll("kinds").map(String).filter(isNotifyKind);
  // Cursor neu setzen: nach dem (Wieder-)Einschalten nichts rückwirkend nachmelden
  await prisma.tenant.update({ where: { id: user.tenantId }, data: { notifyEmail, notifyCursorAt: new Date() } });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Benachrichtigungen: ${notifyEmail.join(", ") || "aus"}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Begrüßung in Briefen und Mails (#170) ---

export async function updateGreetingConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const greetingStyle = parseGreetingStyle(fd.get("greetingStyle"));
  const greetingCustom = str(fd.get("greetingCustom")) ?? null;
  if (greetingStyle === "CUSTOM" && !greetingCustom) return { error: "Bitte eine eigene Form eingeben, z. B. „Hallo {vorname}“" };
  await prisma.tenant.update({
    where: { id: user.tenantId },
    data: { greetingStyle, greetingCustom: greetingStyle === "CUSTOM" ? greetingCustom : null },
  });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Begrüßung: ${greetingStyle}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Abrechnungs-Standards ---

export async function updateStatementDefaults(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const raw = str(fd.get("heatingConsumptionPct"));
  const pct = raw ? Math.min(100, Math.max(0, parseInt(raw, 10))) : null;
  await prisma.tenant.update({
    where: { id: user.tenantId },
    data: {
      heatingConsumptionPct: pct, splitRentCharges: fd.get("splitRentCharges") === "on", autoCharges: fd.get("autoCharges") === "on", paidPrepayments: fd.get("paidPrepayments") === "on",
      // Zahlungstexte der Einzelabrechnung (#122); leer = Standard
      statementTextDue: str(fd.get("statementTextDue")) || null,
      statementTextCredit: str(fd.get("statementTextCredit")) || null,
    },
  });
  await audit(user, "UPDATE", "Tenant", user.tenantId, "Abrechnungs-Standards");
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Briefkopf aller Briefe (#122): Pflichtangaben im Fuß, Kopf weglassen bei eigenem Briefpapier. */
export async function updateLetterhead(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  await prisma.tenant.update({
    where: { id: user.tenantId },
    data: { letterFooter: str(fd.get("letterFooter")) || null, letterHideSender: fd.get("letterHideSender") === "on" },
  });
  await audit(user, "UPDATE", "Tenant", user.tenantId, "Briefkopf");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateTenantCurrency(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const t = await getTranslations("settings");
  const currency = fd.get("currency");
  if (!isCurrency(currency)) return { error: t("currencyInvalid") };
  const previous = fd.get("previousCurrency");
  if (!isCurrency(previous)) return { error: t("currencyStale") };
  if (currency !== previous && fd.get("confirmCurrency") !== "on") {
    return { error: t("currencyConfirmationRequired") };
  }

  const result = await prisma.tenant.updateMany({
    where: { id: user.tenantId, currency: previous },
    data: { currency },
  });
  if (!result.count) return { error: t("currencyStale") };
  if (currency !== previous) {
    await audit(user, "UPDATE", "Tenant", user.tenantId, `Währung: ${previous} → ${currency}`);
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- Datumsformat ---

export async function updateDateFormat(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const raw = str(fd.get("dateFormat"));
  const allowed = ["de-DE", "en-GB", "en-US", "iso"];
  const dateFormat = raw && allowed.includes(raw) ? raw : null; // leer/unbekannt = UI-Sprache
  await prisma.tenant.update({ where: { id: user.tenantId }, data: { dateFormat } });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `Datumsformat: ${dateFormat ?? "Auto"}`);
  revalidatePath("/", "layout");
  return { ok: true };
}

// --- KI-Konfiguration ---

export async function updateAiConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const apiKey = str(fd.get("aiApiKey")); // leer = unverändert lassen
  const model = str(fd.get("aiModel"));
  const provider = str(fd.get("aiProvider"));
  const baseUrl = str(fd.get("aiBaseUrl"));
  await prisma.tenant.update({
    where: { id: user.tenantId },
    data: {
      aiProvider: provider ?? null,
      aiBaseUrl: baseUrl ?? null,
      aiModel: model ?? null,
      ...(apiKey ? { aiApiKey: apiKey } : {}),
    },
  });
  await audit(user, "UPDATE", "Tenant", user.tenantId, "KI-Konfiguration");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function testAiConfig(_p: ActionState, _fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const t = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: { aiProvider: true, aiBaseUrl: true, aiApiKey: true, aiModel: true },
  });
  try {
    await pingAi({ provider: t?.aiProvider, baseUrl: t?.aiBaseUrl, apiKey: t?.aiApiKey, model: t?.aiModel });
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "KI-Test fehlgeschlagen" };
  }
}

// --- SMTP-Konfiguration ---

export async function updateSmtpConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const password = str(fd.get("smtpPassword")); // leer = unverändert lassen
  const portRaw = str(fd.get("smtpPort"));
  await prisma.tenant.update({
    where: { id: user.tenantId },
    data: {
      smtpHost: str(fd.get("smtpHost")) ?? null,
      smtpPort: portRaw ? Number(portRaw) : null,
      smtpUser: str(fd.get("smtpUser")) ?? null,
      smtpFrom: str(fd.get("smtpFrom")) ?? null,
      smtpSecure: String(fd.get("smtpSecure")) === "true",
      ...(password ? { smtpPassword: password } : {}),
    },
  });
  await audit(user, "UPDATE", "Tenant", user.tenantId, "SMTP-Konfiguration");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function testSmtpConfig(_p: ActionState, _fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const t = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: {
      smtpHost: true, smtpPort: true, smtpUser: true,
      smtpPassword: true, smtpFrom: true, smtpSecure: true,
    },
  });
  try {
    await verifyMailer({
      host: t?.smtpHost, port: t?.smtpPort, user: t?.smtpUser,
      password: t?.smtpPassword, from: t?.smtpFrom, secure: t?.smtpSecure,
    });
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "SMTP-Test fehlgeschlagen" };
  }
}

// --- IMAP-Konfiguration (E-Mail-Empfang, #39) ---

export async function updateImapConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const password = str(fd.get("imapPassword")); // leer = unverändert lassen
  const portRaw = str(fd.get("imapPort"));
  await prisma.tenant.update({
    where: { id: user.tenantId },
    data: {
      imapHost: str(fd.get("imapHost")) ?? null,
      imapPort: portRaw ? Number(portRaw) : null,
      imapUser: str(fd.get("imapUser")) ?? null,
      imapMailbox: str(fd.get("imapMailbox")) ?? null,
      imapSecure: String(fd.get("imapSecure")) === "true",
      imapAutoSync: fd.get("imapAutoSync") === "on",
      imapSyncIntervalMin: clampSyncInterval(Number(fd.get("imapSyncIntervalMin"))),
      imapAttachments: fd.get("imapAttachments") === "on",
      imapAttachMaxMb: clampAttachMaxMb(Number(fd.get("imapAttachMaxMb"))),
      ...(password ? { imapPassword: password } : {}),
    },
  });
  await audit(user, "UPDATE", "Tenant", user.tenantId, "IMAP-Konfiguration");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function testImapConfig(_p: ActionState, _fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const t = await prisma.tenant.findUnique({
    where: { id: user.tenantId },
    select: { imapHost: true, imapPort: true, imapUser: true, imapPassword: true, imapSecure: true, imapMailbox: true },
  });
  try {
    await verifyImap({
      host: t?.imapHost, port: t?.imapPort, user: t?.imapUser,
      password: t?.imapPassword, secure: t?.imapSecure, mailbox: t?.imapMailbox,
    });
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "IMAP-Test fehlgeschlagen" };
  }
}

// --- Texterkennung (#148) ---

export async function updateOcrConfig(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireRole(["ADMIN"]);
  const ocrUrl = str(fd.get("ocrUrl")) ?? null;
  if (ocrUrl && !/^https?:\/\/\S+$/i.test(ocrUrl)) return { error: "OCR-Dienst: http(s)-URL angeben" };
  const ocrLanguages = str(fd.get("ocrLanguages")) ?? null;
  if (ocrLanguages && !/^[a-z_]{3,}(\+[a-z_]{3,})*$/i.test(ocrLanguages)) return { error: "Sprachen z. B. deu+eng" };
  await prisma.tenant.update({ where: { id: user.tenantId }, data: { ocrUrl, ocrLanguages, ocrOnUpload: fd.get("ocrOnUpload") === "on" } });
  await audit(user, "UPDATE", "Tenant", user.tenantId, `OCR: ${ocrUrl ?? "integriert"}`);
  revalidatePath("/", "layout");
  return { ok: true };
}
