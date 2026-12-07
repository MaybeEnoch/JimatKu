#!/usr/bin/env node
/**
 * End-to-end smoke test against a running JimatKu server.
 *
 *   node scripts/smoke.mjs            (or `npm run smoke` in server/)
 *   JIMATKU_URL=http://localhost:4100 node scripts/smoke.mjs
 *
 * WARNING: step 1 resets the server's data for ALL profiles (POST /api/dev/reset), so only run it against a throwaway server.
 *
 * Plain Node 18+ (global fetch, FormData, Blob); no dependencies. Exits non-zero with a
 * readable message on the first mismatch, and prints "SMOKE OK" when everything matches.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.JIMATKU_URL ?? "http://localhost:4000").replace(/\/+$/, "");
const PUBLIC = path.join(ROOT, "web", "public");
const manifest = JSON.parse(readFileSync(path.join(ROOT, "server/src/config/defaults/example-receipts.json"), "utf8"));
const demoDocs = JSON.parse(readFileSync(path.join(ROOT, "server/src/config/defaults/demo-documents.json"), "utf8"));

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

let failures = 0;
const rm = (sen) => (sen == null ? "-" : `RM${(sen / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message) {
  console.error(`\nSMOKE FAILED: ${message}`);
  process.exit(1);
}

/** Compare one value; collect every mismatch of a receipt before failing. */
function check(label, actual, expected, problems) {
  if (actual !== expected) problems.push(`  ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function api(method, url, body) {
  const init = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`${BASE}${url}`, init);
  } catch (e) {
    fail(`cannot reach ${BASE} (${e.cause?.code ?? e.message}). Start the server with \`npm run dev\` in server/.`);
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) fail(`${method} ${url} -> ${res.status} ${text.slice(0, 400)}`);
  return json;
}

function formWith(files) {
  const form = new FormData();
  for (const f of files) {
    const bytes = readFileSync(path.join(PUBLIC, f.url));
    const type = f.url.endsWith(".pdf") ? "application/pdf" : "image/png";
    form.append("files", new Blob([bytes], { type }), path.basename(f.url));
  }
  return form;
}

async function poll(what, fn, done, timeoutMs = 120_000) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (done(value)) return value;
    if (Date.now() - start > timeoutMs) fail(`timed out waiting for ${what}`);
    await sleep(500);
  }
}

/** Upload documents, read them (AI or offline fallback), return the finished job. */
async function readPolicy(kind, docs) {
  const up = await api("POST", `/api/policies/${kind}/documents`, formWith(docs));
  const documentIds = up.uploaded.map((d) => d.id);
  const { jobId } = await api("POST", `/api/policies/${kind}/extract`, { documentIds });
  const job = await poll(`${kind} extraction`, () => api("GET", `/api/policies/${kind}/extract/${jobId}`), (j) => j.status === "succeeded" || j.status === "failed");
  if (job.status !== "succeeded") fail(`${kind} extraction failed: ${JSON.stringify(job.error)}`);
  console.log(`  ${kind}: read ${docs.length} documents${job.usedFallback ? " (offline demo result)" : " with ILMU AI"}, ${job.result.conflicts.length} conflict(s)`);
  return job;
}

// ---------------------------------------------------------------------------
// steps
// ---------------------------------------------------------------------------

console.log(`JimatKu smoke test against ${BASE}`);
const status = await api("GET", "/api/ai/status");
console.log(`  ILMU AI: ${status.configured ? (status.reachable ? "connected" : "configured but unreachable") : "not configured"}; offline fallback ${status.fallbackEnabled ? "on" : "off"}`);

// 1. reset
await api("POST", "/api/dev/reset");
console.log("1. reset: ok");

// 2. company handbook
{
  const job = await readPolicy("company", demoDocs.company);
  const config = job.result.config;
  const optical = config.benefits.find((b) => b.id === "optical");
  if (optical?.annualLimitSen !== 40000) fail(`optical annualLimitSen should be 40000 (HR memo wins), got ${optical?.annualLimitSen}`);
  if (config.coordination !== "insurance_first") fail(`coordination should be insurance_first, got ${config.coordination}`);
  await api("POST", `/api/policies/company/versions/${job.result.draftVersionId}/activate`);
  console.log("2. handbook: optical RM400.00, insurance first, activated");
}

// 3. insurance policy
{
  const job = await readPolicy("insurance", demoDocs.insurance);
  const gp = job.result.config.benefits.find((b) => b.id === "opd_gp");
  if (gp?.limitSen !== 10000) fail(`OPD GP per-visit limit should be 10000, got ${gp?.limitSen}`);
  await api("POST", `/api/policies/insurance/versions/${job.result.draftVersionId}/activate`);
  console.log("3. insurance: OPD GP RM100.00 per visit, activated");
}

// 4. all 12 example receipts in one batch
const examples = manifest.receipts.filter((r) => r.url.startsWith("/examples/"));
if (examples.length !== 12) fail(`expected 12 example receipts in the manifest, found ${examples.length}`);
const batch = await api("POST", "/api/receipts/batch", formWith(examples));
const idByFile = new Map();
batch.items.forEach((item, i) => {
  if (!item.receiptId) fail(`${examples[i].fileName} was not accepted: ${JSON.stringify(item)}`);
  idByFile.set(examples[i].fileName, item.receiptId);
});
const finished = await poll(
  "receipt reading",
  () => api("GET", `/api/receipts/batches/${batch.batchId}`),
  (b) => b.items.every((i) => i.status !== "uploaded" && i.status !== "extracting"),
  300_000
);
const failed = finished.items.filter((i) => i.status === "failed");
if (failed.length) fail(`receipts failed to read: ${JSON.stringify(failed)}`);
console.log(`4. batch: ${finished.items.length} receipts read`);

// 5. the pharmacy receipt prints no patient: pick Aina
const profile = await api("GET", "/api/profile");
const aina = profile.members.find((m) => m.relationship === "self");
const pharmacyId = idByFile.get("10-pharmacy-supplements.png");
const patched = await api("PATCH", `/api/receipts/${pharmacyId}`, { patientMemberId: aina.id });
if (patched.status !== "ready") fail(`pharmacy receipt should be ready after picking the patient, got ${patched.status}`);
console.log("5. pharmacy receipt: patient set to Aina");

// 6. confirm all (processed in receipt-date order)
const confirmed = await api("POST", "/api/receipts/confirm-all", { receiptIds: [...idByFile.values()] });
const notOk = confirmed.results.filter((r) => !r.ok);
if (notOk.length) fail(`confirm-all errors: ${JSON.stringify(notOk)}`);
if (confirmed.results.length !== 12) fail(`confirm-all checked ${confirmed.results.length} receipts, expected 12`);
const resultById = new Map(confirmed.results.map((r) => [r.receiptId, r.result]));
console.log("6. confirm all: 12 checked");

// 7. every result against the manifest
const rows = [];
let reliefTotal = 0;
const problems = [];
for (const ex of examples) {
  const id = idByFile.get(ex.fileName);
  const r = resultById.get(id);
  // The bookstore receipt (08) runs after the laptop (07), which used up Flexi and the lifestyle relief.
  const exp = ex.expected.afterReceipt07
    ? { ...ex.expected, ...ex.expected.afterReceipt07, company: { ...ex.expected.company, ...ex.expected.afterReceipt07.company }, tax: { ...ex.expected.tax, ...ex.expected.afterReceipt07.tax } }
    : ex.expected;
  const mine = [];
  check("insurance status", r.channels.insurance.status, exp.insurance.status, mine);
  check("insurance pays", r.insurancePaysSen, exp.insurance.paidSen, mine);
  check("company status", r.channels.company.status, exp.company.status, mine);
  check("company pays", r.companyPaysSen, exp.company.paidSen, mine);
  if (exp.company.status === "claimable" && exp.company.deadline) check("company deadline", r.channels.company.deadline, exp.company.deadline, mine);
  check("you pay", r.outOfPocketSen, exp.outOfPocketSen, mine);
  check("tax status", r.channels.tax.status, exp.tax.status, mine);
  check("tax relief", r.reliefSen, exp.tax.reliefSen, mine);
  if (exp.tax.estTaxSavedSen != null) check("est. tax saved", r.estTaxSavedSen, exp.tax.estTaxSavedSen, mine);
  if (mine.length) problems.push(`${ex.fileName} (receipt #${id}):`, ...mine);
  reliefTotal += r.reliefSen;
  rows.push([ex.fileName.slice(0, 2), ex.title, r.insurancePaysSen, r.companyPaysSen, r.outOfPocketSen, r.reliefSen, r.estTaxSavedSen]);
}
if (problems.length) {
  failures += problems.length;
  fail(`results differ from server/src/config/defaults/example-receipts.json:\n${problems.join("\n")}`);
}
console.log("7. all 12 results match the expected numbers");

// 8. summary
const summary = await api("GET", "/api/summary?year=2026");
if (summary.reliefSen !== reliefTotal) fail(`summary reliefSen ${summary.reliefSen} != sum of receipts ${reliefTotal}`);
if (summary.receivedSen !== 0) fail(`summary receivedSen should be 0 before any claim is paid, got ${summary.receivedSen}`);
if (summary.needsReviewCount !== 0) fail(`summary needsReviewCount should be 0, got ${summary.needsReviewCount}`);
console.log(`8. summary: relief ${rm(summary.reliefSen)}, nothing received yet, nothing to review`);

// 9. pay receipt 01's company claim
const dentalId = idByFile.get("01-dental-aina-rm480.png");
const claims = await api("GET", "/api/claims?channel=company");
const dentalClaim = claims.find((c) => c.receiptId === dentalId);
if (!dentalClaim) fail("no company claim for the dental receipt");
await api("PATCH", `/api/claims/${dentalClaim.id}`, { status: "submitted" });
await api("PATCH", `/api/claims/${dentalClaim.id}`, { status: "paid" });
const after = await api("GET", "/api/summary?year=2026");
if (after.receivedSen !== 30000) fail(`receivedSen should be 30000 after paying the dental claim, got ${after.receivedSen}`);
console.log("9. dental company claim submitted and paid: received RM300.00");

// 10. table
console.log("");
const head = ["#", "Receipt", "Insurance", "Company", "You pay", "Tax relief", "Est. saved"];
const table = [head, ...rows.map(([n, title, ...money]) => [n, title.length > 44 ? `${title.slice(0, 43)}…` : title, ...money.map(rm)])];
const widths = head.map((_, c) => Math.max(...table.map((row) => String(row[c]).length)));
for (const [i, row] of table.entries()) {
  console.log(row.map((cell, c) => (c >= 2 ? String(cell).padStart(widths[c]) : String(cell).padEnd(widths[c]))).join("  "));
  if (i === 0) console.log(widths.map((w) => "-".repeat(w)).join("  "));
}
console.log("");
console.log(failures === 0 ? "SMOKE OK" : `SMOKE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
