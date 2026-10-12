"""Generated OCR boxes/text only. No private report images or transcriptions."""
import math
import re
from uuid import uuid4

import pytest

from backend.parser import parse_table
from backend.schemas import Detection


def token(text, x, y, width, confidence=.98, height=20):
    return Detection(id=str(uuid4()), text=text, confidence=confidence,
                     bbox=[(x, y), (x+width, y), (x+width, y+height), (x, y+height)])


def fixture(*, weak_headers=False, split_result=False, unit_heading=False):
    headers = [token("TET" if weak_headers else "TEST", 20, 20, 55, .22 if weak_headers else .98),
               token("FLAG", 565, 20, 55),
               token("REFERENCF" if weak_headers else "REFERENCE", 680, 20, 115, .52 if weak_headers else .98),
               token("VALUE", 804, 20, 60)]
    headers += [token("RES", 310, 20, 35), token("ULT", 350, 20, 35)] if split_result else [token("RESULT", 310, 20, 75)]
    if unit_heading:
        headers.append(token("UNIT", 465, 20, 55))
    rows = []
    for index, (name, value, unit, reference) in enumerate([
        ("Synthetic alpha", "8.4", "qU/L", "5 - 15"),
        ("Synthetic beta", "31.8", "zU/mL", "20 - 40"),
        ("Synthetic gamma", "48.6", "qU/L", "40 - 60"),
    ]):
        y = 75 + 42 * index
        rows.append([token(name, 20, y, 225), token(value, 310, y, 65),
                     token(unit, 465, y, 70), token(reference, 680, y, 135)])
    return headers, rows


def parse(headers, rows):
    diagnostics = []
    drafts, status = parse_table(headers + [d for line in rows for d in line], "synthetic-attachment", 1000, diagnostics)
    return drafts, status, diagnostics


def assert_exact_evidence(drafts, detections):
    originals = {d.id: d for d in detections}
    for row in drafts:
        assert row.review_status == "unverified"
        assert row.source_attachment_id == "synthetic-attachment"
        for field in row.fields.values():
            assert all(source == originals[source.id] for source in field.sources)
            if field.value:
                assert field.flag is None
                assert len(field.sources) == 1
                assert field.value == field.sources[0].text.strip()
            elif field.flag:
                assert field.value == ""


@pytest.mark.parametrize("weak_headers,split_result", [(False, False), (True, False), (False, True), (True, True)])
def test_flag_reference_value_and_unheaded_units(weak_headers, split_result):
    headers, body = fixture(weak_headers=weak_headers, split_result=split_result)
    drafts, status, diagnostics = parse(headers, body)
    assert status == "drafts" and len(drafts) == 3
    assert [row.fields["unit"].value for row in drafts] == ["qU/L", "zU/mL", "qU/L"]
    assert [row.fields["result"].value for row in drafts] == ["8.4", "31.8", "48.6"]
    assert [row.fields["testName"].value for row in drafts] == ["Synthetic alpha", "Synthetic beta", "Synthetic gamma"]
    assert "flag_column_kept_separate" in diagnostics
    assert "unit_column_from_repeated_geometry" in diagnostics
    assert "split_header_tokens_grouped" in diagnostics
    if weak_headers:
        assert "uncertain_header_matched_by_layout" in diagnostics
    assert_exact_evidence(drafts, headers + [d for row in body for d in row])


@pytest.mark.parametrize("angle,scale,dx,dy", [(0, .7, 40, 80), (8, 1, 120, 10), (-10, 1.6, 30, 230)])
def test_shift_scale_and_tilt_preserve_field_association_and_original_boxes(angle, scale, dx, dy):
    headers, body = fixture(weak_headers=True)
    a = math.radians(angle)
    def transform(d):
        return d.model_copy(update={"bbox": [(scale*(math.cos(a)*x-math.sin(a)*y)+dx,
                                             scale*(math.sin(a)*x+math.cos(a)*y)+dy) for x,y in d.bbox]})
    headers = [transform(d) for d in headers]
    body = [[transform(d) for d in row] for row in body]
    drafts, status, diagnostics = parse(headers, body)
    assert status == "drafts" and len(drafts) == 3
    assert [row.fields["result"].value for row in drafts] == ["8.4", "31.8", "48.6"]
    assert [row.fields["unit"].value for row in drafts] == ["qU/L", "zU/mL", "qU/L"]
    if angle:
        assert "table_geometry_deskewed" in diagnostics
    assert_exact_evidence(drafts, headers + [d for row in body for d in row])


def test_missing_result_does_not_borrow_from_next_row_or_unit():
    headers, body = fixture()
    body[1].pop(1)
    drafts, _, _ = parse(headers, body)
    assert len(drafts) == 3
    assert drafts[1].fields["result"].value == ""
    assert drafts[1].fields["result"].flag == "missing"
    assert drafts[1].fields["unit"].value == "zU/mL"
    assert drafts[2].fields["result"].value == "48.6"


def test_split_numbers_ranges_and_names_are_blank_with_all_evidence():
    headers, body = fixture()
    body[0][1:2] = [token("8", 310, 75, 18), token("4", 350, 75, 18)]
    body[1][3:4] = [token("20", 680, 117, 30), token("40", 780, 117, 30)]
    body[2][0:1] = [token("Synthetic", 20, 159, 100), token("gamma", 160, 159, 80)]
    drafts, _, _ = parse(headers, body)
    assert len(drafts) == 3
    for index, key in [(0, "result"), (1, "referenceRange"), (2, "testName")]:
        field = drafts[index].fields[key]
        assert field.value == "" and field.flag == "ambiguous" and len(field.sources) == 2
    assert_exact_evidence(drafts, headers + [d for row in body for d in row])


def test_low_confidence_body_remains_blank_even_when_headers_match():
    headers, body = fixture(weak_headers=True)
    body[1][0].confidence = .2
    body[1][1].confidence = .3
    body[1][2].confidence = .4
    drafts, _, _ = parse(headers, body)
    assert len(drafts) == 3
    for field in ("testName", "result", "unit"):
        assert drafts[1].fields[field].value == ""
        assert drafts[1].fields[field].flag == "low_confidence"


def test_unit_inference_requires_repeated_alignment_not_one_unit_token():
    headers, body = fixture()
    drafts, _, diagnostics = parse(headers, body[:1])
    assert "unit_column_from_repeated_geometry" not in diagnostics
    assert "unheaded_unit_column_ambiguous" in diagnostics
    assert drafts[0].fields["unit"].value == ""


def test_competing_unheaded_unit_columns_are_not_chosen_arbitrarily():
    headers, body = fixture()
    for index, row in enumerate(body):
        row[2] = token("qU/L", 412, 75 + 42*index, 45)
        row.insert(3, token("zU/L", 510, 75 + 42*index, 45))
    drafts, _, diagnostics = parse(headers, body)
    assert len(drafts) == 3
    assert "unheaded_unit_column_ambiguous" in diagnostics
    assert all(row.fields["unit"].value == "" for row in drafts)


def test_flag_values_stay_out_of_results_units_and_ranges():
    headers, body = fixture()
    for index, row in enumerate(body):
        row.append(token("H" if index % 2 else "L", 570, 75 + 42*index, 20))
    drafts, _, _ = parse(headers, body)
    assert [row.fields["result"].value for row in drafts] == ["8.4", "31.8", "48.6"]
    assert all(field.value not in {"H", "L"} for row in drafts for field in row.fields.values())


def test_two_weak_anchors_are_not_sufficient_for_fuzzy_header_acceptance():
    headers, body = fixture(weak_headers=True)
    for h in headers:
        h.confidence = .2
    drafts, status, diagnostics = parse(headers, body)
    assert not drafts and status == "no_table"
    assert "no_supported_header_layout" in diagnostics


def test_unknown_column_or_repeated_header_falls_back_to_raw():
    headers, body = fixture()
    extra = token("OTHER", 880, 20, 65)
    assert parse(headers + [extra], body)[0] == []
    repeated = [d.model_copy(update={"id": str(uuid4()), "bbox": [(x, y+220) for x,y in d.bbox]}) for d in headers]
    drafts, status, diagnostics = parse(headers + repeated, body)
    assert not drafts and status == "ambiguous" and "ambiguous_table_headers" in diagnostics


def test_merged_result_and_unit_are_not_split_into_guessed_fields():
    headers, body = fixture()
    body[1][1:3] = [token("31.8 zU/mL", 310, 117, 225)]
    drafts, _, _ = parse(headers, body)
    for key in ("result", "unit"):
        assert drafts[1].fields[key].value == ""
        assert drafts[1].fields[key].flag == "ambiguous"
        assert drafts[1].fields[key].sources[0].text == "31.8 zU/mL"


def test_missing_unit_header_is_not_required_when_only_three_named_columns_exist():
    headers, body = fixture()
    headers = [d for d in headers if d.text != "FLAG"]
    body = [[d for index, d in enumerate(row) if index != 2] for row in body]
    drafts, status, _ = parse(headers, body)
    assert status == "drafts" and len(drafts) == 3
    assert all(row.fields["unit"].flag == "missing" for row in drafts)


def test_explicit_unit_heading_supports_arbitrary_verbatim_unit_text():
    headers, body = fixture(unit_heading=True)
    for row in body:
        row[2].text = "arbitrary"
    drafts, _, diagnostics = parse(headers, body)
    assert all(row.fields["unit"].value == "arbitrary" for row in drafts)
    assert "unit_column_from_repeated_geometry" not in diagnostics


def test_missing_results_are_never_filled_by_unheaded_units():
    headers, body = fixture()
    for row in body:
        row.pop(1)
    drafts, _, diagnostics = parse(headers, body)
    assert len(drafts) == 3
    assert all(row.fields["result"].value == "" for row in drafts)
    assert "unit_column_from_repeated_geometry" not in diagnostics


def test_parser_diagnostics_and_logging_contain_no_body_text(caplog):
    headers, body = fixture(weak_headers=True)
    body[0][0].text = "PRIVATE-SYNTHETIC-NAME"
    before = [d.model_dump() for d in headers + [d for row in body for d in row]]
    _, _, diagnostics = parse(headers, body)
    assert diagnostics
    assert all(re.fullmatch(r"[a-z_]+", reason) for reason in diagnostics)
    assert "PRIVATE-SYNTHETIC-NAME" not in str(diagnostics) + caplog.text
    assert before == [d.model_dump() for d in headers + [d for row in body for d in row]]
