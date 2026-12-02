# Generates data/objects/home.json (run: python3 tools/objects/gen_home.py). Edit here, then re-run.
import os
#!/usr/bin/env python3
"""Generator for data/objects/home.json (lodging interiors). Run: python3 gen_home.py"""
import json, math

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "objects", "home.json")
R = lambda v: round(v, 3)

def box(p, q, m, rot=None):
    d = {"s": "box", "p": [R(x) for x in p], "q": [R(x) for x in q], "m": m}
    if rot: d["rot"] = rot
    return d

def wedge(p, q, m, rot=None):
    d = box(p, q, m, rot); d["s"] = "wedge"; return d

def cyl(c, r, h, m, n=10, r2=None, axis=None):
    d = {"s": "cyl", "c": [R(x) for x in c], "r": R(r)}
    if r2 is not None: d["r2"] = R(r2)
    d["h"] = R(h); d["n"] = n
    if axis: d["axis"] = axis
    d["m"] = m
    return d

def sph(c, r, m, n=8, half=False):
    d = {"s": "sph", "c": [R(x) for x in c], "r": [R(x) for x in r] if isinstance(r, (list, tuple)) else R(r), "n": n}
    if half: d["half"] = True
    d["m"] = m
    return d

def lathe(c, pts, m, n=12):
    return {"s": "lathe", "c": [R(x) for x in c], "pts": [[R(a), R(b)] for a, b in pts], "n": n, "m": m}

def sw(name, a, b=None, c=None, d=None):
    s = {"name": name, "a": a}
    if b: s["b"] = b
    if c: s["c"] = c
    if d: s["d"] = d
    return s

OBJS = []
def obj(id, name, price, rooms, func, size, h, place, swatches, model, **kw):
    o = {"id": id, "name": name, "price": price, "rooms": rooms, "func": func, "size": size, "h": h, "place": place}
    for k in ("elev", "outdoor", "surface", "stats", "provides", "seats"):
        if k in kw: o[k] = kw[k]
    o["swatches"] = swatches
    o["model"] = model
    OBJS.append(o)

GLOW = "#ffe2a0"
FIRE = "#ff9a3c"
DARK = "#1c1712"
IRON = "#2b2b2b"
BRASS = "#c9a043"
WHITE = "#f4f4f2"
LEAF = "#3f7a3a"

def legs4(x0, z0, x1, z1, y1, m, t=0.06):
    return [box([x0, 0, z0], [x0 + t, y1, z0 + t], m), box([x1 - t, 0, z0], [x1, y1, z0 + t], m),
            box([x0, 0, z1 - t], [x0 + t, y1, z1], m), box([x1 - t, 0, z1 - t], [x1, y1, z1], m)]

# ---------------------------------------------------------------- LOBBY / LIVING SEATING
def sofa(W, seats_n):
    m = [box([0.05, 0.1, 0.15], [W - 0.05, 0.42, 0.95], "a"),
         box([0.05, 0.42, 0.1], [W - 0.05, 0.92, 0.36], "a"),
         box([0.03, 0.42, 0.12], [0.26, 0.68, 0.97], "a"),
         box([W - 0.26, 0.42, 0.12], [W - 0.03, 0.68, 0.97], "a")]
    inner = W - 0.52
    cw = inner / seats_n
    for i in range(seats_n):
        x0 = 0.26 + i * cw
        m.append(box([x0 + 0.02, 0.42, 0.36], [x0 + cw - 0.02, 0.56, 0.95], "c"))
        m.append(box([x0 + 0.04, 0.56, 0.36], [x0 + cw - 0.04, 0.84, 0.5], "c", rot=[-10, 0, 0]))
    m += [box([0.1, 0, 0.2], [0.2, 0.1, 0.3], "b"), box([W - 0.2, 0, 0.2], [W - 0.1, 0.1, 0.3], "b"),
          box([0.1, 0, 0.82], [0.2, 0.1, 0.92], "b"), box([W - 0.2, 0, 0.82], [W - 0.1, 0.1, 0.92], "b")]
    return m

obj("sofa-lodge-3", "Lodge three-seat sofa", 1150, ["lobby", "living"], "seating", [3, 1], 0.92, "floor",
    [sw("Cognac leather", "#7a4426", "#3a2414", "#94572f"), sw("Red wool", "#8e2a26", "#3a2414", "#b23b33"),
     sw("Forest wool", "#2f5440", "#3a2414", "#4a7258")],
    sofa(3, 3), stats={"comfort": 6, "beauty": 2}, provides=["seat"], seats=3)

obj("sofa-wool-2", "Plaid wool loveseat", 720, ["lobby", "living", "bedroom"], "seating", [2, 1], 0.9, "floor",
    [sw("Red plaid", "#9e2f2a", "#4e2f1b", "#c9b48a"), sw("Blue plaid", "#34507a", "#4e2f1b", "#d9cfb8"),
     sw("Oatmeal", "#cbb994", "#5e3b23", "#e6dcc4")],
    sofa(2, 2) + [box([0.03, 0.62, 0.12], [0.26, 0.64, 0.97], "c"), box([1.74, 0.62, 0.12], [1.97, 0.64, 0.97], "c")],
    stats={"comfort": 5, "beauty": 2}, provides=["seat"], seats=2)

def armchair(back_h=0.95):
    return [box([0.1, 0.1, 0.15], [0.9, 0.42, 0.92], "a"),
            box([0.1, 0.42, 0.1], [0.9, back_h, 0.32], "a"),
            box([0.06, 0.42, 0.14], [0.24, 0.68, 0.94], "a"),
            box([0.76, 0.42, 0.14], [0.94, 0.68, 0.94], "a"),
            box([0.24, 0.42, 0.32], [0.76, 0.55, 0.92], "c"),
            box([0.26, 0.55, 0.3], [0.74, back_h - 0.08, 0.42], "c", rot=[-8, 0, 0])] + legs4(0.12, 0.17, 0.88, 0.9, 0.1, "b")

obj("armchair-leather", "Leather club armchair", 540, ["lobby", "living", "bedroom"], "seating", [1, 1], 0.95, "floor",
    [sw("Saddle brown", "#6b3a22", "#2b1a10", "#7f4a2c"), sw("Oxblood", "#5a1f1c", "#2b1a10", "#6e2a24"),
     sw("Tan", "#a8743e", "#3a2414", "#bd8a52")],
    armchair() + [cyl([0.06, 0.66, 0.14], 0.09, 0.8, "a", n=8, axis="z"), cyl([0.94, 0.66, 0.14], 0.09, 0.8, "a", n=8, axis="z")],
    stats={"comfort": 5, "beauty": 1}, provides=["seat"], seats=1)

obj("armchair-wool", "Wool fireside armchair", 380, ["lobby", "living", "bedroom"], "seating", [1, 1], 0.9, "floor",
    [sw("Red check", "#a8332b", "#5e3b23", "#e9dcc4"), sw("Moss", "#5d6e3a", "#5e3b23", "#d9cfb8"),
     sw("Slate blue", "#4a5d74", "#2b2b2b", "#e6e1d6")],
    armchair(0.9) + [box([0.1, 0.86, 0.08], [0.9, 0.9, 0.34], "c")],
    stats={"comfort": 4}, provides=["seat"], seats=1)

obj("chair-wingback", "Tall wingback chair", 620, ["lobby", "living", "bedroom"], "seating", [1, 1], 1.25, "floor",
    [sw("Hunter green", "#2f5440", "#3a2414", "#c9b48a"), sw("Burgundy", "#6a2226", "#3a2414", "#d8c7a0"),
     sw("Cream linen", "#e2d8c0", "#5e3b23", "#a8332b")],
    [box([0.12, 0.12, 0.18], [0.88, 0.42, 0.9], "a"),
     box([0.12, 0.42, 0.1], [0.88, 1.22, 0.28], "a"),
     box([0.08, 0.6, 0.12], [0.2, 1.18, 0.5], "a"),
     box([0.8, 0.6, 0.12], [0.92, 1.18, 0.5], "a"),
     cyl([0.14, 0.6, 0.12], 0.07, 0.8, "a", n=8, axis="z"),
     cyl([0.86, 0.6, 0.12], 0.07, 0.8, "a", n=8, axis="z"),
     box([0.08, 0.42, 0.2], [0.2, 0.6, 0.9], "a"), box([0.8, 0.42, 0.2], [0.92, 0.6, 0.9], "a"),
     box([0.2, 0.42, 0.28], [0.8, 0.55, 0.9], "c"),
     box([0.15, 0.12, 0.9], [0.85, 0.16, 0.91], "c")] + legs4(0.14, 0.2, 0.86, 0.88, 0.12, "b", 0.07),
    stats={"comfort": 5, "beauty": 3}, provides=["seat"], seats=1)

obj("ottoman-wool", "Tufted wool ottoman", 160, ["lobby", "living", "bedroom"], "seating", [1, 1], 0.45, "floor",
    [sw("Red check", "#a8332b", "#3a2414", "#e9dcc4"), sw("Cognac leather", "#7a4426", "#2b1a10", "#94572f"),
     sw("Charcoal felt", "#4a4a4e", "#2b2b2b", "#8a8a90")],
    [box([0.2, 0.08, 0.2], [0.8, 0.38, 0.8], "a"), box([0.18, 0.36, 0.18], [0.82, 0.45, 0.82], "c"),
     sph([0.5, 0.45, 0.5], [0.04, 0.015, 0.04], "a", n=6)] + legs4(0.22, 0.22, 0.78, 0.78, 0.08, "b", 0.07),
    stats={"comfort": 2}, provides=["seat"], seats=1)

obj("chair-rocking", "Spindle rocking chair", 260, ["living", "bedroom", "lobby"], "seating", [1, 1], 1.15, "floor",
    [sw("Pine", "#c8955a", "#a8743e", "#a8332b"), sw("Walnut", "#5e3b23", "#3f2716", "#2f5d46"),
     sw("Barn red", "#9e2f2a", "#6b2420", "#e9dcc4")],
    [box([0.22, 0, 0.08], [0.28, 0.06, 0.92], "b"), box([0.72, 0, 0.08], [0.78, 0.06, 0.92], "b"),
     box([0.22, 0.03, -0.02], [0.28, 0.08, 0.18], "b", rot=[-25, 0, 0]), box([0.72, 0.03, -0.02], [0.78, 0.08, 0.18], "b", rot=[-25, 0, 0]),
     box([0.22, 0.03, 0.84], [0.28, 0.08, 1.04], "b", rot=[25, 0, 0]), box([0.72, 0.03, 0.84], [0.78, 0.08, 1.04], "b", rot=[25, 0, 0]),
     box([0.22, 0.06, 0.25], [0.28, 0.45, 0.3], "b"), box([0.72, 0.06, 0.25], [0.78, 0.45, 0.3], "b"),
     box([0.22, 0.06, 0.72], [0.28, 0.65, 0.77], "b"), box([0.72, 0.06, 0.72], [0.78, 0.65, 0.77], "b"),
     box([0.22, 0.42, 0.22], [0.78, 0.47, 0.8], "a"),
     box([0.24, 0.47, 0.22], [0.76, 0.54, 0.7], "c"),
     box([0.22, 0.45, 0.18], [0.28, 1.12, 0.24], "b", rot=[-8, 0, 0]), box([0.72, 0.45, 0.18], [0.78, 1.12, 0.24], "b", rot=[-8, 0, 0]),
     box([0.25, 1.02, 0.14], [0.75, 1.12, 0.22], "a", rot=[-8, 0, 0]),
     box([0.35, 0.5, 0.17], [0.4, 1.04, 0.21], "a", rot=[-8, 0, 0]), box([0.475, 0.5, 0.17], [0.525, 1.04, 0.21], "a", rot=[-8, 0, 0]),
     box([0.6, 0.5, 0.17], [0.65, 1.04, 0.21], "a", rot=[-8, 0, 0]),
     box([0.18, 0.65, 0.25], [0.3, 0.69, 0.82], "a"), box([0.7, 0.65, 0.25], [0.82, 0.69, 0.82], "a")],
    stats={"comfort": 4, "beauty": 1, "fun": 1}, provides=["seat"], seats=1)

# ---------------------------------------------------------------- TABLES
obj("table-coffee-log", "Split-log coffee table", 340, ["lobby", "living"], "surfaces", [2, 1], 0.45, "floor",
    [sw("Pine", "#c8955a", "#8a6238", "#6b4a2c"), sw("Walnut", "#6b4429", "#4e2f1b", "#3a2414"),
     sw("Silver birch", "#d9d2c2", "#a39a88", "#6b6153")],
    [box([0.1, 0.38, 0.18], [1.9, 0.45, 0.82], "a"),
     cyl([0.38, 0.18, 0.2], 0.17, 0.6, "b", n=8, axis="z"), cyl([1.62, 0.18, 0.2], 0.17, 0.6, "b", n=8, axis="z"),
     box([0.5, 0.12, 0.3], [1.5, 0.16, 0.7], "c"),
     box([0.1, 0.37, 0.17], [1.9, 0.39, 0.83], "c")],
    surface=0.45, stats={"beauty": 2}, provides=["table"])

obj("table-coffee-slab", "Round slab coffee table", 260, ["lobby", "living"], "surfaces", [1, 1], 0.48, "floor",
    [sw("Cedar", "#b5774a", "#6b4a2c", "#4a3020"), sw("Ash", "#d8c39e", "#8a7a60", "#5e5446"),
     sw("Ebony stain", "#3a2a1e", "#241812", "#7a5a3a")],
    [cyl([0.5, 0.4, 0.5], 0.44, 0.08, "a", n=12), cyl([0.5, 0.39, 0.5], 0.45, 0.07, "c", n=12),
     cyl([0.5, 0, 0.5], 0.2, 0.4, "b", r2=0.17, n=8), cyl([0.5, 0, 0.5], 0.27, 0.06, "b", r2=0.2, n=8)],
    surface=0.48, stats={"beauty": 2}, provides=["table"])

obj("table-end-pine", "Pine end table", 140, ["lobby", "living", "bedroom"], "surfaces", [1, 1], 0.6, "floor",
    [sw("Pine", "#c8955a", "#a8743e", "#3a2414"), sw("Walnut", "#5e3b23", "#3f2716", "#c9a043"),
     sw("Painted green", "#2f5d46", "#c8955a", "#e9dcc4")],
    [box([0.16, 0.55, 0.16], [0.84, 0.6, 0.84], "a"),
     box([0.22, 0.4, 0.22], [0.78, 0.55, 0.78], "b"),
     box([0.3, 0.42, 0.78], [0.7, 0.53, 0.8], "a"), box([0.47, 0.46, 0.8], [0.53, 0.49, 0.83], "c"),
     box([0.22, 0.12, 0.22], [0.78, 0.15, 0.78], "a")] + legs4(0.2, 0.2, 0.8, 0.8, 0.55, "b"),
    surface=0.6, stats={"beauty": 1})

obj("table-end-drum", "Iron-banded drum table", 170, ["lobby", "living", "bedroom"], "surfaces", [1, 1], 0.6, "floor",
    [sw("Oak & iron", "#a8743e", "#c8955a", IRON), sw("Red & brass", "#8e2a26", "#5e3b23", BRASS),
     sw("Grey & iron", "#6e737a", "#9a9ea4", IRON)],
    [cyl([0.5, 0, 0.5], 0.28, 0.55, "a", n=12), cyl([0.5, 0.55, 0.5], 0.32, 0.05, "b", n=12),
     cyl([0.5, 0.1, 0.5], 0.285, 0.035, "c", n=12), cyl([0.5, 0.42, 0.5], 0.285, 0.035, "c", n=12)],
    surface=0.6, stats={"beauty": 1})

# ---------------------------------------------------------------- FIRE
obj("fireplace-stone", "Great stone fireplace", 4200, ["lobby", "living", "dining"], "structure", [3, 1], 2.8, "floor",
    [sw("River stone", "#8b8780", "#5e3b23", "#4b4f55", "#a7a197"), sw("Fieldstone", "#9c8a72", "#3f2716", "#5a5048", "#b8a68a"),
     sw("Whitewashed", "#d9d4ca", "#6b4429", "#6e6e70", "#ebe7de")],
    [box([0.0, 0, 0.55], [3.0, 0.15, 1.0], "c"),
     box([0.2, 0, 0.05], [0.8, 1.5, 0.6], "a"), box([2.2, 0, 0.05], [2.8, 1.5, 0.6], "a"),
     box([0.8, 1.05, 0.05], [2.2, 1.5, 0.6], "a"),
     box([0.8, 0, 0.05], [2.2, 1.05, 0.2], DARK),
     box([0.8, 0.95, 0.2], [2.2, 1.05, 0.55], "#2a221c"),
     box([0.05, 1.5, 0.02], [2.95, 1.62, 0.75], "b"),
     box([0.6, 1.62, 0.05], [2.4, 2.8, 0.5], "a"),
     box([0.25, 0.3, 0.6], [0.55, 0.55, 0.64], "d"), box([2.45, 0.75, 0.6], [2.75, 1.0, 0.64], "d"),
     box([0.9, 2.0, 0.5], [1.3, 2.25, 0.54], "d"), box([1.7, 2.4, 0.5], [2.15, 2.62, 0.54], "d"),
     cyl([0.95, 0.24, 0.32], 0.07, 1.1, "#6b4a2c", n=8, axis="x"), cyl([1.0, 0.24, 0.48], 0.07, 1.0, "#5a3d24", n=8, axis="x"),
     cyl([1.5, 0.3, 0.4], 0.22, 0.5, FIRE, r2=0, n=7), cyl([1.5, 0.3, 0.4], 0.12, 0.38, "#ffd36b", r2=0, n=7)],
    stats={"warmth": 9, "beauty": 6}, provides=["fire", "decor"])

obj("stove-wood-iron", "Iron wood stove", 1400, ["lobby", "living", "bedroom", "bar"], "appliances", [1, 1], 2.95, "floor",
    [sw("Black iron", "#2b2b2b", "#4b4f55", "#5a5048"), sw("Enamel red", "#8e2a26", "#2b2b2b", "#5a5048"),
     sw("Forest enamel", "#2f5440", "#2b2b2b", "#6e6e70")],
    [box([0.02, 0, 0.02], [0.98, 0.04, 0.98], "c"),
     box([0.22, 0.04, 0.3], [0.28, 0.18, 0.36], "b"), box([0.72, 0.04, 0.3], [0.78, 0.18, 0.36], "b"),
     box([0.22, 0.04, 0.72], [0.28, 0.18, 0.78], "b"), box([0.72, 0.04, 0.72], [0.78, 0.18, 0.78], "b"),
     box([0.2, 0.18, 0.28], [0.8, 0.78, 0.8], "a"),
     box([0.17, 0.78, 0.25], [0.83, 0.84, 0.83], "b"),
     box([0.3, 0.3, 0.8], [0.7, 0.66, 0.82], "b"),
     box([0.36, 0.36, 0.81], [0.64, 0.6, 0.835], FIRE),
     box([0.62, 0.46, 0.82], [0.66, 0.5, 0.88], BRASS),
     cyl([0.5, 0.84, 0.48], 0.08, 2.1, "b", n=10)],
    stats={"warmth": 6, "beauty": 2}, provides=["fire"])

# ---------------------------------------------------------------- LOBBY SERVICE
obj("cart-luggage", "Brass luggage cart", 650, ["lobby"], "storage", [1, 1], 1.8, "floor",
    [sw("Brass & red", BRASS, "#8e2a26", "#5e3b23"), sw("Chrome & green", "#c9ced3", "#2f5440", "#2b2b2b"),
     sw("Black & tan", "#2b2b2b", "#a8743e", "#6b3a22")],
    [box([0.08, 0.16, 0.12], [0.92, 0.22, 0.88], "b"),
     cyl([0.08, 0.1, 0.2], 0.08, 0.06, IRON, n=10, axis="x"), cyl([0.86, 0.1, 0.2], 0.08, 0.06, IRON, n=10, axis="x"),
     cyl([0.08, 0.1, 0.8], 0.08, 0.06, IRON, n=10, axis="x"), cyl([0.86, 0.1, 0.8], 0.08, 0.06, IRON, n=10, axis="x"),
     cyl([0.12, 0.22, 0.5], 0.025, 1.5, "a", n=6), cyl([0.88, 0.22, 0.5], 0.025, 1.5, "a", n=6),
     cyl([0.1, 1.72, 0.5], 0.03, 0.8, "a", n=6, axis="x"),
     cyl([0.1, 1.3, 0.5], 0.015, 0.8, "a", n=6, axis="x"),
     box([0.2, 0.22, 0.2], [0.62, 0.72, 0.42], "c"),
     box([0.28, 0.22, 0.52], [0.78, 0.52, 0.82], "#3c5f8a"),
     box([0.3, 0.52, 0.55], [0.7, 0.8, 0.78], "#a8332b"),
     box([0.45, 0.8, 0.64], [0.55, 0.84, 0.68], IRON)],
    stats={"beauty": 1}, provides=["luggage"])

obj("stand-concierge", "Concierge info stand", 480, ["lobby"], "surfaces", [1, 1], 1.15, "floor",
    [sw("Walnut & brass", "#5e3b23", "#3f2716", BRASS), sw("Pine & red", "#c8955a", "#8a6238", "#a8332b"),
     sw("Slate & green", "#4b4f55", "#2b2b2b", "#2f5440")],
    [box([0.15, 0, 0.2], [0.85, 0.08, 0.85], "b"),
     box([0.22, 0.08, 0.28], [0.78, 1.05, 0.78], "a"),
     box([0.15, 1.05, 0.2], [0.85, 1.12, 0.86], "b"),
     box([0.3, 0.25, 0.78], [0.7, 0.9, 0.8], "b"),
     cyl([0.5, 0.68, 0.8], 0.1, 0.02, "c", n=12, axis="z"),
     box([0.485, 0.6, 0.82], [0.515, 0.72, 0.83], "#f2ede3"), box([0.485, 0.745, 0.82], [0.515, 0.775, 0.83], "#f2ede3"),
     lathe([0.7, 1.12, 0.4], [[0.06, 0], [0.06, 0.01], [0.05, 0.04], [0.02, 0.07], [0.005, 0.09]], BRASS, n=10),
     box([0.25, 1.12, 0.45], [0.5, 1.14, 0.75], "#f2ede3")],
    surface=1.12, stats={"beauty": 1}, provides=["info", "desk"])

obj("stand-umbrella-poles", "Ski-pole & umbrella stand", 110, ["lobby", "locker", "rental"], "storage", [1, 1], 1.25, "floor",
    [sw("Copper", "#b8733a", "#8a5428", "#a8332b"), sw("Galvanized", "#9aa3ab", "#6e737a", "#3c5f8a"),
     sw("Iron", "#3a3a3a", "#2b2b2b", "#2f5440")],
    [lathe([0.5, 0, 0.5], [[0.16, 0], [0.2, 0.03], [0.2, 0.5], [0.22, 0.55]], "a", n=12),
     cyl([0.5, 0.2, 0.5], 0.205, 0.04, "b", n=12),
     box([0.42, 0.3, 0.42], [0.445, 1.2, 0.445], "#c9ced3", rot=[0, 0, 7]),
     box([0.53, 0.3, 0.46], [0.555, 1.18, 0.485], "#c9ced3", rot=[6, 0, -5]),
     box([0.41, 1.1, 0.41], [0.46, 1.22, 0.46], IRON, rot=[0, 0, 7]), box([0.52, 1.08, 0.45], [0.57, 1.2, 0.5], IRON, rot=[6, 0, -5]),
     cyl([0.52, 0.3, 0.6], 0.07, 0.62, "c", r2=0.02, n=8), cyl([0.52, 0.92, 0.6], 0.012, 0.12, "#5e3b23", n=5),
     cyl([0.52, 1.02, 0.64], 0.02, 0.06, "#5e3b23", n=6, axis="z")],
    stats={"beauty": 1})

obj("coat-tree", "Antler-hook coat tree", 150, ["lobby", "bedroom", "living", "locker"], "storage", [1, 1], 1.8, "floor",
    [sw("Pine", "#c8955a", "#e8dcc0", "#a8332b"), sw("Walnut", "#5e3b23", "#e8dcc0", "#2f5440"),
     sw("Black iron", "#2b2b2b", "#8a9096", "#c9b48a")],
    [cyl([0.5, 0, 0.5], 0.25, 0.05, "a", r2=0.2, n=10), cyl([0.5, 0, 0.5], 0.04, 1.75, "a", n=8),
     sph([0.5, 1.76, 0.5], 0.06, "a", n=8),
     box([0.53, 1.45, 0.48], [0.72, 1.49, 0.52], "b", rot=[0, 0, 30]), box([0.28, 1.45, 0.48], [0.47, 1.49, 0.52], "b", rot=[0, 0, -30]),
     box([0.48, 1.45, 0.53], [0.52, 1.49, 0.72], "b", rot=[-30, 0, 0]), box([0.48, 1.45, 0.28], [0.52, 1.49, 0.47], "b", rot=[30, 0, 0]),
     box([0.6, 0.95, 0.55], [0.76, 1.45, 0.62], "c", rot=[0, 0, 8]),
     sph([0.46, 1.55, 0.36], [0.12, 0.07, 0.12], "#3c5f8a", n=8)],
    stats={"beauty": 1}, provides=["storage"])

obj("clock-grandfather", "Grandfather clock", 1350, ["lobby", "living"], "decor", [1, 1], 2.35, "floor",
    [sw("Walnut", "#5e3b23", "#2a1d14", BRASS, "#efe6d2"), sw("Cherry", "#8a3e24", "#2a1d14", BRASS, "#efe6d2"),
     sw("Painted alpine", "#2f5440", "#1f2a24", "#c8955a", "#efe6d2")],
    [box([0.24, 0, 0.36], [0.76, 0.3, 0.78], "a"),
     box([0.3, 0.3, 0.42], [0.7, 1.45, 0.74], "a"),
     box([0.37, 0.48, 0.74], [0.63, 1.32, 0.75], "b"),
     box([0.49, 0.8, 0.75], [0.51, 1.28, 0.76], "c"),
     cyl([0.5, 0.82, 0.75], 0.07, 0.015, "c", n=12, axis="z"),
     box([0.24, 1.45, 0.36], [0.76, 1.95, 0.78], "a"),
     cyl([0.5, 1.7, 0.78], 0.18, 0.012, "c", n=14, axis="z"),
     cyl([0.5, 1.7, 0.79], 0.16, 0.01, "d", n=14, axis="z"),
     box([0.49, 1.69, 0.8], [0.51, 1.82, 0.81], IRON), box([0.5, 1.69, 0.8], [0.6, 1.71, 0.81], IRON),
     cyl([0.5, 2.065, 0.38], 0.25, 0.38, "a", n=3, axis="z")],
    stats={"beauty": 5}, provides=["decor"])

def bookcase():
    m = [box([0.05, 0, 0.45], [0.12, 2.1, 0.95], "a"), box([1.88, 0, 0.45], [1.95, 2.1, 0.95], "a"),
         box([0.05, 0, 0.45], [1.95, 2.1, 0.5], "a"),
         box([0.02, 2.05, 0.42], [1.98, 2.14, 0.98], "b"), box([0.12, 0, 0.5], [1.88, 0.1, 0.95], "b")]
    shelves = [0.1, 0.6, 1.1, 1.6]
    for y in shelves[1:]:
        m.append(box([0.12, y - 0.03, 0.5], [1.88, y, 0.95], "a"))
    cols = ["#a8332b", "#2f5d46", "#3c5f8a", "#c9a043", "#e9dcc4", "#5e3b23"]
    k = 0
    for i, y in enumerate(shelves):
        x = 0.14 + (i % 2) * 0.12
        for j, (w, hh) in enumerate([(0.38, 0.38), (0.3, 0.32), (0.44, 0.36)]):
            if x + w > 1.86: break
            m.append(box([x, y, 0.55], [x + w, y + hh, 0.88], cols[k % len(cols)]))
            x += w + 0.14; k += 1
    return m

obj("bookcase-tall", "Tall lodge bookcase", 690, ["lobby", "living", "bedroom"], "storage", [2, 1], 2.14, "floor",
    [sw("Pine", "#c8955a", "#a8743e"), sw("Walnut", "#5e3b23", "#3f2716"), sw("White painted", "#ece6da", "#c8c0b0")],
    bookcase(), stats={"beauty": 3, "fun": 1}, provides=["storage", "decor"])

obj("piano-upright", "Upright parlour piano", 2600, ["lobby", "living", "bar"], "decor", [2, 1], 1.3, "floor",
    [sw("Ebony", "#1f1a17", "#2b2420", BRASS), sw("Walnut", "#5e3b23", "#3f2716", BRASS),
     sw("Painted red", "#8e2a26", "#5e1c1a", "#e9dcc4")],
    [box([0.08, 0, 0.12], [1.92, 1.3, 0.55], "a"),
     box([0.05, 1.28, 0.1], [1.95, 1.34, 0.58], "b"),
     box([0.1, 0.68, 0.55], [1.9, 0.78, 0.86], "a"),
     box([0.16, 0.78, 0.55], [1.84, 0.8, 0.82], "#f4f1e8"),
     box([0.1, 0.78, 0.55], [0.16, 0.92, 0.86], "a"), box([1.84, 0.78, 0.55], [1.9, 0.92, 0.86], "a"),
     box([0.16, 0.8, 0.55], [1.84, 0.84, 0.62], "#151210"),
     box([0.12, 0.92, 0.55], [1.88, 0.96, 0.6], "b"),
     box([0.6, 1.0, 0.55], [1.4, 1.25, 0.58], "b", rot=[-10, 0, 0]),
     cyl([0.18, 0, 0.8], 0.04, 0.68, "a", n=8), cyl([1.82, 0, 0.8], 0.04, 0.68, "a", n=8),
     box([0.8, 0.08, 0.55], [0.84, 0.1, 0.62], "c"), box([1.16, 0.08, 0.55], [1.2, 0.1, 0.62], "c")]
    + [box([0.24 + i * 0.13, 0.8, 0.62], [0.29 + i * 0.13, 0.82, 0.72], "#151210") for i in range(12)],
    stats={"beauty": 4, "fun": 5}, provides=["decor"])

# ---------------------------------------------------------------- BEDS
obj("bed-single", "Quilted single bed", 420, ["bedroom"], "seating", [1, 2], 0.95, "floor",
    [sw("Pine & red quilt", "#c8955a", "#a8332b", "#f2ede3", "#e0b85a"), sw("Walnut & green", "#5e3b23", "#2f5d46", "#efe9df", "#c9b48a"),
     sw("White & blue", "#ece6da", "#3c5f8a", "#ffffff", "#9ab7d6")],
    [box([0.05, 0, 0.03], [0.95, 0.95, 0.12], "a"),
     box([0.05, 0, 1.88], [0.95, 0.55, 1.97], "a"),
     box([0.08, 0.15, 0.12], [0.92, 0.38, 1.88], "a"),
     box([0.1, 0.38, 0.12], [0.9, 0.55, 1.86], "c"),
     box([0.08, 0.45, 0.7], [0.92, 0.6, 1.9], "b"),
     box([0.08, 0.6, 0.7], [0.92, 0.61, 0.85], "d"),
     box([0.2, 0.55, 0.18], [0.8, 0.68, 0.55], "c"),
     sph([0.5, 0.8, 0.075], [0.18, 0.08, 0.05], "a", n=8)],
    stats={"comfort": 4, "beauty": 1}, provides=["sleep"], seats=1)

def bunk_level(y, m_quilt):
    return [box([0.08, y, 0.1], [0.92, y + 0.12, 1.9], "a"),
            box([0.1, y + 0.12, 0.12], [0.9, y + 0.26, 1.88], "c"),
            box([0.08, y + 0.18, 0.7], [0.92, y + 0.3, 1.9], m_quilt),
            box([0.22, y + 0.26, 0.18], [0.78, y + 0.36, 0.5], "c")]

obj("bed-bunk", "Log bunk bed", 780, ["bedroom", "staff"], "seating", [1, 2], 1.9, "floor",
    [sw("Pine & plaid", "#c8955a", "#a8332b", "#f2ede3", "#2f5d46"), sw("Dark log", "#5e3b23", "#3c5f8a", "#efe9df", "#c9a043"),
     sw("Birch & wool", "#d9d2c2", "#5d6e3a", "#ffffff", "#9e2f2a")],
    [cyl([0.1, 0, 0.1], 0.06, 1.9, "a", n=8), cyl([0.9, 0, 0.1], 0.06, 1.9, "a", n=8),
     cyl([0.1, 0, 1.9], 0.06, 1.9, "a", n=8), cyl([0.9, 0, 1.9], 0.06, 1.9, "a", n=8),
     box([0.1, 0.5, 0.05], [0.9, 0.75, 0.1], "a"), box([0.1, 1.45, 0.05], [0.9, 1.8, 0.1], "a"),
     box([0.1, 1.55, 0.3], [0.14, 1.65, 1.3], "a")]
    + bunk_level(0.2, "b") + bunk_level(1.15, "d")
    + [box([0.9, 0, 1.3], [0.95, 1.55, 1.34], "a"), box([0.9, 0, 1.66], [0.95, 1.55, 1.7], "a")]
    + [box([0.91, y, 1.34], [0.94, y + 0.04, 1.66], "a") for y in (0.3, 0.65, 1.0, 1.35)],
    stats={"comfort": 3, "fun": 1}, provides=["sleep"], seats=2)

obj("bed-queen-log", "Log-post queen bed", 1450, ["bedroom"], "seating", [2, 3], 1.35, "floor",
    [sw("Pine & star quilt", "#c8955a", "#2f5d46", "#f2ede3", "#a8332b"), sw("Cedar & red", "#9a5a34", "#9e2f2a", "#efe6d2", "#e0b85a"),
     sw("Birch & indigo", "#d9d2c2", "#34507a", "#ffffff", "#c9b48a")],
    [cyl([0.12, 0, 0.1], 0.09, 1.35, "a", n=8), cyl([1.88, 0, 0.1], 0.09, 1.35, "a", n=8),
     cyl([0.12, 0, 2.88], 0.09, 0.8, "a", n=8), cyl([1.88, 0, 2.88], 0.09, 0.8, "a", n=8),
     cyl([0.12, 0.55, 0.1], 0.07, 1.76, "a", n=8, axis="x"), cyl([0.12, 0.85, 0.1], 0.07, 1.76, "a", n=8, axis="x"),
     cyl([0.12, 1.15, 0.1], 0.07, 1.76, "a", n=8, axis="x"),
     cyl([0.12, 0.6, 2.88], 0.07, 1.76, "a", n=8, axis="x"),
     box([0.15, 0.18, 0.15], [1.85, 0.42, 2.85], "a"),
     box([0.18, 0.42, 0.15], [1.82, 0.6, 2.8], "c"),
     box([0.14, 0.5, 1.05], [1.86, 0.66, 2.86], "b"),
     box([0.14, 0.66, 1.05], [1.86, 0.67, 1.25], "c"),
     box([0.55, 0.665, 1.8], [1.05, 0.675, 2.3], "d", rot=[0, 45, 0]), box([0.95, 0.665, 1.8], [1.45, 0.675, 2.3], "d", rot=[0, 45, 0]),
     box([0.28, 0.6, 0.22], [0.95, 0.75, 0.62], "c"), box([1.05, 0.6, 0.22], [1.72, 0.75, 0.62], "c")],
    stats={"comfort": 7, "beauty": 3}, provides=["sleep"], seats=2)

obj("crib-wood", "Wooden baby crib", 300, ["bedroom"], "seating", [2, 1], 1.0, "floor",
    [sw("Pine", "#c8955a", "#f2ede3", "#9ab7d6"), sw("White", "#ece6da", "#f6f1e6", "#e8a6a0"),
     sw("Sage", "#8aa38c", "#f2ede3", "#e0b85a")],
    [box([0.3, 0, 0.18], [0.38, 1.0, 0.86], "a"), box([1.62, 0, 0.18], [1.7, 1.0, 0.86], "a"),
     box([0.38, 0.25, 0.2], [1.62, 0.4, 0.84], "a"),
     box([0.4, 0.4, 0.22], [1.6, 0.52, 0.82], "b"),
     box([0.4, 0.5, 0.45], [1.0, 0.56, 0.8], "c"),
     box([0.38, 0.85, 0.18], [1.62, 0.9, 0.24], "a"), box([0.38, 0.85, 0.8], [1.62, 0.9, 0.86], "a")]
    + [box([0.45 + i * 0.15, 0.4, 0.81], [0.48 + i * 0.15, 0.85, 0.84], "a") for i in range(8)]
    + [box([0.45 + i * 0.15, 0.4, 0.2], [0.48 + i * 0.15, 0.85, 0.23], "a") for i in range(8)],
    stats={"comfort": 2, "beauty": 2}, provides=["sleep"], seats=1)

# ---------------------------------------------------------------- BEDROOM STORAGE
obj("nightstand-pine", "Pine nightstand", 150, ["bedroom", "living"], "surfaces", [1, 1], 0.62, "floor",
    [sw("Pine", "#c8955a", "#a8743e", IRON), sw("Walnut", "#5e3b23", "#3f2716", BRASS),
     sw("Painted blue", "#3c5f8a", "#c8955a", "#e9dcc4")],
    [box([0.18, 0.06, 0.22], [0.82, 0.57, 0.8], "a"),
     box([0.15, 0.57, 0.18], [0.85, 0.62, 0.84], "b"),
     box([0.22, 0.34, 0.8], [0.78, 0.53, 0.82], "b"), box([0.22, 0.1, 0.8], [0.78, 0.3, 0.82], "b"),
     box([0.46, 0.42, 0.82], [0.54, 0.45, 0.86], "c"), box([0.46, 0.19, 0.82], [0.54, 0.22, 0.86], "c")]
    + legs4(0.18, 0.22, 0.82, 0.8, 0.06, "b", 0.08),
    surface=0.62, stats={"beauty": 1})

obj("nightstand-shaker", "Tapered-leg nightstand", 130, ["bedroom", "living"], "surfaces", [1, 1], 0.6, "floor",
    [sw("Cherry", "#8a3e24", "#6a2e1a", "#e9dcc4"), sw("Ash", "#d8c39e", "#b8a37e", "#5e3b23"),
     sw("Moss painted", "#5d6e3a", "#c8955a", "#e9dcc4")],
    [box([0.2, 0.55, 0.2], [0.8, 0.6, 0.8], "a"),
     box([0.24, 0.4, 0.24], [0.76, 0.55, 0.76], "a"),
     box([0.27, 0.42, 0.76], [0.73, 0.53, 0.78], "b"), sph([0.5, 0.475, 0.79], 0.025, "c", n=6),
     box([0.24, 0.14, 0.24], [0.76, 0.17, 0.76], "b"),
     cyl([0.27, 0, 0.27], 0.02, 0.4, "a", r2=0.035, n=6), cyl([0.73, 0, 0.27], 0.02, 0.4, "a", r2=0.035, n=6),
     cyl([0.27, 0, 0.73], 0.02, 0.4, "a", r2=0.035, n=6), cyl([0.73, 0, 0.73], 0.02, 0.4, "a", r2=0.035, n=6)],
    surface=0.6, stats={"beauty": 1})

def drawers(x0, x1, ys, z, cols, m="b", knob="c"):
    out = []
    w = (x1 - x0) / cols
    for (y0, y1) in ys:
        for i in range(cols):
            a = x0 + i * w + 0.02; b = x0 + (i + 1) * w - 0.02
            out.append(box([a, y0, z], [b, y1, z + 0.02], m))
            mx = (a + b) / 2; my = (y0 + y1) / 2
            out.append(box([mx - 0.04, my - 0.015, z + 0.02], [mx + 0.04, my + 0.015, z + 0.05], knob))
    return out

obj("dresser-low", "Six-drawer dresser", 560, ["bedroom", "living"], "storage", [2, 1], 0.85, "floor",
    [sw("Pine", "#c8955a", "#b07e48", IRON), sw("Walnut", "#5e3b23", "#4e2f1b", BRASS),
     sw("Painted alpine", "#2f5440", "#3d6a52", "#e9dcc4")],
    [box([0.08, 0.08, 0.3], [1.92, 0.8, 0.88], "a"), box([0.05, 0.8, 0.27], [1.95, 0.85, 0.92], "a"),
     box([0.1, 0, 0.32], [0.2, 0.08, 0.42], "a"), box([1.8, 0, 0.32], [1.9, 0.08, 0.42], "a"),
     box([0.1, 0, 0.76], [0.2, 0.08, 0.86], "a"), box([1.8, 0, 0.76], [1.9, 0.08, 0.86], "a")]
    + drawers(0.1, 1.9, [(0.1, 0.32), (0.34, 0.55), (0.57, 0.78)], 0.88, 2),
    surface=0.85, stats={"beauty": 2}, provides=["storage"])

obj("dresser-tall", "Tall chest of drawers", 480, ["bedroom"], "storage", [1, 1], 1.3, "floor",
    [sw("Pine", "#c8955a", "#b07e48", IRON), sw("Cherry", "#8a3e24", "#73321d", BRASS),
     sw("White painted", "#ece6da", "#ddd5c4", "#5e3b23")],
    [box([0.1, 0.08, 0.32], [0.9, 1.25, 0.88], "a"), box([0.07, 1.25, 0.29], [0.93, 1.3, 0.92], "a"),
     box([0.08, 0, 0.3], [0.92, 0.08, 0.9], "a")]
    + drawers(0.12, 0.88, [(0.12, 0.33), (0.35, 0.56), (0.58, 0.79), (0.81, 1.0), (1.02, 1.21)], 0.88, 1),
    surface=1.3, stats={"beauty": 1}, provides=["storage"])

obj("wardrobe-carved", "Carved alpine wardrobe", 1100, ["bedroom", "staff"], "storage", [2, 1], 2.1, "floor",
    [sw("Painted alpine", "#2f5440", "#e9dcc4", "#a8332b", "#c8955a"), sw("Pine", "#c8955a", "#8a6238", "#5e3b23", "#a8743e"),
     sw("Walnut", "#5e3b23", "#c9a043", "#3f2716", "#4e2f1b")],
    [box([0.1, 0.1, 0.3], [1.9, 1.95, 0.9], "a"),
     box([0.05, 1.95, 0.25], [1.95, 2.1, 0.95], "d"),
     box([0.08, 0, 0.28], [1.92, 0.1, 0.92], "d"),
     box([0.16, 0.18, 0.9], [0.98, 1.88, 0.92], "a"), box([1.02, 0.18, 0.9], [1.84, 1.88, 0.92], "a"),
     box([0.28, 0.3, 0.92], [0.86, 0.9, 0.935], "b"), box([1.14, 0.3, 0.92], [1.72, 0.9, 0.935], "b"),
     box([0.28, 1.05, 0.92], [0.86, 1.76, 0.935], "b"), box([1.14, 1.05, 0.92], [1.72, 1.76, 0.935], "b"),
     box([0.47, 1.31, 0.93], [0.67, 1.51, 0.95], "c", rot=[0, 0, 45]), box([1.33, 1.31, 0.93], [1.53, 1.51, 0.95], "c", rot=[0, 0, 45]),
     box([0.9, 0.95, 0.92], [0.94, 1.15, 0.97], "c"), box([1.06, 0.95, 0.92], [1.1, 1.15, 0.97], "c")],
    stats={"beauty": 3}, provides=["wardrobe", "storage"])

obj("desk-vanity", "Vanity writing desk", 520, ["bedroom"], "surfaces", [2, 1], 1.6, "floor",
    [sw("Cherry", "#8a3e24", "#6a2e1a", BRASS, "#cfdde4"), sw("White painted", "#ece6da", "#c8c0b0", "#b8733a", "#cfdde4"),
     sw("Walnut", "#5e3b23", "#3f2716", BRASS, "#cfdde4")],
    [box([0.1, 0.72, 0.25], [1.9, 0.77, 0.9], "a"),
     box([0.15, 0.58, 0.28], [1.85, 0.72, 0.86], "a"),
     box([0.25, 0.6, 0.86], [0.85, 0.7, 0.88], "b"), box([1.15, 0.6, 0.85], [1.75, 0.7, 0.88], "b"),
     box([0.52, 0.64, 0.88], [0.58, 0.66, 0.91], "c"), box([1.42, 0.64, 0.88], [1.48, 0.66, 0.91], "c"),
     cyl([0.18, 0, 0.32], 0.03, 0.58, "a", r2=0.04, n=6), cyl([1.82, 0, 0.32], 0.03, 0.58, "a", r2=0.04, n=6),
     cyl([0.18, 0, 0.82], 0.03, 0.58, "a", r2=0.04, n=6), cyl([1.82, 0, 0.82], 0.03, 0.58, "a", r2=0.04, n=6),
     box([0.6, 0.77, 0.28], [0.68, 1.4, 0.34], "a"), box([1.32, 0.77, 0.28], [1.4, 1.4, 0.34], "a"),
     sph([1.0, 1.15, 0.3], [0.34, 0.4, 0.04], "a", n=12),
     sph([1.0, 1.15, 0.315], [0.29, 0.35, 0.04], "d", n=12)],
    surface=0.77, stats={"beauty": 3}, provides=["desk"])

obj("chest-cedar", "Cedar blanket chest", 360, ["bedroom", "living"], "storage", [2, 1], 0.55, "floor",
    [sw("Cedar", "#b5774a", "#9a5f36", IRON), sw("Painted red", "#8e2a26", "#6a201c", "#c9a043"),
     sw("Dark oak", "#4e3320", "#3a2616", "#9aa3ab")],
    [box([0.15, 0.08, 0.25], [1.85, 0.47, 0.82], "a"),
     box([0.12, 0.47, 0.22], [1.88, 0.55, 0.85], "b"),
     box([0.4, 0.08, 0.82], [0.46, 0.55, 0.86], "c"), box([1.54, 0.08, 0.82], [1.6, 0.55, 0.86], "c"),
     box([0.94, 0.34, 0.82], [1.06, 0.46, 0.85], "c"),
     sph([0.22, 0.04, 0.32], 0.06, "b", n=6), sph([1.78, 0.04, 0.32], 0.06, "b", n=6),
     sph([0.22, 0.04, 0.75], 0.06, "b", n=6), sph([1.78, 0.04, 0.75], 0.06, "b", n=6),
     box([0.6, 0.18, 0.82], [1.4, 0.3, 0.83], "b")],
    surface=0.55, stats={"beauty": 2}, provides=["storage"])

# ---------------------------------------------------------------- TV
obj("cabinet-tv", "Timber media cabinet", 450, ["living", "bedroom", "lobby", "staff"], "surfaces", [2, 1], 0.6, "floor",
    [sw("Pine", "#c8955a", "#a8743e", IRON), sw("Walnut", "#5e3b23", "#3f2716", BRASS),
     sw("Grey wash", "#9a948a", "#7a746a", IRON)],
    [box([0.08, 0.08, 0.3], [1.92, 0.55, 0.85], "a"), box([0.05, 0.55, 0.27], [1.95, 0.6, 0.88], "b"),
     box([0.12, 0.12, 0.85], [0.68, 0.5, 0.87], "b"), box([1.32, 0.12, 0.85], [1.88, 0.5, 0.87], "b"),
     box([0.7, 0.12, 0.84], [1.3, 0.5, 0.855], "#2a221c"),
     box([0.7, 0.3, 0.84], [1.3, 0.32, 0.86], "a"),
     box([0.6, 0.28, 0.87], [0.64, 0.36, 0.9], "c"), box([1.36, 0.28, 0.87], [1.4, 0.36, 0.9], "c"),
     box([0.1, 0, 0.32], [0.2, 0.08, 0.84], "b"), box([1.8, 0, 0.32], [1.9, 0.08, 0.84], "b")],
    surface=0.6, stats={"beauty": 1}, provides=["storage"])

obj("tv-flat", "Flat-screen TV", 900, ["living", "bedroom", "lobby", "bar", "staff"], "electronics", [1, 1], 0.68, "counter",
    [sw("Black", "#1d1d1f", "#2b2b2b", "#1c2a3a"), sw("Silver", "#9aa3ab", "#6e737a", "#1c2a3a"),
     sw("Wood frame", "#5e3b23", "#3f2716", "#1c2a3a")],
    [box([0.3, 0, 0.35], [0.7, 0.02, 0.6], "b"), box([0.47, 0.02, 0.45], [0.53, 0.12, 0.5], "b"),
     box([0.03, 0.1, 0.42], [0.97, 0.66, 0.48], "a"),
     box([0.06, 0.13, 0.48], [0.94, 0.63, 0.485], "c"),
     box([0.06, 0.4, 0.485], [0.5, 0.63, 0.487], "#2a4a6a", rot=[0, 0, 0])],
    stats={"fun": 4}, provides=["tv"])

obj("tv-retro", "Wood-cabinet retro TV", 380, ["living", "bedroom", "staff", "bar"], "electronics", [1, 1], 0.7, "counter",
    [sw("Teak", "#8a5a34", "#e9dcc4", "#33404a"), sw("Avocado", "#7a8a3a", "#e9dcc4", "#33404a"),
     sw("Cream", "#e6dcc4", "#8a5a34", "#33404a")],
    [box([0.18, 0, 0.25], [0.82, 0.48, 0.8], "a"),
     box([0.24, 0.08, 0.8], [0.64, 0.4, 0.82], "c"),
     box([0.66, 0.08, 0.8], [0.78, 0.4, 0.81], "b"),
     cyl([0.72, 0.3, 0.81], 0.035, 0.03, IRON, n=8, axis="z"), cyl([0.72, 0.18, 0.81], 0.035, 0.03, IRON, n=8, axis="z"),
     sph([0.5, 0.48, 0.5], [0.07, 0.04, 0.07], IRON, n=8, half=True),
     box([0.39, 0.5, 0.49], [0.41, 0.72, 0.51], "#9aa3ab", rot=[0, 0, 30]), box([0.59, 0.5, 0.49], [0.61, 0.72, 0.51], "#9aa3ab", rot=[0, 0, -30])],
    stats={"fun": 3, "beauty": 1}, provides=["tv"])

# ---------------------------------------------------------------- LIGHTING
obj("lamp-floor-tripod", "Tripod floor lamp", 210, ["living", "lobby", "bedroom"], "lighting", [1, 1], 1.75, "floor",
    [sw("Oak & linen", "#a8743e", "#efe3c4", BRASS), sw("Black & plaid", "#2b2b2b", "#a8332b", "#9aa3ab"),
     sw("Birch & sage", "#d9d2c2", "#a8bfa0", BRASS)],
    [box([0.47, 0, 0.47], [0.53, 1.3, 0.53], "a", rot=[0, 0, 12]), box([0.47, 0, 0.47], [0.53, 1.3, 0.53], "a", rot=[0, 0, -12]),
     box([0.47, 0, 0.47], [0.53, 1.3, 0.53], "a", rot=[-12, 0, 0]),
     cyl([0.5, 1.25, 0.5], 0.03, 0.15, "c", n=6),
     sph([0.5, 1.4, 0.5], 0.06, GLOW, n=8),
     lathe([0.5, 1.3, 0.5], [[0.28, 0], [0.2, 0.42]], "b", n=12)],
    stats={"light": 4, "beauty": 1}, provides=["light"])

obj("lamp-floor-reading", "Iron reading lamp", 170, ["living", "bedroom", "lobby"], "lighting", [1, 1], 1.6, "floor",
    [sw("Black iron", "#2b2b2b", "#efe3c4"), sw("Brass", BRASS, "#e6dcc4"), sw("Rust red", "#8e3a24", "#efe3c4")],
    [lathe([0.5, 0, 0.5], [[0.18, 0], [0.18, 0.03], [0.06, 0.06], [0.025, 0.1]], "a", n=12),
     cyl([0.5, 0.08, 0.5], 0.018, 1.25, "a", n=6),
     lathe([0.5, 0.4, 0.5], [[0.06, 0], [0.04, 0.12], [0.06, 0.2]], "a", n=10),
     cyl([0.5, 1.28, 0.5], 0.04, 0.06, "a", n=8),
     sph([0.5, 1.34, 0.5], 0.05, GLOW, n=8),
     lathe([0.5, 1.28, 0.5], [[0.22, 0], [0.12, 0.3]], "b", n=10)],
    stats={"light": 4}, provides=["light"])

obj("sconce-lantern", "Iron lantern sconce", 120, ["lobby", "living", "bedroom", "bathroom", "dining", "bar"], "lighting", [1, 1], 0.5, "wall",
    [sw("Black iron", "#2b2b2b", GLOW), sw("Brass", BRASS, GLOW), sw("Copper", "#b8733a", "#ffd9a0")],
    [box([0.42, 0.05, 0], [0.58, 0.35, 0.03], "a"),
     box([0.48, 0.18, 0.03], [0.52, 0.22, 0.2], "a"),
     box([0.4, 0.04, 0.12], [0.6, 0.07, 0.32], "a"),
     box([0.42, 0.07, 0.14], [0.58, 0.32, 0.3], "b"),
     box([0.4, 0.07, 0.12], [0.42, 0.32, 0.14], "a"), box([0.58, 0.07, 0.12], [0.6, 0.32, 0.14], "a"),
     box([0.4, 0.07, 0.3], [0.42, 0.32, 0.32], "a"), box([0.58, 0.07, 0.3], [0.6, 0.32, 0.32], "a"),
     cyl([0.5, 0.32, 0.22], 0.15, 0.12, "a", r2=0.02, n=4),
     cyl([0.5, 0.44, 0.22], 0.02, 0.05, "a", n=6)],
    elev=1.6, stats={"light": 3, "beauty": 1}, provides=["light"])

obj("pendant-dome", "Enamel dome pendant", 160, ["lobby", "living", "bedroom", "dining", "bar", "kitchen"], "lighting", [1, 1], 1.0, "ceiling",
    [sw("Forest enamel", "#2f5440", "#f2ede3", IRON), sw("Red enamel", "#a8332b", "#f2ede3", IRON),
     sw("Copper", "#b8733a", "#e0b070", IRON)],
    [cyl([0.5, 0.97, 0.5], 0.07, 0.03, "c", n=8),
     cyl([0.5, 0.3, 0.5], 0.008, 0.68, "c", n=4),
     lathe([0.5, 0.02, 0.5], [[0.26, 0], [0.25, 0.04], [0.16, 0.18], [0.05, 0.28], [0.03, 0.3]], "a", n=12),
     cyl([0.5, 0.012, 0.5], 0.25, 0.01, "b", n=12),
     sph([0.5, 0.06, 0.5], 0.06, GLOW, n=8)],
    stats={"light": 5}, provides=["light"])

obj("pendant-lantern", "Hanging cabin lantern", 190, ["lobby", "living", "bedroom", "dining", "bar"], "lighting", [1, 1], 1.1, "ceiling",
    [sw("Black iron", "#2b2b2b", GLOW), sw("Brass", BRASS, GLOW), sw("Verdigris", "#5a8a7a", "#ffe9b8")],
    [cyl([0.5, 1.07, 0.5], 0.06, 0.03, "a", n=8),
     box([0.49, 0.55, 0.49], [0.51, 1.07, 0.51], "a"),
     sph([0.5, 0.55, 0.5], [0.04, 0.03, 0.04], "a", n=6),
     cyl([0.5, 0.0, 0.5], 0.12, 0.04, "a", n=6),
     cyl([0.5, 0.04, 0.5], 0.1, 0.3, "b", n=6),
     cyl([0.5, 0.34, 0.5], 0.15, 0.16, "a", r2=0.02, n=6)]
    + [box([0.5 + 0.1 * math.cos(math.radians(a)) - 0.012, 0.04, 0.5 + 0.1 * math.sin(math.radians(a)) - 0.012],
           [0.5 + 0.1 * math.cos(math.radians(a)) + 0.012, 0.34, 0.5 + 0.1 * math.sin(math.radians(a)) + 0.012], "a")
       for a in (0, 60, 120, 180, 240, 300)],
    stats={"light": 4, "beauty": 2}, provides=["light"])

def wagon_wheel():
    cx, cz = 1.0, 1.0
    y = 0.3
    m = [cyl([cx, y - 0.02, cz], 0.13, 0.13, "b", n=10)]
    for i in range(12):
        a = i * 30
        x = cx + 0.83 * math.cos(math.radians(a)); z = cz - 0.83 * math.sin(math.radians(a))
        m.append(box([x - 0.06, y, z - 0.23], [x + 0.06, y + 0.09, z + 0.23], "a", rot=[0, a, 0]))
    for ang in (0, 45, 90, 135):
        m.append(box([cx - 0.8, y + 0.02, cz - 0.025], [cx + 0.8, y + 0.07, cz + 0.025], "a", rot=[0, ang, 0]))
    m.append(cyl([cx, y + 0.11, cz], 0.012, 1.3 - y - 0.11, "c", n=4))
    m.append(cyl([cx, 1.26, cz], 0.1, 0.04, "c", n=8))
    for i in range(8):
        a = math.radians(i * 45 + 22.5)
        x = cx + 0.83 * math.cos(a); z = cz + 0.83 * math.sin(a)
        m.append(cyl([x, y + 0.09, z], 0.035, 0.12, "#efe6d2", n=6))
        m.append(sph([x, y + 0.24, z], [0.03, 0.05, 0.03], GLOW, n=6))
    return m

obj("chandelier-wagon-wheel", "Wagon-wheel chandelier", 940, ["lobby", "dining", "bar", "living"], "lighting", [2, 2], 1.3, "ceiling",
    [sw("Weathered oak", "#8a6238", "#2b2b2b", "#2b2b2b"), sw("Dark walnut", "#4e2f1b", BRASS, "#3a2a1a"),
     sw("Red painted", "#8e2a26", "#2b2b2b", "#2b2b2b")],
    wagon_wheel(), stats={"light": 8, "beauty": 4}, provides=["light", "decor"])

# ---------------------------------------------------------------- RUGS
obj("rug-braided-round", "Braided round rug", 220, ["living", "bedroom", "lobby"], "decor", [2, 2], 0.03, "rug",
    [sw("Hearth", "#8e2a26", "#c9a043", "#2f5440", "#e6dcc4"), sw("Denim", "#34507a", "#d9cfb8", "#6e737a", "#9ab7d6"),
     sw("Earth", "#6b4a2c", "#c8955a", "#5d6e3a", "#e6dcc4")],
    [cyl([1, 0, 1], 0.95, 0.012, "a", n=16), cyl([1, 0, 1], 0.78, 0.016, "b", n=16), cyl([1, 0, 1], 0.6, 0.02, "c", n=16),
     cyl([1, 0, 1], 0.42, 0.024, "d", n=16), cyl([1, 0, 1], 0.22, 0.028, "a", n=14)],
    outdoor=False, stats={"beauty": 2, "comfort": 1}, provides=["decor"])

def plaid():
    m = [box([0.1, 0, 0.1], [2.9, 0.01, 1.9], "a")]
    for x in (0.55, 1.35, 2.15):
        m.append(box([x, 0.0, 0.1], [x + 0.3, 0.015, 1.9], "b"))
    for z in (0.45, 1.25):
        m.append(box([0.1, 0.0, z], [2.9, 0.015, z + 0.3], "b"))
    for x in (0.65, 1.45, 2.25):
        for z in (0.55, 1.35):
            m.append(box([x, 0.0, z], [x + 0.1, 0.02, z + 0.1], "c"))
    m.append(box([0.1, 0, 0.1], [2.9, 0.012, 0.16], "c")); m.append(box([0.1, 0, 1.84], [2.9, 0.012, 1.9], "c"))
    return m

obj("rug-plaid", "Buffalo plaid area rug", 340, ["living", "bedroom", "lobby"], "decor", [3, 2], 0.03, "rug",
    [sw("Red & black", "#a8332b", "#2b2b2b", "#5a1f1c"), sw("Green & cream", "#2f5440", "#e6dcc4", "#1f3a2c"),
     sw("Blue & grey", "#34507a", "#9aa3ab", "#1e2b48")],
    plaid(), stats={"beauty": 2, "comfort": 1}, provides=["decor"])

obj("rug-bear", "Faux bear-pelt rug", 280, ["living", "lobby", "bedroom"], "decor", [2, 2], 0.05, "rug",
    [sw("Brown", "#5a3d26", "#3e2a1a", "#1d1410"), sw("Black", "#2a2622", "#1a1715", "#0f0d0c"),
     sw("Polar cream", "#e8e0cf", "#cfc4ae", "#2b2b2b")],
    [sph([1.0, 0, 0.95], [0.5, 0.02, 0.62], "a", n=10, half=True),
     box([0.35, 0, 0.42], [0.75, 0.015, 0.62], "a", rot=[0, -35, 0]), box([1.25, 0, 0.42], [1.65, 0.015, 0.62], "a", rot=[0, 35, 0]),
     box([0.35, 0, 1.2], [0.75, 0.015, 1.4], "a", rot=[0, 35, 0]), box([1.25, 0, 1.2], [1.65, 0.015, 1.4], "a", rot=[0, -35, 0]),
     sph([1.0, 0, 1.62], [0.22, 0.045, 0.24], "b", n=10, half=True),
     sph([1.0, 0, 1.84], [0.08, 0.04, 0.08], "b", n=8, half=True),
     sph([1.0, 0.03, 1.9], 0.025, "c", n=6),
     sph([0.84, 0, 1.5], 0.07, "b", n=6, half=True), sph([1.16, 0, 1.5], 0.07, "b", n=6, half=True),
     sph([1.0, 0, 0.3], [0.06, 0.02, 0.08], "b", n=6, half=True)],
    stats={"beauty": 3, "comfort": 1, "warmth": 1}, provides=["decor"])

obj("rug-runner", "Woven hall runner", 150, ["lobby", "living", "bedroom", "dining"], "decor", [1, 3], 0.02, "rug",
    [sw("Kilim red", "#8e2a26", "#e6dcc4", "#2f5440"), sw("Navy", "#1e2b48", "#d9cfb8", "#a8332b"),
     sw("Sage", "#8aa38c", "#efe6d2", "#6b4a2c")],
    [box([0.15, 0, 0.1], [0.85, 0.01, 2.9], "a"),
     box([0.2, 0, 0.15], [0.8, 0.013, 2.85], "b"),
     box([0.25, 0, 0.2], [0.75, 0.015, 2.8], "a")]
    + [box([0.38, 0, 0.35 + i * 0.6], [0.62, 0.02, 0.59 + i * 0.6], "c", rot=[0, 45, 0]) for i in range(4)]
    + [box([0.42, 0, 2.6], [0.58, 0.02, 2.76], "c", rot=[0, 45, 0])],
    stats={"beauty": 1}, provides=["decor"])

# ---------------------------------------------------------------- WALL DECOR
obj("mirror-oval", "Oval wall mirror", 190, ["bedroom", "bathroom", "lobby", "living"], "decor", [1, 1], 0.9, "wall",
    [sw("Gilt", BRASS, "#cfdde4"), sw("Pine", "#c8955a", "#cfdde4"), sw("Black", "#2b2b2b", "#cfdde4")],
    [sph([0.5, 0.45, 0.0], [0.33, 0.44, 0.05], "a", n=14),
     sph([0.5, 0.45, 0.012], [0.28, 0.39, 0.05], "b", n=14)],
    elev=1.2, stats={"beauty": 2}, provides=["decor"])

obj("mirror-bath-rect", "Framed bathroom mirror", 140, ["bathroom", "bedroom", "locker"], "decor", [1, 1], 0.8, "wall",
    [sw("Pine", "#c8955a", "#cfdde4"), sw("White", "#ece6da", "#cfdde4"), sw("Iron", "#3a3a3a", "#cfdde4")],
    [box([0.15, 0, 0], [0.85, 0.8, 0.04], "a"), box([0.21, 0.06, 0.04], [0.79, 0.74, 0.045], "b"),
     box([0.12, 0.74, 0], [0.88, 0.8, 0.06], "a")],
    elev=1.3, stats={"beauty": 1}, provides=["decor"])

obj("poster-ski-vintage", "Vintage-style ski poster", 160, ["lobby", "living", "bedroom", "bar", "rental", "dining"], "decor", [1, 1], 0.95, "wall",
    [sw("Sunny day", "#3a2414", "#6fa8d6", "#f4f6f8", "#e8b33c"), sw("Sunset", "#2b2b2b", "#e07a5a", "#f6efe6", "#2f5440"),
     sw("Teal", "#5e3b23", "#3f8a8a", "#f4f6f8", "#a8332b")],
    [box([0.15, 0, 0], [0.85, 0.95, 0.03], "a"),
     box([0.19, 0.04, 0.03], [0.81, 0.91, 0.035], "b"),
     cyl([0.64, 0.72, 0.035], 0.09, 0.006, "d", n=12, axis="z"),
     cyl([0.38, 0.45, 0.037], 0.3, 0.006, "c", n=3, axis="z"),
     cyl([0.66, 0.4, 0.039], 0.24, 0.006, "c", n=3, axis="z"),
     box([0.19, 0.18, 0.041], [0.81, 0.36, 0.045], "c"),
     box([0.19, 0.04, 0.041], [0.81, 0.17, 0.046], "d"),
     box([0.5, 0.33, 0.047], [0.53, 0.47, 0.05], "#a8332b", rot=[0, 0, -25]),
     sph([0.555, 0.49, 0.05], 0.025, "#2b2b2b", n=6),
     box([0.38, 0.29, 0.047], [0.62, 0.305, 0.05], "#2b2b2b", rot=[0, 0, -12])],
    elev=1.2, stats={"beauty": 3, "fun": 1}, provides=["decor"])

obj("art-cabin-night", "Cabin-at-night print", 130, ["bedroom", "living", "lobby", "dining"], "decor", [1, 1], 0.6, "wall",
    [sw("Night", "#5e3b23", "#1e2b48", "#f4f6f8", GLOW), sw("Dusk", "#2b2b2b", "#6a4a7a", "#efe6d2", "#ffd08a"),
     sw("Winter day", "#c8955a", "#8fb8d8", "#ffffff", "#e8b33c")],
    [box([0.1, 0, 0], [0.9, 0.6, 0.04], "a"),
     box([0.14, 0.04, 0.04], [0.86, 0.56, 0.045], "b"),
     box([0.14, 0.04, 0.045], [0.86, 0.17, 0.05], "c"),
     box([0.35, 0.17, 0.045], [0.6, 0.32, 0.052], "#6b4429"),
     cyl([0.475, 0.37, 0.045], 0.17, 0.01, "#4a2e1c", n=3, axis="z"),
     box([0.43, 0.21, 0.052], [0.5, 0.27, 0.056], "d"),
     cyl([0.73, 0.17, 0.045], 0.08, 0.01, "#2f5440", n=3, axis="z"), cyl([0.73, 0.25, 0.046], 0.06, 0.01, "#2f5440", n=3, axis="z"),
     sph([0.25, 0.48, 0.047], 0.012, "c", n=4), sph([0.7, 0.5, 0.047], 0.012, "c", n=4), sph([0.36, 0.44, 0.047], 0.01, "c", n=4),
     sph([0.78, 0.44, 0.047], 0.03, "c", n=6)],
    elev=1.4, stats={"beauty": 2}, provides=["decor"])

obj("mount-antlers", "Antler wall mount", 260, ["lobby", "living", "bar", "dining"], "decor", [1, 1], 0.75, "wall",
    [sw("Bone on walnut", "#e8dcc0", "#5e3b23"), sw("Bone on pine", "#efe6d2", "#c8955a"), sw("Dark antler", "#8a6e50", "#3a2414")],
    [cyl([0.5, 0.17, 0], 0.2, 0.04, "b", n=8, axis="z"),
     sph([0.5, 0.17, 0.05], [0.07, 0.09, 0.05], "a", n=8),
     box([0.12, 0.24, 0.04], [0.5, 0.31, 0.09], "a", rot=[0, 0, -25]), box([0.5, 0.24, 0.04], [0.88, 0.31, 0.09], "a", rot=[0, 0, 25]),
     box([0.09, 0.32, 0.04], [0.16, 0.72, 0.09], "a", rot=[0, 0, 10]), box([0.84, 0.32, 0.04], [0.91, 0.72, 0.09], "a", rot=[0, 0, -10]),
     box([0.2, 0.38, 0.04], [0.24, 0.58, 0.08], "a", rot=[0, 0, -20]), box([0.76, 0.38, 0.04], [0.8, 0.58, 0.08], "a", rot=[0, 0, 20]),
     box([0.04, 0.45, 0.04], [0.1, 0.62, 0.08], "a", rot=[0, 0, 30]), box([0.9, 0.45, 0.04], [0.96, 0.62, 0.08], "a", rot=[0, 0, -30])],
    elev=1.8, stats={"beauty": 3}, provides=["decor"])

obj("clock-cuckoo", "Carved cuckoo clock", 210, ["living", "lobby", "bedroom", "dining"], "decor", [1, 1], 0.85, "wall",
    [sw("Walnut", "#5e3b23", "#3a2414", "#efe6d2", "#2f5440"), sw("Pine", "#c8955a", "#8a6238", "#efe6d2", "#a8332b"),
     sw("Painted red", "#8e2a26", "#2b2b2b", "#efe6d2", "#c9a043")],
    [box([0.32, 0.35, 0], [0.68, 0.7, 0.16], "a"),
     box([0.24, 0.66, -0.01], [0.52, 0.7, 0.2], "b", rot=[0, 0, 35]), box([0.48, 0.66, -0.01], [0.76, 0.7, 0.2], "b", rot=[0, 0, -35]),
     cyl([0.5, 0.48, 0.16], 0.09, 0.01, "c", n=12, axis="z"),
     box([0.495, 0.48, 0.17], [0.505, 0.55, 0.175], IRON), box([0.5, 0.475, 0.17], [0.56, 0.485, 0.175], IRON),
     box([0.46, 0.6, 0.16], [0.54, 0.66, 0.17], "#1c1712"),
     box([0.3, 0.33, 0], [0.7, 0.36, 0.18], "b"),
     box([0.34, 0.4, 0.16], [0.4, 0.44, 0.19], "d", rot=[0, 0, 45]), box([0.6, 0.4, 0.16], [0.66, 0.44, 0.19], "d", rot=[0, 0, 45]),
     box([0.495, 0.12, 0.05], [0.505, 0.33, 0.06], BRASS), cyl([0.5, 0.12, 0.05], 0.035, 0.01, "c", n=8, axis="z"),
     cyl([0.42, 0.06, 0.07], 0.025, 0.12, "b", r2=0.015, n=6), cyl([0.58, 0.02, 0.07], 0.025, 0.12, "b", r2=0.015, n=6),
     box([0.415, 0.18, 0.065], [0.425, 0.33, 0.075], IRON), box([0.575, 0.14, 0.065], [0.585, 0.33, 0.075], IRON)],
    elev=1.55, stats={"beauty": 3, "fun": 1}, provides=["decor"])

obj("rack-towel-wall", "Wall towel bar", 70, ["bathroom", "spa", "locker"], "plumbing", [1, 1], 0.55, "wall",
    [sw("Iron & white", "#2b2b2b", "#f2ede3", "#a8332b"), sw("Brass & sage", BRASS, "#a8bfa0", "#efe6d2"),
     sw("Chrome & navy", "#c9ced3", "#34507a", "#efe6d2")],
    [box([0.12, 0.46, 0], [0.18, 0.54, 0.02], "a"), box([0.82, 0.46, 0], [0.88, 0.54, 0.02], "a"),
     box([0.14, 0.49, 0.02], [0.16, 0.51, 0.1], "a"), box([0.84, 0.49, 0.02], [0.86, 0.51, 0.1], "a"),
     cyl([0.14, 0.5, 0.1], 0.015, 0.72, "a", n=6, axis="x"),
     box([0.22, 0.05, 0.08], [0.6, 0.52, 0.1], "b"), box([0.22, 0.12, 0.1], [0.6, 0.52, 0.12], "b"),
     box([0.22, 0.12, 0.12], [0.6, 0.16, 0.125], "c"),
     box([0.64, 0.2, 0.085], [0.8, 0.52, 0.11], "c")],
    elev=1.0, stats={"hygiene": 1, "beauty": 1})

# ---------------------------------------------------------------- PLANTS / SMALL DECOR
def pot(cx, cz, r, h, m, y0=0.0):
    return lathe([cx, y0, cz], [[r * 0.7, 0], [r, h * 0.85], [r * 1.08, h * 0.88], [r * 1.08, h], [r * 0.95, h]], m, n=10)

obj("plant-fern", "Potted fern", 75, ["lobby", "living", "bedroom", "bathroom", "dining"], "decor", [1, 1], 0.95, "floor",
    [sw("Terracotta", "#b8653a", LEAF, "#2f5a30", "#4e3320"), sw("Glazed blue", "#34507a", LEAF, "#2f5a30", "#4e3320"),
     sw("Cream crock", "#e6dcc4", "#5a8a3a", "#3f6a2c", "#4e3320")],
    [pot(0.5, 0.5, 0.2, 0.4, "a"), cyl([0.5, 0.36, 0.5], 0.2, 0.02, "d", n=10),
     sph([0.5, 0.38, 0.5], [0.26, 0.22, 0.26], "c", n=8, half=True)]
    + [box([0.47, 0.38, 0.5], [0.53, 0.42, 0.9], "b", rot=[-30, ang, 0]) for ang in ()]
    + [sph([0.5 + 0.2 * math.cos(math.radians(a)), 0.55, 0.5 + 0.2 * math.sin(math.radians(a))], [0.16, 0.08, 0.16], "b", n=7)
       for a in (0, 72, 144, 216, 288)]
    + [sph([0.5, 0.72, 0.5], [0.16, 0.2, 0.16], "b", n=7)],
    stats={"beauty": 2}, provides=["decor"])

obj("plant-fiddle-leaf", "Fiddle-leaf fig", 140, ["lobby", "living", "bedroom"], "decor", [1, 1], 1.9, "floor",
    [sw("Clay", "#b8653a", "#4a7a34", "#5e3b23"), sw("Basket", "#c9a870", "#4a7a34", "#5e3b23"),
     sw("Charcoal", "#3a3a3a", "#3f6e30", "#5e3b23")],
    [pot(0.5, 0.5, 0.22, 0.5, "a"), cyl([0.5, 0.45, 0.5], 0.21, 0.02, "#3a2a1c", n=10),
     cyl([0.5, 0.45, 0.5], 0.03, 1.0, "c", n=6),
     sph([0.5, 1.55, 0.5], [0.3, 0.3, 0.3], "b", n=8),
     sph([0.32, 1.25, 0.55], [0.18, 0.15, 0.2], "b", n=7),
     sph([0.7, 1.15, 0.45], [0.18, 0.14, 0.18], "b", n=7),
     sph([0.55, 1.8, 0.6], [0.16, 0.12, 0.16], "b", n=7),
     sph([0.5, 0.95, 0.62], [0.14, 0.12, 0.14], "b", n=7)],
    stats={"beauty": 3}, provides=["decor"])

obj("plant-cactus", "Little potted cactus", 35, ["bedroom", "living", "lobby", "bathroom", "retail", "staff"], "decor", [1, 1], 0.35, "counter",
    [sw("Terracotta", "#b8653a", "#4f8a4a", "#e8a6c0"), sw("White pot", "#efe9df", "#4f8a4a", "#e8c84a"),
     sw("Blue pot", "#34507a", "#5f9a5a", "#e07a5a")],
    [pot(0.5, 0.5, 0.08, 0.12, "a"),
     cyl([0.5, 0.1, 0.5], 0.05, 0.16, "b", n=8), sph([0.5, 0.26, 0.5], 0.05, "b", n=8),
     cyl([0.555, 0.15, 0.5], 0.025, 0.05, "b", n=6, axis="x"), cyl([0.6, 0.15, 0.5], 0.025, 0.08, "b", n=6),
     sph([0.6, 0.23, 0.5], 0.025, "b", n=6), sph([0.5, 0.31, 0.5], 0.025, "c", n=6)],
    stats={"beauty": 1}, provides=["decor"])

obj("vase-pottery", "Stoneware vase with branches", 60, ["lobby", "living", "bedroom", "dining", "bathroom"], "decor", [1, 1], 0.6, "counter",
    [sw("Slate glaze", "#4a5d74", "#7a5a3a", "#d8c7a0"), sw("Rust glaze", "#a8532b", "#5e3b23", "#e9dcc4"),
     sw("Cream glaze", "#e6dcc4", "#5e3b23", "#a8332b")],
    [lathe([0.5, 0, 0.5], [[0.07, 0], [0.11, 0.06], [0.12, 0.14], [0.07, 0.26], [0.05, 0.3], [0.065, 0.33]], "a", n=12),
     box([0.49, 0.25, 0.49], [0.51, 0.6, 0.51], "b", rot=[0, 0, 12]),
     box([0.49, 0.25, 0.49], [0.51, 0.55, 0.51], "b", rot=[10, 0, -14]),
     box([0.49, 0.25, 0.49], [0.51, 0.5, 0.51], "b", rot=[-14, 0, 4]),
     sph([0.44, 0.58, 0.5], 0.025, "c", n=5), sph([0.57, 0.53, 0.53], 0.025, "c", n=5), sph([0.51, 0.49, 0.45], 0.025, "c", n=5)],
    stats={"beauty": 2}, provides=["decor"])

obj("candles-trio", "Pillar candle trio", 40, ["living", "bedroom", "bathroom", "dining", "lobby", "spa"], "lighting", [1, 1], 0.3, "counter",
    [sw("Ivory on iron", "#efe6d2", "#2b2b2b"), sw("Red on pewter", "#a8332b", "#8a9096"), sw("Honey on wood", "#e0b85a", "#6b4429")],
    [cyl([0.5, 0, 0.5], 0.2, 0.02, "b", n=12),
     cyl([0.42, 0.02, 0.45], 0.05, 0.22, "a", n=10), cyl([0.58, 0.02, 0.47], 0.045, 0.15, "a", n=10),
     cyl([0.5, 0.02, 0.6], 0.04, 0.1, "a", n=10),
     sph([0.42, 0.27, 0.45], [0.012, 0.025, 0.012], FIRE, n=5), sph([0.58, 0.2, 0.47], [0.012, 0.025, 0.012], FIRE, n=5),
     sph([0.5, 0.15, 0.6], [0.012, 0.025, 0.012], FIRE, n=5)],
    stats={"light": 1, "beauty": 2}, provides=["decor"])

obj("books-stack", "Stack of books", 30, ["living", "bedroom", "lobby", "staff"], "decor", [1, 1], 0.2, "counter",
    [sw("Classics", "#8e2a26", "#2f5440", "#34507a", "#c9a043"), sw("Field guides", "#5d6e3a", "#c9a870", "#6b4429", "#e9dcc4"),
     sw("Paperbacks", "#e07a2f", "#3f8a8a", "#e8c84a", "#a8332b")],
    [box([0.3, 0, 0.32], [0.72, 0.05, 0.66], "a"), box([0.32, 0.05, 0.34], [0.68, 0.09, 0.64], "b", rot=[0, 8, 0]),
     box([0.33, 0.09, 0.35], [0.66, 0.135, 0.63], "c", rot=[0, -6, 0]), box([0.36, 0.135, 0.38], [0.64, 0.17, 0.6], "d", rot=[0, 14, 0]),
     box([0.3, 0.005, 0.33], [0.305, 0.045, 0.65], "#f2ede3")],
    stats={"beauty": 1, "fun": 1}, provides=["decor"])

# ---------------------------------------------------------------- BATHROOM
def stadium(x0, x1, zc, r, y, h, m, n=12):
    return [box([x0, y, zc - r], [x1, y + h, zc + r], m), cyl([x0, y, zc], r, h, m, n=n), cyl([x1, y, zc], r, h, m, n=n)]

obj("bathtub-clawfoot", "Clawfoot bathtub", 1600, ["bathroom", "spa"], "plumbing", [2, 1], 0.75, "floor",
    [sw("White & brass", WHITE, "#d8d8d4", "#a9cbe0", BRASS), sw("Black & copper", "#2b2b2b", "#e8e6e0", "#a9cbe0", "#b8733a"),
     sw("Forest & chrome", "#2f5440", "#e8e6e0", "#a9cbe0", "#c9ced3")],
    stadium(0.48, 1.52, 0.5, 0.38, 0.14, 0.5, "a")
    + stadium(0.46, 1.54, 0.5, 0.41, 0.6, 0.06, "b")
    + stadium(0.5, 1.5, 0.5, 0.33, 0.6, 0.065, "c")
    + [sph([0.3, 0.06, 0.28], [0.06, 0.1, 0.06], "d", n=6), sph([1.7, 0.06, 0.28], [0.06, 0.1, 0.06], "d", n=6),
       sph([0.3, 0.06, 0.72], [0.06, 0.1, 0.06], "d", n=6), sph([1.7, 0.06, 0.72], [0.06, 0.1, 0.06], "d", n=6),
       cyl([1.86, 0.66, 0.5], 0.02, 0.22, "d", n=6), box([1.72, 0.86, 0.48], [1.88, 0.89, 0.52], "d")],
    stats={"hygiene": 6, "comfort": 3, "beauty": 3}, provides=["bath"])

obj("shower-stall", "Tiled corner shower", 1250, ["bathroom", "locker", "spa"], "plumbing", [1, 1], 2.1, "floor",
    [sw("White tile", "#e8e6e0", "#c9ced3", "#b4dcec", "#8a9096"), sw("Slate tile", "#5a5f66", "#c9ced3", "#b4dcec", "#8a9096"),
     sw("Cedar", "#b5774a", BRASS, "#b4dcec", "#7d4e2c")],
    [box([0.02, 0, 0.02], [0.98, 0.1, 0.98], "d"),
     box([0.02, 0.1, 0.02], [0.98, 2.1, 0.08], "a"),
     box([0.02, 0.1, 0.08], [0.08, 2.1, 0.98], "a"),
     box([0.93, 0.1, 0.08], [0.95, 1.95, 0.96], "c"),
     box([0.52, 0.1, 0.93], [0.94, 1.95, 0.95], "c"),
     box([0.94, 0.1, 0.06], [0.98, 2.0, 0.1], "b"), box([0.94, 0.1, 0.94], [0.98, 2.0, 0.98], "b"),
     box([0.06, 0.1, 0.94], [0.1, 2.0, 0.98], "b"), box([0.94, 1.95, 0.06], [0.98, 2.0, 0.98], "b"),
     box([0.06, 1.95, 0.94], [0.98, 2.0, 0.98], "b"),
     box([0.55, 0.9, 0.95], [0.57, 1.3, 0.98], "b"),
     box([0.08, 1.0, 0.08], [0.1, 1.9, 0.6], "#e9e2cf"),
     box([0.48, 1.85, 0.08], [0.52, 1.89, 0.3], "b"),
     cyl([0.5, 1.82, 0.3], 0.09, 0.04, "b", r2=0.05, n=10)],
    stats={"hygiene": 6}, provides=["shower"])

def vanity(W):
    m = [box([0.06, 0.08, 0.25], [W - 0.06, 0.82, 0.9], "a"),
         box([0.03, 0.82, 0.2], [W - 0.03, 0.88, 0.95], "b"),
         box([0.06, 0, 0.28], [W - 0.06, 0.08, 0.86], "#2a221c")]
    n = int(W)
    for i in range(n):
        cx = i + 0.5
        m += [box([cx - 0.38, 0.14, 0.9], [cx - 0.02, 0.74, 0.92], "a"), box([cx + 0.02, 0.14, 0.9], [cx + 0.38, 0.74, 0.92], "a"),
              box([cx - 0.07, 0.58, 0.92], [cx - 0.04, 0.68, 0.95], "d"), box([cx + 0.04, 0.58, 0.92], [cx + 0.07, 0.68, 0.95], "d"),
              lathe([cx, 0.88, 0.58], [[0.1, 0], [0.18, 0.06], [0.2, 0.13], [0.185, 0.14], [0.16, 0.08], [0.05, 0.075]], "c", n=12),
              cyl([cx, 0.88, 0.3], 0.025, 0.25, "d", n=6),
              box([cx - 0.02, 1.1, 0.29], [cx + 0.02, 1.13, 0.46], "d")]
    return m

obj("vanity-sink", "Washstand vanity", 620, ["bathroom", "bedroom", "spa"], "plumbing", [1, 1], 1.15, "floor",
    [sw("Pine & slate", "#c8955a", "#4b4f55", WHITE, "#2b2b2b"), sw("Walnut & marble", "#5e3b23", "#e9e6df", WHITE, BRASS),
     sw("Sage & butcher block", "#7f9a83", "#d9b07a", WHITE, "#c9ced3")],
    vanity(1), surface=0.88, stats={"hygiene": 3, "beauty": 1}, provides=["sink"])

obj("vanity-sink-double", "Double washstand vanity", 1150, ["bathroom", "spa", "locker"], "plumbing", [2, 1], 1.15, "floor",
    [sw("Pine & slate", "#c8955a", "#4b4f55", WHITE, "#2b2b2b"), sw("Walnut & marble", "#5e3b23", "#e9e6df", WHITE, BRASS),
     sw("Navy & marble", "#1e2b48", "#e9e6df", WHITE, "#c9ced3")],
    vanity(2), surface=0.88, stats={"hygiene": 4, "beauty": 2}, provides=["sink"])

# ---------------------------------------------------------------- output
for o in OBJS:
    if o.get("outdoor") is False: del o["outdoor"]

def dump():
    lines = ['{', '  "objects": [']
    for i, o in enumerate(OBJS):
        head = {k: v for k, v in o.items() if k not in ("swatches", "model")}
        hs = json.dumps(head, separators=(", ", ": "))[1:-1]
        lines.append('    {')
        lines.append('      ' + hs + ',')
        lines.append('      "swatches": ' + json.dumps(o["swatches"], separators=(", ", ": ")) + ',')
        lines.append('      "model": [')
        for j, p in enumerate(o["model"]):
            lines.append('        ' + json.dumps(p, separators=(", ", ": ")) + (',' if j < len(o["model"]) - 1 else ''))
        lines.append('      ]')
        lines.append('    }' + (',' if i < len(OBJS) - 1 else ''))
    lines.append('  ]')
    lines.append('}')
    return "\n".join(lines) + "\n"

ids = [o["id"] for o in OBJS]
assert len(ids) == len(set(ids)), "dup ids"
open(OUT, "w").write(dump())
print(len(OBJS), "objects")
