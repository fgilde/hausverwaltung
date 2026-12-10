import { PrismaClient } from "@prisma/client";

// Textinhalt der Dokumente (#157, bis 200k Zeichen) nie nebenbei mitladen: nur die Suche holt ihn per omit: { content: false }
const create = () => new PrismaClient({ omit: { document: { content: true } } });

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof create> };

export const prisma = globalForPrisma.prisma ?? create();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
