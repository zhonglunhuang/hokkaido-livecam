# -*- coding: utf-8 -*-
"""產生 img/scene-*.svg（一次性的繪圖稿；產物是手調過座標的靜態 SVG）。"""
import os, random, re, sys

OUT = sys.argv[1]
INK = "#4A4F5C"
SNOW = "#FBF8F0"

# id: (寬, 角度, 線色, 底色, 線寬)
PATS = {
    "sky": (4, -45, "#8FAEC4", "#E9F0F3", 1.0),
    "shd": (3.4, -45, "#8FAEC4", None, 0.9),
    "sea": (3, -38, "#5E8FB6", "#D3E3EE", 1.15),
    "hol": (3.2, -50, "#3F7358", "#D5E4D6", 1.2),
    "ho2": (2.6, 38, "#3F7358", "#C9DCCB", 1.2),
    "ber": (3.2, -40, "#B5475A", "#F1D5D6", 1.2),
    "wod": (3.4, -60, "#9A6A45", "#EFDCBE", 1.2),
    "wo2": (2.4, 36, "#7A4E2C", "#E6CFAC", 1.2),
    "gra": (2.8, -45, "#6B7180", "#E7E8E6", 0.9),
    "mnt": (3, 40, "#7F96B8", "#DFE6EF", 1.0),
    "but": (3, -45, "#C79A2B", "#F6E3A6", 0.9),
    "pen": (1.9, -45, "#2B2F3A", "#5A6070", 1.2),
    "nit": (3.6, -45, "#5A6C94", "#27324D", 1.0),
    "nse": (3, 38, "#7389B8", "#33446C", 1.0),
    "nla": (2.6, -50, "#3A4666", "#1B2338", 1.0),
}


def pat(pid):
    w, ang, col, base, sw = PATS[pid]
    b = '<rect width="%g" height="11" fill="%s"/>' % (w, base) if base else ""
    return ('<pattern id="%s" width="%g" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(%g)">%s'
            '<path d="M%.2f 0v11" stroke="%s" stroke-width="%g" opacity=".85"/>'
            '<path d="M%.2f 1v6.1" stroke="%s" stroke-width="%.2f" opacity=".6"/></pattern>'
            % (pid, w, ang, b, w * .3, col, sw, w * .8, col, sw * .55))


def T(x, y, s=1.0, p="hol"):
    return ('<g transform="translate(%g %g) scale(%g)" stroke-width="%.2f"><path d="M-1.6 0v5h3.2V0" fill="url(#wo2)"/>'
            '<path d="M0-24 7-13H3.5l6 10h-19l6-10H-7z" fill="url(#%s)"/><path d="M0-24l4 6.3q-4 2.4-8 0z" fill="%s"/></g>'
            % (x, y, s, 1.2 / s, p, SNOW))


def lamp(x, y):
    return ('<circle cx="%g" cy="%g" r="7.5" fill="#F0D58C" opacity=".4" stroke="none"/><path d="M%g %gv-15"/>'
            '<circle cx="%g" cy="%g" r="3" fill="#F6E3A6"/>' % (x, y - 17, x, y, x, y - 17))


def dots(pts, col, sw):
    d = "".join("M%g %gh.01" % (round(x, 1), round(y, 1)) for x, y in pts)
    return '<path d="%s" stroke="%s" stroke-width="%g"/>' % (d, col, sw)


def cloud(x, y, s=1):
    return '<path d="M%g %gq-7-1-5-6 3-5 8-3 3-6 9-3 7-1 6 5 4 5-3 7z" fill="%s" transform="scale(%g)" stroke-width="%.2f"/>' % (x / s, y / s, SNOW, s, 1 / s)


def peng(x, y, s):
    return ('<g transform="translate(%g %g) scale(%g)" stroke-width="%.2f"><path d="M-3.5 0h3M1.5 0h3.5" stroke="#D98A3A" stroke-width="1.6"/>'
            '<ellipse cx="0" cy="-9" rx="5.6" ry="9" fill="url(#pen)"/><ellipse cx="1" cy="-6.5" rx="3.4" ry="6" fill="%s" stroke-width=".6"/>'
            '<path d="M4.2-14.6l4.4 1.3-4.4 1.3z" fill="#E9A04E" stroke-width=".7"/><circle cx="2.2" cy="-14.6" r=".8" fill="%s" stroke="none"/></g>'
            % (x, y, s, 1.2 / s, SNOW, SNOW))


def cab(x, y, fill):
    return ('<path d="M%g %gv4"/><rect x="%g" y="%g" width="12" height="10.5" rx="3" fill="url(#%s)"/>'
            '<rect x="%g" y="%g" width="8" height="4" rx="1" fill="%s" stroke-width=".7"/>' % (x, y, x - 6, y + 4, fill, x - 4, y + 6, SNOW))


SKY = '<rect x="-2" y="-2" width="164" height="164" fill="url(#sky)" stroke="none"/>'


def ground(d):
    return '<path d="%s" fill="%s"/>' % (d, SNOW)


def shade(d):
    return '<path d="%s" fill="url(#shd)" stroke="none"/>' % d


S = {}

S["city"] = (SKY + cloud(34, 40) + cloud(118, 30, .8)
    + '<path d="M20 122V64h24v58zM44 122V80h17v42zM103 122V58h22v64zM125 122V76h19v46z" fill="url(#gra)"/>'
    + '<path d="M25 72h5v5h-5zM34 84h5v5h-5zM25 96h5v5h-5zM49 88h4v5h-4zM108 66h5v5h-5zM116 80h5v5h-5zM108 94h5v5h-5zM131 84h4v5h-4zM136 98h4v5h-4z" fill="#F6E3A6" stroke-width=".7"/>'
    + '<path d="M80 54V25" stroke-width="1.6"/><path d="M65 126 76.500 54h7.200L95 126h-6.300L82 86h-3.800L71.500 126z" fill="url(#ber)"/><path d="M70.500 106h19M73 92h14.200M77 54l3.100-15 3 15"/>'
    + '<rect x="71" y="60" width="18" height="12" rx="1.500" fill="url(#ho2)"/><rect x="74.500" y="62.800" width="11" height="6.200" fill="#FBF3D6" stroke-width=".8"/><path d="M77.500 64.500v3M80 64.500v3M82.500 64.500v3" stroke-width=".8"/>'
    + ground("M-2 120q42-9 82-3t82-6v53H-2z") + shade("M56 162q10-22 16-36l16 1q6 16 20 35z")
    + T(44, 142, 1.35) + T(118, 140, 1.25) + T(30, 150, .85, "ho2") + T(134, 150, .8, "ho2") + lamp(98, 138))

S["park"] = (SKY + '<circle cx="118" cy="34" r="9" fill="#FBF3D6"/>'
    + '<path d="M14 100V74h16v-8h10v34zM112 100V70h13v10h14v20z" fill="url(#gra)" opacity=".8"/>'
    + '<path d="M19 80h4v4h-4zM33 72h4v4h-4zM116 76h4v4h-4zM129 86h4v4h-4z" fill="#F6E3A6" stroke-width=".7"/>'
    + ground("M-2 100q42-10 82-3t82-6v71H-2z") + shade("M60 162q14-28 16-62l8 .500q6 30 26 61z")
    + '<path d="M62 162q13-28 15-63M108 162q-20-32-25-62" stroke-width=".9" opacity=".7"/>'
    + T(52, 110, .8, "ho2") + T(106, 108, .8, "ho2") + T(36, 132, 1.5) + T(126, 130, 1.5)
    + dots([(31, 118), (40, 124), (36, 108), (121, 116), (131, 122), (126, 106), (50, 100), (107, 98)], "#F0D58C", 3)
    + dots([(41, 114), (33, 126), (130, 112), (122, 124), (54, 104), (104, 102)], "#C8475A", 2.8)
    + '<g transform="translate(86 142)"><circle r="10" fill="%s"/><circle cy="-14.500" r="7" fill="%s"/><path d="M-6-10q6 3.500 12 0l1.500 3.600q-7.500 4-15 0z" fill="url(#ber)"/><path d="M-5.500-20.500h11l-1.500-7.500h-8z" fill="url(#hol)"/>' % (SNOW, SNOW)
    + '<path d="M0-14l6 1.400-6 1.400z" fill="#E9A04E" stroke-width=".8"/>' + dots([(-2.5, -16.5), (2.5, -16.5)], INK, 1.7) + '<path d="M-9-4l-8-6M9-4l8-7"/></g>')

S["canal"] = (SKY + cloud(40, 34, .9)
    + '<path d="M-2 78q34-14 76-7t88-5v26H-2z" fill="url(#mnt)"/>'
    + '<path d="M76 100V66l11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 8v35z" fill="url(#wod)"/>'
    + '<path d="M76 66l11-9 11 9 11-9 11 9 11-9 11 9 11-9 11 8v-6l-11-8-11 9-11-9-11 9-11-9-11 9-11-9-11 9z" fill="%s"/>' % SNOW
    + '<path d="M84 78h6v10h-6zM128 78h6v10h-6zM150 78h6v10h-6z" fill="url(#wo2)" stroke-width=".8"/><path d="M106 78h6v10h-6z" fill="#F6E3A6" stroke-width=".8"/>'
    + '<path d="M36 164 76 100h88v64z" fill="url(#sea)"/>'
    + '<path d="M92 112h14M118 122h18M96 138h12M138 108h12M78 128h9M110 152h20M70 150h10" stroke="%s" stroke-width="1.800"/>' % SNOW
    + ground("M-2 88q42-6 78 12L36 164H-2z") + '<path d="M76 100 36 164" stroke-width="2.200"/><path d="M71 101 30 164" stroke-width=".8" opacity=".6"/>'
    + shade("M-2 120q24-8 50-2l-12 20q-18-4-38 2z")
    + lamp(60, 116) + lamp(36, 146) + T(18, 118, 1.2) + T(8, 136, .9, "ho2"))

rnd = random.Random(7)
lights = {"#F0D58C": [], "#FFE9B8": [], "#F4B98A": [], "#FFFFFF": []}
y = 53.0
while y < 142:
    w = 76 - (y - 53) * (66 / 27.0) if y < 80 else (10 if y < 96 else 10 + (y - 96) * (30 / 50.0))
    for _ in range(max(1, int(round(w / 6.5)))):
        col = rnd.choice(list(lights))
        lights[col].append((80 + (rnd.random() * 2 - 1) * w * .88, y + rnd.random() * 2.5))
    y += 4.2
S["night"] = ('<rect x="-2" y="-2" width="164" height="164" fill="url(#nit)" stroke="none"/><rect x="-2" y="48" width="164" height="116" fill="url(#nse)" stroke="none"/>'
    + dots([(22, 14), (52, 26), (96, 12), (140, 22), (70, 8), (124, 36), (34, 36), (10, 30), (150, 8)], "#EEF2F8", 1.5)
    + '<path d="M118 14a9 9 0 1 0 9 12 7.500 7.500 0 0 1-9-12z" fill="#F6E3A6" stroke-width=".9"/>'
    + '<path d="M-2 48H162V61Q112 64 94 81Q86 91 100 109L124 164H36L60 109Q74 91 66 81Q48 64 -2 61Z" fill="url(#nla)" stroke-width="1"/>'
    + "".join(dots(p, c, 1.9 if c != "#FFFFFF" else 1.4) for c, p in lights.items())
    + '<path d="M-2 164v-20q32-9 62-4t50-3 52 2v25z" fill="#1A2136" stroke="none"/><path d="M-2 144q32-9 62-4t50-3 52 2" stroke-width="1.800"/>'
    + '<path d="M8 152h144M20 146v10M50 144v10M80 143v10M110 142v10M140 143v10" stroke-width="1" opacity=".75"/>')

S["lake"] = (SKY + cloud(120, 30, .9)
    + '<path d="M-2 84q22-22 42-7 15-21 32-4 20-18 42-2 22-15 48 2v17H-2z" fill="url(#mnt)"/>'
    + '<path d="M24 70q7-6 13 1M64 64q7-6 13 1M108 68q8-6 14 0" stroke="%s" stroke-width="3.500"/><path d="M22 71q8-8 16 0M62 65q8-8 16 0M106 69q9-8 17 0" stroke-width=".8"/>' % SNOW
    + '<rect x="-2" y="84" width="164" height="80" fill="url(#sea)" stroke="none"/><path d="M-2 84h164" stroke-width="1"/>'
    + '<path d="M54 90q6-15 15-8 7-13 16-3 9-10 16 2 7 3 9 9z" fill="url(#hol)"/><path d="M59 84q5-7 10-2M73 79q6-7 12-1M90 81q5-5 10 1" stroke="%s" stroke-width="2.600"/>' % SNOW
    + '<path d="M58 96h44M64 101h30M72 106h16M20 104h14M124 100h18M30 116h10" stroke="%s" stroke-width="1.600"/>' % SNOW
    + '<path d="M96 118h17l-3 5.500h-11z" fill="%s"/><path d="M104 118v-11l6.500 11z" fill="url(#ber)"/>' % SNOW
    + ground("M-2 140q42-12 82-5t82-7v36H-2z") + shade("M20 164q30-16 70-12l-8 12z")
    + T(50, 152, 1.4) + T(114, 149, 1.3) + T(126, 154, .9, "ho2") + T(36, 153, .8, "ho2"))

S["onsen"] = (SKY
    + '<path d="M-2 86q32-30 62-13t52-10 50 8v93H-2z" fill="url(#wod)"/>'
    + '<path d="M16 76q12-10 26-5-10 3-26 5zM96 64q14-8 28 0-12 0-28 0zM134 78q10-5 20 0-9 1-20 0z" fill="%s" stroke-width=".9"/>' % SNOW
    + '<path d="M-2 116q32-18 60-5t46-7 58 5v55H-2z" fill="url(#wo2)" opacity=".9"/>'
    + '<path d="M6 122q15-7 32-3-13 3-32 3zM118 112q15-7 32 0-15 0-32 0z" fill="%s" stroke-width=".9"/>' % SNOW
    + '<path d="M44 132q8-14 36-14t36 14q-8 13-36 13t-36-13z" fill="url(#sea)"/><path d="M58 130h12M82 126h16M70 137h18" stroke="%s" stroke-width="1.600"/>' % SNOW
    + '<g fill="%s" stroke-width=".8" opacity=".95"><circle cx="66" cy="104" r="8"/><circle cx="74" cy="92" r="10"/><circle cx="66" cy="78" r="7"/><circle cx="72" cy="66" r="5"/>' % SNOW
    + '<circle cx="98" cy="108" r="7"/><circle cx="104" cy="97" r="8.500"/><circle cx="99" cy="85" r="5.500"/></g>'
    + '<path d="M61 96q-5-9 3-17M96 100q-4-7 2-14" stroke-width=".8" opacity=".6"/>'
    + '<path d="M22 150h116M22 157h116" stroke="#9A6A45" stroke-width="3"/><path d="M30 144v18M58 144v18M86 144v18M114 144v18M132 144v18" stroke="#7A4E2C" stroke-width="3.400"/>'
    + '<path d="M22 148.500h116M22 151.500h116M22 155.500h116M22 158.500h116" stroke-width=".7" opacity=".7"/>')

S["ski"] = (SKY + cloud(30, 36, .9)
    + '<path d="M18 112Q58 74 73 44q7-11 14 0 15 30 55 68z" fill="url(#mnt)"/>'
    + '<path d="M73 44q7-11 14 0 6 12 13 22l-8-4-5 7-7-8-7 8-5-7-8 5q7-11 13-23z" fill="%s"/>' % SNOW
    + ground("M-2 108q42-12 82-3t82-8v67H-2z")
    + shade("M70 108q20 14 4 28t8 28h14q-16-14-4-28t-8-28z")
    + '<path d="M70 108q20 14 4 28t8 28M84 108q20 14 6 28t10 28" stroke-width=".8" opacity=".65"/>'
    + '<g transform="translate(82 128)"><path d="M-9 13l20-2.500" stroke-width="1.600"/><path d="M0 3l-3.500 8 7 1.500" stroke="#B5475A" stroke-width="4.500"/><path d="M0 3l-3.500 8 7 1.500" stroke-width=".8" opacity=".5"/>'
    + '<circle cy="-1.500" r="3.600" fill="%s"/><path d="M2 4l8 3M10 7l2 7" stroke-width="1"/></g>' % INK
    + T(36, 138, 1.5) + T(52, 122, 1) + T(126, 140, 1.6) + T(112, 122, 1, "ho2") + T(18, 150, 1, "ho2") + T(144, 154, .9, "ho2"))

S["ropeway"] = (SKY + cloud(36, 30, .9)
    + '<path d="M-2 84q42-18 82-7t82-9v40H-2z" fill="url(#mnt)"/>'
    + ground("M-2 164v-36Q62 114 162 56v108z") + shade("M40 164q40-30 122-66v20q-60 24-82 46z")
    + '<path d="M16 100 150 30" stroke-width="1.400"/><path d="M16 103.500 150 33.500" stroke-width=".7" opacity=".6"/>'
    + '<path d="M48 84v40M110 52v36" stroke-width="3"/><path d="M43 85.500l10-5M105 53.500l10-5" stroke-width="1.600"/>'
    + cab(66, 74.5, "ber") + cab(88, 63, "but") + cab(132, 40, "hol")
    + T(28, 136, 1.1, "ho2") + T(40, 130, 1.1) + T(118, 150, 1.7) + T(140, 140, 1.2) + T(98, 152, 1, "ho2"))

S["zoo"] = (SKY + cloud(112, 30, .9)
    + '<path d="M-2 92l9-14 9 14 9-14 9 14 9-14 9 14 9-14 9 14 9-14 9 14 9-14 9 14 9-14 9 14 9-14 9 14 9-14 9 14v8H-2z" fill="url(#ho2)"/>'
    + ground("M-2 96q42-9 82-3t82-5v76H-2z") + shade("M-2 128q82-12 164 0v12q-82-12-164 0z")
    + T(26, 108, 1.2) + T(136, 106, 1.3)
    + peng(48, 130, 1.15) + peng(70, 126, 1.35) + peng(93, 128, 1.05) + peng(113, 125, 1.25)
    + '<path d="M-2 147h164" stroke="#9A6A45" stroke-width="3"/><path d="M34 141v14M66 141v14M98 141v14M128 141v14" stroke="#7A4E2C" stroke-width="3.400"/><path d="M-2 145.500h164M-2 148.500h164" stroke-width=".7" opacity=".7"/>')

S["ice"] = (SKY + cloud(36, 32, .9)
    + '<path d="M-2 72q30-9 50-3 22-11 46-3 30-9 68 0v10H-2z" fill="url(#mnt)"/>'
    + '<rect x="-2" y="74" width="164" height="90" fill="url(#sea)" stroke="none"/><path d="M-2 74h164" stroke-width="1"/>'
    + '<g fill="%s"><path d="M30 92l14-4 12 4-7 5-14 1z"/><path d="M106 86l16-3 10 4-12 5z"/><path d="M26 122l18-5 16 5-9 7-20 1z"/><path d="M108 126l16-4 12 5-9 6-14 0z"/>' % SNOW
    + '<path d="M58 148l20-4 16 5-11 5-20-1z"/><path d="M126 102l9-2.500 7 2.500-7 3.500z"/><path d="M14 150l12-3 10 4-10 4z"/><path d="M8 100l9-2.500 7 3.500-8 2.500z"/><path d="M128 150l12-3 9 4-10 4z"/></g>'
    + '<path d="M34 97l14-1M30 128l18-1M62 153l18 0M112 131l14 0" stroke="#8FAEC4" stroke-width=".9"/>'
    + '<rect x="78" y="88" width="7" height="9" fill="#E9A04E"/><rect x="70" y="96" width="22" height="11" fill="%s"/>' % SNOW
    + '<path d="M73 99.500h4v4h-4zM79.500 99.500h4v4h-4zM86 99.500h3.500v4H86z" fill="url(#sea)" stroke-width=".7"/>'
    + '<path d="M56 107h50l-7 13H65z" fill="url(#ber)"/><path d="M58.500 110.500h45" stroke="%s" stroke-width="1.800"/>' % SNOW
    + '<path d="M48 122q18 6 62 0" stroke="%s" stroke-width="1.800"/>' % SNOW)

S["snowfield"] = (SKY + '<circle cx="116" cy="36" r="10" fill="#FBF3D6"/>' + cloud(40, 40, .9)
    + '<path d="M-2 84q26-16 48-5 22-17 46-4 28-13 70 1v18H-2z" fill="url(#mnt)"/>'
    + '<path d="M-2 90l7-10 7 10 7-10 7 10 7-10 7 10 7-10 7 10 7-10 7 10v6H-2z" fill="url(#ho2)" stroke-width=".9"/>'
    + ground("M-2 96q50-14 100-2t64-6v76H-2z")
    + ground("M-2 124q40-20 84-8t80-10v58H-2z") + shade("M-2 124q40-20 84-8t80-10v14q-40 0-80 8t-84 6z")
    + ground("M-2 148q52-14 96-6t68-6v28H-2z")
    + '<path d="M82 116V88M82 100l-9-9M82 96l10-10M82 106l-7-5M82 92l-5-7M82 104l8-6M82 90l5-8" stroke-width="1.300"/><path d="M83 116V96" stroke-width=".8" opacity=".6"/>'
    + shade("M82 116q14 2 26 8l-10 2q-8-6-16-10z")
    + '<path d="M96 138v10M109 135.500v10M122 133v10M135 130.500v10M96 141.500l41-7.500" stroke="#7A4E2C" stroke-width="1.800"/>'
    + '<path d="M14 146q6-5 11 0M30 150q5-4 9 0" stroke-width=".8" opacity=".6"/>')

DARK = {"night"}
os.makedirs(OUT, exist_ok=True)
for name, body in S.items():
    body = re.sub(r"(\d)\.(\d)00\b", r"\1.\2", body)
    used = [p for p in PATS if "url(#%s)" % p in body]
    ink = "#E4E8EE" if name in DARK else INK
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><defs>%s</defs>'
           '<g id="a" fill="none" stroke="%s" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">%s</g>'
           '<use href="#a" transform="translate(.9 -.7)" opacity=".42"/></svg>\n' % ("".join(pat(p) for p in used), ink, body))
    with open(os.path.join(OUT, "scene-%s.svg" % name), "w", encoding="utf-8") as f:
        f.write(svg)
    print(name, len(svg.encode()))
