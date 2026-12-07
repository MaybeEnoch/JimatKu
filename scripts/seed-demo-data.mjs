/**
 * Populate the running JimatKu server with a rich demo dataset:
 * - 12 example receipts (with files) uploaded in two batches, checked,
 *   with claims walked through paid/submitted/pending
 * - ~25 hand-added entries across the family, categories and the year
 *   (checked: relief confirmed) — note: company claims on fileless
 *   entries cannot be "submitted" (no receipt for HR), so those stay pending
 * - 3 hand-added entries left unconfirmed as "possible" relief for the radar
 * - of those entries, the everyday clinic visits and fees up to September have a small sample
 *   PDF and were claimed and paid at the time
 * - accounts and everyday transactions from 1 January 2025 until today
 *
 * It fills the Demo profile: it creates the Demo profile if needed, resets it to its
 * starting state and fills it. Other profiles are never touched.
 *
 * Usage: node scripts/seed-demo-data.mjs [base] [profileId]   (default http://localhost:4000)
 * With a profileId it fills that freshly created Demo profile as it is (the server does this
 * itself when a Demo profile is created or reset); without one it resets the Demo first.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const BASE = process.argv[2] ?? "http://localhost:4000";
// Set in main(): the Demo profile this run fills, sent on every request.
let PROFILE_ID = 0;
const asProfile = () => ({ "X-Profile-Id": String(PROFILE_ID) });
// The entries below name family members by position (1 Aina, 2 Hakim, 3 Danish, 4 Farah, 5 Rohani);
// main() maps them to the Demo profile's real member ids.
let MEMBER = {};
const root = fileURLToPath(new URL("..", import.meta.url));
// Source checkout: web/public; the Docker image only has the built web/dist.
const exampleDir = [join(root, "web", "public", "examples", "receipts"), join(root, "web", "dist", "examples", "receipts")].find((d) => existsSync(d)) ?? join(root, "web", "public", "examples", "receipts");
const file = (name) => join(exampleDir, name);

// (memberId, date, merchant, expenseType, RM, note)
const entries = [
  [1, "2026-01-12", "Klinik Kesihatan Ampang", "gp_consultation", 60, "flu + fever"],
  [1, "2026-01-28", "Taming Sari Dental Clinic", "dental_routine", 180, "scaling"],
  [1, "2026-02-05", "Vision Point Optometry", "eye_exam", 90, "annual eye test"],
  [1, "2026-02-14", "Farmasi Sehat", "prescribed_medication", 45, "antibiotics"],
  [3, "2026-02-20", "Klinik Kanak-Kanak Ceria", "gp_consultation", 55, "Danish fever"],
  [1, "2026-03-03", "Gerak Fitness Studio", "sports_membership", 120, "Q1 gym"],
  [5, "2026-03-15", "Makmal Diagnostik Sihat", "health_screening", 250, "Rohani full screening"],
  [1, "2026-03-22", "Taming Sari Dental Clinic", "dental_routine", 220, "fillings x2"],
  [2, "2026-04-02", "Klinik Pakar Jantung", "specialist_consultation", 250, "Hakim cardiology review"],
  [4, "2026-04-10", "Tadika Bintang Kecil", "childcare_fee", 450, "Farah March-April"],
  [1, "2026-04-18", "Kedai Buku Lilian", "book", 132, "work books"],
  [1, "2026-05-05", "Klinik Pakar Kulit Derma", "specialist_consultation", 200, "eczema review"],
  [3, "2026-05-16", "Klinik Kanak-Kanak Ceria", "vaccination", 180, "Danish booster"],
  [1, "2026-05-24", "Teknonet Electronics", "computer_device", 1850, "laptop for work"],
  [1, "2026-06-01", "Makmal Diagnostik Sihat", "lab_test", 180, "blood panel"],
  [5, "2026-06-09", "Klinik Rohani Rawat", "gp_consultation", 70, "mother follow-up"],
  [2, "2026-06-20", "Vision Point Optometry", "spectacle_frame", 380, "Hakim new glasses"],
  [1, "2026-07-03", "Taman Hijauan Lurah", "tourist_attraction_entry", 150, "family day out"],
  [4, "2026-07-15", "Klinik Kanak-Kanak Ceria", "gp_consultation", 50, "Farah cough"],
  [1, "2026-07-25", "Taming Sari Dental Clinic", "dental_routine", 160, "polish + check"],
  [1, "2026-08-04", "Pusat Kesihatan Mental Tenang", "mental_health_consult", 220, "therapy session"],
  [3, "2026-08-18", "Pergigian Kanak Seri", "dental_routine", 140, "Danish check-up"],
  [1, "2026-08-28", "Farmasi Vitaliti", "supplement", 95, "vitamins (not claimable)"],
  [2, "2026-09-06", "Klinik Kesihatan Ampang", "gp_consultation", 55, "Hakim flu"],
  [1, "2026-09-14", "Gerak Fitness Studio", "sports_attire", 280, "running shoes"],
  [5, "2026-09-25", "Rumah Penjagaan Warga Emas", "medical_consumable", 320, "care supplies"],
  [1, "2026-10-02", "Tadika Bintang Kecil", "childcare_fee", 450, "Farah Sep-Oct"],
  [4, "2026-10-12", "Pergigian Kanak Seri", "dental_routine", 130, "Farah fluoride"],
  [1, "2026-10-20", "Vision Point Optometry", "contact_lenses", 220, "monthly lenses"],
  [1, "2026-11-01", "Klinik Pakar Saraf", "specialist_consultation", 300, "migraine consult"],
];

// Hand-added entries with NO receipt — stay "possible" for the relief radar.
const possibleEntries = [
  [1, "2026-11-22", "Klinik Kanak-Kanak Demo", "vaccination", 250, "possible: flu shot, receipt misplaced"],
  [5, "2026-12-02", "Klinik Rohani Rawat", "gp_consultation", 80, "possible: cash visit, e-receipt pending"],
  [1, "2026-12-03", "Farmasi Sehat", "prescribed_medication", 60, "possible: paid by e-wallet"],
];

// Entries claimed when they happened. Dental and optical stay out: the example receipts use those limits.
const CLAIMED_TYPES = ["gp_consultation", "specialist_consultation", "mental_health_consult", "prescribed_medication", "vaccination", "childcare_fee"];
const wasClaimed = ([, date, , expenseType]) => date < "2026-10-01" && CLAIMED_TYPES.includes(expenseType);

// Last year, before the benefit rules in the app start: kept as plain spending and refunds.
// (date, merchant, RM, category, RM paid back by Acme)
const lastYear = [
  ["2025-01-16", "Klinik Kesihatan Ampang", 65, "medical", 60],
  ["2025-02-11", "Gerak Fitness Studio, 3 months", 360, "entertainment", 180],
  ["2025-03-06", "Klinik Kanak-Kanak Ceria", 60, "medical", 60],
  ["2025-04-17", "Taming Sari Dental Clinic", 190, "medical", 190],
  ["2025-05-08", "Klinik Pakar Kulit Derma", 220, "medical", 176],
  ["2025-06-12", "Makmal Diagnostik Sihat, screening", 420, "medical", 420],
  ["2025-07-15", "Pergigian Kanak Seri", 110, "medical", 110],
  ["2025-08-05", "Klinik Seri Murni, flu vaccine", 120, "medical", 120],
  ["2025-08-21", "Pusat Kesihatan Mental Tenang", 200, "medical", 160],
  ["2025-09-18", "Klinik Kesihatan Ampang", 70, "medical", 60],
  ["2025-10-03", "Klinik Kanak-Kanak Ceria", 55, "medical", 55],
  ["2025-11-13", "Akademi Kemahiran Digital, course", 650, "education", 325],
  ["2025-12-09", "Klinik Pakar Saraf", 240, "medical", 192],
];

const EXAMPLES = [
  "01-dental-aina-rm480.png",
  "02-gp-clinic-danish-fever.png",
  "03-optical-aina-spectacles.png",
  "04-health-screening-mother.png",
  "05-hpv-vaccine-aina.png",
  "06-gym-membership-aina.png",
  "07-laptop-aina.png",
  "08-bookstore-family.png",
  "09-kindergarten-farah.png",
  "10-pharmacy-supplements.png",
  "11-wildlife-park-family.png",
  "12-hospital-bill-danish-tonsillectomy.pdf",
];

/** `asOf` makes the server treat that day as today (Demo profile only), so old claims meet their deadlines. */
async function j(method, path, body, asOf) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(PROFILE_ID ? asProfile() : {}), ...(asOf ? { "X-Demo-Today": asOf } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 200)}`);
  return data;
}

async function uploadExamples() {
  const receiptIds = [];
  for (let i = 0; i < EXAMPLES.length; i += 6) {
    const group = EXAMPLES.slice(i, i + 6);
    const form = new FormData();
    form.append("savedReadings", "1"); // Same result every time, at once, without using ILMU AI.
    for (const name of group) {
      const bytes = await (await import("node:fs/promises")).readFile(file(name));
      form.append("files", new Blob([bytes]), name);
    }
    const res = await fetch(`${BASE}/api/receipts/batch`, { method: "POST", headers: asProfile(), body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(`batch upload failed: ${JSON.stringify(data).slice(0, 200)}`);
    for (const item of data.items) if (item.receiptId) receiptIds.push(item.receiptId);
  }
  console.log(`uploaded ${receiptIds.length} example receipts with files.`);

  // Wait for extraction (saved readings are instant; AI, if DEMO_FALLBACK is off, takes longer).
  const deadline = Date.now() + 120_000;
  for (const id of receiptIds) {
    for (;;) {
      const r = await j("GET", `/api/receipts/${id}`);
      if (r.status !== "uploaded" && r.status !== "extracting") break;
      if (Date.now() > deadline) throw new Error(`extraction timeout for receipt ${id}`);
      await new Promise((s) => setTimeout(s, 2000));
    }
  }
  console.log("all extractions settled.");

  // Fix review issues (patient assignment etc.) then confirm each.
  let confirmed = 0;
  for (const id of receiptIds) {
    const r = await j("GET", `/api/receipts/${id}`);
    try {
      await j("POST", `/api/receipts/${id}/confirm`, {});
      confirmed++;
    } catch {
      // needs review: acknowledge warnings and retry
      await j("PATCH", `/api/receipts/${id}`, { acknowledgeWarnings: true, patientMemberId: r.patientMemberId ?? MEMBER[1] });
      try {
        await j("POST", `/api/receipts/${id}/confirm`, {});
        confirmed++;
      } catch (e) {
        console.log(`  (receipt ${id} left unconfirmed: ${e.message.slice(0, 120)})`);
      }
    }
  }
  console.log(`confirmed ${confirmed}/${receiptIds.length} example receipts.`);
  return receiptIds;
}

/** A one-page PDF with a few lines of text, clearly marked as a sample. */
function samplePdf(lines) {
  const esc = (t) => t.replace(/[\\()]/g, "\\$&");
  const text = `BT /F1 14 Tf 40 360 Td 22 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 420] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

const plusDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Give an entry its receipt, check it and claim it a few days after the visit; it is paid two weeks later. */
async function claimAtTheTime(id, [, date, merchant, , rm, note]) {
  const added = plusDays(date, 3);
  const form = new FormData();
  form.append("file", new Blob([samplePdf([merchant, "SAMPLE RECEIPT (demo data)", "", `Date: ${date}`, note, `Total: RM ${rm}.00`])]), `receipt-${date}.pdf`);
  const res = await fetch(`${BASE}/api/receipts/${id}/attach`, { method: "POST", headers: asProfile(), body: form });
  if (!res.ok) throw new Error(`attach failed: ${(await res.text()).slice(0, 200)}`);
  await j("POST", `/api/receipts/${id}/confirm`, {}, added);
  for (const c of await j("GET", "/api/claims?status=pending")) {
    if (c.receiptId !== id) continue;
    await j("PATCH", `/api/claims/${c.id}`, { status: "submitted" }, added);
    await j("PATCH", `/api/claims/${c.id}`, { status: "paid" }, plusDays(date, 17));
  }
}

async function main() {
  if (process.argv[3]) {
    PROFILE_ID = Number(process.argv[3]);
  } else {
    const demo = await j("POST", "/api/profiles/demo");
    const reset = await j("POST", `/api/profiles/${demo.profile.id}/reset?fill=0`);
    PROFILE_ID = reset.profile.id;
  }
  const { members } = await j("GET", "/api/profile");
  const byName = (name) => members.find((m) => m.name.startsWith(name))?.id;
  MEMBER = { 1: byName("Aina"), 2: byName("Hakim"), 3: byName("Danish"), 4: byName("Farah"), 5: byName("Rohani") };
  console.log(`Demo profile ${PROFILE_ID} reset.`);

  // Accounts first: reading the receipts can take a while, and Home should not look empty meanwhile.
  const accounts = await seedLedger();

  // 1. Example receipts (with files) — these can have submitted/paid claims.
  const exampleIds = await uploadExamples();

  // 2. Hand-added entries across the year.
  const created = [];
  const claimed = [];
  for (const [memberId, date, merchant, expenseType, rm, note] of entries) {
    const amountSen = rm * 100;
    const r = await j("POST", "/api/receipts/manual", {
      date,
      merchantName: merchant,
      totalSen: amountSen,
      patientMemberId: MEMBER[memberId],
      lineItems: [{ description: note, quantity: 1, unitPriceSen: amountSen, amountSen, expenseType }],
    });
    if (wasClaimed([memberId, date, merchant, expenseType])) claimed.push([r.id, [memberId, date, merchant, expenseType, rm, note]]);
    else created.push({ id: r.id, date });
    process.stdout.write(`\rcreated ${created.length + claimed.length}/${entries.length}`);
  }
  console.log();

  // 3. Possible entries: created but NOT checked — relief stays possible.
  for (const [memberId, date, merchant, expenseType, rm, note] of possibleEntries) {
    const amountSen = rm * 100;
    await j("POST", "/api/receipts/manual", {
      date,
      merchantName: merchant,
      totalSen: amountSen,
      patientMemberId: MEMBER[memberId],
      lineItems: [{ description: note, quantity: 1, unitPriceSen: amountSen, amountSen, expenseType }],
    });
  }
  console.log(`created ${possibleEntries.length} possible entries (no receipt, unconfirmed).`);

  // 4. Confirm all hand-added entries (runs the waterfall).
  const res = await j("POST", "/api/receipts/confirm-all", { receiptIds: created.map((c) => c.id) });
  const okCount = (res.results ?? []).filter((r) => r.ok).length;
  console.log(`confirmed ${okCount}/${created.length} hand-added entries.`);

  // 5. Walk example receipts' claims through statuses: oldest -> paid, mid -> submitted.
  const claims = await j("GET", "/api/claims");
  const withFile = new Set(exampleIds);
  const claimable = claims.filter((c) => c.status === "pending" && withFile.has(c.receiptId));
  claimable.sort((a, b) => (a.receiptDate ?? "").localeCompare(b.receiptDate ?? ""));
  let paid = 0, submitted = 0;
  for (let i = 0; i < claimable.length; i++) {
    const c = claimable[i];
    const target = i < Math.floor(claimable.length / 3) ? "paid" : i < Math.floor((2 * claimable.length) / 3) ? "submitted" : "pending";
    if (target === "pending") continue;
    await j("PATCH", `/api/claims/${c.id}`, { status: "submitted" });
    submitted++;
    if (target === "paid") {
      await j("PATCH", `/api/claims/${c.id}`, { status: "paid" });
      paid++;
    }
  }
  console.log(`claims (with files): ${paid} paid, ${submitted - paid} submitted, rest pending.`);

  // 6. Relief records: planned -> kept -> (some) filed.
  const reliefs = await j("GET", "/api/tax-relief?ya=2026");
  let kept = 0, filed = 0;
  for (const r of reliefs) {
    if (r.status !== "planned") continue;
    try {
      await j("PATCH", `/api/tax-relief/${r.id}`, { status: "kept" });
    } catch (e) {
      // Hand-added entries have no receipt file, and the server only lets relief be kept or filed with one.
      if (String(e.message).includes("receipt_required")) continue;
      throw e;
    }
    kept++;
    if (kept <= 4) {
      await j("PATCH", `/api/tax-relief/${r.id}`, { status: "filed" });
      filed++;
    }
  }
  console.log(`relief records: ${filed} filed, ${kept - filed} kept, rest planned.`);

  for (const [id, entry] of claimed) await claimAtTheTime(id, entry);
  console.log(`claimed and paid during the year: ${claimed.length} entries.`);
  await payReceipts(accounts);

  // The first two steps of the tax journey are done.
  for (const step of [2, 3]) await j("POST", "/api/progress", { step });

  const summary = await j("GET", "/api/summary?year=2026");
  const rm2 = (sen) => `RM${(sen / 100).toFixed(2)}`;
  console.log("\nSummary:");
  console.log(`  receipts: ${summary.receiptsCount}`);
  console.log(`  total spent: ${rm2(summary.totalSpentSen)}`);
  console.log(`  insurance pays: ${rm2(summary.insurancePaysSen)}`);
  console.log(`  company pays: ${rm2(summary.companyPaysSen)}`);
  console.log(`  received: ${rm2(summary.receivedSen)}`);
  console.log(`  relief (confirmed): ${rm2(summary.reliefSen)}`);
  console.log(`  relief (possible): ${rm2(summary.possibleReliefSen)}`);
  console.log(`  est. tax saved: ${rm2(summary.estTaxSavedSen)}`);
  console.log(`  missing receipts: ${summary.missingReceiptsCount}`);
}

// ---------------------------------------------------------------------------
// Accounts, everyday transactions and goals (the Home / Accounts / Dashboard tabs).
// Dates are relative to today so the demo always looks current; amounts are fixed.
// ---------------------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const LEDGER_START = "2025-01-01";
// What each account holds today; its opening balance is worked out from this.
const BALANCE_TODAY = { cash: 14000, maybank: 1291350, cimb: 1480000, asnb: 1340000, tng: 6420, debit: 218000, loan: -1324000, wise: 58500 };

const SPEND_CATEGORY = { childcare_fee: "family", book: "education", skills_course: "education", computer_device: "shopping", sports_membership: "entertainment", sports_attire: "shopping", tourist_attraction_entry: "entertainment" };

async function seedLedger() {
  const post = (path, body) => j("POST", path, body);
  await j("PUT", "/api/currencies/USD", { rateToBase: 4.45 });

  const { accounts: existing } = await j("GET", "/api/accounts");
  const cash = existing.find((a) => a.type === "cash");
  const mk = (body) => post("/api/accounts", body);
  const maybank = await mk({ name: "Maybank Current", type: "bank", openingSen: 0, color: "#facc15" });
  const cimb = await mk({ name: "CIMB Savings", type: "savings", openingSen: 0 });
  const asnb = await mk({ name: "ASNB Amanah Saham", type: "investment", openingSen: 0 });
  const tng = await mk({ name: "Touch 'n Go eWallet", type: "prepaid", openingSen: 0 });
  const visa = await mk({ name: "Maybank Visa", type: "card", cardKind: "credit", openingSen: 0, creditLimitSen: 800000 });
  const debit = await mk({ name: "CIMB Debit", type: "card", cardKind: "debit", openingSen: 0 });
  const loan = await mk({ name: "Car loan", type: "outstanding", openingSen: 0, note: "Hire purchase, 9 years" });
  const wise = await mk({ name: "Wise USD", type: "bank", currency: "USD", openingSen: 0 });
  const accounts = { cash, maybank, cimb, asnb, tng, visa, debit, loan, wise };

  const group = async (name) => (await post("/api/groups", { name })).id;
  const penang = await group("Penang trip 2025");
  const raya = await group("Hari Raya 2026");
  const langkawi = await group("Langkawi trip");
  const today = isoDay(new Date());

  let seed = 7;
  const rnd = (n) => {
    seed = (seed * 9301 + 49297) % 233280;
    return Math.floor((seed / 233280) * n);
  };
  const tx = [];
  let cardDue = 0; // card spending since the last card payment
  const add = (date, type, amountRM, account, o = {}) => {
    if (date < LEDGER_START || date > today) return;
    if (account === visa && type === "expense") cardDue += amountRM;
    tx.push({ type, date, amountSen: Math.round(amountRM * 100), accountId: account.id, ...o });
  };
  const spend = (date, rm, account, categoryKey, note, groupId) => add(date, "expense", rm, account, { categoryKey, note, ...(groupId ? { groupId } : {}) });
  const earn = (date, rm, categoryKey, note) => add(date, "income", rm, maybank, { categoryKey, note });
  const move = (date, rm, from, to, note, o = {}) => add(date, "transfer", rm, from, { toAccountId: to.id, note, ...o });

  // One-off events, by date.
  const events = {
    "2025-01-24": (d) => spend(d, 268, visa, "shopping", "School uniforms and shoes"),
    "2025-03-12": (d) => spend(d, 1380, maybank, "transport", "Car insurance and road tax"),
    "2025-03-25": (d) => spend(d, 640, visa, "shopping", "Baju Raya for the family"),
    "2025-03-29": (d) => spend(d, 500, maybank, "family", "Duit Raya"),
    "2025-05-10": (d) => spend(d, 365, visa, "transport", "Car service"),
    "2025-06-06": (d) => spend(d, 520, visa, "travel", "Hotel in George Town, 2 nights", penang),
    "2025-06-07": (d) => (spend(d, 118, debit, "food", "Char kway teow and cendol", penang), spend(d, 60, cash, "travel", "Penang Hill tickets", penang)),
    "2025-06-08": (d) => spend(d, 96, visa, "transport", "Petrol and tolls home", penang),
    "2025-09-16": (d) => spend(d, 899, visa, "shopping", "Washing machine"),
    "2025-11-15": (d) => spend(d, 390, visa, "transport", "Car service"),
    "2025-12-19": (d) => earn(d, 5000, "bonus", "Year-end bonus, Acme Sdn Bhd"),
    "2025-12-27": (d) => spend(d, 412, visa, "education", "School fees and books"),
    "2026-01-12": (d) => earn(d, 486, "investment_income", "ASNB dividend"),
    "2026-03-10": (d) => spend(d, 1420, maybank, "transport", "Car insurance and road tax"),
    "2026-03-14": (d) => spend(d, 720, visa, "shopping", "Baju Raya for the family", raya),
    "2026-03-18": (d) => spend(d, 345, debit, "groceries", "Raya cooking and kuih", raya),
    "2026-03-20": (d) => spend(d, 600, maybank, "family", "Duit Raya", raya),
    "2026-05-16": (d) => spend(d, 410, visa, "transport", "Car service"),
    "2026-08-29": (d) => spend(d, 620, visa, "travel", "Flights to Langkawi", langkawi),
    "2026-10-23": (d) => spend(d, 540, visa, "travel", "Hotel in Langkawi, 2 nights", langkawi),
    "2026-10-24": (d) => (spend(d, 96, debit, "food", "Seafood dinner", langkawi), spend(d, 38, cash, "transport", "Taxi", langkawi)),
    "2026-11-07": (d) => move(d, 100, maybank, wise, "To Wise", { toAmountSen: 2250 }),
  };

  for (let date = LEDGER_START; date <= today; date = plusDays(date, 1)) {
    const dom = Number(date.slice(8));
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    if (dom === 3) spend(date, 189, maybank, "telco_internet", "Unifi + mobile");
    if (dom === 4) spend(date, 400, maybank, "family", "Allowance for Mak");
    if (dom === 5) spend(date, 146 + rnd(40), maybank, "utilities", "TNB and water");
    if (dom === 6) spend(date, 280, maybank, "education", "Danish tuition and school bus");
    if (dom === 8) spend(date, 235, maybank, "other", "Family takaful");
    if (dom === 12) move(date, 780, maybank, loan, "Car loan instalment");
    if (dom === 15) move(date, 200, cimb, asnb, "ASNB top-up");
    if (dom === 27) move(date, 1200, maybank, cimb, "Monthly saving");
    if (dom === 2) move(date, 1150, maybank, debit, "Groceries and clinic money");
    if (dom === 9 || dom === 23) spend(date, 85 + rnd(40), visa, "transport", "Petrol, Petronas");
    if (dow === 0) move(date, 75, maybank, tng, "Top up eWallet");
    if (dow === 6) spend(date, 120 + rnd(90), debit, "groceries", "Weekly groceries, Jaya Grocer");
    if (dow >= 1 && dow <= 5) {
      spend(date, 8 + rnd(10), tng, "food", ["Nasi lemak", "Mee goreng", "Kopi + roti", "Chicken rice", "Lunch at mamak"][rnd(5)]);
      if (rnd(3) === 0) spend(date, 4 + rnd(9), tng, "transport", ["Parking", "Toll", "LRT top-up"][rnd(3)]);
    }
    if (dow === 0 && rnd(2) === 0) spend(date, 55 + rnd(90), visa, "food", "Family dinner");
    if (rnd(16) === 0) spend(date, 40 + rnd(160), visa, "shopping", ["Shopee order", "Uniqlo", "Watsons", "Daiso"][rnd(4)]);
    if (rnd(24) === 0) spend(date, 28 + rnd(60), visa, "entertainment", ["Cinema", "Bowling", "Zoo day out"][rnd(3)]);
    if (rnd(30) === 0) earn(date, 80 + rnd(300), "freelance", "Side project");
    events[date]?.(date);
    for (const [day, merchant, rm, category, back] of lastYear) {
      if (day === date) spend(date, rm, debit, category, merchant);
      if (plusDays(day, 17) === date) earn(date, back, "refund", `Acme claim, ${merchant}`);
    }
    // The card is paid in full every month, with the Netflix and phone instalments it carries.
    if (dom === 28) {
      const netflix = 54.9;
      const phone = date >= "2026-09-08" ? 200 : 0;
      move(date, cardDue + netflix + phone, maybank, visa, "Card payment");
      cardDue = 0;
    }
  }

  // Salary, rent and a subscription repeat on their own; a phone is paid in instalments.
  const rule = (type, rm, account, categoryKey, note, startDate, endDate) =>
    post("/api/recurring", { type, amountSen: Math.round(rm * 100), accountId: account.id, categoryKey, note, frequency: "monthly", startDate, ...(endDate ? { endDate } : {}) });
  await rule("income", 7100, maybank, "salary", "Salary, Acme Sdn Bhd (2025)", "2025-01-01", "2025-12-31");
  await rule("income", 7480, maybank, "salary", "Salary, Acme Sdn Bhd", "2026-01-01");
  await rule("expense", 1900, maybank, "housing", "Rent", "2025-01-02");
  await rule("expense", 54.9, visa, "entertainment", "Netflix", "2025-01-15");
  await post("/api/instalments", { name: "New phone", totalSen: 240000, months: 12, startDate: "2026-09-08", accountId: visa.id, categoryKey: "shopping" });
  for (const [category, limit] of [["food", 60000], ["groceries", 80000], ["shopping", 30000], ["entertainment", 15000]]) {
    await post("/api/budgets", { category, limitSen: limit });
  }

  for (const body of tx) await post("/api/transactions", body);
  console.log(`ledger: 9 accounts, ${tx.length} transactions since ${LEDGER_START}, 3 groups, 4 recurring rules, 1 instalment plan, 4 budgets.`);
  await settleBalances(accounts);

  const now = new Date();
  const goal = async (name, targetRM, savedRM, account, months) => {
    const { goal } = await post("/api/goals", { name, targetSen: targetRM * 100, accountId: account.id, targetDate: isoDay(new Date(now.getFullYear(), now.getMonth() + months, 1)) });
    if (savedRM) await post(`/api/goals/${goal.id}/contribute`, { amountSen: savedRM * 100 });
  };
  await goal("Emergency fund", 20000, 6000, cimb, 14);
  await goal("Umrah", 15000, 2500, cimb, 20);
  await goal("New laptop", 4500, 900, maybank, 6);
  console.log("goals: 3 created.");
  return accounts;
}

/** Set opening balances so that today's balances are the ones in BALANCE_TODAY. */
async function settleBalances(accounts) {
  const { accounts: now } = await j("GET", "/api/accounts");
  for (const [key, want] of Object.entries(BALANCE_TODAY)) {
    const a = now.find((x) => x.id === accounts[key].id);
    const openingSen = a.openingSen + want - a.balanceSen;
    if (openingSen !== a.openingSen) await j("PATCH", `/api/accounts/${a.id}`, { openingSen });
  }
}

/** Pay each checked receipt from an account, and bank the claims that were paid. The unchecked ones stay unassigned. */
async function payReceipts(accounts) {
  const { receipts } = await j("GET", "/api/receipts?status=checked");
  for (const r of receipts) {
    const paidFrom = r.totalSen >= 50000 ? accounts.cimb : accounts.debit;
    const t = await j("POST", "/api/transactions/from-receipt", { receiptId: r.id, accountId: paidFrom.id });
    const detail = await j("GET", `/api/receipts/${r.id}`);
    await j("PATCH", `/api/transactions/${t.id}`, { categoryKey: SPEND_CATEGORY[detail.lineItems[0]?.expenseType] ?? "medical" });
  }
  const today = isoDay(new Date());
  for (const c of await j("GET", "/api/claims?status=paid")) {
    const day = plusDays(c.receiptDate, 17);
    await j("POST", "/api/transactions", {
      type: "income",
      date: day < today ? day : today,
      amountSen: c.amountSen,
      accountId: accounts.maybank.id,
      categoryKey: "refund",
      note: `${c.channel === "insurance" ? "Insurance" : "Acme"} claim, ${c.merchantName}`,
    });
  }
  await settleBalances(accounts);
  console.log(`paid ${receipts.length} receipts from accounts.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
