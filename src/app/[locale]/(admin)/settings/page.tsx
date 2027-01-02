import { headers } from "next/headers";
import { getTranslations, getLocale } from "next-intl/server";
import { getDateLocale } from "@/lib/date-locale";
import { requireUser, assignableRoles, canDeleteUser } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UserDialog, EditUserDialog, ResetPasswordDialog, ResetTwoFactorDialog, UnlockUserDialog } from "@/components/user-dialogs";
import { SettingsConfig } from "@/components/settings-config";
import { OutboxConfig } from "@/components/outbox-config";
import { NotifyConfig } from "@/components/notify-config";
import { isMailerConfigured } from "@/lib/adapters/mailer";
import { LetterConfig } from "@/components/letter-config";
import { GreetingConfig } from "@/components/greeting-config";
import { parseGreetingStyle } from "@/lib/greeting";
import { BrandingConfig } from "@/components/branding-config";
import { CustomFieldDialog } from "@/components/custom-field-dialog";
import { ApiTokensManager } from "@/components/api-tokens-manager";
import { IntegrationInfo } from "@/components/integration-info";
import { TenantNameForm } from "@/components/tenant-name-form";
import { CurrencyConfig } from "@/components/currency-config";
import { DateFormatConfig } from "@/components/date-format-config";
import { StatementDefaults } from "@/components/statement-defaults";
import { PartialPaymentConfig } from "@/components/partial-payment-config";
import { ReviewConfig } from "@/components/review-config";
import { FLAG_DAYS_DEFAULT } from "@/lib/flag-due";
import { SettingsTabs, type SettingsTab } from "@/components/settings-tabs";
import { OcrConfig } from "@/components/ocr-config";
import { builtinOcr } from "@/lib/ocr";
import { DeleteButton } from "@/components/delete-button";
import { TwoFactorRoles } from "@/components/two-factor-roles";
import { SecurityConfig } from "@/components/security-config";
import { isLocked } from "@/lib/security-config";
import { deleteUser } from "@/server/actions/users";
import { deleteCustomFieldDef } from "@/server/actions/custom-fields";
import { BankConnectorConfig } from "@/components/bank-sync";
import { dateTime } from "@/lib/format";

export default async function SettingsPage() {
  const user = await requireUser();
  const t = await getTranslations();

  const isAdmin = user.role === "ADMIN";
  const [tenant, users, persons, customDefs, tokens] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: user.tenantId } }),
    prisma.user.findMany({ where: { tenantId: user.tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.person.findMany({ where: { tenantId: user.tenantId }, orderBy: { lastName: "asc" } }),
    prisma.customFieldDef.findMany({ where: { tenantId: user.tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.apiToken.findMany({
      where: { tenantId: user.tenantId, ...(isAdmin ? {} : { userId: user.id }) },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const roles = assignableRoles(user.role);
  const canManage = roles.length > 0;
  const roleOptions = roles.map((r) => ({ value: r, label: t(`userRole.${r}`) }));
  const personOptions = persons.map((p) => ({ value: p.id, label: `${p.firstName} ${p.lastName}`.trim() }));
  const tokenRows = tokens.map((tk) => ({
    id: tk.id,
    name: tk.name,
    prefix: tk.prefix,
    userName: tk.user.name,
    createdAt: tk.createdAt.toISOString().slice(0, 10),
    lastUsedAt: tk.lastUsedAt ? tk.lastUsedAt.toISOString().slice(0, 10) : null,
    revoked: !!tk.revokedAt,
  }));
  const tokenUserOpts = users.map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }));

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const baseUrl = `${proto}://${host}`;

  const generalContent = (
    <>
      <TenantNameForm name={tenant?.name ?? ""} email={tenant?.email ?? ""} address={tenant?.address ?? ""} phone={tenant?.phone ?? ""} editable={isAdmin} />
      {isAdmin && tenant && <CurrencyConfig key={tenant.currency} currency={tenant.currency} />}
      {isAdmin && <DateFormatConfig dateFormat={tenant?.dateFormat ?? null} />}
      {isAdmin && tenant && <BrandingConfig brandColor={tenant.brandColor} hasLogo={!!tenant.logoKey} />}
    </>
  );

  const usersContent = (
    <>
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-base">{t("settings.users")}</CardTitle>
          {canManage && <p className="mt-1 text-xs text-muted-foreground">{t("settings.usersHint")}</p>}
        </div>
        {canManage && <UserDialog roles={roleOptions} persons={personOptions} />}
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("fields.name")}</TableHead>
              <TableHead>{t("fields.email")}</TableHead>
              <TableHead>{t("settings.role")}</TableHead>
              {canManage && <TableHead className="w-16 text-right">{t("common.actions")}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">
                  {u.name}
                  {u.id === user.id && (
                    <span className="ml-2 text-xs text-muted-foreground">({t("settings.you")})</span>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">{u.email}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="outline">{t(`userRole.${u.role}`)}</Badge>
                    {u.totpEnabledAt && <Badge variant="secondary" title={t("twoFactor.title")}>{t("twoFactor.badge")}</Badge>}
                    {tenant && isLocked(u, tenant) && <Badge variant="destructive">{t("security.lockedBadge")}</Badge>}
                  </div>
                </TableCell>
                {canManage && (
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {(u.id === user.id || assignableRoles(user.role).includes(u.role)) && (
                        <>
                          <EditUserDialog
                            user={{ id: u.id, name: u.name, email: u.email, role: u.role, personId: u.personId }}
                            roles={
                              roleOptions.some((o) => o.value === u.role)
                                ? roleOptions
                                : [{ value: u.role, label: t(`userRole.${u.role}`) }, ...roleOptions]
                            }
                            persons={personOptions}
                          />
                          <ResetPasswordDialog id={u.id} />
                          {tenant && isLocked(u, tenant) && <UnlockUserDialog id={u.id} name={u.name} />}
                          {u.id !== user.id && u.totpEnabledAt && <ResetTwoFactorDialog id={u.id} name={u.name} />}
                        </>
                      )}
                      {canDeleteUser(user, u.role, u.id) && <DeleteButton action={deleteUser} id={u.id} />}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
    </>
  );

  const apiContent = (
    <>
      <ApiTokensManager tokens={tokenRows} users={tokenUserOpts} isAdmin={isAdmin} />
      <IntegrationInfo baseUrl={baseUrl} />
    </>
  );

  const advancedContent = (
    <>
      {isAdmin && tenant && <StatementDefaults
            heatingConsumptionPct={tenant.heatingConsumptionPct} splitRentCharges={tenant.splitRentCharges} autoCharges={tenant.autoCharges} paidPrepayments={tenant.paidPrepayments}
            statementTextDue={tenant.statementTextDue} statementTextCredit={tenant.statementTextCredit} letterFooter={tenant.letterFooter} letterHideSender={tenant.letterHideSender}
          />}
      {isAdmin && tenant && (
        <OcrConfig
          ocrUrl={tenant.ocrUrl} ocrLanguages={tenant.ocrLanguages} ocrOnUpload={tenant.ocrOnUpload}
          builtin={await builtinOcr()} envUrl={process.env.HAVEWA_OCR_URL?.trim() || null}
        />
      )}
      <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-base">{t("customFields.title")}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">{t("customFields.subtitle")}</p>
        </div>
        {canManage && <CustomFieldDialog />}
      </CardHeader>
      <CardContent className="space-y-2">
        {customDefs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("customFields.empty")}</p>
        ) : (
          customDefs.map((d) => (
            <div key={d.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
              <div>
                <span className="font-medium">{d.label}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {t(`customFieldEntity.${d.entity}`)} · <code>{d.key}</code>
                </span>
              </div>
              {canManage && <DeleteButton action={deleteCustomFieldDef} id={d.id} />}
            </div>
          ))
        )}
      </CardContent>
    </Card>
    </>
  );

  const cfgProps = tenant
    ? {
        ai: { provider: tenant.aiProvider, baseUrl: tenant.aiBaseUrl, model: tenant.aiModel, hasKey: !!tenant.aiApiKey },
        smtp: { host: tenant.smtpHost, port: tenant.smtpPort, user: tenant.smtpUser, from: tenant.smtpFrom, secure: tenant.smtpSecure, hasPassword: !!tenant.smtpPassword },
        imap: {
          host: tenant.imapHost, port: tenant.imapPort, user: tenant.imapUser, mailbox: tenant.imapMailbox,
          secure: tenant.imapSecure, hasPassword: !!tenant.imapPassword,
          autoSync: tenant.imapAutoSync, intervalMin: tenant.imapSyncIntervalMin,
          attachments: tenant.imapAttachments, attachMaxMb: tenant.imapAttachMaxMb,
          lastSyncAt: tenant.lastInboundSyncAt
            ? new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" }).format(tenant.lastInboundSyncAt)
            : null,
        },
      }
    : null;

  // KI-Assistent + API/MCP in einem Tab.
  const integrationContent = (
    <>
      {isAdmin && cfgProps && <SettingsConfig section="ai" ai={cfgProps.ai} smtp={cfgProps.smtp} />}
      {apiContent}
    </>
  );

  const tabs: SettingsTab[] = [{ value: "general", label: t("settings.tabGeneral"), content: generalContent }];
  tabs.push({ value: "integration", label: t("settings.tabIntegration"), content: integrationContent });
  if (isAdmin && cfgProps) {
    tabs.push({
      value: "email",
      label: t("settings.tabEmail"),
      content: (
        <div className="grid gap-6 lg:grid-cols-2">
          <OutboxConfig delayMin={tenant?.outboxDelayMin ?? null} />
          <NotifyConfig enabled={tenant?.notifyEmail ?? []} smtpConfigured={isMailerConfigured({ host: tenant?.smtpHost })} />
          <SettingsConfig section="smtp" ai={cfgProps.ai} smtp={cfgProps.smtp} />
          <SettingsConfig section="imap" ai={cfgProps.ai} smtp={cfgProps.smtp} imap={cfgProps.imap} />
        </div>
      ),
    });
  }
  if (isAdmin) {
    // Bank-Sync-Konfiguration + täglicher Auto-Sync (#53/#54), aus den Finanzen hierher verschoben
    const bank = await prisma.bankConnector.findUnique({ where: { tenantId: user.tenantId } });
    tabs.push({
      value: "bank",
      label: t("settings.tabBank"),
      content: (
        <div className="space-y-6">
          <PartialPaymentConfig
            cfg={{
              partialAuto: tenant?.partialAuto ?? false,
              partialNkFirst: tenant?.partialNkFirst ?? false,
              partialArrearsFirst: tenant?.partialArrearsFirst ?? true,
              partialOverpayToNk: tenant?.partialOverpayToNk ?? true,
            }}
          />
          <ReviewConfig flagDays={tenant?.flagDays ?? FLAG_DAYS_DEFAULT} />
          <BankConnectorConfig
            redirectUrl={`${proto}://${host}/api/banking/callback`}
            connector={
              bank
                ? {
                    applicationId: bank.applicationId, baseUrl: bank.baseUrl, psuType: bank.psuType, autoSync: bank.autoSync,
                    lastAutoSyncAt: bank.lastAutoSyncAt ? dateTime(bank.lastAutoSyncAt, await getDateLocale(await getLocale())) : null,
                  }
                : null
            }
          />
        </div>
      ),
    });
  }
  if (isAdmin && tenant) {
    // Briefversand (#58): Pingen und/oder Deutsche Post
    tabs.push({
      value: "letters",
      label: t("settings.tabLetters"),
      content: (
        <>
        <GreetingConfig style={parseGreetingStyle(tenant.greetingStyle)} custom={tenant.greetingCustom} />
        <LetterConfig
          pingen={{ clientId: tenant.pingenClientId, orgId: tenant.pingenOrgId, staging: tenant.pingenStaging, autoRefresh: tenant.letterAutoRefresh, hasSecret: !!tenant.pingenClientSecretEnc }}
          epost={{
            vendorId: tenant.epostVendorId, ekp: tenant.epostEkp, test: tenant.epostTest,
            hasPassword: !!tenant.epostPasswordEnc, hasSecret: !!tenant.epostSecretEnc,
          }}
        />
        </>
      ),
    });
  }
  tabs.push({ value: "users", label: t("settings.tabUsers"), content: usersContent });
  if (isAdmin && tenant) tabs.push({
    value: "security",
    label: t("security.tab"),
    content: (
      <>
        <TwoFactorRoles roles={roleOptions} selected={tenant.totpRoles} skipLocal={tenant.totpSkipLocal} />
        <SecurityConfig config={tenant} />
      </>
    ),
  });
  tabs.push({ value: "advanced", label: t("settings.tabAdvanced"), content: advancedContent });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("settings.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("settings.subtitle")}</p>
      </div>
      <SettingsTabs tabs={tabs} />
    </div>
  );
}
