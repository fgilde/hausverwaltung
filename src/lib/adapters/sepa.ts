// SEPA-Lastschrift-Export (pain.008.001.02) für den Hausgeld-/Miet-Einzug: je Empfängerkonto ein Block.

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

export interface SepaEntry {
  mandateRef: string;
  mandateDate: Date;
  iban: string;
  debtorName: string;
  amount: number;
  reference: string;
}
export interface SepaGroup {
  creditorIban: string;
  creditorName: string;
  entries: SepaEntry[];
}

const DAY = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Gläubiger-Identifikationsnummer: Prüfziffer wie bei der IBAN, ohne die Geschäftsbereichskennung (Stellen 5–7). */
export function isCreditorId(raw: string): boolean {
  const s = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/.test(s) || (s.startsWith("DE") && s.length !== 18)) return false;
  let m = 0;
  for (const c of s.slice(7) + s.slice(0, 4)) {
    const n = parseInt(c, 36);
    m = (n > 9 ? m * 100 + n : m * 10 + n) % 97;
  }
  return m === 1;
}

/** Frühester Einzugstag: nächster Bankarbeitstag (Wochenenden und die festen TARGET-Feiertage ausgenommen). */
export function collectionDate(now: Date): Date {
  let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + DAY);
  while ([0, 6].includes(d.getUTCDay()) || ["01-01", "05-01", "12-25", "12-26"].includes(day(d).slice(5))) d = new Date(+d + DAY);
  return d;
}

export function toPain008(groups: SepaGroup[], opts: { initiator: string; creditorId: string; msgId: string; createdAt: Date; collectAt: Date }): string {
  const sum = (list: SepaEntry[]) => (list.reduce((a, e) => a + Math.round(e.amount * 100), 0) / 100).toFixed(2);
  const all = groups.flatMap((g) => g.entries);
  const blocks = groups.map((g, i) => {
    const txs = g.entries.map((e, n) => `      <DrctDbtTxInf>
        <PmtId><EndToEndId>${sepaText(`${opts.msgId}-${i + 1}-${n + 1}`, 35)}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${e.amount.toFixed(2)}</InstdAmt>
        <DrctDbtTx><MndtRltdInf><MndtId>${sepaText(e.mandateRef, 35)}</MndtId><DtOfSgntr>${day(e.mandateDate)}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
        <DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt>
        <Dbtr><Nm>${sepaText(e.debtorName, 70)}</Nm></Dbtr>
        <DbtrAcct><Id><IBAN>${cleanIban(e.iban)}</IBAN></Id></DbtrAcct>
        <RmtInf><Ustrd>${sepaText(e.reference, 140)}</Ustrd></RmtInf>
      </DrctDbtTxInf>`);
    return `    <PmtInf>
      <PmtInfId>${sepaText(`${opts.msgId}-${i + 1}`, 35)}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <NbOfTxs>${g.entries.length}</NbOfTxs>
      <CtrlSum>${sum(g.entries)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>RCUR</SeqTp></PmtTpInf>
      <ReqdColltnDt>${day(opts.collectAt)}</ReqdColltnDt>
      <Cdtr><Nm>${sepaText(g.creditorName, 70)}</Nm></Cdtr>
      <CdtrAcct><Id><IBAN>${cleanIban(g.creditorIban)}</IBAN></Id></CdtrAcct>
      <CdtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></CdtrAgt>
      <CdtrSchmeId><Id><PrvtId><Othr><Id>${cleanIban(opts.creditorId)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>
${txs.join("\n")}
    </PmtInf>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.02">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${sepaText(opts.msgId, 35)}</MsgId>
      <CreDtTm>${opts.createdAt.toISOString().slice(0, 19)}</CreDtTm>
      <NbOfTxs>${all.length}</NbOfTxs>
      <CtrlSum>${sum(all)}</CtrlSum>
      <InitgPty><Nm>${sepaText(opts.initiator, 70)}</Nm></InitgPty>
    </GrpHdr>
${blocks.join("\n")}
  </CstmrDrctDbtInitn>
</Document>`;
}
