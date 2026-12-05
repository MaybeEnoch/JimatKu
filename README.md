# JimatKu

Snap one receipt — we check company benefits, insurance, and LHDN tax relief at once, then show what to claim and before which deadline.

**Demo scenario:** a RM450 dental receipt for Aina (scaling RM180 + filling RM270) runs the claim waterfall —
company benefits: RM300 (the whole RM300/yr dental limit), insurance: not covered (routine dental excluded),
tax relief: RM150, the part she paid herself.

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

1. Reset first so the dental allowance is unused: stop the server, run `npm run seed:reset` in `server/`, restart.
2. On the **Snap a receipt** tab, click **Use demo receipt (RM450 dental)**.
3. Leave "Who was it for?" on Aina Rahman and click **Read my receipt**.
4. The review step shows what we extracted (merchant, two line items, confidence) — correct anything misread, then click **Check my benefits**.
5. The result card shows the waterfall: company RM300 (RM0 left), insurance not covered, tax relief RM150, you pay RM150.
6. Optional split demo: upload `web/public/demo/dental-whitening-receipt.png` (scaling RM180 + whitening RM350). Whitening is cosmetic and gets nothing; the company allowance is used up, so the scaling RM180 goes to tax relief (dental relief RM330 of RM1,000).
7. Switch to the **Dashboard** tab: balance bars dropped for dental, the shared medical/dental tax group, pending claims with a full lifecycle (submit → pay), reminder banners, and clicking a history row reopens its saved result card.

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
cd server && npm test   # 51 tests: demo receipts, line items, claim waterfall, sub-limits, schema upgrade, claim idempotency, period scoping,
                        # shared relief groups, validation, lifecycle, saved cards
```

### Policy assumptions

All benefit limits, insurance coverage, and LHDN relief values are **demo data, not verified policy**. See "DEMO POLICY ASSUMPTIONS" in [docs/AGENT.md](./docs/AGENT.md).

### Regenerate the demo receipt image

```bash
node scripts/make-demo-receipt.mjs
```
