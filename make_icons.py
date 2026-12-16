#!/usr/bin/env python3
"""Create Lupa's transparent logo and app icons. Requires Pillow and numpy.

Run: python3 make_icons.py [source image]
The white connected to the image edge is removed; enclosed white details remain.
Maskable and Apple icons use white backgrounds for platform compatibility.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

src = sys.argv[1] if len(sys.argv) > 1 else 'assets/lupa-logo-new.png'
im = Image.open(src).convert('RGB')
a = np.asarray(im)
# Flood-fill only near-white pixels connected to the image edge, leaving
# the enclosed book pages and magnifying glass white.
white = (a.min(axis=2) >= 238).astype('uint8') * 255
mask = Image.fromarray(white, 'L').copy()
ImageDraw.floodfill(mask, (0, 0), 128, thresh=0)
external = np.asarray(mask) == 128
alpha = np.where(external, 0, 255).astype('uint8')
rgba = Image.fromarray(np.dstack((a, alpha)), 'RGBA')
bbox = rgba.getbbox()
logo = rgba.crop(bbox)
# The book's pages are open at the centre, so they are not enclosed regions.
# Place white behind the page area before compositing the original linework.
w, h = logo.size
pages = Image.new('RGBA', logo.size, (0, 0, 0, 0))
def curve(p0, p1, p2):
    return [((1-t)**2*p0[0]+2*(1-t)*t*p1[0]+t*t*p2[0], (1-t)**2*p0[1]+2*(1-t)*t*p1[1]+t*t*p2[1]) for t in (i/40 for i in range(41))]
upper = curve((.15,.01), (.39,.04), (.5,.23)) + curve((.5,.23), (.61,.04), (.85,.01))
ImageDraw.Draw(pages).polygon([(int(x*w), int(y*h)) for x, y in upper + [(.85,.79),(.5,.96),(.15,.79)]], fill=(255,255,255,255))
pages.alpha_composite(logo)
logo = pages
logo.thumbnail((1295, 1024), Image.Resampling.LANCZOS)
logo.save('lupa-logo.png', optimize=True)

def icon(size, fraction, background):
    image = Image.new('RGBA', (size, size), background)
    mark = logo.copy()
    mark.thumbnail((round(size * fraction), round(size * fraction)), Image.Resampling.LANCZOS)
    image.alpha_composite(mark, ((size-mark.width)//2, (size-mark.height)//2))
    return image

icon(512, .84, (0, 0, 0, 0)).save('icon-512.png', optimize=True)
icon(192, .84, (0, 0, 0, 0)).save('icon-192.png', optimize=True)
icon(64, .9, (0, 0, 0, 0)).save('favicon-32.png', optimize=True)
icon(512, .62, (255, 255, 255, 255)).convert('RGB').save('icon-maskable-512.png', optimize=True)
icon(180, .84, (255, 255, 255, 255)).convert('RGB').save('apple-touch-icon.png', optimize=True)
print('Created transparent logo and icons; maskable and Apple icons have white backgrounds.')
