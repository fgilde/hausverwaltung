// Druckansichten immer hell (#102): im Dunkelmodus erbten sie sonst den dunklen Hintergrund,
// während der Text schwarz gesetzt ist.
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-black [print-color-adjust:exact] [&_tbody_tr:nth-child(even):not(.font-semibold)]:bg-neutral-100" style={{ colorScheme: "light" }}>
      {children}
    </div>
  );
}
