// M4 panels: Businesses (lot and village), and the village bar with Paths and Outdoor (amenities on public land).
import { pressable } from "./a11y";
import { useMemo } from "preact/hooks";
import { parseRef } from "../core/catalog";
import { fairPrice, issueCounts, priceVerdict, type Business } from "../core/businesses";
import type { Game, UIState, VillagePanel } from "../game/engine";
import { money } from "../game/engine";
import { ObjCard } from "./panels";
import { seasonOf } from "../core/season";
import { bizSeasonNote } from "../game/summerApi";

const hour = (h: number) => (h === 0 || h === 24 ? "midnight" : h === 12 ? "noon" : h < 12 ? `${h} am` : `${h - 12} pm`);
const SEV_ICON = { error: "⛔", warn: "⚠", tip: "💡" } as const;

// ------------------------------------------------------------------ Businesses
export function BusinessPanel({ game, s }: { game: Game; s: UIState }) {
  const list = s.businesses;
  const focus = list.find((b) => b.key === s.bizFocus) ?? list[0];
  const wages = list.reduce((t, b) => t + b.wages, 0);
  const season = seasonOf(game.world.sim);
  if (!list.length)
    return (
      <div class="bizpanel empty" data-testid="biz-panel">
        <p>
          <b>No businesses yet.</b> A business is a building whose rooms fit a type. Try one of these, or place a starter from Blueprints:
        </p>
        <ul class="bizhints">
          {game.world.catalog.businesses.map((d) => (
            <li>
              <span class="ic">{d.icon}</span> <b>{d.name}</b>
              {d.season && <i class="bizseason"> ({d.season === "summer" ? "summer only" : "winter only"})</i>}: {d.desc}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div class="bizpanel" data-testid="biz-panel">
      <div class="bizlist">
        {list.map((b) => {
          const n = issueCounts(b.issues);
          const sn = bizSeasonNote(b.def, season);
          return (
            <button class={"bizrow" + (b === focus ? " on" : "")} onClick={() => game.focusBusiness(b.key)} data-testid={`biz-${b.def.id}`}>
              <span class="ic">{b.def.icon}</span>
              <span class="nm">
                {b.def.name}
                {b.tier && <i> · {b.tier}</i>}
              </span>
              {sn.label && (
                <span class={"bizseason" + (sn.closed ? " closed" : "")} title={sn.closed ? "Closed for the season" : sn.label} data-testid={`biz-season-${b.def.id}`}>
                  {b.def.season === "summer" ? "☀️" : "❄️"}
                </span>
              )}
              <span class="q" title="Quality">
                ★ {b.quality}
              </span>
              {n.error ? <b class="badge error">⛔ {n.error}</b> : n.warn ? <b class="badge warn">⚠ {n.warn}</b> : <b class="badge ok">✓</b>}
            </button>
          );
        })}
        <div class="muted total">Wages: {money(wages)} / day</div>
      </div>
      {focus && <BusinessDetail game={game} b={focus} />}
    </div>
  );
}

function BusinessDetail({ game, b }: { game: Game; b: Business }) {
  const cat = game.world.catalog;
  const d = b.def;
  const st = b.settings;
  const verdict = d.price ? priceVerdict(d, st.price, b.quality) : null;
  const step = d.price ? (d.price.max >= 300 ? 10 : d.price.max >= 100 ? 5 : 1) : 1;
  const sn = bizSeasonNote(d, seasonOf(game.world.sim));
  return (
    <div class="bizdetail" data-testid="biz-detail">
      <h3>
        <span class="ic">{d.icon}</span> {b.name}
        {b.tier && <span class="tier"> {b.tier}</span>}
      </h3>
      <div class="qbar" title="Quality: decor, lighting, comfort and space in its rooms">
        <span style={{ width: `${b.quality}%` }} />
        <em>Quality {b.quality}/100</em>
      </div>
      {sn.label && (
        <p class={"bizseason-note" + (sn.closed ? " closed" : "")} data-testid="biz-season">
          {d.season === "summer" ? "☀️" : "❄️"} {sn.label}
          {sn.closed && <b data-testid="biz-season-closed"> · Closed for the season</b>}
        </p>
      )}
      {b.issues.length ? (
        <ul class="issues" data-testid="biz-issues">
          {b.issues.map((i) => (
            <li class={i.severity}>
              {SEV_ICON[i.severity]} {i.text}
            </li>
          ))}
        </ul>
      ) : (
        <p class="good" data-testid="biz-ok">
          ✓ Ready to open.
        </p>
      )}
      <div class="bizgrid">
        {d.price && (
          <label>
            <span>Price per {d.price.unit}</span>
            <span class="row">
              <button onClick={() => game.setBizSettings(b.key, { price: st.price - step })} data-testid="price-down" aria-label="Lower the price">
                −
              </button>
              <b data-testid="price">{money(st.price)}</b>
              <button onClick={() => game.setBizSettings(b.key, { price: st.price + step })} data-testid="price-up" aria-label="Raise the price">
                +
              </button>
              <span class={"verdict " + verdict!.tone} title={`Guests expect about ${money(fairPrice(d, b.quality))} at this quality`}>
                {verdict!.text}
              </span>
            </span>
          </label>
        )}
        <label>
          <span>Open</span>
          <span class="row">
            <select value={st.open} onChange={(e) => game.setBizSettings(b.key, { open: +(e.target as HTMLSelectElement).value })} data-testid="open">
              {Array.from({ length: 24 }, (_, h) => (
                <option value={h}>{hour(h)}</option>
              ))}
            </select>
            to
            <select value={st.close} onChange={(e) => game.setBizSettings(b.key, { close: +(e.target as HTMLSelectElement).value })} data-testid="close">
              {Array.from({ length: 24 }, (_, h) => h + 1).map((h) => (
                <option value={h}>{hour(h)}</option>
              ))}
            </select>
            {st.open === 0 && st.close === 24 && <span class="muted">(open all day)</span>}
          </span>
        </label>
        {Object.keys(b.staffNeeded).length > 0 && (
          <label class="staff">
            <span>Staff</span>
            <span class="col">
              {Object.entries({ ...b.staffNeeded, ...st.staff }).map(([role]) => {
                const n = st.staff[role] ?? 0;
                const need = b.staffNeeded[role] ?? 0;
                const r = cat.role(role);
                return (
                  <span class="row">
                    <span class={"rl" + (n < need ? " short" : "")}>{r.name}</span>
                    <button onClick={() => game.setBizSettings(b.key, { staff: { [role]: n - 1 } })} data-testid={`staff-${role}-down`} aria-label={`One fewer ${r.name.toLowerCase()}`}>
                      −
                    </button>
                    <b data-testid={`staff-${role}`}>{n}</b>
                    <button onClick={() => game.setBizSettings(b.key, { staff: { [role]: n + 1 } })} data-testid={`staff-${role}-up`} aria-label={`One more ${r.name.toLowerCase()}`}>
                      +
                    </button>
                    <span class="muted">
                      needs {need} · {money(r.wage)}/day each
                    </span>
                  </span>
                );
              })}
              <span class="muted">Wages: {money(b.wages)} / day, paid while it's open</span>
            </span>
          </label>
        )}
      </div>
      {b.rooms.length > 0 && (
        <div class="bizrooms">
          {b.rooms.map((r) => (
            <span class="chip" title={`Decor ${r.quality.decor}/45 · Light ${r.quality.light}/25 · Comfort ${r.quality.comfort}/15 · Space ${r.quality.space}/15${r.issues.length ? "\n" + r.issues.map((i) => SEV_ICON[i.severity] + " " + i.text).join("\n") : ""}`}>
              {r.info.type?.name ?? "Room"} ★{r.quality.score}
              {r.issues.some((i) => i.severity !== "tip") ? " ⚠" : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Village bar
const VTABS: { id: VillagePanel; label: string; icon: string }[] = [
  { id: "lots", label: "Lots", icon: "▦" },
  { id: "paths", label: "Paths & roads", icon: "🛤" },
  { id: "outdoor", label: "Outdoor", icon: "🌲" },
  { id: "business", label: "Businesses", icon: "🏪" },
];

export function VillageBar({ game, s }: { game: Game; s: UIState }) {
  return (
    <div class="buildpanel villagebar" data-testid="village-bar">
      <div class="panels">
        {VTABS.map((p) => (
          <button class={s.villagePanel === p.id ? "on" : ""} onClick={() => game.setVillagePanel(p.id)} data-testid={`vpanel-${p.id}`}>
            <span>{p.icon}</span> {p.label}
          </button>
        ))}
        <div class="spacer" />
        {s.villagePanel !== "lots" && s.villagePanel !== "business" && (
          <button class={s.tool === "sell" ? "on" : ""} onClick={() => game.setTool(s.tool === "sell" ? (s.villagePanel === "paths" ? "path" : "buy") : "sell")} data-testid="vtool-sell">
            ✖ Sell outdoor things
          </button>
        )}
      </div>
      {s.villagePanel === "lots" && (
        <p class="muted pad">Click a lot to buy it or build on it. Use Paths & roads to connect your buildings, and Outdoor for rinks, trees and the terrain park.</p>
      )}
      {s.villagePanel === "paths" && <PathsPanel game={game} s={s} />}
      {s.villagePanel === "outdoor" && <OutdoorPanel game={game} s={s} />}
      {s.villagePanel === "business" && <BusinessPanel game={game} s={s} />}
    </div>
  );
}

function PathsPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  return (
    <>
      <div class="tabs filters">
        <span class="muted">Drag on the ground to lay a path. It turns one corner (an L). You can't pave inside buildings or on lots you don't own.</span>
        <div class="spacer" />
        <span>Width</span>
        <div class="seg">
          {[1, 2, 3, 4].map((n) => (
            <button class={s.pathWidth === n ? "on" : ""} onClick={() => game.setPathWidth(n)} data-testid={`pathw-${n}`}>
              {n} m
            </button>
          ))}
        </div>
      </div>
      <div class="cards">
        {cat.paths.map((p) => (
          <div class={"card" + (s.tool === "path" && s.item === p.id ? " on" : "")} {...pressable(() => game.setTool("path", p.id), s.tool === "path" && s.item === p.id)} data-testid={`path-${p.id}`} title={p.desc ?? ""}>
            <span class={"swatch pathsw " + p.pattern} style={{ background: `repeating-linear-gradient(45deg, ${p.color} 0 8px, ${p.alt} 8px 12px)`, borderColor: p.edge }} />
            <div class="t">{p.name}</div>
            <div class="s">{money(p.price)} / m²</div>
          </div>
        ))}
        <div class={"card" + (s.tool === "path" && s.item === "erase" ? " on" : "")} {...pressable(() => game.setTool("path", "erase"), s.tool === "path" && s.item === "erase")} data-testid="path-erase">
          <span class="swatch" style={{ background: "#e9edf1" }}>
            ✖
          </span>
          <div class="t">Remove path</div>
          <div class="s">Full refund</div>
        </div>
      </div>
    </>
  );
}

function OutdoorPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  const items = useMemo(() => cat.objects.filter((o) => o.outdoor).sort((a, b) => (a.func === "amenities" ? 0 : 1) - (b.func === "amenities" ? 0 : 1) || a.price - b.price), [cat]);
  const cur = s.tool === "buy" && s.item ? parseRef(s.item) : null;
  return (
    <>
      <div class="tabs filters">
        <span class="muted">Outdoor things go on public land between lots, or on your own lots. R turns. Rinks, tubing, terrain parks, shuttle stops and stages become businesses.</span>
      </div>
      <div class="cards objcards" data-testid="outdoor-cards">
        {items.map((o) => (
          <ObjCard key={o.id} game={game} def={o} on={cur?.id === o.id} sw={cur?.id === o.id ? cur.sw : 0} />
        ))}
      </div>
    </>
  );
}
