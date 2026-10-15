"""Only invented text and generated images; no patient data or downloads."""
import math
from uuid import uuid4

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend import refinement, main
from backend.parser import parse_table
from backend.refinement import view, read_view, reconcile, refine_report
from backend.tests.test_parser_layouts import fixture, token
from backend.tests.test_ocr import post


def test_similarity_transform_retains_original_coordinates_and_symbols():
    image = np.full((200, 300, 3), 255, dtype=np.uint8)
    image[80:84, 110:114] = 0  # Tiny punctuation survives; no threshold/erosion.
    pixels, inverse = view(image, (90, 60, 150, 110), .08, 3)
    assert pixels.shape == (150, 180, 3)
    assert pixels.min() < 50
    angle = math.atan(.08)
    for x, y in [(0, 0), (90, 45), (179, 149)]:
        ox, oy = inverse(x, y)
        assert math.cos(angle)*ox + math.sin(angle)*oy == pytest.approx(90+x/3)
        assert -math.sin(angle)*ox + math.cos(angle)*oy == pytest.approx(60+y/3)


def test_enlargement_is_bounded_and_keeps_aspect_ratio():
    pixels, inverse = view(np.full((30, 40, 3), 255, dtype=np.uint8), (0, 0, 6000, 6000), 0, 3)
    assert pixels.shape[0]*pixels.shape[1] <= refinement.MAX_VIEW_PIXELS + 4000
    assert inverse(100, 100)[0] == inverse(100, 100)[1]


def test_reread_source_text_score_and_box_are_preserved():
    class Reader:
        def recognize(self, image, **kwargs):
            return [([(3, 6), (18, 6), (18, 12), (3, 12)], ' 0.06 ', .94)]
    image = np.zeros((100, 200, 3), dtype=np.uint8)
    image[45:50, 40:50] = 255
    result = read_view(Reader(), image, (30, 40, 80, 60), 0, 3, 'region', 'r1')
    assert result[0].text == ' 0.06 ' and result[0].confidence == .94
    assert result[0].bbox == [(31, 42), (36, 42), (36, 44), (31, 44)]
    assert result[0].id == 'r1-d0' and result[0].method == 'region'


@pytest.mark.parametrize('key,first,second', [('result', '8.40', '8.4'), ('result', '101.', '101.0'),
    ('result', '0.06', '006'), ('unit', 'qU/L', 'gU/L'), ('referenceRange', '5 - 15', '5 - 1S'),
    ('testName', 'ALPHA', 'AIPHA')])
def test_disagreements_never_choose_the_more_confident_reading(key, first, second):
    a, b = token(first, 0, 0, 80, .99), token(second, 0, 0, 80, .999)
    field = reconcile(key, [[a], [b]], 0)
    assert field.value == '' and field.flag == 'disagreement'
    assert [r.normalized_text for r in field.readings] == [first, second]
    assert field.sources == [a, b]


def test_low_confidence_disagreement_also_stays_visible():
    field = reconcile('result', [[token('3', 0, 0, 20, .1)], [token('8', 0, 0, 20)]], 0)
    assert field.flag == 'disagreement' and field.value == ''


def test_missing_detection_can_be_read_but_a_blank_region_stays_missing():
    assert reconcile('result', [[], [], []], 0).flag == 'missing'
    found = token('0.06', 0, 0, 55)
    field = reconcile('result', [[], [found]], 0)
    assert field.value == '0.06' and field.sources == [found]


@pytest.mark.parametrize('value', ['101.', '8 .4', '8 4', '1O.0', 'mmol/L'])
def test_incomplete_or_non_numeric_result_is_not_repaired(value):
    field = reconcile('result', [[token(value, 0, 0, 80)]], 0)
    assert field.value == '' and field.flag == 'ambiguous'


def test_safe_split_name_and_explicit_range_retain_every_raw_token():
    headers, body = fixture()
    body[0][0:1] = [token('Synthetic', 20, 75, 100), token('alpha', 130, 75, 70)]
    body[1][3:4] = [token('20', 680, 117, 30), token('-', 720, 117, 10), token('40', 740, 117, 30)]
    drafts, _ = parse_table(headers + [d for row in body for d in row], 'synthetic', 1000, join_tokens=True)
    assert drafts[0].fields['testName'].value == 'Synthetic alpha'
    assert drafts[1].fields['referenceRange'].value == '20 - 40'
    assert len(drafts[1].fields['referenceRange'].sources) == 3
    assert drafts[1].fields['referenceRange'].readings[0].normalized_text == '20 - 40'
    assert all(row.review_status == 'unverified' for row in drafts)


def test_split_digits_and_ranges_without_delimiter_are_never_joined():
    for key in ['result', 'referenceRange']:
        parts = [token('8', 10, 10, 10), token('4', 30, 10, 10)]
        assert reconcile(key, [parts], 0).value == ''
    assert reconcile('testName', [[token('ALPHA', 0, 0, 60), token('BETA', 90, 40, 60)]], 0).value == ''


def test_no_supported_layout_never_runs_region_ocr():
    class Reader:
        def readtext(self, *args, **kwargs):
            pytest.fail('Unsupported layout must not guess crops')
    original = [token('UNSTRUCTURED TEXT', 10, 10, 180)]
    output = refine_report(Reader(), np.zeros((200, 300, 3), dtype=np.uint8), original, [], 'no_table', [])
    assert output[:3] == (original, [], 'no_table')


def test_uniform_blank_regions_are_not_recognized():
    class Reader:
        def recognize(self, *args, **kwargs):
            pytest.fail('No text exists on uniform pixels')
    assert read_view(Reader(), np.full((100, 200, 3), 255, dtype=np.uint8),
                     (20, 20, 80, 50), 0, 3, 'region', 'empty') == []


def test_full_refinement_uses_geometry_preserves_old_evidence_and_marks_conflicts(monkeypatch):
    headers, body = fixture()
    original = headers + [d for line in body for d in line]
    saved = [d.model_dump() for d in original]
    rows, status = parse_table(original, 'synthetic', 1000)
    calls = []
    def read(reader, image, region, slope, scale, method, prefix):
        calls.append((region, slope, scale, method))
        if method == 'table':
            return [d.model_copy(update={'id': 't-'+d.id, 'method': 'table'}) for d in original]
        left, top, right, bottom = region
        selected = [d for d in original if left < (d.bbox[0][0]+d.bbox[1][0])/2 < right
                    and top < (d.bbox[0][1]+d.bbox[2][1])/2 < bottom]
        return [d.model_copy(update={'id': prefix+'-'+d.id, 'method': 'region',
                'text': '8.40' if d is body[0][1] else d.text}) for d in selected]
    monkeypatch.setattr(refinement, 'read_view', read)
    detections, after, result, warnings = refine_report(object(), np.zeros((240, 1000, 3), dtype=np.uint8), original, rows, status, [])
    assert result == 'drafts' and len(after) == 3
    assert after[0].fields['result'].value == '' and after[0].fields['result'].flag == 'disagreement'
    assert after[1].fields['result'].value == '31.8'
    assert after[2].fields['unit'].value == 'qU/L'
    assert all(row.review_status == 'unverified' for row in after)
    assert [d.model_dump() for d in original] == saved
    assert all(d in detections for d in original)
    assert any(call[3] == 'region' for call in calls)
    assert 'local_geometry_reread_completed' in warnings


def test_reread_budget_is_visible_without_dropping_originals(monkeypatch):
    headers, body = fixture()
    original = headers + [d for line in body for d in line]
    rows, status = parse_table(original, 'synthetic', 1000)
    monkeypatch.setattr(refinement, 'MAX_REGION_READS', 0)
    monkeypatch.setattr(refinement, 'read_view', lambda *args: [])
    detections, after, _, warnings = refine_report(object(), np.zeros((240, 1000, 3), dtype=np.uint8), original, rows, status, [])
    assert 'refinement_budget_reached' in warnings
    assert detections == original and len(after) == 3


def test_refinement_exception_is_service_failure_and_logging_is_content_free(monkeypatch, caplog):
    from backend.tests.test_ocr import FakeReader
    def broken(*args, **kwargs):
        raise RuntimeError('PRIVATE-SYNTHETIC-UPLOAD-CONTENTS')
    monkeypatch.setattr(main, 'refine_report', broken)
    with TestClient(main.create_app(FakeReader)) as client:
        response = post(client)
    assert response.status_code == 503
    assert response.json()['detail']['code'] == 'ocr_failed'
    assert 'stage=ocr_refinement' in caplog.text
    assert 'PRIVATE-SYNTHETIC-UPLOAD-CONTENTS' not in caplog.text + response.text


def test_api_default_uses_refinement_and_keeps_attachment_identity(monkeypatch):
    from backend.tests.test_ocr import FakeReader
    called = []
    def refine(reader, image, detections, rows, status, warnings):
        called.append(image.shape)
        rows[0].fields['result'] = reconcile('result', [[detections[5]],
            [detections[5].model_copy(update={'id': 'region', 'text': '7.3', 'method': 'region'})]], 0)
        detections.extend(rows[0].fields['result'].sources[1:])
        return detections, rows, status, warnings
    monkeypatch.setattr(main, 'refine_report', refine)
    attachment = str(uuid4())
    with TestClient(main.create_app(FakeReader)) as client:
        response = post(client, attachment=attachment)
    assert response.status_code == 200 and called == [(240, 800, 3)]
    row = response.json()['rows'][0]
    assert row['source_attachment_id'] == attachment and row['review_status'] == 'unverified'
    assert row['fields']['result']['value'] == '' and row['fields']['result']['flag'] == 'disagreement'
