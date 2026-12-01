import { useEffect, useState } from "preact/hooks";
import type { Game, ToolId, UIState } from "../game/game";
import { money } from "../game/game";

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
  return (
    <div class="ui">
      <header class="topbar">
        <div class="brand">
          <span class="logo">▲</span> Alexa Ridge
        </div>
        <div class="money" data-testid="money">
          {money(s.money)}
        </div>
        <div class="where">{s.mode === "lot" && lot ? `Editing: ${lot.name}` : "Village view"}</div>
        <div class="spacer" />
        <button title="Undo (Ctrl+Z)" disabled={!s.canUndo} onClick={() => game.undo()} data-testid="undo">
          ↶ Undo
        </button>
        <button title="Redo (Ctrl+Y)" disabled={!s.canRedo} onClick={() => game.redo()} data-testid="redo">
          ↷ Redo
        </button>
        <button title="Rotate left (Q)" onClick={() => game.rotate(-1)}>
          ⟲
        </button>
        <button title="Rotate right (E)" onClick={() => game.rotate(1)}>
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
        {s.mode === "lot" ? (
          <button class="primary" onClick={() => game.exitToVillage()} data-testid="to-village">
            ⌂ Village
          </button>
        ) : null}
      </header>

      {s.mode === "village" && (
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

      {s.mode === "lot" && lot?.owned && <BuildPanel game={game} s={s} />}

      {s.preview && (
        <div class={"preview" + (s.preview.bad ? " bad" : "")} style={{ left: s.preview.x + 16, top: s.preview.y + 14 }} data-testid="preview">
          {s.preview.text}
        </div>
      )}
      {s.toast && <div class="toast">{s.toast}</div>}
    </div>
  );
}

const TABS: { tool: ToolId; label: string; icon: string }[] = [
  { tool: "room", label: "Rooms", icon: "▭" },
  { tool: "wall", label: "Walls", icon: "▯" },
  { tool: "floor", label: "Floors", icon: "▦" },
  { tool: "door", label: "Doors", icon: "🚪" },
  { tool: "window", label: "Windows", icon: "🪟" },
  { tool: "sell", label: "Sell", icon: "✖" },
];

function BuildPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  let cards: preact.JSX.Element[] = [];
  let hint = "";
  if (s.tool === "wall" || s.tool === "room") {
    cards = cat.wallStyles.map((w) => (
      <Card key={w.id} on={s.item === w.id} onClick={() => game.setItem(w.id)} title={w.name} sub={`${money(w.price)}/m · ${w.kind}`} id={w.id}>
        <Swatch c={w.color} />
      </Card>
    ));
    hint = s.tool === "room" ? "Drag a rectangle to build 4 walls + floor. Fences don't make rooms." : "Drag to draw walls. Runs snap straight or to 45°.";
  } else if (s.tool === "floor") {
    cards = [
      ...cat.floors.map((f) => (
        <Card key={f.id} on={s.item === f.id} onClick={() => game.setItem(f.id)} title={f.name} sub={`${money(f.price)}/tile`} id={f.id}>
          <Swatch c={f.color} />
          <Swatch c={f.alt} />
        </Card>
      )),
      <Card key="erase" on={s.item === "erase"} onClick={() => game.setItem("erase")} title="Remove floor" sub="refund" id="erase">
        <span class="swatch erase">✖</span>
      </Card>,
    ];
    hint = s.floorFill ? "Click inside a room to floor all of it." : "Drag to paint tiles.";
  } else if (s.tool === "door" || s.tool === "window") {
    cards = cat.openings
      .filter((o) => o.type === s.tool)
      .map((o) => (
        <Card key={o.id} on={s.item === o.id} onClick={() => game.setItem(o.id)} title={o.name} sub={`${money(o.price)} · ${o.width} m`} id={o.id}>
          <Swatch c={o.colors.frame} />
          <Swatch c={o.colors.glass ?? o.colors.panel ?? o.colors.frame} />
        </Card>
      ));
    hint = "Point at a full-height wall and click. F flips which side faces out.";
  } else if (s.tool === "sell") {
    hint = "Click a door/window to sell it, or drag along walls to remove them. Full refund for now.";
  }
  return (
    <div class="buildpanel" data-testid="build-panel">
      <div class="tabs">
        {TABS.map((t) => (
          <button class={s.tool === t.tool ? "on" : ""} onClick={() => game.setTool(t.tool)} data-testid={`tool-${t.tool}`}>
            <span>{t.icon}</span> {t.label}
          </button>
        ))}
        <div class="spacer" />
        <span class="muted">{s.rooms ? `${s.rooms} room${s.rooms > 1 ? "s" : ""} on this lot` : "No rooms yet"}</span>
      </div>
      <div class="cards">{cards}</div>
      <div class="hintrow">
        <span class="muted">{hint}</span>
        {s.tool === "room" && (
          <label>
            Floor:&nbsp;
            <select value={s.roomFloor ?? ""} onChange={(e) => game.setRoomFloor((e.target as HTMLSelectElement).value || null)}>
              <option value="">No floor</option>
              {cat.floors.map((f) => (
                <option value={f.id}>{f.name}</option>
              ))}
            </select>
          </label>
        )}
        {s.tool === "floor" && (
          <label>
            <input type="checkbox" checked={s.floorFill} onChange={(e) => game.setFloorFill((e.target as HTMLInputElement).checked)} /> Fill whole room
          </label>
        )}
        {(s.tool === "door" || s.tool === "window") && <span class="muted">Facing: {s.flip ? "flipped" : "normal"} (F)</span>}
      </div>
    </div>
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
