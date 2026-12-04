# NAV OSA 3.0 XSDs (not vendored yet)

`lib/nav/xsd-validate.ts` validates the generated InvoiceData XML before it is
sent to NAV. It looks for `invoiceData.xsd` (plus the `invoiceBase.xsd` /
`invoiceApi.xsd` / `serviceMetrics`... files it imports) in this directory.

**Nothing is vendored here, and nothing may be added without owner approval.**
The official schemas live in NAV's GitHub repository
(`nav-gov-hu/Online-Invoice`, `src/schemas/nav/gov/hu/OSA/`). The owner must
approve vendoring them (licence/provenance check, pinned commit recorded in
this README) before anyone copies them in. Agents must not download them.

## What runs today

Without the XSDs, `validateInvoiceXml` runs structural checks only: well-formed
XML, `InvoiceData` root in the `http://schemas.nav.gov.hu/OSA/3.0/data`
namespace, required elements and their order for the shapes InvoHub produces
(plain invoice, storno/helyesbítő `invoiceReference`, `advanceData`).

## Follow-up: a real XSD validator

Even with the XSDs vendored, validating against them needs an XSD-capable
library (for example `xmllint` WASM builds or a JS XSD validator). That would
be a new npm dependency, so it was deliberately NOT added. Once the owner
approves both the XSDs and a dependency, pass it as the `xsdValidator` option
of `validateInvoiceXml` (signature `(xml, xsdDir) => string[]` of errors); the
structural checks keep running alongside it.
