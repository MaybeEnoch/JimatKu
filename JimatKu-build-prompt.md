# Build prompt for JimatKu v3

Copy everything inside the block into Claude Code (or any coding agent), opened in the project folder. Put `JimatKu-proposal-v3.md` in the project root first.

```
You are my pair-programmer for a hackathon. There is no time limit, so take the time to do each part properly. Build JimatKu v3 exactly as described in ./JimatKu-proposal-v3.md.

READ FIRST
1. Read ./JimatKu-proposal-v3.md fully. It is the source of truth.
2. Read the existing code (frontend, backend, waterfall logic, DB schema) before changing anything. Do not rewrite what already works.
3. Do not edit the original PROPOSAL.md. Do not edit the v3 proposal unless I ask.

GOAL
A beginner-friendly Malaysian income tax teaching app for university students and first-job workers. 8-step journey (Learn → Do → Check), in English, Bahasa Melayu and 中文 (Simplified). Special features: EA form decoder, "Pay or refund?" estimate, filing-day cheat sheet. Existing receipt waterfall becomes Step 5.

STACK (keep)
React + Vite + TypeScript + Tailwind · Node + Express (TS) · SQLite (better-sqlite3) · ILMU AI for vision OCR and explanations, with an offline demo fallback. Add react-i18next and a small chart (SVG or Recharts). No heavy new dependencies.

NON-NEGOTIABLE RULES
- Code decides every number and every eligibility result. AI only reads text (receipts, EA form), suggests categories, and explains. Never let AI compute tax.
- Every value that can change or that is unverified (filing threshold, tax bands, relief amounts, rebate, deadlines, login method, form name) lives in config/tax_facts.json with: value, source_url, last_checked, verified. The UI shows "Last checked [date] · Source" and a "Check with LHDN" note when verified is false. Seed it from section 11 of the proposal. Do not invent new facts. If you need a fact that is not in the proposal, add it as verified:false and tell me.
- No hardcoded user-facing text in components. All text goes through i18n files (en, ms, zh). The glossary in Appendix A is the single source for tax terms. Tap-to-explain on every tax term.
- No LHDN or MyTax look-alike screens, logos or colours. Practice screens say "Practice mode, not MyTax". Never ask for real login details.
- Privacy: never store IC number or full name from the EA form. Delete the uploaded image after parsing. Store only confirmed numbers.
- Every result screen says "Estimate only, not tax advice" and links to LHDN.
- Work on copies of any file I upload. Do not delete my files.
- Git: small commits with clear messages. Do NOT add any "Co-Authored-By" line or any Claude/AI attribution to commits or PRs.

BUILD ORDER (stop and show me a short status after each phase; run the app and tests before moving on)
Phase 1 — Foundation
 a. config/tax_facts.json (seed from proposal section 11).
 b. estimateTax(facts, inputs) as a pure function + unit tests using the fixtures in section 11 (0→0, 5000→0, 20000→150, 28000→390, 35000→600, 40850→951, 41000→960, 50000→1500, 70000→3700, 100000→9400; rebate case 28000→0).
 c. i18n setup, language switch always visible in the header, remembered per user. Glossary file from Appendix A.
 d. Journey shell: Steps 0–7, progress bar "Step X of 8", resume where left, lesson_progress table + /api/progress.
 e. Lesson content files content/lessons.{en,ms,zh}.json for Steps 0–7: 60-second card, one action, one check, "Why do I need this?" line, source_url and last_checked. Write EN first, then BM and 中文. Use only facts from tax_facts.json; where unverified, keep the "Check with LHDN" note.
Phase 2 — Special features
 a. EA decoder: POST /api/ea/parse (ILMU vision → fixed JSON schema), confirm screen with per-field confidence, tap-to-explain for each field (PCB card is the key one), built-in fictional sample EA, manual entry, offline fallback.
 b. "Pay or refund?" screen using /api/tax/estimate: income → reliefs → chargeable → bands → rebate → PCB/zakat → refund or balance. Band chart. Show what changes when a relief is added.
 c. Step 5: plug the existing receipt waterfall in. Demo case: RM450 dental receipt (scaling 180 + filling 270) → company RM300, relief RM150, tax down about RM9 on the seed numbers.
 d. Filing-day cheat sheet: ordered values, copy buttons, print-friendly.
Phase 3 — Audit, 报账 and money (all in scope, full depth)
 a. Pre-filing check, rules R1–R6 (build R1–R3 first). Step 6 shows a green tick only when no High finding is open.
 b. 报账: lesson in all 3 languages, claim pack builder (pick receipts → printable page + CSV), status Draft → Submitted → Paid. A Paid amount blocks relief on it (R3).
 c. Bank / e-wallet CSV import with column mapping, confirm rows, duplicate flags.
 d. Monthly statement (income, spending by category, claimed, reimbursed, relief used, missing receipts, month-on-month, printable) and monthly audit rules R7–R8.
 e. Budgets per category (amber at 80%, red at 100%), savings goals, "set aside for tax", 3 code-generated spending insights per month (AI may reword, never calculate).
Phase 4 — Polish
 a. Check every screen in all three languages for leftover English or broken layout.
 b. UI rules in proposal section 8 (one idea per screen, 16px+ text, big buttons, mobile first, friendly errors).
 c. Seed the demo: Aina, RM4,500/month, fictional sample EA (gross 54,000; EPF 5,940; PCB 1,200). Make sure the demo path works with no internet.
 d. README: how to run, how to demo, where tax_facts.json is, what is unverified.

DEFINITION OF DONE
Use Appendix B of the proposal as the checklist. Report each item as done / not done.

HOW TO WORK WITH ME
- If something in the proposal is unclear or conflicts with the existing code, make the simplest choice, note it in one line, and keep going. Ask me only if a wrong guess would cost more than 30 minutes.
- Do not add features outside the proposal. If you think something is missing, list it at the end.
- Keep explanations short and simple. I am a student, so use plain words.
- At the end of each phase give me: what works, what is faked or unverified, what is next.
- Everything in the proposal is in scope at full depth. Follow the build order in proposal section 12. Finish and test each phase before starting the next.
- Never leave a half-built screen visible. If a feature is not finished, hide it behind a flag and tell me.
```

## Notes for you (Ling)

- Fill the unverified facts first (proposal section 11). Until then the app shows "Check with LHDN" notes. That is fine for the demo, and honest.
- Ask a teammate who reads BM and Chinese well to check the glossary and Step 0, 4 and 6 lessons.
- If the agent asks about the backend or DB layout, point it to your existing repo. It should extend it, not replace it.
