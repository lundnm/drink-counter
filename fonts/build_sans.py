# Builds apps/drink-counter/fonts/dc-sans.woff2: Archivo SemiExpanded Bold,
# subset to what the app shows, plus a drawn check mark (U+2713).
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools import subset
src, out = sys.argv[1], sys.argv[2]
f = TTFont(src)
gs = f.getGlyphSet()
assert 'glyf' in f
pen = TTGlyphPen(gs)
# thick check mark, cap height ~690, advance 700
pts = [(70,360),(170,460),(290,250),(560,700),(660,610),(300,60)]
pen.moveTo(pts[0])
for p in pts[1:]: pen.lineTo(p)
pen.closePath()
g = pen.glyph()
name = 'checkmark'
f['glyf'][name] = g
f['hmtx'][name] = (720, 70)
order = f.getGlyphOrder()
if name not in order: order.append(name)
for t in f['cmap'].tables:
    if t.isUnicode(): t.cmap[0x2713] = name
f['maxp'].numGlyphs = len(order)
f.flavor = None
tmp = out + '.tmp.ttf'
f.save(tmp)
opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['kern','liga']; opts.name_IDs=['*']; opts.notdef_outline=True
ff = subset.load_font(tmp, opts)
s = subset.Subsetter(opts)
s.populate(unicodes=list(range(0x20,0x7f)) + [0xa0,0xb7,0xd7,0x2014,0x2013,0x2019,0x2026,0x2713,0x2212])
s.subset(ff)
subset.save_font(ff, out, opts)
import os; os.remove(tmp)
print('ok', os.path.getsize(out))
