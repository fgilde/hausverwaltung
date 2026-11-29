import { z } from "zod";

export const obligationTypes = ["UMLAGEN", "RUECKLAGE"] as const;

const month = z.string().regex(/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/);
const amount = z.string().trim()
  .regex(/^[0-9]{1,10}([.,][0-9]{1,2})?$/)
  .refine((value) => /[1-9]/.test(value))
  .transform((value) => value.replace(",", "."));
const dueDay = z.string().regex(/^(0?[1-9]|[12][0-9]|3[01])$/).transform(Number);

export const obligationFields = z.object({
  type: z.enum(obligationTypes),
  period: month.transform((value) => new Date(`${value}-01T00:00:00Z`)),
  dueDate: z.iso.date().regex(/^[1-9]/).transform((day) => new Date(`${day}T00:00:00Z`)),
  amount,
});

const batchPeriod = z.object({ firstMonth: month, lastMonth: month }).refine(({ firstMonth, lastMonth }) =>
  firstMonth.slice(0, 4) === lastMonth.slice(0, 4) && firstMonth <= lastMonth,
);
const monthlyContribution = z.object({
  amount: z.union([z.literal(""), amount]),
  dueDay: z.union([z.literal(""), dueDay]),
}).refine((value) => value.amount === "" || value.dueDay !== "");

export function expandObligationBatch(fields: Record<string, unknown>) {
  const range = batchPeriod.safeParse(fields);
  const contributions = obligationTypes.map((type) => ({
    type,
    result: monthlyContribution.safeParse({ amount: fields[type], dueDay: fields[`${type}Day`] }),
  }));
  if (!range.success || contributions.some(({ result }) => !result.success)) return null;

  const { firstMonth, lastMonth } = range.data;
  const year = Number(firstMonth.slice(0, 4));
  const first = Number(firstMonth.slice(5)) - 1;
  const last = Number(lastMonth.slice(5)) - 1;
  const rows = [];
  for (let index = first; index <= last; index++) {
    const period = new Date(Date.UTC(year, index, 1));
    const lastDay = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
    for (const { type, result } of contributions) {
      if (!result.success || result.data.amount === "" || result.data.dueDay === "") continue;
      rows.push({
        type,
        period,
        dueDate: new Date(Date.UTC(year, index, Math.min(result.data.dueDay, lastDay))),
        amount: result.data.amount,
      });
    }
  }
  return rows.length ? rows : null;
}
