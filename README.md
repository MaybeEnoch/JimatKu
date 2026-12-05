# JimatKu

Snap one receipt — we check company benefits, insurance, and LHDN tax relief at once, then show what to claim and before which deadline.

**Demo scenario:** a RM180 dental receipt for Aina returns three results at once —
company benefits: claimable (RM300/yr limit), insurance: not covered (routine dental excluded),
tax relief: nothing left to claim (the company paid it all; tax relief only counts what you paid yourself).

## Run it

Prerequisites: Node.js 18+.

```bash
# terminal 1 — API server (port 4000)
cd server
npm install
npm run dev

# terminal 2 — web app (port 5173, proxies /api)
cd web
npm install
npm run dev
```

Open http://localhost:5173.

## 60-second demo

1. On the **Snap a receipt** tab, click **Use demo receipt (RM180 dental)**.
2. Leave "Who was it for?" on Aina Rahman and click **Read my receipt**.
3. The review step shows what we extracted (merchant, amount, category, confidence) — correct anything misread, then click **Check my benefits**.
4. The result card shows all three channels at once: company claimable RM180 (RM120 left), insurance not covered, tax RM0 (fully reimbursed). Correct the amount to RM450 to see the full waterfall: company RM300, insurance RM0, tax RM150.
5. Switch to the **Dashboard** tab: balance bars dropped for dental, the shared medical/dental tax group, pending claims with a full lifecycle (submit → pay), reminder banners, and clicking a history row reopens its saved result card.

To reset to a clean demo state: stop the server, run `npm run seed:reset` in `server/`, then restart.

## Repository

| Directory | What |
|---|---|
| `server/` | Express + TypeScript API, SQLite (better-sqlite3) |
| `web/` | React + Vite + TypeScript + Tailwind |
| `scripts/` | Demo asset generators (receipt image) |
| `docs/AGENT.md` | Conventions and guide for contributors and AI agents |
| `PROPOSAL.md` | Full idea, tech stack rationale, v1 scope |

### Receipt AI

Receipts are parsed by a pluggable `ReceiptParser`. By default a mock parser (keyed to demo image filenames) is used, so the demo never depends on an external API — unknown files are rejected rather than guessed. To use a real vision LLM (sends the actual image bytes), set these env vars in `server/` before starting:

```
RECEIPT_AI_API_KEY=...
RECEIPT_AI_URL=...     # chat-completions compatible endpoint
RECEIPT_AI_MODEL=...
```

The provider request format is OpenAI-style and has not been verified against a live endpoint — test before demoing live AI.

### Tests

```bash
cd server && npm test   # 48 tests: line items, claim waterfall, sub-limits, schema upgrade, claim idempotency, period scoping,
                        # shared relief groups, validation, lifecycle, saved cards
```

### Policy assumptions

All benefit limits, insurance coverage, and LHDN relief values are **demo data, not verified policy**. See "DEMO POLICY ASSUMPTIONS" in [docs/AGENT.md](./docs/AGENT.md).

### Regenerate the demo receipt image

```bash
node scripts/make-demo-receipt.mjs
```
