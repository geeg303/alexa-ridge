// M8 tutorial UI: the floating guide card, a pulsing spotlight around the button the current step is about, and the
// help card with every control. Steps and their completion checks live in src/core/tutorial.ts.
import { useEffect, useState } from "preact/hooks";
import type { TutorialStep } from "../core/tutorial";

export function TutorialCard({
  step,
  index,
  total,
  onNext,
  onSkip,
  onBack,
  canNext,
  skipLabel = "Skip tutorial",
  kind,
}: {
  step: TutorialStep;
  index: number;
  total: number;
  onNext: () => void;
  onSkip: () => void;
  onBack: () => void;
  canNext: boolean;
  /** M9: "Skip tips" for the summer steps */
  skipLabel?: string;
  /** M9: "summer" styles the card for the "Your first summer" steps */
  kind?: "summer";
}) {
  const last = index >= total - 1;
  const pct = Math.round(((index + (canNext && !step.info ? 1 : 0)) / Math.max(1, total - 1)) * 100);
  return (
    <div class={"tut-card" + (kind ? " " + kind : "")} role="dialog" aria-label="Tutorial" data-testid={kind === "summer" ? "summer-tutorial-card" : "tutorial-card"}>
      <div class="tut-top">
        <span class="tut-count">
          Step {index + 1} of {total}
        </span>
        <button class="tut-skip" onClick={onSkip} data-testid="tutorial-skip" title="Close the guide (restart it any time from ❔ Help)">
          {skipLabel}
        </button>
      </div>
      <div class="tut-progress" data-testid="tutorial-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)}>
        <i style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
      <h3 class="tut-title">{step.title}</h3>
      <p class="tut-text">{step.text}</p>
      {step.hint && <p class="tut-hint">💡 {step.hint}</p>}
      {!step.info && (
        <p class={"tut-status" + (canNext ? " ok" : "")}>{canNext ? "✓ Nicely done!" : "Waiting for you to try it…"}</p>
      )}
      <div class="tut-buttons">
        <button onClick={onBack} disabled={index === 0} data-testid="tutorial-back">
          ← Back
        </button>
        <div class="spacer" />
        <button class="primary" onClick={onNext} disabled={!canNext} data-testid="tutorial-next">
          {last ? "Finish ✓" : index === 0 ? "Let's go →" : "Next →"}
        </button>
      </div>
    </div>
  );
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The first element of a "a,b,c" testid list that is actually on screen. */
function findTarget(target: string): Box | null {
  for (const id of target.split(",").map((t) => t.trim()).filter(Boolean)) {
    const el = document.querySelector(`[data-testid="${CSS.escape(id)}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }
  return null;
}

/** A pulsing ring around [data-testid=target] (comma-separated fallbacks allowed); hidden when nothing matches. */
export function Spotlight({ target }: { target?: string }) {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!target) {
      setBox(null);
      return;
    }
    const tick = () =>
      setBox((old) => {
        const b = findTarget(target);
        if (!b || !old) return b;
        return b.x === old.x && b.y === old.y && b.w === old.w && b.h === old.h ? old : b;
      });
    tick();
    const t = window.setInterval(tick, 250);
    return () => window.clearInterval(t);
  }, [target]);
  if (!box) return null;
  const pad = 5;
  return (
    <div
      class="tut-spot"
      data-testid="tutorial-spotlight"
      aria-hidden="true"
      style={{ left: `${box.x - pad}px`, top: `${box.y - pad}px`, width: `${box.w + pad * 2}px`, height: `${box.h + pad * 2}px` }}
    />
  );
}

/** A small button that opens the help card (put it in the top bar). */
export function HelpButton({ onClick }: { onClick: () => void }) {
  return (
    <button class="tut-help-btn" onClick={onClick} title="Controls and the tutorial" aria-label="Controls and the tutorial" data-testid="help-toggle">
      <b>?</b>
    </button>
  );
}

const CONTROLS: [string, string][] = [
  ["Turn the view", "Hold the right mouse button and drag"],
  ["Slide around", "W A S D or the arrow keys, or drag with the middle mouse button"],
  ["Zoom", "Mouse wheel"],
  ["Turn in quarter steps", "Q and E"],
  ["Enter / leave a lot", "Tab, or “Build on this lot” / “⌂ Village”"],
  ["Mountain view", "M, or “⛰ Mountain” at the top"],
  ["Turn the thing you're placing", "R"],
  ["Flip a door or window", "F"],
  ["Wall view (up, cutaway, down)", "C"],
  ["Change floor", "Page Up / Page Down, or ▲ ▼ at the top"],
  ["Copy a style or object", "Ctrl+click"],
  ["Undo / redo", "Ctrl+Z / Ctrl+Y"],
  ["Cancel the current tool", "Esc (Esc again goes back)"],
  ["Pause / restart the clock", "Space"],
  ["Game speed", "1, 2, 3, 4 (4 = fast-forward)"],
  ["Frame stats", "F3"],
];

const TIPS = [
  "The cursor shows the price before you click; red means you can't place it there or can't afford it.",
  "Rooms make businesses: kitchen + dining room + register = restaurant, lobby + 4 guest rooms = hotel.",
  "Lifts: click the bottom station, then the top. Trails: drag down the hill from a lift's top.",
  "▶ starts the clock and ⏩ fast-forwards a day in a few seconds. 📊 Resort shows guests and money.",
  "The game saves by itself. Save, Load, Export and New game are in the Game menu at the top right.",
  "Summer: paint hiking (🥾) and bike (🚵) trails, open a bike lift, and dig a lake with Terrain → Lake. Operations has the summer prices.",
];

export function HelpCard({ onClose, onRestartTutorial }: { onClose: () => void; onRestartTutorial: () => void }) {
  return (
    <div class="tut-help" role="dialog" aria-label="Help" data-testid="help-card">
      <div class="tut-top">
        <h3 class="tut-title">Controls</h3>
        <div class="spacer" />
        <button onClick={onClose} data-testid="help-close" title="Close" aria-label="Close">
          ✕
        </button>
      </div>
      <table class="tut-keys">
        <tbody>
          {CONTROLS.map(([what, how]) => (
            <tr>
              <td>{what}</td>
              <td>
                <b>{how}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul class="tut-tips">
        {TIPS.map((t) => (
          <li>{t}</li>
        ))}
      </ul>
      <div class="tut-buttons">
        <button class="primary" onClick={onRestartTutorial} data-testid="help-restart-tutorial">
          ↺ Start the tutorial again
        </button>
      </div>
    </div>
  );
}
