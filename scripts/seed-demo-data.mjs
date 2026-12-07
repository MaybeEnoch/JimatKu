/**
 * Populate the running JimatKu server with a rich demo dataset:
 * - 12 example receipts (with files) uploaded in two batches, checked,
 *   with claims walked through paid/submitted/pending
 * - ~25 hand-added entries across the family, categories and the year
 *   (checked: relief confirmed) — note: company claims on fileless
 *   entries cannot be "submitted" (no receipt for HR), so those stay pending
 * - 3 hand-added entries left unconfirmed as "possible" relief for the radar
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

async function j(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(PROFILE_ID ? asProfile() : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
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

  // Wait for extraction (offline fallback readings are instant; AI may take longer).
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

  // 1. Example receipts (with files) — these can have submitted/paid claims.
  const exampleIds = await uploadExamples();

  // 2. Hand-added entries across the year.
  const created = [];
  for (const [memberId, date, merchant, expenseType, rm, note] of entries) {
    const amountSen = rm * 100;
    const r = await j("POST", "/api/receipts/manual", {
      date,
      merchantName: merchant,
      totalSen: amountSen,
      patientMemberId: MEMBER[memberId],
      lineItems: [{ description: note, quantity: 1, unitPriceSen: amountSen, amountSen, expenseType }],
    });
    created.push({ id: r.id, date });
    process.stdout.write(`\rcreated ${created.length}/${entries.length}`);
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

  await seedLedger();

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

async function seedLedger() {
  const post = (path, body) => j("POST", path, body);
  await j("PUT", "/api/currencies/USD", { rateToBase: 4.45 });

  const { accounts: existing } = await j("GET", "/api/accounts");
  const cash = existing.find((a) => a.type === "cash");
  await j("PATCH", `/api/accounts/${cash.id}`, { openingSen: 18000 });
  const mk = (body) => post("/api/accounts", body);
  const maybank = await mk({ name: "Maybank Current", type: "bank", openingSen: 350000, color: "#facc15" });
  const cimb = await mk({ name: "CIMB Savings", type: "savings", openingSen: 1200000 });
  const asnb = await mk({ name: "ASNB Amanah Saham", type: "investment", openingSen: 850000 });
  const tng = await mk({ name: "Touch 'n Go eWallet", type: "prepaid", openingSen: 8540 });
  const visa = await mk({ name: "Maybank Visa", type: "card", cardKind: "credit", openingSen: -124060, creditLimitSen: 800000 });
  const debit = await mk({ name: "CIMB Debit", type: "card", cardKind: "debit", openingSen: 450000 });
  const loan = await mk({ name: "Car loan", type: "outstanding", openingSen: -1840000, note: "Hire purchase, 9 years" });
  const wise = await mk({ name: "Wise USD", type: "bank", currency: "USD", openingSen: 45000 });

  const trip = await post("/api/groups", { name: "Langkawi trip" });
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const daysAgo = (n) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    return d;
  };
  let seed = 7;
  const rnd = (n) => {
    seed = (seed * 9301 + 49297) % 233280;
    return Math.floor((seed / 233280) * n);
  };

  const tx = [];
  const add = (daysBack, type, amountRM, accountId, o = {}) => {
    if (daysBack < 0) return;
    tx.push({ type, date: isoDay(daysAgo(daysBack)), amountSen: Math.round(amountRM * 100), accountId, ...o });
  };

  // Four months back, a day at a time.
  const SPAN = 125;
  for (let back = SPAN; back >= 0; back--) {
    const d = daysAgo(back);
    const dom = d.getDate();
    const dow = d.getDay();
    if (dom === 3) add(back, "expense", 189, maybank.id, { categoryKey: "telco_internet", note: "Unifi + mobile" });
    if (dom === 5) add(back, "expense", 146 + rnd(40), maybank.id, { categoryKey: "utilities", note: "TNB and water" });
    if (dom === 12) add(back, "transfer", 1280, maybank.id, { toAccountId: loan.id, note: "Car loan instalment" });
    if (dom === 27) add(back, "transfer", 800, maybank.id, { toAccountId: cimb.id, note: "Monthly saving" });
    if (dom === 28) add(back, "transfer", 600, maybank.id, { toAccountId: visa.id, note: "Card payment" });
    if (dom === 15 && back > 20) add(back, "transfer", 200, cimb.id, { toAccountId: asnb.id, note: "ASNB top-up" });
    if (dow === 0) add(back, "transfer", 90, maybank.id, { toAccountId: tng.id, note: "Top up eWallet" });
    if (dow === 6) add(back, "expense", 120 + rnd(90), debit.id, { categoryKey: "groceries", note: "Weekly groceries, Jaya Grocer" });
    if (dow >= 1 && dow <= 5) {
      add(back, "expense", 8 + rnd(10), tng.id, { categoryKey: "food", note: ["Nasi lemak", "Mee goreng", "Kopi + roti", "Chicken rice", "Lunch at mamak"][rnd(5)] });
      if (rnd(3) === 0) add(back, "expense", 4 + rnd(9), tng.id, { categoryKey: "transport", note: ["Parking", "Toll", "LRT top-up"][rnd(3)] });
    }
    if (dow === 0 && rnd(2) === 0) add(back, "expense", 55 + rnd(120), visa.id, { categoryKey: "food", note: "Family dinner" });
    if (rnd(14) === 0) add(back, "expense", 40 + rnd(210), visa.id, { categoryKey: "shopping", note: ["Shopee order", "Uniqlo", "Watsons", "Daiso"][rnd(4)] });
    if (rnd(20) === 0) add(back, "expense", 28 + rnd(60), visa.id, { categoryKey: "entertainment", note: ["Cinema", "Netflix + Spotify", "Bowling"][rnd(3)] });
    if (rnd(30) === 0) add(back, "income", 80 + rnd(300), maybank.id, { categoryKey: "freelance", note: "Side project" });
  }
  // A trip with a group, in USD and RM.
  add(40, "expense", 620, visa.id, { categoryKey: "travel", note: "Flights to Langkawi", groupId: trip.id });
  add(39, "expense", 540, visa.id, { categoryKey: "travel", note: "Hotel, 2 nights", groupId: trip.id });
  add(38, "expense", 96, debit.id, { categoryKey: "food", note: "Seafood dinner", groupId: trip.id });
  add(37, "expense", 38, cash.id, { categoryKey: "transport", note: "Taxi", groupId: trip.id });
  add(30, "transfer", 100, maybank.id, { toAccountId: wise.id, note: "To Wise", toAmountSen: 2250 });
  add(2, "expense", 75, tng.id, { categoryKey: "medical", note: "Pharmacy" });

  // Salary, rent and a subscription repeat on their own; a phone is paid in instalments.
  const monthStart = (back, day) => isoDay(new Date(today.getFullYear(), today.getMonth() - back, day));
  await post("/api/recurring", { type: "income", amountSen: 748000, accountId: maybank.id, categoryKey: "salary", note: "Salary, Acme Sdn Bhd", frequency: "monthly", startDate: monthStart(4, 1) });
  await post("/api/recurring", { type: "expense", amountSen: 165000, accountId: maybank.id, categoryKey: "housing", note: "Rent", frequency: "monthly", startDate: monthStart(4, 2) });
  await post("/api/recurring", { type: "expense", amountSen: 5490, accountId: visa.id, categoryKey: "entertainment", note: "Netflix", frequency: "monthly", startDate: monthStart(4, 15) });
  await post("/api/instalments", { name: "New phone", totalSen: 240000, months: 12, startDate: monthStart(3, 8), accountId: visa.id, categoryKey: "shopping" });
  for (const [category, limit] of [["food", 60000], ["groceries", 80000], ["shopping", 30000], ["entertainment", 15000]]) {
    await post("/api/budgets", { category, limitSen: limit });
  }

  let made = 0;
  for (const body of tx) {
    await post("/api/transactions", body);
    made++;
  }
  console.log(`ledger: 9 accounts, ${made} transactions, 1 group, 3 recurring rules, 1 instalment plan, 4 budgets.`);

  const goal = async (name, targetRM, savedRM, account, months) => {
    const { goal } = await post("/api/goals", { name, targetSen: targetRM * 100, accountId: account.id, targetDate: isoDay(new Date(today.getFullYear(), today.getMonth() + months, 1)) });
    if (savedRM) await post(`/api/goals/${goal.id}/contribute`, { amountSen: savedRM * 100 });
  };
  await goal("Emergency fund", 20000, 6000, cimb, 14);
  await goal("Umrah", 15000, 2500, cimb, 20);
  await goal("New laptop", 4500, 900, maybank, 6);
  console.log("goals: 3 created.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
