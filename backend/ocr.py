"""EasyOCR detection only. Parsing is deliberately a separate module."""
import math
import os
from pathlib import Path
from typing import Protocol

import numpy as np

from .schemas import Detection

MAX_DETECTIONS = 2000


class Reader(Protocol):
    def readtext(self, image: np.ndarray, **kwargs) -> list: ...
    def recognize(self, image: np.ndarray, **kwargs) -> list: ...


def create_reader() -> Reader:
    import easyocr
    import torch

    # Small local crops suffer from excessive CPU thread fan-out. Bound the
    # process-wide pool once at startup, with an explicit deployment override.
    torch.set_num_threads(max(1, min(8, int(os.environ.get("DOCTAI_OCR_THREADS", "4")))))

    cache = Path(__file__).resolve().parent / ".models"
    return easyocr.Reader(
        ["en"], gpu=False, verbose=False,
        model_storage_directory=str(cache / "weights"),
        user_network_directory=str(cache / "user_network"),
        download_enabled=os.environ.get("DOCTAI_ALLOW_MODEL_DOWNLOADS", "1") == "1",
    )


def detect(reader: Reader, image: np.ndarray, *, recognition_only: bool = False) -> list[Detection]:
    # No allowlist or character replacement: missing digits are never invented.
    read = reader.recognize if recognition_only else reader.readtext
    raw = read(image, detail=1, paragraph=False, workers=0, batch_size=1)
    if len(raw) > MAX_DETECTIONS:
        raise ValueError("too_many_detections")
    height, width = image.shape[:2]
    detections = []
    for index, (bbox, text, confidence) in enumerate(raw):
        points = [(float(x), float(y)) for x, y in bbox]
        score = float(confidence)
        if len(points) != 4 or not math.isfinite(score) or not 0 <= score <= 1:
            raise ValueError("invalid_detection")
        if any(not math.isfinite(v) for point in points for v in point):
            raise ValueError("invalid_geometry")
        # EasyOCR expands rotated/free-form boxes with add_margin. Valid boxes
        # can therefore extend beyond any image edge. Preserve the engine's
        # exact source coordinates; the preview clips to the image viewport.
        # Reject boxes with no image overlap or no finite area, not edge margins.
        xs, ys = zip(*points)
        area = abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2)
                       in zip(points, points[1:] + points[:1]))) / 2
        if (not math.isfinite(area) or area == 0 or min(xs) >= width or max(xs) <= 0
                or min(ys) >= height or max(ys) <= 0):
            raise ValueError("invalid_geometry")
        if not isinstance(text, str) or len(text) > 2000:
            raise ValueError("invalid_text")
        if text.strip():
            detections.append(Detection(id=f"d{index}", text=text, bbox=points, confidence=score))
    return detections
