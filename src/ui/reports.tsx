// M7 reports & operations UI: the weather badge (clock bar), the operations panel, the mountain conditions board, the
// Reports tab for the Resort panel, the end-of-season report card and alert toasts. Purely presentational: everything is
// derived from props and robust to older saves that lack the optional M7 SimState fields.
import { useState } from "preact/hooks";
import type { WeatherData } from "../core/catalog";
import type { Alert, DayLedger, LiftOps, Ops, Season, SeasonReport, SimState, TrailSnow, WeatherDay, WeatherKind } from "../core/sim/types";
import weatherJson from "../../data/weather.json";
import { clockText, fmtMoney, fmtMoneyShort } from "./resort";

const W = weatherJson as unknown as WeatherData;
// Defaults match data/economy.json (day.open, tickSeconds); components that need them take optional overrides.
const DEFAULT_OPEN = 480;
const DEFAULT_TICK_SECONDS = 6;

export type WeatherKinds = Record<string, { name: string; icon: string }>;

// ------------------------------------------------------------------ helpers
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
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
const INCOME_LABEL: Record<string, string> = {
  tickets: "Lift tickets", passes: "Season passes", rentals: "Rentals", food: "Food & drink", retail: "Retail", rooms: "Rooms", spa: "Spa",
  activities: "Activities", parking: "Parking",
};
const COST_LABEL: Record<string, string> = {
  wages: "Wages", lifts: "Lift operation", maintenance: "Lift maintenance", repairs: "Repairs", buildings: "Building upkeep", snowmaking: "Snowmaking",
  grooming: "Grooming", avalanche: "Avalanche control", utilities: "Utilities",
};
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

/** Calendar date of a season day: 'Jan 14, Season 1'. `months` (data/weather.json season.months) names the months from the
 *  opening month on; any month past them falls back to the standard abbreviation. Real month lengths, no leap years. */
export function seasonDate(season: Season, months: string[]): string {
  const [mm, dd] = (season.start || "12-01").split("-").map((x) => parseInt(x, 10));
  const startM = clamp((mm || 12) - 1, 0, 11);
  let m = startM;
  let d = clamp(dd || 1, 1, MONTH_DAYS[m]) + Math.max(0, (season.day || 1) - 1);
  while (d > MONTH_DAYS[m]) {
    d -= MONTH_DAYS[m];
    m = (m + 1) % 12;
  }
  const idx = (m - startM + 12) % 12;
  const name = months?.[idx] ?? MONTHS[m];
  return `${name} ${d}, Season ${season.year || 1}`;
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
  return seasonDate({ ...s, day: sd }, months).replace(/, Season \d+$/, "");
}

// ------------------------------------------------------------------ WeatherBadge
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
  months: string[];
}) {
  const [pinned, setPinned] = useState(false);
  if (!weather) return null;
  const k = kindOf(kinds, weather.kind);
  const fc = (forecast ?? []).slice(0, 3);
  const windy = weather.wind >= W.windClose;
  return (
    <span
      class={"rp-weather" + (pinned ? " pinned" : "") + (weather.kind === "storm" ? " storm" : "")}
      onClick={() => setPinned(!pinned)}
      title={`${k.name}, high ${tempText(weather.tempHigh)}C, wind ${Math.round(weather.wind)} km/h`}
      data-testid="weather-badge"
      role="button"
    >
      <span class="ic">{k.icon}</span>
      <b class="tp">{tempText(weather.tempHigh)}</b>
      {weather.snowfall > 0 && <span class="sn">🌨️ {Math.round(weather.snowfall)} cm</span>}
      {windy && <span class="wd" title="Gusts are closing exposed lifts">💨</span>}
      {season && <span class="dt">{seasonDate(season, months)}</span>}
      <span class="rp-forecast" data-testid="weather-forecast" onClick={(e) => e.stopPropagation()}>
        <span class="hd">Today</span>
        <span class="row today">
          <span class="ic">{k.icon}</span>
          <span class="nm">{k.name}</span>
          <span class="tp">
            {tempText(weather.tempHigh)} <small>/ {tempText(weather.tempLow)}</small>
          </span>
          <span class="sn">{weather.snowfall > 0 ? `${Math.round(weather.snowfall)} cm` : "–"}</span>
          <span class={"wd" + (weather.wind >= W.windClose ? " hi" : "")}>💨 {Math.round(weather.wind)}</span>
        </span>
        <span class="hd">Next {fc.length ? plural(fc.length, "day") : "days"}</span>
        {fc.length ? (
          fc.map((f, i) => {
            const fk = kindOf(kinds, f.kind);
            const label = season ? seasonDate({ ...season, day: season.day + i + 1 }, months).replace(/, Season \d+$/, "") : `+${i + 1} day`;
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
                <span class={"sn" + (f.snowfall >= W.powderDay ? " pow" : "")}>{f.snowfall > 0 ? `${Math.round(f.snowfall)} cm` : "–"}</span>
                <span class={"wd" + (f.wind >= W.windClose ? " hi" : "")}>💨 {Math.round(f.wind)}</span>
              </span>
            );
          })
        ) : (
          <span class="muted">No forecast yet.</span>
        )}
        {fc.some((f) => f.snowfall >= W.powderDay) && <span class="tip">❄ Powder day ahead: expect a crowd!</span>}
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
        <h4>⛑️ Ski patrol & snow</h4>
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
        <h4>🎟️ Season pass</h4>
        <div class="rp-pass">
          <button onClick={() => setPrice(price - 50)} disabled={price <= sp.min} data-testid="ops-pass-dec" title="-$50">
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
          <button onClick={() => setPrice(price + 50)} disabled={price >= sp.max} data-testid="ops-pass-inc" title="+$50">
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
}) {
  const liftRows = liftIds.map((id) => ({ id, q: lifts?.[id]?.queue?.length ?? 0, st: liftStatus(liftOps?.[id], lifts?.[id]?.queue?.length ?? 0, open, tickSeconds) }));
  const openLifts = liftRows.filter((r) => r.st.cls === "run" || r.st.cls === "slow").length;
  const openTrails = trailIds.filter((id) => !snow?.[id]?.closed).length;
  const depths = trailIds.map((id) => snow?.[id]?.depth).filter((d): d is number => typeof d === "number");
  const base = depths.length ? Math.round(depths.reduce((a, b) => a + b, 0) / depths.length) : null;
  return (
    <div class="rp-board" data-testid="mountain-status">
      <div class="rp-board-hd">
        <span>
          🚡 <b>{openLifts}</b>/{liftIds.length} lifts open
        </span>
        <span>
          ⛷️ <b>{openTrails}</b>/{trailIds.length} trails open
        </span>
        {base !== null && (
          <span>
            📏 Avg base <b>{base} cm</b>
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
              <span class="nm">{names.lift(r.id)}</span>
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
          {trailIds.map((id) => {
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
                <span class="nm">{names.trail(id)}</span>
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

export function ReportsTab({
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
  return (
    <div class="rp-reports" data-testid="reports-tab">
      <div class="rp-reports-hd">
        {s ? (
          <span>
            📅 <b>{seasonDate(s, months)}</b> · day {s.day} of {s.length}
          </span>
        ) : (
          <span>📅 Day {state.day}</span>
        )}
        <span>❄ {Math.round(snowTotal)} cm this season</span>
        <span>🌨️ {plural(powder, "powder day")}</span>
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

export function SeasonReportModal({ report: r, onClose }: { report: SeasonReport; onClose: () => void }) {
  const v = verdictFor(r);
  const topC = topOf(r.complaints, 3);
  const topP = topOf(r.praise, 3);
  const inc = sum(r.income);
  const cost = sum(r.costs);
  const facts: [string, string, string][] = [
    ["👥", "Guests", (r.guests ?? 0).toLocaleString("en-US")],
    ["🎟️", "Pass holders", String(r.passHolders ?? 0)],
    ["😊", "Avg happiness", `${Math.round(r.avgSatisfaction ?? 0)}%`],
    ["🌨️", "Powder days", String(r.powderDays ?? 0)],
    ["🌪️", "Storms", String(r.stormDays ?? 0)],
    ["❄️", "Snowfall", `${Math.round(r.snowfall ?? 0)} cm`],
    ["🔧", "Breakdowns", String(r.breakdowns ?? 0)],
    ["⛑️", "Avalanche closures", `${r.avalancheClosures ?? 0} trail-days`],
  ];
  return (
    <div class="modal rp-modal" data-testid="season-report">
      <div class={"rp-card " + v.cls}>
        <div class="rp-banner">
          <span class="flag">🏔️</span>
          <div>
            <small>End of season {r.year}</small>
            <h2>Season Report Card</h2>
          </div>
          <span class="flag">🎉</span>
        </div>
        <div class="rp-headline">
          <span class="lb">Net profit</span>
          <span class={"big" + (r.net < 0 ? " neg" : "")} data-testid="season-report-net">
            {fmtMoney(r.net)}
          </span>
          <span class="muted">
            {fmtMoneyShort(inc)} in · {fmtMoneyShort(cost)} out · {plural(r.days ?? 0, "day")}
          </span>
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
          {facts.map(([ic, lb, val]) => (
            <div class="rp-fact">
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
              🥶 Worst day: Day {r.worstDay.day} · <Money n={r.worstDay.net} short />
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
          On to the next season ⛷️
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
              <button class="x" onClick={onDismiss} title="Dismiss" data-testid="alert-toast-close">
                ✕
              </button>
            )}
          </div>
        ))}
    </div>
  );
}
