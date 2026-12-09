# Hungarian bank CSV formats: what is known and what still needs a real sample

Every Hungarian mapping in `lib/bank-import/csv/mappings.ts` is still
`verified: false`. None of these banks publishes a CSV specification, so the
user has to pick the bank by hand and the file is never auto-detected. A
mapping becomes `verified: true` only after an anonymized real export is
checked in as a fixture and its test passes.

| Bank | What we have | Source | Status |
|------|--------------|--------|--------|
| OTP Bank | "Hagyományos CSV": `;`, **no header row**, `YYYYMMDD` dates, 14 columns (own account, T/J flag, signed amount, currency, booking date, value date, –, partner account, partner name, remittance, –, –, note, –). Parsed by position. | Firefly III community import config [`hu/otp/default.json`](https://github.com/firefly-iii/import-configurations/blob/main/hu/otp/default.json) | Needs a real sample. Unconfirmed: whether the amount is signed or the T/J flag gives the sign, the decimal separator, and the file encoding. |
| K&H Bank | Tab-separated, header row, `YYYY.MM.DD` dates. Headers: Könyvelés dátuma, Típus, Partner elnevezése, Összeg, Összeg devizaneme, Könyvelési számla, Közlemény. | Open-source K&H CSV processor [whatsthedamage](https://pypi.org/project/whatsthedamage/) (`config.yml.default`) | Needs a real sample. Unconfirmed: exact capitalization, column order, partner account column, encoding. |
| MBH Bank | Nothing public found. Generic Hungarian header aliases only. | – | Needs a real sample. |
| Erste Bank | Nothing public found. | – | Needs a real sample. |
| Raiffeisen Bank | Nothing public found. | – | Needs a real sample. |
| UniCredit Bank | Nothing public found. | – | Needs a real sample. |
| CIB Bank | Nothing public found (accounting tools list SAP-style `.KIV` files, not CSV). | – | Needs a real sample. |
| Revolut, Wise | Publicly documented formats. | Bank docs | Verified, auto-detected. |

Fixtures: `lib/bank-import/__fixtures__/csv.ts` (`OTP_DIREKT_CSV`, `KH_CSV`) —
synthetic rows only, built from the sources above.

## How to make an anonymized sample (owner)

1. In the bank's internet bank, export the account history as **CSV** for a
   short period with at least one incoming and one outgoing transfer.
   Do not open and re-save it in Excel: that changes the delimiter, the
   encoding and the number format. Copy the raw file.
2. Keep the header row (if any) and 3–5 data rows exactly as they are, with
   the same delimiter, quoting and encoding.
3. Replace personal data, keeping the shape of each value:
   - names → `Minta Kft.`, `Példa Bt.`;
   - account numbers → same length and grouping, e.g. `11773016-11111018-00000000`
     or `HU42117730161111101800000000`;
   - remittance text → `INV-2026-0001`;
   - amounts may change, but keep the sign, the decimal separator and the
     thousands separator.
4. Send the file (not a copy-paste) together with: bank name, account type
   (personal / business), and where in the internet bank you exported it.
