# Doct AI

**Understand your reports. Know your next step.**

A responsive local prototype built with React, TypeScript, Vite, Tailwind CSS, and a Python/FastAPI backend. Optional experimental English EasyOCR transcribes report images for verification. It keeps report data in memory and displays separate fixed fictional medical examples. OCR does not interpret medical results.

## Run locally

Install [Node.js](https://nodejs.org/) 22.12 or newer and **64-bit Python 3.12**. Frontend dependencies are pinned by `package-lock.json`. Use two Windows PowerShell terminals, both in the project folder. No PowerShell activation script or execution-policy change is needed.

One-time backend installation (CPU only; PyTorch is a large download):

```powershell
cd "D:\MY PROJECTS\DoctAi"
py -3.12 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt -r backend/requirements-test.txt
```

**Terminal 1 — backend:**

```powershell
cd "D:\MY PROJECTS\DoctAi"
.\backend\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

The reader initializes once at application startup. First startup downloads EasyOCR's detection and English recognition model weights into the ignored `backend/.models/` folder; allow a few minutes and an internet connection. These are model downloads, not patient-data uploads. Once cached, inference runs locally. To prevent further model downloads, set `$env:DOCTAI_ALLOW_MODEL_DOWNLOADS = "0"` before starting the backend. A missing or broken model then makes `/health` return 503 instead of downloading. CPU inference uses four PyTorch threads by default; `DOCTAI_OCR_THREADS` can set 1–8 threads before startup. Timing depends heavily on CPU and available memory.

Check readiness from another terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
```

Expect `status: ready` and `ocr_ready: True`. A running HTTP server alone does not guarantee that its reader initialized successfully. Keep one backend worker; additional workers would each load their own model. `--no-access-log` avoids request access logs.

**Terminal 2 — frontend:**

```powershell
cd "D:\MY PROJECTS\DoctAi"
npm.cmd install
npm.cmd run dev
```

Open the local address printed by Vite, normally **http://127.0.0.1:5173**. `npm.cmd` avoids the PowerShell execution-policy restriction on `npm.ps1`; no policy change is needed. In other shells, use `npm` instead of `npm.cmd`.

Build and preview the production bundle:

```powershell
npm.cmd run build
npm.cmd run preview
```

The build performs a strict TypeScript check and outputs the static site to `dist/`. The preview normally runs at **http://127.0.0.1:4173**. For a clean, reproducible install, use `npm.cmd ci` in place of `npm.cmd install`. Vite proxies `/api/ocr` and `/health` to `http://127.0.0.1:8000` during development. Use `npm.cmd run dev` for the integrated OCR workflow; production hosting needs an equivalent local reverse proxy. A static bundle alone does not contain the Python service.

To restart after code changes, press **Ctrl+C** in each running terminal and run the respective backend/frontend command again. Backend auto-reload is deliberately omitted to avoid repeatedly loading OCR models.

## Implemented flows

- **Understand My Report:** add several JPG/JPEG, PNG, or PDF files using the picker or drag and drop. Image thumbnails open a larger preview. Remove files individually. Multipage PDFs are kept as complete files, with filenames and an explicit all-pages-retained label. This prototype does not render or read PDF pages.
- **Describe My Symptoms:** required description, duration, and severity; optional age, existing conditions, allergies, and current medicines. This flow needs no upload.
- **Understand My Medicine:** enter a name, add labelled packaging photos, or use both. PDFs are not accepted in this section. The interface explains that loose pills cannot be reliably identified by appearance.
- **Camera:** request the rear-facing camera where available, capture a photo, preview, retake, and confirm. Denied permission, missing devices, unsupported contexts, and startup failures provide an upload fallback. Tracks stop when the camera closes or a photo is captured, including when permission resolves after the dialog has closed.
- **Review:** display only the chosen flow’s entered details and files, with editing before continuing. Other flow drafts remain in memory if you return to the home screen.
- **Verify Report Details:** the report flow now follows **Add details → Review → Verify details → Sample results**. An image of the selected original sits beside an editable table on desktop; the panels stack on smaller screens. A file selector supports multiple originals, and images can be enlarged. PDFs show their filename and an explicit notice that pages are not rendered.
- **Demo results:** the same fictional report, uncertainty, next steps, specialty example, source placeholder, questions, and consultation summary for everyone. Added files and context appear in a separate “Not analysed” area. OCR text and the verification table stay off this page. The text download contains only the fictional example.
- **Languages:** English, Tamil, and Sinhala interface labels. The sample medical content and downloadable summary are clearly identified as English-only. Translation copy should receive native-speaker review before release.
- **Accessibility:** semantic headings and labels, visible focus, keyboard-operable controls and radio groups, a skip link, live validation feedback, native modal focus containment and Escape handling, and reduced-motion support.

## Report extraction and verification

The verification screen is labelled **“Manual entry + optional local OCR.”** Its table starts empty. Users can add blank rows, edit test name, result, unit, and reference range, and remove rows. Results are plain text, preserving symbols and non-numeric values. Manual entry works even when the backend is offline.

Select a JPG/PNG and explicitly click **Extract report details**. The notice explains that only this image is sent to the local backend; selecting or previewing a file sends nothing. PDFs remain available for manual review by filename; PDF extraction and page rendering are not supported. The camera and all three existing entry flows are preserved.

OCR detection (`backend/ocr.py`), table parsing (`backend/parser.py`), and local re-reading (`backend/refinement.py`) are separate. The conservative parser requires one recognizable, spatially aligned header containing a test name, result, and a unit or reference column. It uses relative box geometry, not fixed crop coordinates or medical-value templates. Unsupported layouts produce raw detections, not invented rows. Ambiguous, low-confidence, missing, cross-column, and disagreeing cells are left blank and flagged. Raw text, confidence, attachment ID, and original-image bounding boxes remain available as evidence for each field. Every extracted row starts **Unverified**, regardless of confidence.

The parser supports **TEST / RESULT / FLAG / REFERENCE VALUE** layouts. `FLAG` stays separate from results, units, and ranges; its original detections remain available in raw OCR. A missing `UNIT` heading does not itself reject a table. An unlabelled unit column is recognized only when unit-shaped text repeats in a consistent position between result and flag/reference columns, corroborated by results on at least two rows. Competing unit columns or insufficient evidence leave units unresolved. Generic words are not assumed to be units without a heading.

Nearby split header tokens can be grouped, and limited spelling errors or low header confidence can be tolerated when at least two exact, confident header anchors corroborate the layout. Approximate spelling matching applies only to **headings**; body characters are never repaired. Moderate tilt is handled by projecting geometry for row grouping while preserving original source boxes. Long test names use an observed empty gutter before repeated result positions, rather than assuming the short TEST heading defines the full name-column width. A draft may have an unclear/blank test name when its source text and other cells still establish a row. Nearby name words and numeric ranges containing an actually detected delimiter can be joined with spaces. Split digits, ranges without delimiters, overlapping fragments, and uncertain column associations remain blank.

Once a supported layout is found, the service re-reads a table region derived from detected geometry, using header-supported deskew and aspect-preserving enlargement. It then reads uncertain field regions and numerical/unit fields directly with the recognizer, avoiding a second text-detection step that can drop tiny symbols. All views use bicubic sampling from the original pixels; no thresholding, erosion, sharpening, character allowlist, clinical dictionary, or guessed decimal/digit/unit substitution is applied. Uniform empty regions are skipped. Each new source box is mapped back with the inverse transform; original detections stay unchanged. A region reading's box covers the sampled field, not individual character locations.

Re-reads are bounded to 40 fields and a 100-second scheduling budget (an individual in-flight read can finish later); transformed views are limited to approximately 4 million pixels and all detections to 2,000. The UI identifies a reached limit. The browser's existing 180-second timeout still applies. A re-read exception is a service failure with safe diagnostics, not “no text detected.” Unsupported tables keep the raw-only/manual path.

**Readings disagree** means the OCR passes returned different characters or punctuation, even if confidence was high. The field stays blank. **Show source** displays each reading with normalized spacing alongside untouched raw OCR text and its location. Only whitespace is normalized; `8.4` and `8.40` remain different readings. Agreement can still be wrong, especially for lookalike unit letters. Missing text can be populated only from an actual supported OCR reading, and still requires user verification. Partial numeric tokens remain ambiguous. Manual entry supports all text; OCR's automatic numeric validation is deliberately limited.

Use **Show source** or select a raw detection to highlight its location. EasyOCR may extend rotated boxes outside image edges; original coordinates are preserved, and the preview clips the overlay to the image. No text or digits are inferred to compensate for clipping or unclear scans.

Existing rows and corrections are never replaced. If there are already rows, a dialog asks whether to keep them and append additional drafts or discard the new drafts. Repeated extraction can therefore create duplicates that the user may remove. Edits keep the original OCR evidence for comparison.

Review status is derived only from completeness and the user's confirmation:

- **Incomplete:** at least one of the four fields is blank or whitespace-only. Missing values are never guessed. These rows stay visibly incomplete even after confirmation and may be retained when continuing.
- **Needs review:** all four fields have text, but the current entries have not been confirmed.
- **Checked by you:** all four fields have text and the user has confirmed checking their entries against the original. This is not medical validation.

Continuing to sample results requires **“I checked the entered details against the original report.”** An empty table is allowed, but still requires confirmation. Extraction, row changes, and attachment changes clear confirmation. While extraction or the append dialog is pending, confirmation and continuation are disabled. Switching files or leaving verification cancels the browser request; identity checks ignore late responses even if the transport cannot cancel. CPU work already started on the backend may finish before its in-memory data is released.

Entries survive navigation within the tab, including back from results and editing attachments. Extracted/manual rows and raw OCR stay in the review/verification flow, never the fictional results or download. Refreshing or clearing the session removes them and their confirmation. Symptoms and medicine keep their existing three-step flows.

## File handling and privacy

Each upload section allows up to **10 files**, **10 MiB per file**, and **50 MiB total** (displayed as MB in the interface). Validation checks extension, supplied MIME type, empty files, size, count, and matching name/size/last-modified duplicates. Valid files in a mixed selection are retained while rejected files receive individual messages.

The backend independently validates PNG/JPEG signatures, matching MIME type, and image decoding with Pillow. It limits uploads to **10 MiB**, each decoded side to **6000 pixels**, and decoded area to **12 million pixels**, checking dimensions before pixel allocation. Animated, corrupt, truncated, unsupported, and oversized images are rejected. EXIF orientation is applied and transparent pixels are composited on white. This is bounded image decoding, not malware scanning.

There are no accounts, databases, cloud patient-data uploads, analytics, cookies, local storage, or session storage. Text, `File` objects, and preview URLs stay in React memory. On explicit extraction, the selected image is streamed as a raw body to the loopback backend and processed in memory; no upload files or multipart temporary files are written. Model weights are cached separately on disk. Exceptions are logged only as a fixed processing stage, exception class, and code locations—never exception messages, source lines, locals, filenames from requests, attachment IDs, report text, or pixels. Do not enable request-body logging or dump exception locals when debugging real reports.

Refreshing clears browser session data and language. Returning home keeps drafts; “Start a new session” clears them after confirmation. Preview URLs are released when removed, cleared, or unmounted. Keep both services bound to loopback as shown; this unauthenticated prototype is not a public hosting configuration.

Camera access requires a browser secure context: **localhost/127.0.0.1 or HTTPS**. Plain HTTP on a phone using a computer’s LAN IP usually cannot use the camera. File upload remains available. A live capture uses no audio and produces a JPEG at up to 2000 pixels on its longest side. Camera availability and permission prompts vary by browser and device.

The consultation-summary download intentionally creates a file on the user’s device; refreshing cannot remove a previously downloaded file. The optional MedlinePlus link opens an external site, without including session data in its URL.

## Demo limitations

This prototype performs **experimental English text extraction, not medical analysis**. It can misread characters and associate fields incorrectly; users must check the original. Complex layouts, handwriting, other languages, and PDFs may require manual entry. There is no AI explanation API, medicine recognition, clinical assessment, diagnosis, urgency triage, prescription, or dose recommendation. No doctor/hospital directory, booking, budget filter, login, or cloud storage is implemented.

The fictional adult “Alex,” the numeric laboratory result, and its reference range are invented. They must not be compared with personal results. The general explanation was checked against [MedlinePlus: Hemoglobin Test](https://medlineplus.gov/lab-tests/hemoglobin-test/); that source does not validate the invented figures. The sources area remains a placeholder for future verified, contextual references.

**AI guidance may contain errors. A qualified clinician confirms diagnosis.**

The prototype does not decide whether someone’s symptoms are urgent. It is a demonstration of a proposed interface, not a service to use for a medical decision.

## Project structure

```text
src/
  App.tsx                    In-memory session and screen transitions
  components/
    Brand.tsx                Shared brand mark
    Layout.tsx               Header, footer, and flow navigation
    Dialog.tsx               Accessible native dialog
    FileUpload.tsx           Upload validation UI, file list, image previews
    CameraCapture.tsx        Camera lifecycle and capture
    ReportOriginal.tsx       Original-image preview and PDF filename display
    ReportDetailsTable.tsx   Manual editable/read-only rows and review status
  pages/
    Home.tsx                 Three entry points and introduction
    Entry.tsx                Report, symptom, and medicine forms
    Review.tsx               Editable input review
    VerifyReport.tsx         Report comparison and required confirmation
    Results.tsx              Separated fictional results and text download
  data/demo.ts               Static fictional content; no session dependency
  lib/
    types.ts                 Typed session and attachment contracts
    files.ts                 File limits, validation, and URL helpers
    i18n.tsx                 Typed interface dictionaries and language context
    ocr.ts                   Typed local OCR client and response validation
    ocrCopy.ts               English, Tamil and Sinhala OCR interface labels
  styles.css                 Tailwind import, theme, responsive component styles
backend/
  main.py                    Lifespan reader, health and OCR HTTP endpoints
  imaging.py                 Signature validation and bounded in-memory decoding
  ocr.py                     EasyOCR adapter and source geometry validation
  parser.py                  Conservative layout-based table extraction
  refinement.py              Geometry-based local views and disagreement handling
  schemas.py                 OCR response and per-field evidence contracts
  diagnostics.py             Content-free exception diagnostics
  tests/                     Validation, parsing, privacy and real OCR regression
  benchmarks/                Generated multi-layout field accuracy/timing study
tests/app.spec.ts            Browser acceptance and accessibility checks
tests/ocr.spec.ts            OCR error/retry, evidence and review-flow checks
```

## Browser tests

Install Playwright’s Chromium once, then run:

```powershell
npm.cmd exec -- playwright install chromium
npm.cmd test
```

To use an already-installed Microsoft Edge instead, no browser download is needed:

```powershell
$env:PLAYWRIGHT_CHANNEL = "msedge"
npm.cmd test
```

Tests start and stop a local Vite server on port 4173. Stop a production preview on that port before testing. They cover all three flows, missing fields, file-type/size/count limits, image preview and removal, multipage PDF retention, edit preservation, refresh clearing, translations, input-independent results and downloads, mobile overflow, automated accessibility, denied camera permission, capture/retake, and stream cleanup (including late permission resolution). Camera tests use a simulated browser camera, not a physical device. Screenshots and failure traces are written to ignored `test-results/`.

Report-verification checks additionally cover the initially empty table, original image/PDF switching, adding/editing/removing rows, incomplete status, confirmation gating and invalidation, back-navigation persistence, refresh clearing, translations, mobile table scrolling, and keeping the fixed results/download independent of manually entered details.

## Next steps

1. Review Tamil and Sinhala with native speakers and validate the experience with keyboard, screen-reader, and physical mobile-camera users.
2. Evaluate OCR/parser accuracy on a consented, representative report corpus, including edge text, scans, and ambiguous tables. Keep extraction independent from fictional examples and any future interpretation.
3. Define authentication, isolation, consent, and retention before any deployment beyond loopback. Add safe PDF processing only with page-level source evidence and equivalent resource limits.
4. Pin a validated Python dependency set for distribution and expand supported layouts through tested, conservative parsing rules.
5. Have qualified clinicians design and review the medical content, uncertainty presentation, safety escalation, and verified sources. Evaluate the service before exposing real results; keep fictional demo mode explicit.
6. Add reviewed medical translations and integration tests when real service contracts exist.

Vite configuration follows the [official Vite guide](https://vite.dev/guide/); Tailwind is integrated using its [official Vite plugin](https://tailwindcss.com/docs/installation/using-vite).

## OCR API and troubleshooting

- `GET /health`: 200 with `ocr_ready: true`, or 503 if reader initialization failed. Initialization happens once per process, before requests.
- `POST /api/ocr`: raw PNG/JPEG bytes, `Content-Type: image/png` or `image/jpeg`, and `X-Attachment-ID: <UUID>`. No multipart form is used. Success includes the attachment ID, oriented image dimensions, detections with text/boxes/confidence, draft rows with field evidence, parser status, and warnings.
- 400/415: invalid image or request; 413: byte/dimension limit; 429: the single reader is busy; 503 `ocr_unavailable`: reader unavailable; 503 `ocr_failed`: processing exception. Errors never echo exception details or uploaded contents.
- **No text detected** is a successful 200 response with empty detections and rows. It is distinct from a service failure. A parser failure retains raw detections with `parser_status: parser_failed`; it never fabricates a table.

`warnings` also carries content-free parser reason codes for local inspection: `no_supported_header_layout`, `ambiguous_table_headers`, `no_associated_body_rows`, `uncertain_header_matched_by_layout`, `split_header_tokens_grouped`, `table_geometry_deskewed`, `flag_column_kept_separate`, `unit_column_from_repeated_geometry`, `unheaded_unit_column_ambiguous`, and `missing_or_ambiguous_cells_left_blank`. No report text is included in these codes or written to logs. They distinguish unsupported layouts from successful extraction that still needs manual review.

The reproduced 503 came from `ValueError("invalid_geometry")` in our adapter: it assumed every EasyOCR box was inside the image. An 8° rotated synthetic text crop produced valid boxes with negative/outside coordinates, causing rejection after successful recognition. [EasyOCR's `add_margin` expands boxes in all directions](https://www.jaided.ai/easyocr/documentation/). Backend and frontend now accept finite, nondegenerate boxes overlapping the image and retain their exact coordinates. Nonfinite, degenerate, or entirely outside boxes still fail validation.

The PyTorch `pin_memory` warning also appeared on successful CPU extraction; it was not the exception causing this failure. It is not suppressed as a workaround. If another error occurs, check the safe `stage=... exception_type=... frames=...` log in the backend terminal. Restarting the frontend alone will not reload Python changes. The UI now identifies a service failure and offers retry/manual entry instead of blaming image clarity.

Run backend checks (fast tests use synthetic detections and need no downloaded models):

```powershell
.\backend\.venv\Scripts\python.exe -m pytest backend/tests -q -p no:cacheprovider
```

Run the real-model regression as well, after models are cached:

```powershell
$env:DOCTAI_RUN_REAL_OCR = "1"
.\backend\.venv\Scripts\python.exe -m pytest backend/tests -q -p no:cacheprovider
Remove-Item Env:DOCTAI_RUN_REAL_OCR
```

The real test disables model downloads and generates rotated text and a blank image in memory. It checks the actual `/api/ocr` route with the real EasyOCR reader. Without the opt-in variable, this one integration test is explicitly skipped. Other tests cover image limits/signatures, ambiguous and missing fields, reader reuse, safe logging, malformed geometry, and parser failure fallback. `backend/tests/test_parser_layouts.py` uses synthetic words, numbers, and boxes to cover FLAG/REFERENCE VALUE headers, unheaded units, split/misread headers, scale/translation/tilt, wide names, missing results, ambiguous units, split numbers/ranges, and exact source-evidence preservation. No patient image or transcription is used as a committed fixture.
