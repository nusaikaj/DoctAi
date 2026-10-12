"""Opt-in integration check using cached models and generated text only."""
import os
from io import BytesIO
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageChops, ImageDraw, ImageFont

from backend.main import create_app


@pytest.mark.skipif(os.environ.get("DOCTAI_RUN_REAL_OCR") != "1",
                    reason="Set DOCTAI_RUN_REAL_OCR=1 after installing EasyOCR and its models")
def test_real_reader_edge_text_and_blank_image(monkeypatch):
    # This test is explicitly offline: no downloads, no user-uploaded fixtures.
    monkeypatch.setenv("DOCTAI_ALLOW_MODEL_DOWNLOADS", "0")
    try:
        font = ImageFont.truetype("arial.ttf", 42)
    except OSError:
        font = ImageFont.load_default(size=42)
    base = Image.new("RGB", (700, 100), "white")
    ImageDraw.Draw(base).text((5, 5), "SYNTHETIC TEST 12345", font=font, fill="black")
    rotated = base.rotate(8, expand=True, fillcolor="white")
    crop = ImageChops.difference(rotated, Image.new("RGB", rotated.size, "white")).getbbox()
    edge_text = rotated.crop(crop)
    with TestClient(create_app()) as client:
        assert client.get("/health").status_code == 200
        for image, has_text in [(edge_text, True), (Image.new("RGB", (640, 240), "white"), False)]:
            data = BytesIO(); image.save(data, "PNG")
            attachment_id = str(uuid4())
            response = client.post("/api/ocr", content=data.getvalue(), headers={
                "Content-Type": "image/png", "X-Attachment-ID": attachment_id})
            assert response.status_code == 200
            result = response.json()
            assert result["source_attachment_id"] == attachment_id
            assert bool(result["detections"]) is has_text
            if has_text:
                assert any("TEST" in d["text"].upper() for d in result["detections"])
                # The regression case: source coordinates are not clipped away.
                assert any(x < 0 or y < 0 or x > image.width or y > image.height
                           for d in result["detections"] for x, y in d["bbox"])
            assert result["rows"] == []
