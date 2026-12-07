import type Database from "better-sqlite3";

type Migration = { version: number; name: string; up: (db: Database.Database) => void };

/** Tables of the legacy v1 schema (pre-versioned, from the first prototype). */
const LEGACY_V1_TABLES = ["claims", "receipts", "relief_rules", "insurance", "benefits", "users"];

/** The v1 schema cannot be migrated into the current one, so opening a v1 database must
 *  fail loudly instead of dropping the user's data. */
class LegacySchemaError extends Error {
  constructor(path: string) {
    super(
      `database ${path} uses the old v1 prototype schema, which cannot be upgraded automatically. ` +
        `Back it up and delete it (or move it away) to start fresh with the demo data. ` +
        `No data has been changed.`
    );
    this.name = "LegacySchemaError";
  }
}

const migration2 = (db: Database.Database): void => {
  // Any legacy v1 table present means this file holds data from the first prototype;
  // refuse rather than drop it silently (see LegacySchemaError).
  const present = LEGACY_V1_TABLES.filter((t) => tableExists(db, t));
  if (present.length > 0) throw new LegacySchemaError(db.name);

  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      employer_name TEXT,
      employment_type TEXT NOT NULL DEFAULT 'permanent_confirmed'
        CHECK (employment_type IN ('permanent_confirmed','probation','contract_12m_plus','intern_or_short_contract')),
      employment_start_date TEXT,
      est_annual_chargeable_income_sen INTEGER NOT NULL DEFAULT 0,
      tax_resident INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE family_members (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      relationship TEXT NOT NULL CHECK (relationship IN ('self','spouse','child','parent','grandparent')),
      dob TEXT NOT NULL,
      is_disabled INTEGER NOT NULL DEFAULT 0,
      is_studying INTEGER NOT NULL DEFAULT 0,
      aliases TEXT NOT NULL DEFAULT '[]',
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX family_members_one_self
      ON family_members(user_id) WHERE relationship = 'self' AND archived = 0;

    CREATE TABLE files (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      storage_name TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('receipt','company_doc','insurance_doc')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX files_sha256_idx ON files(sha256);

    CREATE TABLE policy_documents (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('company','insurance')),
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      issued_on TEXT,
      precedence INTEGER NOT NULL DEFAULT 0,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE policy_versions (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('company','insurance')),
      version INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft','active','archived')),
      config_json TEXT NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('seed','ai','manual','fallback')),
      document_ids TEXT NOT NULL DEFAULT '[]',
      ai_model TEXT,
      extraction_job_id TEXT,
      activated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, kind, version)
    );
    CREATE UNIQUE INDEX policy_versions_one_active
      ON policy_versions(user_id, kind) WHERE status = 'active';

    CREATE TABLE extraction_jobs (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('company','insurance','receipt')),
      status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
      stage TEXT,
      input_ids TEXT NOT NULL DEFAULT '[]',
      result_json TEXT,
      error_code TEXT,
      error_message TEXT,
      used_fallback INTEGER NOT NULL DEFAULT 0,
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE receipt_batches (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE receipts (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      batch_id TEXT REFERENCES receipt_batches(id) ON DELETE SET NULL,
      file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'uploaded'
        CHECK (status IN ('uploaded','extracting','needs_review','ready','checked','failed')),
      document_type TEXT,
      merchant_name TEXT,
      merchant_reg_no TEXT,
      merchant_address TEXT,
      receipt_no TEXT,
      receipt_date TEXT,
      discharge_date TEXT,
      patient_member_id INTEGER REFERENCES family_members(id) ON DELETE SET NULL,
      patient_name_printed TEXT,
      payer_name TEXT,
      diagnosis TEXT,
      subtotal_sen INTEGER,
      tax_sen INTEGER,
      discount_sen INTEGER,
      total_sen INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT,
      overall_confidence REAL,
      extraction_json TEXT,
      extraction_source TEXT CHECK (extraction_source IN ('ai','fallback','manual')),
      ai_model TEXT,
      warnings_json TEXT NOT NULL DEFAULT '[]',
      duplicate_of_receipt_id INTEGER REFERENCES receipts(id) ON DELETE SET NULL,
      confirmed_at TEXT,
      current_check_id INTEGER,
      updated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX receipts_user_date_idx ON receipts(user_id, receipt_date);

    CREATE TABLE receipt_line_items (
      id INTEGER PRIMARY KEY,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      description TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price_sen INTEGER NOT NULL DEFAULT 0,
      amount_sen INTEGER NOT NULL DEFAULT 0,
      expense_type TEXT NOT NULL,
      flags_json TEXT NOT NULL DEFAULT '{}',
      confidence REAL,
      user_edited INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE check_results (
      id INTEGER PRIMARY KEY,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      company_policy_version_id INTEGER REFERENCES policy_versions(id) ON DELETE SET NULL,
      insurance_policy_version_id INTEGER REFERENCES policy_versions(id) ON DELETE SET NULL,
      relief_ya INTEGER,
      result_json TEXT NOT NULL,
      out_of_pocket_sen INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(receipt_id, version)
    );

    CREATE TABLE claims (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      check_id INTEGER REFERENCES check_results(id) ON DELETE SET NULL,
      channel TEXT NOT NULL CHECK (channel IN ('company','insurance')),
      benefit_id TEXT,
      policy_version_id INTEGER REFERENCES policy_versions(id) ON DELETE SET NULL,
      period_key TEXT NOT NULL,
      pool_key TEXT NOT NULL,
      member_id INTEGER REFERENCES family_members(id) ON DELETE SET NULL,
      amount_sen INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','submitted','paid','rejected','cancelled')),
      deadline TEXT,
      submitted_at TEXT,
      paid_at TEXT,
      rejected_reason TEXT,
      updated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX claims_user_pool_status_idx ON claims(user_id, pool_key, status);
    CREATE UNIQUE INDEX claims_one_active_per_channel
      ON claims(receipt_id, channel) WHERE status IN ('pending','submitted','paid');

    CREATE TABLE tax_relief_records (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      check_id INTEGER REFERENCES check_results(id) ON DELETE SET NULL,
      ya INTEGER NOT NULL,
      pool_code TEXT NOT NULL,
      item_code TEXT NOT NULL,
      member_id INTEGER REFERENCES family_members(id) ON DELETE SET NULL,
      amount_sen INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','kept','filed','cancelled')),
      updated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX tax_relief_user_ya_pool_idx ON tax_relief_records(user_id, ya, pool_code, status);
    CREATE UNIQUE INDEX tax_relief_one_per_item
      ON tax_relief_records(receipt_id, item_code) WHERE status <> 'cancelled';
  `);
};

const migration3 = (db: Database.Database): void => {
  // Extraction jobs report a 0-100 progress value that the policy pages poll.
  db.exec(`ALTER TABLE extraction_jobs ADD COLUMN progress INTEGER NOT NULL DEFAULT 0`);
};

const migration4 = (db: Database.Database): void => {
  // Part 3: several company claims per receipt (one per benefit), insured share and month keys,
  // receipt review flags and per-receipt extraction progress.
  db.exec(`
    ALTER TABLE claims ADD COLUMN insured_share_sen INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE claims ADD COLUMN month_key TEXT;
    DROP INDEX IF EXISTS claims_one_active_per_channel;
    CREATE UNIQUE INDEX claims_one_active_per_benefit
      ON claims(receipt_id, channel, COALESCE(benefit_id, '')) WHERE status IN ('pending','submitted','paid');

    ALTER TABLE receipts ADD COLUMN pre_approval_confirmed INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE receipts ADD COLUMN total_mismatch_accepted INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE receipts ADD COLUMN warnings_acknowledged INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE receipts ADD COLUMN sha256 TEXT;
    ALTER TABLE receipts ADD COLUMN file_name TEXT;
    ALTER TABLE receipts ADD COLUMN stage TEXT;
    ALTER TABLE receipts ADD COLUMN progress INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE receipts ADD COLUMN error_code TEXT;
    ALTER TABLE receipts ADD COLUMN error_message TEXT;
    ALTER TABLE receipts ADD COLUMN user_edited_fields TEXT NOT NULL DEFAULT '[]';
    CREATE INDEX receipts_user_sha_idx ON receipts(user_id, sha256);
  `);
};

const migration5 = (db: Database.Database): void => {
  // v3 journey: language/tax-year profile, EA records (confirmed numbers only), lesson progress.
  db.exec(`
    ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'en'
      CHECK (language IN ('en','ms','zh'));
    ALTER TABLE users ADD COLUMN tax_year INTEGER NOT NULL DEFAULT 2026;

    CREATE TABLE ea_records (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ya INTEGER NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('sample','manual','ai')),
      employer_name TEXT,
      gross_salary_sen INTEGER NOT NULL DEFAULT 0,
      bonus_sen INTEGER NOT NULL DEFAULT 0,
      allowances_sen INTEGER NOT NULL DEFAULT 0,
      other_income_sen INTEGER NOT NULL DEFAULT 0,
      epf_employee_sen INTEGER NOT NULL DEFAULT 0,
      socso_sen INTEGER NOT NULL DEFAULT 0,
      eis_sen INTEGER NOT NULL DEFAULT 0,
      pcb_paid_sen INTEGER NOT NULL DEFAULT 0,
      zakat_paid_sen INTEGER NOT NULL DEFAULT 0,
      confirmed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE lesson_progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      step INTEGER NOT NULL CHECK (step BETWEEN 0 AND 7),
      completed_at TEXT NOT NULL,
      PRIMARY KEY (user_id, step)
    );
  `);
};

const migration6 = (db: Database.Database): void => {
  // v3 Phase 3: pre-filing audit findings (R1-R6) with per-finding dismiss state,
  // and claim packs (报账): pick receipts, export, track Draft -> Submitted -> Paid.
  db.exec(`
    CREATE TABLE audit_findings (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ya INTEGER NOT NULL,
      finding_id TEXT NOT NULL,
      dismissed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      PRIMARY KEY (user_id, ya, finding_id)
    );

    CREATE TABLE claim_packs (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','paid')),
      from_date TEXT,
      to_date TEXT,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT
    );

    CREATE TABLE claim_pack_items (
      pack_id INTEGER NOT NULL REFERENCES claim_packs(id) ON DELETE CASCADE,
      receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      PRIMARY KEY (pack_id, receipt_id)
    );
  `);
};

const migration7 = (db: Database.Database): void => {
  // v3 Phase 4: money management — bank/e-wallet CSV import batches, category budgets,
  // savings goals, and a spending category on receipts for statements and insights.
  db.exec(`
    CREATE TABLE import_batches (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_name TEXT NOT NULL,
      rows_total INTEGER NOT NULL,
      rows_imported INTEGER NOT NULL DEFAULT 0,
      rows_skipped INTEGER NOT NULL DEFAULT 0,
      column_map TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE budgets (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      limit_sen INTEGER NOT NULL,
      updated_at TEXT,
      PRIMARY KEY (user_id, category)
    );

    CREATE TABLE goals (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      target_sen INTEGER NOT NULL,
      target_date TEXT,
      saved_sen INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    ALTER TABLE receipts ADD COLUMN spending_category TEXT;
    CREATE INDEX receipts_user_category_date_idx ON receipts(user_id, spending_category, receipt_date);
  `);
};

const migration9 = (db: Database.Database): void => {
  // v3 audit: 'later' = "I have the paper receipt, I'll upload it later" (pending, not high).
  // Idempotent: re-running after a branch-merge must not fail on the existing column.
  const cols = db.prepare("PRAGMA table_info(audit_findings)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "later")) {
    db.exec(`ALTER TABLE audit_findings ADD COLUMN later INTEGER NOT NULL DEFAULT 0`);
  }
};

const migration8 = (db: Database.Database): void => {
  const rows = db.prepare("SELECT * FROM policy_versions WHERE kind = 'insurance' AND status IN ('active','draft')").all() as {
    id: number; user_id: number; status: string; config_json: string; source: string; document_ids: string;
  }[];
  for (const row of rows) {
    const config = JSON.parse(row.config_json);
    let changed = false;
    for (const b of Array.isArray(config.benefits) ? config.benefits : []) {
      if (b?.id === 'outpatient_cancer' && b.name === 'Outpatient Cancer Treatment' && b.requires?.seriousDisease === true && b.requires.cancerTreatment == null) {
        delete b.requires.seriousDisease;
        b.requires.cancerTreatment = true;
        changed = true;
      }
    }
    if (!changed) continue;
    if (row.status === 'draft') {
      db.prepare("UPDATE policy_versions SET config_json = ? WHERE id = ?").run(JSON.stringify(config), row.id);
    } else {
      // Preserve the version used by existing submitted claims; correct future checks.
      const next = (db.prepare("SELECT MAX(version) + 1 AS v FROM policy_versions WHERE user_id = ? AND kind = 'insurance'").get(row.user_id) as { v: number }).v;
      db.prepare("UPDATE policy_versions SET status = 'archived' WHERE id = ?").run(row.id);
      db.prepare(`INSERT INTO policy_versions (user_id, kind, version, status, config_json, source, document_ids, activated_at)
        VALUES (?, 'insurance', ?, 'active', ?, ?, ?, datetime('now'))`).run(row.user_id, next, JSON.stringify(config), row.source, row.document_ids);
    }
  }
};

const addIsDemo = (db: Database.Database): void => {
  const columns = db.prepare("PRAGMA table_info(users)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "is_demo")) db.exec("ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0");
};

const migrations: Migration[] = [
  {
    version: 2,
    name: "v2 schema: integer sen, policy versions, claims state machine",
    up: migration2,
  },
  {
    version: 3,
    name: "extraction job progress",
    up: migration3,
  },
  {
    version: 4,
    name: "receipt pipeline: per-benefit claims, review flags, extraction progress",
    up: migration4,
  },
  {
    version: 5,
    name: "v3 journey: language, tax year, EA records, lesson progress",
    up: migration5,
  },
  {
    version: 6,
    name: "v3 audit findings and claim packs",
    up: migration6,
  },
  {
    version: 7,
    name: "v3 money management: import batches, budgets, goals, spending category",
    up: migration7,
  },
  { version: 8, name: "separate cancer coverage from general serious illnesses", up: migration8 },
  {
    version: 9,
    name: "v3 audit: paper-receipt 'later' state for R1 findings",
    up: migration9,
  },
  {
    version: 10,
    name: "signed rounding adjustment on receipts",
    up: (db) => {
      const columns = db.prepare("PRAGMA table_info(receipts)").all() as { name: string }[];
      if (!columns.some((c) => c.name === "rounding_sen")) db.exec("ALTER TABLE receipts ADD COLUMN rounding_sen INTEGER");
    },
  },
  {
    version: 11,
    name: "profiles: mark the built-in demo profile",
    up: addIsDemo,
  },
  {
    version: 12,
    name: "money ledger: accounts, categories, groups, transactions, currencies; goals tied to an account",
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS accounts (
          id INTEGER PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('cash','bank','card','savings','outstanding','prepaid','investment')),
          card_kind TEXT CHECK (card_kind IS NULL OR card_kind IN ('credit','debit')),
          currency TEXT NOT NULL DEFAULT 'MYR',
          -- Signed: a negative opening balance is money owed (credit card, outstanding balance).
          opening_sen INTEGER NOT NULL DEFAULT 0,
          credit_limit_sen INTEGER,
          color TEXT,
          note TEXT,
          archived INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS accounts_user_idx ON accounts(user_id, archived, sort_order);

        CREATE TABLE IF NOT EXISTS categories (
          id INTEGER PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key TEXT NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
          builtin INTEGER NOT NULL DEFAULT 0,
          archived INTEGER NOT NULL DEFAULT 0,
          color TEXT,
          UNIQUE (user_id, key)
        );

        CREATE TABLE IF NOT EXISTS tx_groups (
          id INTEGER PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          note TEXT,
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS transactions (
          id INTEGER PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
          date TEXT NOT NULL,
          amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
          -- Expense: paid from this account. Income: received into it. Transfer: the source.
          account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          to_account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
          -- Only for a transfer between accounts in different currencies: what arrives.
          to_amount_sen INTEGER CHECK (to_amount_sen IS NULL OR to_amount_sen > 0),
          category_key TEXT,
          note TEXT,
          group_id INTEGER REFERENCES tx_groups(id) ON DELETE SET NULL,
          member_id INTEGER REFERENCES family_members(id) ON DELETE SET NULL,
          receipt_id INTEGER REFERENCES receipts(id) ON DELETE SET NULL,
          recurring_id INTEGER,
          instalment_id INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK ((type = 'transfer') = (to_account_id IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS transactions_user_date_idx ON transactions(user_id, date);
        CREATE INDEX IF NOT EXISTS transactions_account_idx ON transactions(account_id);
        CREATE INDEX IF NOT EXISTS transactions_to_account_idx ON transactions(to_account_id);

        CREATE TABLE IF NOT EXISTS currencies (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL,
          -- How many units of the profile's base currency one unit of this currency is worth.
          rate_to_base REAL NOT NULL CHECK (rate_to_base > 0),
          PRIMARY KEY (user_id, code)
        );
      `);
      // Databases that already ran a part of this (merged branches, re-runs) keep what they have.
      const hasColumn = (table: string, column: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
      if (!hasColumn("users", "base_currency")) db.exec("ALTER TABLE users ADD COLUMN base_currency TEXT NOT NULL DEFAULT 'MYR'");
      if (!hasColumn("goals", "account_id")) db.exec("ALTER TABLE goals ADD COLUMN account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL");

      // Existing profiles get the built-in categories and a Cash account.
      const users = db.prepare("SELECT id FROM users").all() as { id: number }[];
      const insertCat = db.prepare("INSERT OR IGNORE INTO categories (user_id, key, name, kind, builtin) VALUES (?, ?, ?, ?, 1)");
      const title = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
      const EXPENSE = ["food", "groceries", "transport", "medical", "housing", "utilities", "telco_internet", "shopping", "entertainment", "education", "family", "travel", "savings", "other"];
      const INCOME = ["salary", "bonus", "freelance", "investment_income", "gift", "refund", "other_income"];
      for (const u of users) {
        for (const key of EXPENSE) insertCat.run(u.id, key, title(key), "expense");
        for (const key of INCOME) insertCat.run(u.id, key, title(key), "income");
        if (!db.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(u.id)) {
          db.prepare("INSERT INTO accounts (user_id, name, type, sort_order) VALUES (?, 'Cash', 'cash', 0)").run(u.id);
        }
      }
    },
  },
  {
    version: 13,
    name: "recurring transactions and instalments",
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS recurring_rules (
          id INTEGER PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
          amount_sen INTEGER NOT NULL CHECK (amount_sen > 0),
          account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          to_account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
          category_key TEXT,
          note TEXT,
          frequency TEXT NOT NULL CHECK (frequency IN ('weekly','monthly','yearly')),
          start_date TEXT NOT NULL,
          end_date TEXT,
          -- Date of the latest occurrence already turned into a transaction.
          last_date TEXT,
          active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK ((type = 'transfer') = (to_account_id IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS recurring_rules_user_idx ON recurring_rules(user_id);

        CREATE TABLE IF NOT EXISTS instalment_plans (
          id INTEGER PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          total_sen INTEGER NOT NULL CHECK (total_sen > 0),
          months INTEGER NOT NULL CHECK (months BETWEEN 2 AND 120),
          start_date TEXT NOT NULL,
          account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
          category_key TEXT,
          paid_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS instalment_plans_user_idx ON instalment_plans(user_id);
      `);
    },
  },
  {
    // Two branches shipped a migration 9 (rounding, audit 'later') and two shipped an 11
    // (profiles, this repair). A database that ran the other one recorded the number and
    // skipped the column. Both steps are idempotent, so every database ends with both columns.
    version: 14,
    name: "repair: audit 'later' and profile 'is_demo' columns skipped by clashing migration numbers",
    up: (db) => {
      migration9(db);
      addIsDemo(db);
    },
  },
];

function tableExists(db: Database.Database, name: string): boolean {
  return (db.prepare("SELECT 1 AS one FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) ?? false) !== false;
}

export function runMigrations(db: Database.Database): void {
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const current = (db.prepare("SELECT COALESCE(MAX(version), 0) AS v FROM schema_version").get() as { v: number }).v;
  // LYF previously used version 5 for the cancer correction, while main used it
  // for the journey tables. Those databases still need main's version 5 schema.
  const userColumns = db.prepare("PRAGMA table_info(users)").all() as { name: string }[];
  if (current === 5 && !userColumns.some((c) => c.name === "language")) {
    db.transaction(() => migration5(db))();
  }
  for (const m of migrations) {
    if (m.version <= current) continue;
    try {
      db.transaction(() => {
        m.up(db);
        db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(m.version);
      })();
    } catch (err) {
      if (err instanceof LegacySchemaError) {
        // Surface it as a clear startup failure, never a silent data drop.
        console.error(`[db] ${err.message}`);
      }
      throw err;
    }
  }
}
