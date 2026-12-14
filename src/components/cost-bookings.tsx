import { getTranslations } from "next-intl/server";
import { ChevronRight, ListPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CrudDialog } from "@/components/crud-dialog";
import { TextField } from "@/components/form-fields";
import { DeleteButton } from "@/components/delete-button";
import { date, money } from "@/lib/format";
import { addCostBooking, deleteCostBooking } from "@/server/actions/cost-bookings";

// Einzelbuchungen einer Kostenposition (#204)

type Booking = { id: string; date: Date; amount: number; text: string | null };

export async function AddBookingDialog({ costEntryId }: { costEntryId: string }) {
  const t = await getTranslations();
  return (
    <CrudDialog
      trigger={
        <Button variant="ghost" size="icon" aria-label={t("costBookings.add")} title={t("costBookings.add")}>
          <ListPlus className="size-4" />
        </Button>
      }
      title={t("costBookings.add")}
      action={addCostBooking}
      submitLabel={t("common.save")}
    >
      <input type="hidden" name="costEntryId" value={costEntryId} />
      <div className="grid grid-cols-2 gap-4">
        <TextField name="date" label={t("costBookings.date")} type="date" />
        <TextField name="amount" label={t("fields.amount")} type="number" step="0.01" />
      </div>
      <TextField name="text" label={t("costBookings.text")} required={false} />
    </CrudDialog>
  );
}

export async function BookingList({ bookings, locale, currency, df }: { bookings: Booking[]; locale: string; currency: string; df: string }) {
  if (!bookings.length) return null;
  const t = await getTranslations();
  return (
    <details className="group mt-1 text-xs" data-testid="cost-bookings">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
        {t("costBookings.count", { count: bookings.length })}
      </summary>
      <table className="mt-1 w-full">
        <tbody>
          {bookings.map((b) => (
            <tr key={b.id} className="border-t">
              <td className="w-24 py-0.5 tabular-nums">{date(b.date, df)}</td>
              <td className="py-0.5">{b.text}</td>
              <td className="py-0.5 text-right tabular-nums">{money(b.amount, locale, currency)}</td>
              <td className="w-8 text-right">
                <DeleteButton action={deleteCostBooking} id={b.id} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
