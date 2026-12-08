/** Telefonnummer als tel:-Link (#153): öffnet die Telefon-App bzw. das Softphone des Rechners. */
export function telHref(phone: string): string {
  return `tel:${phone.trim().replace(/^00/, "+").replace(/[^\d+]/g, "")}`;
}

export function PhoneLink({ phone, className }: { phone: string; className?: string }) {
  return (
    <a href={telHref(phone)} className={className ?? "hover:underline"}>
      {phone}
    </a>
  );
}
