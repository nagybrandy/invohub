# UBL 2.1 schema (OASIS)

Unmodified OASIS UBL 2.1 XSD files (`maindoc/UBL-Invoice-2.1.xsd`,
`maindoc/UBL-CreditNote-2.1.xsd` and the `common/` modules they import),
used only by tests to validate the e-invoice XML built by
`lib/invoices/e-invoice/ubl.ts`.

- Standard: OASIS Universal Business Language v2.1 (ISO/IEC 19845:2015),
  http://docs.oasis-open.org/ubl/os-UBL-2.1/
- Copied from: https://github.com/itplr-kosit/validator-configuration-bis
  (`resources/ubl/2.1/xsd/`), fetched 2026-12-08, because docs.oasis-open.org
  was not reachable from the build environment. Byte-identical OASIS files.
- Licence: OASIS IPR Policy — the schemas may be copied and distributed
  without modification.

The EN 16931 business rules (schematron) are not vendored here; run
`npm run validate:einvoice` to check the golden samples against the official
CEN/TC 434 validation artefacts (downloaded on demand).
