"""Run with python -m backend.benchmarks.evaluate. Synthetic images only."""
import argparse
import json
import os
from time import perf_counter
from pathlib import Path

import numpy as np
from PIL import Image

from backend.benchmarks.synthetic import cases, FIELDS
from backend.ocr import create_reader, detect
from backend.parser import parse_table, bounds


def norm(text):
    return ' '.join(text.split())


def metrics(case, detections, rows):
    raw_cells = [[[] for _ in FIELDS] for _ in case.expected]
    for detection in detections:
        x1, y1, x2, y2 = bounds(detection)
        x, y = case.original_point((x1+x2)/2, (y1+y2)/2)
        for index, regions in enumerate(case.cells):
            for fi, key in enumerate(FIELDS):
                left, top, right, bottom = regions[key]
                if left <= x <= right and top <= y <= bottom:
                    raw_cells[index][fi].append((x, detection.text))
    raw_exact = sum(norm(' '.join(text for _, text in sorted(raw_cells[i][fi]))) == norm(row[key])
                    for i, row in enumerate(case.expected) for fi, key in enumerate(FIELDS))
    raw_missing = sum(not cell for row in raw_cells for cell in row)
    matched = {}
    extra = 0
    for row in rows:
        sources = row.fields['testName'].sources
        if not sources:
            extra += 1; continue
        source = sources[0]
        x1,y1,x2,y2 = bounds(source)
        _, y = case.original_point((x1+x2)/2, (y1+y2)/2)
        index = min(range(len(case.cells)), key=lambda i: abs(y-(case.cells[i]['testName'][1]+case.cells[i]['testName'][3])/2))
        region = case.cells[index]['testName']
        if not region[1] <= y <= region[3] or index in matched:
            extra += 1; continue
        matched[index] = row
    by_field = {key: {'correct': 0, 'wrong': 0, 'blank': 0} for key in FIELDS}
    reviewable_correct = 0
    parser_blank_despite_correct_raw = 0
    for i, expected in enumerate(case.expected):
        for key in FIELDS:
            value = matched[i].fields[key].value if i in matched else ''
            bucket = 'blank' if not value else 'correct' if norm(value) == norm(expected[key]) else 'wrong'
            by_field[key][bucket] += 1
            fi = FIELDS.index(key)
            raw_value = norm(' '.join(text for _, text in sorted(raw_cells[i][fi])))
            parser_blank_despite_correct_raw += bool(not value and raw_value == norm(expected[key]))
            if i in matched:
                field = matched[i].fields[key]
                alternatives = [r.normalized_text for r in field.readings] or [norm(' '.join(d.text for d in field.sources))]
                reviewable_correct += any(norm(candidate) == norm(expected[key]) for candidate in alternatives)
    return {'total': len(case.expected)*4, 'raw_exact': raw_exact, 'raw_missing': raw_missing,
            'correct': sum(v['correct'] for v in by_field.values()), 'wrong': sum(v['wrong'] for v in by_field.values()),
            'blank': sum(v['blank'] for v in by_field.values()), 'extra_rows': extra, 'by_field': by_field,
            'reviewable_correct': reviewable_correct, 'parser_blank_despite_correct_raw': parser_blank_despite_correct_raw}


def run(output=None, modes=('baseline', 'enlarge'), repeats=1):
    os.environ['DOCTAI_ALLOW_MODEL_DOWNLOADS'] = '0'
    start = perf_counter(); reader = create_reader(); startup = perf_counter()-start
    detect(reader, np.full((120, 240, 3), 255, dtype=np.uint8))  # Separate warm-up.
    results = []
    for repeat in range(repeats):
        for case in cases():
            base = np.array(case.image)
            for mode in modes:
                start = perf_counter()
                if mode == 'baseline':
                    detections = detect(reader, base)
                elif mode == 'enlarge':
                    expanded = np.array(case.image.resize((case.image.width*2, case.image.height*2), Image.Resampling.BICUBIC))
                    detections = [d.model_copy(update={'bbox': [(x/2, y/2) for x,y in d.bbox]}) for d in detect(reader, expanded)]
                elif mode in ('enhanced', 'deskew', 'table_enlarge'):
                    from backend.refinement import extract_enhanced
                    options = {'table_scale': 1., 'reread': False} if mode == 'deskew' else {'deskew': False, 'reread': False} if mode == 'table_enlarge' else {}
                    detections, rows, status, _ = extract_enhanced(reader, base, 'synthetic', **options)
                else:
                    raise ValueError('unknown synthetic evaluation mode')
                if mode in ('baseline', 'enlarge'):
                    rows, status = parse_table(detections, 'synthetic', case.image.width)
                entry = {'layout': case.name, 'mode': mode, 'repeat': repeat, 'seconds': round(perf_counter()-start, 3),
                         'status': status, **metrics(case, [d for d in detections if d.method == 'original'], rows)}
                results.append(entry)
                print(json.dumps(entry), flush=True)
                if output:
                    Path(output).write_text(json.dumps({'model_initialization_seconds': round(startup, 3),
                        'repeats': repeats, 'cpu_threads': os.environ.get('DOCTAI_OCR_THREADS', '4'), 'results': results}, indent=2), encoding='utf-8')
    report = {'model_initialization_seconds': round(startup, 3), 'repeats': repeats, 'results': results}
    if output:
        Path(output).write_text(json.dumps(report, indent=2), encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output')
    parser.add_argument('--modes', nargs='+', default=['baseline', 'enlarge'])
    parser.add_argument('--repeats', type=int, default=1)
    args = parser.parse_args()
    run(args.output, tuple(args.modes), args.repeats)
