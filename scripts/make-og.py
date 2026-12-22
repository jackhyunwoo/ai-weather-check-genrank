#!/usr/bin/env python3
"""Build-time Open Graph images (1200×630) from a JSON manifest.

Usage: python3 scripts/make-og.py <manifest.json> <out_dir>
Manifest: [{"file": "home", "kicker": "...", "title": "...", "sub": "..."}, ...]
"""
import json
import os
import sys
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont


@lru_cache(maxsize=32)
def load_font(path, size):
    """Cache font objects — loading 20-35 MB CJK fonts 800+ times per run was the build bottleneck."""
    return ImageFont.truetype(path, size)

PAPER = (242, 237, 225)
INK = (23, 22, 15)
INK2 = (74, 71, 59)
INK3 = (123, 117, 101)
RULE = (199, 189, 165)
RED = (178, 58, 34)

SERIF = "/usr/share/fonts/pickle-hwp/NotoSerifCJKkr-Regular.ttf"
SANS = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"
SERIF_ALT = "/usr/share/fonts/pickle-hwp/NotoSerifCJKkr-Regular.otf"
SANS_ALT = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf"


def pick(*paths):
    for p in paths:
        if os.path.exists(p):
            return p
    raise FileNotFoundError("no Korean font found")


def wrap(draw, text, font, max_w):
    lines = []
    for paragraph in text.split("\n"):
        words = paragraph.split(" ")
        cur = ""
        for w in words:
            trial = (cur + " " + w).strip()
            if draw.textlength(trial, font=font) <= max_w:
                cur = trial
            else:
                if cur:
                    lines.append(cur)
                # hard-break very long words
                if draw.textlength(w, font=font) <= max_w:
                    cur = w
                else:
                    chunk = ""
                    for ch in w:
                        if draw.textlength(chunk + ch, font=font) <= max_w:
                            chunk += ch
                        else:
                            lines.append(chunk)
                            chunk = ch
                    cur = chunk
        if cur:
            lines.append(cur)
    return lines


def fit_title(draw, text, font_path, max_w, max_h, start=84, min_size=40):
    size = start
    while size >= min_size:
        font = load_font(font_path, size)
        lines = wrap(draw, text, font, max_w)
        line_h = int(size * 1.26)
        if len(lines) * line_h <= max_h:
            return font, lines, line_h, size
        size -= 4
    font = load_font(font_path, min_size)
    return font, wrap(draw, text, font, max_w), int(min_size * 1.26), min_size


def main():
    manifest_path, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    items = json.load(open(manifest_path, encoding="utf-8"))
    serif_path = pick(SERIF, SERIF_ALT)
    sans_path = pick(SANS, SANS_ALT)
    W, H = 1200, 630

    for item in items:
        img = Image.new("RGB", (W, H), PAPER)
        d = ImageDraw.Draw(img)
        # masthead rule
        d.rectangle([0, 0, W, 10], fill=INK)
        d.text((64, 40), "AI는 날씨를 모른다", font=load_font(serif_path, 36), fill=INK, stroke_width=1, stroke_fill=INK)
        f_mono = load_font(sans_path, 22)
        right = "출처: GenRank.com"
        rw = d.textlength(right, font=f_mono)
        d.text((W - 64 - rw, 50), right, font=f_mono, fill=INK3)
        d.line([(64, 100), (W - 64, 100)], fill=RULE, width=2)

        # kicker
        f_kick = load_font(sans_path, 27)
        d.rectangle([64, 142, 78, 168], fill=RED)
        kick = item.get("kicker", "")
        d.text((94, 136), kick, font=f_kick, fill=RED)

        # title
        f_title, lines, line_h, size = fit_title(d, item.get("title", ""), serif_path, W - 128, 250, start=92 if len(item.get("title", "")) < 30 else 76)
        y = 190
        for ln in lines:
            d.text((64, y), ln, font=f_title, fill=INK, stroke_width=max(1, size // 40), stroke_fill=INK)
            y += line_h

        # sub
        f_sub = load_font(sans_path, 30)
        sub_lines = wrap(d, item.get("sub", ""), f_sub, W - 128)[:2]
        sy = max(y + 10, 470)
        for sl in sub_lines:
            d.text((64, sy), sl, font=f_sub, fill=INK2)
            sy += 42

        # footer
        d.line([(64, H - 78), (W - 64, H - 78)], fill=RULE, width=2)
        f_foot = load_font(sans_path, 22)
        d.text((64, H - 58), "GenRank.com 2026-52주 × Open-Meteo · AI 추천 순위는 품질·판매 순위가 아닙니다 · HW Dev", font=f_foot, fill=INK3)

        # corner stamp
        stamp = Image.new("RGBA", (170, 60), (0, 0, 0, 0))
        sd = ImageDraw.Draw(stamp)
        sd.rectangle([2, 2, 168, 58], outline=RED + (255,), width=3)
        f_st = load_font(serif_path, 26)
        sd.text((22, 12), "주말 결정판", font=f_st, fill=RED + (255,), stroke_width=1, stroke_fill=RED + (255,))
        stamp = stamp.rotate(-3, expand=1, resample=Image.BICUBIC)
        img.paste(stamp, (W - 260, 118), stamp)

        img.save(os.path.join(out_dir, item["file"] + ".png"), optimize=True)
    print(f"og: wrote {len(items)} images to {out_dir}")


if __name__ == "__main__":
    main()
