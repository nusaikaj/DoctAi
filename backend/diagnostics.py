"""Exception diagnostics without messages, source lines, locals or request data."""
import logging
from pathlib import Path
from typing import Literal

logger = logging.getLogger("doctai.ocr")
Stage = Literal["reader_initialization", "image_decode", "ocr_detection", "table_parsing", "ocr_refinement"]


def log_failure(stage: Stage, error: Exception) -> None:
    # Never pass error, repr(error), exc_info, stack_info, exception chains or
    # frame locals to logging. Library exceptions may embed recognized text.
    # Code locations contain only module basenames, function names and lines;
    # filesystem paths, upload names, IDs, pixel arrays and OCR text are omitted.
    frames = []
    traceback = error.__traceback__
    while traceback is not None:
        code = traceback.tb_frame.f_code
        frames.append(f"{Path(code.co_filename).name}:{traceback.tb_lineno}:{code.co_name}")
        traceback = traceback.tb_next
    logger.error("OCR service failure stage=%s exception_type=%s frames=%s",
                 stage, type(error).__name__, " > ".join(frames[-12:]))
