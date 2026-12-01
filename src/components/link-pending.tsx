"use client";

import { useLinkStatus } from "next/link";
import { LoaderCircle } from "lucide-react";

// Navigations-Feedback am geklickten Link. Ersetzt das frühere (admin)/loading.tsx: dessen
// Suspense-Grenze ließ Server Actions mit revalidatePath hängen (Dialog blieb nach dem
// Speichern offen, Button „pending“, vgl. vercel/next.js#66426).
export function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle aria-hidden className="ml-auto size-3.5 animate-spin opacity-70" /> : null;
}
