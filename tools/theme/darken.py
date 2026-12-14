"""Generate a dark-theme override stylesheet from app/globals.css.

For every rule, colour declarations are remapped to the home-page dark palette
and emitted under the same selector (and the same @media wrapper). Only changed
declarations are written, so the output is a pure override layer.
"""
import re, sys, colorsys

src = open(sys.argv[1]).read()
src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)

# ---- original variable values (resolved before remapping) ----
vars_ = {}
for m in re.finditer(r"(--[\w-]+)\s*:\s*([^;{}]+)", src):
    vars_.setdefault(m.group(1), m.group(2).strip())

def resolve(v, depth=0):
    if depth > 5:
        return v
    def rep(m):
        name = m.group(1)
        if name in vars_:
            return resolve(vars_[name], depth + 1)
        return m.group(0)
    return re.sub(r"var\((--[\w-]+)(?:\s*,[^)]*)?\)", rep, v)

COLOR_RE = re.compile(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\([^)]*\)|\bwhite\b")

def parse(c):
    c = c.strip().lower()
    if c == "white":
        return (255, 255, 255, 1.0)
    if c.startswith("#"):
        h = c[1:]
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)
    nums = re.findall(r"[\d.]+%?", c)
    vals = []
    for n in nums[:4]:
        vals.append(float(n[:-1]) / 100 if n.endswith("%") else float(n))
    r, g, b = vals[:3]
    a = vals[3] if len(vals) > 3 else 1.0
    return (r, g, b, a)

def fmt(r, g, b, a=1.0):
    r, g, b = (int(round(max(0, min(255, x)))) for x in (r, g, b))
    if a >= 0.999:
        return "#%02x%02x%02x" % (r, g, b)
    return "rgba(%d,%d,%d,%s)" % (r, g, b, ("%.3f" % a).rstrip("0").rstrip("."))

def hls(r, g, b):
    return colorsys.rgb_to_hls(r / 255, g / 255, b / 255)

def from_hls(h, l, s, a=1.0):
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return fmt(r * 255, g * 255, b * 255, a)

ACCENTS = {(229, 75, 56), (198, 59, 42), (239, 73, 60), (239, 62, 53), (228, 80, 59), (180, 61, 45), (180, 50, 45)}

def is_accent(r, g, b):
    return (int(r), int(g), int(b)) in ACCENTS

def map_color(c, cat):
    r, g, b, a = parse(c)
    h, l, s = hls(r, g, b)
    neutral = s < 0.25 or (l < 0.25 and s < 0.5) or (l > 0.75 and s < 0.45) or (l > 0.9 and max(r, g, b) - min(r, g, b) < 16)
    if is_accent(r, g, b):
        if cat == "bg" and a >= 0.5:
            return fmt(255, 138, 30, a) if l >= 0.5 else fmt(242, 107, 0, a)
        return fmt(255, 138, 30, a)
    if cat == "fg":
        if neutral:
            if l < 0.3:
                return fmt(244, 244, 245, a)
            if l < 0.62:
                return fmt(155, 160, 168, a)
            return c
        if l < 0.5:
            return from_hls(h, 0.72, min(s, 0.85), a)
        return c
    if cat == "bg":
        if a < 0.5:
            if neutral:
                return fmt(255, 255, 255, min(0.1, a * 0.9 + 0.02)) if l < 0.5 else fmt(255, 255, 255, min(0.08, a))
            return c
        if neutral:
            if l >= 0.97:
                return fmt(29, 31, 36, a)
            if l >= 0.9:
                return fmt(23, 24, 27, a)
            if l >= 0.75:
                return fmt(42, 45, 51, a)
            if l >= 0.3:
                return fmt(58, 62, 69, a)
            return fmt(42, 45, 51, a)
        if l >= 0.85:
            return from_hls(h, 0.55, 0.8, 0.12)
        if l < 0.2:
            return fmt(42, 45, 51, a)
        return c
    if cat == "line":
        if neutral and l >= 0.6:
            return fmt(255, 255, 255, 0.07 * a)
        return c
    if cat == "border":
        if neutral:
            if l >= 0.6:
                return fmt(255, 255, 255, 0.11 * (1 if a > 0.5 else 0.8))
            return fmt(255, 255, 255, 0.22 if a > 0.5 else 0.14)
        if l >= 0.8:
            return from_hls(h, 0.55, 0.8, 0.35)
        return c
    if cat == "shadow":
        if neutral and l < 0.5:
            return fmt(0, 0, 0, min(0.6, a * 3))
        return c
    return c

def category(prop, value):
    p = prop.lower()
    if p.startswith("--"):
        if any(k in p for k in ("bg", "surface", "soft", "background", "fill")):
            return "bg"
        if "border" in p or "line" in p:
            return "border"
        return "fg"
    if p.startswith("background"):
        if "gradient" in value and "1px" in value:
            return "line"
        return "bg"
    if p.startswith("border") or p.startswith("outline"):
        return "border"
    if p in ("box-shadow", "text-shadow", "filter"):
        return "shadow"
    if p in ("color", "fill", "stroke", "caret-color", "text-decoration-color", "-webkit-text-fill-color", "accent-color", "column-rule-color"):
        return "fg"
    return None

def transform(prop, value):
    cat = category(prop, value)
    if not cat:
        return None
    resolved = resolve(value)
    if not COLOR_RE.search(resolved):
        return None
    new = COLOR_RE.sub(lambda m: map_color(m.group(0), cat), resolved)
    if new == resolved and resolved == value:
        return None
    if new == resolved:
        # value used variables only; vars are redefined in the theme, keep var() form
        return None if "var(" in value else None
    return new

# ---- tiny CSS block parser ----
def parse_blocks(s):
    out, i, n = [], 0, len(s)
    while i < n:
        j = s.find("{", i)
        if j < 0:
            break
        head = s[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            if s[k] == "{":
                depth += 1
            elif s[k] == "}":
                depth -= 1
            k += 1
        body = s[j + 1:k - 1]
        # strip leading statements like @import ...;
        while head.startswith("@") and ";" in head and not head.startswith(("@media", "@supports")):
            head = head.split(";", 1)[1].strip()
        out.append((head, body))
        i = k
    return out

def emit(blocks, indent=""):
    lines = []
    for head, body in blocks:
        if head.startswith("@keyframes") or head.startswith("@font-face") or head.startswith("@import"):
            continue
        if head.startswith("@media") or head.startswith("@supports"):
            inner = emit(parse_blocks(body), indent + "  ")
            if inner:
                lines.append(f"{indent}{head} {{")
                lines.extend(inner)
                lines.append(f"{indent}}}")
            continue
        if head.strip() in (":root",):
            continue
        decls = []
        for d in body.split(";"):
            if ":" not in d:
                continue
            prop, val = d.split(":", 1)
            prop, val = prop.strip(), val.strip()
            imp = ""
            if val.endswith("!important"):
                val, imp = val[: -len("!important")].strip(), " !important"
            nv = transform(prop, val)
            if nv is not None:
                decls.append(f"{prop}:{nv}{imp}")
        if decls:
            sel = re.sub(r"\s+", " ", head)
            lines.append(f"{indent}{sel}{{{';'.join(decls)}}}")
    return lines

lines = emit(parse_blocks(src))
print("/* AUTO-GENERATED by tools/darken.py from app/globals.css: colour-only dark overrides. */")
print("\n".join(lines))
