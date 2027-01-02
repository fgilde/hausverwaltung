"use client";

import { useTranslations } from "next-intl";
import { UserPlus, KeyRound, Pencil, LockOpen, ShieldOff } from "lucide-react";
import { createUser, updateUser, resetPassword } from "@/server/actions/users";
import { unlockUser } from "@/server/actions/security";
import { resetTwoFactor } from "@/server/actions/two-factor";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField, SelectField } from "@/components/form-fields";

export function ResetTwoFactorDialog({ id, name }: { id: string; name: string }) {
  const t = useTranslations("twoFactor");
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("reset")} title={t("reset")} data-testid="two-factor-reset">
          <ShieldOff className="size-4" />
        </Button>
      }
      title={t("reset")}
      action={resetTwoFactor}
      submitLabel={t("resetSubmit")}
    >
      <input type="hidden" name="id" value={id} />
      <p className="text-sm">{name}</p>
    </CrudDialog>
  );
}

export function UnlockUserDialog({ id, name }: { id: string; name: string }) {
  const t = useTranslations("security");
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("unlock")} title={t("unlock")} data-testid="user-unlock">
          <LockOpen className="size-4" />
        </Button>
      }
      title={t("unlock")}
      action={unlockUser}
      submitLabel={t("unlock")}
    >
      <input type="hidden" name="id" value={id} />
      <p className="text-sm">{name}</p>
    </CrudDialog>
  );
}

export function ResetPasswordDialog({ id }: { id: string }) {
  const t = useTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("settings.resetPassword")} title={t("settings.resetPassword")}>
          <KeyRound className="size-4" />
        </Button>
      }
      title={t("settings.resetPassword")}
      action={resetPassword}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={id} />
      <TextField name="password" label={t("fields.password")} type="password" />
    </CrudDialog>
  );
}

export function EditUserDialog({
  user,
  roles,
  persons,
}: {
  user: { id: string; name: string; email: string; role: string; personId: string | null };
  roles: { value: string; label: string }[];
  persons: { value: string; label: string }[];
}) {
  const t = useTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("common.edit")} title={t("common.edit")}>
          <Pencil className="size-4" />
        </Button>
      }
      title={t("settings.editUser")}
      action={updateUser}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="id" value={user.id} />
      <TextField name="name" label={t("fields.name")} defaultValue={user.name} />
      <TextField name="email" label={t("fields.email")} type="email" defaultValue={user.email} />
      <SelectField name="role" label={t("settings.role")} options={roles} defaultValue={user.role} />
      <SelectField
        name="personId"
        label={t("settings.linkedPerson")}
        options={[{ value: "", label: t("common.none") }, ...persons]}
        defaultValue={user.personId ?? ""}
      />
    </CrudDialog>
  );
}

export function UserDialog({
  roles,
  persons,
}: {
  roles: { value: string; label: string }[];
  persons: { value: string; label: string }[];
}) {
  const t = useTranslations();
  return (
    <CrudDialog
      trigger={
        <Button size="sm">
          <UserPlus className="size-4" />
          {t("settings.newUser")}
        </Button>
      }
      title={t("settings.newUser")}
      action={createUser}
      submitLabel={t("common.create")}
    >
      <TextField name="name" label={t("fields.name")} />
      <TextField name="email" label={t("fields.email")} type="email" />
      <TextField name="password" label={t("fields.password")} type="password" />
      <SelectField name="role" label={t("settings.role")} options={roles} />
      <SelectField
        name="personId"
        label={t("settings.linkedPerson")}
        options={[{ value: "", label: t("common.none") }, ...persons]}
      />
    </CrudDialog>
  );
}
