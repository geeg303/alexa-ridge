import { pressable } from "./a11y";
import { useEffect, useState } from "preact/hooks";
import { FOUNDATION_HEIGHTS } from "../core/build2";
import { floorSwatches, parseRef, type Swatch as Sw } from "../core/catalog";
import { MAX_LEVEL, MIN_LEVEL } from "../core/types";
import type { Game, ToolId, UIState } from "../game/engine";
import { levelName, money } from "../game/engine";
import { BuyPanel, BlueprintPanel, RoomsPanel, GameMenu, NameBox, PANELS } from "./panels";
import { BusinessPanel, VillageBar } from "./business";
import { MountainBar } from "./mountain";
import { GuestInspector, ResortPanel, SimClock } from "./resort";
import { AlertsToast, MountainStatus, OpsPanel, ReportsTab, SeasonReportModal, WeatherBadge } from "./reports";
import { OVERLAYS, overlaysFor, type OverlayKind } from "../render/overlays";
import { trailInfo } from "../core/sim/weather";
import { canAdvance, loadTutorial, nextStep, saveTutorial, shouldStartSummerTutorial, snapshot, SUMMER_TUTORIAL_STEPS, TUTORIAL_STEPS, type TutorialState } from "../core/tutorial";
import { groundLook, liftCarriesBikes, liftRunsIn, seasonOf } from "../core/season";
import { activityCtx, markSummerTutorialDone, pickReport, seasonMonths } from "../game/summerApi";
import { HelpButton, HelpCard, Spotlight, TutorialCard } from "./tutorial";
import { SoundControl } from "./soundControl";

/** localStorage, or a throwaway stand-in when it's blocked */
const store: Pick<Storage, "getItem" | "setItem"> = (() => {
  try {
    return window.localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  }
})();

function useGame(game: Game): UIState {
  const [s, setS] = useState(game.state);
  useEffect(() => game.subscribe(() => setS(game.state)), [game]);
  return s;
}

const Swatch = ({ c }: { c: string }) => <span class="swatch" style={{ background: c }} />;

export function App({ game }: { game: Game }) {
  const s = useGame(game);
  const w = game.world;
  const lot = s.lotId ? w.lot(s.lotId) : undefined;
  const hover = s.hoverLotId ? w.lot(s.hoverLotId) : undefined;
  const sim = game.sim.state;
  // ---- M8 tutorial: starts by itself on a brand-new game (not in automated tests), resumable, skippable
  const [tut, setTut] = useState<TutorialState | null>(() => {
    const saved = loadTutorial(store);
    const freshWorld = w.walls.size === 0 && w.trails.size === 0 && w.lifts.size === 0;
    if (saved) return saved;
    return freshWorld && !navigator.webdriver ? { step: 0, dismissed: false, completed: false } : null;
  });
  const [base, setBase] = useState(() => snapshot(w, sim));
  const [help, setHelp] = useState(false);
  const tutActive = !!tut && !tut.dismissed && !tut.completed && tut.step < TUTORIAL_STEPS.length && sim.showReport == null && !s.naming;
  const updateTut = (t: TutorialState) => {
    setTut(t);
    saveTutorial(store, t);
    setBase(snapshot(w, game.sim.state));
  };
  const tctx = { world: w, ui: { mode: s.mode, lotId: s.lotId, tool: s.tool, panel: s.panel, resortOpen: s.resortOpen, speed: s.speed }, sim, baseline: base };
  useEffect(() => {
    if (!tutActive) return;
    const n = nextStep(tut!.step, tctx, base);
    if (n === tut!.step) return;
    const id = setTimeout(() => updateTut({ ...tut!, step: n, completed: n >= TUTORIAL_STEPS.length }), 700);
    return () => clearTimeout(id);
  });
  // ---- M9 "Your first summer": the first time the season is summer (not in automated tests); done is saved in the sim
  const [stut, setStut] = useState(0);
  const [sbase, setSbase] = useState(() => snapshot(w, sim));
  const summerActive =
    !tutActive && !navigator.webdriver && shouldStartSummerTutorial(sim) && stut < SUMMER_TUTORIAL_STEPS.length && sim.showReport == null && !s.naming;
  const updateStut = (n: number) => {
    if (n >= SUMMER_TUTORIAL_STEPS.length) markSummerTutorialDone(game);
    setStut(n);
    setSbase(snapshot(w, game.sim.state));
  };
  useEffect(() => {
    if (!summerActive) return;
    const n = nextStep(stut, { ...tctx, baseline: sbase }, sbase, SUMMER_TUTORIAL_STEPS);
    if (n === stut) return;
    const id = setTimeout(() => updateStut(n), 700);
    return () => clearTimeout(id);
  });
  const season = seasonOf(sim);
  const months = seasonMonths(w.catalog.weather, sim.season);
  const actx = activityCtx(w);
  const report = pickReport(sim.reports, sim.showReport, sim.showReportKind);
  return (
    <div class="ui">
      <header class={"topbar" + (s.mode === "lot" ? " lotmode" : "")}>
        <div class="brand">
          <span class="logo">▲</span>
          <span class="name"> Alexa Ridge</span>
        </div>
        <div class="money" data-testid="money">
          {money(s.money)}
        </div>
        <div class="where">{s.mode === "lot" && lot ? `Editing: ${lot.name}` : s.mode === "mountain" ? "Mountain" : "Village view"}</div>
        <div class="spacer" />
        {s.mode === "lot" && (
          <div class="levels" title="Change level (Page Up / Page Down)">
            <button onClick={() => game.setLevel(s.level - 1)} disabled={s.level <= MIN_LEVEL} data-testid="level-down" aria-label="Level down" title="Level down">
              ▼
            </button>
            <span class="lvl" data-testid="level">
              {levelName(s.level)}
            </span>
            <button onClick={() => game.setLevel(s.level + 1)} disabled={s.level >= MAX_LEVEL} data-testid="level-up" aria-label="Level up" title="Level up">
              ▲
            </button>
          </div>
        )}
        <button title="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => game.undo()} data-testid="undo">
          ↶ Undo
        </button>
        <button title="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={() => game.redo()} data-testid="redo">
          ↷ Redo
        </button>
        <button title="Rotate left (Q)" aria-label="Rotate left" onClick={() => game.rotate(-1)}>
          ⟲
        </button>
        <button title="Rotate right (E)" aria-label="Rotate right" onClick={() => game.rotate(1)}>
          ⟳
        </button>
        {s.mode === "lot" && (
          <div class="seg" title="Walls (C)">
            {(["up", "cutaway", "down"] as const).map((v) => (
              <button class={s.wallView === v ? "on" : ""} onClick={() => game.setWallView(v)} data-testid={`walls-${v}`}>
                {v === "up" ? "Walls up" : v === "cutaway" ? "Cutaway" : "Walls down"}
              </button>
            ))}
          </div>
        )}
        {s.mode !== "village" ? (
          <button class="primary" onClick={() => game.exitToVillage()} data-testid="to-village">
            ⌂ Village
          </button>
        ) : null}
        {s.mode !== "mountain" ? (
          <button class="primary" onClick={() => game.enterMountain()} data-testid="to-mountain" title="Mountain view (M)">
            ⛰ Mountain
          </button>
        ) : null}
        <SoundControl sound={game.sound} />
        <HelpButton onClick={() => setHelp(!help)} />
        <GameMenu game={game} s={s} />
      </header>
      <div class="simbar">
        <SimClock state={game.sim.state} open={w.catalog.economy.day.open} tickSeconds={w.catalog.economy.tickSeconds} onSpeed={(sp) => game.setSpeed(sp)} />
        <WeatherBadge weather={sim.weather} forecast={sim.forecast} season={sim.season} kinds={w.catalog.weather.kinds} months={months} />
        <button class={s.resortOpen ? "on" : ""} title="Your resort: money, guests, reports and operations" onClick={() => game.toggleResort()} data-testid="resort-toggle">
          📊 Resort
        </button>
        <select class="overlay-pick" value={s.overlay} title="Map overlay" onChange={(e) => game.setOverlay((e.target as HTMLSelectElement).value as OverlayKind)} data-testid="overlay-pick">
          {overlaysFor(seasonOf(sim)).map((o) => (
            <option value={o.id}>{o.id === "none" ? "🗺 No overlay" : `🗺 ${o.name}`}</option>
          ))}
        </select>
      </div>
      {s.overlay !== "none" && (
        <div class="overlay-legend" data-testid="overlay-legend">
          {OVERLAYS.find((o) => o.id === s.overlay)?.legend.map((l) => (
            <span>
              <i style={{ background: l.color }} /> {l.label}
            </span>
          ))}
        </div>
      )}
      {s.stats && <Stats game={game} />}
      {tutActive && (
        <>
          <Spotlight target={TUTORIAL_STEPS[tut!.step].target} />
          <TutorialCard
            step={TUTORIAL_STEPS[tut!.step]}
            index={tut!.step}
            total={TUTORIAL_STEPS.length}
            canNext={canAdvance(tut!.step, tctx, base)}
            onNext={() => {
              const n = tut!.step + 1;
              updateTut({ ...tut!, step: Math.min(n, TUTORIAL_STEPS.length - 1), completed: n >= TUTORIAL_STEPS.length });
            }}
            onBack={() => updateTut({ ...tut!, step: Math.max(0, tut!.step - 1) })}
            onSkip={() => updateTut({ ...tut!, dismissed: true })}
          />
        </>
      )}
      {summerActive && (
        <>
          <Spotlight target={SUMMER_TUTORIAL_STEPS[stut].target} />
          <TutorialCard
            kind="summer"
            skipLabel="Skip summer tips"
            step={SUMMER_TUTORIAL_STEPS[stut]}
            index={stut}
            total={SUMMER_TUTORIAL_STEPS.length}
            canNext={canAdvance(stut, { ...tctx, baseline: sbase }, sbase, SUMMER_TUTORIAL_STEPS)}
            onNext={() => updateStut(stut + 1)}
            onBack={() => updateStut(Math.max(0, stut - 1))}
            onSkip={() => updateStut(SUMMER_TUTORIAL_STEPS.length)}
          />
        </>
      )}
      {help && (
        <HelpCard
          onClose={() => setHelp(false)}
          onRestartTutorial={() => {
            setHelp(false);
            updateTut({ step: 0, dismissed: false, completed: false });
          }}
        />
      )}
      <AlertsToast alerts={(sim.alerts ?? []).filter((a) => a.t >= sim.day * 1440 + game.sim.minute() - 40).slice(-3)} />
      {report && <SeasonReportModal report={report} onClose={() => game.dismissReport()} />}

      {s.guest !== null && game.sim.guest(s.guest) && (
        <GuestInspector guest={game.sim.guest(s.guest)!} names={game.simNames()} onClose={() => game.selectGuest(null)} actx={actx} />
      )}
      {s.mode === "village" && s.guest === null && (
        <aside class="lotpanel">
          {lot ? (
            <>
              <h2>{lot.name}</h2>
              <p>
                {lot.w} × {lot.h} m · {lot.owned ? <b class="owned">You own this lot</b> : <span>For sale: {money(lot.price)}</span>}
              </p>
              {!lot.owned && (
                <button class="primary" disabled={lot.price > s.money} onClick={() => game.buySelectedLot()} data-testid="buy-lot">
                  Buy lot ({money(lot.price)})
                </button>
              )}
              {lot.owned && (
                <button class="primary" onClick={() => game.enterLot(lot.id)} data-testid="edit-lot">
                  Build on this lot →
                </button>
              )}
            </>
          ) : (
            <>
              <h2>Welcome to Alexa Ridge</h2>
              <p>
                Click a lot to see it. Gold outlines are <b class="owned">yours</b>; white ones are for sale.
              </p>
              {hover && (
                <p class="muted">
                  {hover.name} · {hover.w}×{hover.h} m · {hover.owned ? "owned" : money(hover.price)}
                </p>
              )}
            </>
          )}
          <p class="help">Right-drag: orbit · Middle-drag / WASD: pan · Wheel: zoom · Q/E: rotate · Tab: enter/leave lot</p>
        </aside>
      )}

      {s.resortOpen ? (
        <ResortPanel
          state={game.sim.state}
          places={game.sim.places()}
          money={s.money}
          names={game.simNames()}
          open={w.catalog.economy.day.open}
          tickSeconds={w.catalog.economy.tickSeconds}
          onSelectGuest={(id) => game.selectGuest(id)}
          actx={actx}
          extra={[
            { id: "reports", label: "Reports", icon: "📈", render: () => <ReportsTab state={sim} months={months} names={game.simNames()} /> },
            {
              id: "conditions",
              label: "Conditions",
              icon: season === "summer" ? "🥾" : "❄️",
              render: () => (
                <MountainStatus
                  names={game.simNames()}
                  snow={sim.snow}
                  liftOps={sim.liftOps}
                  lifts={sim.lifts}
                  trailIds={[...w.trails.keys()]}
                  liftIds={[...w.lifts.keys()]}
                  open={w.catalog.economy.day.open}
                  tickSeconds={w.catalog.economy.tickSeconds}
                  season={season}
                  wet={sim.wet}
                  trailOf={(id) => w.trails.get(id)}
                  liftSummer={(id) => {
                    const l = w.lifts.get(id);
                    const d = l ? w.catalog.lifts.find((x) => x.id === l.def) : undefined;
                    return { runs: !!d && liftRunsIn(d, "summer"), bikes: !!d && liftCarriesBikes(d) };
                  }}
                />
              ),
            },
            {
              id: "ops",
              label: "Operations",
              icon: "⚙️",
              render: () => (
                <OpsPanel
                  ops={sim.ops ?? { maintenance: 1, avalancheControl: true, seasonPass: w.catalog.weather.seasonPass.default, snowmaking: true }}
                  onChange={(o) => game.setOps(o)}
                  liftCount={w.lifts.size}
                  riskyTrails={[...w.trails.keys()].filter((id) => trailInfo(w, id).p90 >= w.catalog.weather.avalanche.minSlope).length}
                  passHolders={sim.passHolders ?? 0}
                  passFair={w.catalog.weather.seasonPass.fairAt}
                  rating={sim.rating}
                  season={season}
                />
              ),
            },
          ]}
        />
      ) : (
        <>
          {s.mode === "lot" && lot?.owned && <BuildPanel game={game} s={s} />}
          {s.mode === "village" && <VillageBar game={game} s={s} />}
          {s.mode === "mountain" && <MountainBar game={game} s={s} />}
        </>
      )}

      {s.preview && (
        <div class={"preview" + (s.preview.bad ? " bad" : "")} style={{ left: `${s.preview.x + 16}px`, top: `${s.preview.y + 14}px` }} data-testid="preview">
          {s.preview.text}
        </div>
      )}
      {s.toast && <div class="toast">{s.toast}</div>}
      {s.naming && <NameBox game={game} suggestion={s.naming.suggestion} size={s.naming.size} />}
    </div>
  );
}

const TABS: { tool: ToolId; label: string; icon: string }[] = [
  { tool: "room", label: "Rooms", icon: "▭" },
  { tool: "wall", label: "Walls", icon: "▯" },
  { tool: "floor", label: "Floors", icon: "▦" },
  { tool: "paint", label: "Wallpaper", icon: "🖌" },
  { tool: "door", label: "Doors", icon: "🚪" },
  { tool: "window", label: "Windows", icon: "🪟" },
  { tool: "stairs", label: "Stairs", icon: "🪜" },
  { tool: "roof", label: "Roofs", icon: "⌂" },
  { tool: "terrain", label: "Terrain", icon: "⛰" },
  { tool: "sell", label: "Sell", icon: "✖" },
  { tool: "eyedropper", label: "Eyedropper", icon: "💧" },
];

const DIRS = ["north", "east", "south", "west"];

/** Card with clickable swatch dots; the selected item is "id@swatch". */
function SwatchCard(p: { game: Game; s: UIState; id: string; title: string; sub: string; swatches: Sw[]; pair?: boolean }) {
  const cur = p.s.item ? parseRef(p.s.item) : null;
  const on = cur?.id === p.id;
  const sel = on ? cur!.sw : 0;
  const sw = p.swatches[Math.min(sel, p.swatches.length - 1)];
  return (
    <div class={"card" + (on ? " on" : "")} {...pressable(() => p.game.setItem(p.game.withSwatch(p.id, on ? sel : 0)), on)} data-testid={`item-${p.id}`}>
      <div class="sw">
        <Swatch c={sw.color} />
        {p.pair !== false && <Swatch c={sw.alt} />}
      </div>
      <div class="t">{p.title}</div>
      <div class="s">{p.sub}</div>
      {p.swatches.length > 1 && (
        <div class="dots">
          {p.swatches.map((x, i) => (
            <span
              class={"dot" + (on && i === sel ? " on" : "")}
              style={{ background: x.color, borderColor: x.alt }}
              title={x.name ?? `Colour ${i + 1}`}
              data-testid={`swatch-${p.id}-${i}`}
              onClick={(e) => {
                e.stopPropagation();
                p.game.setItem(p.game.withSwatch(p.id, i));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function BuildPanel({ game, s }: { game: Game; s: UIState }) {
  return (
    <div class="buildpanel" data-testid="build-panel">
      <div class="panels">
        {PANELS.map((p) => (
          <button class={s.panel === p.id ? "on" : ""} onClick={() => game.setPanel(p.id)} data-testid={`panel-${p.id}`}>
            <span>{p.icon}</span> {p.label}
          </button>
        ))}
        <div class="spacer" />
        <span class="muted">
          {levelName(s.level)}: {s.rooms ? `${s.rooms} room${s.rooms > 1 ? "s" : ""}` : "no rooms"}
          {s.foundation ? ` · ${s.foundation} m foundation` : ""}
        </span>
      </div>
      {s.panel === "build" && <BuildTools game={game} s={s} />}
      {s.panel === "buy" && <BuyPanel game={game} s={s} />}
      {s.panel === "blueprints" && <BlueprintPanel game={game} s={s} />}
      {s.panel === "rooms" && <RoomsPanel game={game} s={s} />}
      {s.panel === "business" && <BusinessPanel game={game} s={s} />}
    </div>
  );
}

function BuildTools({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  const lot = s.lotId ? game.world.lot(s.lotId) : undefined;
  let cards: preact.JSX.Element[] = [];
  let hint = "";
  let extra: preact.JSX.Element | null = null;
  if (s.tool === "wall" || s.tool === "room") {
    cards = cat.wallStyles.map((w) => (
      <Card key={w.id} on={s.item === w.id} onClick={() => game.setItem(w.id)} title={w.name} sub={`${money(w.price)}/m · ${w.kind === "fence" ? "fence/railing" : w.kind}`} id={w.id}>
        <Swatch c={w.color} />
      </Card>
    ));
    hint =
      s.tool === "room"
        ? "Drag a rectangle: 4 walls + floor. Upper floors need walls below (they can overhang 2 m)."
        : "Drag to draw walls; runs snap straight or to 45°. Railings work on decks and balconies.";
    if (s.tool === "room")
      extra = (
        <>
          <label>
            Floor:&nbsp;
            <select value={s.roomFloor ?? ""} onChange={(e) => game.setRoomFloor((e.target as HTMLSelectElement).value || null)}>
              <option value="">No floor</option>
              {cat.floors.map((f) => (
                <option value={f.id}>{f.name}</option>
              ))}
            </select>
          </label>
          <label title="Raises the ground floor on a stone plinth">
            Foundation:&nbsp;
            <select value={String(s.foundation)} onChange={(e) => game.setFoundation(Number((e.target as HTMLSelectElement).value))} data-testid="foundation">
              {FOUNDATION_HEIGHTS.map((h) => (
                <option value={String(h)}>{h ? `${h} m` : "None"}</option>
              ))}
            </select>
          </label>
        </>
      );
  } else if (s.tool === "floor") {
    cards = [
      ...cat.floors.map((f) => <SwatchCard key={f.id} game={game} s={s} id={f.id} title={f.name} sub={`${money(f.price)}/tile`} swatches={floorSwatches(f)} />),
      <Card key="erase" on={s.item === "erase"} onClick={() => game.setItem("erase")} title="Remove floor" sub="refund" id="erase">
        <span class="swatch erase">✖</span>
      </Card>,
    ];
    hint = s.floorFill ? "Click inside a room to floor all of it." : "Drag to paint tiles. Upstairs, floor outside the walls makes a balcony or deck.";
    extra = (
      <label>
        <input type="checkbox" checked={s.floorFill} onChange={(e) => game.setFloorFill((e.target as HTMLInputElement).checked)} /> Fill whole room
      </label>
    );
  } else if (s.tool === "paint") {
    cards = cat.wallCoverings.map((c) => <SwatchCard key={c.id} game={game} s={s} id={c.id} title={c.name} sub={`${money(c.price)}/side`} swatches={c.swatches} />);
    hint = s.paintRoom ? "Click inside a room to cover all of its walls." : "Click a wall side, or drag along a wall to cover a run. The side you point at gets painted.";
    extra = (
      <label>
        <input type="checkbox" checked={s.paintRoom} onChange={(e) => game.setPaintRoom((e.target as HTMLInputElement).checked)} data-testid="paint-room" /> Whole room
      </label>
    );
  } else if (s.tool === "door" || s.tool === "window") {
    cards = cat.openings
      .filter((o) => o.type === s.tool)
      .map((o) => (
        <Card key={o.id} on={s.item === o.id} onClick={() => game.setItem(o.id)} title={o.name} sub={`${money(o.price)} · ${o.width} m`} id={o.id}>
          <Swatch c={o.colors.frame} />
          <Swatch c={o.colors.glass ?? o.colors.panel ?? o.colors.frame} />
        </Card>
      ));
    hint = "Point at a full-height wall and click.";
    extra = <span class="muted">Facing: {s.flip ? "flipped" : "normal"} (F)</span>;
  } else if (s.tool === "stairs") {
    cards = cat.stairs.map((d) => (
      <Card key={d.id} on={s.item === d.id} onClick={() => game.setItem(d.id)} title={d.name} sub={`${money(d.price)} · ${d.footprint[0]}×${d.footprint[1]}`} id={d.id}>
        <Swatch c={d.colors.tread} />
        <Swatch c={d.colors.stringer} />
      </Card>
    ));
    hint = "Click to place, climbing to the level above. Straight stairs need floor at the top to step onto. R turns them.";
    extra = <span class="muted">Climbs toward: {DIRS[s.dir]} (R)</span>;
  } else if (s.tool === "roof") {
    cards = cat.roofMaterials.map((m) => <SwatchCard key={m.id} game={game} s={s} id={m.id} title={m.name} sub={`${money(m.price)}/m²`} swatches={m.swatches} />);
    hint = "Drag over a building to roof it, or click an existing roof to restyle it. R turns the ridge.";
    extra = (
      <>
        <div class="seg">
          {cat.roofTypes.map((t) => (
            <button class={s.roof.type === t.id ? "on" : ""} onClick={() => game.setRoof({ type: t.id, pitch: t.id === "flat" ? 0 : s.roof.type === "flat" || t.id === "aframe" ? t.defaultPitch : s.roof.pitch })} data-testid={`roof-${t.id}`}>
              {t.name}
            </button>
          ))}
        </div>
        <label>
          Pitch {s.roof.pitch}°&nbsp;
          <input type="range" min={0} max={70} value={s.roof.pitch} disabled={s.roof.type === "flat"} onInput={(e) => game.setRoof({ pitch: Number((e.target as HTMLInputElement).value) })} />
        </label>
        <label>
          Eaves&nbsp;
          <select value={String(s.roof.eave)} onChange={(e) => game.setRoof({ eave: Number((e.target as HTMLSelectElement).value) })}>
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <option value={String(v)}>{v} m</option>
            ))}
          </select>
        </label>
        <button class="primary" onClick={() => game.autoRoof()} data-testid="auto-roof">
          Auto-roof
        </button>
      </>
    );
  } else if (s.tool === "terrain") {
    const modes = [
      ["raise", "Raise"],
      ["lower", "Lower"],
      ["flatten", "Flatten"],
      ["smooth", "Smooth"],
      ["paint", "Paint ground"],
      ["lake", "💧 Lake"],
      ["drain", "Drain"],
    ] as const;
    const season = seasonOf(game.world.sim);
    if (s.terrain.mode === "paint")
      cards = cat.ground
        .map((g, i) => ({ g, i, look: groundLook(g, season) }))
        .filter(({ g }) => g.tool !== "water") // water only comes from the Lake tool
        .map(({ g, i, look }) => (
          <Card key={g.id} on={s.item === String(i)} onClick={() => game.setItem(String(i))} title={look.name} sub={`${money(g.price)}/tile`} id={`ground-${g.id}`}>
            <Swatch c={look.color} />
            <Swatch c={look.alt} />
          </Card>
        ));
    hint =
      s.terrain.mode === "lake"
        ? "Paint water to make a lake. Docks, piers and beaches go at its edge. It freezes over in winter."
        : s.terrain.mode === "drain"
          ? "Drag over water to drain it back to grass."
          : "Drag on your lot (and up to 4 m around it). Ground under buildings stays put. One drag = one undo step.";
    extra = (
      <>
        <div class="seg">
          {modes.map(([m, label]) => (
            <button class={s.terrain.mode === m ? "on" : ""} onClick={() => game.setTerrain({ mode: m })} data-testid={`terrain-${m}`}>
              {label}
            </button>
          ))}
        </div>
        <label>
          Brush&nbsp;
          <select value={String(s.terrain.radius)} onChange={(e) => game.setTerrain({ radius: Number((e.target as HTMLSelectElement).value) })}>
            {[1, 2, 3, 5, 8].map((r) => (
              <option value={String(r)}>{r} m</option>
            ))}
          </select>
        </label>
      </>
    );
  } else if (s.tool === "sell") {
    hint = "Click furniture, a door, window, staircase or roof to sell it, or drag along walls to remove them. Full refund for now.";
  } else if (s.tool === "eyedropper") {
    hint = "Click any furniture, wall side, floor, door, window, stairs or roof to copy its style. Tip: Ctrl+click does this with any tool.";
  }
  void lot;
  return (
    <>
      <div class="tabs">
        {TABS.map((t) => (
          <button class={s.tool === t.tool ? "on" : ""} onClick={() => game.setTool(t.tool)} data-testid={`tool-${t.tool}`}>
            <span>{t.icon}</span> {t.label}
          </button>
        ))}
      </div>
      {cards.length > 0 && <div class="cards">{cards}</div>}
      <div class="hintrow">
        <span class="muted">{hint}</span>
        {extra}
      </div>
    </>
  );
}

function Card(p: { on: boolean; onClick: () => void; title: string; sub: string; id: string; children: preact.ComponentChildren }) {
  return (
    <button class={"card" + (p.on ? " on" : "")} onClick={p.onClick} data-testid={`item-${p.id}`}>
      <div class="sw">{p.children}</div>
      <div class="t">{p.title}</div>
      <div class="s">{p.sub}</div>
    </button>
  );
}

/** M8: frame stats (F3, or ?perf=1): frames per second, JS time per frame, draw calls, triangles, guests. */
function Stats({ game }: { game: Game }) {
  const [, tick] = useState(0);
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let f0 = game.perf.frames,
      t0 = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      setFps(((game.perf.frames - f0) * 1000) / (now - t0));
      f0 = game.perf.frames;
      t0 = now;
      tick((n) => n + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [game]);
  const p = game.perf;
  const info = game.renderer.info.render;
  const g = game.sim.state.guests.filter((x) => x.act.k !== "gone").length;
  return (
    <div class="statsbox" data-testid="stats">
      <b class={fps >= 55 ? "good" : fps >= 30 ? "ok" : "bad"}>{fps.toFixed(0)} fps</b>
      <span>JS {p.frame.toFixed(1)} ms/frame (sim {p.sim.toFixed(1)}, guests {p.guests.toFixed(1)}, render call {p.render.toFixed(1)})</span>
      <span>
        {info.calls} draw calls · {(info.triangles / 1000).toFixed(0)}k triangles · {g} guests
      </span>
    </div>
  );
}
