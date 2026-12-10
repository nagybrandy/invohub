// Small synthetic CSV fixtures. No real accounts or people.

// Revolut personal/business CSV statement export (publicly documented columns).
export const REVOLUT_CSV = `Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-11-02 08:00:00,2026-11-02 09:15:30,"Coffee, beans",-12.50,0.00,EUR,COMPLETED,987.50
TOPUP,Current,2026-11-03 10:00:00,2026-11-03 10:00:05,Top-up,1000.00,0.00,EUR,COMPLETED,1987.50
CARD_PAYMENT,Current,2026-11-04 10:00:00,,Pending thing,-5.00,0.00,EUR,PENDING,1987.50
`;

// Wise statement CSV export (publicly documented columns).
export const WISE_CSV = `"TransferWise ID","Date","Amount","Currency","Description","Payment Reference","Running Balance","Exchange From","Exchange To","Exchange Rate","Payer Name","Payee Name","Payee Account Number","Merchant","Card Last Four Digits","Card Holder Full Name","Attachment","Note","Total fees"
"TRANSFER-111","05-11-2026","250.00","EUR","Received money from Alice Payer","INV-2026-0007","1250.00","","","","Alice Payer","","","","","","","","0.00"
"TRANSFER-112","06-11-2026","-40.10","EUR","Sent money to Bob Payee","Rent","1209.90","","","","","Bob Payee","DE89370400440532013000","","","","","","0.50"
`;

// Synthetic Hungarian-style export used only to exercise the generic mapping
// machinery. NOT a real OTP sample (TODO(needs-sample-file)).
export const OTP_LIKE_CSV = `﻿Könyvelés dátuma;Értéknap;Összeg;Devizanem;Partner neve;Partner számlaszáma;Közlemény;Tranzakció azonosító
2026.11.03.;2026.11.04.;-1 234 567,50;HUF;Minta Kft.;11773016-11111018-00000000;INV-2026-0042;TX-1
03.11.2026;2026-11-04;98.000;HUF;Példa Bt.;;Díj;TX-2
`;

// ---------------------------------------------------------------------------
// Fixtures built from third-party descriptions of the Hungarian banks' real
// exports. Synthetic values only (fake names, test account numbers). These are
// NOT real bank files: each mapping stays `verified: false` until an anonymized
// real export confirms it. Sources: docs/bank-csv-samples.md.

// OTP Bank "hagyományos CSV" (OTPdirekt / InternetBank account history):
// semicolon-separated, NO header row, YYYYMMDD dates. Column roles from the
// Firefly III community import configuration for OTP (hu/otp/default.json):
// 0 own account, 1 debit/credit flag, 2 signed amount, 3 currency,
// 4 booking date, 5 value date, 6 (unused), 7 counterparty account,
// 8 counterparty name, 9 remittance, 10-11 (unused), 12 note, 13 (unused).
export const OTP_DIREKT_CSV = [
  "11773016-11111018-00000000;J;+150000;HUF;20261103;20261103;;12345678-12345678-12345678;Minta Kft.;INV-2026-0042;;;ÁTUTALÁS JÓVÁÍRÁS;",
  "11773016-11111018-00000000;T;-2490;HUF;20261104;20261104;;;Példa Szolgáltató Zrt.;Havi díj;;;KÁRTYATRANZAKCIÓ;",
].join("\r\n");

// K&H Bank e-bank account-history CSV: tab-separated, header row, YYYY.MM.DD
// dates. Header names from the open-source K&H CSV processor
// "whatsthedamage" (config.yml.default): könyvelés dátuma, típus,
// partner elnevezése, összeg, összeg devizaneme, könyvelési számla, közlemény.
export const KH_CSV = [
  "Könyvelés dátuma\tTípus\tKönyvelési számla\tPartner elnevezése\tÖsszeg\tÖsszeg devizaneme\tKözlemény",
  "2026.11.03\tJóváírás\t10400000-00000000-00000000\tMinta Kft.\t150000\tHUF\tINV-2026-0043",
  "2026.11.04\tVásárlás\t10400000-00000000-00000000\tPélda Bolt\t-2490\tHUF\t",
].join("\n");
