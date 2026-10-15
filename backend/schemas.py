from typing import Literal

from pydantic import BaseModel, Field

Point = tuple[float, float]
FieldName = Literal["testName", "result", "unit", "referenceRange"]
FIELDS: tuple[FieldName, ...] = ("testName", "result", "unit", "referenceRange")


class Detection(BaseModel):
    id: str
    text: str
    bbox: list[Point] = Field(min_length=4, max_length=4)
    confidence: float = Field(ge=0, le=1)
    method: Literal["original", "table", "region"] = "original"


class FieldReading(BaseModel):
    # Only whitespace is normalized; characters and punctuation are untouched.
    normalized_text: str
    sources: list[Detection]


class ExtractedField(BaseModel):
    value: str = ""
    flag: Literal["missing", "ambiguous", "low_confidence", "disagreement"] | None = "missing"
    # Unaltered detected text, confidence, and geometry remain attached even
    # when ambiguity prevents a value being placed in the editable cell.
    sources: list[Detection] = Field(default_factory=list)
    readings: list[FieldReading] = Field(default_factory=list)


class DraftRow(BaseModel):
    id: str
    source_attachment_id: str
    review_status: Literal["unverified"] = "unverified"
    fields: dict[FieldName, ExtractedField]


class ImageDimensions(BaseModel):
    width: int
    height: int


class OCRResponse(BaseModel):
    source_attachment_id: str
    image: ImageDimensions
    detections: list[Detection]
    rows: list[DraftRow]
    parser_status: Literal["drafts", "no_table", "ambiguous", "parser_failed"]
    warnings: list[str] = Field(default_factory=list)
