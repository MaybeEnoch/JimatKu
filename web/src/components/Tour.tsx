import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { navigate, parseRoute } from "../lib/router";
import { START_TOUR, TOUR_STEPS as steps, dentalReceiptPath, setTourSeen, tourSeen } from "../lib/tour";
import { XIcon } from "./Icons";
import { Button } from "./ui";

const PAD = 8;
const GAP = 14;
/** A step whose element has not appeared by then is skipped. */
const WAIT_MS = 5000;
/** The dental receipt may still be on its way in a Demo that has just been created. */
const RECEIPT_WAIT_MS = 30_000;
/** After this long without the element, the card shows anyway, so the screen is never just grey. */
const SLOW_MS = 700;

/** Opens by itself the first time, whenever the Demo profile is picked, and on request. Mounted only for the Demo profile. */
export default function Tour() {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    const start = () => setRunning(true);
    if (!tourSeen() && parseRoute(window.location.hash).name === "home") start();
    window.addEventListener(START_TOUR, start);
    return () => window.removeEventListener(START_TOUR, start);
  }, []);
  return running && createPortal(<Running onEnd={() => setRunning(false)} />, document.body);
}

type Box = { top: number; left: number; width: number; height: number };

function Running({ onEnd }: { onEnd: () => void }) {
  const { t } = useTranslation();
  const [at, setAt] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [slow, setSlow] = useState(false);
  const [cardHeight, setCardHeight] = useState(0);
  const dir = useRef<1 | -1>(1);
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const end = useRef(onEnd);
  end.current = onEnd;
  const before = useRef(document.activeElement as HTMLElement | null);
  const step = steps[at];
  const [receipt, setReceipt] = useState<string | null>(null);
  const path = step.path ?? receipt;
  const last = at === steps.length - 1;

  const go = (d: 1 | -1) => {
    dir.current = d;
    if (d === 1 && last) {
      navigate("/home");
      end.current();
    } else setAt((i) => Math.max(0, i + d));
  };
  const skip = useRef(go);
  skip.current = go;

  // Once shown, a page refresh does not open it again.
  useEffect(() => setTourSeen(true), []);

  // A Demo that has just been created is still filling up, so keep looking for its dental receipt.
  useEffect(() => {
    if (receipt) return;
    let live = true;
    const look = () => void dentalReceiptPath().then((p) => live && p && setReceipt(p)).catch(() => {});
    look();
    const timer = setInterval(look, 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [receipt]);

  // Open the step's page, wait for its element, then follow it while the page moves or loads.
  useEffect(() => {
    setBox(null);
    setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_MS);
    if (path) navigate(path);
    // Without the receipt, its second step has nothing more to wait for.
    const wait = path ? WAIT_MS : step.id === "why" ? 0 : RECEIPT_WAIT_MS;
    const started = performance.now();
    let found: Element | null = null;
    let frame = 0;
    const follow = () => {
      const el = document.querySelector(`[data-tour="${step.target}"]`);
      const r = el?.getBoundingClientRect();
      if (el && r && r.height > 0) {
        if (el !== found) {
          found = el;
          // Tall sections line up under the header; the rest sits in the upper part, leaving room for the card.
          if (!el.closest(".fixed")) window.scrollTo({ top: window.scrollY + r.top - 96 });
        } else {
          setBox((b) => (b && b.top === r.top && b.left === r.left && b.width === r.width && b.height === r.height ? b : { top: r.top, left: r.left, width: r.width, height: r.height }));
        }
      } else if (!found && performance.now() - started > wait) {
        skip.current(at === 0 ? 1 : dir.current);
        return;
      }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(slowTimer);
    };
  }, [step, at, path]);

  const shown = box !== null || slow;
  useLayoutEffect(() => {
    if (!shown) return;
    setCardHeight(card.current?.offsetHeight ?? 0);
    next.current?.focus({ preventScroll: true });
  }, [shown, at, box === null]);

  useEffect(() => {
    const back = before.current;
    return () => back?.focus?.({ preventScroll: true });
  }, []);

  // Only Skip, the cross or Esc end the tour. Tab stays inside the card.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && end.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const trap = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const buttons = [...(card.current?.querySelectorAll("button") ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
  };

  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const width = Math.min(360, vw - 32);
  let top = vh - cardHeight - 16;
  let left = (vw - width) / 2;
  if (box) {
    const below = box.top + box.height + PAD + GAP;
    const above = box.top - PAD - GAP - cardHeight;
    // Below the element, else above it, else over its lower end.
    if (below + cardHeight + 16 <= vh) top = below;
    else if (above >= 16) top = above;
    left = Math.min(Math.max(16, box.left + box.width / 2 - width / 2), vw - width - 16);
  }

  return (
    <div className="fixed inset-0 z-[70]" onKeyDown={trap}>
      {box ? (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-3xl ring-4 ring-brand-400"
          style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2, boxShadow: "0 0 0 4px #34d399, 0 0 0 200vmax rgb(6 24 18 / 0.62)" }}
        />
      ) : (
        <div aria-hidden className="absolute inset-0 bg-[rgb(6_24_18/0.62)]" />
      )}
      {shown && (
        <div ref={card} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body" className="absolute rounded-2xl bg-surface p-5 shadow-2xl" style={{ top, left, width }}>
          <div className="flex items-start justify-between gap-3">
            <h2 id="tour-title" className="text-lg font-extrabold leading-snug text-ink">
              {t(`tour.steps.${step.id}.title`)}
            </h2>
            <button type="button" className="-mr-2 -mt-2 rounded-lg p-2.5 text-ink-soft hover:bg-brand-50" aria-label={t("tour.close")} onClick={onEnd}>
              <XIcon className="h-5 w-5" />
            </button>
          </div>
          <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-ink-soft">
            {t(`tour.steps.${step.id}.body`)}
          </p>
          {!box && (
            <p role="status" className="mt-2 text-sm font-semibold text-brand-700">
              {t("tour.loading")}
            </p>
          )}
          <div className="mt-4 flex items-center gap-2">
            <span className="mr-auto text-xs font-semibold tabular-nums text-ink-soft">{t("tour.progress", { at: at + 1, total: steps.length })}</span>
            {at > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => go(-1)}>
                {t("tour.back")}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={onEnd}>
                {t("tour.skip")}
              </Button>
            )}
            <button ref={next} type="button" className="min-h-9 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2" onClick={() => go(1)}>
              {t(last ? "tour.done" : "tour.next")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
