// M5 panel: the mountain bar (Trails, Lifts, Network) shown in Mountain view.
import type { LiftDef } from "../core/catalog";
import type { Game, LiftRow, MountainPanel, TrailRow, UIState } from "../game/engine";
import { money } from "../game/engine";

const TABS: { id: MountainPanel; label: string; icon: string }[] = [
  { id: "trails", label: "Trails", icon: "⛷" },
  { id: "lifts", label: "Lifts", icon: "🚡" },
  { id: "network", label: "Ski area", icon: "🗺" },
];
const SYM: Record<string, string> = { circle: "●", square: "■", diamond: "◆", "double-diamond": "◆◆" };
const SEV = { error: "⛔", warn: "⚠", tip: "💡" } as const;
const mins = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

function RatingBadge({ game, id }: { game: Game; id: string }) {
  const r = game.world.catalog.rating(id);
  return (
    <span class={"rating " + r.id} title={r.name}>
      {SYM[r.sign]} {r.name}
    </span>
  );
}

export function MountainBar({ game, s }: { game: Game; s: UIState }) {
  return (
    <div class="buildpanel mountainbar" data-testid="mountain-bar">
      <div class="panels">
        {TABS.map((p) => (
          <button class={s.mtnPanel === p.id ? "on" : ""} onClick={() => game.setMtnPanel(p.id)} data-testid={`mpanel-${p.id}`}>
            <span>{p.icon}</span> {p.label}
          </button>
        ))}
        <div class="spacer" />
        <button class={s.tool === "select" ? "on" : ""} onClick={() => game.setTool("select")} data-testid="mtool-select" title="Click a trail or lift to see it">
          ☝ Pick
        </button>
        <button class={s.tool === "sell" ? "on" : ""} onClick={() => game.setTool("sell")} data-testid="mtool-sell">
          ✖ Remove
        </button>
      </div>
      {s.mtnPanel === "trails" && <TrailsPanel game={game} s={s} />}
      {s.mtnPanel === "lifts" && <LiftsPanel game={game} s={s} />}
      {s.mtnPanel === "network" && <NetworkPanel game={game} s={s} />}
    </div>
  );
}

function TrailsPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  const focus = s.skiFocus?.kind === "trail" ? s.trailRows.find((r) => r.id === s.skiFocus!.id) : undefined;
  return (
    <div class="mtnpanel">
      <div class="tabs filters">
        <button class={s.tool === "trail" ? "on primary" : ""} onClick={() => game.setTool("trail")} data-testid="tool-trail">
          ⛷ Paint a trail
        </button>
        <span>Width</span>
        <div class="seg">
          {cat.trails.widths.map((w) => (
            <button class={s.trailWidth === w ? "on" : ""} onClick={() => game.setTrailWidth(w)} data-testid={`trailw-${w}`}>
              {w} m
            </button>
          ))}
        </div>
        <label title="Leave the trees standing: cheaper, rates harder">
          <input type="checkbox" checked={s.trailGlade} onChange={(e) => game.setTrailGlade((e.target as HTMLInputElement).checked)} data-testid="trail-glade" /> Glade (keep trees)
        </label>
        <span class="muted">
          Drag from the top down. Steepness sets the sign:{" "}
          {cat.trails.ratings.map((r, i) => `${SYM[r.sign]} ${i === cat.trails.ratings.length - 1 ? "steeper" : `under ${r.maxSlope}°`}`).join(" · ")}
        </span>
      </div>
      <div class="mtnbody">
        <div class="mtnlist" data-testid="trail-list">
          {!s.trailRows.length && <p class="muted">No trails yet. Pick a width and drag down the mountain.</p>}
          {s.trailRows.map((r) => (
            <button class={"mtnrow" + (focus?.id === r.id ? " on" : "")} onClick={() => game.focusSki("trail", r.id)} data-testid={`trail-${r.name}`}>
              <RatingBadge game={game} id={r.stats.rating} />
              <span class="nm">{r.name}</span>
              <span class="muted">{Math.round(r.stats.length)} m</span>
              {r.issues ? <b class="badge warn">⚠ {r.issues}</b> : <b class="badge ok">✓</b>}
            </button>
          ))}
        </div>
        {focus && <TrailDetail game={game} r={focus} s={s} />}
      </div>
    </div>
  );
}

function TrailDetail({ game, r, s }: { game: Game; r: TrailRow; s: UIState }) {
  const cat = game.world.catalog;
  const st = r.stats;
  const issues = s.skiIssues.filter((i) => i.trailId === r.id);
  const guns = st.guns * cat.trails.costs.snowGun;
  return (
    <div class="mtndetail" data-testid="trail-detail">
      <h3>
        <input class="rename" value={r.name} onChange={(e) => game.setTrailSettings(r.id, { name: (e.target as HTMLInputElement).value })} data-testid="trail-name" />
        <RatingBadge game={game} id={st.rating} />
      </h3>
      <div class="facts">
        <span>
          <b>{Math.round(st.length)} m</b> long
        </span>
        <span>
          <b>{Math.round(st.drop)} m</b> drop
        </span>
        <span title="90% of the trail is this steep or gentler">
          steepest parts <b data-testid="trail-p90">{Math.round(st.p90)}°</b>
        </span>
        <span>
          {r.width} m wide{r.glade ? " · glade" : ""}
        </span>
        <span>trees {Math.round(st.forest * 100)}%</span>
      </div>
      <div class="facts muted">
        From: {r.from.length ? r.from.join(", ") : "nothing"} → To: {r.to.length ? r.to.join(", ") : "nothing"}
      </div>
      <div class="bizgrid">
        <label>
          <span>Sign</span>
          <select value={r.override ? st.rating : ""} onChange={(e) => game.setTrailSettings(r.id, { rating: ((e.target as HTMLSelectElement).value || null) as never })} data-testid="trail-sign">
            <option value="">Automatic ({cat.rating(st.auto).name})</option>
            {cat.trails.ratings.map((x) => (
              <option value={x.id}>
                {SYM[x.sign]} {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Grooming</span>
          <span class="row">
            <input type="checkbox" checked={r.groom} onChange={(e) => game.setTrailSettings(r.id, { groom: (e.target as HTMLInputElement).checked })} data-testid="trail-groom" /> Groom every night
          </span>
        </label>
        <label>
          <span>Snowmaking</span>
          <span class="row">
            <input type="checkbox" checked={r.snow} onChange={(e) => game.setTrailSettings(r.id, { snow: (e.target as HTMLInputElement).checked })} data-testid="trail-snow" /> {st.guns} snow guns ({money(guns)})
          </span>
        </label>
        <label>
          <span>Open</span>
          <span class="row">
            <input type="checkbox" checked={!game.world.trails.get(r.id)?.closed} onChange={(e) => game.setTrailSettings(r.id, { closed: !(e.target as HTMLInputElement).checked })} data-testid="trail-open" /> Open to guests
          </span>
        </label>
        <label>
          <span>&nbsp;</span>
          <button onClick={() => game.sellSki("trail", r.id)} data-testid="trail-remove">
            ✖ Remove trail
          </button>
        </label>
      </div>
      {issues.length > 0 && (
        <ul class="issues">
          {issues.map((i) => (
            <li class={i.severity}>
              {SEV[i.severity]} {i.text}
            </li>
          ))}
        </ul>
      )}
      {(() => {
        const sn = game.sim.state.snow?.[r.id];
        return sn ? (
          <p class="small" data-testid="trail-conditions">
            Today: <b>{sn.surface}</b>, {Math.round(sn.depth)} cm base{sn.fresh >= 5 ? `, ${Math.round(sn.fresh)} cm fresh` : ""}
            {sn.risk >= 0.2 ? ` · avalanche risk ${Math.round(sn.risk * 100)}%` : ""}
            {sn.closed ? <b class="bad"> · closed: {sn.closed}</b> : ""}
          </p>
        ) : (
          <p class="muted small">Snow conditions show once the season clock is running. Grooming keeps the surface smooth; snowmaking adds base on cold nights.</p>
        );
      })()}
    </div>
  );
}

function LiftsPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  const focus = s.skiFocus?.kind === "lift" ? s.liftRows.find((r) => r.id === s.skiFocus!.id) : undefined;
  return (
    <div class="mtnpanel">
      <div class="tabs filters">
        <span class="muted">
          {s.liftBase ? "Now click where the top station goes (Esc cancels)." : "Pick a lift, click the bottom station, then the top. Towers go in by themselves."}
        </span>
      </div>
      <div class="mtnbody">
        <div class="cards liftcards" data-testid="lift-cards">
          {cat.lifts.map((d) => (
            <LiftCard game={game} d={d} on={s.tool === "lift" && s.item === d.id} />
          ))}
        </div>
        <div class="mtnlist" data-testid="lift-list">
          {s.liftRows.map((r) => (
            <button class={"mtnrow" + (focus?.id === r.id ? " on" : "")} onClick={() => game.focusSki("lift", r.id)} data-testid={`lift-${r.name}`}>
              <span class="nm">🚡 {r.name}</span>
              <span class="muted">{r.stats.capacity.toLocaleString("en-US")}/h</span>
              {r.issues ? <b class="badge warn">⚠ {r.issues}</b> : <b class="badge ok">✓</b>}
            </button>
          ))}
        </div>
        {focus && <LiftDetail game={game} r={focus} s={s} />}
      </div>
    </div>
  );
}

function LiftCard({ game, d, on }: { game: Game; d: LiftDef; on: boolean }) {
  return (
    <div class={"card lift" + (on ? " on" : "")} onClick={() => game.setTool("lift", d.id)} role="button" data-testid={`liftdef-${d.id}`} title={d.desc}>
      <span class="swatch" style={{ background: d.colors.carrier, borderColor: d.colors.station }}>
        {d.kind === "carpet" ? "▬" : d.kind === "surface" ? "T" : d.kind === "gondola" ? "▣" : d.seats}
      </span>
      <div class="t">{d.name}</div>
      <div class="s">
        {d.capacity.toLocaleString("en-US")}/h · from {money(Math.round((d.price + d.pricePerM * d.minLength) / 1000) * 1000)}
      </div>
    </div>
  );
}

function LiftDetail({ game, r, s }: { game: Game; r: LiftRow; s: UIState }) {
  const def = game.world.catalog.lift(r.def);
  const st = r.stats;
  const issues = s.skiIssues.filter((i) => i.liftId === r.id);
  return (
    <div class="mtndetail" data-testid="lift-detail">
      <h3>
        <input class="rename" value={r.name} onChange={(e) => game.renameLift(r.id, (e.target as HTMLInputElement).value)} data-testid="lift-name" />
        <span class="muted">{def.name}</span>
      </h3>
      <div class="facts">
        <span>
          <b>{Math.round(st.length)} m</b> long
        </span>
        <span>
          rises <b>{Math.round(st.rise)} m</b>
        </span>
        <span>
          ride <b data-testid="lift-ride">{mins(st.rideTime)}</b>
        </span>
        <span>
          <b>{st.capacity.toLocaleString("en-US")}</b> skiers/hour
        </span>
        <span>
          {st.towers} towers (tallest {Math.round(st.tallest)} m)
        </span>
        <span>{st.carriers} {def.kind === "gondola" ? "cabins" : def.kind === "surface" ? "T-bars" : def.kind === "carpet" ? "belt" : "chairs"}</span>
      </div>
      <div class="facts muted">
        Skied to by: {r.up.length ? r.up.join(", ") : "nothing"} · Trails from the top: {r.down.length ? r.down.join(", ") : "none"}
      </div>
      {issues.length > 0 && (
        <ul class="issues">
          {issues.map((i) => (
            <li class={i.severity}>
              {SEV[i.severity]} {i.text}
            </li>
          ))}
        </ul>
      )}
      <p class="muted small">
        Upkeep {money(def.upkeep)}/day from M6. Queues fill up when guests arrive.{" "}
        <button onClick={() => game.sellSki("lift", r.id)} data-testid="lift-remove">
          ✖ Remove lift
        </button>
      </p>
    </div>
  );
}

function NetworkPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  const counts = cat.trails.ratings.map((r) => ({ r, n: s.trailRows.filter((t) => t.stats.rating === r.id).length }));
  const km = s.trailRows.reduce((t, r) => t + r.stats.length, 0) / 1000;
  const cap = s.liftRows.reduce((t, r) => t + r.stats.capacity, 0);
  const vert = s.trailRows.length ? Math.round(Math.max(...s.trailRows.map((r) => r.stats.topH)) - Math.min(...s.trailRows.map((r) => r.stats.bottomH))) : 0;
  return (
    <div class="mtnpanel netpanel" data-testid="network-panel">
      <div class="facts big">
        {counts.map(({ r, n }) => (
          <span>
            <RatingBadge game={game} id={r.id} /> <b>{n}</b>
          </span>
        ))}
        <span>
          <b>{km.toFixed(1)} km</b> of trails
        </span>
        <span>
          <b>{s.liftRows.length}</b> lifts, <b>{cap.toLocaleString("en-US")}</b> skiers/hour
        </span>
        <span>
          <b>{vert} m</b> vertical
        </span>
      </div>
      {s.skiIssues.length ? (
        <ul class="issues" data-testid="network-issues">
          {s.skiIssues.map((i) => (
            <li class={i.severity} onClick={() => (i.trailId ? game.focusSki("trail", i.trailId) : i.liftId ? game.focusSki("lift", i.liftId) : null)}>
              {SEV[i.severity]} {i.text}
            </li>
          ))}
        </ul>
      ) : (
        <p class="good" data-testid="network-ok">
          {s.trailRows.length ? "✓ Every trail and lift connects." : "Build a lift up from the village, then paint trails down from its top station."}
        </p>
      )}
    </div>
  );
}
