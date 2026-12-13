"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Trash2, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SignaturePad } from "@/components/signature-pad";
import {
  defaultRooms,
  DEFAULT_PARTS,
  RATINGS,
  type ProtocolKey,
  type ProtocolRoom,
} from "@/lib/tenant-change";
import { defectToTicket, saveProtocol } from "@/server/actions/tenant-change";
import type { ActionState } from "@/lib/schemas";

export type EditorMeter = {
  id: string;
  label: string;
  value: number | null;
  photoId: string | null;
  last: string | null;
};

const textarea =
  "flex w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";
const select =
  "h-9 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

/** Übergabeprotokoll erfassen (Issue 06): Zählerstände mit Foto, Schlüssel, Räume, Maßnahmen, Unterschriften. */
export function HandoverEditor({
  protocol,
  meters,
}: {
  protocol: {
    id: string;
    kind: "AUSZUG" | "EINZUG";
    date: string;
    participants: string;
    newAddress: string;
    measures: string;
    rooms: ProtocolRoom[];
    keys: ProtocolKey[];
    signedTenant: boolean;
    signedLandlord: boolean;
  };
  meters: EditorMeter[];
}) {
  const t = useTranslations("tenantChange");
  const router = useRouter();
  const [rooms, setRooms] = useState<ProtocolRoom[]>(
    protocol.rooms.length ? protocol.rooms : defaultRooms(),
  );
  const [keys, setKeys] = useState<ProtocolKey[]>(
    protocol.keys.length
      ? protocol.keys
      : [{ kind: t("defaultKey"), number: "", count: 2, returned: null }],
  );
  const [newRoom, setNewRoom] = useState("");
  const [state, action, pending] = useActionState<ActionState, FormData>(
    saveProtocol,
    {},
  );
  const [ticketPending, startTicket] = useTransition();
  const [, startSave] = useTransition();
  const handled = useRef<ActionState | null>(null);
  const out = protocol.kind === "AUSZUG";

  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.error) toast.error(state.error);
    else if (state.ok) {
      toast.success(t("saved"));
      router.refresh();
    }
  }, [state, router, t]);

  const setItem = (
    r: number,
    i: number,
    patch: Partial<ProtocolRoom["items"][number]>,
  ) =>
    setRooms((rs) =>
      rs.map((room, ri) =>
        ri !== r
          ? room
          : {
              ...room,
              items: room.items.map((it, ii) =>
                ii === i ? { ...it, ...patch } : it,
              ),
            },
      ),
    );
  const setKey = (i: number, patch: Partial<ProtocolKey>) =>
    setKeys((ks) => ks.map((k, ki) => (ki === i ? { ...k, ...patch } : k)));
  const num = (v: string) =>
    v === "" ? null : Math.max(0, Math.trunc(Number(v)) || 0);

  return (
    <form
      // Absenden ohne das automatische Zurücksetzen von React (sonst gehen Eingaben nach einem Fehler verloren)
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(
          e.currentTarget,
          (e.nativeEvent as SubmitEvent).submitter,
        );
        startSave(() => action(fd));
      }}
      className="space-y-4"
    >
      <input type="hidden" name="id" value={protocol.id} />
      <input type="hidden" name="rooms" value={JSON.stringify(rooms)} />
      <input type="hidden" name="keys" value={JSON.stringify(keys)} />

      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="date">{t("handoverDate")}</Label>
            <Input
              id="date"
              name="date"
              type="date"
              defaultValue={protocol.date}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="participants">{t("participants")}</Label>
            <Input
              id="participants"
              name="participants"
              defaultValue={protocol.participants}
              placeholder={t("participantsHint")}
            />
          </div>
          {out && (
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="newAddress">{t("newAddressLabel")}</Label>
              <textarea
                id="newAddress"
                name="newAddress"
                rows={2}
                defaultValue={protocol.newAddress}
                className={textarea}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Zählerstände */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("meters")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {meters.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noMeters")}</p>
          ) : (
            meters.map((m) => (
              <div
                key={m.id}
                className="grid items-end gap-2 sm:grid-cols-[1fr_10rem_14rem]"
              >
                <div className="text-sm">
                  <div className="font-medium">{m.label}</div>
                  {m.last && (
                    <div className="text-xs text-muted-foreground">
                      {t("lastReading", { reading: m.last })}
                    </div>
                  )}
                </div>
                <Input
                  name={`meter.${m.id}`}
                  inputMode="decimal"
                  defaultValue={
                    m.value != null ? String(m.value).replace(".", ",") : ""
                  }
                  aria-label={`${t("reading")} ${m.label}`}
                  placeholder={t("reading")}
                />
                <div className="text-xs">
                  <Input
                    name={`meterPhoto.${m.id}`}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    aria-label={`${t("photo")} ${m.label}`}
                  />
                  {m.photoId && (
                    <a
                      href={`/api/documents/${m.photoId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground hover:underline"
                    >
                      {t("photoSaved")}
                    </a>
                  )}
                </div>
              </div>
            ))
          )}
          <p className="text-xs text-muted-foreground">{t("metersHint")}</p>
        </CardContent>
      </Card>

      {/* Schlüssel */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t("keys")}</CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              setKeys((ks) => [
                ...ks,
                { kind: "", number: "", count: 1, returned: null },
              ])
            }
          >
            <Plus className="size-4" /> {t("addKey")}
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {keys.map((k, i) => (
            <div
              key={i}
              className="grid grid-cols-[1fr_6rem_5rem_5rem_2.5rem] items-center gap-2"
            >
              <Input
                value={k.kind}
                onChange={(e) => setKey(i, { kind: e.target.value })}
                placeholder={t("keyKind")}
                aria-label={t("keyKind")}
              />
              <Input
                value={k.number}
                onChange={(e) => setKey(i, { number: e.target.value })}
                placeholder={t("keyNumber")}
                aria-label={t("keyNumber")}
              />
              <Input
                type="number"
                min={0}
                value={k.count}
                onChange={(e) => setKey(i, { count: num(e.target.value) ?? 0 })}
                aria-label={out ? t("keyIssued") : t("keyHanded")}
                title={out ? t("keyIssued") : t("keyHanded")}
              />
              {out ? (
                <Input
                  type="number"
                  min={0}
                  value={k.returned ?? ""}
                  onChange={(e) => setKey(i, { returned: num(e.target.value) })}
                  aria-label={t("keyReturned")}
                  title={t("keyReturned")}
                  placeholder={t("keyReturned")}
                />
              ) : (
                <span />
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("remove")}
                onClick={() => setKeys((ks) => ks.filter((_, ki) => ki !== i))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {out ? t("keysHintOut") : t("keysHintIn")}
          </p>
        </CardContent>
      </Card>

      {/* Räume */}
      {rooms.map((room, r) => (
        <Card key={r}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-base">{room.name}</CardTitle>
            <div className="flex gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  const part = window.prompt(t("addPartPrompt"));
                  if (part?.trim())
                    setRooms((rs) =>
                      rs.map((x, ri) =>
                        ri === r
                          ? {
                              ...x,
                              items: [
                                ...x.items,
                                { part: part.trim(), rating: "", note: "" },
                              ],
                            }
                          : x,
                      ),
                    );
                }}
              >
                <Plus className="size-4" /> {t("addPart")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("removeRoom")}
                onClick={() => setRooms((rs) => rs.filter((_, ri) => ri !== r))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {room.items.map((it, i) => (
              <div
                key={i}
                className="grid items-center gap-2 sm:grid-cols-[9rem_11rem_1fr_auto]"
              >
                <span className="text-sm font-medium">{it.part}</span>
                <select
                  className={select}
                  value={it.rating}
                  onChange={(e) =>
                    setItem(r, i, {
                      rating: e.target.value as typeof it.rating,
                    })
                  }
                  aria-label={`${room.name} ${it.part}`}
                >
                  <option value="">–</option>
                  {RATINGS.map((x) => (
                    <option key={x} value={x}>
                      {t(`rating.${x}`)}
                    </option>
                  ))}
                </select>
                <Input
                  value={it.note}
                  onChange={(e) => setItem(r, i, { note: e.target.value })}
                  placeholder={t("itemNote")}
                  aria-label={`${room.name} ${it.part} ${t("itemNote")}`}
                />
                {it.rating === "MANGEL" &&
                  (it.ticketId ? (
                    <Link
                      href="/tickets"
                      className="text-xs text-muted-foreground hover:underline"
                    >
                      {t("ticketCreated")}
                    </Link>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={ticketPending}
                      onClick={() =>
                        startTicket(async () => {
                          const res = await defectToTicket(
                            protocol.id,
                            room.name,
                            it.part,
                            it.note,
                          );
                          if (res.ticketId) {
                            setItem(r, i, { ticketId: res.ticketId });
                            toast.success(t("ticketCreated"));
                          } else toast.error(res.error ?? "");
                        })
                      }
                    >
                      <Wrench className="size-4" /> {t("toTicket")}
                    </Button>
                  ))}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
      <div className="flex gap-2">
        <Input
          value={newRoom}
          onChange={(e) => setNewRoom(e.target.value)}
          placeholder={t("roomName")}
          aria-label={t("roomName")}
          className="max-w-xs"
        />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (!newRoom.trim()) return;
            setRooms((rs) => [
              ...rs,
              {
                name: newRoom.trim(),
                items: DEFAULT_PARTS.map((part) => ({
                  part,
                  rating: "",
                  note: "",
                })),
              },
            ]);
            setNewRoom("");
          }}
        >
          <Plus className="size-4" /> {t("addRoom")}
        </Button>
      </div>

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="space-y-2">
            <Label htmlFor="measures">{t("measures")}</Label>
            <textarea
              id="measures"
              name="measures"
              rows={3}
              defaultValue={protocol.measures}
              className={textarea}
              placeholder={t("measuresHint")}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>
                {t("signTenant")}{" "}
                {protocol.signedTenant && (
                  <span className="text-xs text-muted-foreground">
                    ({t("signed")})
                  </span>
                )}
              </Label>
              <SignaturePad name="signTenant" />
            </div>
            <div className="space-y-1">
              <Label>
                {t("signLandlord")}{" "}
                {protocol.signedLandlord && (
                  <span className="text-xs text-muted-foreground">
                    ({t("signed")})
                  </span>
                )}
              </Label>
              <SignaturePad name="signLandlord" />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {t("save")}
        </Button>
        <Button
          type="submit"
          name="finalize"
          value="1"
          variant="outline"
          disabled={pending}
        >
          {t("finalize")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("finalizeHint")}</p>
    </form>
  );
}
