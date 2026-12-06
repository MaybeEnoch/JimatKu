/**
 * The v3 journey: 8 steps, Learn → Do → Check. Progress lives in lesson_progress via
 * /api/progress so the user resumes where they left. Lesson text comes from
 * content/lessons.{lang}.json; every tax term is tap-to-explain (Term).
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { api } from "../api/client";
import type { EaRecord } from "../api/client";
import { Button, ErrorBanner, Pill } from "../components/ui";
import { Term } from "../components/Term";
import EaDecoder from "../components/EaDecoder";
import PayOrRefund from "../components/PayOrRefund";
import CheatSheet from "../components/CheatSheet";
import { lessonsFor, JOURNEY_TOTAL, type Lesson } from "../content/lessons";
import { useAppState } from "../lib/appState";
import { navigate } from "../lib/router";
import { formatRM } from "../lib/format";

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

/** Render a learn paragraph, expanding <Term k="..."/> into tap-to-explain words. */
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
  const { profile, version } = useAppState();
  const lang = i18n.language;
  const lessonFile = lessonsFor(lang);
  const [progress, setProgress] = useState<ProgressResponse | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);
  const [facts, setFacts] = useState<FactsResponse | null>(null);
  const [quizAnswer, setQuizAnswer] = useState<number | null>(null);
  const [incomeInput, setIncomeInput] = useState("");
  // Classification, not the translated string, so a language switch re-renders it correctly.
  const [thresholdResult, setThresholdResult] = useState<{ kind: "must_file" | "borderline" | "not_required"; incomeSen: number; thresholdSen: number } | null>(null);
  const [ea, setEa] = useState<EaRecord | null>(null);
  /** Bumps the estimate/cheatsheet when the EA record changes. */
  const [eaVersion, setEaVersion] = useState(0);

  useEffect(() => {
    api.progress().then(setProgress).catch((e: Error) => setProgressError(e.message));
    api.taxFacts().then(setFacts).catch(() => setFacts(null));
    api.ea().then((r) => setEa(r.ea)).catch(() => setEa(null));
  }, [version]);

  const current = stepParam ?? progress?.nextStep ?? 0;
  const lesson: Lesson | undefined = lessonFile.steps[current];
  const completedSteps = progress?.steps.map((s) => s.step) ?? [];

  const markComplete = async (step: number) => {
    try {
      const p = await api.completeStep(step);
      setProgress(p);
    } catch (e) {
      setProgressError((e as Error).message);
    }
  };

  // Step 1 "Do": check the yearly income against the filing threshold from config.
  const checkThreshold = () => {
    if (!facts || !incomeInput.trim()) return;
    const income = Number(incomeInput) * 100;
    const threshold = facts.facts.filingThresholdSen;
    if (income > threshold) {
      setThresholdResult({ kind: "must_file", incomeSen: income, thresholdSen: threshold });
    } else if (income === threshold) {
      setThresholdResult({ kind: "borderline", incomeSen: income, thresholdSen: threshold });
    } else {
      setThresholdResult({ kind: "not_required", incomeSen: income, thresholdSen: threshold });
    }
  };

  if (progressError && !progress) {
    return <ErrorBanner message={progressError} onRetry={() => setProgressError(null)} />;
  }

  if (stepParam === undefined) {
    return <Overview {...{ t, lessonFile, progress, completedSteps, facts }} />;
  }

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
  const nextStep = lesson.step + 1;
  const isLast = lesson.step === JOURNEY_TOTAL - 1;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button size="sm" variant="ghost" onClick={() => navigate("/journey")}>
          ← {t("journey.back")}
        </Button>
        <span className="chip bg-brand-50 text-brand-700">{t("journey.stepOf", { step: lesson.step, total: JOURNEY_TOTAL })}</span>
      </div>

      <ProgressBar completed={completedSteps.length} total={JOURNEY_TOTAL} t={t} />

      <div className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-ink">{lesson.title}</h2>
            <p className="mt-0.5 text-xs font-medium text-ink-faint">
              {t("journey.timeEstimate", { minutes: lesson.minutes })}
            </p>
          </div>
          {stepDone && <Pill tone="success">{t("journey.completed")}</Pill>}
        </div>

        <h3 className="label-base mt-4">{lesson.learnTitle}</h3>
        <div className="space-y-2.5 text-base text-ink-soft">
          {lesson.learn.map((para, i) => (
            <RichText key={i} text={para} />
          ))}
        </div>

        <p className="mt-4 rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800">
          💡 {lesson.why}
        </p>
      </div>

      <DoSection
        lesson={lesson}
        t={t}
        incomeInput={incomeInput}
        setIncomeInput={setIncomeInput}
        thresholdResult={thresholdResult}
        checkThreshold={checkThreshold}
        facts={facts}
        ea={ea}
        eaVersion={eaVersion}
        onEaSaved={() => {
          api.ea().then((r) => setEa(r.ea)).catch(() => {});
          setEaVersion((v) => v + 1);
        }}
      />

      <CheckSection lesson={lesson} t={t} quizAnswer={quizAnswer} setQuizAnswer={setQuizAnswer} markComplete={markComplete} stepDone={stepDone} />

      <FactsFooter lesson={lesson} facts={facts} t={t} />

      <div className="flex gap-2">
        {lesson.step > 0 && (
          <Button variant="secondary" className="flex-1" onClick={() => navigate(`/journey/${lesson.step - 1}`)}>
            ← {t("journey.back")}
          </Button>
        )}
        {isLast ? (
          <Button className="flex-1" disabled={!stepDone} onClick={() => navigate("/journey")}>
            {t("journey.done")}
          </Button>
        ) : (
          <Button className="flex-1" onClick={() => navigate(`/journey/${nextStep}`)}>
            {t("journey.next")} →
          </Button>
        )}
      </div>

      {progressError && <ErrorBanner message={progressError} onRetry={() => setProgressError(null)} />}
    </div>
  );
}

function ProgressBar({ completed, total, t }: { completed: number; total: number; t: TFunction }) {
  return (
    <div>
      <div className="flex justify-between text-xs font-semibold text-ink-soft">
        <span>{t("journey.completedSteps", { count: completed, total })}</span>
      </div>
      <div className="mt-1.5 flex gap-1">
        {Array.from({ length: total }, (_, i) => (
          <div key={i} className={`h-1.5 flex-1 rounded-full ${i < completed ? "bg-brand-600" : "bg-stone-200"}`} />
        ))}
      </div>
    </div>
  );
}

function Overview({ t, lessonFile, progress, completedSteps, facts }: {
  t: TFunction;
  lessonFile: ReturnType<typeof lessonsFor>;
  progress: ProgressResponse | null;
  completedSteps: number[];
  facts: FactsResponse | null;
}) {
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="text-2xl font-extrabold text-ink">{t("journey.title")}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t("journey.subtitle")}</p>
        <div className="mt-4">
          <ProgressBar completed={completedSteps.length} total={JOURNEY_TOTAL} t={t} />
        </div>
        {completedSteps.length === JOURNEY_TOTAL ? (
          <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">🎉 {t("journey.allDone")}</p>
        ) : (
          <Button className="mt-4 w-full" onClick={() => navigate(`/journey/${progress?.nextStep ?? 0}`)}>
            {completedSteps.length === 0 ? t("journey.start") : t("journey.resume", { step: progress?.nextStep ?? 0 })}
          </Button>
        )}
        {facts && !facts.file.facts.filing_threshold.verified && (
          <p className="mt-3 text-xs text-amber-700">⚠️ {t("journey.checkWithLhdn")}</p>
        )}
      </div>

      <div className="card divide-y divide-stone-100 p-2">
        {lessonFile.steps.map((lesson) => {
          const done = completedSteps.includes(lesson.step);
          return (
            <button
              key={lesson.step}
              onClick={() => navigate(`/journey/${lesson.step}`)}
              className="flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-brand-50"
            >
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${done ? "bg-brand-600 text-white" : "bg-stone-100 text-ink-soft"}`}>
                {done ? "✓" : lesson.step}
              </span>
              <span className="flex-1">
                <span className="block text-sm font-bold text-ink">{lesson.title}</span>
                <span className="block text-xs text-ink-faint">{t("journey.timeEstimate", { minutes: lesson.minutes })}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DoSection({ lesson, t, incomeInput, setIncomeInput, thresholdResult, checkThreshold, facts, ea, eaVersion, onEaSaved }: {
  lesson: Lesson;
  t: TFunction;
  incomeInput: string;
  setIncomeInput: (v: string) => void;
  thresholdResult: { kind: "must_file" | "borderline" | "not_required"; incomeSen: number; thresholdSen: number } | null;
  checkThreshold: () => void;
  facts: FactsResponse | null;
  ea: EaRecord | null;
  eaVersion: number;
  onEaSaved: () => void;
}) {
  const { t: tt } = useTranslation();

  // Step 4: the EA decoder (upload / sample / manual → confirm).
  if (lesson.action.kind === "ea") {
    return (
      <EaDecoder
        saved={ea ? { employerName: ea.employerName, grossSalarySen: ea.grossSalarySen, pcbPaidSen: ea.pcbPaidSen, source: ea.source } : null}
        onSaved={onEaSaved}
      />
    );
  }

  // Step 6: the "Pay or refund?" estimate with the band chart and what-changed panel.
  if (lesson.action.kind === "estimate") {
    return (
      <div className="space-y-4">
        <PayOrRefund refreshKey={eaVersion} />
        <CheatSheet refreshKey={eaVersion} />
      </div>
    );
  }

  // Step 5: snap receipts — the existing waterfall lives on the Snap tab.
  if (lesson.action.kind === "waterfall") {
    return (
      <div className="card p-5">
        <h3 className="label-base">DO</h3>
        <p className="text-sm text-ink-soft">{tt("journey.waterfallHint")}</p>
        <Button className="mt-3 w-full" onClick={() => navigate("/snap")}>
          📷 {tt("journey.goSnap")}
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
        <Button className="mt-3 w-full" onClick={() => navigate("/dashboard")}>
          📊 {tt("journey.goDashboard")}
        </Button>
      </div>
    );
  }

  if (lesson.action.kind === "income") {
    return (
      <div className="card p-5">
        <h3 className="label-base">DO</h3>
        <p className="text-sm text-ink-soft">{lesson.check.question ?? ""}</p>
        <div className="mt-3 flex gap-2">
          <input
            className="input-base flex-1"
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="RM"
            value={incomeInput}
            onChange={(e) => setIncomeInput(e.target.value)}
          />
          <Button onClick={checkThreshold}>{t("actions.save")}</Button>
        </div>
        {thresholdResult && (
          <p className="mt-3 rounded-xl bg-stone-50 p-3 text-sm font-semibold text-ink">
            {t(`journey.threshold.${thresholdResult.kind === "must_file" ? "mustFile" : thresholdResult.kind === "not_required" ? "notRequired" : "borderline"}`, {
              income: formatRM(thresholdResult.incomeSen),
              threshold: formatRM(thresholdResult.thresholdSen),
            })}
          </p>
        )}
        {facts && (
          <p className="mt-2 text-xs text-ink-faint">
            {t("journey.lastChecked", { date: facts.file.facts.filing_threshold.last_checked })} ·{" "}
            <a className="underline" href={facts.file.facts.filing_threshold.source_url} target="_blank" rel="noreferrer">
              {t("actions.openLink")}
            </a>
          </p>
        )}
      </div>
    );
  }
  return null;
}

function CheckSection({ lesson, t, quizAnswer, setQuizAnswer, markComplete, stepDone }: {
  lesson: Lesson;
  t: TFunction;
  quizAnswer: number | null;
  setQuizAnswer: (v: number | null) => void;
  markComplete: (step: number) => Promise<void>;
  stepDone: boolean;
}) {
  if (lesson.check.kind === "quiz") {
    const correct = quizAnswer === lesson.check.answerIndex;
    return (
      <div className="card p-5">
        <h3 className="label-base">✓ {t("journey.quizQuestion")}</h3>
        <p className="text-sm font-semibold text-ink">{lesson.check.question}</p>
        <div className="mt-3 space-y-2">
          {(lesson.check.options ?? []).map((option, i) => (
            <button
              key={i}
              onClick={() => setQuizAnswer(i)}
              className={`w-full rounded-xl border p-3 text-left text-sm font-medium transition-colors ${
                quizAnswer === i
                  ? correct
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-stone-200 bg-white text-ink hover:bg-stone-50"
              }`}
            >
              {option}
            </button>
          ))}
        </div>
        {quizAnswer !== null && (
          <p className={`mt-3 text-sm font-semibold ${correct ? "text-emerald-600" : "text-amber-600"}`}>
            {correct ? t("journey.quizCorrect") : t("journey.quizIncorrect")}
          </p>
        )}
        <Button className="mt-4 w-full" disabled={!correct} onClick={() => markComplete(lesson.step)}>
          {stepDone ? t("journey.completed") : t("journey.markComplete")}
        </Button>
      </div>
    );
  }

  if (lesson.check.kind === "confirm") {
    return (
      <div className="card p-5">
        <h3 className="label-base">✓ CHECK</h3>
        <p className="text-sm font-semibold text-ink">{lesson.check.question}</p>
        <Button className="mt-4 w-full" variant={stepDone ? "secondary" : "primary"} onClick={() => markComplete(lesson.step)}>
          {stepDone ? `✓ ${t("journey.completed")}` : t("journey.markComplete")}
        </Button>
      </div>
    );
  }

  return (
    <div className="card p-5">
      <h3 className="label-base">✓ CHECK</h3>
      <p className="text-sm text-ink-soft">{lesson.check.note ?? lesson.check.question ?? ""}</p>
      <Button className="mt-4 w-full" variant={stepDone ? "secondary" : "primary"} onClick={() => markComplete(lesson.step)}>
        {stepDone ? `✓ ${t("journey.completed")}` : t("journey.markComplete")}
      </Button>
    </div>
  );
}

function FactsFooter({ lesson, facts, t }: {
  lesson: Lesson;
  facts: FactsResponse | null;
  t: TFunction;
}) {
  if (!facts) return null;
  const used = lesson.facts.map((id) => facts.file.facts[id]).filter(Boolean);
  if (used.length === 0) return null;
  return (
    <div className="card p-4">
      {used.map((fact) => (
        <div key={fact.label} className="flex flex-wrap items-baseline justify-between gap-2 py-1 text-xs">
          <span className="font-semibold text-ink-soft">{fact.label}</span>
          <span className="text-ink-faint">
            {t("journey.lastChecked", { date: fact.last_checked })} ·{" "}
            <a className="underline" href={fact.source_url} target="_blank" rel="noreferrer">
              {t("actions.openLink")}
            </a>
            {!fact.verified && <span className="ml-1 font-bold text-amber-600"> · {t("journey.checkWithLhdn")}</span>}
          </span>
        </div>
      ))}
      <p className="mt-2 text-xs text-ink-faint">{t("journey.estimateOnly")}</p>
    </div>
  );
}
