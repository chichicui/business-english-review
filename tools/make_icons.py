# -*- coding: utf-8 -*-
"""生成应用图标（PNG + SVG）。运行：python tools/make_icons.py"""
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'icons')
os.makedirs(OUT, exist_ok=True)


def find_font():
    candidates = [
        r'C:\Windows\Fonts\msyhbd.ttc',
        r'C:\Windows\Fonts\msyh.ttc',
        r'C:\Windows\Fonts\simhei.ttf',
        r'C:\Windows\Fonts\segoeuib.ttf',
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


FONT_PATH = find_font()


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def make_icon(size, maskable=False, out_name=None):
    # 渐变背景：#17b39e -> #087262（左上 -> 右下）
    img = Image.new('RGB', (size, size), '#0c8f7c')
    px = img.load()
    c1, c2 = (23, 179, 158), (7, 108, 94)
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = lerp(c1, c2, t)

    # 柔和光晕
    glow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    r = int(size * 0.46)
    gd.ellipse([int(size * 0.56) - r, int(size * -0.12) - r, int(size * 0.56) + r, int(size * -0.12) + r], fill=(255, 255, 255, 34))
    glow = glow.filter(ImageFilter.GaussianBlur(max(2, size // 22)))
    img = Image.alpha_composite(img.convert('RGBA'), glow)

    d = ImageDraw.Draw(img)
    glyph = '\u8bb0'  # 记
    ratio = 0.46 if not maskable else 0.40
    font_size = int(size * ratio)
    if FONT_PATH:
        font = ImageFont.truetype(FONT_PATH, font_size)
    else:
        font = ImageFont.load_default()
    bbox = d.textbbox((0, 0), glyph, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x = (size - tw) / 2 - bbox[0]
    y = (size - th) / 2 - bbox[1] - size * 0.015
    # 文字阴影
    sh = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.text((x + size * 0.012, y + size * 0.02), glyph, font=font, fill=(0, 40, 32, 90))
    sh = sh.filter(ImageFilter.GaussianBlur(max(1, size // 60)))
    img = Image.alpha_composite(img, sh)
    d = ImageDraw.Draw(img)
    d.text((x, y), glyph, font=font, fill=(255, 255, 255, 255))

    # 底部小装饰：三颗圆点（像卡片进度）
    dot_y = int(size * (0.845 if not maskable else 0.78))
    dot_r = max(2, int(size * 0.018))
    for i, dx in enumerate([-size * 0.035, 0, size * 0.035]):
        cx = int(size / 2 + dx)
        alpha = 235 if i < 2 else 140
        d.ellipse([cx - dot_r, dot_y - dot_r, cx + dot_r, dot_y + dot_r], fill=(255, 255, 255, alpha))

    out = os.path.join(OUT, out_name or f'icon-{size}.png')
    img.convert('RGB').save(out, 'PNG', optimize=True)
    print('wrote', out, os.path.getsize(out), 'bytes')


def main():
    make_icon(192, out_name='icon-192.png')
    make_icon(512, out_name='icon-512.png')
    make_icon(180, out_name='icon-180.png')
    make_icon(512, maskable=True, out_name='icon-maskable-512.png')

    svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#17b39e"/>
      <stop offset="1" stop-color="#087262"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#g)"/>
  <circle cx="96" cy="10" r="44" fill="#ffffff" opacity="0.1"/>
  <text x="64" y="82" text-anchor="middle" font-family="'PingFang SC','Microsoft YaHei','Noto Sans SC',sans-serif" font-size="62" font-weight="800" fill="#ffffff">记</text>
  <circle cx="50" cy="108" r="3" fill="#ffffff"/>
  <circle cx="64" cy="108" r="3" fill="#ffffff"/>
  <circle cx="78" cy="108" r="3" fill="#ffffff" opacity="0.6"/>
</svg>
'''
    with open(os.path.join(OUT, 'icon.svg'), 'w', encoding='utf-8') as f:
        f.write(svg)
    print('wrote icon.svg')


if __name__ == '__main__':
    main()
