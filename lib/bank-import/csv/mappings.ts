// lib/bank-import/csv/mappings.ts
// Per-bank CSV column mappings. A mapping lists, per normalized field, the
// header aliases to look for (first alias present wins). Headers are compared
// after lowercasing, stripping diacritics and removing non-alphanumerics.
//
// VERIFIED mappings follow the bank's publicly documented export format
// (Revolut, Wise). Hungarian banks do not publish a stable CSV spec and we
// have no real sample files, so those use a generic header alias set and are
// marked `verified: false` — they are never auto-detected, the user must pick
// the bank explicitly. TODO(needs-sample-file): replace each generic mapping
// with one built from a real, anonymized export and add `detect` headers.

export type BankId =
  | "otp"
  | "kh"
  | "mbh"
  | "erste"
  | "raiffeisen"
  | "unicredit"
  | "cib"
  | "revolut"
  | "wise";

export type CsvColumns = {
  bookingDate: string[];
  valueDate?: string[];
  amount: string[];
  currency?: string[];
  counterpartyName?: string[];
  counterpartyAccount?: string[];
  remittance?: string[];
  bankRef?: string[];
  endToEndId?: string[];
};

export type CsvMapping = {
  bank: BankId;
  label: string;
  verified: boolean;
  /** Normalized headers that must ALL be present to auto-detect. Empty = never auto-detected. */
  detect: string[];
  columns: CsvColumns;
  decimalSeparator?: "," | ".";
  /** Used when the file has no currency column. */
  defaultCurrency?: string;
  /** Keep only rows whose column equals the value (case-insensitive). */
  rowFilter?: { column: string; equals: string };
  /**
   * For exports that have no header row: 0-based column indexes per field.
   * Used only when the first row does not contain the booking date and amount
   * headers; then every row is treated as data.
   */
  positional?: { [K in keyof CsvColumns]?: number[] };
};

export function normalizeHeader(h: string): string {
  return h
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

// Generic Hungarian header aliases (unverified — see file header).
const HU_GENERIC: CsvColumns = {
  bookingDate: ["Könyvelés dátuma", "Könyvelési dátum", "Terhelés/jóváírás dátuma", "Dátum", "Tranzakció dátuma"],
  valueDate: ["Értéknap", "Értéknap dátuma", "Teljesítés dátuma"],
  amount: ["Összeg", "Tranzakció összege", "Forgalom", "Összeg (HUF)"],
  currency: ["Devizanem", "Deviza", "Pénznem"],
  counterpartyName: ["Partner neve", "Ellenpartner neve", "Ellenoldali név", "Kedvezményezett neve", "Név"],
  counterpartyAccount: ["Partner számlaszáma", "Ellenpartner számlaszáma", "Ellenoldali számlaszám", "Számlaszám"],
  remittance: ["Közlemény", "Megjegyzés", "Tranzakció leírása"],
  bankRef: ["Tranzakció azonosító", "Tranzakcióazonosító", "Bankszámla-kivonat azonosító"],
  endToEndId: ["EndToEndId", "Végpontok közötti azonosító"],
};

function huBank(bank: BankId, label: string, extra: Partial<CsvMapping> = {}): CsvMapping {
  return {
    bank,
    label,
    verified: false, // TODO(needs-sample-file): ${label} export
    detect: [],
    columns: HU_GENERIC,
    decimalSeparator: ",",
    defaultCurrency: "HUF",
    ...extra,
  };
}

/** Prepends bank-specific aliases to the generic ones. */
function withAliases(extra: Partial<CsvColumns>): CsvColumns {
  const out: CsvColumns = { ...HU_GENERIC };
  for (const [k, v] of Object.entries(extra) as [keyof CsvColumns, string[]][]) {
    out[k] = [...v, ...(HU_GENERIC[k] ?? [])];
  }
  return out;
}

export const BANK_MAPPINGS: Record<BankId, CsvMapping> = {
  // OTP "hagyományos CSV": no header row, `;`, YYYYMMDD dates. Column roles
  // from the Firefly III community import config (docs/bank-csv-samples.md).
  // A file that does have headers still goes through the generic aliases.
  otp: huBank("otp", "OTP Bank", {
    positional: {
      amount: [2],
      currency: [3],
      bookingDate: [4],
      valueDate: [5],
      counterpartyAccount: [7],
      counterpartyName: [8],
      remittance: [9],
    },
  }),
  // K&H e-bank CSV: tab-separated, YYYY.MM.DD. Header names from the
  // open-source K&H processor "whatsthedamage" (docs/bank-csv-samples.md).
  // "Könyvelési számla" is the user's own account, so it is not mapped.
  kh: huBank("kh", "K&H Bank", {
    columns: withAliases({
      counterpartyName: ["Partner elnevezése"],
      currency: ["Összeg devizaneme"],
    }),
  }),
  mbh: huBank("mbh", "MBH Bank"),
  erste: huBank("erste", "Erste Bank"),
  raiffeisen: huBank("raiffeisen", "Raiffeisen Bank"),
  unicredit: huBank("unicredit", "UniCredit Bank"),
  cib: huBank("cib", "CIB Bank"),
  revolut: {
    bank: "revolut",
    label: "Revolut",
    verified: true,
    // Documented statement export: Type, Product, Started Date, Completed Date,
    // Description, Amount, Fee, Currency, State, Balance. The Fee column is
    // intentionally not folded into the amount.
    detect: ["type", "starteddate", "completeddate", "description", "amount", "currency", "state"],
    columns: {
      bookingDate: ["Completed Date"],
      valueDate: ["Started Date"],
      amount: ["Amount"],
      currency: ["Currency"],
      remittance: ["Description"],
    },
    decimalSeparator: ".",
    rowFilter: { column: "State", equals: "COMPLETED" },
  },
  wise: {
    bank: "wise",
    label: "Wise",
    verified: true,
    // Documented statement export (TransferWise ID, Date, Amount, Currency,
    // Description, Payment Reference, Running Balance, Payer/Payee Name, ...).
    detect: ["transferwiseid", "date", "amount", "currency", "paymentreference", "runningbalance"],
    columns: {
      bookingDate: ["Date"],
      amount: ["Amount"],
      currency: ["Currency"],
      // Payer is filled on incoming, Payee on outgoing: first non-empty wins.
      counterpartyName: ["Payer Name", "Payee Name"],
      counterpartyAccount: ["Payee Account Number"],
      remittance: ["Payment Reference", "Description"],
      bankRef: ["TransferWise ID"],
    },
    decimalSeparator: ".",
  },
};
