#!/usr/bin/env node
// scripts/validate-einvoice.mjs
// Checks the UBL e-invoice golden samples (lib/invoices/e-invoice/__samples__)
// against the official EN 16931 business rules: the CEN/TC 434 validation
// artefacts published by the European Commission (ConnectingEurope/
// eInvoicing-EN16931, EUPL 1.2), run with Saxon-JS (xslt3 from npm).
//
// Not part of `npm run test:unit` — it needs network on the first run and the
// stylesheet takes ~15 s to compile. The XSD half of the validation runs in
// the unit tests (lib/invoices/e-invoice/ubl.test.ts, via xmllint).
//
// Usage: npm run validate:einvoice [-- file.xml ...]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ARTEFACTS_VERSION = "validation-1.3.17";
const XSLT_URL = `https://raw.githubusercontent.com/ConnectingEurope/eInvoicing-EN16931/${ARTEFACTS_VERSION}/ubl/xslt/EN16931-UBL-validation.xslt`;
const XSLT3 = ["--yes", "xslt3@2.7.0"];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const samplesDir = path.join(root, "lib/invoices/e-invoice/__samples__");
const cacheDir = path.join(root, ".cache", "en16931", ARTEFACTS_VERSION);

async function ensureCompiledStylesheet() {
  const xslt = path.join(cacheDir, "EN16931-UBL-validation.xslt");
  const sef = path.join(cacheDir, "EN16931-UBL-validation.sef.json");
  if (fs.existsSync(sef)) return sef;
  fs.mkdirSync(cacheDir, { recursive: true });
  if (!fs.existsSync(xslt)) {
    console.log(`Downloading ${XSLT_URL}`);
    const res = await fetch(XSLT_URL);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    fs.writeFileSync(xslt, await res.text(), "utf8");
  }
  console.log("Compiling the EN 16931 stylesheet (one-off, ~15 s)…");
  execFileSync("npx", [...XSLT3, `-xsl:${xslt}`, `-export:${sef}`, "-nogo"], { stdio: "inherit" });
  return sef;
}

function failedAsserts(svrl) {
  const out = [];
  const re = /<svrl:failed-assert\b([^>]*)>[\s\S]*?<svrl:text>([\s\S]*?)<\/svrl:text>/g;
  let m;
  while ((m = re.exec(svrl))) {
    const attr = (name) => m[1].match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? "";
    out.push({ id: attr("id"), flag: attr("flag") || "fatal", text: m[2].trim().replace(/\s+/g, " ") });
  }
  return out;
}

const sef = await ensureCompiledStylesheet();
const files = process.argv.slice(2).length
  ? process.argv.slice(2).map((f) => path.resolve(f))
  : fs.readdirSync(samplesDir).filter((f) => f.endsWith(".xml")).sort().map((f) => path.join(samplesDir, f));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "en16931-"));
let fatal = 0;
for (const file of files) {
  const out = path.join(tmp, `${path.basename(file)}.svrl`);
  execFileSync("npx", [...XSLT3, `-xsl:${sef}`, `-s:${file}`, `-o:${out}`], { stdio: ["ignore", "ignore", "inherit"] });
  const asserts = failedAsserts(fs.readFileSync(out, "utf8"));
  const errors = asserts.filter((a) => a.flag === "fatal");
  fatal += errors.length;
  console.log(`${errors.length ? "✗" : "✓"} ${path.relative(root, file)}${asserts.length ? "" : " — no findings"}`);
  for (const a of asserts) console.log(`    ${a.flag} ${a.id}: ${a.text}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nEN 16931 (${ARTEFACTS_VERSION}): ${files.length} file(s), ${fatal} fatal finding(s).`);
process.exit(fatal ? 1 : 0);
