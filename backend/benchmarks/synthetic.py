from dataclasses import dataclass
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


FIELDS = ('testName', 'result', 'unit', 'referenceRange')


@dataclass
class Case:
    name: str
    image: Image.Image
    expected: list[dict[str, str]]
    cells: list[dict[str, tuple[float, float, float, float]]]
    angle: float

    def original_point(self, x, y):
        a = math.radians(self.angle)
        cx, cy = self.image.width/2, self.image.height/2
        return (math.cos(a)*(x-cx)-math.sin(a)*(y-cy)+cx,
                math.sin(a)*(x-cx)+math.cos(a)*(y-cy)+cy)


def font(size, family):
    paths = {'sans': ['C:/Windows/Fonts/arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],
             'mono': ['C:/Windows/Fonts/consola.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf']}
    for path in paths[family]:
        if Path(path).is_file():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def cases():
    # These invented nonclinical labels/values are evaluation truth, never an
    # extraction fallback. Different column positions, fonts, sizes and tilt.
    expected = [dict(zip(FIELDS, values)) for values in [
        ('ALPHA ASSAY', '8.40', 'qU/L', '5.00 - 15.00'),
        ('BETA PANEL', '31.80', 'zU/mL', '20.0 - 40.0'),
        ('GAMMA INDEX', '0.06', 'aU/L', '0.01 - 0.09'),
        ('DELTA MARKER', '<2.70', 'qU/mL', '1.00 - 5.00'),
        ('EPSILON LEVEL', '17.00', 'zU/L', '10.00 - 25.00'),
        ('ZETA ASSAY', '48.60', 'aU/mL', '40.0 - 60.0'),
    ]]
    settings = [
        ('clear_explicit', 20, 'sans', False, 0, False),
        ('compact_unheaded', 14, 'mono', True, 0, True),
        ('tilted_explicit', 18, 'sans', False, 6, False),
        ('tilted_unheaded', 16, 'mono', True, -5, True),
    ]
    for name, size, family, unheaded, angle, ruled in settings:
        image = Image.new('RGB', (1100, 460), 'white')
        draw = ImageDraw.Draw(image)
        face = font(size, family)
        columns = [75, 425, 575, 800] if unheaded else [75, 390, 560, 775]
        headings = ['TEST', 'RESULT', '' if unheaded else 'UNIT', 'REFERENCE VALUE' if unheaded else 'REFERENCE RANGE']
        for x, title in zip(columns, headings):
            draw.text((x, 65), title, fill='#252525', font=face)
        if unheaded:
            draw.text((710, 65), 'FLAG', fill='#252525', font=face)
        if ruled:
            draw.line((65, 91, 1040, 91), fill='#666666', width=1)
        regions = []
        for index, row in enumerate(expected):
            y = 111 + index*44
            right = [columns[1]-25, columns[2]-20, (710 if unheaded else columns[3])-20, 1040]
            regions.append({key: (x-6, y-5, edge, y+size+12) for key, x, edge in zip(FIELDS, columns, right)})
            for field, x in zip(FIELDS, columns):
                draw.text((x, y), row[field], font=face, fill='#303030')
        if angle:
            image = image.rotate(angle, Image.Resampling.BICUBIC, expand=False, fillcolor='white')
        yield Case(name, image, expected, regions, angle)
