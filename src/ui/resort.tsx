// M6 resort UI: the sim clock + speed controls for the top bar, the Resort panel (overview, money, guests, places) and the
// guest inspector card. Purely presentational: everything is derived from props, the parent wires state and callbacks.
import { useMemo, useState } from "preact/hooks";
import type { NeedId } from "../core/catalog";
import type { Place, Service } from "../core/sim/places";
import { minuteOf, type ArchetypeId, type SummerArchetypeId, type DayLedger, type Guest, type SeasonKind, type SimState, type Thought } from "../core/sim/types";
import { seasonOf, warmthLabel } from "../core/season";
import { costKeys, costLabel, incomeKeys, incomeLabel, summerActivity, type ActivityCtx } from "../game/summerApi";

// Defaults match data/economy.json; the parent can override them.
const DEFAULT_OPEN = 480;
const DEFAULT_TICK_SECONDS = 6;

export type Names = { lift: (id: string) => string; trail: (id: string) => string; place: (id: string) => string };
export type Speed = 0 | 1 | 3 | 10 | 100;

// ------------------------------------------------------------------ formatting
/** $1,234 / -$1,234 */
export const fmtMoney = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("en-US");
/** Compact: $950, $12.3k, $10.0M */
export function fmtMoneyShort(n: number): string {
  const a = Math.abs(n);
  const s = n < 0 ? "-" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${s}$${(a / 1e3).toFixed(1)}k`;
  return fmtMoney(n);
}
function Money({ n, short }: { n: number; short?: boolean }) {
  return <span class={"rs-money" + (n < 0 ? " neg" : "")}>{short ? fmtMoneyShort(n) : fmtMoney(n)}</span>;
}
/** minute of day -> 10:42 */
export function clockText(minute: number): string {
  const m = Math.max(0, Math.floor(minute)) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}
const hourText = (min: number) => {
  const h = Math.round(min / 60);
  return h === 0 || h === 24 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`;
};
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const sum = (r: Record<string, number>) => Object.values(r).reduce((t, v) => t + v, 0);
const net = (l: DayLedger) => sum(l.income) - sum(l.costs);
const avgSat = (l: DayLedger) => (l.departed ? l.satSum / l.departed : null);
/** red (0) .. amber .. green (100) */
const satColor = (v: number) => `hsl(${Math.round(Math.max(0, Math.min(100, v)) * 1.2)}, 62%, 44%)`;
const onSite = (s: SimState) => s.guests.filter((g) => g.act.k !== "gone");

const ARCH_NAME: Record<ArchetypeId | SummerArchetypeId, string> = {
  family: "Family", beginner: "Beginner", intermediate: "Intermediate", expert: "Expert", luxury: "Luxury", budget: "Budget",
  sfamily: "Family", hiker: "Hiker", rider: "Mountain biker", expertRider: "Expert biker", sightseer: "Sightseer", sluxury: "Luxury", sbudget: "Budget",
};
const SKILL = [
  { sym: "●", cls: "green", name: "Green" },
  { sym: "■", cls: "blue", name: "Blue" },
  { sym: "◆", cls: "black", name: "Black" },
  { sym: "◆◆", cls: "double", name: "Double black" },
] as const;
/** The six needs with their labels for a season (warmth is Comfort in summer). */
export function needRows(season: SeasonKind): { id: NeedId; label: string; icon: string }[] {
  const summer = season === "summer";
  return [
    { id: "energy", label: "Energy", icon: "⚡" },
    { id: "hunger", label: "Hunger", icon: "🍲" },
    { id: "warmth", label: warmthLabel(season), icon: summer ? "🌤" : "🔥" },
    { id: "fun", label: "Fun", icon: summer ? "🚵" : "🎿" },
    { id: "bathroom", label: "Bathroom", icon: "🚻" },
    { id: "shopping", label: "Shopping", icon: "🛍" },
  ];
}
const SERVICE_LABEL: Record<Service, string> = {
  ticket: "Tickets", rental: "Rentals", food: "Food", bar: "Bar", shop: "Shop", spa: "Spa", play: "Activity", warm: "Warm-up", toilet: "Restrooms", checkin: "Check-in", park: "Terrain park", bikes: "Bike rental", lake: "Lake",
};
const SERVICE_VERB: Record<string, string> = {
  ticket: "Buying a lift ticket at", rental: "Renting gear at", food: "Eating at", bar: "Having a drink at", shop: "Shopping at", spa: "Relaxing at",
  play: "Having fun at", warm: "Warming up at", toilet: "Using the restroom at", checkin: "Checking in at", park: "Riding the park at", bikes: "Renting a bike at", lake: "Enjoying the lake at",
  room: "Resting in their room at", sleep: "Sleeping at",
};

// ------------------------------------------------------------------ activity text
/** What a guest is doing, in words. Shared by the guest list and the inspector. `ctx` (M9) adds summer wording:
 *  hiking up / down, riding a bike trail, sightseers riding a lift back down. */
export function activityText(g: Guest, names: Names, ctx?: ActivityCtx): string {
  const sm = summerActivity(g, names.trail, names.lift, ctx);
  if (sm) return sm;
  const a = g.act;
  switch (a.k) {
    case "walk": {
      const t = a.then;
      if (t.k === "use") return `Walking to ${names.place(t.place)}`;
      if (t.k === "lift") return `Heading to ${names.lift(t.lift)}`;
      if (t.k === "hike") return `Walking to the trailhead of ${names.trail(t.trail)}`;
      if (t.k === "leave") return "Heading home";
      if (t.k === "room") return g.stay.kind === "lodging" ? `Walking to ${names.place(g.stay.place)}` : "Walking to their room";
      return a.label ? (/^[A-Z][a-z]+ing\b/.test(a.label) ? a.label : `Walking to ${a.label}`) : "Wandering the village";
    }
    case "mwalk": {
      const t = a.then;
      if (t.k === "lift") return `Walking to ${names.lift(t.lift)}`;
      if (t.k === "hike") return `Walking to the trailhead of ${names.trail(t.trail)}`;
      if (t.k === "use") return `Walking to ${names.place(t.place)}`;
      if (t.k === "leave") return "Heading home";
      return ctx?.season === "summer" ? "Walking across the mountain" : "Walking across the snow";
    }
    case "use":
      if (a.service === "warm" && ctx?.season === "summer") return `Cooling off at ${names.place(a.place)}`;
      return `${SERVICE_VERB[a.service] ?? "Visiting"} ${names.place(a.place)}`;
    case "queue":
      return `Queueing for ${names.lift(a.lift)}`;
    case "ride":
      return `Riding ${names.lift(a.lift)}`;
    case "ski":
      return `Skiing ${names.trail(a.trail)}`;
    case "slide":
      return `Sliding down ${names.lift(a.lift)}`;
    case "hike":
      return `Hiking ${names.trail(a.trail)}`;
    case "idle":
      return "Taking a breather";
    case "sleep":
      return g.stay.kind === "lodging" ? `Sleeping at ${names.place(g.stay.place)}` : "Sleeping";
    case "gone":
      return "Gone home";
  }
}

// ------------------------------------------------------------------ small pieces
function Stars({ value, testid }: { value: number; testid?: string }) {
  const v = Math.round(Math.max(0, Math.min(5, value)) * 2) / 2;
  return (
    <span class="rs-stars" title={`${value.toFixed(2)} / 5 stars`} data-testid={testid}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span class={"rs-star " + (v >= i + 1 ? "full" : v >= i + 0.5 ? "half" : "empty")}>★</span>
      ))}
    </span>
  );
}

function SkillMark({ skill, summer }: { skill: number; summer?: boolean }) {
  const s = SKILL[skill] ?? SKILL[0];
  return (
    <span class={"rs-skill " + s.cls} title={summer ? `Takes on trails up to ${s.name.toLowerCase()}` : `Skis up to ${s.name.toLowerCase()} runs`}>
      {s.sym}
    </span>
  );
}

function Bar({ value, color, label }: { value: number; color?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <span class="rs-bar" title={label ? `${label}: ${Math.round(v)}` : `${Math.round(v)}`}>
      <span style={{ width: `${v}%`, background: color ?? satColor(v) }} />
    </span>
  );
}

function Sparkline({ values, color, w = 150, h = 34, testid }: { values: number[]; color: string; w?: number; h?: number; testid?: string }) {
  if (values.length < 2) return <svg class="rs-spark" width={w} height={h} data-testid={testid} />;
  const lo = Math.min(0, ...values);
  const hi = Math.max(...values, lo + 1);
  const x = (i: number) => 2 + (i * (w - 4)) / (values.length - 1);
  const y = (v: number) => h - 3 - ((v - lo) / (hi - lo)) * (h - 6);
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg class="rs-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} data-testid={testid}>
      {lo < 0 && <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="#c9bba3" stroke-dasharray="3 3" stroke-width={1} />}
      <polyline points={pts} fill="none" stroke={color} stroke-width={2} stroke-linejoin="round" stroke-linecap="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={3} fill={color} />
    </svg>
  );
}

function topOf(r: Record<string, number>, n = 3): [string, number][] {
  return Object.entries(r)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n);
}

// ------------------------------------------------------------------ SimClock
export function SimClock({ state, open, tickSeconds, onSpeed }: { state: SimState; open: number; tickSeconds: number; onSpeed: (s: Speed) => void }) {
  const minute = minuteOf(state, open, tickSeconds);
  const here = onSite(state).length;
  const speeds: { s: Speed; label: string; id: string; title: string }[] = [
    { s: 0, label: "❚❚", id: "sim-pause", title: "Pause (Space)" },
    { s: 1, label: "▶", id: "sim-1x", title: "Normal speed" },
    { s: 3, label: "▶▶", id: "sim-3x", title: "Fast (3x)" },
    { s: 10, label: "▶▶▶", id: "sim-10x", title: "Very fast (10x)" },
    { s: 100, label: "⏩", id: "sim-ff", title: "Fast-forward: a day in a few seconds" },
  ];
  return (
    <div class={"rs-clock" + (state.speed === 0 ? " paused" : "")} data-testid="sim-clock">
      <span class="rs-time" data-testid="sim-time">
        <b>Day {state.season?.day ?? state.day}</b> · {clockText(minute)}
      </span>
      <span class="rs-speeds">
        {speeds.map((x) => (
          <button class={state.speed === x.s ? "on" : ""} onClick={() => onSpeed(x.s)} title={x.title} data-testid={x.id}>
            {x.label}
          </button>
        ))}
      </span>
      <Stars value={state.rating} testid="sim-rating" />
      <span class="rs-here" title="Guests at the resort right now" data-testid="sim-guests">
        👥 {here}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ ResortPanel
type ResortTab = "overview" | "money" | "guests" | "places";
const TABS: { id: ResortTab; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "🏔" },
  { id: "money", label: "Money", icon: "💰" },
  { id: "guests", label: "Guests", icon: "👥" },
  { id: "places", label: "Places", icon: "🏪" },
];

export function ResortPanel({
  state,
  places,
  money,
  onSelectGuest,
  onSelectPlace,
  names,
  open = DEFAULT_OPEN,
  tickSeconds = DEFAULT_TICK_SECONDS,
  extra = [],
  actx,
}: {
  state: SimState;
  places: Place[];
  money: number;
  onSelectGuest: (id: number) => void;
  onSelectPlace?: (id: string) => void;
  /** optional display names for lifts/trails/places (falls back to place names from `places`, then ids) */
  names?: Partial<Names>;
  /** optional: day open minute and tick length, for the places' open/closed status (default: economy.json values) */
  open?: number;
  tickSeconds?: number;
  /** more tabs (M7: reports, operations, conditions) */
  extra?: { id: string; label: string; icon: string; render: () => preact.ComponentChildren }[];
  /** M9: summer wording for guest activities (summerApi activityCtx) */
  actx?: ActivityCtx;
}) {
  const [tab, setTab] = useState<string>("overview");
  const nm = useMemo<Names>(() => {
    const pn = new Map(places.map((p) => [p.id, p.name]));
    return {
      lift: names?.lift ?? ((id) => id),
      trail: names?.trail ?? ((id) => id),
      place: names?.place ?? ((id) => pn.get(id) ?? id),
    };
  }, [places, names?.lift, names?.trail, names?.place]);
  return (
    <div class="buildpanel resortpanel" data-testid="resort-panel">
      <div class="panels">
        {TABS.map((t) => (
          <button class={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)} data-testid={`resort-tab-${t.id}`}>
            <span>{t.icon}</span> {t.label}
          </button>
        ))}
        {extra.map((t) => (
          <button class={tab === t.id ? "on" : ""} onClick={() => setTab(t.id)} data-testid={`resort-tab-${t.id}`}>
            <span>{t.icon}</span> {t.label}
          </button>
        ))}
        <div class="spacer" />
        <span class="rs-cash" title="Cash in the bank">
          Bank <Money n={money} short />
        </span>
      </div>
      <div class="rs-body">
        {tab === "overview" && <Overview state={state} />}
        {tab === "money" && <MoneyTab state={state} />}
        {tab === "guests" && <GuestsTab state={state} names={nm} onSelectGuest={onSelectGuest} actx={actx} />}
        {extra.map((t) => (tab === t.id ? t.render() : null))}
        {tab === "places" && <PlacesTab state={state} places={places} minute={minuteOf(state, open, tickSeconds)} onSelectPlace={onSelectPlace} />}
      </div>
    </div>
  );
}

function Overview({ state }: { state: SimState }) {
  const t = state.today;
  const sat = avgSat(t);
  const hist = state.history.slice(-14);
  const complaints = topOf(t.complaints);
  const praise = topOf(t.praise);
  const here = onSite(state).length;
  return (
    <div class="rs-overview" data-testid="resort-overview">
      <div class="rs-stats">
        <div class="rs-stat">
          <span>Arrivals</span>
          <b data-testid="ov-arrivals">{t.arrivals}</b>
        </div>
        <div class="rs-stat">
          <span>Lodgers</span>
          <b data-testid="ov-lodgers">{t.lodgers}</b>
        </div>
        <div class="rs-stat">
          <span>On site · peak</span>
          <b data-testid="ov-peak">
            {here} <small>/ {t.peak}</small>
          </b>
        </div>
        <div class="rs-stat">
          <span>Lift rides</span>
          <b data-testid="ov-rides">{t.rides}</b>
        </div>
        <div class="rs-stat">
          <span>Happiness</span>
          <b data-testid="ov-sat" style={sat === null ? undefined : { color: satColor(sat) }}>
            {sat === null ? "–" : `${Math.round(sat)}%`}
          </b>
          <small class="muted">{t.departed ? `of ${t.departed} who left` : "nobody left yet"}</small>
        </div>
        <div class="rs-stat">
          <span>Today's net</span>
          <b>
            <Money n={net(t)} short />
          </b>
        </div>
      </div>
      <div class="rs-voices">
        <div class="rs-voice bad" data-testid="ov-complaints">
          <h4>😠 Complaints</h4>
          {complaints.length ? (
            complaints.map(([k, n]) => (
              <div>
                {cap(k)} <b>×{n}</b>
              </div>
            ))
          ) : (
            <div class="muted">No complaints today.</div>
          )}
        </div>
        <div class="rs-voice good" data-testid="ov-praise">
          <h4>😊 Praise</h4>
          {praise.length ? (
            praise.map(([k, n]) => (
              <div>
                {cap(k)} <b>×{n}</b>
              </div>
            ))
          ) : (
            <div class="muted">Nothing yet.</div>
          )}
        </div>
      </div>
      {hist.length > 0 && (
        <div class="rs-trends">
          <div>
            <span class="muted">Profit, last {hist.length} days</span>
            <Sparkline values={hist.map(net)} color="#3f9a5e" testid="ov-spark-profit" />
          </div>
          <div>
            <span class="muted">Guest happiness</span>
            <Sparkline values={hist.map((l) => avgSat(l) ?? 0)} color="#e0952a" testid="ov-spark-rating" />
          </div>
        </div>
      )}
    </div>
  );
}

function orderedKeys(r: Record<string, number>, known: string[]): string[] {
  return [...known, ...Object.keys(r).filter((k) => !known.includes(k)).sort()];
}

function MoneyTab({ state }: { state: SimState }) {
  const t = state.today;
  const inc = sum(t.income);
  const cost = sum(t.costs);
  const days = state.history.slice(-7).reverse();
  const season = seasonOf(state);
  return (
    <div class="rs-moneytab" data-testid="resort-money">
      <div class="rs-ledger">
        <h4>
          Income today <Money n={inc} />
        </h4>
        {orderedKeys(t.income, incomeKeys(season)).map((k) => (
          <div class={"rs-line" + (t.income[k] ? "" : " zero")}>
            <span>{incomeLabel(k)}</span>
            <Money n={t.income[k] ?? 0} />
          </div>
        ))}
      </div>
      <div class="rs-ledger">
        <h4>
          Costs today <Money n={-cost} />
        </h4>
        {orderedKeys(t.costs, costKeys(season)).map((k) => (
          <div class={"rs-line" + (t.costs[k] ? "" : " zero")}>
            <span>{costLabel(k)}</span>
            <Money n={-(t.costs[k] ?? 0)} />
          </div>
        ))}
        <div class="rs-line total" data-testid="money-net">
          <span>Net so far</span>
          <Money n={inc - cost} />
        </div>
      </div>
      <div class="rs-ledger wide">
        <h4>Last {days.length || ""} days</h4>
        {days.length ? (
          <table class="rs-table" data-testid="money-history">
            <thead>
              <tr>
                <th>Day</th>
                <th>Income</th>
                <th>Costs</th>
                <th>Net</th>
                <th>Guests</th>
              </tr>
            </thead>
            <tbody>
              {days.map((l) => (
                <tr>
                  <td>{l.day}</td>
                  <td>
                    <Money n={sum(l.income)} short />
                  </td>
                  <td>
                    <Money n={-sum(l.costs)} short />
                  </td>
                  <td>
                    <Money n={net(l)} short />
                  </td>
                  <td>{l.arrivals + l.lodgers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p class="muted">Your first day isn't over yet. Finished days show up here.</p>
        )}
      </div>
    </div>
  );
}

const MAX_ROWS = 200;

function GuestsTab({ state, names, onSelectGuest, actx }: { state: SimState; names: Names; onSelectGuest: (id: number) => void; actx?: ActivityCtx }) {
  const [q, setQ] = useState("");
  const all = onSite(state);
  const needle = q.trim().toLowerCase();
  const rows = needle
    ? all.filter((g) => {
        const hay = `${g.name} ${ARCH_NAME[g.arch]} ${activityText(g, names, actx)}`.toLowerCase();
        return hay.includes(needle);
      })
    : all;
  return (
    <div class="rs-guests" data-testid="resort-guests">
      <div class="rs-search">
        <input
          type="search"
          placeholder="🔍 Find a guest, type or activity…"
          value={q}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          data-testid="guest-search"
        />
        <span class="muted">
          {rows.length} of {all.length} on site{rows.length > MAX_ROWS ? ` · showing ${MAX_ROWS}` : ""}
        </span>
      </div>
      <div class="rs-glist">
        {rows.slice(0, MAX_ROWS).map((g) => (
          <button class="rs-grow" onClick={() => onSelectGuest(g.id)} data-testid={`guest-row-${g.id}`}>
            <span class="nm">{g.name}</span>
            <span class={"rs-arch " + g.arch}>{ARCH_NAME[g.arch]}</span>
            <SkillMark skill={g.skill} summer={actx?.season === "summer"} />
            <span class="act">{activityText(g, names, actx)}</span>
            <Bar value={g.sat} label="Satisfaction" />
          </button>
        ))}
        {!all.length && <p class="muted">No guests on site right now.</p>}
        {all.length > 0 && !rows.length && <p class="muted">Nobody matches “{q}”.</p>}
      </div>
    </div>
  );
}

function PlacesTab({ state, places, minute, onSelectPlace }: { state: SimState; places: Place[]; minute: number; onSelectPlace?: (id: string) => void }) {
  if (!places.length) return <p class="muted rs-pad">No working businesses yet. Build a ticket office, a café or a hotel in the village.</p>;
  const m = minute % 1440;
  return (
    <div class="rs-places" data-testid="resort-places">
      {places.map((p) => {
        const inHours = p.open <= p.close ? m >= p.open && m < p.close : m >= p.open || m < p.close;
        const closed = p.staff === 0 ? p.closedWhy ?? "can't operate" : !inHours ? "outside opening hours" : null;
        const users = state.using[p.id] ?? 0;
        const pricey = p.fair > 0 && p.price > p.fair * 1.3;
        return (
          <div
            class={"rs-place" + (closed ? " closed" : "") + (onSelectPlace ? " click" : "")}
            onClick={onSelectPlace ? () => onSelectPlace(p.id) : undefined}
            role={onSelectPlace ? "button" : undefined}
            data-testid={`place-row-${p.id}`}
          >
            <div class="hd">
              <b class="nm">{p.name}</b>
              {closed ? <span class="badge error">Closed</span> : <span class="badge ok">Open</span>}
            </div>
            <div class="svc">
              {p.services.map((s) => (
                <span class="chip">{SERVICE_LABEL[s]}</span>
              ))}
              {p.rooms.length > 0 && <span class="chip">{p.rooms.reduce((t, r) => t + r.beds, 0)} beds</span>}
            </div>
            <div class="facts">
              {p.fair > 0 && (
                <span class={pricey ? "rs-warn" : ""} title={`Guests think about ${fmtMoney(p.fair)} is fair at this quality`}>
                  {fmtMoney(p.price)} <small>(fair {fmtMoney(p.fair)})</small>
                  {pricey && " ⚠ pricey"}
                </span>
              )}
              <span title="Quality">★ {p.quality}</span>
              <span title="People using it now">
                👥 {users}/{p.capacity}
              </span>
              <span class="muted">
                {p.open === 0 && p.close >= 1440 ? "open all day" : `${hourText(p.open)}–${hourText(p.close)}`}
              </span>
            </div>
            {closed && <div class="why">⛔ {cap(closed)}</div>}
            {!closed && p.staff < 1 && <div class="why warn">⚠ Short-staffed: serving at {Math.round(p.staff * 100)}% speed</div>}
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ GuestInspector
const thoughtTime = (t: Thought["t"]) => `Day ${Math.floor(t / 1440)} · ${clockText(t % 1440)}`;

export function GuestInspector({ guest: g, names, onClose, actx }: { guest: Guest; names: Names; onClose: () => void; actx?: ActivityCtx }) {
  const thoughts = [...g.thoughts].reverse();
  const season: SeasonKind = actx?.season ?? "winter";
  const summer = season === "summer";
  return (
    <div class="rs-inspector" data-testid="guest-inspector">
      <div class="hd">
        <div>
          <h3>{g.name}</h3>
          <div class="sub">
            <span class={"rs-arch " + g.arch}>{ARCH_NAME[g.arch]}</span>
            <SkillMark skill={g.skill} summer={summer} />
            <span class="rs-budget" title="Spending budget">
              {"$".repeat(g.budget + 1)}
              <i>{"$".repeat(2 - g.budget)}</i>
            </span>
          </div>
        </div>
        <button class="close" onClick={onClose} title="Close" aria-label="Close" data-testid="guest-inspector-close">
          ✕
        </button>
      </div>
      <div class="now" data-testid="guest-activity">
        {activityText(g, names, actx)}
      </div>
      <div class="stay muted">
        {g.stay.kind === "day"
          ? "Day visitor"
          : `Staying at ${names.place(g.stay.place)} · ${g.stay.nightsLeft} night${g.stay.nightsLeft === 1 ? "" : "s"} left`}
        {g.ticket ? " · 🎫 ticket" : ""}
        {g.gear ? (summer ? " · 🚲 bike" : " · 🎿 gear") : ""}
      </div>
      <div class="sat">
        <span>Satisfaction</span>
        <Bar value={g.sat} label="Satisfaction" />
        <b style={{ color: satColor(g.sat) }}>{Math.round(g.sat)}</b>
      </div>
      <div class="needs">
        {needRows(season).map((n) => (
          <div class="need" data-testid={`guest-need-${n.id}`}>
            <span>
              {n.icon} {n.label}
            </span>
            <Bar value={g.needs[n.id]} label={n.label} />
          </div>
        ))}
      </div>
      <div class="facts">
        <span>
          Spent <Money n={g.spent} />
        </span>
        <span>
          {summer ? "Laps today" : "Runs today"} <b>{g.runs}</b>
        </span>
      </div>
      <div class="thoughts">
        {thoughts.length ? (
          thoughts.map((t) => (
            <div class={"th " + (t.mood > 0 ? "good" : t.mood < 0 ? "bad" : "meh")}>
              <span class="tm">{thoughtTime(t.t)}</span> “{t.text}”
            </div>
          ))
        ) : (
          <div class="muted">No thoughts yet.</div>
        )}
      </div>
    </div>
  );
}
