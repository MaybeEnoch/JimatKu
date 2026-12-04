# JimatKu

Snap one receipt — we check company benefits, insurance, and LHDN tax relief at once, then show what to claim and before which deadline.

**Demo scenario:** a RM180 dental receipt for Aina returns three results at once —
company benefits: claimable (RM300/yr limit), insurance: not covered (routine dental excluded),
tax relief: eligible (LHDN Section 45(3)(a)).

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
2. Leave "Who was it for?" on Aina Rahman and click **Check my benefits**.
3. The result card shows all three channels at once: company claimable RM180 (RM120 left), insurance not covered, tax eligible.
4. Switch to the **Dashboard** tab: balance bars dropped for dental, pending claims listed, reminder banners show the year-end deadline.

To reset to a clean demo state: stop the server, delete `server/data/`, start it again (seed data loads automatically).

## Repository

| Directory | What |
|---|---|
| `server/` | Express + TypeScript API, SQLite (better-sqlite3) |
| `web/` | React + Vite + TypeScript + Tailwind |
| `scripts/` | Demo asset generators (receipt image) |
| `docs/AGENT.md` | Conventions and guide for contributors and AI agents |
| `PROPOSAL.md` | Full idea, tech stack rationale, v1 scope |

### Receipt AI

Receipts are parsed by a pluggable `ReceiptParser`. By default a mock parser (keyed to demo image filenames) is used, so the demo never depends on an external API. To use a real vision LLM, set these env vars in `server/` before starting:

```
RECEIPT_AI_API_KEY=...
RECEIPT_AI_URL=...     # chat-completions compatible endpoint
RECEIPT_AI_MODEL=...
```

### Regenerate the demo receipt image

```bash
node scripts/make-demo-receipt.mjs
```
