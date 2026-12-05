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
