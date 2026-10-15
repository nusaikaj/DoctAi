import type { Attachment, ReportDetail } from './types'

export const reportFields = ['testName', 'result', 'unit', 'referenceRange'] as const
export type ReportField = typeof reportFields[number]
export interface Detection { id: string; text: string; bbox: [number, number][]; confidence: number; method?: 'original' | 'table' | 'region' }
export interface FieldReading { normalized_text: string; sources: Detection[] }
export interface ExtractedField { value: string; flag: 'missing' | 'ambiguous' | 'low_confidence' | 'disagreement' | null; sources: Detection[]; readings?: FieldReading[] }
export interface OcrRow { id: string; source_attachment_id: string; review_status: 'unverified'; fields: Record<ReportField, ExtractedField> }
export interface OcrResponse {
  source_attachment_id: string
  image: { width: number; height: number }
  detections: Detection[]
  rows: OcrRow[]
  parser_status: 'drafts' | 'no_table' | 'ambiguous' | 'parser_failed'
  warnings: string[]
}

export type OcrErrorCode = 'upload_too_large' | 'image_dimensions' | 'invalid_image' | 'unsupported_image' | 'ocr_busy' | 'ocr_unavailable' | 'ocr_failed' | 'timeout' | 'invalid_response'
export class OcrError extends Error {
  constructor(public code: OcrErrorCode) { super(code) }
}

function validGeometry(bbox: Detection['bbox'], image: OcrResponse['image']): boolean {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(point => Array.isArray(point) && point.length === 2
    && Number.isFinite(point[0]) && Number.isFinite(point[1]))) return false
  // EasyOCR's margins can extend rotated boxes beyond an edge. Keep original
  // coordinates, matching the backend; SVG clips only the visible overlay.
  const xs = bbox.map(point => point[0]), ys = bbox.map(point => point[1])
  const area = Math.abs(bbox.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = bbox[(index + 1) % bbox.length]
    return sum + x * nextY - nextX * y
  }, 0)) / 2
  return Number.isFinite(area) && area > 0 && Math.min(...xs) < image.width && Math.max(...xs) > 0
    && Math.min(...ys) < image.height && Math.max(...ys) > 0
}

// Treat even a local service response as untrusted. Never render server HTML or
// exception strings; only the explicit OCR text fields belong in verification.
function validateResponse(value: unknown, attachmentId: string): OcrResponse {
  const fail = (): never => { throw new OcrError('invalid_response') }
  if (!value || typeof value !== 'object') return fail()
  const data = value as OcrResponse
  if (data.source_attachment_id !== attachmentId || !data.image
    || !Number.isInteger(data.image.width) || !Number.isInteger(data.image.height)
    || data.image.width < 1 || data.image.height < 1 || data.image.width > 6000 || data.image.height > 6000
    || data.image.width * data.image.height > 12_000_000
    || !Array.isArray(data.detections) || data.detections.length > 2000
    || !Array.isArray(data.rows) || data.rows.length > 2000
    || !Array.isArray(data.warnings) || data.warnings.length > 64
    || !data.warnings.every(code => typeof code === 'string' && /^[a-z_]{1,100}$/.test(code))
    || !['drafts', 'no_table', 'ambiguous', 'parser_failed'].includes(data.parser_status)) return fail()
  const validDetection = (d: Detection) => d && typeof d.id === 'string' && typeof d.text === 'string' && d.text.length <= 2000
    && (d.method === undefined || ['original', 'table', 'region'].includes(d.method))
    && Number.isFinite(d.confidence) && d.confidence >= 0 && d.confidence <= 1
    && validGeometry(d.bbox, data.image)
  if (!data.detections.every(validDetection) || new Set(data.detections.map(d => d.id)).size !== data.detections.length) return fail()
  const sources = new Map(data.detections.map(d => [d.id, d]))
  const knownSources = (items: Detection[]) => Array.isArray(items) && items.length <= 2000
    && items.every(d => validDetection(d) && JSON.stringify(sources.get(d.id)) === JSON.stringify(d))
  const normalize = (items: Detection[]) => items.map(d => d.text).join(' ').trim().replace(/\s+/gu, ' ')
  for (const row of data.rows) {
    if (!row || row.source_attachment_id !== attachmentId || row.review_status !== 'unverified' || !row.fields) return fail()
    for (const key of reportFields) {
      const field = row.fields[key]
      if (!field || typeof field.value !== 'string' || field.value.length > 2000
        || ![null, 'missing', 'ambiguous', 'low_confidence', 'disagreement'].includes(field.flag)
        || !knownSources(field.sources) || (field.flag !== null && field.value !== '')) return fail()
      if (field.readings !== undefined && (!Array.isArray(field.readings) || field.readings.length > 10
        || !field.readings.every(r => r && knownSources(r.sources) && r.sources.length > 0
          && r.sources.every(d => field.sources.some(source => source.id === d.id))
          && typeof r.normalized_text === 'string' && r.normalized_text === normalize(r.sources)))) return fail()
      const readings = field.readings ?? []
      if (readings.length && !field.sources.every(d => readings.some(r => r.sources.some(source => source.id === d.id)))) return fail()
      if (field.value !== '' && (readings.length
        ? !readings.every(r => r.normalized_text === field.value)
        : field.sources.length !== 1 || field.value !== field.sources[0].text.trim())) return fail()
    }
  }
  return data
}

export async function extractReport(file: Attachment, signal: AbortSignal): Promise<OcrResponse> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  if (signal.aborted) controller.abort()
  let timedOut = false
  const timeout = window.setTimeout(() => { timedOut = true; controller.abort() }, 180_000)
  try {
    const response = await fetch('/api/ocr', {
      method: 'POST', signal: controller.signal, cache: 'no-store',
      headers: { 'Content-Type': file.file.type || (/\.png$/i.test(file.file.name) ? 'image/png' : 'image/jpeg'), 'X-Attachment-ID': file.id },
      body: file.file,
    })
    if (!response.ok) {
      const error = await response.json().catch(() => null) as { detail?: { code?: string } } | null
      const code = error?.detail?.code
      if (['empty_image', 'type_mismatch', 'animated_image'].includes(code ?? '')) throw new OcrError('invalid_image')
      const known: OcrErrorCode[] = ['upload_too_large', 'image_dimensions', 'invalid_image', 'unsupported_image', 'ocr_busy', 'ocr_unavailable', 'ocr_failed']
      throw new OcrError(known.includes(code as OcrErrorCode) ? code as OcrErrorCode : 'ocr_unavailable')
    }
    let data: unknown
    try { data = await response.json() } catch { throw new OcrError('invalid_response') }
    return validateResponse(data, file.id)
  } catch (error) {
    if (timedOut) throw new OcrError('timeout')
    if (signal.aborted || error instanceof OcrError) throw error
    throw new OcrError('ocr_unavailable')
  } finally {
    window.clearTimeout(timeout)
    signal.removeEventListener('abort', cancel)
  }
}

export function draftRows(response: OcrResponse): ReportDetail[] {
  return response.rows.map(row => ({
    id: crypto.randomUUID(),
    testName: row.fields.testName.value, result: row.fields.result.value,
    unit: row.fields.unit.value, referenceRange: row.fields.referenceRange.value,
    sourceAttachmentId: response.source_attachment_id, sourceImage: response.image, evidence: row.fields,
  }))
}
