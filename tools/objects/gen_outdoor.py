# Generates data/objects/outdoor.json (run: python3 tools/objects/gen_outdoor.py). Edit here, then re-run.
import os
#!/usr/bin/env python3
"""Generator for data/objects/outdoor.json (scratch helper, not part of the project)."""
import json, math

def r3(v):
    if isinstance(v, (list, tuple)): return [r3(x) for x in v]
    if isinstance(v, float): 
        x = round(v, 3)
        return int(x) if x == int(x) else x
    return v

def B(p, q, m, rot=None):
    d = {"s": "box", "p": r3(list(p)), "q": r3(list(q)), "m": m}
    if rot: d["rot"] = r3(list(rot))
    return d

def C(c, r, h, m, r2=None, n=8, axis=None):
    d = {"s": "cyl", "c": r3(list(c)), "r": r3(r)}
    if r2 is not None: d["r2"] = r3(r2)
    d["h"] = r3(h); d["n"] = n
    if axis: d["axis"] = axis
    d["m"] = m
    return d

def S(c, r, m, n=8, half=False):
    d = {"s": "sph", "c": r3(list(c)), "r": r3(r), "n": n}
    if half: d["half"] = True
    d["m"] = m
    return d

def L(c, pts, m, n=12):
    return {"s": "lathe", "c": r3(list(c)), "pts": r3([list(p) for p in pts]), "n": n, "m": m}

def W(p, q, m, rot=None):
    d = {"s": "wedge", "p": r3(list(p)), "q": r3(list(q)), "m": m}
    if rot: d["rot"] = r3(list(rot))
    return d

def CB(cx, cy, cz, sx, sy, sz, m, rot=None):
    """box by centre and size"""
    return B([cx - sx / 2, cy - sy / 2, cz - sz / 2], [cx + sx / 2, cy + sy / 2, cz + sz / 2], m, rot)

def SW(name, a, b=None, c=None, d=None):
    s = {"name": name, "a": a}
    for k, v in (("b", b), ("c", c), ("d", d)):
        if v: s[k] = v
    return s

def seg(x0, y0, x1, y1, z, t, dz, m):
    """box segment in the xy plane from (x0,y0) to (x1,y1), thickness t, depth dz centred at z"""
    L_ = math.hypot(x1 - x0, y1 - y0)
    if abs(y1 - y0) > abs(x1 - x0):
        dx, dy = x1 - x0, y1 - y0
        if dy < 0: dx, dy = -dx, -dy
        return CB((x0 + x1) / 2, (y0 + y1) / 2, z, t, L_, dz, m, [0, 0, math.degrees(math.atan2(-dx, dy))])
    ang = math.degrees(math.atan2(y1 - y0, x1 - x0))
    return CB((x0 + x1) / 2, (y0 + y1) / 2, z, L_, t, dz, m, [0, 0, ang])

def segz(z0, y0, z1, y1, x, t, dx, m):
    """box segment in the zy plane from (z0,y0) to (z1,y1)"""
    L_ = math.hypot(z1 - z0, y1 - y0)
    if abs(y1 - y0) > abs(z1 - z0):
        dz, dy = z1 - z0, y1 - y0
        if dy < 0: dz, dy = -dz, -dy
        return CB(x, (y0 + y1) / 2, (z0 + z1) / 2, dx, L_, t, m, [math.degrees(math.atan2(dz, dy)), 0, 0])
    ang = math.degrees(math.atan2(y1 - y0, z1 - z0))
    # box long along z; rotating about X by -ang lifts +z end upward (rot X: y->z positive)
    return CB(x, (y0 + y1) / 2, (z0 + z1) / 2, dx, t, L_, m, [-ang, 0, 0])

OBJ = []
def O(id, name, price, rooms, func, size, h, place, model, swatches, stats=None, provides=None, seats=None,
      outdoor=None, elev=None, surface=None, desc=None):
    o = {"id": id, "name": name}
    if desc: o["desc"] = desc
    o.update({"price": price, "rooms": rooms, "func": func, "size": size, "h": h, "place": place})
    if elev is not None: o["elev"] = elev
    if outdoor is None: outdoor = place in ("floor", "rug") and "outdoor" in rooms
    if outdoor: o["outdoor"] = True
    if surface is not None: o["surface"] = surface
    if stats: o["stats"] = stats
    if provides: o["provides"] = provides
    if seats: o["seats"] = seats
    o["swatches"] = swatches
    o["model"] = model
    OBJ.append(o)

WATER = "#4f9fc4"; WATER2 = "#3a86b0"; GLOW = "#ffe9a8"; FLAME = "#f08a2a"; FLAME2 = "#ffd15a"
IRON = "#2b2b2b"; SNOW = "#f4f6f8"; DARK = "#1c1a18"; EMBER = "#7a2a12"

# ---------------------------------------------------------------- SPA
def tub_round():
    m = [C([1, 0, 1], 0.92, 0.82, "a", n=12),
         C([1, 0.12, 1], 0.94, 0.06, "b", n=12),
         C([1, 0.62, 1], 0.94, 0.06, "b", n=12),
         C([1, 0.82, 1], 0.84, 0.02, WATER, n=12),
         L([1, 0, 1], [[0.85, 0.8], [0.97, 0.8], [0.97, 0.92], [0.85, 0.92], [0.85, 0.81]], "c", n=12),
         B([0.6, 0, 1.75], [1.4, 0.3, 2.15], "c"),
         S([0.7, 0.92, 0.55], [0.18, 0.1, 0.18], "#e8eef2", n=6),
         S([1.25, 0.95, 0.75], [0.14, 0.08, 0.14], "#e8eef2", n=6)]
    O("hot-tub-cedar-round", "Round cedar hot tub", 6200, ["spa", "outdoor"], "plumbing", [2, 2], 1.0, "floor", m,
      [SW("Cedar & iron", "#b5774a", "#2b2b2b", "#8a5a34"), SW("Weathered grey", "#8d8478", "#3a3a3a", "#6b6358"),
       SW("Red stained", "#8e3a2a", "#2b2b2b", "#5e2a1e")],
      {"comfort": 7, "fun": 4, "warmth": 4}, ["hot-tub"], 4, outdoor=True)

def tub_stone():
    m = [B([0, 0, 0], [3, 0.7, 0.35], "a"), B([0, 0, 2.65], [3, 0.7, 3], "a"),
         B([0, 0, 0.35], [0.35, 0.7, 2.65], "a"), B([2.65, 0, 0.35], [3, 0.7, 2.65], "a"),
         B([0.35, 0, 0.35], [2.65, 0.6, 2.65], WATER2),
         B([-0.05, 0.7, -0.05], [3.05, 0.78, 0.4], "b"), B([-0.05, 0.7, 2.6], [3.05, 0.78, 3.05], "b"),
         B([-0.05, 0.7, 0.4], [0.4, 0.78, 2.6], "b"), B([2.6, 0.7, 0.4], [3.05, 0.78, 2.6], "b"),
         B([0.4, 0.6, 0.4], [2.6, 0.62, 2.6], WATER),
         B([1.1, 0, 3.0], [1.9, 0.35, 3.3], "b"),
         S([0.9, 0.7, 1.0], [0.25, 0.12, 0.25], "#e8eef2", n=6), S([2.0, 0.72, 1.8], [0.2, 0.1, 0.2], "#e8eef2", n=6),
         S([0.2, 0.78, 0.2], [0.18, 0.12, 0.18], "c", n=6, half=True), S([2.8, 0.78, 0.2], [0.16, 0.1, 0.16], "c", n=6, half=True)]
    O("hot-tub-stone-large", "Fieldstone hot spring pool", 8800, ["spa", "outdoor"], "plumbing", [3, 3], 0.95, "floor", m,
      [SW("Fieldstone", "#8f8a80", "#bdb5a6", "#6f6a62"), SW("Slate", "#4b4f55", "#7d838a", "#3b3f44"),
       SW("Sandstone", "#c2a27a", "#e0cba8", "#9a7c58")],
      {"comfort": 8, "fun": 5, "beauty": 4, "warmth": 4}, ["hot-tub"], 8, outdoor=True)

def massage():
    legs = [B([x, 0, z], [x + 0.07, 0.62, z + 0.07], "b") for x in (0.25, 1.68) for z in (0.25, 0.68)]
    m = [B([0.15, 0.62, 0.2], [1.85, 0.72, 0.8], "a"),
         B([0.12, 0.6, 0.18], [1.88, 0.63, 0.82], "b"),
         *legs,
         B([0.3, 0.15, 0.3], [1.7, 0.18, 0.7], "b"),
         C([1.85, 0.6, 0.5], 0.14, 0.12, "a", n=10),
         C([0.35, 0.72, 0.25], 0.07, 0.5, "c", n=8, axis="z"),
         B([0.7, 0.72, 0.22], [1.6, 0.74, 0.78], "c")]
    O("massage-table-padded", "Padded massage table", 1150, ["spa"], "surfaces", [2, 1], 0.85, "floor", m,
      [SW("Cream & pine", "#e9dfc9", "#c8955a", "#ffffff"), SW("Sage & walnut", "#8fa58f", "#5e3b23", "#efe9df"),
       SW("Plum & ash", "#6e4a63", "#d6c3a2", "#f2ede3")],
      {"comfort": 6, "hygiene": 1}, ["massage"], 1)

def steam_room():
    m = [B([0.02, 0, 0.02], [1.98, 2.2, 0.1], "a"), B([0.02, 0, 0.1], [0.1, 2.2, 1.98], "a"),
         B([1.9, 0, 0.1], [1.98, 2.2, 1.98], "a"),
         B([0.02, 2.2, 0.02], [1.98, 2.3, 1.98], "b"),
         B([0.1, 0, 1.9], [0.25, 2.2, 1.98], "b"), B([1.75, 0, 1.9], [1.9, 2.2, 1.98], "b"),
         B([0.25, 0, 1.92], [1.75, 2.1, 1.96], "#b9d4de"),
         B([0.25, 2.1, 1.9], [1.75, 2.2, 1.98], "b"),
         B([0.95, 0.9, 1.96], [1.0, 1.3, 2.02], "#c9ced3"),
         B([0.1, 0, 0.1], [1.9, 0.5, 0.6], "c"), B([0.1, 0, 0.6], [0.6, 0.5, 1.9], "c"),
         B([0.12, 0.6, 0.15], [1.88, 0.64, 0.17], "d"), B([0.12, 1.4, 0.15], [1.88, 1.44, 0.17], "d"),
         S([1.2, 1.2, 1.1], [0.35, 0.3, 0.35], "#eef3f5", n=6)]
    O("steam-room-glass", "Tiled steam room", 7200, ["spa"], "plumbing", [2, 2], 2.3, "floor", m,
      [SW("Aqua mosaic", "#5f9ea8", "#e9e6df", "#d7d2c8", "#2f6f7a"), SW("Slate & oak", "#55595f", "#b98a55", "#8a6238", "#c9a043"),
       SW("Terracotta", "#b4643f", "#efe6d2", "#d9c3a0", "#7a3b22")],
      {"comfort": 4, "hygiene": 4, "warmth": 5}, ["sauna", "bench"], 4)

def plunge():
    m = [B([0.05, 0, 0.05], [1.95, 0.75, 0.2], "a"), B([0.05, 0, 1.8], [1.95, 0.75, 1.95], "a"),
         B([0.05, 0, 0.2], [0.2, 0.75, 1.8], "a"), B([1.8, 0, 0.2], [1.95, 0.75, 1.8], "a"),
         B([0.2, 0, 0.2], [1.8, 0.62, 1.8], WATER),
         B([0.0, 0.75, 0.0], [2.0, 0.82, 0.22], "b"), B([0.0, 0.75, 1.78], [2.0, 0.82, 2.0], "b"),
         B([0.0, 0.75, 0.22], [0.22, 0.82, 1.78], "b"), B([1.78, 0.75, 0.22], [2.0, 0.82, 1.78], "b"),
         B([0.2, 0.62, 0.2], [1.8, 0.66, 1.8], "#7ec4e0"),
         B([0.55, 0, 1.95], [1.45, 0.4, 2.3], "b"),
         C([1.6, 0.82, 1.7], 0.025, 0.4, IRON, n=6), C([1.6, 1.2, 1.7], 0.025, 0.3, IRON, n=6, axis="z") if False else
         seg(1.6, 1.22, 1.6, 1.22, 1.7, 0.01, 0.01, IRON)]
    m = m[:-2] + [C([1.6, 0.82, 1.75], 0.025, 0.45, "c", n=6), C([1.4, 0.82, 1.75], 0.025, 0.45, "c", n=6),
                  C([1.38, 1.25, 1.75], 0.03, 0.26, "c", n=6, axis="x")]
    O("plunge-pool-cold", "Cold plunge pool", 3800, ["spa", "outdoor"], "plumbing", [2, 2], 1.3, "floor", m,
      [SW("Cedar", "#b5774a", "#7d4e2c", "#c9ced3"), SW("White tile", "#e9e6df", "#b8b8b4", "#9aa3ab"),
       SW("Slate", "#4b4f55", "#7d838a", "#c9ced3")],
      {"hygiene": 4, "fun": 2}, ["pool"], 2, outdoor=True)

def lap_pool():
    m = [B([0.3, 0, 0.3], [5.7, 0.06, 2.7], WATER2),
         B([0.4, 0.06, 0.4], [5.6, 0.08, 2.6], WATER),
         B([0, 0, 0], [6, 0.12, 0.3], "a"), B([0, 0, 2.7], [6, 0.12, 3], "a"),
         B([0, 0, 0.3], [0.3, 0.12, 2.7], "a"), B([5.7, 0, 0.3], [6, 0.12, 2.7], "a"),
         B([0.35, 0.081, 1.0], [5.65, 0.09, 1.04], "b"), B([0.35, 0.081, 1.96], [5.65, 0.09, 2.0], "b"),
         B([0.6, 0.083, 0.45], [0.66, 0.085, 2.55], "#1f5f86"),
         C([5.85, 0, 0.9], 0.025, 0.85, "c", n=6), C([5.85, 0, 1.3], 0.025, 0.85, "c", n=6),
         C([5.85, 0.85, 0.9], 0.025, 0.4, "c", n=6, axis="z"),
         B([0.05, 0.12, 2.75], [0.25, 0.5, 2.95], "c")]
    O("lap-pool-long", "Lap pool", 14500, ["spa", "outdoor"], "plumbing", [6, 3], 1.0, "floor", m,
      [SW("Limestone & red lanes", "#d8d0bf", "#a8332b", "#c9ced3"), SW("Slate & white lanes", "#4b4f55", "#f2f2f0", "#c9ced3"),
       SW("Timber deck", "#a8743e", "#2f5d46", "#c9ced3")],
      {"fun": 6, "hygiene": 3, "beauty": 3}, ["pool"], 6, outdoor=True)

def lounger():
    m = [B([0.12, 0.22, 0.1], [0.88, 0.3, 1.92], "b"),
         *[B([x, 0, z], [x + 0.06, 0.22, z + 0.06], "b") for x in (0.14, 0.8) for z in (0.15, 1.82)],
         B([0.15, 0.3, 0.75], [0.85, 0.4, 1.9], "a"),
         W([0.15, 0.3, 0.1], [0.85, 1.0, 0.75], "a"),
         B([0.15, 0.3, 0.06], [0.85, 0.95, 0.12], "b", [-18, 0, 0]),
         C([0.18, 0.86, 0.3], 0.08, 0.64, "c", n=8, axis="x"),
         B([0.2, 0.4, 1.5], [0.8, 0.44, 1.85], "c")]
    O("lounger-relax", "Relaxation lounger", 520, ["spa", "outdoor", "living"], "seating", [1, 2], 1.0, "floor", m,
      [SW("Linen & teak", "#e9dfc9", "#9a6a3c", "#8fa58f"), SW("Slate & ash", "#5c636b", "#d6c3a2", "#efe9df"),
       SW("Red wool & walnut", "#a8332b", "#5e3b23", "#e9dcc4")],
      {"comfort": 6}, ["seat"], 1)

def towel_shelf():
    m = [B([0.1, 0, 0.45], [0.15, 1.6, 0.95], "a"), B([0.85, 0, 0.45], [0.9, 1.6, 0.95], "a"),
         B([0.1, 0, 0.45], [0.9, 1.6, 0.5], "a")]
    for y in (0.1, 0.6, 1.1, 1.55):
        m.append(B([0.15, y, 0.5], [0.85, y + 0.04, 0.95], "a"))
    cols = ["b", "c", "b"]
    for row, y in enumerate((0.14, 0.64, 1.14)):
        for i, x in enumerate((0.27, 0.5, 0.73)):
            m.append(C([x, y + 0.1, 0.55], 0.1, 0.38, cols[(i + row) % 3], n=8, axis="z"))
    O("spa-towel-shelf", "Spa towel shelf", 340, ["spa", "bathroom", "locker"], "storage", [1, 1], 1.6, "floor", m,
      [SW("Teak & white", "#9a6a3c", "#f4f2ec", "#cfe0e3"), SW("White & sage", "#efece4", "#a7bba6", "#f4f2ec"),
       SW("Walnut & stone", "#5e3b23", "#d8cfbf", "#f4f2ec")],
      {"hygiene": 2, "beauty": 1}, ["storage"])

def diffuser():
    m = [L([0.5, 0, 0.5], [[0.09, 0], [0.12, 0.08], [0.1, 0.16], [0.05, 0.2]], "a", n=10),
         C([0.5, 0.2, 0.5], 0.035, 0.03, "b", n=8),
         S([0.5, 0.33, 0.5], [0.09, 0.08, 0.09], "#eef3f5", n=6),
         S([0.56, 0.43, 0.46], [0.06, 0.05, 0.06], "#eef3f5", n=6),
         B([0.2, 0, 0.55], [0.38, 0.03, 0.75], "b"),
         C([0.29, 0.03, 0.65], 0.04, 0.04, "c", n=8)]
    O("aroma-diffuser", "Stone aroma diffuser", 85, ["spa", "bathroom", "bedroom", "lobby"], "decor", [1, 1], 0.5, "counter", m,
      [SW("River stone", "#a49c90", "#5e3b23", "#e7d08a"), SW("White ceramic", "#efece4", "#c8955a", "#b9a3c9"),
       SW("Sage glaze", "#8fa58f", "#3a2414", "#efe3c4")],
      {"beauty": 2, "comfort": 1}, ["decor"])

def outdoor_shower():
    m = [B([0.1, 0, 0.1], [0.9, 0.06, 0.9], "a"),
         *[B([0.12, 0.06, z], [0.88, 0.09, z + 0.1], "a") for z in (0.15, 0.32, 0.49, 0.66)],
         B([0.12, 0, 0.12], [0.24, 2.2, 0.24], "b"),
         B([0.24, 2.05, 0.14], [0.6, 2.11, 0.2], "b"),
         C([0.55, 2.05, 0.2], 0.02, 0.12, "c", n=6, axis="z"),
         C([0.55, 1.98, 0.33], 0.1, 0.05, "c", r2=0.04, n=10),
         C([0.24, 1.1, 0.18], 0.03, 0.08, "c", n=8, axis="x"),
         B([0.16, 0.9, 0.24], [0.22, 1.3, 0.28], "c")]
    O("shower-outdoor-post", "Outdoor rinse shower", 780, ["outdoor", "spa", "locker"], "plumbing", [1, 1], 2.2, "floor", m,
      [SW("Larch & copper", "#b98a55", "#8a6238", "#b8733a"), SW("Grey & steel", "#9a958c", "#5c636b", "#c9ced3")],
      {"hygiene": 4}, ["shower"])

# ---------------------------------------------------------------- OUTDOOR LIVING
def fireplace():
    m = [B([0, 0, 0.1], [2, 0.35, 0.95], "a"),
         B([0.1, 0.35, 0.15], [0.55, 1.5, 0.9], "a"), B([1.45, 0.35, 0.15], [1.9, 1.5, 0.9], "a"),
         B([0.55, 0.35, 0.15], [1.45, 0.45, 0.4], "a"),
         B([0.55, 0.35, 0.15], [1.45, 1.1, 0.4], DARK), B([0.55, 0.35, 0.4], [1.45, 0.37, 0.9], "#2a2624"),
         B([0.55, 1.1, 0.15], [1.45, 1.5, 0.9], "a"),
         B([0.0, 1.5, 0.08], [2.0, 1.62, 1.0], "c"),
         B([0.35, 1.62, 0.2], [1.65, 2.1, 0.8], "a"),
         B([0.6, 2.1, 0.3], [1.4, 2.8, 0.7], "a"),
         B([0.55, 2.8, 0.25], [1.45, 2.88, 0.75], "b"),
         C([0.7, 0.42, 0.65], 0.07, 0.6, "#6b4429", n=6, axis="x"),
         C([1.0, 0.5, 0.62], 0.2, 0.0, FLAME, r2=0, n=6) if False else C([1.0, 0.48, 0.62], 0.18, 0.45, FLAME, r2=0, n=6),
         C([1.0, 0.48, 0.64], 0.1, 0.3, FLAME2, r2=0, n=6)]
    m = [x for x in m]
    O("fireplace-stone-outdoor", "Fieldstone outdoor hearth", 3600, ["outdoor"], "outdoor", [2, 1], 2.9, "floor", m,
      [SW("Fieldstone", "#8f8a80", "#4b4f55", "#8a6238"), SW("Granite", "#b3ada3", "#5c636b", "#5e3b23"),
       SW("River rock", "#a08a72", "#3a3a3a", "#b98a55")],
      {"warmth": 8, "beauty": 5}, ["fire", "decor"])

def fire_pit():
    m = [L([1, 0, 1], [[0.6, 0], [0.78, 0], [0.8, 0.3], [0.62, 0.32], [0.58, 0.04]], "a", n=10),
         C([1, 0, 1], 0.6, 0.06, "b", n=10),
         C([0.6, 0.12, 1.0], 0.07, 0.8, "c", n=6, axis="x"),
         C([1.0, 0.18, 0.6], 0.07, 0.8, "c", n=6, axis="z"),
         C([1, 0.1, 1], 0.28, 0.55, FLAME, r2=0, n=6),
         C([1.05, 0.12, 0.95], 0.15, 0.4, FLAME2, r2=0, n=6),
         C([0.9, 0.1, 1.1], 0.12, 0.3, FLAME2, r2=0, n=5)]
    O("fire-pit-ring", "Stone fire pit", 950, ["outdoor"], "outdoor", [2, 2], 0.7, "floor", m,
      [SW("Fieldstone", "#8f8a80", "#3a3330", "#6b4429"), SW("Iron bowl", "#3a3a3a", "#2a2624", "#8a6238"),
       SW("Sandstone", "#c2a27a", "#3a3330", "#5e3b23")],
      {"warmth": 6, "fun": 3, "beauty": 2}, ["fire"])

def adirondack():
    m = [B([0.15, 0, 0.75], [0.22, 0.6, 0.82], "a"), B([0.78, 0, 0.75], [0.85, 0.6, 0.82], "a"),
         B([0.15, 0, 0.3], [0.22, 0.35, 0.37], "a"), B([0.78, 0, 0.3], [0.85, 0.35, 0.37], "a"),
         segz(0.3, 0.3, 0.85, 0.4, 0.5, 0.05, 0.62, "b"),
         *[segz(0.1, 0.4, 0.35, 1.05, x, 0.03, 0.1, "b") for x in (0.24, 0.37, 0.5, 0.63, 0.76)],
         B([0.08, 0.6, 0.25], [0.24, 0.63, 0.92], "a"), B([0.76, 0.6, 0.25], [0.92, 0.63, 0.92], "a"),
         B([0.18, 0.72, 0.13], [0.82, 0.76, 0.2], "a", [-20, 0, 0])]
    O("chair-adirondack", "Mountain deck chair", 210, ["outdoor"], "seating", [1, 1], 1.05, "floor", m,
      [SW("Red painted", "#8e2f28", "#a8332b"), SW("Forest green", "#2f5d46", "#3d7357"),
       SW("Natural cedar", "#a8743e", "#c8955a")],
      {"comfort": 4}, ["seat"], 1)

def picnic():
    m = [B([0.1, 0.72, 0.6], [1.9, 0.78, 1.4], "a"),
         B([0.1, 0.42, 0.15], [1.9, 0.46, 0.45], "a"), B([0.1, 0.42, 1.55], [1.9, 0.46, 1.85], "a"),
         *[segz(0.2, 0.0, 1.0, 0.72, x, 0.06, 0.08, "b") for x in (0.3, 1.62)],
         *[segz(1.8, 0.0, 1.0, 0.72, x, 0.06, 0.08, "b") for x in (0.3, 1.62)],
         B([0.26, 0.38, 0.15], [0.42, 0.42, 1.85], "b"), B([1.58, 0.38, 0.15], [1.74, 0.42, 1.85], "b"),
         B([0.6, 0.78, 0.85], [1.4, 0.8, 1.15], "c")]
    O("picnic-table-alpine", "Beer-garden table set", 640, ["outdoor", "dining", "bar"], "surfaces", [2, 2], 0.82, "floor", m,
      [SW("Pine", "#c8955a", "#8a6238", "#a8332b"), SW("Weathered grey", "#a39b8e", "#6b6153", "#2f5d46"),
       SW("Blue & white", "#3c5f8a", "#2b3f5c", "#efe6d2")],
      {"comfort": 2, "fun": 2}, ["table", "seat"], 6, surface=0.78)

def patio_heater():
    m = [C([0.5, 0, 0.5], 0.3, 0.1, "a", r2=0.25, n=10),
         C([0.5, 0.1, 0.5], 0.04, 1.6, "a", n=6),
         C([0.5, 1.7, 0.5], 0.08, 0.45, FLAME, n=8),
         C([0.5, 1.75, 0.5], 0.1, 0.35, "#ffb347", n=8, r2=0.1) if False else C([0.5, 1.7, 0.5], 0.1, 0.03, "a", n=8),
         C([0.5, 2.15, 0.5], 0.1, 0.25, "b", r2=0.45, n=10),
         C([0.5, 2.4, 0.5], 0.45, 0.05, "b", r2=0.05, n=10),
         C([0.5, 0.6, 0.5], 0.18, 0.4, "a", r2=0.12, n=8)]
    O("patio-heater-tall", "Mushroom patio heater", 620, ["outdoor", "bar", "dining"], "outdoor", [1, 1], 2.5, "floor", m,
      [SW("Black iron", "#2b2b2b", "#3a3a3a"), SW("Brushed steel", "#9aa3ab", "#c9ced3"), SW("Copper", "#8a5a34", "#b8733a")],
      {"warmth": 6}, ["light"])

def umbrella_table():
    m = [C([1, 0.72, 1], 0.55, 0.05, "a", n=10),
         C([1, 0, 1], 0.06, 0.72, "c", n=6), C([1, 0, 1], 0.3, 0.05, "c", n=8),
         C([1, 0.77, 1], 0.03, 1.5, "c", n=6),
         C([1, 1.85, 1], 1.15, 0.45, "b", r2=0.05, n=8),
         C([1, 1.8, 1], 1.15, 0.06, "d", n=8),
         S([1, 2.3, 1], 0.06, "c", n=6)]
    O("table-umbrella-market", "Market umbrella table", 560, ["outdoor", "dining", "bar"], "surfaces", [2, 2], 2.4, "floor", m,
      [SW("Red canvas", "#c8955a", "#a8332b", "#3a2414", "#efe6d2"), SW("Forest canvas", "#b98a55", "#2f5d46", "#2b2b2b", "#e7d08a"),
       SW("Cream canvas", "#d9b07a", "#efe6d2", "#5e3b23", "#3c5f8a")],
      {"beauty": 2, "comfort": 1}, ["table"], surface=0.77)

def hammock():
    m = [B([0.1, 0, 0.42], [0.26, 1.7, 0.58], "a"), B([2.74, 0, 0.42], [2.9, 1.7, 0.58], "a"),
         B([0.0, 0, 0.3], [0.36, 0.08, 0.7], "a"), B([2.64, 0, 0.3], [3.0, 0.08, 0.7], "a"),
         segz(0.3, 0.02, 0.5, 0.9, 0.18, 0.05, 0.06, "a") if False else B([0.0, 0.0, 0.45], [3.0, 0.08, 0.55], "a"),
         S([1.5, 0.62, 0.5], [0.95, 0.13, 0.38], "b", n=10),
         seg(0.26, 1.4, 0.6, 0.66, 0.5, 0.025, 0.025, "c"), seg(2.74, 1.4, 2.4, 0.66, 0.5, 0.025, 0.025, "c"),
         B([0.6, 0.66, 0.15], [2.4, 0.7, 0.2], "d") if False else S([0.75, 0.74, 0.5], [0.16, 0.06, 0.18], "d", n=6)]
    O("hammock-frame", "Timber hammock stand", 380, ["outdoor"], "seating", [3, 1], 1.75, "floor", m,
      [SW("Larch & red stripe", "#a8743e", "#b8482f", "#e7d9b8", "#efe6d2"), SW("Grey & sage", "#8d8478", "#8fa58f", "#d8cfbf", "#f4f2ec"),
       SW("Walnut & navy", "#5e3b23", "#2b3f5c", "#d8cfbf", "#e9dcc4")],
      {"comfort": 6, "fun": 2}, ["seat"], 1)

def porch_swing():
    m = [segz(0.1, 0, 0.5, 2.1, 0.12, 0.08, 0.08, "a"), segz(0.9, 0, 0.5, 2.1, 0.12, 0.08, 0.08, "a"),
         segz(0.1, 0, 0.5, 2.1, 1.88, 0.08, 0.08, "a"), segz(0.9, 0, 0.5, 2.1, 1.88, 0.08, 0.08, "a"),
         B([0.05, 2.05, 0.44], [1.95, 2.15, 0.56], "a"),
         B([0.35, 0.45, 0.3], [1.65, 0.5, 0.75], "b"),
         B([0.35, 0.5, 0.28], [1.65, 0.95, 0.34], "b", [-10, 0, 0]),
         B([0.35, 0.5, 0.33], [0.4, 0.72, 0.75], "b"), B([1.6, 0.5, 0.33], [1.65, 0.72, 0.75], "b"),
         C([0.42, 0.72, 0.52], 0.01, 1.35, "c", n=4), C([1.58, 0.72, 0.52], 0.01, 1.35, "c", n=4),
         B([0.45, 0.5, 0.36], [1.55, 0.58, 0.72], "d")]
    O("porch-swing-frame", "Porch swing with frame", 690, ["outdoor"], "seating", [2, 1], 2.15, "floor", m,
      [SW("Pine & red cushion", "#a8743e", "#c8955a", "#3a3a3a", "#a8332b"), SW("White painted", "#e9e4d8", "#f2efe8", "#5c636b", "#3c5f8a"),
       SW("Walnut & moss", "#5e3b23", "#6b4429", "#2b2b2b", "#6f8a4e")],
      {"comfort": 5, "fun": 3}, ["seat"], 2)

def firewood():
    m = [B([0.05, 0, 0.15], [0.15, 1.3, 0.85], "a"), B([1.85, 0, 0.15], [1.95, 1.3, 0.85], "a"),
         B([0.05, 0, 0.15], [1.95, 0.08, 0.85], "a"),
         W([-0.05, 1.3, 0.05], [2.05, 1.5, 0.95], "c")]
    for row in range(4):
        y = 0.18 + row * 0.25
        off = 0.0 if row % 2 == 0 else 0.11
        x = 0.3 + off
        while x < 1.75:
            m.append(C([x, y, 0.18], 0.11, 0.66, "b", n=6, axis="z"))
            x += 0.23
    O("firewood-stack", "Covered firewood stack", 260, ["outdoor"], "outdoor", [2, 1], 1.5, "floor", m,
      [SW("Split birch", "#5e3b23", "#d9c9a8", "#4b4f55"), SW("Split oak", "#3a2414", "#b98a55", "#8a3a2a"),
       SW("Pine", "#8a6238", "#e0c08a", "#2f5d46")],
      {"beauty": 2, "warmth": 1}, ["decor", "storage"])

def snowman():
    m = [S([0.5, 0.3, 0.5], 0.32, "a", n=10), S([0.5, 0.78, 0.5], 0.23, "a", n=10), S([0.5, 1.13, 0.5], 0.16, "a", n=10),
         C([0.5, 1.12, 0.64], 0.035, 0.18, "#e07a2f", r2=0, n=6, axis="z"),
         S([0.44, 1.18, 0.64], 0.022, IRON, n=4), S([0.56, 1.18, 0.64], 0.022, IRON, n=4),
         C([0.5, 1.25, 0.5], 0.17, 0.03, "c", n=10), C([0.5, 1.27, 0.5], 0.11, 0.2, "c", n=10),
         C([0.5, 0.93, 0.5], 0.17, 0.08, "b", n=10), B([0.55, 0.7, 0.62], [0.65, 0.95, 0.67], "b"),
         seg(0.3, 0.8, 0.05, 1.05, 0.5, 0.03, 0.03, "#5e3b23"), seg(0.7, 0.8, 0.95, 1.0, 0.5, 0.03, 0.03, "#5e3b23")]
    O("snowman-decor", "Friendly snowman", 60, ["outdoor"], "decor", [1, 1], 1.5, "floor", m,
      [SW("Red scarf", SNOW, "#a8332b", "#2b2b2b"), SW("Green scarf", SNOW, "#2f5d46", "#5e3b23"),
       SW("Blue scarf", SNOW, "#3c5f8a", "#2b2b2b")],
      {"beauty": 3, "fun": 3}, ["decor"])

def ice_sculpture():
    m = [B([0.15, 0, 0.15], [0.85, 0.35, 0.85], "a"),
         C([0.5, 0.35, 0.5], 0.2, 1.25, "b", r2=0, n=6),
         C([0.3, 0.35, 0.45], 0.12, 0.75, "c", r2=0, n=6),
         C([0.7, 0.35, 0.55], 0.13, 0.85, "c", r2=0, n=6),
         C([0.5, 0.35, 0.72], 0.1, 0.6, "b", r2=0, n=6),
         CB(0.5, 1.1, 0.5, 0.18, 0.18, 0.18, "c", [45, 45, 0])]
    O("ice-crystal-sculpture", "Ice crystal sculpture", 420, ["outdoor", "lobby"], "decor", [1, 1], 1.65, "floor", m,
      [SW("Glacier", SNOW, "#bfe3f2", "#8fc8e3"), SW("Twilight", "#e6ecf5", "#b9c8f0", "#9aa8e0"),
       SW("Packed snow", "#d8dde2", "#e9f4f8", "#c8e1ea")],
      {"beauty": 5}, ["decor"])

def sled():
    m = [B([0.2, 0.0, 0.05], [0.26, 0.05, 1.7], "b"), B([0.74, 0.0, 0.05], [0.8, 0.05, 1.7], "b"),
         segz(1.7, 0.02, 1.92, 0.28, 0.23, 0.05, 0.06, "b"), segz(1.7, 0.02, 1.92, 0.28, 0.77, 0.05, 0.06, "b"),
         *[B([0.23, 0.05, z], [0.26, 0.22, z + 0.05], "b") for z in (0.3, 1.0, 1.5)],
         *[B([0.74, 0.05, z], [0.77, 0.22, z + 0.05], "b") for z in (0.3, 1.0, 1.5)],
         *[B([0.18, 0.22, z], [0.82, 0.25, z + 0.18], "a") for z in (0.2, 0.42, 0.64, 0.86, 1.08, 1.3)],
         C([0.2, 0.3, 1.88], 0.025, 0.6, "c", n=6, axis="x")]
    O("sled-decor", "Wooden toboggan sled", 140, ["outdoor", "lobby", "rental"], "decor", [1, 2], 0.35, "floor", m,
      [SW("Red & iron", "#a8332b", "#2b2b2b", "#c8955a"), SW("Natural ash", "#d6b27c", "#5e3b23", "#a8332b"),
       SW("Green & brass", "#2f5d46", "#b8913a", "#efe6d2")],
      {"beauty": 2, "fun": 1}, ["decor"])

def flower_box():
    m = [B([0.05, 0.05, 0.02], [0.95, 0.3, 0.3], "a"),
         B([0.05, 0.28, 0.0], [0.95, 0.32, 0.32], "b"),
         B([0.15, 0, 0], [0.2, 0.1, 0.25], IRON), B([0.8, 0, 0], [0.85, 0.1, 0.25], IRON),
         *[S([x, 0.34, 0.16], [0.09, 0.07, 0.09], "#4f7a3a", n=6) for x in (0.18, 0.4, 0.6, 0.82)],
         *[S([x, 0.42, z], 0.055, "c", n=6) for x, z in ((0.15, 0.22), (0.35, 0.12), (0.5, 0.24), (0.68, 0.14), (0.85, 0.2))],
         *[S([x, 0.4, z], 0.05, "d", n=6) for x, z in ((0.25, 0.2), (0.58, 0.18), (0.76, 0.26))],
         S([0.3, 0.25, 0.32], [0.06, 0.12, 0.04], "#4f7a3a", n=6), S([0.7, 0.22, 0.32], [0.06, 0.14, 0.04], "#4f7a3a", n=6)]
    O("flower-box-window", "Window flower box", 120, ["outdoor", "lobby", "dining", "bedroom"], "decor", [1, 1], 0.5, "wall", m,
      [SW("Red geraniums", "#8a6238", "#5e3b23", "#c8332b", "#f2ede3"), SW("Pink & white", "#2f5d46", "#24473a", "#e07aa0", "#f4f2ec"),
       SW("Blue & yellow", "#e9e4d8", "#b39b6e", "#4a6fb0", "#f0c840")],
      {"beauty": 4}, ["decor"], elev=0.9)

def awning():
    m = []
    for i in range(8):
        x0 = i * 0.25
        m.append(W([x0, 0.15, 0], [x0 + 0.25, 0.75, 0.9], "a" if i % 2 == 0 else "b"))
    for i in range(8):
        m.append(B([i * 0.25 + 0.02, 0.0, 0.88], [i * 0.25 + 0.23, 0.15, 0.92], "a" if i % 2 == 0 else "b"))
    m += [B([0, 0.7, 0], [2, 0.78, 0.05], "c"),
          segz(0.0, 0.0, 0.78, 0.18, 0.08, 0.03, 0.03, "c"), segz(0.0, 0.0, 0.78, 0.18, 1.92, 0.03, 0.03, "c")]
    O("awning-striped", "Striped canvas awning", 340, ["outdoor", "retail", "dining", "bar"], "outdoor", [2, 1], 0.78, "wall", m,
      [SW("Red & cream", "#a8332b", "#efe6d2", "#2b2b2b"), SW("Green & cream", "#2f5d46", "#efe6d2", "#2b2b2b"),
       SW("Blue & white", "#3c5f8a", "#f4f2ec", "#5c636b")],
      {"beauty": 3}, ["decor"], elev=2.2)

def lantern_post():
    m = [B([0.43, 0, 0.43], [0.57, 1.55, 0.57], "a"),
         B([0.38, 0, 0.38], [0.62, 0.12, 0.62], "a"),
         B([0.38, 1.55, 0.38], [0.62, 1.58, 0.62], "b"),
         B([0.4, 1.58, 0.4], [0.6, 1.83, 0.6], GLOW),
         *[B([x, 1.58, z], [x + 0.03, 1.83, z + 0.03], "b") for x in (0.39, 0.58) for z in (0.39, 0.58)],
         C([0.5, 1.83, 0.5], 0.17, 0.14, "b", r2=0.02, n=4),
         S([0.5, 1.97, 0.5], 0.03, "b", n=4)]
    O("lantern-post", "Lantern on a post", 230, ["outdoor"], "lighting", [1, 1], 2.0, "floor", m,
      [SW("Pine & iron", "#8a6238", "#2b2b2b"), SW("Grey & copper", "#8d8478", "#8a5a34"), SW("Green & brass", "#2f5d46", "#b8913a")],
      {"light": 4, "beauty": 2}, ["light"])

# ---------------------------------------------------------------- LANDSCAPING
def trees():
    # larch: slim tall cone, airy
    m = [C([0.5, 0, 0.5], 0.09, 1.2, "b", r2=0.06, n=6),
         C([0.5, 0.9, 0.5], 0.62, 1.6, "a", r2=0.2, n=7),
         C([0.5, 2.3, 0.5], 0.48, 1.5, "a", r2=0.1, n=7),
         C([0.5, 3.6, 0.5], 0.3, 1.5, "c", r2=0, n=7)]
    O("tree-larch", "Mountain larch", 240, ["outdoor"], "outdoor", [1, 1], 5.1, "floor", m,
      [SW("Summer", "#6f9a4a", "#6b4429", "#7aa652"), SW("Autumn gold", "#d9a53a", "#6b4429", "#e5b84a"),
       SW("Late autumn", "#b8732f", "#5b3b22", "#c98a3a")], {"beauty": 4})
    # aspen: white trunk, oval canopy
    m = [C([0.5, 0, 0.5], 0.08, 2.6, "b", r2=0.05, n=6),
         B([0.43, 0.6, 0.43], [0.57, 0.66, 0.57], "#3a3a3a"), B([0.44, 1.3, 0.44], [0.56, 1.35, 0.56], "#3a3a3a"),
         S([0.5, 2.6, 0.5], [0.6, 0.95, 0.6], "a", n=7),
         S([0.3, 2.2, 0.62], [0.35, 0.45, 0.35], "c", n=6),
         S([0.7, 3.0, 0.4], [0.32, 0.45, 0.32], "c", n=6)]
    O("tree-aspen", "Quaking aspen", 210, ["outdoor"], "outdoor", [1, 1], 3.6, "floor", m,
      [SW("Summer", "#7fa84d", "#e6e2d6", "#93b85a"), SW("Autumn gold", "#e3b53a", "#e6e2d6", "#f0c84f"),
       SW("Orange", "#d8823a", "#e6e2d6", "#e8a04a")], {"beauty": 4})
    # birch: two trunks, drooping clusters
    m = [C([0.42, 0, 0.5], 0.07, 2.8, "b", r2=0.04, n=6),
         seg(0.5, 0.2, 0.8, 2.4, 0.55, 0.1, 0.1, "b"),
         *[B([0.36, y, 0.44], [0.48, y + 0.05, 0.56], "#2b2b2b") for y in (0.5, 1.1, 1.8)],
         S([0.45, 2.5, 0.5], [0.55, 0.7, 0.55], "a", n=7),
         S([0.8, 2.1, 0.55], [0.38, 0.55, 0.38], "c", n=6),
         S([0.25, 2.0, 0.45], [0.3, 0.5, 0.3], "c", n=6)]
    O("tree-birch", "Silver birch", 200, ["outdoor"], "outdoor", [1, 1], 3.3, "floor", m,
      [SW("Summer", "#6b9a42", "#ece8dc", "#83ae55"), SW("Autumn", "#d9b13a", "#ece8dc", "#c99a2f"),
       SW("Spring", "#9cc45f", "#ece8dc", "#b2d478")], {"beauty": 4})
    # fir: dense layered, snow tips
    m = [C([0.5, 0, 0.5], 0.12, 0.6, "b", n=6)]
    for i, (y, r, hh) in enumerate(((0.4, 0.85, 1.4), (1.2, 0.72, 1.3), (2.0, 0.58, 1.2), (2.8, 0.42, 1.1), (3.5, 0.26, 1.0))):
        m.append(C([0.5, y, 0.5], r, hh, "a", r2=0, n=8))
    m.append(C([0.5, 4.1, 0.5], 0.14, 0.45, "c", r2=0, n=8))
    O("tree-fir", "Silver fir", 260, ["outdoor"], "outdoor", [1, 1], 4.6, "floor", m,
      [SW("Dark green", "#24472f", "#4e3220", "#2e5a3a"), SW("Snow-dusted", "#2d5238", "#4e3220", SNOW),
       SW("Blue-green", "#355c5c", "#4e3220", "#e8eef2")], {"beauty": 4})
    # dead snag
    m = [C([0.5, 0, 0.5], 0.16, 3.2, "a", r2=0.05, n=7),
         C([0.5, 0, 0.5], 0.26, 0.25, "a", r2=0.16, n=7),
         seg(0.5, 1.6, 0.9, 2.1, 0.5, 0.07, 0.07, "a"), seg(0.5, 2.2, 0.12, 2.75, 0.48, 0.06, 0.06, "a"),
         segz(0.5, 1.1, 0.85, 1.45, 0.5, 0.06, 0.06, "a"), segz(0.5, 2.5, 0.2, 2.9, 0.52, 0.05, 0.05, "a"),
         C([0.42, 2.6, 0.62], 0.035, 0.04, "b", n=6, axis="z")]
    O("tree-snag-dead", "Weathered dead snag", 90, ["outdoor"], "outdoor", [1, 1], 3.2, "floor", m,
      [SW("Silver grey", "#a8a196", "#2b2420"), SW("Charred", "#4a403a", "#1c1a18"), SW("Pale bleached", "#d6cfc0", "#4a3a2a")],
      {"beauty": 1})

def shrubs_rocks():
    m = [S([0.5, 0, 0.5], [0.45, 0.6, 0.45], "a", n=8, half=True),
         S([0.25, 0, 0.6], [0.28, 0.4, 0.28], "b", n=7, half=True),
         S([0.75, 0, 0.35], [0.26, 0.45, 0.26], "b", n=7, half=True),
         *[S([x, y, z], 0.045, "c", n=4) for x, y, z in ((0.4, 0.55, 0.7), (0.62, 0.48, 0.8), (0.3, 0.35, 0.85), (0.8, 0.4, 0.6))]]
    O("shrub-round", "Mountain juniper shrub", 70, ["outdoor"], "outdoor", [1, 1], 0.65, "floor", m,
      [SW("Juniper", "#3e6a3a", "#2f5a32", "#5b6f9a"), SW("Berry bush", "#4b7a3a", "#3e6a30", "#c8332b"),
       SW("Snow-capped", "#33583a", "#eef2f4", "#eef2f4")], {"beauty": 3})
    m = [S([0.5, 0, 0.5], [0.48, 0.55, 0.42], "a", n=6, half=True),
         S([0.62, 0.2, 0.42], [0.32, 0.45, 0.3], "a", n=5),
         S([0.2, 0, 0.75], [0.2, 0.18, 0.18], "b", n=5, half=True),
         S([0.48, 0.55, 0.45], [0.3, 0.08, 0.26], "c", n=6, half=True)]
    O("boulder-granite", "Granite boulder", 140, ["outdoor"], "outdoor", [1, 1], 0.8, "floor", m,
      [SW("Granite", "#9a958c", "#7d786f", "#6f8a4e"), SW("Snow-capped", "#8a857c", "#6f6a62", SNOW),
       SW("Red sandstone", "#b0704a", "#8a5638", "#6f8a4e")], {"beauty": 2})
    m = [S([0.6, 0, 0.6], [0.5, 0.45, 0.45], "a", n=6, half=True),
         S([1.25, 0, 0.5], [0.38, 0.35, 0.36], "b", n=5, half=True),
         S([1.0, 0, 0.75], [0.3, 0.3, 0.26], "c", n=5, half=True),
         S([1.65, 0, 0.75], [0.25, 0.2, 0.2], "a", n=5, half=True),
         S([0.95, 0.32, 0.55], [0.22, 0.2, 0.2], "c", n=5),
         S([0.25, 0, 0.85], [0.18, 0.14, 0.14], "b", n=5, half=True)]
    O("rock-pile", "Tumbled rock pile", 180, ["outdoor"], "outdoor", [2, 1], 0.55, "floor", m,
      [SW("Granite", "#9a958c", "#7d786f", "#b3ada3"), SW("Slate", "#4b4f55", "#5c636b", "#6e737a"),
       SW("Limestone", "#d1c8b6", "#b8ad98", "#e0d8c8")], {"beauty": 2})
    m = [B([0.05, 0, 0.05], [1.95, 0.35, 0.15], "a"), B([0.05, 0, 0.85], [1.95, 0.35, 0.95], "a"),
         B([0.05, 0, 0.15], [0.15, 0.35, 0.85], "a"), B([1.85, 0, 0.15], [1.95, 0.35, 0.85], "a"),
         B([0.15, 0, 0.15], [1.85, 0.3, 0.85], "#4a3426")]
    i = 0
    for x in (0.35, 0.7, 1.05, 1.4, 1.7):
        for z in (0.33, 0.67):
            zz = z + (0.05 if i % 2 else -0.03)
            m.append(C([x, 0.3, zz], 0.012, 0.2, "#4f7a3a", n=4))
            m.append(S([x, 0.52, zz], 0.13, "b" if i % 3 else "c", n=6))
            m.append(S([x + 0.08, 0.36, zz - 0.06], [0.1, 0.07, 0.1], "#4f7a3a", n=6))
            i += 1
    O("flower-bed-raised", "Raised flower bed", 260, ["outdoor"], "outdoor", [2, 1], 0.65, "floor", m,
      [SW("Timber & geranium", "#8a6238", "#c8332b", "#f2ede3"), SW("Stone & lupine", "#8f8a80", "#7a5fb0", "#e07aa0"),
       SW("Pine & sunflower", "#c8955a", "#f0c840", "#e07a2f")], {"beauty": 5})

def ground_things():
    m = [C([1, 0, 1], 0.85, 0.02, "#2f6f8f", n=10),
         C([1, 0.02, 1], 0.78, 0.015, "a", n=10),
         *[S([1 + 0.88 * math.cos(t), 0, 1 + 0.88 * math.sin(t)], [0.13, 0.05, 0.11], "b" if k % 2 else "c", n=5, half=True)
           for k, t in enumerate([i * 2 * math.pi / 11 for i in range(11)])],
         C([0.7, 0.035, 0.8], 0.14, 0.01, "#4f8a3a", n=6), C([1.3, 0.035, 1.25], 0.11, 0.01, "#4f8a3a", n=6),
         S([0.7, 0.045, 0.8], 0.03, "#f4f2ec", n=4)]
    O("pond-small", "Little garden pond", 480, ["outdoor"], "outdoor", [2, 2], 0.05, "rug", m,
      [SW("Clear", "#4f9fc4", "#8f8a80", "#b3ada3"), SW("Frozen", "#cfe6ef", "#7d786f", SNOW),
       SW("Mossy", "#4a8a8a", "#6f7a5e", "#8f8a80")], {"beauty": 5})
    pts = [(0.25, 0.3), (0.65, 0.2), (0.4, 0.68), (0.8, 0.62), (0.2, 0.9) , (0.62, 0.95)]
    m = [S([0.5, 0, 0.5], [0.5, 0.01, 0.5], "c", n=6, half=True)]
    m += [S([x, 0, z], [0.17, 0.035, 0.14], "a" if k % 2 else "b", n=6, half=True) for k, (x, z) in enumerate([(0.28, 0.22), (0.7, 0.3), (0.35, 0.62), (0.75, 0.75), (0.3, 0.92)])]
    O("path-stepping-stones", "Stepping stone path", 45, ["outdoor"], "outdoor", [1, 1], 0.05, "rug", m,
      [SW("River stone", "#a49c90", "#8f8a80", "#6f8a4e"), SW("Slate", "#5c636b", "#4b4f55", "#7a8a5a"),
       SW("Snowy", "#9a958c", "#8a857c", "#eef2f4")], {"beauty": 1})
    m = [S([1.0, 0, 0.5], [0.95, 0.45, 0.48], "a", n=8, half=True),
         S([0.45, 0, 0.55], [0.45, 0.3, 0.4], "a", n=7, half=True),
         S([1.55, 0, 0.4], [0.42, 0.55, 0.38], "b", n=7, half=True),
         S([1.2, 0, 0.75], [0.35, 0.2, 0.25], "a", n=6, half=True)]
    O("snow-drift", "Snow drift", 25, ["outdoor"], "outdoor", [2, 1], 0.55, "floor", m,
      [SW("Fresh", SNOW, "#e2ebf2"), SW("Blue shadow", "#e6eef6", "#c9d8ea"), SW("Old snow", "#e8e4da", "#d6d1c4")],
      {"beauty": 1, "fun": 1})
    m = [C([0.5, 0, 0.5], 0.3, 0.45, "a", r2=0.26, n=9),
         C([0.5, 0.45, 0.5], 0.25, 0.01, "b", n=9), C([0.5, 0.455, 0.5], 0.15, 0.01, "c", n=9),
         seg(0.25, 0.15, 0.0, 0.0, 0.45, 0.12, 0.12, "a"), segz(0.75, 0.15, 0.98, 0.0, 0.5, 0.12, 0.12, "a"),
         seg(0.75, 0.15, 0.98, 0.0, 0.62, 0.1, 0.1, "a"),
         S([0.32, 0.47, 0.62], [0.08, 0.04, 0.06], "d", n=6, half=True)]
    O("stump-tree", "Old tree stump", 40, ["outdoor"], "outdoor", [1, 1], 0.5, "floor", m,
      [SW("Pine", "#6b4429", "#d6b27c", "#b98a55", "#6f8a4e"), SW("Weathered", "#7d746a", "#cfc5b2", "#a89a84", "#5c7a4a"),
       SW("Snowy", "#5e3b23", SNOW, "#e2ebf2", SNOW)], {"beauty": 1}, ["seat"], 1)
    m = []
    for row, (n, y) in enumerate(((4, 0.15), (3, 0.43), (2, 0.7), (1, 0.97))):
        z0 = 0.5 - (n - 1) * 0.15
        for k in range(n):
            m.append(C([0.05 + 0.05 * ((k + row) % 2), y, z0 + k * 0.3], 0.15, 1.85, "a", n=7, axis="x"))
            m.append(C([1.9 + 0.05 * ((k + row) % 2), y, z0 + k * 0.3], 0.13, 0.01, "b", n=7, axis="x"))
    O("log-pile", "Timber log pile", 190, ["outdoor"], "outdoor", [2, 1], 1.15, "floor", m,
      [SW("Spruce", "#6b4429", "#d6b27c"), SW("Birch", "#d9d2c2", "#e7c995"), SW("Snowy", "#5e3b23", SNOW)],
      {"beauty": 1})

def yard_bits():
    m = [B([0.45, 0, 0.45], [0.55, 1.4, 0.55], "a"),
         B([0.3, 1.4, 0.32], [0.7, 1.75, 0.68], "b"),
         seg(0.25, 1.72, 0.52, 1.98, 0.5, 0.04, 0.46, "c"), seg(0.75, 1.72, 0.48, 1.98, 0.5, 0.04, 0.46, "c"),
         C([0.5, 1.6, 0.68], 0.06, 0.01, DARK, n=8, axis="z"),
         C([0.5, 1.5, 0.68], 0.015, 0.08, "c", n=4, axis="z")]
    O("birdhouse-post", "Bird house on a post", 95, ["outdoor"], "outdoor", [1, 1], 2.0, "floor", m,
      [SW("Pine & red roof", "#8a6238", "#c8955a", "#a8332b"), SW("Blue & white", "#5c636b", "#3c5f8a", "#efe6d2"),
       SW("Green chalet", "#6b4429", "#2f5d46", "#5e3b23")], {"beauty": 2}, ["decor"])
    m = [B([0.45, 0, 0.35], [0.55, 1.0, 0.45], "a"),
         B([0.3, 1.0, 0.15], [0.7, 1.2, 0.85], "b"),
         C([0.5, 1.2, 0.15], 0.2, 0.7, "b", n=10, axis="z"),
         B([0.32, 1.02, 0.85], [0.68, 1.36, 0.87], "c"),
         B([0.7, 1.15, 0.45], [0.73, 1.55, 0.5], "#a8332b"), B([0.7, 1.45, 0.5], [0.73, 1.55, 0.68], "#a8332b")]
    O("mailbox-post", "Mailbox on a post", 75, ["outdoor"], "outdoor", [1, 1], 1.55, "floor", m,
      [SW("Black & pine", "#8a6238", "#2b2b2b", "#3a3a3a"), SW("Green", "#5e3b23", "#2f5d46", "#24473a"),
       SW("Cream", "#6b4429", "#e9e4d8", "#b39b6e")], {"beauty": 1}, ["decor"])
    m = [C([0.5, 0, 0.5], 0.2, 0.1, "d", r2=0.18, n=8),
         C([0.5, 0.1, 0.5], 0.17, 0.35, "b", r2=0.14, n=8),
         S([0.5, 0.48, 0.52], [0.11, 0.1, 0.1], "#f0c8a0", n=6),
         C([0.5, 0.3, 0.6], 0.12, 0.22, "c", r2=0.02, n=6),
         C([0.5, 0.52, 0.5], 0.14, 0.4, "a", r2=0, n=8),
         S([0.5, 0.47, 0.62], 0.03, "#d8907a", n=4),
         C([0.34, 0.15, 0.55], 0.05, 0.12, "d", n=6), C([0.66, 0.15, 0.55], 0.05, 0.12, "d", n=6),
         C([0.75, 0.0, 0.5], 0.02, 0.6, "#6b4429", n=4),
         C([0.75, 0.6, 0.5], 0.06, 0.12, "#8a8f96", r2=0.0, n=4)]
    O("statue-mountain-sprite", "Mountain sprite garden statue", 110, ["outdoor"], "decor", [1, 1], 0.95, "floor", m,
      [SW("Red cap", "#b8332b", "#3c5f8a", "#f2efe8", "#4a3426"), SW("Green cap", "#2f6a3a", "#a8743e", "#f2efe8", "#3a2414"),
       SW("Weathered stone", "#9a958c", "#8a857c", "#b3ada3", "#7d786f")], {"beauty": 3, "fun": 2}, ["decor"])
    m = [C([0.5, 0, 0.5], 0.4, 0.3, "b", r2=0.38, n=9),
         C([0.5, 0.3, 0.5], 0.36, 0.01, "c", n=9),
         S([0.5, 0.95, 0.48], [0.3, 0.55, 0.25], "a", n=7),
         S([0.5, 1.55, 0.5], [0.2, 0.2, 0.2], "a", n=7),
         C([0.5, 1.5, 0.62], 0.1, 0.18, "a", r2=0.06, n=6, axis="z"),
         S([0.5, 1.52, 0.81], 0.04, IRON, n=4),
         S([0.36, 1.72, 0.48], 0.07, "a", n=5), S([0.64, 1.72, 0.48], 0.07, "a", n=5),
         seg(0.24, 1.2, 0.36, 0.75, 0.62, 0.12, 0.13, "a"), seg(0.76, 1.2, 0.64, 0.75, 0.62, 0.12, 0.13, "a"),
         C([0.38, 0.3, 0.58], 0.11, 0.3, "a", n=6), C([0.62, 0.3, 0.58], 0.11, 0.3, "a", n=6),
         S([0.44, 1.6, 0.66], 0.022, IRON, n=4), S([0.56, 1.6, 0.66], 0.022, IRON, n=4)]
    O("statue-bear-carved", "Chainsaw-carved bear", 380, ["outdoor", "lobby"], "decor", [1, 1], 1.8, "floor", m,
      [SW("Cedar", "#8a5a34", "#5e3b23", "#d6b27c"), SW("Dark stain", "#3f2a1c", "#5e3b23", "#c8955a"),
       SW("Honey pine", "#c8955a", "#8a6238", "#e7c995")], {"beauty": 4, "fun": 2}, ["decor"])
    m = [L([1, 0, 1], [[0.9, 0], [0.95, 0.38], [0.85, 0.42], [0.82, 0.1]], "a", n=8),
         C([1, 0.1, 1], 0.84, 0.25, WATER, n=8),
         C([1, 0.35, 1], 0.14, 0.6, "b", r2=0.1, n=8),
         L([1, 0.9, 1], [[0.08, 0], [0.35, 0.18], [0.38, 0.24], [0.3, 0.2]], "b", n=8),
         C([1, 1.08, 1], 0.28, 0.03, WATER, n=8),
         C([1, 1.1, 1], 0.06, 0.35, "b", r2=0.03, n=6),
         S([1, 1.48, 1], 0.07, "#cfe6ef", n=6),
         S([1, 0.36, 1], [0.6, 0.04, 0.6], "#7ec4e0", n=8, half=True)]
    O("fountain-stone", "Village stone fountain", 2400, ["outdoor", "lobby"], "decor", [2, 2], 1.55, "floor", m,
      [SW("Granite", "#9a958c", "#b3ada3"), SW("Sandstone", "#c2a27a", "#d9c09a"), SW("Mossy stone", "#7d806e", "#9a9d88")],
      {"beauty": 7}, ["decor"])

# ---------------------------------------------------------------- STRUCTURE
def structure():
    m = [B([0.3, 0, 0.3], [0.7, 0.15, 0.7], "b"),
         B([0.36, 0.15, 0.36], [0.64, 2.75, 0.64], "a"),
         B([0.3, 2.75, 0.3], [0.7, 2.85, 0.7], "b"),
         B([0.2, 2.85, 0.4], [0.8, 3.0, 0.6], "a"),
         B([0.34, 0.6, 0.34], [0.66, 0.65, 0.66], "c"), B([0.34, 2.3, 0.34], [0.66, 2.35, 0.66], "c")]
    O("column-timber", "Hewn timber column", 260, ["outdoor", "lobby", "dining", "bar", "living"], "structure", [1, 1], 3.0, "floor", m,
      [SW("Larch", "#a8743e", "#4b4f55", "#2b2b2b"), SW("Dark oak", "#5e3b23", "#8f8a80", "#2b2b2b"),
       SW("Whitewashed", "#e0d8c8", "#8f8a80", "#5e3b23")], {"beauty": 1})
    m = []
    for i in range(6):
        y = i * 0.45
        w = 0.36 if i % 2 == 0 else 0.32
        m.append(B([0.5 - w, y, 0.5 - w], [0.5 + w, y + 0.45, 0.5 + w], "a" if i % 2 == 0 else "b"))
    m += [B([0.12, 2.7, 0.12], [0.88, 2.82, 0.88], "c"), B([0.18, 2.82, 0.18], [0.82, 3.0, 0.82], "a")]
    O("pillar-stone", "Fieldstone pillar", 420, ["outdoor", "lobby", "dining", "bar", "living"], "structure", [1, 1], 3.0, "floor", m,
      [SW("Fieldstone", "#8f8a80", "#a49c90", "#6f6a62"), SW("Granite", "#b3ada3", "#9a958c", "#5c636b"),
       SW("Plaster & stone", "#e9e2d0", "#d9cfba", "#8f8a80")], {"beauty": 2})
    # round arch
    m = [B([0.08, 0, 0.3], [0.38, 2.2, 0.7], "a"), B([1.62, 0, 0.3], [1.92, 2.2, 0.7], "a"),
         B([0.04, 0, 0.26], [0.42, 0.2, 0.74], "b"), B([1.58, 0, 0.26], [1.96, 0.2, 0.74], "b"),
         B([0.04, 2.1, 0.26], [0.42, 2.2, 0.74], "b"), B([1.58, 2.1, 0.26], [1.96, 2.2, 0.74], "b")]
    R = 0.77; n = 7
    for k in range(n):
        t0 = math.pi * k / n; t1 = math.pi * (k + 1) / n; tm = (t0 + t1) / 2
        Lg = 2 * R * math.sin(math.pi / n / 2) + 0.06
        cx, cy = 1 + R * math.cos(tm), 2.2 + R * math.sin(tm)
        m.append(CB(cx, cy, 0.5, Lg, 0.3, 0.4, "c" if k == n // 2 else "a", [0, 0, math.degrees(tm) + 90]))
    O("arch-round", "Round timber archway", 980, ["outdoor", "lobby", "dining", "living"], "structure", [2, 1], 3.15, "floor", m,
      [SW("Stone & keystone", "#a49c90", "#6f6a62", "#c2a27a"), SW("Timber", "#a8743e", "#5e3b23", "#c8955a"),
       SW("White plaster", "#ece6da", "#8f8a80", "#b8482f")], {"beauty": 3})
    m = [B([0, 0, 0.35], [3, 0.32, 0.65], "a"),
         B([0.5, -0.0, 0.33], [0.6, 0.34, 0.67], "b"), B([2.4, 0.0, 0.33], [2.5, 0.34, 0.67], "b"),
         B([0, 0.05, 0.34], [3, 0.08, 0.36], "c"), B([0, 0.05, 0.64], [3, 0.08, 0.66], "c")]
    O("beam-ceiling", "Exposed ceiling beam", 320, ["lobby", "dining", "bar", "living", "bedroom", "outdoor"], "structure", [3, 1], 0.34, "ceiling", m,
      [SW("Dark timber", "#5e3b23", "#2b2b2b", "#3f2716"), SW("Honey pine", "#c8955a", "#2b2b2b", "#a8743e"),
       SW("Grey-washed", "#a39b8e", "#3a3a3a", "#8d8478")], {"beauty": 2})
    m = [B([0, 0, 0.4], [3, 0.18, 0.6], "a"),
         seg(0.05, 0.12, 1.5, 1.12, 0.5, 0.16, 0.18, "a"), seg(2.95, 0.12, 1.5, 1.12, 0.5, 0.16, 0.18, "a"),
         B([1.42, 0.18, 0.42], [1.58, 1.15, 0.58], "b"),
         seg(1.42, 0.25, 0.85, 0.72, 0.5, 0.1, 0.12, "b"), seg(1.58, 0.25, 2.15, 0.72, 0.5, 0.1, 0.12, "b"),
         B([1.38, 0.02, 0.38], [1.62, 0.2, 0.62], "c"),
         B([0.08, 0.02, 0.38], [0.2, 0.2, 0.62], "c"), B([2.8, 0.02, 0.38], [2.92, 0.2, 0.62], "c")]
    O("truss-timber", "King-post timber truss", 780, ["lobby", "dining", "bar", "living", "outdoor"], "structure", [3, 1], 1.2, "ceiling", m,
      [SW("Dark timber & iron", "#5e3b23", "#6b4429", "#2b2b2b"), SW("Larch & iron", "#a8743e", "#8a5a34", "#2b2b2b"),
       SW("Grey-washed", "#a39b8e", "#8d8478", "#3a3a3a")], {"beauty": 3})
    m = [B([0.12, 0, 0.12], [0.88, 0.5, 0.88], "b")]
    for i, y in enumerate([0.5 + j * 1.1 for j in range(7)]):
        m.append(B([0.17, y, 0.17], [0.83, y + 1.1, 0.83], "a"))
        if i % 2: m.append(B([0.16, y + 0.5, 0.16], [0.84, y + 0.56, 0.84], "c"))
    m += [B([0.1, 8.2, 0.1], [0.9, 8.35, 0.9], "b"),
          C([0.38, 8.35, 0.5], 0.1, 0.45, "d", r2=0.08, n=8), C([0.64, 8.35, 0.5], 0.09, 0.35, "d", r2=0.07, n=8),
          B([0.2, 8.8, 0.2], [0.8, 8.84, 0.8], "b"),
          C([0.5, 8.84, 0.5], 0.04, 0.12, "b", n=6)]
    O("chimney-stack", "Stone chimney stack", 1900, ["outdoor"], "structure", [1, 1], 9.0, "floor", m,
      [SW("Fieldstone", "#8f8a80", "#6f6a62", "#a49c90", "#b4643f"), SW("Plaster & slate", "#e9e2d0", "#4b4f55", "#d9cfba", "#8a5a34"),
       SW("Brick", "#9a4a32", "#5c636b", "#b0603f", "#6b2a1e")], {"beauty": 1}, outdoor=True)
    m = [B([0.4, 0, 0.4], [0.6, 0.12, 0.6], "c"),
         B([0.42, 0.12, 0.42], [0.58, 3.0, 0.58], "a"),
         B([-0.1, 2.82, 0.4], [1.1, 3.0, 0.6], "a"),
         seg(0.42, 2.25, 0.05, 2.85, 0.5, 0.1, 0.12, "b"), seg(0.58, 2.25, 0.95, 2.85, 0.5, 0.1, 0.12, "b"),
         B([0.4, 1.0, 0.4], [0.6, 1.06, 0.6], "b")]
    O("porch-post-braced", "Porch post with knee braces", 230, ["outdoor"], "structure", [1, 1], 3.0, "floor", m,
      [SW("Larch", "#a8743e", "#8a5a34", "#4b4f55"), SW("Dark timber", "#5e3b23", "#3f2716", "#8f8a80"),
       SW("Green painted", "#2f5d46", "#e9e2d0", "#4b4f55")], {"beauty": 1})
    m = [B([0.3, 0, 0.3], [0.7, 0.25, 0.7], "c"),
         C([0.5, 0.25, 0.5], 0.06, 6.9, "a", r2=0.035, n=8),
         S([0.5, 7.2, 0.5], 0.08, "d", n=6),
         B([0.53, 5.95, 0.49], [1.33, 6.5, 0.51], "b"),
         B([0.53, 6.13, 0.488], [1.33, 6.32, 0.512], "#f2efe8")]
    O("flagpole", "Village flagpole", 680, ["outdoor"], "signage", [1, 1], 7.3, "floor", m,
      [SW("Red & white pennant", "#d8dde2", "#b8332b", "#8f8a80", "#c9a043"), SW("Forest pennant", "#d8dde2", "#2f5d46", "#8f8a80", "#c9a043"),
       SW("Sky pennant", "#5e3b23", "#3c7fb0", "#6f6a62", "#c9a043")], {"beauty": 2}, ["decor"])
    m = [C([0.5, 0, 0.5], 0.16, 0.3, "a", r2=0.1, n=8),
         C([0.5, 0.3, 0.5], 0.05, 3.2, "a", r2=0.04, n=8),
         B([0.5, 3.3, 0.47], [1.0, 3.36, 0.53], "a"),
         seg(0.5, 3.05, 0.8, 3.33, 0.5, 0.03, 0.03, "a"),
         C([0.95, 3.0, 0.5], 0.11, 0.3, GLOW, r2=0.08, n=6),
         C([0.95, 3.25, 0.5], 0.17, 0.12, "b", r2=0.03, n=6),
         S([0.5, 3.52, 0.5], 0.05, "b", n=6)]
    O("street-lamp", "Iron street lamp", 860, ["outdoor"], "lighting", [1, 1], 3.6, "floor", m,
      [SW("Black iron", "#2b2b2b", "#2b2b2b"), SW("Forest green", "#24473a", "#c9a043"), SW("Grey & copper", "#5c636b", "#8a5a34")],
      {"light": 7, "beauty": 2}, ["light"])
    m = [C([0.5, 0, 0.5], 0.14, 0.05, "a", n=8),
         C([0.5, 0.05, 0.5], 0.11, 0.6, "a", n=8),
         C([0.5, 0.65, 0.5], 0.1, 0.16, GLOW, n=8),
         C([0.5, 0.81, 0.5], 0.15, 0.08, "b", r2=0.05, n=8)]
    O("bollard-light", "Path bollard light", 190, ["outdoor"], "lighting", [1, 1], 0.9, "floor", m,
      [SW("Black", "#2b2b2b", "#3a3a3a"), SW("Timber & copper", "#8a6238", "#8a5a34"), SW("Stone", "#9a958c", "#4b4f55")],
      {"light": 3}, ["light"])

# ---------------------------------------------------------------- SIGNAGE
def signage():
    m = [C([0.2, 0, 0.5], 0.09, 2.2, "a", n=7), C([1.8, 0, 0.5], 0.09, 2.2, "a", n=7),
         B([0.1, 0.9, 0.45], [1.9, 1.75, 0.58], "b"),
         B([0.18, 0.98, 0.58], [1.82, 1.67, 0.6], "c"),
         C([0.75, 1.05, 0.6], 0.42, 0.03, "d", n=3, axis="z"),
         C([1.2, 1.05, 0.6], 0.32, 0.03, "d", n=3, axis="z"),
         C([0.75, 1.3, 0.62], 0.13, 0.02, SNOW, n=3, axis="z"),
         C([1.5, 1.5, 0.6], 0.09, 0.03, "#e0b040", n=8, axis="z"),
         seg(0.0, 1.75, 1.02, 2.25, 0.51, 0.06, 0.3, "a"), seg(2.0, 1.75, 0.98, 2.25, 0.51, 0.06, 0.3, "a"),
         B([0.3, 0.75, 0.5], [1.7, 0.85, 0.55], "a")]
    O("sign-village-carved", "Carved village welcome sign", 900, ["outdoor"], "signage", [2, 1], 2.35, "floor", m,
      [SW("Log & forest", "#6b4429", "#8a6238", "#2f5d46", "#a8b8c8"), SW("Painted red", "#5e3b23", "#a8332b", "#efe6d2", "#3c5f8a"),
       SW("Silver pine", "#8d8478", "#c8955a", "#5c7a8a", "#e9e4d8")], {"beauty": 4}, ["decor", "info"])
    m = [B([0.12, 0, 0.42], [0.24, 2.1, 0.54], "a"), B([1.76, 0, 0.42], [1.88, 2.1, 0.54], "a"),
         B([0.08, 0.7, 0.54], [1.92, 2.0, 0.62], "a"),
         B([0.15, 0.77, 0.62], [1.85, 1.93, 0.64], "#f2efe8"),
         C([1.0, 0.82, 0.64], 0.85, 0.01, "#dde6ee", n=3, axis="z"),
         seg(0.95, 1.6, 0.5, 0.9, 0.655, 0.05, 0.01, "#3c9a4a"),
         seg(1.0, 1.6, 0.95, 0.85, 0.657, 0.05, 0.01, "#2f6fb0"),
         seg(1.05, 1.6, 1.5, 0.9, 0.655, 0.05, 0.01, IRON),
         seg(1.1, 1.4, 1.75, 0.95, 0.655, 0.04, 0.01, "#b8332b"),
         B([0.94, 1.0, 0.65], [1.02, 1.66, 0.66], "#5c636b"),
         B([0.2, 0.8, 0.65], [0.36, 0.86, 0.66], "#3c9a4a"),
         seg(0.0, 1.95, 1.02, 2.3, 0.55, 0.06, 0.36, "b"), seg(2.0, 1.95, 0.98, 2.3, 0.55, 0.06, 0.36, "b")]
    O("trail-map-board", "Trail map board", 1100, ["outdoor", "lobby", "rental"], "signage", [2, 1], 2.4, "floor", m,
      [SW("Larch & red roof", "#a8743e", "#8e2f28"), SW("Dark timber & slate", "#5e3b23", "#4b4f55"), SW("Green frame", "#2f5d46", "#5e3b23")],
      {"beauty": 1}, ["info"])
    m = [C([0.5, 0, 0.5], 0.06, 2.3, "a", n=7),
         C([0.5, 2.3, 0.5], 0.08, 0.1, "a", r2=0, n=7),
         B([0.5, 1.95, 0.46], [1.2, 2.13, 0.54], "b"), CB(1.2, 2.04, 0.5, 0.13, 0.13, 0.08, "b", [0, 0, 45]),
         B([-0.15, 1.6, 0.46], [0.5, 1.78, 0.54], "c"), CB(-0.15, 1.69, 0.5, 0.13, 0.13, 0.08, "c", [0, 0, 45]),
         B([0.46, 1.25, 0.5], [0.54, 1.43, 1.15], "d"), CB(0.5, 1.34, 1.15, 0.08, 0.13, 0.13, "d", [45, 0, 0]),
         B([0.5, 0.9, 0.46], [1.1, 1.08, 0.54], "b"), CB(1.1, 0.99, 0.5, 0.13, 0.13, 0.08, "b", [0, 0, 45])]
    O("signpost-arrows", "Trail fingerpost", 240, ["outdoor"], "signage", [1, 1], 2.4, "floor", m,
      [SW("Trail colours", "#6b4429", "#3c9a4a", "#2f6fb0", "#2b2b2b"), SW("Weathered wood", "#7d746a", "#c8955a", "#a8743e", "#d9b07a"),
       SW("Village red", "#5e3b23", "#a8332b", "#efe6d2", "#a8332b")], {"beauty": 1}, ["info"])
    m = [C([0.5, 0, 0.5], 0.05, 3.4, "a", n=6), S([0.5, 3.45, 0.5], 0.06, "d", n=6),
         B([0.5, 3.1, 0.47], [1.05, 3.14, 0.53], "a"),
         B([0.55, 1.5, 0.49], [1.0, 3.1, 0.51], "b"),
         B([0.55, 2.5, 0.485], [1.0, 2.8, 0.515], "c"),
         seg(0.55, 1.5, 0.66, 1.25, 0.5, 0.11, 0.02, "b"), seg(1.0, 1.5, 0.89, 1.25, 0.5, 0.11, 0.02, "b"),
         C([0.775, 2.0, 0.515], 0.13, 0.01, "c", n=3, axis="z")]
    O("banner-flag-pole", "Hanging banner pole", 320, ["outdoor"], "signage", [1, 1], 3.5, "floor", m,
      [SW("Red & white", "#2b2b2b", "#a8332b", "#f2efe8", "#c9a043"), SW("Green & gold", "#2b2b2b", "#2f5d46", "#e0b040", "#c9a043"),
       SW("Blue & white", "#5e3b23", "#2f5f9a", "#f2efe8", "#c9a043")], {"beauty": 2}, ["decor"])
    m = [B([0.1, 0, 0.3], [0.2, 1.2, 0.4], "a"), B([1.8, 0, 0.3], [1.9, 1.2, 0.4], "a"),
         B([0.05, 0, 0.2], [0.25, 0.06, 0.8], "a"), B([1.75, 0, 0.2], [1.95, 0.06, 0.8], "a"),
         B([0.1, 1.1, 0.25], [1.9, 1.18, 0.45], "a"),
         B([0.1, 0.25, 0.55], [1.9, 0.32, 0.7], "a")]
    cols = ["b", "c", "d", "b", "c", "d", "b"]
    for i, x in enumerate([0.35 + k * 0.21 for k in range(7)]):
        m.append(B([x, 0.06, 0.38], [x + 0.08, 1.7, 0.4], cols[i], [-10, 0, 0]))
        if i in (0, 3, 6):
            m.append(B([x - 0.02, 0.06, 0.44], [x + 0.1, 1.55, 0.46], cols[i], [-10, 0, 0]))
    O("ski-rack-outdoor", "Outdoor ski & board rack", 420, ["outdoor", "rental", "locker"], "skiing", [2, 1], 1.8, "floor", m,
      [SW("Timber & bright skis", "#8a6238", "#b8332b", "#2f6fb0", "#e0b040"), SW("Steel & mono skis", "#5c636b", "#2b2b2b", "#f2efe8", "#8f8a80"),
       SW("Green & alpine", "#2f5d46", "#e07a2f", "#efe6d2", "#3c5f8a")], {"beauty": 1}, ["ski-rack"], outdoor=True)

for f in (tub_round, tub_stone, massage, steam_room, plunge, lap_pool, lounger, towel_shelf, diffuser, outdoor_shower,
          fireplace, fire_pit, adirondack, picnic, patio_heater, umbrella_table, hammock, porch_swing, firewood, snowman,
          ice_sculpture, sled, flower_box, awning, lantern_post, trees, shrubs_rocks, ground_things, yard_bits, structure, signage):
    f()

def dump(o):
    head = {k: v for k, v in o.items() if k not in ("swatches", "model")}
    s = "    {\n"
    items = [f'"{k}": {json.dumps(v)}' for k, v in head.items()]
    s += "      " + ", ".join(items) + ",\n"
    s += '      "swatches": ' + json.dumps(o["swatches"]) + ",\n"
    s += '      "model": [\n' + ",\n".join("        " + json.dumps(p) for p in o["model"]) + "\n      ]\n    }"
    return s

out = '{\n  "objects": [\n' + ",\n".join(dump(o) for o in OBJ) + "\n  ]\n}\n"
json.loads(out)
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "objects", "outdoor.json"), "w").write(out)
print(len(OBJ), "objects")
