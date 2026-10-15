import asyncio
from contextlib import asynccontextmanager
from typing import Callable
from urllib.parse import urlparse
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .imaging import ImageRejected, MAX_IMAGE_PIXELS, MAX_IMAGE_SIDE, MAX_UPLOAD_BYTES, decode_image
from .diagnostics import log_failure
from .ocr import Reader, create_reader, detect
from .parser import parse_table
from .refinement import refine_report
from .schemas import ImageDimensions, OCRResponse


def create_app(reader_factory: Callable[[], Reader] = create_reader, *, enable_refinement: bool = True) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.ocr_lock = asyncio.Lock()
        try:
            # One reader per application process, not one per request.
            app.state.reader = await run_in_threadpool(reader_factory)
        except Exception as error:
            log_failure("reader_initialization", error)
            app.state.reader = None
        yield
        app.state.reader = None

    app = FastAPI(title="Doct AI local experimental OCR", lifespan=lifespan, docs_url=None, redoc_url=None)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        origin = request.headers.get("origin")
        if origin and urlparse(origin).hostname not in {"127.0.0.1", "localhost"}:
            return JSONResponse({"detail": {"code": "local_only"}}, status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/health")
    async def health():
        ready = app.state.reader is not None
        return JSONResponse({
            "status": "ready" if ready else "unavailable", "ocr_ready": ready,
            "engine": "EasyOCR", "languages": ["en"], "experimental": True,
            "limits": {"upload_bytes": MAX_UPLOAD_BYTES, "image_side": MAX_IMAGE_SIDE, "image_pixels": MAX_IMAGE_PIXELS},
        }, status_code=200 if ready else 503)

    @app.post("/api/ocr", response_model=OCRResponse)
    async def extract(request: Request):
        def reject(code: str, status: int = 400):
            raise HTTPException(status_code=status, detail={"code": code})

        attachment_id = request.headers.get("x-attachment-id", "")
        try:
            UUID(attachment_id)
        except ValueError:
            reject("invalid_attachment_id")
        content_type = request.headers.get("content-type", "").split(";")[0].lower()
        if content_type not in {"image/png", "image/jpeg"}:
            reject("unsupported_image", 415)
        if request.headers.get("content-encoding", "identity") != "identity":
            reject("unsupported_encoding", 415)
        try:
            declared_length = int(request.headers.get("content-length", "0"))
        except ValueError:
            reject("invalid_length")
        if declared_length < 0:
            reject("invalid_length")
        if declared_length > MAX_UPLOAD_BYTES:
            reject("upload_too_large", 413)
        if app.state.ocr_lock.locked():
            reject("ocr_busy", 429)
        async with app.state.ocr_lock:
            # Raw streamed body avoids UploadFile's disk-spooled temporary files.
            data = bytearray()
            async for chunk in request.stream():
                if len(data) + len(chunk) > MAX_UPLOAD_BYTES:
                    reject("upload_too_large", 413)
                data.extend(chunk)
            try:
                image = await run_in_threadpool(decode_image, data, content_type)
            except ImageRejected as error:
                reject(error.code, error.status)
            except Exception as error:
                log_failure("image_decode", error)
                reject("ocr_failed", 503)
            finally:
                data.clear()
            if app.state.reader is None:
                reject("ocr_unavailable", 503)
            height, width = image.shape[:2]
            try:
                detections = await run_in_threadpool(detect, app.state.reader, image)
            except Exception as error:
                log_failure("ocr_detection", error)
                reject("ocr_failed", 503)
            warnings = []
            try:
                rows, parser_status = parse_table(detections, attachment_id, width, diagnostics=warnings)
            except Exception as error:
                log_failure("table_parsing", error)
                rows, parser_status = [], "parser_failed"
                warnings.append("parser_failed_raw_available")
            try:
                if enable_refinement and parser_status != "parser_failed":
                    detections, rows, parser_status, warnings = await run_in_threadpool(
                        refine_report, app.state.reader, image, detections, rows, parser_status, warnings)
                    for row in rows:
                        row.source_attachment_id = attachment_id
            except Exception as error:
                log_failure("ocr_refinement", error)
                reject("ocr_failed", 503)
            finally:
                del image
            return OCRResponse(
                source_attachment_id=attachment_id, image=ImageDimensions(width=width, height=height),
                detections=detections, rows=rows, parser_status=parser_status, warnings=warnings,
            )

    return app


app = create_app()
