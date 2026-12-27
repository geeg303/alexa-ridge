// M7 reports & operations UI: the weather badge (clock bar), the operations panel, the mountain conditions board, the
// Reports tab for the Resort panel, the end-of-season report card and alert toasts. Purely presentational: everything is
// derived from props and robust to older saves that lack the optional M7 SimState fields.
import { pressable } from "./a11y";
import { useState } from "preact/hooks";
import type { WeatherData } from "../core/catalog";
import type { Alert, DayLedger, LiftOps, Ops, Season, SeasonKind, SeasonReport, SimState, TrailSnow, TrailWet, WeatherDay, WeatherKind } from "../core/sim/types";
import type { Trail, TrailKind } from "../core/trails";
import { seasonLabel } from "../core/season";
import weatherJson from "../../data/weather.json";
import { clockText, fmtMoney, fmtMoneyShort } from "./resort";
import {
  COST_LABELS,
  INCOME_LABELS,
  KIND_ICON,
  reportKey,
  reportKind,
  seasonDateText,
  shortDate,
  summerOps,
  trailSeasonStatus,
  yearTotals,
} from "../game/summerApi";

const W = weatherJson as unknown as WeatherData;
// Defaults match data/economy.json (day.open, tickSeconds); components that need them take optional overrides.
const DEFAULT_OPEN = 480;
const DEFAULT_TICK_SECONDS = 6;

export type WeatherKinds = Record<string, { name: string; icon: string }>;

// ------------------------------------------------------------------ helpers
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const sum = (r: Record<string, number> | undefined) => (r ? Object.values(r).reduce((t, v) => t + (v || 0), 0) : 0);
const net = (l: DayLedger) => sum(l.income) - sum(l.costs);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
function addInto(into: Record<string, number>, r: Record<string, number> | undefined) {
  if (r) for (const [k, v] of Object.entries(r)) into[k] = (into[k] ?? 0) + (v || 0);
}
function topOf(r: Record<string, number> | undefined, n = 3): [string, number][] {
  return Object.entries(r ?? {})
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n);
}
const INCOME_LABEL = INCOME_LABELS;
const COST_LABEL = COST_LABELS;
function orderedKeys(r: Record<string, number>, labels: Record<string, string>): string[] {
  const known = Object.keys(labels).filter((k) => k in r);
  return [...known, ...Object.keys(r).filter((k) => !(k in labels)).sort()];
}
function Money({ n, short }: { n: number; short?: boolean }) {
  return <span class={"rs-money" + (n < 0 ? " neg" : "")}>{short ? fmtMoneyShort(n) : fmtMoney(n)}</span>;
}
function kindOf(kinds: WeatherKinds | undefined, k: WeatherKind | string | undefined) {
  if (!k) return { name: "", icon: "" };
  return kinds?.[k] ?? W.kinds[k as WeatherKind] ?? { name: cap(String(k)), icon: "❔" };
}
const tempText = (t: number | undefined) => (t === undefined || !isFinite(t) ? "–" : `${Math.round(t)}°`);
function Stars({ value }: { value: number }) {
  const v = Math.round(clamp(value || 0, 0, 5) * 2) / 2;
  return (
    <span class="rs-stars rp-stars" title={`${(value || 0).toFixed(2)} / 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span class={"rs-star " + (v >= i + 1 ? "full" : v >= i + 0.5 ? "half" : "empty")}>★</span>
      ))}
    </span>
  );
}

/** Calendar date of a season day: 'Jan 14, Winter 1' / 'Jul 2, Summer 1'. `months` (the season's month names, see
 *  summerApi seasonMonths) names the months from the opening month on; others fall back to the standard abbreviation. */
export function seasonDate(season: Season, months: string[]): string {
  return seasonDateText(season, months);
}

/** Ledger days belonging to the current season (history first, finished days only). */
function seasonDays(state: SimState): DayLedger[] {
  const s = state.season;
  if (!s) return state.history;
  const first = state.day - (s.day - 1);
  return state.history.filter((l) => l.day >= first);
}
/** Season-day label for a ledger day: date if we know the season, else 'Day N'. */
function dayLabel(state: SimState, day: number, months: string[]): string {
  const s = state.season;
  if (!s) return `Day ${day}`;
  const sd = s.day - (state.day - day);
  if (sd < 1) return `Day ${day}`;
  return shortDate(seasonDate({ ...s, day: sd }, months));
}

// ------------------------------------------------------------------ WeatherBadge
/** Snow (winter) or rain (summer) amount of a day, as text; "–" for none. */
function wetText(f: WeatherDay, summer: boolean): string {
  if (summer) return (f.rain ?? 0) >= 0.5 ? `${Math.round(f.rain ?? 0)} mm` : "–";
  return f.snowfall > 0 ? `${Math.round(f.snowfall)} cm` : "–";
}

export function WeatherBadge({
  weather,
  forecast,
  season,
  kinds,
  months,
}: {
  weather?: WeatherDay;
  forecast?: WeatherDay[];
  season?: Season;
  kinds?: WeatherKinds;
  /** month names of the current season (summerApi seasonMonths) */
  months: string[];
}) {
  const [pinned, setPinned] = useState(false);
  if (!weather) return null;
  const summer = season?.kind === "summer";
  const k = kindOf(kinds, weather.kind);
  const fc = (forecast ?? []).slice(0, 3);
  const windy = weather.wind >= W.windClose;
  const rough = weather.kind === "storm" || weather.kind === "thunder";
  return (
    <span
      class={"rp-weather" + (pinned ? " pinned" : "") + (rough ? " storm" : "") + (summer ? " summer" : "")}
      {...pressable(() => setPinned(!pinned), pinned)}
      title={`${k.name}, high ${tempText(weather.tempHigh)}C, wind ${Math.round(weather.wind)} km/h`}
      data-testid="weather-badge"
    >
      <span class="ic">{k.icon}</span>
      <b class="tp">{tempText(weather.tempHigh)}</b>
      {!summer && weather.snowfall > 0 && <span class="sn">🌨️ {Math.round(weather.snowfall)} cm</span>}
      {summer && (weather.rain ?? 0) >= 0.5 && (
        <span class="sn rain" data-testid="weather-rain">
          🌧️ {Math.round(weather.rain ?? 0)} mm
        </span>
      )}
      {windy && <span class="wd" title="Gusts are closing exposed lifts">💨</span>}
      {season && <span class="dt">{shortDate(seasonDate(season, months))}</span>}
      {season && (
        <span class={"rp-season-chip " + (summer ? "summer" : "winter")} data-testid="season-label">
          {summer ? "☀️" : "❄️"} {seasonLabel(season)}
        </span>
      )}
      <span class="rp-forecast" data-testid="weather-forecast" onClick={(e) => e.stopPropagation()}>
        <span class="hd">Today</span>
        <span class="row today">
          <span class="ic">{k.icon}</span>
          <span class="nm">{k.name}</span>
          <span class="tp">
            {tempText(weather.tempHigh)} <small>/ {tempText(weather.tempLow)}</small>
          </span>
          <span class="sn">{wetText(weather, summer)}</span>
          <span class={"wd" + (weather.wind >= W.windClose ? " hi" : "")}>💨 {Math.round(weather.wind)}</span>
        </span>
        <span class="hd">Next {fc.length ? plural(fc.length, "day") : "days"}</span>
        {fc.length ? (
          fc.map((f, i) => {
            const fk = kindOf(kinds, f.kind);
            const label = season ? shortDate(seasonDate({ ...season, day: season.day + i + 1 }, months)) : `+${i + 1} day`;
            return (
              <span class="row" data-testid={`weather-forecast-${i}`}>
                <span class="ic">{fk.icon}</span>
                <span class="nm">
                  {label}
                  <small>{fk.name}</small>
                </span>
                <span class="tp">
                  {tempText(f.tempHigh)} <small>/ {tempText(f.tempLow)}</small>
                </span>
                <span class={"sn" + (!summer && f.snowfall >= W.powderDay ? " pow" : "")}>{wetText(f, summer)}</span>
                <span class={"wd" + (f.wind >= W.windClose ? " hi" : "")}>💨 {Math.round(f.wind)}</span>
              </span>
            );
          })
        ) : (
          <span class="muted">No forecast yet.</span>
        )}
        {!summer && fc.some((f) => f.snowfall >= W.powderDay) && <span class="tip">❄ Powder day ahead: expect a crowd!</span>}
        {summer && fc.some((f) => f.kind === "thunder") && <span class="tip">⛈️ Thunderstorm ahead: chairs and gondolas stop in the afternoon.</span>}
        {summer && fc.some((f) => f.kind === "heat") && <span class="tip">🥵 Heat wave ahead: the lake will be busy.</span>}
      </span>
    </span>
  );
}

// ------------------------------------------------------------------ OpsPanel
const MAINT = [
  { label: "Low", icon: "🔧", note: "cheap, more breakdowns, slow repairs" },
  { label: "Normal", icon: "🛠️", note: "balanced" },
  { label: "High", icon: "⚙️", note: "few breakdowns, fast repairs" },
] as const;

/** Rough pass sales at a price: (baseBuyers + perStar * stars) * (fair / price) ^ elasticity. */
export function passEstimate(price: number, fair: number, rating: number): number {
  const p = W.seasonPass;
  const base = p.baseBuyers + p.perStar * clamp(rating || 0, 0, 5);
  return Math.max(0, Math.round(base * Math.pow((fair || p.fairAt) / Math.max(1, price), p.elasticity)));
}

export function OpsPanel({
  ops,
  onChange,
  liftCount,
  riskyTrails,
  passHolders,
  passFair,
  rating,
  season = "winter",
}: {
  ops: Ops;
  onChange: (o: Partial<Ops>) => void;
  liftCount: number;
  /** trails steep enough to need avalanche control */
  riskyTrails: number;
  /** current season's pass holders */
  passHolders: number;
  /** the price guests think is fair for a pass (data/weather.json seasonPass.fairAt by default) */
  passFair: number;
  /** optional resort star rating, for the pass sales estimate (default 2.5) */
  rating?: number;
  /** M9: the season the resort is in (labels the winter-only controls) */
  season?: SeasonKind;
}) {
  const sp = W.seasonPass;
  const perLift = W.breakdowns.maintenancePerLiftDay;
  const avyCost = W.avalanche.controlCostPerTrail * Math.max(0, riskyTrails);
  const price = clamp(Math.round(ops.seasonPass ?? sp.default), sp.min, sp.max);
  const setPrice = (v: number) => {
    if (!isFinite(v)) return;
    const c = clamp(Math.round(v), sp.min, sp.max);
    if (c !== ops.seasonPass) onChange({ seasonPass: c });
  };
  const est = passEstimate(price, passFair, rating ?? 2.5);
  const fair = passFair || sp.fairAt;
  const verdict = price > fair * 1.3 ? "bad" : price < fair * 0.8 ? "good" : "ok";
  return (
    <div class="rp-ops" data-testid="ops-panel">
      <div class="rp-opcard">
        <h4>🚡 Lift maintenance</h4>
        <div class="rp-maint">
          {MAINT.map((m, i) => (
            <button
              class={ops.maintenance === i ? "on" : ""}
              onClick={() => onChange({ maintenance: i as Ops["maintenance"] })}
              title={m.note}
              data-testid={`ops-maint-${i}`}
            >
              <span class="ic">{m.icon}</span>
              <b>{m.label}</b>
              <small>{fmtMoney(perLift[i] ?? 0)}/lift/day</small>
            </button>
          ))}
        </div>
        <p class="note">
          {MAINT[ops.maintenance]?.note ?? ""} · {plural(liftCount, "lift")} ≈ <b>{fmtMoney((perLift[ops.maintenance] ?? 0) * liftCount)}</b>/day
        </p>
      </div>
      <div class="rp-opcard">
        <h4>
          ⛑️ Ski patrol & snow <small class={"rp-only" + (season === "summer" ? " off" : "")} data-testid="ops-winter-only">Winter only</small>
        </h4>
        <button class={"rp-toggle" + (ops.avalancheControl ? " on" : "")} onClick={() => onChange({ avalancheControl: !ops.avalancheControl })} data-testid="ops-avy">
          <span class="knob" />
          <span class="lb">
            <b>Avalanche control</b>
            <small>
              {riskyTrails > 0
                ? `${fmtMoney(W.avalanche.controlCostPerTrail)} per risky trail on risky mornings (${plural(riskyTrails, "trail")} ≈ ${fmtMoney(avyCost)}); opens them by ${clockText(W.avalanche.openAt)}`
                : "No steep trails need it yet"}
            </small>
          </span>
        </button>
        <button class={"rp-toggle" + (ops.snowmaking ? " on" : "")} onClick={() => onChange({ snowmaking: !ops.snowmaking })} data-testid="ops-snowmaking">
          <span class="knob" />
          <span class="lb">
            <b>Overnight snowmaking</b>
            <small>
              +{W.snow.snowmakingPerGunNight} cm per gun when below {W.snow.snowmakingMaxTemp}°C · {fmtMoney(W.snow.snowmakingCostPerGunNight)} per gun-night
            </small>
          </span>
        </button>
      </div>
      <div class="rp-opcard pass">
        <h4>
          🎟️ Season pass <small class="rp-only">Winter</small>
        </h4>
        <div class="rp-pass">
          <button onClick={() => setPrice(price - 50)} disabled={price <= sp.min} data-testid="ops-pass-dec" title="-$50" aria-label="Lower the pass price by $50">
            −
          </button>
          <label>
            $
            <input
              type="number"
              min={sp.min}
              max={sp.max}
              step={10}
              value={price}
              onChange={(e) => {
                const el = e.target as HTMLInputElement;
                setPrice(parseFloat(el.value));
                el.value = String(clamp(Math.round(parseFloat(el.value) || price), sp.min, sp.max));
              }}
              data-testid="ops-pass"
            />
          </label>
          <button onClick={() => setPrice(price + 50)} disabled={price >= sp.max} data-testid="ops-pass-inc" title="+$50" aria-label="Raise the pass price by $50">
            +
          </button>
          <span class={"verdict " + verdict}>{verdict === "bad" ? "pricey" : verdict === "good" ? "a bargain" : "fair"}</span>
        </div>
        <p class="note" data-testid="ops-pass-hint">
          Sold before next season; at {fmtMoney(price)} about <b>{est}</b> holders (fair ≈ {fmtMoney(fair)}).
        </p>
        <div class="rp-holders" data-testid="ops-pass-holders">
          <span class="big">{passHolders ?? 0}</span> pass holders this season
        </div>
      </div>
      <SummerOpsCard ops={ops} onChange={onChange} season={season} />
    </div>
  );
}

/** A price with − / + buttons and a number box, clamped to [min, max]. */
function PriceBox({ value, min, max, step, onSet, testid, title }: { value: number; min: number; max: number; step: number; onSet: (v: number) => void; testid: string; title: string }) {
  const set = (v: number) => {
    if (!isFinite(v)) return;
    const c = clamp(Math.round(v), min, max);
    if (c !== value) onSet(c);
  };
  return (
    <div class="rp-pass rp-price" title={title}>
      <button onClick={() => set(value - step)} disabled={value <= min} data-testid={`${testid}-dec`} title={`-$${step}`} aria-label={`Lower by $${step}`}>
        −
      </button>
      <label>
        $
        <input
          type="number"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => {
            const el = e.target as HTMLInputElement;
            set(parseFloat(el.value));
            el.value = String(clamp(Math.round(parseFloat(el.value) || value), min, max));
          }}
          data-testid={testid}
        />
      </label>
      <button onClick={() => set(value + step)} disabled={value >= max} data-testid={`${testid}-inc`} title={`+$${step}`} aria-label={`Raise by $${step}`}>
        +
      </button>
    </div>
  );
}

const hourOpt = (h: number) => (h === 0 || h === 24 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`);

/** M9: the Summer section of Operations: open for summer, lift hours and the summer ticket prices. */
function SummerOpsCard({ ops, onChange, season }: { ops: Ops; onChange: (o: Partial<Ops>) => void; season: SeasonKind }) {
  const so = summerOps(ops, W);
  const P = W.summer.prices;
  const [open, close] = so.summerHours;
  return (
    <div class={"rp-opcard rp-summer" + (so.summer ? "" : " off")} data-testid="ops-summer-card">
      <h4>
        ☀️ Summer {season === "summer" && <small class="rp-only now">Now</small>}
      </h4>
      <button class={"rp-toggle" + (so.summer ? " on" : "")} onClick={() => onChange({ summer: !so.summer })} data-testid="ops-summer">
        <span class="knob" />
        <span class="lb">
          <b>Open for summer</b>
          <small>{so.summer ? "Hiking, bike park, lake and sightseeing from June to September" : "Closed: the game skips ahead to next winter"}</small>
        </span>
      </button>
      <div class="rp-hours">
        <span>Lift hours</span>
        <select
          value={String(open)}
          onChange={(e) => {
            const v = +(e.target as HTMLSelectElement).value;
            onChange({ summerHours: [v, Math.max(v + 1, close)] });
          }}
          data-testid="ops-summer-open"
        >
          {Array.from({ length: 23 }, (_, h) => (
            <option value={String(h)}>{hourOpt(h)}</option>
          ))}
        </select>
        to
        <select
          value={String(close)}
          onChange={(e) => {
            const v = +(e.target as HTMLSelectElement).value;
            onChange({ summerHours: [Math.min(open, v - 1), v] });
          }}
          data-testid="ops-summer-close"
        >
          {Array.from({ length: 24 }, (_, h) => h + 1).map((h) => (
            <option value={String(h)}>{hourOpt(h)}</option>
          ))}
        </select>
      </div>
      <div class="rp-prices">
        <span class="lb">🚵 Bike park day ticket</span>
        <PriceBox value={so.bikePass} min={P.bikePass[1]} max={P.bikePass[2]} step={5} onSet={(v) => onChange({ bikePass: v })} testid="ops-bikepass" title="Riders buy one to take bikes up the lifts" />
        <span class="lb">🚡 Sightseeing ride</span>
        <PriceBox value={so.sightseeing} min={P.sightseeing[1]} max={P.sightseeing[2]} step={5} onSet={(v) => onChange({ sightseeing: v })} testid="ops-sightseeing" title="Up and back down for the view" />
        <span class="lb">🎟️ Summer pass</span>
        <PriceBox value={so.summerPass} min={P.summerPass[1]} max={P.summerPass[2]} step={25} onSet={(v) => onChange({ summerPass: v })} testid="ops-summerpass" title="Sold before summer opens" />
      </div>
      <p class="note">
        Usual prices: bike park {fmtMoney(P.bikePass[0])}, sightseeing {fmtMoney(P.sightseeing[0])}, summer pass {fmtMoney(P.summerPass[0])}.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ MountainStatus
const SURFACE: Record<string, { label: string; icon: string }> = {
  powder: { label: "Powder", icon: "❄️" },
  groomed: { label: "Groomed", icon: "〰️" },
  packed: { label: "Packed powder", icon: "▫️" },
  icy: { label: "Icy", icon: "🧊" },
  slush: { label: "Spring slush", icon: "💧" },
  bare: { label: "Bare patches", icon: "🪨" },
};
type LiftStatus = { cls: "run" | "slow" | "broken" | "closed"; text: string };
function liftStatus(o: LiftOps | undefined, queue: number, open: number, tickSeconds: number): LiftStatus {
  if (o?.broken) {
    const back = open + (o.broken.until * tickSeconds) / 60;
    return { cls: "broken", text: `Broken (${o.broken.why}) · back ~${clockText(back)}` };
  }
  if (o?.closed) return { cls: "closed", text: `Closed: ${o.closed}` };
  if (o && o.condition < 35) return { cls: "slow", text: "Running slow: worn out" };
  if (queue >= 20) return { cls: "slow", text: "Running · long wait" };
  return { cls: "run", text: "Running" };
}
function riskLevel(r: number): { cls: string; text: string } {
  const close = W.avalanche.closeAt;
  if (r >= close) return { cls: "high", text: "High" };
  if (r >= close * 0.6) return { cls: "cons", text: "Considerable" };
  if (r >= close * 0.25) return { cls: "mod", text: "Moderate" };
  return { cls: "low", text: "Low" };
}

export function MountainStatus({
  names,
  snow,
  liftOps,
  lifts,
  trailIds,
  liftIds,
  onSelectTrail,
  onSelectLift,
  open = DEFAULT_OPEN,
  tickSeconds = DEFAULT_TICK_SECONDS,
  season = "winter",
  wet,
  trailOf,
  liftSummer,
}: {
  names: { trail: (id: string) => string; lift: (id: string) => string };
  snow?: Record<string, TrailSnow>;
  liftOps?: Record<string, LiftOps>;
  lifts: SimState["lifts"];
  trailIds: string[];
  liftIds: string[];
  onSelectTrail?: (id: string) => void;
  onSelectLift?: (id: string) => void;
  /** optional: day open minute and tick length, to turn repair ticks into clock times (default: economy.json) */
  open?: number;
  tickSeconds?: number;
  /** M9: the season (summer lists hiking and bike trails with their wetness) */
  season?: SeasonKind;
  wet?: Record<string, TrailWet>;
  /** M9: a trail's kind and player closure (absent = every trail is a ski run) */
  trailOf?: (id: string) => Pick<Trail, "kind" | "closed"> | undefined;
  /** M9: does a lift run in summer / carry bikes (lifts.json `summer`) */
  liftSummer?: (id: string) => { runs: boolean; bikes: boolean };
}) {
  const summer = season === "summer";
  const kindOfTrail = (id: string): TrailKind => trailOf?.(id)?.kind ?? "ski";
  const liftRows = liftIds.map((id) => {
    const q = lifts?.[id]?.queue?.length ?? 0;
    const ls = liftSummer?.(id);
    let st = liftStatus(liftOps?.[id], q, open, tickSeconds);
    if (summer && ls && !ls.runs) st = { cls: "closed", text: "Closed for summer" };
    else if (st.cls === "closed" && liftOps?.[id]?.closed === "lightning") st = { cls: "closed", text: "⚡ Closed: lightning" };
    return { id, q, st, bikes: summer && !!ls?.bikes && ls.runs };
  });
  const openLifts = liftRows.filter((r) => r.st.cls === "run" || r.st.cls === "slow").length;
  // in summer the hiking and bike trails come first; the ski runs (closed for summer) go last, and the other way round
  const inSeason = (id: string) => (summer ? kindOfTrail(id) !== "ski" : kindOfTrail(id) === "ski");
  const ordered = [...trailIds.filter(inSeason), ...trailIds.filter((id) => !inSeason(id))];
  const seasonTrails = trailIds.filter(inSeason);
  const openTrails = summer
    ? seasonTrails.filter((id) => trailSeasonStatus(trailOf?.(id) ?? {}, season, wet?.[id]).cls !== "closed").length
    : seasonTrails.filter((id) => !snow?.[id]?.closed && !trailOf?.(id)?.closed).length;
  const depths = seasonTrails.map((id) => snow?.[id]?.depth).filter((d): d is number => typeof d === "number");
  const base = !summer && depths.length ? Math.round(depths.reduce((a, b) => a + b, 0) / depths.length) : null;
  const wets = seasonTrails.map((id) => wet?.[id]?.wet).filter((d): d is number => typeof d === "number");
  const avgWet = summer && wets.length ? Math.round(wets.reduce((a, b) => a + b, 0) / wets.length) : null;
  return (
    <div class={"rp-board" + (summer ? " summer" : "")} data-testid="mountain-status">
      <div class="rp-board-hd">
        <span>
          🚡 <b>{openLifts}</b>/{liftIds.length} lifts open
        </span>
        <span>
          {summer ? "🥾" : "⛷️"} <b>{openTrails}</b>/{seasonTrails.length} {summer ? "hiking and bike trails open" : "trails open"}
        </span>
        {base !== null && (
          <span>
            📏 Avg base <b>{base} cm</b>
          </span>
        )}
        {avgWet !== null && (
          <span data-testid="status-avg-wet">
            💧 Trails <b>{avgWet}%</b> wet
          </span>
        )}
      </div>
      <div class="rp-board-cols">
        <div class="rp-board-col">
          <h4>Lifts</h4>
          {!liftIds.length && <p class="muted">No lifts built yet.</p>}
          {liftRows.map((r) => (
            <div
              class={"rp-brow" + (onSelectLift ? " click" : "")}
              onClick={onSelectLift ? () => onSelectLift(r.id) : undefined}
              role={onSelectLift ? "button" : undefined}
              data-testid={`status-lift-${r.id}`}
            >
              <span class={"rp-dot " + r.st.cls} />
              <span class="nm">
                {names.lift(r.id)}
                {r.bikes && (
                  <span class="rp-bikes" title="Carries bikes" data-testid={`status-lift-bikes-${r.id}`}>
                    {" "}
                    🚵
                  </span>
                )}
              </span>
              <span class={"st " + r.st.cls}>{r.st.text}</span>
              <span class="q" title="Guests in the queue">
                👥 {r.q}
              </span>
            </div>
          ))}
        </div>
        <div class="rp-board-col">
          <h4>Trails</h4>
          {!trailIds.length && <p class="muted">No trails cut yet.</p>}
          {ordered.map((id) => {
            const k = kindOfTrail(id);
            if (!inSeason(id)) {
              const off = trailSeasonStatus({ kind: k }, season);
              return (
                <div
                  class={"rp-brow closed off" + (onSelectTrail ? " click" : "")}
                  onClick={onSelectTrail ? () => onSelectTrail(id) : undefined}
                  role={onSelectTrail ? "button" : undefined}
                  data-testid={`status-trail-${id}`}
                >
                  <span class="rp-dot closed" />
                  <span class="nm">
                    {KIND_ICON[k]} {names.trail(id)}
                  </span>
                  <span class="st closed">{off.text}</span>
                </div>
              );
            }
            if (k !== "ski") {
              const st = trailSeasonStatus(trailOf?.(id) ?? { kind: k }, season, wet?.[id]);
              return (
                <div
                  class={"rp-brow" + (st.cls === "closed" ? " closed" : "") + (onSelectTrail ? " click" : "")}
                  onClick={onSelectTrail ? () => onSelectTrail(id) : undefined}
                  role={onSelectTrail ? "button" : undefined}
                  data-testid={`status-trail-${id}`}
                >
                  <span class={"rp-dot " + st.cls} />
                  <span class="nm">
                    {KIND_ICON[k]} {names.trail(id)}
                  </span>
                  <span class="dp rp-wet" title="How wet the trail is (bike trails close when too muddy)" data-testid={`status-wet-${id}`}>
                    💧 {st.wet === null ? "–" : `${st.wet}%`}
                  </span>
                  <span class={"st " + st.cls}>{st.text}</span>
                </div>
              );
            }
            const t = snow?.[id];
            const sf = t ? SURFACE[t.surface] ?? { label: cap(t.surface), icon: "" } : null;
            const rk = riskLevel(t?.risk ?? 0);
            return (
              <div
                class={"rp-brow" + (t?.closed ? " closed" : "") + (onSelectTrail ? " click" : "")}
                onClick={onSelectTrail ? () => onSelectTrail(id) : undefined}
                role={onSelectTrail ? "button" : undefined}
                data-testid={`status-trail-${id}`}
              >
                <span class={"rp-dot " + (t?.closed ? "closed" : "run")} />
                <span class="nm">{trailOf ? `${KIND_ICON.ski} ${names.trail(id)}` : names.trail(id)}</span>
                <span class="sf">{sf ? `${sf.icon} ${sf.label}` : "–"}</span>
                <span class="dp" title={t?.fresh ? `${Math.round(t.fresh)} cm fresh on top` : "Base depth"}>
                  {t ? `${Math.round(t.depth)} cm` : "–"}
                  {t && t.fresh >= 1 ? <small> +{Math.round(t.fresh)}</small> : null}
                </span>
                <span class={"st " + (t?.closed ? "closed" : "run")}>{t?.closed ? `Closed: ${t.closed}` : "Open"}</span>
                <span class={"rk " + rk.cls} title="Avalanche risk">
                  ⚠ {rk.text}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ ReportsTab
function Ledger({ title, days, testid, extraToday }: { title: string; days: DayLedger[]; testid: string; extraToday?: DayLedger }) {
  const income: Record<string, number> = {};
  const costs: Record<string, number> = {};
  const all = extraToday ? [...days, extraToday] : days;
  for (const l of all) {
    addInto(income, l.income);
    addInto(costs, l.costs);
  }
  const inc = sum(income);
  const cost = sum(costs);
  const guests = all.reduce((t, l) => t + l.arrivals + l.lodgers, 0);
  return (
    <div class="rs-ledger rp-pl" data-testid={testid}>
      <h4>
        {title} <small class="muted">{plural(days.length, "day")}{extraToday ? " + today" : ""}</small>
      </h4>
      {orderedKeys(income, INCOME_LABEL).map((k) => (
        <div class="rs-line">
          <span>{INCOME_LABEL[k] ?? cap(k)}</span>
          <Money n={income[k]} short />
        </div>
      ))}
      <div class="rs-line sub">
        <span>Income</span>
        <Money n={inc} short />
      </div>
      {orderedKeys(costs, COST_LABEL).map((k) => (
        <div class="rs-line">
          <span>{COST_LABEL[k] ?? cap(k)}</span>
          <Money n={-costs[k]} short />
        </div>
      ))}
      <div class="rs-line total">
        <span>Net · {guests.toLocaleString("en-US")} guests</span>
        <Money n={inc - cost} short />
      </div>
    </div>
  );
}

function NetChart({ days, state, months }: { days: DayLedger[]; state: SimState; months: string[] }) {
  if (!days.length) return <p class="muted">The chart fills in as days finish.</p>;
  const bw = 14;
  const h = 110;
  const top = 6;
  const iconRow = 16;
  const w = days.length * bw + 8;
  const vals = days.map(net);
  const hi = Math.max(1, ...vals);
  const lo = Math.min(0, ...vals);
  const plotH = h - top - iconRow - 4;
  const y = (v: number) => top + ((hi - v) / (hi - lo)) * plotH;
  const y0 = y(0);
  const every = days.length > 40 ? 2 : 1;
  return (
    <div class="rp-chart-wrap">
      <svg class="rp-chart" width={w} height={h} viewBox={`0 0 ${w} ${h}`} data-testid="reports-chart">
        <line x1={0} x2={w} y1={y0} y2={y0} stroke="#b9a88c" stroke-width={1} />
        {days.map((l, i) => {
          const v = vals[i];
          const x = 4 + i * bw;
          const yy = y(v);
          const icon = l.weather ? W.kinds[l.weather]?.icon ?? "" : "";
          const snowy = (l.snowfall ?? 0) >= W.powderDay;
          return (
            <g>
              <title>
                {dayLabel(state, l.day, months)}: {fmtMoney(v)}
                {l.weather ? ` · ${W.kinds[l.weather]?.name ?? l.weather}` : ""}
                {l.snowfall ? ` · ${Math.round(l.snowfall)} cm` : ""}
                {l.hikes ? ` · ${plural(l.hikes, "hike")}` : ""}
                {l.bikeLaps ? ` · ${plural(l.bikeLaps, "bike lap")}` : ""}
                {l.breakdowns ? ` · ${plural(l.breakdowns, "breakdown")}` : ""}
              </title>
              <rect x={x + 1} y={Math.min(yy, y0)} width={bw - 3} height={Math.max(1, Math.abs(y0 - yy))} rx={2} fill={v >= 0 ? (snowy ? "#4a8fd1" : "#3f9a5e") : "#c9463d"} />
              {icon && i % every === 0 && (
                <text x={x + bw / 2 - 0.5} y={h - 4} font-size={10} text-anchor="middle">
                  {icon}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function LiveSeason({
  state,
  months,
  names,
}: {
  state: SimState;
  months: string[];
  /** optional lift display names for the lift stats (falls back to ids) */
  names?: { lift?: (id: string) => string };
}) {
  const season = seasonDays(state);
  const week = state.history.slice(-7);
  const complaints: Record<string, number> = {};
  const praise: Record<string, number> = {};
  for (const l of [...season, state.today]) {
    addInto(complaints, l.complaints);
    addInto(praise, l.praise);
  }
  const topC = topOf(complaints, 5);
  const topP = topOf(praise, 5);
  const ops = state.liftOps ?? {};
  const liftIds = [...new Set([...Object.keys(state.lifts ?? {}), ...Object.keys(ops)])].sort();
  const liftName = names?.lift ?? ((id: string) => id);
  const seasonRides = season.reduce((t, l) => t + (l.rides || 0), 0) + (state.today.rides || 0);
  const powder = season.filter((l) => (l.snowfall ?? 0) >= W.powderDay).length;
  const snowTotal = season.reduce((t, l) => t + (l.snowfall ?? 0), 0);
  const s = state.season;
  const summer = s?.kind === "summer";
  const all = [...season, state.today];
  const rainDays = season.filter((l) => l.weather === "rain" || l.weather === "thunder").length;
  const hikes = all.reduce((t, l) => t + (l.hikes ?? 0), 0);
  const laps = all.reduce((t, l) => t + (l.bikeLaps ?? 0), 0);
  return (
    <>
      <div class="rp-reports-hd">
        {s ? (
          <span>
            📅 <b>{seasonDate(s, months)}</b> · day {s.day} of {s.length}
          </span>
        ) : (
          <span>📅 Day {state.day}</span>
        )}
        {summer ? (
          <>
            <span>🌧️ {plural(rainDays, "rain day")}</span>
            <span data-testid="reports-hikes">🥾 {plural(hikes, "hike")}</span>
            <span data-testid="reports-bikelaps">🚵 {plural(laps, "bike lap")}</span>
          </>
        ) : (
          <>
            <span>❄ {Math.round(snowTotal)} cm this season</span>
            <span>🌨️ {plural(powder, "powder day")}</span>
          </>
        )}
        {state.passHolders !== undefined && <span>🎟️ {state.passHolders} pass holders</span>}
      </div>
      <div class="rp-reports-body">
        <Ledger title="This week" days={week} testid="reports-week" />
        <Ledger title="Season so far" days={season} extraToday={state.today} testid="reports-season" />
        <div class="rs-ledger rp-chartbox">
          <h4>
            Daily net, this season <small class="muted">{season.length && state.history.length >= 60 ? "last 60 days" : ""}</small>
          </h4>
          <NetChart days={season} state={state} months={months} />
        </div>
        <div class="rs-voices rp-sat" data-testid="reports-satisfaction">
          <div class="rs-voice bad">
            <h4>😠 Top complaints</h4>
            {topC.length ? (
              topC.map(([k, n]) => (
                <div>
                  {cap(k)} <b>×{n}</b>
                </div>
              ))
            ) : (
              <div class="muted">None so far.</div>
            )}
          </div>
          <div class="rs-voice good">
            <h4>😊 Top praise</h4>
            {topP.length ? (
              topP.map(([k, n]) => (
                <div>
                  {cap(k)} <b>×{n}</b>
                </div>
              ))
            ) : (
              <div class="muted">Nothing yet.</div>
            )}
          </div>
        </div>
        <div class="rs-ledger rp-liftstats" data-testid="reports-lifts">
          <h4>
            Lifts <small class="muted">{seasonRides.toLocaleString("en-US")} rides this season</small>
          </h4>
          {liftIds.length ? (
            <table class="rs-table">
              <thead>
                <tr>
                  <th>Lift</th>
                  <th>Rides today</th>
                  <th>Condition</th>
                  <th>Breakdowns</th>
                  <th>Downtime</th>
                </tr>
              </thead>
              <tbody>
                {liftIds.map((id) => {
                  const o = ops[id];
                  return (
                    <tr>
                      <td>{liftName(id)}</td>
                      <td>{state.lifts?.[id]?.rides ?? 0}</td>
                      <td class={o && o.condition < 35 ? "rs-warn" : ""}>{o ? `${Math.round(o.condition)}%` : "–"}</td>
                      <td>{o?.breakdowns ?? 0}</td>
                      <td>{o ? `${Math.floor(o.downtime / 60)}h ${String(Math.round(o.downtime % 60)).padStart(2, "0")}m` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p class="muted">No lifts yet.</p>
          )}
        </div>
      </div>
    </>
  );
}

/** The headline numbers of a finished season, as [icon, label, value, testid] (summer and winter differ). */
export function reportFacts(r: SeasonReport): [string, string, string, string][] {
  const common: [string, string, string, string][] = [
    ["👥", "Guests", (r.guests ?? 0).toLocaleString("en-US"), "guests"],
    ["😊", "Avg happiness", `${Math.round(r.avgSatisfaction ?? 0)}%`, "happiness"],
  ];
  if (reportKind(r) === "summer")
    return [
      ...common,
      ["🥾", "Hikes", (r.hikes ?? 0).toLocaleString("en-US"), "hikes"],
      ["🚵", "Bike laps", (r.bikeLaps ?? 0).toLocaleString("en-US"), "bikelaps"],
      ["🚡", "Sightseeing rides", (r.sightseeing ?? 0).toLocaleString("en-US"), "sightseeing"],
      ["🏖️", "Lake visits", (r.lakeVisits ?? 0).toLocaleString("en-US"), "lake"],
      ["🌧️", "Rain days", String(r.rainDays ?? 0), "rain"],
      ["⛈️", "Thunderstorms", String(r.thunderDays ?? 0), "thunder"],
      ["🟫", "Muddy closures", `${r.mudClosures ?? 0} trail-days`, "mud"],
      ["🔧", "Breakdowns", String(r.breakdowns ?? 0), "breakdowns"],
      ["🎟️", "Summer pass holders", String(r.passHolders ?? 0), "passes"],
    ];
  return [
    ...common,
    ["🎟️", "Pass holders", String(r.passHolders ?? 0), "passes"],
    ["🌨️", "Powder days", String(r.powderDays ?? 0), "powder"],
    ["🌪️", "Storms", String(r.stormDays ?? 0), "storms"],
    ["❄️", "Snowfall", `${Math.round(r.snowfall ?? 0)} cm`, "snowfall"],
    ["🔧", "Breakdowns", String(r.breakdowns ?? 0), "breakdowns"],
    ["⛑️", "Avalanche closures", `${r.avalancheClosures ?? 0} trail-days`, "avalanche"],
  ];
}

/** Income and costs of a finished season. */
function ReportLedger({ r }: { r: SeasonReport }) {
  const inc = sum(r.income);
  const cost = sum(r.costs);
  return (
    <div class="rs-ledger rp-pl" data-testid="reports-past-ledger">
      <h4>
        Money <small class="muted">{plural(r.days ?? 0, "day")}</small>
      </h4>
      {orderedKeys(r.income ?? {}, INCOME_LABEL).map((k) => (
        <div class="rs-line">
          <span>{INCOME_LABEL[k] ?? cap(k)}</span>
          <Money n={r.income[k]} short />
        </div>
      ))}
      <div class="rs-line sub">
        <span>Income</span>
        <Money n={inc} short />
      </div>
      {orderedKeys(r.costs ?? {}, COST_LABEL).map((k) => (
        <div class="rs-line">
          <span>{COST_LABEL[k] ?? cap(k)}</span>
          <Money n={-r.costs[k]} short />
        </div>
      ))}
      <div class="rs-line total">
        <span>Net · {(r.guests ?? 0).toLocaleString("en-US")} guests</span>
        <Money n={r.net ?? inc - cost} short />
      </div>
    </div>
  );
}

function PastSeason({ r }: { r: SeasonReport }) {
  const topC = topOf(r.complaints, 5);
  const topP = topOf(r.praise, 5);
  return (
    <>
      <div class="rp-reports-hd">
        <span>
          {reportKind(r) === "summer" ? "☀️" : "❄️"} <b>{seasonLabel(r)}</b> · {plural(r.days ?? 0, "day")}
        </span>
        <span>
          ★ {(r.startRating ?? 0).toFixed(1)} → {(r.endRating ?? 0).toFixed(1)}
        </span>
        {!!r.offSeasonCost && (
          <span data-testid="reports-past-offseason">
            🔒 Off-season upkeep <Money n={-r.offSeasonCost} short />
          </span>
        )}
      </div>
      <div class="rp-reports-body" data-testid={`reports-past-${reportKey(r)}`}>
        <ReportLedger r={r} />
        <div class="rs-ledger rp-pastfacts">
          <h4>Season facts</h4>
          {reportFacts(r).map(([ic, lb, v, id]) => (
            <div class="rs-line" data-testid={`reports-past-fact-${id}`}>
              <span>
                {ic} {lb}
              </span>
              <b>{v}</b>
            </div>
          ))}
        </div>
        <div class="rs-voices rp-sat">
          <div class="rs-voice bad">
            <h4>😠 Top complaints</h4>
            {topC.length ? topC.map(([k, n]) => <div>{cap(k)} <b>×{n}</b></div>) : <div class="muted">Hardly any!</div>}
          </div>
          <div class="rs-voice good">
            <h4>😊 Top praise</h4>
            {topP.length ? topP.map(([k, n]) => <div>{cap(k)} <b>×{n}</b></div>) : <div class="muted">Nothing much.</div>}
          </div>
        </div>
      </div>
    </>
  );
}

export function ReportsTab({
  state,
  months,
  names,
}: {
  state: SimState;
  /** month names of the current season (summerApi seasonMonths) */
  months: string[];
  /** optional lift display names for the lift stats (falls back to ids) */
  names?: { lift?: (id: string) => string };
}) {
  const [pick, setPick] = useState<string>("live");
  const reports = state.reports ?? [];
  const past = pick === "live" ? undefined : reports.find((r) => reportKey(r) === pick);
  const s = state.season;
  const liveKind: SeasonKind = s?.kind ?? "winter";
  const liveYear = s?.year ?? 1;
  const years = yearTotals(reports, state.seasonSoFar ? { ...state.seasonSoFar, year: state.seasonSoFar.year ?? liveYear } : null, liveKind);
  const year = past?.year ?? liveYear;
  const yt = years.find((y) => y.year === year);
  const liveHasReport = reports.some((r) => r.year === liveYear && reportKind(r) === liveKind);
  return (
    <div class="rp-reports" data-testid="reports-tab">
      <div class="rp-season-tabs seg" data-testid="report-season-tabs">
        <button class={!past ? "on" : ""} onClick={() => setPick("live")} data-testid="report-season-tab-live">
          {liveKind === "summer" ? "☀️" : "❄️"} {seasonLabel({ kind: liveKind, year: liveYear })} <small>{liveHasReport ? "ended" : "now"}</small>
        </button>
        {[...reports].reverse().map((r) => (
          <button class={past === r ? "on" : ""} onClick={() => setPick(reportKey(r))} data-testid={`report-season-tab-${reportKey(r)}`}>
            {reportKind(r) === "summer" ? "☀️" : "❄️"} {seasonLabel(r)}
          </button>
        ))}
      </div>
      {past ? <PastSeason r={past} /> : <LiveSeason state={state} months={months} names={names} />}
      {yt && (
        <div class="rs-ledger rp-yeartotal" data-testid="reports-year-total">
          <h4>
            Year {yt.year} total <small class="muted">{yt.partial ? "so far" : ""}</small>
          </h4>
          <div class="rs-line" data-testid="reports-year-winter">
            <span>❄️ Winter</span>
            {yt.winter ? <Money n={yt.winter.net ?? 0} short /> : <span class="muted">–</span>}
          </div>
          <div class="rs-line" data-testid="reports-year-summer">
            <span>☀️ Summer</span>
            {yt.summer ? <Money n={yt.summer.net ?? 0} short /> : <span class="muted">–</span>}
          </div>
          <div class="rs-line total" data-testid="reports-year-net">
            <span>Net · {yt.guests.toLocaleString("en-US")} guests</span>
            <Money n={yt.net} short />
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ SeasonReportModal
function verdictFor(r: SeasonReport): { text: string; cls: string } {
  const up = r.endRating - r.startRating;
  if (r.net >= 250000 && up >= 0) return { text: "A legendary season! The bankers are skiing your black runs.", cls: "great" };
  if (r.net > 0 && up >= 0.25) return { text: "Profitable and better loved than ever. Alexa Ridge is on the map!", cls: "great" };
  if (r.net > 0) return { text: up < -0.25 ? "In the black, but guests are grumbling. Fix those complaints." : "A solid season in the black. Onward and upward!", cls: "good" };
  if (r.net > -50000) return { text: "Nearly broke even. A few smart tweaks and next season pays off.", cls: "ok" };
  return { text: "A rough winter for the books. Time to rethink prices and costs.", cls: "bad" };
}

function summerVerdict(r: SeasonReport): { text: string; cls: string } {
  const up = r.endRating - r.startRating;
  if (r.net >= 150000 && up >= 0) return { text: "A golden summer! Trails, lifts and lake were busy all season.", cls: "great" };
  if (r.net > 0 && up >= 0.25) return { text: "Profitable and better loved than ever. Summer at Alexa Ridge is a hit!", cls: "great" };
  if (r.net > 0) return { text: up < -0.25 ? "In the black, but guests are grumbling. Check those complaints." : "A sunny season in the black. Nice work!", cls: "good" };
  if (r.net > -30000) return { text: "Nearly broke even. More trails or a lake could tip it next summer.", cls: "ok" };
  return { text: "A tough summer. Try cheaper tickets, more trails, or closing for summer next year.", cls: "bad" };
}

export function SeasonReportModal({ report: r, onClose }: { report: SeasonReport; onClose: () => void }) {
  const summer = reportKind(r) === "summer";
  const v = summer ? summerVerdict(r) : verdictFor(r);
  const topC = topOf(r.complaints, 3);
  const topP = topOf(r.praise, 3);
  const inc = sum(r.income);
  const cost = sum(r.costs);
  const facts = reportFacts(r);
  return (
    <div class={"modal rp-modal" + (summer ? " summer" : "")} data-testid="season-report">
      <div class={"rp-card " + v.cls + (summer ? " summer" : "")} data-testid={summer ? "summer-report-card" : "winter-report-card"}>
        <div class="rp-banner">
          <span class="flag">{summer ? "☀️" : "🏔️"}</span>
          <div>
            <small>End of {seasonLabel(r)}</small>
            <h2>{summer ? "Summer Report Card" : "Season Report Card"}</h2>
          </div>
          <span class="flag">{summer ? "🚵" : "🎉"}</span>
        </div>
        <div class="rp-headline">
          <span class="lb">Net profit</span>
          <span class={"big" + (r.net < 0 ? " neg" : "")} data-testid="season-report-net">
            {fmtMoney(r.net)}
          </span>
          <span class="muted">
            {fmtMoneyShort(inc)} in · {fmtMoneyShort(cost)} out · {plural(r.days ?? 0, "day")}
          </span>
          {!!r.offSeasonCost && (
            <span class="muted" data-testid="season-report-offseason">
              Includes {fmtMoneyShort(r.offSeasonCost)} off-season upkeep for the closed weeks
            </span>
          )}
        </div>
        <div class="rp-rating">
          <Stars value={r.startRating} />
          <span class="arrow">{r.endRating > r.startRating + 0.05 ? "➜" : r.endRating < r.startRating - 0.05 ? "➘" : "➝"}</span>
          <Stars value={r.endRating} />
          <small class="muted">
            {(r.startRating ?? 0).toFixed(1)} → {(r.endRating ?? 0).toFixed(1)} stars
          </small>
        </div>
        <div class="rp-facts">
          {facts.map(([ic, lb, val, id]) => (
            <div class="rp-fact" data-testid={`season-report-fact-${id}`}>
              <span class="ic">{ic}</span>
              <b>{val}</b>
              <small>{lb}</small>
            </div>
          ))}
        </div>
        <div class="rp-days">
          {r.bestDay && (
            <span class="good">
              🏆 Best day: Day {r.bestDay.day} · <Money n={r.bestDay.net} short />
            </span>
          )}
          {r.worstDay && (
            <span class="bad">
              {summer ? "🌧️" : "🥶"} Worst day: Day {r.worstDay.day} · <Money n={r.worstDay.net} short />
            </span>
          )}
        </div>
        <div class="rs-voices">
          <div class="rs-voice bad">
            <h4>😠 Complaints</h4>
            {topC.length ? topC.map(([k, n]) => <div>{cap(k)} <b>×{n}</b></div>) : <div class="muted">Hardly any!</div>}
          </div>
          <div class="rs-voice good">
            <h4>😊 Praise</h4>
            {topP.length ? topP.map(([k, n]) => <div>{cap(k)} <b>×{n}</b></div>) : <div class="muted">Not much to brag about.</div>}
          </div>
        </div>
        <p class={"rp-verdict " + v.cls} data-testid="season-report-verdict">
          {v.text}
        </p>
        <button class="primary rp-go" onClick={onClose} data-testid="season-report-close">
          {summer ? "On to winter ❄️" : "On to the next season ⛷️"}
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ AlertsToast
const ALERT_ICON: Record<Alert["kind"], string> = { weather: "🌨️", lift: "🚡", avalanche: "⛑️", money: "💰", season: "🏔️", info: "📣" };

export function AlertsToast({ alerts, onDismiss }: { alerts: Alert[]; onDismiss?: () => void }) {
  const show = (alerts ?? []).slice(-3);
  if (!show.length) return null;
  return (
    <div class="rp-toasts" data-testid="alert-toast">
      {show
        .slice()
        .reverse()
        .map((a, i) => (
          <div class={"rp-toast" + (a.bad ? " bad" : "")} data-testid={`alert-toast-${i}`}>
            <span class="ic">{ALERT_ICON[a.kind] ?? "📣"}</span>
            <span class="tx">{a.text}</span>
            <span class="tm">{clockText(a.t % 1440)}</span>
            {i === 0 && onDismiss && (
              <button class="x" onClick={onDismiss} title="Dismiss" aria-label="Dismiss" data-testid="alert-toast-close">
                ✕
              </button>
            )}
          </div>
        ))}
    </div>
  );
}
