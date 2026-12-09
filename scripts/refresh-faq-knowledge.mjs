// scripts/refresh-faq-knowledge.mjs
// Rebuilds lib/assistant/knowledge/digitalconto-faq.json from the owner's own FAQ pages
// (https://digitalconto.hu/faq/ and https://digitalconto.hu/hu/gyik/).
//
// MANUAL ONLY. Not part of CI, cron, build or runtime. Run it by hand:
//   node scripts/refresh-faq-knowledge.mjs            (fetches the two pages)
//   node scripts/refresh-faq-knowledge.mjs --from-dir <dir with en.html and hu.html>
//   node scripts/refresh-faq-knowledge.mjs --dry-run  (prints the diff, writes nothing)
//
// REVIEW: the assistant repeats what this file says about thresholds and deadlines (tax
// content). The owner reviews the git diff before it is committed, quarterly (or when the
// FAQ is edited). A refresh commit must never be auto-merged.
//
// Safety: fetches exactly the two URLs in FAQ_PAGE_URLS, follows no links, refuses redirects
// to another host, sends a generic user agent and no user data. Any gate failure exits
// non-zero and writes nothing. Needs Node >= 22.18 (imports the .ts parser directly).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FAQ_PAGE_URLS, parseFaqHtml } from "../lib/assistant/knowledge/parse-faq.ts";
import { SECTION_META, exclusionReason } from "../lib/assistant/knowledge/sections.ts";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "../lib/assistant/knowledge/digitalconto-faq.json");
const MIN_ENTRIES_PER_LANG = 90;
const MAX_ANSWER_CHARS = 6000;
const ALLOWED_HOST = "digitalconto.hu";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const fromDir = args.includes("--from-dir") ? args[args.indexOf("--from-dir") + 1] : null;

async function fetchPage(url) {
  const res = await fetch(url, { redirect: "manual", headers: { "user-agent": "InvoHub-FAQ-refresh/1.0" } });
  if (res.status >= 300 && res.status < 400) {
    const target = new URL(res.headers.get("location") ?? "", url);
    if (target.hostname !== ALLOWED_HOST) throw new Error(`Redirect to another host aborted: ${target.hostname}`);
    return fetchPage(target.href);
  }
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

function fail(message) {
  console.error(`FAQ refresh aborted: ${message}`);
  process.exit(1);
}

const fetchedAt = new Date().toISOString();
const entries = [];
let modified = null;
for (const lang of ["en", "hu"]) {
  const html = fromDir ? readFileSync(join(fromDir, `${lang}.html`), "utf8") : await fetchPage(FAQ_PAGE_URLS[lang]);
  modified ??= /"dateModified":"([^"]+)"/.exec(html)?.[1] ?? null;
  entries.push(...parseFaqHtml(html, lang, fetchedAt));
}

// Gates
const byLang = { en: entries.filter((e) => e.lang === "en"), hu: entries.filter((e) => e.lang === "hu") };
for (const lang of ["en", "hu"]) if (byLang[lang].length < MIN_ENTRIES_PER_LANG) fail(`only ${byLang[lang].length} ${lang} entries (minimum ${MIN_ENTRIES_PER_LANG})`);
const ids = (list) => new Set(list.map((e) => e.id));
const enIds = ids(byLang.en);
const huIds = ids(byLang.hu);
for (const id of enIds) if (!huIds.has(id)) fail(`${id} exists in en only`);
for (const id of huIds) if (!enIds.has(id)) fail(`${id} exists in hu only`);
for (const e of entries) {
  if (!e.question || !e.answer) fail(`${e.id} (${e.lang}) has an empty question or answer`);
  if (e.answer.length > MAX_ANSWER_CHARS) fail(`${e.id} (${e.lang}) answer is longer than ${MAX_ANSWER_CHARS} characters`);
  if (!SECTION_META[e.section.id]) fail(`section "${e.section.id}" is not known to sections.ts: classify it there first`);
}

const out = entries.map((e) => {
  const reason = exclusionReason(e);
  return { ...e, excluded: reason !== null, ...(reason ? { excluded_reason: reason } : {}) };
});
const hash = `sha256:${createHash("sha256").update(JSON.stringify(out.map(({ fetched_at, ...rest }) => rest))).digest("hex")}`;
const file = {
  schema_version: 1,
  source: "DigitalConto GYIK / FAQ",
  fetched_at: fetchedAt,
  source_modified_at: modified,
  content_hash: hash,
  entries: out,
};

// Diff summary against the committed file.
if (existsSync(OUT)) {
  const prev = JSON.parse(readFileSync(OUT, "utf8"));
  const key = (e) => `${e.id}@${e.lang}`;
  const before = new Map(prev.entries.map((e) => [key(e), JSON.stringify([e.question, e.answer, e.excluded])]));
  const after = new Map(out.map((e) => [key(e), JSON.stringify([e.question, e.answer, e.excluded])]));
  const added = [...after.keys()].filter((k) => !before.has(k));
  const removed = [...before.keys()].filter((k) => !after.has(k));
  const changed = [...after.keys()].filter((k) => before.has(k) && before.get(k) !== after.get(k));
  console.log(`Diff: ${added.length} added, ${removed.length} removed, ${changed.length} changed.`);
  for (const [label, list] of [["added", added], ["removed", removed], ["changed", changed]]) for (const k of list) console.log(`  ${label}: ${k}`);
}

console.log(`${out.length} entries (${byLang.en.length} per language), ${out.filter((e) => e.excluded).length} excluded.`);
if (dryRun) process.exit(0);
writeFileSync(OUT, `${JSON.stringify(file, null, 2)}\n`);
console.log(`Wrote ${OUT}. Review the diff before committing.`);
