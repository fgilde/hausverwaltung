// Überweisungen aus Rechnungen: SEPA-Überweisungsdatei (pain.001.001.09, DK-Format für das
// Online-Banking) und EPC-QR-Code („GiroCode“, EPC069-12) für die Banking-App.
// Freigegeben wird immer in der Bank; HaVeWa erzeugt nur die Datei bzw. den Code.

export interface Transfer {
  /** Empfänger */
  name: string;
  iban: string;
  bic?: string | null;
  amount: number;
  /** Verwendungszweck */
  reference: string;
  /** gewünschtes Ausführungsdatum JJJJ-MM-TT */
  date: string;
  id: string;
}

const UMLAUT: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" };

/** SEPA-Zeichensatz: Umlaute umschreiben, alles andere Unzulässige durch Leerzeichen ersetzen. */
export function sepaText(s: string, max: number): string {
  return s
    .replace(/[äöüÄÖÜß]/g, (c) => UMLAUT[c])
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9/?:().,'+\- ]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

export const cleanIban = (s: string) => s.replace(/\s+/g, "").toUpperCase();

/** IBAN-Prüfsumme (ISO 13616, mod 97). */
export function ibanValid(iban: string): boolean {
  const s = cleanIban(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let r = 0;
  for (const d of digits) r = (r * 10 + Number(d)) % 97;
  return r === 1;
}

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const amt = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** Überweisungsdatei; je Ausführungsdatum ein Auftrag (PmtInf). */
export function toPain001(transfers: Transfer[], o: { debtorName: string; debtorIban: string; msgId: string; createdAt: string }): string {
  const sum = (xs: Transfer[]) => amt(xs.reduce((a, t) => a + t.amount, 0));
  const byDate = new Map<string, Transfer[]>();
  for (const t of transfers) byDate.set(t.date, [...(byDate.get(t.date) ?? []), t]);
  const debtor = esc(sepaText(o.debtorName, 70));
  const blocks = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, xs], i) => `    <PmtInf>
      <PmtInfId>${esc(`${o.msgId}-${i + 1}`)}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <NbOfTxs>${xs.length}</NbOfTxs>
      <CtrlSum>${sum(xs)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>
      <ReqdExctnDt><Dt>${date}</Dt></ReqdExctnDt>
      <Dbtr><Nm>${debtor}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${esc(cleanIban(o.debtorIban))}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
${xs.map((t) => `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${esc(sepaText(t.id, 35)) || "NOTPROVIDED"}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="EUR">${amt(t.amount)}</InstdAmt></Amt>
${t.bic ? `        <CdtrAgt><FinInstnId><BICFI>${esc(t.bic)}</BICFI></FinInstnId></CdtrAgt>\n` : ""}        <Cdtr><Nm>${esc(sepaText(t.name, 70))}</Nm></Cdtr>
        <CdtrAcct><Id><IBAN>${esc(cleanIban(t.iban))}</IBAN></Id></CdtrAcct>
        <RmtInf><Ustrd>${esc(sepaText(t.reference, 140))}</Ustrd></RmtInf>
      </CdtTrfTxInf>`).join("\n")}
    </PmtInf>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.09">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${esc(o.msgId)}</MsgId>
      <CreDtTm>${o.createdAt}</CreDtTm>
      <NbOfTxs>${transfers.length}</NbOfTxs>
      <CtrlSum>${sum(transfers)}</CtrlSum>
      <InitgPty><Nm>${debtor}</Nm></InitgPty>
    </GrpHdr>
${blocks.join("\n")}
  </CstmrCdtTrfInitn>
</Document>
`;
}

/** Inhalt des EPC-QR-Codes (GiroCode), Version 002: BIC darf fehlen. */
export function epcPayload(t: Pick<Transfer, "name" | "iban" | "bic" | "amount" | "reference">): string {
  return ["BCD", "002", "1", "SCT", t.bic ?? "", sepaText(t.name, 70), cleanIban(t.iban), `EUR${amt(t.amount)}`, "", "", sepaText(t.reference, 140)].join("\n");
}
