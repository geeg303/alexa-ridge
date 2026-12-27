// Lot-edit panels added in M3: Buy catalog, Blueprints, Room types; plus the Game menu (save/load/export/import/new).
import { pressable } from "./a11y";
import { useMemo, useRef, useState } from "preact/hooks";
import { parseRef } from "../core/catalog";
import { FUNC_TAGS, ROOM_TAGS, type ObjectDef } from "../core/objectDefs";
import { blueprintCost, STARTERS, type Blueprint } from "../core/blueprints";
import { describeSave, loadWorld } from "../core/save";
import type { Game, Panel, UIState } from "../game/engine";
import { money } from "../game/engine";
import { downloadJson, saves } from "../game/storage";
import { objectThumb } from "../render/thumbs";

export const PANELS: { id: Panel; label: string; icon: string }[] = [
  { id: "build", label: "Build", icon: "🔨" },
  { id: "buy", label: "Buy", icon: "🛋" },
  { id: "blueprints", label: "Blueprints", icon: "📐" },
  { id: "rooms", label: "Room types", icon: "🏷" },
  { id: "business", label: "Businesses", icon: "🏪" },
];

const ROOM_LABEL: Record<string, string> = {
  lobby: "Lobby", dining: "Dining", kitchen: "Kitchen", bedroom: "Bedroom", bathroom: "Bathroom", living: "Living room", retail: "Shop",
  rental: "Ski rental", bar: "Bar", spa: "Spa", locker: "Locker room", staff: "Staff", storage: "Storage", outdoor: "Outdoor",
};
const FUNC_LABEL: Record<string, string> = {
  seating: "Seating", surfaces: "Tables & counters", lighting: "Lighting", decor: "Decor", plumbing: "Plumbing", appliances: "Appliances",
  electronics: "Electronics", storage: "Storage", signage: "Signs", skiing: "Ski gear", structure: "Columns & beams", outdoor: "Outdoor",
  amenities: "Amenities",
};

const PLACE_HINT: Record<ObjectDef["place"], string> = {
  floor: "on the floor",
  wall: "on a wall",
  counter: "on a table or counter",
  ceiling: "on the ceiling",
  rug: "rug",
};

// ------------------------------------------------------------------ Buy
export function BuyPanel({ game, s }: { game: Game; s: UIState }) {
  const cat = game.world.catalog;
  const items = useMemo(
    () => cat.objects.filter((o) => (!s.buyRoom || o.rooms.includes(s.buyRoom as never)) && (!s.buyFunc || o.func === s.buyFunc)),
    [cat, s.buyRoom, s.buyFunc],
  );
  const held = s.held ? game.world.objects.get(s.held) : undefined;
  const heldDef = held ? cat.object(held.def) : undefined;
  const cur = s.tool === "buy" && s.item ? parseRef(s.item) : null;
  const curDef = cur ? cat.object(cur.id) : null;
  return (
    <>
      <div class="tabs filters">
        <label>
          Room&nbsp;
          <select value={s.buyRoom ?? ""} onChange={(e) => game.setBuyFilter({ room: (e.target as HTMLSelectElement).value || null })} data-testid="buy-room">
            <option value="">All rooms</option>
            {ROOM_TAGS.map((r) => (
              <option value={r}>{ROOM_LABEL[r]}</option>
            ))}
          </select>
        </label>
        <div class="seg chips">
          <button class={!s.buyFunc ? "on" : ""} onClick={() => game.setBuyFilter({ func: null })}>
            Everything
          </button>
          {FUNC_TAGS.map((f) => (
            <button class={s.buyFunc === f ? "on" : ""} onClick={() => game.setBuyFilter({ func: f })} data-testid={`buy-func-${f}`}>
              {FUNC_LABEL[f]}
            </button>
          ))}
        </div>
        <div class="spacer" />
        <button class={s.tool === "hand" ? "on" : ""} onClick={() => game.setTool("hand")} title="Pick up and move things (free). R turns, Delete sells." data-testid="tool-hand">
          ✋ Move
        </button>
        <button class={s.tool === "sell" ? "on" : ""} onClick={() => game.setTool("sell")} data-testid="tool-sell-buy">
          ✖ Sell
        </button>
      </div>
      <div class="cards objcards" data-testid="buy-cards">
        {items.map((o) => (
          <ObjCard key={o.id} game={game} def={o} on={cur?.id === o.id} sw={cur?.id === o.id ? cur.sw : 0} />
        ))}
        {!items.length && <span class="muted">Nothing in the catalog matches both filters.</span>}
      </div>
      <div class="hintrow">
        {s.tool === "hand" ? (
          held && heldDef ? (
            <>
              <span class="muted">
                Carrying the {heldDef.name.toLowerCase()}: click to put it down, R turns it, Delete sells it, Esc puts it back.
              </span>
              {heldDef.swatches.length > 1 && (
                <span class="dots">
                  {heldDef.swatches.map((x, i) => (
                    <span class={"dot" + (held.sw === i ? " on" : "")} style={{ background: x.a, borderColor: x.b ?? x.a }} title={x.name} {...pressable(() => game.recolorHeld(i), held.sw === i, x.name)} />
                  ))}
                </span>
              )}
              <button onClick={() => game.sellHeld()}>Sell it</button>
            </>
          ) : (
            <span class="muted">Click something on this lot to pick it up and move it. Moving is free.</span>
          )
        ) : s.tool === "sell" ? (
          <span class="muted">Click something to sell it. Things on a table go with it.</span>
        ) : curDef ? (
          <span class="muted">
            {curDef.name}: {money(curDef.price)} · {curDef.size[0]}×{curDef.size[1]} · goes {PLACE_HINT[curDef.place]}
            {curDef.place !== "wall" ? " · R turns it" : " · it turns to face out from the wall"}
            {curDef.desc ? ` · ${curDef.desc}` : ""}
          </span>
        ) : (
          <span class="muted">Pick something from the catalog, then click to place it. Ctrl+click anything you've placed to buy another.</span>
        )}
      </div>
    </>
  );
}

export function ObjCard({ game, def, on, sw }: { game: Game; def: ObjectDef; on: boolean; sw: number }) {
  const ref = sw ? `${def.id}@${sw}` : def.id;
  const img = objectThumb(game.world.catalog, ref);
  return (
    <div class={"card obj" + (on ? " on" : "")} {...pressable(() => game.setTool("buy", ref), on)} data-testid={`obj-${def.id}`} title={def.desc ?? def.name}>
      {img ? <img src={img} alt="" width={64} height={64} /> : <span class="swatch" style={{ background: def.swatches[sw]?.a }} />}
      <div class="t">{def.name}</div>
      <div class="s">{money(def.price)}</div>
      {def.swatches.length > 1 && (
        <div class="dots">
          {def.swatches.map((x, i) => (
            <span
              class={"dot" + (on && i === sw ? " on" : "")}
              style={{ background: x.a, borderColor: x.b ?? x.a }}
              title={x.name ?? `Colour ${i + 1}`}
              data-testid={`objsw-${def.id}-${i}`}
              onClick={(e) => {
                e.stopPropagation();
                game.setTool("buy", i ? `${def.id}@${i}` : def.id);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Blueprints
export function BlueprintPanel({ game, s }: { game: Game; s: UIState }) {
  const card = (bp: Blueprint, mine: boolean) => {
    let cost = 0;
    try {
      cost = blueprintCost(game.world, bp);
    } catch {
      cost = NaN;
    }
    return (
      <div class={"card bp" + (s.tool === "blueprint" && s.item === bp.id ? " on" : "")} {...pressable(() => game.setTool("blueprint", bp.id), s.tool === "blueprint" && s.item === bp.id)} data-testid={`bp-${bp.id}`}>
        <div class="t">{bp.name}</div>
        <div class="s">
          {bp.w}×{bp.h} m · {Number.isNaN(cost) ? "can't build" : money(cost)}
        </div>
        {bp.desc && <div class="s">{bp.desc}</div>}
        {mine && (
          <button
            class="mini"
            title="Delete this blueprint"
            aria-label={`Delete the blueprint ${bp.name}`}
            onClick={(e) => {
              e.stopPropagation();
              if (confirm(`Delete the blueprint "${bp.name}"?`)) game.deleteBlueprint(bp.id);
            }}
          >
            ✖
          </button>
        )}
      </div>
    );
  };
  return (
    <>
      <div class="tabs">
        <button class={s.tool === "capture" ? "on" : ""} onClick={() => game.setTool("capture")} data-testid="tool-capture">
          ⬚ Save a building
        </button>
        <span class="muted">Starter buildings come furnished. Pick one, then click on your lot. R turns it.</span>
      </div>
      <div class="cards bpcards">
        {STARTERS.map((b) => card(b, false))}
        {s.myBlueprints.map((b) => card(b, true))}
      </div>
      <div class="hintrow">
        <span class="muted">
          {s.tool === "capture"
            ? "Drag a box around one of your buildings to save it as a blueprint (it stays in this browser)."
            : s.tool === "blueprint" && s.item
              ? "Click an empty spot on your lot to build it. Press R to turn it."
              : `${STARTERS.length} starter buildings${s.myBlueprints.length ? ` and ${s.myBlueprints.length} of your own` : ""}.`}
        </span>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Room types
export function RoomsPanel({ game, s }: { game: Game; s: UIState }) {
  const types = game.world.catalog.roomTypes;
  return (
    <>
      <div class="rooms" data-testid="rooms-list">
        {!s.roomRows.length && <span class="muted">No closed rooms on this floor yet. Build walls all the way around a space to make a room.</span>}
        {s.roomRows.map((r, i) => (
          <div class={"roomrow" + (r.type ? (r.ok ? " ok" : " warn") : "")} data-testid="room-row">
            <b>Room {i + 1}</b>
            <span class="muted">
              {r.area} m² · {r.objects} item{r.objects === 1 ? "" : "s"}
            </span>
            <select value={r.chosen ? r.type ?? "" : ""} onChange={(e) => game.setRoomType(r.id, (e.target as HTMLSelectElement).value || null)} data-testid="room-type">
              <option value="">Automatic{r.detected ? ` (${types.find((t) => t.id === r.detected)?.name})` : " (none yet)"}</option>
              {types.map((t) => (
                <option value={t.id}>{t.name}</option>
              ))}
            </select>
            <span class="hint">{r.hint}</span>
          </div>
        ))}
      </div>
      <div class="hintrow">
        <span class="muted">A room's type comes from what's in it (a bed makes a guest room, a stove a kitchen). You can also choose it. Types decide what each room does once guests arrive.</span>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ Game menu
export function GameMenu({ game, s }: { game: Game; s: UIState }) {
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const slot = open ? saves.get("slot") : null;
  const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString() : "");
  const loadInto = (save: unknown) => {
    try {
      loadWorld(save); // check it first
    } catch (e) {
      game.toast((e as Error).message);
      return;
    }
    saves.bootWith(save as never);
    location.reload();
  };
  return (
    <div class="menu">
      <button onClick={() => setOpen(!open)} data-testid="game-menu">
        ☰ Game
      </button>
      {open && (
        <div class="dropdown" onMouseLeave={() => setOpen(false)}>
          <button
            onClick={() => {
              game.saveGame();
              setOpen(false);
            }}
            data-testid="save-game"
          >
            💾 Save game
          </button>
          <button disabled={!slot} onClick={() => slot && confirm("Load your saved game? Anything since then will be lost.") && loadInto(slot)} data-testid="load-game">
            📂 Load saved game
            {slot && <small>{`${when(slot.savedAt)} · ${describeSave(slot)}`}</small>}
          </button>
          <button
            onClick={() => {
              const st = game.exportSave();
              downloadJson(`alexa-ridge-${st.savedAt.slice(0, 16).replace(/[T:]/g, "-")}.json`, st);
              setOpen(false);
            }}
            data-testid="export-game"
          >
            ⬇ Export to a file
          </button>
          <button onClick={() => file.current?.click()} data-testid="import-game">
            ⬆ Import from a file
          </button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            style={{ display: "none" }}
            data-testid="import-file"
            onChange={async (e) => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (!f) return;
              try {
                loadInto(JSON.parse(await f.text()));
              } catch {
                game.toast("That file isn't an Alexa Ridge save.");
              }
            }}
          />
          <button
            onClick={() => {
              if (!confirm("Start a new game? Your autosave will be replaced (your saved game is kept).")) return;
              saves.clear("autosave");
              saves.bootWith("new");
              location.reload();
            }}
            data-testid="new-game"
          >
            ✨ New game
          </button>
          <div class="muted small">{s.autosavedAt ? `Autosaved ${new Date(s.autosavedAt).toLocaleTimeString()}` : "Autosaves as you build."}</div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ "Name this blueprint" box
export function NameBox({ game, suggestion, size }: { game: Game; suggestion: string; size: string }) {
  const [name, setName] = useState(suggestion);
  return (
    <div class="modal" data-testid="name-box">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          game.nameBlueprint(name);
        }}
      >
        <b>Save as a blueprint</b>
        <span class="muted">{size}. It's kept in this browser.</span>
        <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} autoFocus maxLength={40} data-testid="name-input" />
        <div class="row">
          <button type="button" onClick={() => game.nameBlueprint(null)}>
            Cancel
          </button>
          <button class="primary" type="submit" disabled={!name.trim()} data-testid="name-save">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
