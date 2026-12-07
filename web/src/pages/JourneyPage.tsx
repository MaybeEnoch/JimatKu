/**
 * The v3 journey, rebuilt as guided tips (coach-mark style): one tip at a time,
 * each with a single action. The next tip appears only after the user acts on the
 * current one. No teaching quiz — background knowledge lives behind a "Learn more"
 * link at the top. TIN is saved locally and copyable.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { api } from "../api/client";
import type { EaRecord } from "../api/client";
import type { ReliefRecord } from "../api/types";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { Term } from "../components/Term";
import EaDecoder from "../components/EaDecoder";
import PayOrRefund from "../components/PayOrRefund";
import CheatSheet from "../components/CheatSheet";
import PrefilingCheck from "../components/PrefilingCheck";
import ClaimPacks from "../components/ClaimPacks";
import { lessonsFor, type Lesson } from "../content/lessons";
import { useAppState } from "../lib/appState";
import { navigate } from "../lib/router";
import { formatRM } from "../lib/format";
import lhdnLogo from "../assets/lhdn-logo.png";

interface FactsResponse {
  facts: { filingThresholdSen: number; taxYear: number };
  file: {
    facts: Record<string, { label: string; value: unknown; source_url: string; last_checked: string; verified: boolean; note?: string }>;
  };
}

interface ProgressResponse {
  steps: { step: number; completedAt: string }[];
  nextStep: number;
}

/**
 * The guided sequence. Original step numbers stay for progress storage; the user
 * journey starts at 2 (get your TIN). Steps 0/1 are background reading, not guides.
 */
const GUIDE_STEPS = [2, 3, 4, 5, 6, 7];
const TIN_STORAGE_KEY = "jimatku.tin";

/** Render lesson text, expanding <Term k="..."/> into tap-to-explain words. */
function RichText({ text }: { text: string }) {
  const parts = useMemo(() => text.split(/(<Term k="[a-z_]+"\/>)/g), [text]);
  return (
    <p className="leading-relaxed">
      {parts.map((part, i) => {
        const m = part.match(/^<Term k="([a-z_]+)"\/>$/);
        if (m) return <Term key={i} k={m[1]} />;
        return <span key={i}>{part}</span>;
      })}
    </p>
  );
}

export default function JourneyPage({ step: stepParam }: { step?: number }) {
  const { t } = useTranslation();
  const { i18n } = useTranslation();
  const { version } = useAppState();
  const lang = i18n.language;
  const lessonFile = lessonsFor(lang);
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);
  const [facts, setFacts] = useState<FactsResponse | null>(null);
  const [ea, setEa] = useState<EaRecord | null>(null);
  /** Bumps the estimate/cheatsheet when the EA record changes. */
  const [eaVersion, setEaVersion] = useState(0);
  const [learnOpen, setLearnOpen] = useState(false);

  useEffect(() => {
    api.progress().then(setProgress).catch((e: Error) => setProgressError(e.message));
    api.taxFacts().then(setFacts).catch(() => setFacts(null));
    api.ea().then((r) => setEa(r.ea)).catch(() => setEa(null));
  }, [version]);

  const completedSteps = progress?.steps.map((s) => s.step) ?? [];

  const markComplete = async (step: number) => {
    try {
      const p = await api.completeStep(step);
      setProgress(p);
    } catch (e) {
      setProgressError((e as Error).message);
    }
  };

  if (progressError && !progress) {
    return <ErrorBanner message={progressError} onRetry={() => setProgressError(null)} />;
  }

  if (stepParam === undefined) {
    return <GuideOverview {...{ t, lessonFile, progress, completedSteps, facts, learnOpen, setLearnOpen }} />;
  }

  const lesson: Lesson | undefined = lessonFile.steps[stepParam];
  if (!lesson) {
    return (
      <div className="card p-8 text-center">
        <p className="font-bold">{t("common.notFound")}</p>
        <Button className="mt-3" onClick={() => navigate("/journey")}>
          {t("journey.back")}
        </Button>
      </div>
    );
  }

  const stepDone = completedSteps.includes(lesson.step);
  const nextGuide = GUIDE_STEPS.find((s) => s > lesson.step && s >= 2);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button size="sm" variant="ghost" onClick={() => navigate("/journey")}>
          ← {t("journey.back")}
        </Button>
        <span className="chip bg-brand-50 text-brand-700">{t("journey.stepOf", { step: GUIDE_STEPS.indexOf(lesson.step) + 1, total: GUIDE_STEPS.length })}</span>
      </div>

      <div className="card border-2 border-brand-200 p-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-sm font-extrabold text-white">
            {GUIDE_STEPS.indexOf(lesson.step) + 1}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-lg font-extrabold leading-tight text-ink">{lesson.title}</h2>
              {stepDone && <Pill tone="success">{t("journey.completed")}</Pill>}
            </div>
            {/* Guidance only: the short what-to-do line, no explanations. */}
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">{t(`journey.guide.${lesson.step}`)}</p>
          </div>
        </div>
      </div>

      <GuideDo
        lesson={lesson}
        t={t}
        ea={ea}
        eaVersion={eaVersion}
        onEaSaved={() => {
          api.ea().then((r) => setEa(r.ea)).catch(() => {});
          setEaVersion((v) => v + 1);
        }}
        onActed={() => markComplete(lesson.step)}
      />

      {lesson.step === 6 && <CheckSection onDone={() => markComplete(6)} done={stepDone} t={t} />}

      <div className="flex gap-2">
        {lesson.step > GUIDE_STEPS[0] && (
          <Button variant="secondary" className="flex-1" onClick={() => navigate(`/journey/${GUIDE_STEPS[GUIDE_STEPS.indexOf(lesson.step) - 1]}`)}>
            ← {t("journey.back")}
          </Button>
        )}
        {nextGuide ? (
          <Button className="flex-1" onClick={() => navigate(`/journey/${nextGuide}`)}>
            {t("journey.next")} →
          </Button>
        ) : (
          <Button className="flex-1" disabled={!stepDone} onClick={() => navigate("/journey")}>
            {t("journey.done")}
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview: no hero, no "start the journey" — straight to the guides list.
// ---------------------------------------------------------------------------

function GuideOverview({ t, lessonFile, progress, completedSteps, facts, learnOpen, setLearnOpen }: {
  t: TFunction;
  lessonFile: ReturnType<typeof lessonsFor>;
  progress: ProgressResponse | null;
  completedSteps: number[];
  facts: FactsResponse | null;
  learnOpen: boolean;
  setLearnOpen: (v: boolean) => void;
}) {
  const nextGuide = GUIDE_STEPS.find((s) => !completedSteps.includes(s)) ?? GUIDE_STEPS[GUIDE_STEPS.length - 1];
  const doneCount = GUIDE_STEPS.filter((s) => completedSteps.includes(s)).length;
  // All background explanations live here: step 0 (what is income tax) plus every
  // guide's learn paragraphs, moved out of the tip cards into Learn more.
  const background = [lessonFile.steps[0], ...GUIDE_STEPS.map((s) => lessonFile.steps[s])].filter(Boolean);

  return (
    <div className="space-y-4">
      <div>
        <div className="flex justify-between text-xs font-semibold text-ink-soft">
          <span>{t("journey.completedSteps", { count: doneCount, total: GUIDE_STEPS.length })}</span>
        </div>
        <div className="mt-1.5 flex gap-1">
          {GUIDE_STEPS.map((s) => (
            <div key={s} className={`h-1.5 flex-1 rounded-full ${completedSteps.includes(s) ? "bg-brand-600" : "bg-stone-200"}`} />
          ))}
        </div>
      </div>

      {facts && !facts.file.facts.filing_threshold.verified && (
        <p className="text-xs text-amber-700">⚠️ {t("journey.checkWithLhdn")}</p>
      )}

      <div className="card divide-y divide-stone-100 p-2">
        {GUIDE_STEPS.map((step) => {
          const lesson = lessonFile.steps[step];
          const done = completedSteps.includes(step);
          const isNext = step === nextGuide && !done;
          return (
            <button
              key={step}
              onClick={() => navigate(`/journey/${step}`)}
              className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-brand-50 ${isNext ? "ring-2 ring-brand-300" : ""}`}
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${done ? "bg-brand-600 text-white" : isNext ? "bg-brand-100 text-brand-700" : "bg-stone-100 text-ink-soft"}`}>
                {done ? "✓" : GUIDE_STEPS.indexOf(step) + 1}
              </span>
              <span className="flex-1">
                <span className="block text-sm font-bold text-ink">{lesson.title}</span>
                <span className="block text-xs text-ink-faint">{t("journey.timeEstimate", { minutes: lesson.minutes })}</span>
              </span>
              {isNext && <span className="chip bg-brand-600 text-white">{t("journey.next")}</span>}
            </button>
          );
        })}
      </div>

      {/* Optional reading, at the bottom: smaller, with the LHDN mark. */}
      <button
        type="button"
        onClick={() => setLearnOpen(true)}
        className="flex w-full items-center justify-between rounded-xl border border-stone-200 bg-white/70 px-3 py-2 text-left transition-colors hover:bg-brand-50"
      >
        <span className="flex items-center gap-2 text-xs font-semibold text-ink-soft">
          <img src={lhdnLogo} alt="" className="h-5 w-5 shrink-0 rounded-sm object-contain" />
          {t("journey.learnMoreTitle")}
        </span>
        <span className="text-[11px] font-bold text-brand-700">{t("journey.learnMoreButton")}</span>
      </button>

      {learnOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/30 p-4 backdrop-blur-sm sm:items-center" onClick={() => setLearnOpen(false)}>
          <div className="card max-h-[80vh] w-full max-w-md overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2.5">
              <img src={lhdnLogo} alt="" className="h-7 w-7 shrink-0 object-contain" />
              <h3 className="text-lg font-extrabold text-ink">{t("journey.learnMoreTitle")}</h3>
            </div>
            {background.map((lesson) => (
              <div key={lesson.step} className="mt-4 first:mt-3">
                {lesson.step !== 0 && <h4 className="label-base">{lesson.title}</h4>}
                <div className="space-y-2.5 text-base leading-relaxed text-ink-soft">
                  {lesson.learn.map((para, i) => (
                    <RichText key={i} text={para} />
                  ))}
                </div>
              </div>
            ))}
            <Button className="mt-4 w-full" onClick={() => setLearnOpen(false)}>
              {t("journey.done")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The DO section per step — one action each, "Next" enabled after acting.
// ---------------------------------------------------------------------------

function GuideDo({ lesson, t, ea, eaVersion, onEaSaved, onActed }: {
  lesson: Lesson;
  t: TFunction;
  ea: EaRecord | null;
  eaVersion: number;
  onEaSaved: () => void;
  onActed: () => void;
}) {
  const { t: tt } = useTranslation();

  // Step 2: get + save your TIN.
  if (lesson.step === 2) {
    return <TinCard onActed={onActed} />;
  }

  // Step 3: portal checklist.
  if (lesson.step === 3) {
    return (
      <div className="card p-5">
        <h3 className="label-base">DO</h3>
        <ul className="space-y-2 text-sm text-ink-soft">
          <li>✓ <Term k="tin" /></li>
          <li>✓ MyTax digital certificate login</li>
        </ul>
        <p className="mt-3 text-sm">
          <a
            href="https://mytax.hasil.gov.my/"
            target="_blank"
            rel="noreferrer"
            className="font-bold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >
            {tt("journey.openMytax")}
          </a>
        </p>
        <ConfirmDo onActed={onActed} />
      </div>
    );
  }

  // Step 4: the EA decoder.
  if (lesson.action.kind === "ea") {
    return (
      <div className="space-y-3">
        <EaDecoder
          saved={ea ? { employerName: ea.employerName, grossSalarySen: ea.grossSalarySen, pcbPaidSen: ea.pcbPaidSen, source: ea.source } : null}
          onSaved={() => {
            onEaSaved();
            onActed();
          }}
        />
        <Button variant="ghost" className="w-full" onClick={onActed}>
          {t("journey.markComplete")}
        </Button>
      </div>
    );
  }

  // Step 5: reliefs pulled from the user's receipt history + the 报账 claim pack builder.
  if (lesson.action.kind === "waterfall") {
    return (
      <div className="space-y-4">
        <ReliefHistory onActed={onActed} />
        <ClaimPacks />
      </div>
    );
  }

  // Step 6: the "Pay or refund?" estimate + pre-filing check + cheat sheet.
  if (lesson.action.kind === "estimate") {
    return (
      <div className="space-y-4">
        <PayOrRefund refreshKey={eaVersion} />
        <PrefilingCheck refreshKey={eaVersion} />
        <CheatSheet refreshKey={eaVersion} />
        <Button variant="ghost" className="w-full" onClick={onActed}>
          {t("journey.markComplete")}
        </Button>
      </div>
    );
  }

  // Step 7: the year summary lives on the dashboard.
  if (lesson.action.kind === "summary") {
    return (
      <div className="card p-5">
        <h3 className="label-base">DO</h3>
        <p className="text-sm text-ink-soft">{tt("journey.summaryHint")}</p>
        <Button className="mt-3 w-full" onClick={() => { onActed(); navigate("/dashboard"); }}>
          📊 {tt("journey.goDashboard")}
        </Button>
      </div>
    );
  }

  return null;
}

/** Small "I've done this" that completes the step and moves on. */
function ConfirmDo({ onActed }: { onActed: () => void }) {
  const { t } = useTranslation();
  return (
    <Button className="mt-4 w-full" onClick={onActed}>
      {t("journey.markComplete")}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Step 5: reliefs found in the user's receipt history.
// ---------------------------------------------------------------------------

function ReliefHistory({ onActed }: { onActed: () => void }) {
  const { t } = useTranslation();
  const { version } = useAppState();
  const [records, setRecords] = useState<ReliefRecord[] | null>(null);
  const [summary, setSummary] = useState<{ reliefSen: number; possibleReliefSen: number; receiptsCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acted, setActed] = useState(false);

  useEffect(() => {
    api.reliefs(2026).then(setRecords).catch((e: Error) => setError(e.message));
    api.summary(2026).then(setSummary).catch(() => setSummary(null));
  }, [version]);

  const done = acted;
  const confirm = () => {
    setActed(true);
    onActed();
  };

  return (
    <div className="space-y-4">
      {error && <ErrorBanner message={error} onRetry={() => setError(null)} />}
      {!records ? (
        <div className="card p-8 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
        </div>
      ) : records.length === 0 ? (
        <div className="card p-5">
          <p className="text-sm text-ink-soft">{t("journey.reliefEmpty")}</p>
          <Button className="mt-3 w-full" onClick={() => { confirm(); navigate("/snap"); }}>
            📷 {t("journey.goSnap")}
          </Button>
        </div>
      ) : (
        <div className="card p-5">
          <h3 className="label-base">{t("journey.reliefFoundTitle")}</h3>
          {summary && (
            <p className="text-sm font-bold text-violet-700">
              {formatRM(summary.reliefSen)} {t("journey.reliefConfirmed")}
              {summary.possibleReliefSen > 0 && (
                <span className="font-semibold text-violet-400"> · +{formatRM(summary.possibleReliefSen)} {t("journey.reliefPossible")}</span>
              )}
            </p>
          )}
          {summary && summary.possibleReliefSen > 0 && (
            <p className="mt-2 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
              📎 {t("journey.keepReceiptReminder", { amount: formatRM(summary.possibleReliefSen) })}
            </p>
          )}
          <ul className="mt-3 divide-y divide-stone-100">
            {records.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{r.merchantName ?? t(`cheatsheet.labels.receipt_relief`)}</p>
                  <p className="text-[11px] text-ink-faint">
                    {poolLabel(r.poolCode, r.itemCode)} · {reliefStatus(r.status)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatRM(r.amountSen)}</span>
              </li>
            ))}
          </ul>
          <Button variant="ghost" className="mt-3 w-full" onClick={() => navigate("/receipts")}>
            {t("journey.viewReceipts")}
          </Button>
          <Button className="mt-2 w-full" variant={done ? "secondary" : "primary"} onClick={confirm}>
            {done ? `✓ ${t("journey.completed")}` : t("journey.markComplete")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Human label for a relief pool (config names are English; that's the taxonomy). */
function poolLabel(poolCode: string, itemCode: string): string {
  const POOLS: Record<string, string> = {
    MEDICAL_SELF_FAMILY: "Medical",
    PARENT_CARE: "Parent care",
    LIFESTYLE: "Lifestyle",
    SPORTS: "Sports",
    EDUCATION_SELF: "Education",
    CHILDCARE: "Childcare",
    GREEN: "Green",
    TOURISM: "Tourism",
    DISABILITY_EQUIPMENT: "Equipment",
    BREASTFEEDING: "Breastfeeding",
  };
  void itemCode;
  return POOLS[poolCode] ?? poolCode;
}

function reliefStatus(status: string): string {
  const KEY: Record<string, string> = {
    planned: "possible",
    kept: "confirmed",
    filed: "filed",
    cancelled: "cancelled",
  };
  return KEY[status] ?? status;
}

// ---------------------------------------------------------------------------
// TIN: save locally, copy, official link.
// ---------------------------------------------------------------------------

function TinCard({ onActed }: { onActed: () => void }) {
  const { t } = useTranslation();
  const [tin, setTin] = useState("");
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    try {
      setTin(window.localStorage.getItem(TIN_STORAGE_KEY) ?? "");
    } catch {
      // private browsing: no persistence, still usable in memory
    }
  }, []);

  const save = () => {
    const clean = tin.trim();
    if (!clean) return;
    try {
      window.localStorage.setItem(TIN_STORAGE_KEY, clean);
    } catch {
      // ignore; keep in memory
    }
    setSaved(true);
    onActed();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tin.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="card p-5">
      <h3 className="label-base">DO</h3>
      <p className="text-sm text-ink-soft">{t("journey.tinHint")}</p>
      <p className="mt-2">
        <a
          href="https://www.hasil.gov.my/en/individu/pendaftaran/"
          target="_blank"
          rel="noreferrer"
          className="font-bold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
        >
          {t("journey.getTinLink")}
        </a>
      </p>
      {/* A page can't tell whether another site's link is broken, so the fallback is always shown. */}
      <p className="mt-1 text-xs text-ink-soft">
        {t("journey.tinFallback")}{" "}
        <a
          href="https://mytax.hasil.gov.my/"
          target="_blank"
          rel="noreferrer"
          className="font-bold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
        >
          {t("journey.tinFallbackLink")}
        </a>
      </p>
      <div className="mt-3 flex gap-2">
        <input
          className="input-base flex-1"
          value={tin}
          onChange={(e) => {
            setTin(e.target.value);
            setSaved(false);
          }}
          placeholder={t("journey.tinPlaceholder")}
          inputMode="numeric"
        />
        {tin.trim() && (
          <Button variant="secondary" onClick={copy}>
            {copied ? t("actions.copied") : t("actions.copy")}
          </Button>
        )}
      </div>
      <Button className="mt-3 w-full" disabled={!tin.trim()} onClick={save}>
        {saved ? `✓ ${t("journey.tinSaved")}` : t("actions.save")}
      </Button>
      <p className="mt-2 text-xs text-ink-faint">🔒 {t("journey.tinLocalOnly")}</p>
    </div>
  );
}

/** Step 6 check: the pre-filing gate (kept simple until Phase 3 builds R1-R6). */
function CheckSection({ t, onDone, done }: { t: TFunction; onDone: () => void; done: boolean }) {
  return (
    <div className="card p-5">
      <h3 className="label-base">✓ CHECK</h3>
      <Button className="mt-2 w-full" variant={done ? "secondary" : "primary"} onClick={onDone}>
        {done ? `✓ ${t("journey.completed")}` : t("journey.markComplete")}
      </Button>
    </div>
  );
}
