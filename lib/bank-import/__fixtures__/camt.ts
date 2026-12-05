// Small synthetic camt.053 fixtures. Accounts/names are fictional.

export const CAMT_001_02 = `<?xml version="1.0" encoding="UTF-8"?>
<!-- synthetic -->
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>MSG1</MsgId></GrpHdr>
    <Stmt>
      <Id>STMT1</Id>
      <Ntry>
        <NtryRef>NTRY-1</NtryRef>
        <Amt Ccy="HUF">125000.00</Amt>
        <CdtDrtInd>CRDT</CdtDrtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2026-11-03</Dt></BookgDt>
        <ValDt><Dt>2026-11-03</Dt></ValDt>
        <AcctSvcrRef>BANKREF-1</AcctSvcrRef>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>E2E-1</EndToEndId></Refs>
            <RltdPties>
              <Dbtr><Nm>Minta Kft. &amp; Társa</Nm></Dbtr>
              <DbtrAcct><Id><IBAN>HU42117730161111101800000000</IBAN></Id></DbtrAcct>
            </RltdPties>
            <RmtInf>
              <Ustrd>INV-2026-0042 kifizetes</Ustrd>
              <Strd><CdtrRefInf><Ref>RF18539007547034</Ref></CdtrRefInf></Strd>
            </RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <NtryRef>NTRY-2</NtryRef>
        <Amt Ccy="HUF">9990.50</Amt>
        <CdtDrtInd>DBIT</CdtDrtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>2026-11-04</Dt></BookgDt>
        <ValDt><Dt>2026-11-05</Dt></ValDt>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
            <RltdPties>
              <Cdtr><Nm>Szolgáltató Zrt.</Nm></Cdtr>
              <CdtrAcct><Id><Othr><Id>11773016-11111118-00000000</Id></Othr></Id></CdtrAcct>
            </RltdPties>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="HUF">1.00</Amt>
        <CdtDrtInd>CRDT</CdtDrtInd>
        <Sts>PDNG</Sts>
        <BookgDt><Dt>2026-11-06</Dt></BookgDt>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

export const CAMT_001_08 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <Stmt>
      <Ntry>
        <NtryRef>ENTRY-1</NtryRef>
        <Amt Ccy="EUR">100.10</Amt>
        <CdtDrtInd>CRDT</CdtDrtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><DtTm>2026-11-10T09:30:00+01:00</DtTm></BookgDt>
        <ValDt><Dt>2026-11-10</Dt></ValDt>
        <NtryDtls>
          <TxDtls>
            <Refs><AcctSvcrRef>ACC-SVCR-1</AcctSvcrRef><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
            <RltdPties>
              <Dbtr><Pty><Nm>Example Ltd</Nm></Pty></Dbtr>
              <DbtrAcct><Id><IBAN>DE89370400440532013000</IBAN></Id></DbtrAcct>
            </RltdPties>
            <RmtInf><Ustrd>Invoice 7</Ustrd><Ustrd>thanks</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <NtryRef>ENTRY-2</NtryRef>
        <Amt Ccy="EUR">30.00</Amt>
        <CdtDrtInd>CRDT</CdtDrtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-11-11</Dt></BookgDt>
        <NtryDtls>
          <TxDtls>
            <AmtDtls><TxAmt><Amt Ccy="EUR">50.00</Amt></TxAmt></AmtDtls>
          </TxDtls>
          <TxDtls>
            <AmtDtls><TxAmt><Amt Ccy="EUR">20.00</Amt></TxAmt></AmtDtls>
            <CdtDrtInd>DBIT</CdtDrtInd>
          </TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <NtryRef>ENTRY-3</NtryRef>
        <Amt Ccy="EUR">5.00</Amt>
        <CdtDrtInd>DBIT</CdtDrtInd>
        <RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-11-12</Dt></BookgDt>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
