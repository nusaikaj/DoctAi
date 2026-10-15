"""Bounded local OCR re-reads. No dictionaries, digit repair or clinical rules.

Every view is sampled from the original pixels using one similarity transform.
Raw detections survive unchanged; new boxes map back to original coordinates.
"""
import math
import re
from statistics import median
from time import monotonic

import numpy as np
from PIL import Image

from .ocr import detect, MAX_DETECTIONS
from .parser import (find_layout, table_body, add_implicit_unit_column, column_boundaries,
                     bounds, height, center_y, project, parse_table, normalized, can_join, unit_shaped, MIN_CONFIDENCE)
from .schemas import ExtractedField, FieldReading

MAX_REGION_READS = 40
MAX_REFINEMENT_SECONDS = 100
MAX_VIEW_PIXELS = 4_000_000


def view(image, region, slope, scale):
    """Return aspect-preserving sampled pixels and exact output→original map."""
    left, top, right, bottom = region
    if right <= left or bottom <= top:
        raise ValueError("invalid_region")
    scale = min(scale, math.sqrt(MAX_VIEW_PIXELS / ((right-left)*(bottom-top))))
    size = (max(1, math.ceil((right-left)*scale)), max(1, math.ceil((bottom-top)*scale)))
    angle = math.atan(slope)
    c, s = math.cos(angle), math.sin(angle)
    def original(x, y):
        u, v = left + x/scale, top + y/scale
        return c*u-s*v, s*u+c*v
    ox, oy = original(0, 0)
    pixels = Image.fromarray(image).transform(size, Image.Transform.AFFINE,
        (c/scale, -s/scale, ox, s/scale, c/scale, oy),
        resample=Image.Resampling.BICUBIC, fillcolor=(255, 255, 255))
    return np.array(pixels), original


def read_view(reader, image, region, slope, scale, method, prefix):
    pixels, original = view(image, region, slope, scale)
    if method == "region" and int(pixels.max()) - int(pixels.min()) < 2:
        return []  # Uniform empty pixels must not be sent to the recognizer.
    h, w = image.shape[:2]
    output = []
    # A field region already has a geometrically established boundary. Reading
    # it as one line avoids the text detector dropping tiny digits/dots/dashes.
    for d in detect(reader, pixels, recognition_only=method == "region"):
        points = [original(x, y) for x, y in d.bbox]
        xs, ys = zip(*points)
        if min(xs) >= w or max(xs) <= 0 or min(ys) >= h or max(ys) <= 0:
            continue
        output.append(d.model_copy(update={"id": f"{prefix}-{d.id}", "bbox": points, "method": method}))
    return output


def table_region(layout):
    body = table_body(layout)
    points = [d for line in [layout.groups[layout.header_index]] + body for d in line]
    h = median(height(d) for d in points)
    return (min(bounds(d)[0] for d in points)-h, min(bounds(d)[1] for d in points)-h,
            max(bounds(d)[2] for d in points)+h, max(bounds(d)[3] for d in points)+h)


def reading(sources):
    return FieldReading(normalized_text=normalized(sources), sources=sources)


def reconcile(key, candidates, slope):
    """Any substantive cross-view disagreement stays blank, even at high confidence."""
    readings = [reading(sources) for sources in candidates if sources]
    sources = list({d.id: d for r in readings for d in r.sources}.values())
    if not sources:
        return ExtractedField()
    if len({r.normalized_text for r in readings}) > 1:
        return ExtractedField(flag="disagreement", sources=sources, readings=readings)
    value = readings[0].normalized_text
    # An incomplete numeric token cannot be made valid by inventing punctuation.
    if key == "result" and (unit_shaped(value) or ((any(c.isdigit() for c in value) or not any(c.isalpha() for c in value))
                            and not re.fullmatch(r"[<>≤≥]?\s*[+-]?\d+(?:\.\d+)?", value))):
        return ExtractedField(flag="ambiguous", sources=sources, readings=readings)
    usable = [r for r in readings if can_join(key, r.sources, slope)]
    if not usable:
        return ExtractedField(flag="ambiguous", sources=sources, readings=readings)
    if not any(all(d.confidence >= MIN_CONFIDENCE for d in r.sources) for r in usable):
        return ExtractedField(flag="low_confidence", sources=sources, readings=readings)
    return ExtractedField(value=value, flag=None, sources=sources, readings=readings)


def refine_report(reader, image, detections, rows, status, warnings, *, table_scale=2., reread=True, deskew=True):
    started = monotonic()
    layout = find_layout(detections, [])
    if not layout:
        return detections, rows, status, warnings
    # Rotate only when independently recognized headers support the angle.
    slope = layout.slope if deskew else 0.
    region = table_region(layout)
    if not deskew:
        pts = [d for line in layout.groups[layout.header_index:] for d in line]
        originals = {d.id: d for d in detections}
        pts = [originals[d.id] for d in pts]
        pad = median(height(d) for d in pts)
        region = (min(bounds(d)[0] for d in pts)-pad, min(bounds(d)[1] for d in pts)-pad,
                  max(bounds(d)[2] for d in pts)+pad, max(bounds(d)[3] for d in pts)+pad)
    table = read_view(reader, image, region, slope, table_scale, "table", "t")
    all_detections = detections + table
    if len(all_detections) > MAX_DETECTIONS:
        warnings.append("refinement_detection_limit")
        return detections, rows, status, warnings
    table_rows, _ = parse_table(table, rows[0].source_attachment_id if rows else "", image.shape[1], join_tokens=True)
    refined_layout = find_layout(table, [])
    # A second view cannot silently replace an ambiguous/unsupported layout.
    chosen_layout = refined_layout or layout
    chosen = table_rows if table_rows and refined_layout else parse_table(detections, rows[0].source_attachment_id if rows else "", image.shape[1], join_tokens=True)[0]
    if not chosen:
        return all_detections, rows, status, warnings
    body = table_body(chosen_layout)
    columns = add_implicit_unit_column(chosen_layout.columns, body, [])
    edges = column_boundaries(columns, body, image.shape[1])
    projected_passes = [project(detections, chosen_layout.slope), project(table, chosen_layout.slope)]
    originals = {d.id: d for d in all_detections}
    row_centers = []
    for row in chosen:
        tokens = [d for f in row.fields.values() for d in f.sources]
        row_centers.append(median(center_y(d) for d in project(tokens, chosen_layout.slope)))
    count = 0
    for ri, row in enumerate(chosen):
        cy = row_centers[ri]
        row_sources = [d for f in row.fields.values() for d in f.sources]
        rh = median(height(d) for d in project(row_sources, chosen_layout.slope))
        top = max(cy-rh*.85, (row_centers[ri-1]+cy)/2 if ri else -math.inf)
        bottom = min(cy+rh*.85, (row_centers[ri+1]+cy)/2 if ri+1 < len(chosen) else math.inf)
        for ci, column in enumerate(columns):
            key = column.name
            if key == "flag":
                continue
            left, right = edges[ci:ci+2]
            candidates = []
            crossed = False
            for passed in projected_passes:
                selected = sorted([d for d in passed if top < center_y(d) < bottom
                                   and bounds(d)[2] > left and bounds(d)[0] < right], key=lambda d: bounds(d)[0])
                crossed |= any(bounds(d)[0] < left or bounds(d)[2] > right for d in selected)
                candidates.append([originals[d.id] for d in selected])
            # Re-read uncertain fields and all numerical/unit fields, including
            # high-confidence mistakes. Cap local work, never borrow nearby rows.
            uncertain = not row.fields[key].value or len({normalized(s) for s in candidates if s}) > 1
            if reread and (uncertain or key != "testName") and not crossed:
                if count < MAX_REGION_READS and monotonic()-started < MAX_REFINEMENT_SECONDS:
                    targeted = read_view(reader, image, (left, top, right, bottom), chosen_layout.slope,
                                         3., "region", f"r{ri}-{key}")
                    if len(all_detections)+len(targeted) <= MAX_DETECTIONS:
                        all_detections.extend(targeted)
                        candidates.append(sorted(targeted, key=lambda d: bounds(project([d], chosen_layout.slope)[0])[0]))
                    else:
                        warnings.append("refinement_detection_limit")
                    count += 1
                elif "refinement_budget_reached" not in warnings:
                    warnings.append("refinement_budget_reached")
            row.fields[key] = reconcile(key, candidates, chosen_layout.slope)
            if key == "unit" and not column.sources and row.fields[key].value and not unit_shaped(row.fields[key].value):
                row.fields[key].value = ""
                row.fields[key].flag = "ambiguous"
            if crossed:
                row.fields[key].value = ""
                row.fields[key].flag = "ambiguous"
    warnings.append("local_geometry_reread_completed")
    return all_detections, chosen, "drafts", list(dict.fromkeys(warnings))


def extract_enhanced(reader, image, attachment_id, **kwargs):
    detections = detect(reader, image)
    warnings = []
    rows, status = parse_table(detections, attachment_id, image.shape[1], diagnostics=warnings)
    result = refine_report(reader, image, detections, rows, status, warnings, **kwargs)
    for row in result[1]:
        row.source_attachment_id = attachment_id
    return result
