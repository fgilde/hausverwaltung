import { prisma } from "@/lib/prisma";

// Mietvertrag und Person löschen (Oberfläche und API): gesperrt, solange Buchungen bzw. Verträge daran hängen.

type Result = { error: string; status: 404 | 409 } | { summary: string };
const nameOf = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

export async function removeLease(tenantId: string, id: string): Promise<Result> {
  const lease = await prisma.lease.findFirst({
    where: { id, tenantId },
    select: {
      unit: { select: { label: true, building: { select: { property: { select: { name: true } } } } } },
      renters: { select: { person: { select: { firstName: true, lastName: true } } } },
      deposit: { select: { id: true } },
      _count: { select: { charges: true } },
    },
  });
  if (!lease) return { error: "Vertrag nicht gefunden", status: 404 };
  const paid = await prisma.payment.count({ where: { tenantId, charge: { leaseId: id } } });
  if (paid) return { error: `Dem Mietvertrag sind ${paid} Zahlungen zugeordnet; diese zuerst lösen`, status: 409 };
  await prisma.lease.delete({ where: { id } });
  const parts = [`${lease._count.charges} Sollstellungen`, ...(lease.deposit ? ["Kaution"] : [])];
  return { summary: `${lease.unit.building.property.name} · ${lease.unit.label} (${lease.renters.map((r) => nameOf(r.person)).join(", ")}), mit ${parts.join(", ")}` };
}

export async function removePerson(tenantId: string, id: string): Promise<Result> {
  const person = await prisma.person.findFirst({ where: { id, tenantId }, select: { firstName: true, lastName: true } });
  if (!person) return { error: "Person nicht gefunden", status: 404 };
  const [leases, units, partners] = await Promise.all([
    prisma.renter.count({ where: { tenantId, personId: id } }),
    prisma.owner.count({ where: { tenantId, personId: id } }),
    prisma.propertyPartner.count({ where: { tenantId, personId: id } }),
  ]);
  const used = [leases && `${leases} Mietverträge`, units && `${units} Einheiten als Eigentümer`, partners && `${partners} Objekte als Gesellschafter`].filter(Boolean);
  if (used.length) return { error: `Die Person ist noch zugeordnet: ${used.join(", ")}`, status: 409 };
  await prisma.person.delete({ where: { id } });
  return { summary: nameOf(person) };
}
