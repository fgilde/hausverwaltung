import type { UserRole } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface User {
    role: UserRole;
    tenantId: string;
    locale: string;
    superAdmin?: boolean;
    totpSkipped?: boolean;
  }
  interface Session {
    user: {
      id: string;
      role: UserRole;
      tenantId: string;
      locale: string;
      superAdmin: boolean;
      /** zweiter Faktor ist Pflicht, aber noch nicht eingerichtet (#270) */
      totpSetup?: boolean;
      /** im lokalen Netz ohne Code angemeldet: gilt nur dort und nur, solange die Einstellung an ist */
      totpSkipped?: boolean;
      totpSkipLocal?: boolean;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role: UserRole;
    tenantId: string;
    locale: string;
    superAdmin?: boolean;
    totpSetup?: boolean;
    totpSkipped?: boolean;
    totpSkipLocal?: boolean;
  }
}
