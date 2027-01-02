// Next.js-Hook: läuft einmal beim Serverstart. Startet Hintergrund-Jobs, die nur
// im Node-Runtime Sinn ergeben (nicht Edge, nicht beim Build).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { sealStoredSecrets } = await import("./server/stored-secrets");
  await sealStoredSecrets().catch((e) => console.warn("[secrets]", e instanceof Error ? e.message : e));
  if (process.env.HAVEWA_DISABLE_SCHEDULER === "1") return;
  const { startInboundScheduler } = await import("./lib/inbound-scheduler");
  startInboundScheduler();
  const { startBankScheduler } = await import("./lib/bank-scheduler");
  startBankScheduler();
  const { startLetterScheduler } = await import("./lib/letter-scheduler");
  startLetterScheduler();
  const { startOutboxScheduler } = await import("./lib/outbox-scheduler");
  startOutboxScheduler();
  const { startNotifyScheduler } = await import("./lib/notify-scheduler");
  startNotifyScheduler();
  const { startDocumentIndexScheduler } = await import("./lib/document-index");
  startDocumentIndexScheduler();
}
