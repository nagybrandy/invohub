// lib/nav/xsd-validate.ts
// Pre-submission check of the generated InvoiceData XML. Server only.
//
// The official NAV OSA 3.0 XSDs are NOT vendored yet (see lib/nav/xsd/README.md
// — the owner has to approve that). Until then this runs STRUCTURAL checks
// that need no schema: well-formed XML, root element + namespace, required
// elements and their order for the shapes InvoHub produces (CREATE, MODIFY/
// STORNO with invoiceReference, advance invoices with advanceData).
//
// When the XSDs are present in lib/nav/xsd/ AND the caller supplies an
// `xsdValidator` (no pure-JS XSD validator is a dependency today — see the
// README), the XSD verdict is added to the structural one and `mode` is "xsd".
// The structural checks always run: they are cheap and give readable errors.
import { NS_DATA } from "@/lib/nav/invoice-xml";
import { childOf, childrenOf, parseXmlTree, XmlParseError, type XmlNode } from "@/lib/nav/xml-tree";

export type InvoiceXmlValidation = {
  ok: boolean;
  mode: "structural" | "xsd";
  /** Readable (Hungarian) messages; empty when ok. */
  errors: string[];
};

export type XsdValidator = (xml: string, xsdDir: string) => string[];

type ElementSpec = {
  /** Known children in schema order; unknown children are ignored. */
  order: string[];
  /** Children that must be present (subset of order). */
  required: string[];
};

// Element order per the OSA 3.0 invoiceData.xsd xs:sequence definitions, for
// the elements InvoHub emits. Recalled from the public schema, not machine
// checked against it — treat as best effort until the XSDs are vendored.
const SPECS: Record<string, ElementSpec> = {
  InvoiceData: {
    order: ["invoiceNumber", "invoiceIssueDate", "completenessIndicator", "invoiceMain"],
    required: ["invoiceNumber", "invoiceIssueDate", "completenessIndicator", "invoiceMain"],
  },
  invoice: {
    order: ["invoiceReference", "invoiceHead", "invoiceLines", "productFeeSummary", "invoiceSummary"],
    required: ["invoiceHead", "invoiceLines", "invoiceSummary"],
  },
  invoiceReference: {
    order: ["originalInvoiceNumber", "modifyWithoutMaster", "modificationIndex"],
    required: ["originalInvoiceNumber", "modifyWithoutMaster", "modificationIndex"],
  },
  invoiceHead: {
    order: ["supplierInfo", "customerInfo", "fiscalRepresentativeInfo", "invoiceDetail"],
    required: ["supplierInfo", "invoiceDetail"],
  },
  invoiceDetail: {
    order: [
      "invoiceCategory",
      "invoiceDeliveryDate",
      "currencyCode",
      "exchangeRate",
      "paymentMethod",
      "paymentDate",
      "invoiceAppearance",
    ],
    required: ["invoiceCategory", "invoiceDeliveryDate", "currencyCode", "exchangeRate", "invoiceAppearance"],
  },
  invoiceLines: { order: ["mergedItemIndicator", "line"], required: ["mergedItemIndicator", "line"] },
  line: {
    order: [
      "lineNumber",
      "lineModificationReference",
      "referencesToOtherLines",
      "advanceData",
      "productCodes",
      "lineExpressionIndicator",
      "lineNatureIndicator",
      "lineDescription",
      "quantity",
      "unitOfMeasure",
      "unitOfMeasureOwn",
      "unitPrice",
      "lineAmountsNormal",
    ],
    required: [
      "lineNumber",
      "lineExpressionIndicator",
      "lineDescription",
      "quantity",
      "unitOfMeasure",
      "unitPrice",
      "lineAmountsNormal",
    ],
  },
  lineModificationReference: {
    order: ["lineNumberReference", "lineOperation"],
    required: ["lineNumberReference", "lineOperation"],
  },
  advanceData: { order: ["advanceIndicator", "advancePaymentData"], required: ["advanceIndicator"] },
  invoiceSummary: { order: ["summaryNormal", "summaryGrossData"], required: ["summaryNormal", "summaryGrossData"] },
  summaryNormal: {
    order: ["summaryByVatRate", "invoiceNetAmount", "invoiceNetAmountHUF", "invoiceVatAmount", "invoiceVatAmountHUF"],
    required: ["summaryByVatRate", "invoiceNetAmount", "invoiceNetAmountHUF", "invoiceVatAmount", "invoiceVatAmountHUF"],
  },
  summaryGrossData: {
    order: ["invoiceGrossAmount", "invoiceGrossAmountHUF"],
    required: ["invoiceGrossAmount", "invoiceGrossAmountHUF"],
  },
};

function checkNode(node: XmlNode, path: string, errors: string[]) {
  const spec = SPECS[node.name];
  if (spec) {
    for (const required of spec.required) {
      if (!childOf(node, required)) errors.push(`Hiányzó kötelező elem: ${path}/${required}.`);
    }
    let lastIndex = -1;
    let lastName = "";
    for (const child of node.children) {
      const index = spec.order.indexOf(child.name);
      if (index === -1) continue;
      if (index < lastIndex) {
        errors.push(`Hibás elemsorrend: ${path}/${child.name} nem állhat a(z) ${lastName} után.`);
      } else {
        lastIndex = index;
        lastName = child.name;
      }
    }
  }
  const counts = new Map<string, number>();
  for (const child of node.children) {
    const n = (counts.get(child.name) ?? 0) + 1;
    counts.set(child.name, n);
    const childPath = childrenOf(node, child.name).length > 1 ? `${path}/${child.name}[${n}]` : `${path}/${child.name}`;
    checkNode(child, childPath, errors);
  }
}

function findVendoredXsdDir(): string | null {
  try {
    // Lazy require: keeps this module importable where `fs` is unavailable.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require("fs") as typeof import("fs");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require("path") as typeof import("path");
    const dir = path.join(__dirname, "xsd");
    return fs.existsSync(path.join(dir, "invoiceData.xsd")) ? dir : null;
  } catch {
    return null;
  }
}

export function validateInvoiceXml(xml: string, options: { xsdValidator?: XsdValidator } = {}): InvoiceXmlValidation {
  const errors: string[] = [];
  let root: XmlNode;
  try {
    root = parseXmlTree(xml);
  } catch (error) {
    const detail = error instanceof XmlParseError ? error.message : "ismeretlen hiba";
    return { ok: false, mode: "structural", errors: [`A számla XML nem jól formázott: ${detail}`] };
  }

  if (root.name !== "InvoiceData") {
    errors.push(`A gyökérelem InvoiceData kellene legyen, de ${root.name}.`);
  } else if (root.ns !== NS_DATA) {
    errors.push(`Az InvoiceData névtere ${NS_DATA} kellene legyen${root.ns ? `, de ${root.ns}` : ", de hiányzik"}.`);
  } else {
    checkNode(root, "InvoiceData", errors);
    const lines = childOf(childOf(childOf(root, "invoiceMain"), "invoice"), "invoiceLines");
    if (lines && childrenOf(lines, "line").length === 0) {
      errors.push("A számlának legalább egy tétele (line) kell legyen.");
    }
  }

  let mode: InvoiceXmlValidation["mode"] = "structural";
  const xsdDir = options.xsdValidator ? findVendoredXsdDir() : null;
  if (xsdDir && options.xsdValidator) {
    mode = "xsd";
    errors.push(...options.xsdValidator(xml, xsdDir));
  }
  return { ok: errors.length === 0, mode, errors };
}
