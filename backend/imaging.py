"""Bounded in-memory image decoding; no filenames or filesystem writes."""
from io import BytesIO
import warnings

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_IMAGE_SIDE = 6000
MAX_IMAGE_PIXELS = 12_000_000


class ImageRejected(Exception):
    def __init__(self, code: str, status: int = 400):
        self.code = code
        self.status = status
        super().__init__(code)


def check_dimensions(width: int, height: int) -> None:
    if min(width, height) < 1 or max(width, height) > MAX_IMAGE_SIDE or width * height > MAX_IMAGE_PIXELS:
        raise ImageRejected("image_dimensions", 413)


def decode_image(data: bytes | bytearray, content_type: str) -> np.ndarray:
    if not data:
        raise ImageRejected("empty_image")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ImageRejected("upload_too_large", 413)
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        expected_format, expected_type = "PNG", "image/png"
    elif data[:3] == b"\xff\xd8\xff":
        expected_format, expected_type = "JPEG", "image/jpeg"
    else:
        raise ImageRejected("unsupported_image", 415)
    if content_type != expected_type:
        raise ImageRejected("type_mismatch", 415)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data)) as probe:
                if probe.format != expected_format:
                    raise ImageRejected("type_mismatch", 415)
                check_dimensions(*probe.size)  # Before pixel allocation.
                if getattr(probe, "n_frames", 1) != 1:
                    raise ImageRejected("animated_image", 415)
                probe.verify()
            # Reopen after verify; load rejects truncated images. EXIF orientation
            # is applied so boxes match the browser's orientation-aware preview.
            with Image.open(BytesIO(data)) as original:
                original.load()
                oriented = ImageOps.exif_transpose(original)
                check_dimensions(*oriented.size)
                rgba = oriented.convert("RGBA")
                background = Image.new("RGBA", rgba.size, "white")
                background.alpha_composite(rgba)
                return np.array(background.convert("RGB"), copy=True)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ImageRejected("image_dimensions", 413) from None
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise ImageRejected("invalid_image") from None
