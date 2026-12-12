#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""產生可無縫重複的紙紋磚（只用 Python 標準庫）。只需跑一次，產物進版控。

    python3 scripts/make-paper.py

目標是和選定的 demo（demos/demo-a2-pencil.html）的紙「並排分不出來」。demo 的 --noise 是：

    <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/>
    <feColorMatrix values="0 0 0 0 .38  0 0 0 0 .33  0 0 0 0 .27  0 0 0 .7 -.24"/>   （160×160 的磚）

這支腳本照 SVG 規格的參考演算法重算同一張雜訊（seed 0、只取 alpha 聲道），所以：
  * 雜訊 n 是集中在 0.5 附近的 Perlin 雜訊（標準差約 0.11），不是 0–1 均勻亂數。
    舊版用均勻亂數再疊 2×2 粗顆粒，起伏是 demo 的兩倍，看起來像砂紙。
  * 濾鏡預設在 linearRGB 運算，所以矩陣裡的 (.38,.33,.27) 換回 sRGB 是 rgb(166,155,141)，
    不是 rgb(97,84,69)。舊版直接當 sRGB 用，顆粒顏色深了一倍，整站偏灰。
    深色同理：(.8,.86,.96) → rgb(231,238,251)。
  * alpha = clamp(0.7·n − 0.24)（深色 0.45·n − 0.2），和 demo 相同：淺色平均約 11%、深色約 4%。

磚的大小是 80 CSS px（demo 是 160；0.85×80＝68 個整數週期，一樣能無縫相接，這種細雜訊看不出重複），
每個主題輸出三種密度，讓 1x／2x／3x 螢幕都是「一個裝置像素對一個圖檔像素」，顆粒和 demo 一樣細：

    img/paper-light-1x.png   80×80     img/paper-dark-1x.png
    img/paper-light.png     160×160    img/paper-dark.png       （2x，預設）
    img/paper-light-3x.png  240×240    img/paper-dark-3x.png

CSS 用法（tokens.css 依螢幕密度把 --noise 指到對應的檔）：

    background: var(--noise) 0 0/80px, var(--sky-bot);

對比保險：alpha 設了上限（alpha_cap() 依底色自動算），讓次要文字 --text-soft 就算壓在紙紋最深（深色模式是最亮）的
那一個像素上，對比仍 ≥ 4.5（WCAG AA）。腳本最後會印出實際的最差對比。
PNG 用索引色＋tRNS（單一顏色、alpha 量化成 4/255 一階），檔案比 RGBA 小很多。
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TILE = 80            # 磚大小（CSS px）
SCALES = ((1, "-1x"), (2, ""), (3, "-3x"))     # 輸出密度與檔名後綴
BASE_FREQ = 0.85
OCTAVES = 2
ALPHA_STEP = 4       # alpha 量化（0–255 的級距）

# ---- SVG 規格的 feTurbulence 參考實作（只留 fractalNoise＋stitchTiles 需要的部分） ----
RAND_M, RAND_A, RAND_Q, RAND_R = 2147483647, 16807, 127773, 2836
BSIZE, BM, PERLIN_N = 0x100, 0xFF, 0x1000


def _rand(seed):
    r = RAND_A * (seed % RAND_Q) - RAND_R * (seed // RAND_Q)
    return r + RAND_M if r <= 0 else r


def _init(seed):
    seed = -(seed % (RAND_M - 1)) + 1 if seed <= 0 else min(seed, RAND_M - 1)
    lattice = list(range(BSIZE))
    grad = [[None] * (BSIZE + BSIZE + 2) for _ in range(4)]
    for k in range(4):
        for i in range(BSIZE):
            v = []
            for _ in range(2):
                seed = _rand(seed)
                v.append(((seed % (BSIZE + BSIZE)) - BSIZE) / BSIZE)
            s = math.hypot(v[0], v[1]) or 1.0
            grad[k][i] = (v[0] / s, v[1] / s)
    for i in range(BSIZE - 1, 0, -1):
        seed = _rand(seed)
        j = seed % BSIZE
        lattice[i], lattice[j] = lattice[j], lattice[i]
    lattice = lattice + lattice + lattice[:2]
    for k in range(4):
        for i in range(BSIZE + 2):
            grad[k][BSIZE + i] = grad[k][i]
    return lattice, grad


def _noise2(lattice, grad, x, y, wrap_x, wrap_y, w, h):
    t = x + PERLIN_N
    bx0 = int(t); bx1 = bx0 + 1; rx0 = t - int(t); rx1 = rx0 - 1.0
    t = y + PERLIN_N
    by0 = int(t); by1 = by0 + 1; ry0 = t - int(t); ry1 = ry0 - 1.0
    if bx0 >= wrap_x: bx0 -= w
    if bx1 >= wrap_x: bx1 -= w
    if by0 >= wrap_y: by0 -= h
    if by1 >= wrap_y: by1 -= h
    bx0 &= BM; bx1 &= BM; by0 &= BM; by1 &= BM
    i, j = lattice[bx0], lattice[bx1]
    b00, b10, b01, b11 = lattice[i + by0], lattice[j + by0], lattice[i + by1], lattice[j + by1]
    sx = rx0 * rx0 * (3.0 - 2.0 * rx0)
    sy = ry0 * ry0 * (3.0 - 2.0 * ry0)
    q = grad[b00]; u = rx0 * q[0] + ry0 * q[1]
    q = grad[b10]; v = rx1 * q[0] + ry0 * q[1]
    a = u + sx * (v - u)
    q = grad[b01]; u = rx0 * q[0] + ry1 * q[1]
    q = grad[b11]; v = rx1 * q[0] + ry1 * q[1]
    b = u + sx * (v - u)
    return a + sy * (b - a)


def noise_field(scale):
    """回傳 (TILE·scale)² 的 n（0–1），左右、上下可無縫相接。"""
    lattice, grad = _init(0)
    g = grad[3]                                   # alpha 聲道
    lo, hi = math.floor(TILE * BASE_FREQ) / TILE, math.ceil(TILE * BASE_FREQ) / TILE
    freq = lo if (lo and BASE_FREQ / lo < hi / BASE_FREQ) else hi      # 調成磚寬的整數倍週期
    size = TILE * scale
    out = []
    for py in range(size):
        row = []
        for px in range(size):
            x, y = (px + 0.5) / scale * freq, (py + 0.5) / scale * freq
            w = h = int(TILE * freq + 0.5)
            wrap_x = wrap_y = PERLIN_N + w
            total, ratio = 0.0, 1.0
            for _ in range(OCTAVES):
                total += _noise2(lattice, g, x, y, wrap_x, wrap_y, w, h) / ratio
                x *= 2; y *= 2; ratio *= 2
                w *= 2; h *= 2
                wrap_x = 2 * wrap_x - PERLIN_N; wrap_y = 2 * wrap_y - PERLIN_N
            row.append(min(1.0, max(0.0, (total + 1.0) / 2.0)))
        out.append(row)
    return out


# ---- 顏色與對比 ----
def lin_to_srgb(v):
    v = v * 12.92 if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
    return int(round(min(1.0, max(0.0, v)) * 255))


def _lum(rgb):
    f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(rgb[0] / 255) + 0.7152 * f(rgb[1] / 255) + 0.0722 * f(rgb[2] / 255)


def contrast(fg, bg):
    a, b = _lum(fg), _lum(bg)
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


def over(grain, alpha, base):
    return tuple(base[i] + (grain[i] - base[i]) * alpha for i in range(3))


def hexrgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


# ---- PNG（索引色＋tRNS） ----
def png_indexed(size, rgb, alphas, rows):
    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + bytes(r) for r in rows)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 3, 0, 0, 0))
            + chunk(b"PLTE", bytes(rgb) * len(alphas))
            + chunk(b"tRNS", bytes(alphas))
            + chunk(b"IDAT", zlib.compress(raw, 9))
            + chunk(b"IEND", b""))


def alpha_cap(rgb, text_soft, bases):
    """alpha 最高能到多少（量化後），次要文字在每個底色上仍 ≥ 4.5。"""
    q = 255 // ALPHA_STEP
    while q > 0 and min(contrast(hexrgb(text_soft), over(rgb, q * ALPHA_STEP / 255, hexrgb(b))) for b in bases) < 4.5:
        q -= 1
    return q * ALPHA_STEP / 255


def make(name, lin_rgb, gain, offset, text_soft, bases, field):
    rgb = tuple(lin_to_srgb(v) for v in lin_rgb)
    cap = alpha_cap(rgb, text_soft, bases)
    size = len(field)
    rows, used, total = [], set(), 0
    for frow in field:
        row = []
        for n in frow:
            a = min(cap, max(0.0, gain * n + offset))
            q = int(round(a * 255 / ALPHA_STEP))
            row.append(q); used.add(q); total += q * ALPHA_STEP
        rows.append(row)
    alphas = [min(255, i * ALPHA_STEP) for i in range(max(used) + 1)]
    data = png_indexed(size, rgb, alphas, rows)
    path = os.path.join(ROOT, "img", name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    amax = alphas[-1] / 255
    worst = min((contrast(hexrgb(text_soft), over(rgb, amax, hexrgb(b))), b) for b in bases)
    print("%s  %d×%d  %.1f KB  顆粒 rgb%s  alpha 平均 %.1f%%、最高 %.1f%%  次要文字最差對比 %.2f（底色 %s）"
          % (os.path.relpath(path, ROOT), size, size, len(data) / 1024, rgb,
             total / (size * size) / 2.55, amax * 100, worst[0], worst[1]))
    if worst[0] < 4.5:
        raise SystemExit("對比不足 4.5")


def main():
    for scale, suffix in SCALES:
        field = noise_field(scale)
        # bases＝鋪紙紋又會放次要文字的底色：--sky-bot（頁面、面板）、--sky-top（頁首）、--drift（分頁列）
        make("paper-light%s.png" % suffix, (0.38, 0.33, 0.27), 0.70, -0.24, "#535968", ("#F6F1E6", "#F3EDDF", "#FBF8F0"), field)
        make("paper-dark%s.png" % suffix, (0.80, 0.86, 0.96), 0.45, -0.20, "#C9D1DD", ("#334154", "#2E3A4C", "#3A485D"), field)


if __name__ == "__main__":
    main()
