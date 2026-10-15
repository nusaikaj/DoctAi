"""Conservative layout parsing, separate from OCR and medical interpretation.

Geometry may be deskewed for grouping; returned evidence is always the original
detection. Only header vocabulary is matched approximately. Body text is never
corrected, split into guessed values, or medically interpreted. Opt-in token
joining permits only nearby name words and ranges with an observed delimiter.
"""
from dataclasses import dataclass
import math
import re
from statistics import median
from uuid import uuid4

from .schemas import Detection, DraftRow, ExtractedField, FieldReading, FIELDS

MIN_CONFIDENCE = .65
HEADERS = {
    "testName": {"test", "test name", "investigation", "parameter", "analyte"},
    "result": {"result", "results", "value", "observed value"},
    "unit": {"unit", "units"},
    "flag": {"flag", "flags"},  # A separate column, never a result/unit/range.
    "referenceRange": {"reference range", "reference interval", "reference value",
                       "reference values", "reference", "ref range", "ref value",
                       "normal range", "biological reference interval"},
}


def bounds(d: Detection) -> tuple[float, float, float, float]:
    xs, ys = zip(*d.bbox)
    return min(xs), min(ys), max(xs), max(ys)


def center_y(d: Detection) -> float:
    _, top, _, bottom = bounds(d)
    return (top + bottom) / 2


def height(d: Detection) -> float:
    return max(1., bounds(d)[3] - bounds(d)[1])


def center_x(d: Detection) -> float:
    left, _, right, _ = bounds(d)
    return (left + right) / 2


def lines(detections: list[Detection]) -> list[list[Detection]]:
    groups: list[list[Detection]] = []
    for d in sorted(detections, key=center_y):
        if groups:
            group = groups[-1]
            tolerance = .4 * min(height(d), median(height(item) for item in group))
            if abs(center_y(d) - median(center_y(item) for item in group)) <= tolerance:
                group.append(d)
                continue
        groups.append([d])
    return [sorted(group, key=lambda d: bounds(d)[0]) for group in groups]


def compact(text: str) -> str:
    return re.sub(r"[^a-z]", "", text.lower())


def edit_distance(a: str, b: str) -> int:
    previous = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        current = [i]
        for j, y in enumerate(b, 1):
            current.append(min(current[-1] + 1, previous[j] + 1, previous[j - 1] + (x != y)))
        previous = current
    return previous[-1]


def match_header(text: str) -> tuple[str, bool] | None:
    """Unique vocabulary match; bool indicates exact spelling, not confidence."""
    word = compact(text)
    if len(word) < 3 or len(word) > 35:
        return None
    exact = [field for field, aliases in HEADERS.items() if word in {compact(a) for a in aliases}]
    if len(exact) == 1:
        return exact[0], True
    matches = set()
    for field, aliases in HEADERS.items():
        for alias in aliases:
            target = compact(alias)
            limit = 1 if len(target) < 10 else 2
            if abs(len(word) - len(target)) <= limit and edit_distance(word, target) <= limit:
                matches.add(field)
    return (matches.pop(), False) if len(matches) == 1 else None


@dataclass
class Column:
    name: str
    left: float
    right: float
    sources: list[Detection]
    strong: bool = True


def header_columns(line: list[Detection]) -> list[Column] | str | None:
    columns = []
    index = 0
    while index < len(line):
        candidates = []
        for length in (3, 2, 1):
            parts = line[index:index + length]
            if len(parts) != length:
                continue
            # Join nearby HEADER tokens only, including split words. Data
            # cells below are never repaired by header vocabulary matching.
            h = median(height(d) for d in parts)
            if any(bounds(b)[0] - bounds(a)[2] > 2 * h for a, b in zip(parts, parts[1:])):
                continue
            match = match_header(" ".join(d.text for d in parts))
            if match:
                field, exact = match
                candidates.append((exact, length, field, parts))
        if not candidates:
            return None
        exact, length, field, parts = max(candidates, key=lambda item: (item[0], item[1]))
        columns.append(Column(field, min(bounds(d)[0] for d in parts), max(bounds(d)[2] for d in parts),
                              parts, exact and all(d.confidence >= MIN_CONFIDENCE for d in parts)))
        index += length
    names = [column.name for column in columns]
    if "testName" not in names or "result" not in names or not {"unit", "referenceRange"}.intersection(names):
        return None
    if len(names) != len(set(names)) or any(a.right >= b.left for a, b in zip(columns, columns[1:])):
        return "ambiguous"
    # A weak/misread header alone cannot establish a table. At least two
    # independent, exact, confident header anchors must corroborate it.
    if sum(column.strong for column in columns) < 2:
        return None
    return columns


def project(detections: list[Detection], slope: float) -> list[Detection]:
    if slope == 0:
        return detections
    angle = math.atan(slope)
    c, s = math.cos(angle), math.sin(angle)
    return [d.model_copy(update={"bbox": [(c*x + s*y, -s*x + c*y) for x, y in d.bbox]}) for d in detections]


def candidate_slopes(detections: list[Detection]) -> list[float]:
    anchors = [d for d in detections if match_header(d.text)]
    # Bound work for pathological inputs. Repeated headers are ambiguous, not
    # a reason to try thousands of pairwise deskews.
    if len(anchors) > 32:
        return [0.]
    slopes = {0.}
    for index, a in enumerate(anchors):
        for b in anchors[index + 1:]:
            dx = center_x(b) - center_x(a)
            if abs(dx) < 4 * max(height(a), height(b)):
                continue
            slope = (center_y(b) - center_y(a)) / dx
            if abs(slope) <= .25:  # Moderate photographed/rotated table layouts.
                slopes.add(round(slope, 4))
    return sorted(slopes, key=abs)


@dataclass
class Layout:
    columns: list[Column]
    groups: list[list[Detection]]
    header_index: int
    slope: float
    residual: float


def find_layout(detections: list[Detection], reasons: list[str]) -> Layout | None:
    candidates = {}
    ambiguous = False
    for slope in candidate_slopes(detections):
        grouped = lines(project(detections, slope))
        for index, line in enumerate(grouped):
            columns = header_columns(line)
            if columns == "ambiguous":
                ambiguous = True
            elif columns:
                key = frozenset(d.id for d in line)
                residual = (max(center_y(d) for d in line) - min(center_y(d) for d in line)) / median(height(d) for d in line)
                candidate = Layout(columns, grouped, index, slope, residual)
                if key not in candidates or residual < candidates[key].residual:
                    candidates[key] = candidate
    # Ignore a partial view of the same header when a fuller one is supported.
    keys = [key for key in candidates if not any(key < other for other in candidates)]
    if ambiguous or len(keys) > 1:
        reasons.append("ambiguous_table_headers")
        return None
    if not keys:
        reasons.append("no_supported_header_layout")
        return None
    layout = candidates[keys[0]]
    if any(not column.strong for column in layout.columns):
        reasons.append("uncertain_header_matched_by_layout")
    if any(len(column.sources) > 1 for column in layout.columns):
        reasons.append("split_header_tokens_grouped")
    if layout.slope:
        reasons.append("table_geometry_deskewed")
    if any(column.name == "flag" for column in layout.columns):
        reasons.append("flag_column_kept_separate")
    return layout


def table_body(layout: Layout) -> list[list[Detection]]:
    previous_bottom = max(bounds(d)[3] for d in layout.groups[layout.header_index])
    body = []
    for line in layout.groups[layout.header_index + 1:]:
        if min(bounds(d)[1] for d in line) - previous_bottom > 3 * median(height(d) for d in line):
            break  # Do not join separate sections/footnotes.
        body.append(line)
        previous_bottom = max(bounds(d)[3] for d in line)
    return body


def unit_shaped(text: str) -> bool:
    # Syntax only: do not look up clinical tests or expected units, and never
    # replace characters. Without a heading, a generic word/number is ambiguous.
    text = text.strip()
    return text == "%" or (len(text) <= 24 and any(c.isalpha() for c in text)
                           and bool(re.fullmatch(r"[A-Za-zµμ0-9^.*%]+\s*/\s*[A-Za-zµμ0-9^.*%]+", text)))


def add_implicit_unit_column(columns: list[Column], body: list[list[Detection]], reasons: list[str]) -> list[Column]:
    if any(column.name == "unit" for column in columns):
        return columns
    result_index = next(i for i, column in enumerate(columns) if column.name == "result")
    if result_index + 1 == len(columns):
        return columns
    result, following = columns[result_index:result_index + 2]
    if following.name not in {"flag", "referenceRange"}:
        return columns
    points = [(row_index, d) for row_index, line in enumerate(body) for d in line
              if d.confidence >= MIN_CONFIDENCE and unit_shaped(d.text)
              and bounds(d)[0] > result.right + .3 * height(d)
              and bounds(d)[2] < following.left - .2 * height(d)]
    clusters: list[list[tuple[int, Detection]]] = []
    for row_index, detection in sorted(points, key=lambda item: center_x(item[1])):
        if clusters and abs(center_x(detection) - median(center_x(d) for _, d in clusters[-1])) <= median(height(d) for _, d in clusters[-1]):
            clusters[-1].append((row_index, detection))
        else:
            clusters.append([(row_index, detection)])
    supported = []
    for cluster in clusters:
        rows = {index for index, _ in cluster}
        corroborating = [index for index in rows if any(bounds(d)[0] < result.right and bounds(d)[2] > result.left
                         and not unit_shaped(d.text) for d in body[index])]
        if len(corroborating) >= 2:
            supported.append(cluster)
    if len(supported) != 1:
        if points:
            reasons.append("unheaded_unit_column_ambiguous")
        return columns
    cluster = supported[0]
    unit = Column("unit", min(bounds(d)[0] for _, d in cluster), max(bounds(d)[2] for _, d in cluster), [])
    reasons.append("unit_column_from_repeated_geometry")
    return columns[:result_index + 1] + [unit] + columns[result_index + 1:]


def column_boundaries(columns: list[Column], body: list[list[Detection]], width: int) -> list[float]:
    left = min([0.] + [bounds(d)[0] for line in body for d in line])
    right = max([float(width)] + [bounds(d)[2] for line in body for d in line])
    boundaries = [left] + [(a.right + b.left) / 2 for a, b in zip(columns, columns[1:])] + [right]
    for index, (a, b) in enumerate(zip(columns, columns[1:]), 1):
        if a.name != "testName" or b.name != "result":
            continue
        # A short TEST heading does not limit the width of test names. Locate
        # the empty gutter before the repeatedly aligned result column using
        # body boxes. Do not pull name fragments across that gutter as results.
        anchors = [(row, d) for row, line in enumerate(body) for d in line
                   if b.left - height(d) <= bounds(d)[0] <= b.right
                   and bounds(d)[2] > b.left and d.confidence >= MIN_CONFIDENCE
                   and not unit_shaped(d.text)]
        if len({row for row, _ in anchors}) < 2:
            continue
        result_left = min(bounds(d)[0] for _, d in anchors)
        names = [d for line in body for d in line if bounds(d)[0] >= a.left - 2 * height(d)
                 and bounds(d)[2] < result_left and any(c.isalpha() for c in d.text)]
        if not names:
            continue
        name_right = max(a.right, max(bounds(d)[2] for d in names))
        if result_left - name_right >= .5 * median(height(d) for _, d in anchors):
            boundaries[index] = (name_right + result_left) / 2
    return boundaries


def normalized(sources: list[Detection]) -> str:
    return " ".join(" ".join(d.text for d in sources).split())


def can_join(field: str, sources: list[Detection], slope: float) -> bool:
    """Join nearby words or explicitly delimited ranges, never split digits."""
    if len(normalized(sources)) > 2000:
        return False
    if len(sources) <= 1:
        return True
    projected = project(sources, slope)
    if len(lines(projected)) != 1:
        return False
    h = median(height(d) for d in projected)
    if any(not 0 <= bounds(b)[0] - bounds(a)[2] <= 2*h for a, b in zip(projected, projected[1:])):
        return False
    value = normalized(sources)
    if field == "testName":
        return all(any(c.isalpha() for c in d.text) for d in sources)
    if field == "referenceRange":
        return bool(re.fullmatch(r"[<>≤≥]?\s*\d+(?:\.\d+)?\s*[-–]\s*\d+(?:\.\d+)?", value))
    return False


def parse_table(detections: list[Detection], attachment_id: str, width: int,
                diagnostics: list[str] | None = None, *, join_tokens: bool = False) -> tuple[list[DraftRow], str]:
    reasons = diagnostics if diagnostics is not None else []
    layout = find_layout(detections, reasons)
    if layout is None:
        return [], "ambiguous" if "ambiguous_table_headers" in reasons else "no_table"
    body = table_body(layout)
    columns = add_implicit_unit_column(layout.columns, body, reasons)
    implicit_unit = any(column.name == "unit" and not column.sources for column in columns)
    # Extents follow the projected detections, including allowed edge margins.
    boundaries = column_boundaries(columns, body, width)
    original = {d.id: d for d in detections}
    rows = []
    for line in body:
        cells = {field: [] for field in FIELDS}
        crossed = set()
        for detection in line:
            x1, _, x2, _ = bounds(detection)
            overlaps = [i for i in range(len(columns)) if x2 > boundaries[i] and x1 < boundaries[i + 1]]
            for i in overlaps:
                field = columns[i].name
                if field == "flag":
                    continue  # Raw flag evidence remains in OCR detections.
                cells[field].append(original[detection.id])
                if len(overlaps) != 1:
                    crossed.add(field)
        fields = {}
        for field, sources in cells.items():
            if not sources:
                fields[field] = ExtractedField()
            elif field in crossed or (len(sources) != 1 and not (join_tokens and can_join(field, sources, layout.slope))):
                fields[field] = ExtractedField(flag="ambiguous", sources=sources)
            elif any(d.confidence < MIN_CONFIDENCE for d in sources):
                fields[field] = ExtractedField(flag="low_confidence", sources=sources)
            elif field == "unit" and implicit_unit and not unit_shaped(sources[0].text):
                fields[field] = ExtractedField(flag="ambiguous", sources=sources)
            elif field == "result" and unit_shaped(sources[0].text):
                fields[field] = ExtractedField(flag="ambiguous", sources=sources)
            else:
                fields[field] = ExtractedField(value=normalized(sources) if join_tokens else sources[0].text.strip(), flag=None, sources=sources)
            if join_tokens and sources:
                fields[field].readings = [FieldReading(normalized_text=normalized(sources), sources=sources)]
        # Name evidence + another aligned cell establishes a draft row, even
        # when a split/uncertain name must remain blank for manual correction.
        if not any(any(c.isalpha() for c in d.text) for d in cells["testName"]):
            continue
        if not any(cells[key] for key in FIELDS if key != "testName"):
            continue
        rows.append(DraftRow(id=str(uuid4()), source_attachment_id=attachment_id, fields=fields))
    if not rows:
        reasons.append("no_associated_body_rows")
    elif any(field.flag for row in rows for field in row.fields.values()):
        reasons.append("missing_or_ambiguous_cells_left_blank")
    return rows, "drafts" if rows else "no_table"
