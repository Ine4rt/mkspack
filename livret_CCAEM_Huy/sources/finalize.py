# met chaque page au format A5 exact (148 x 210 mm)
import sys
from pypdf import PdfReader, PdfWriter
A5 = (148 / 25.4 * 72, 210 / 25.4 * 72)
r = PdfReader(sys.argv[1]); w = PdfWriter()
for pg in r.pages:
    pg.scale_to(*A5); w.add_page(pg)
w.write(sys.argv[2])
