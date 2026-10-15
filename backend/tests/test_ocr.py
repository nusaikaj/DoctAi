"""Synthetic fixtures only: no patient reports or network/model downloads."""
from io import BytesIO
from threading import Event
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend import main
from backend.imaging import decode_image, ImageRejected, MAX_UPLOAD_BYTES
from backend.main import create_app as _create_app
from backend.parser import parse_table
from backend.schemas import Detection


ATTACHMENT = str(uuid4())


def create_app(reader_factory):
    # Adapter/API unit tests isolate the first pass. Refinement has separate
    # integration tests exercising the production default with a staged reader.
    return _create_app(reader_factory, enable_refinement=False)


def image_bytes(fmt="PNG", size=(800, 240)):
    buffer = BytesIO()
    Image.new("RGB", size, "white").save(buffer, format=fmt)
    return buffer.getvalue()


def detection(text, x, y, width=60, confidence=.97):
    return Detection(id=str(uuid4()), text=text, bbox=[(x, y), (x+width, y), (x+width, y+20), (x, y+20)], confidence=confidence)


def header(y=10):
    return [detection("Test name", 10, y, 100), detection("Result", 250, y),
            detection("Unit", 410, y), detection("Reference range", 590, y, 150)]


def clear_row(y=50):
    # Arbitrary nonclinical fixture, never used as a service fallback.
    return [detection("Fixture alpha", 10, y, 130), detection("<7.2", 250, y),
            detection("xyz", 410, y), detection("see note", 590, y, 100)]


class FakeReader:
    def __init__(self, detections=None):
        self.detections = detections if detections is not None else header()+clear_row()
        self.calls = 0

    def readtext(self, image, **kwargs):
        self.calls += 1
        assert image.shape == (240, 800, 3)
        return [(d.bbox, d.text, d.confidence) for d in self.detections]


def post(client, data=None, mime="image/png", attachment=ATTACHMENT, **headers):
    return client.post("/api/ocr", content=image_bytes() if data is None else data,
                       headers={"Content-Type": mime, "X-Attachment-ID": attachment, **headers})


def test_reader_created_once_and_source_geometry_preserved():
    created = []
    reader = FakeReader()
    def factory():
        created.append(True)
        return reader
    with TestClient(create_app(factory)) as client:
        assert client.get("/health").json()["ocr_ready"] is True
        for _ in range(2):
            response = post(client)
            assert response.status_code == 200
            assert response.headers["cache-control"] == "no-store"
            body = response.json()
            assert body["source_attachment_id"] == ATTACHMENT
            assert body["image"] == {"width": 800, "height": 240}
            row = body["rows"][0]
            assert row["review_status"] == "unverified"
            assert row["source_attachment_id"] == ATTACHMENT
            assert row["fields"]["result"]["value"] == "<7.2"
            source = row["fields"]["result"]["sources"][0]
            assert source["text"] == "<7.2"
            assert source["bbox"] == [[250., 50.], [310., 50.], [310., 70.], [250., 70.]]
            assert source["confidence"] == .97
    assert len(created) == 1
    assert reader.calls == 2


@pytest.mark.parametrize("data,mime,status,code", [
    (b"", "image/png", 400, "empty_image"),
    (b"patient private data", "image/png", 415, "unsupported_image"),
    (b"%PDF-1.7 private", "application/pdf", 415, "unsupported_image"),
    (b"GIF89a", "image/png", 415, "unsupported_image"),
    (b"\x89PNG\r\n\x1a\ncorrupt", "image/png", 400, "invalid_image"),
    (b"\xff\xd8\xffcorrupt", "image/jpeg", 400, "invalid_image"),
    (image_bytes(), "image/jpeg", 415, "type_mismatch"),
    (image_bytes()[:50], "image/png", 400, "invalid_image"),
    (image_bytes("JPEG")[:100], "image/jpeg", 400, "invalid_image"),
])
def test_invalid_images_never_reach_ocr_or_echo_contents(data, mime, status, code, caplog):
    reader = FakeReader()
    with TestClient(create_app(lambda: reader)) as client:
        response = post(client, data, mime)
    assert response.status_code == status
    assert response.json() == {"detail": {"code": code}}
    assert reader.calls == 0
    assert "patient private data" not in caplog.text


def test_upload_limit_declared_and_actual(monkeypatch):
    reader = FakeReader()
    with TestClient(create_app(lambda: reader)) as client:
        assert post(client, **{"Content-Length": str(MAX_UPLOAD_BYTES+1)}).status_code == 413
        monkeypatch.setattr(main, "MAX_UPLOAD_BYTES", 8)
        # No Content-Length: still counted while streaming.
        response = client.post("/api/ocr", content=iter([b"1234", b"56789"]),
                               headers={"Content-Type": "image/png", "X-Attachment-ID": ATTACHMENT})
        assert response.status_code == 413
    assert reader.calls == 0


@pytest.mark.parametrize("size", [(6001, 1), (1, 6001), (4000, 3001)])
def test_dimension_limits_checked_before_pixel_decode(size, monkeypatch):
    data = image_bytes(size=size)
    def forbidden_load(*args, **kwargs):
        pytest.fail("Oversized pixels must not be decoded")
    monkeypatch.setattr(Image.Image, "load", forbidden_load)
    with pytest.raises(ImageRejected, match="image_dimensions"):
        decode_image(data, "image/png")


def test_animation_rejected_and_exif_orientation_preserved():
    buffer = BytesIO()
    Image.new("RGB", (30, 20), "white").save(buffer, "PNG", save_all=True,
        append_images=[Image.new("RGB", (30, 20), "black")], duration=100, loop=0)
    with pytest.raises(ImageRejected, match="animated_image"):
        decode_image(buffer.getvalue(), "image/png")
    buffer = BytesIO()
    exif = Image.Exif(); exif[274] = 6
    Image.new("RGB", (30, 20), "white").save(buffer, "JPEG", exif=exif)
    assert decode_image(buffer.getvalue(), "image/jpeg").shape == (30, 20, 3)


def test_transparency_is_composited_on_white():
    buffer = BytesIO()
    Image.new("RGBA", (8, 8), (0, 0, 0, 0)).save(buffer, "PNG")
    assert (decode_image(buffer.getvalue(), "image/png") == 255).all()


def test_request_metadata_validation_and_local_origin():
    with TestClient(create_app(FakeReader)) as client:
        assert post(client, attachment="arbitrary patient name").status_code == 400
        assert post(client, **{"Origin": "https://external.example"}).status_code == 403
        assert post(client, **{"Content-Encoding": "gzip"}).status_code == 415
        assert post(client, **{"Content-Length": "-1"}).status_code == 400
        assert post(client, **{"Origin": "http://127.0.0.1:5173"}).status_code == 200


def test_failures_are_sanitized_and_parser_failure_preserves_raw(monkeypatch, caplog):
    def broken(*args, **kwargs):
        raise RuntimeError("PRIVATE-REPORT-TEXT")
    with TestClient(create_app(broken)) as client:
        assert client.get("/health").status_code == 503
        assert post(client).json()["detail"]["code"] == "ocr_unavailable"
    monkeypatch.setattr(main, "parse_table", broken)
    with TestClient(create_app(FakeReader)) as client:
        response = post(client)
        assert response.status_code == 200
        assert response.json()["rows"] == []
        assert response.json()["parser_status"] == "parser_failed"
        assert len(response.json()["detections"]) == 8
    reader = FakeReader(); reader.readtext = broken
    with TestClient(create_app(lambda: reader)) as client:
        response = post(client)
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == "ocr_failed"
    assert "PRIVATE-REPORT-TEXT" not in caplog.text
    assert "PRIVATE-REPORT-TEXT" not in response.text
    records = [r for r in caplog.records if r.name == "doctai.ocr"]
    assert len(records) == 3
    for stage in ("reader_initialization", "table_parsing", "ocr_detection"):
        assert f"stage={stage}" in caplog.text
    for record in records:
        assert "exception_type=RuntimeError" in record.getMessage()
        assert "test_ocr.py:" in record.getMessage()
        assert record.exc_info is None and record.exc_text is None and record.stack_info is None
        assert all(isinstance(arg, str) for arg in record.args)


def test_empty_ocr_is_success_not_service_failure(caplog):
    with TestClient(create_app(lambda: FakeReader([]))) as client:
        response = post(client)
    assert response.status_code == 200
    assert response.json()["detections"] == []
    assert response.json()["rows"] == []
    assert response.json()["parser_status"] == "no_table"
    assert not [record for record in caplog.records if record.name == "doctai.ocr"]


def test_expanded_edge_boxes_keep_exact_source_coordinates():
    # EasyOCR's rotated free-form box margins may cross all four image edges.
    box = [(-8.24, 54.75), (805.7, -6.17), (810.2, 220.2), (-4.7, 247.86)]
    source = Detection(id="edge", text="Fixture edge text", bbox=box, confidence=.93)
    with TestClient(create_app(lambda: FakeReader([source]))) as client:
        response = post(client)
    assert response.status_code == 200
    detected = response.json()["detections"][0]
    assert detected["bbox"] == [list(point) for point in box]
    assert detected["text"] == source.text
    assert detected["confidence"] == source.confidence
    assert response.json()["rows"] == []  # No table fabricated from a line.


@pytest.mark.parametrize("box", [
    [(float("nan"), 2), (30, 2), (30, 20), (2, 20)],
    [(float("inf"), 2), (30, 2), (30, 20), (2, 20)],
    [(20, 20)] * 4,
    [(801, 20), (850, 20), (850, 50), (801, 50)],
    [(-50, 20), (-2, 20), (-2, 50), (-50, 50)],
    [(20, -40), (50, -40), (50, -1), (20, -1)],
    [(20, 241), (50, 241), (50, 280), (20, 280)],
])
def test_malformed_geometry_still_fails_not_empty_success(box):
    class InvalidReader:
        def readtext(self, image, **kwargs):
            return [(box, "PRIVATE-SYNTHETIC-CONTENT", .9)]
    with TestClient(create_app(InvalidReader)) as client:
        response = post(client)
    assert response.status_code == 503
    assert response.json() == {"detail": {"code": "ocr_failed"}}


def test_exception_logging_does_not_format_messages_locals_or_chains(caplog):
    class SensitiveError(RuntimeError):
        def __str__(self):
            pytest.fail("Exception message must never be formatted")
        def __repr__(self):
            pytest.fail("Exception object must never be formatted")
    class FailingReader:
        def readtext(self, image, **kwargs):
            recognized_text = "PRIVATE-SYNTHETIC-CONTENT"
            try:
                raise ValueError(recognized_text)
            except ValueError as inner:
                raise SensitiveError(recognized_text, image) from inner
    with TestClient(create_app(FailingReader)) as client:
        response = post(client)
    assert response.status_code == 503
    assert "exception_type=SensitiveError" in caplog.text
    assert "PRIVATE-SYNTHETIC-CONTENT" not in caplog.text
    assert ATTACHMENT not in caplog.text
    assert "recognized_text" not in caplog.text
    assert "array(" not in caplog.text
    assert str(__file__) not in caplog.text  # No full filesystem paths.


def test_unexpected_decoder_failure_has_safe_service_error(monkeypatch, caplog):
    def broken(*args):
        raise RuntimeError("PRIVATE-IMAGE-METADATA")
    monkeypatch.setattr(main, "decode_image", broken)
    with TestClient(create_app(FakeReader)) as client:
        response = post(client)
    assert response.status_code == 503
    assert response.json() == {"detail": {"code": "ocr_failed"}}
    assert "stage=image_decode" in caplog.text
    assert "PRIVATE-IMAGE-METADATA" not in caplog.text


def test_busy_reader_does_not_run_concurrently():
    started, release = Event(), Event()
    class SlowReader(FakeReader):
        def readtext(self, image, **kwargs):
            started.set()
            assert release.wait(timeout=5)
            return super().readtext(image, **kwargs)
    with TestClient(create_app(SlowReader)) as client, ThreadPoolExecutor() as executor:
        first = executor.submit(post, client)
        assert started.wait(timeout=5)
        try:
            assert post(client).status_code == 429
        finally:
            release.set()
        assert first.result().status_code == 200


def test_missing_fields_stay_blank_and_unverified():
    row = clear_row()
    rows, status = parse_table(header()+[row[0], row[2]], ATTACHMENT, 800)
    assert status == "drafts"
    assert rows[0].review_status == "unverified"
    for key in ("result", "referenceRange"):
        field = rows[0].fields[key]
        assert field.value == "" and field.flag == "missing" and field.sources == []


def test_split_digits_and_cross_column_cells_are_not_guessed():
    row = clear_row()
    pieces = [detection("7", 250, 50, 10), detection("2", 275, 50, 10)]
    rows, _ = parse_table(header()+[row[0], *pieces, *row[2:]], ATTACHMENT, 800)
    assert rows[0].fields["result"].value == ""
    assert rows[0].fields["result"].flag == "ambiguous"
    assert [d.text for d in rows[0].fields["result"].sources] == ["7", "2"]
    crossing = detection("7.2 xyz", 280, 50, 180)
    rows, _ = parse_table(header()+[row[0], crossing, row[3]], ATTACHMENT, 800)
    for key in ("result", "unit"):
        assert rows[0].fields[key].value == ""
        assert rows[0].fields[key].flag == "ambiguous"


def test_low_confidence_is_blank_with_original_evidence():
    row = clear_row(); row[1].confidence = .4
    rows, _ = parse_table(header()+row, ATTACHMENT, 800)
    field = rows[0].fields["result"]
    assert field.value == "" and field.flag == "low_confidence"
    assert field.sources[0].text == "<7.2"


def test_unsupported_or_ambiguous_headers_return_no_invented_rows():
    for detections in [clear_row(), [], header()+clear_row()+header(100)+clear_row(140),
                       header()+[detection("Result", 760, 10, 35)]+clear_row(),
                       header()+[detection("unknown column", 745, 10, 50)]+clear_row()]:
        rows, status = parse_table(detections, ATTACHMENT, 800)
        assert rows == []
        assert status in {"no_table", "ambiguous"}


def test_layout_is_relative_not_fixed_coordinates():
    original = header()+clear_row()
    for scale, dx, dy in [(1, 0, 0), (2, 170, 300), (.7, 30, 100)]:
        moved = [d.model_copy(update={"bbox": [(x*scale+dx, y*scale+dy) for x,y in d.bbox]}) for d in original]
        rows, status = parse_table(moved, ATTACHMENT, int(800*scale+dx))
        assert status == "drafts" and len(rows) == 1
        assert rows[0].fields["result"].value == "<7.2"
        assert rows[0].fields["result"].sources[0].bbox == moved[5].bbox


def test_disconnected_footer_is_not_parsed():
    rows, _ = parse_table(header()+clear_row()+clear_row(210), ATTACHMENT, 800)
    assert len(rows) == 1
