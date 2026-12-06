/**
 * Lesson content for the 8-step journey (proposal section 5). Lesson copy lives here,
 * never in components; numbers and rules come from tax_facts.json via /api/tax/facts.
 * Learn paragraphs may embed <Term k="pcb"/> markup: rendered as tap-to-explain.
 */
import en from "./lessons.en.json";
import ms from "./lessons.ms.json";
import zh from "./lessons.zh.json";

export type CheckKind = "quiz" | "threshold" | "confirm" | "prefiling";
export type ActionKind = "language" | "income" | "checklist" | "ea" | "waterfall" | "estimate" | "summary";

export interface LessonCheck {
  kind: CheckKind;
  question?: string;
  options?: string[];
  answerIndex?: number;
  /** Fact id from tax_facts.json that the check depends on (may be unverified). */
  factId?: string;
  note?: string;
}

export interface LessonAction {
  kind: ActionKind;
  factId?: string;
}

export interface Lesson {
  step: number;
  title: string;
  minutes: number;
  learnTitle: string;
  learn: string[];
  why: string;
  check: LessonCheck;
  action: LessonAction;
  /** Fact ids from tax_facts.json used by this lesson. */
  facts: string[];
  source_url: string;
  last_checked: string;
}

export interface LessonFile {
  version: number;
  language: string;
  translationNote: string;
  steps: Lesson[];
}

// JSON has no literal types, so the parsed shape is asserted after a structural check at startup.
const FILES: Record<string, LessonFile> = { en, ms, zh } as Record<string, LessonFile>;
export function lessonsFor(lang: string): LessonFile {
  return FILES[lang] ?? FILES.en;
}

export const JOURNEY_TOTAL = 8;
