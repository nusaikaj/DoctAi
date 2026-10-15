import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ClipboardCheck, Info, ScanText } from 'lucide-react'
import { Dialog } from '../components/Dialog'
import { ReportDetailsTable } from '../components/ReportDetailsTable'
import { ReportOriginal } from '../components/ReportOriginal'
import { useLanguage } from '../lib/i18n'
import { draftRows, extractReport, OcrError } from '../lib/ocr'
import type { Detection, FieldReading, OcrResponse, ReportField } from '../lib/ocr'
import { useOcrCopy } from '../lib/ocrCopy'
import type { ReportDetail, SessionDraft } from '../lib/types'

export function VerifyReport({ draft, onChange, onContinue }: {
  draft: SessionDraft
  onChange: (change: SessionDraft | ((current: SessionDraft) => SessionDraft)) => void
  onContinue: () => void
}) {
  const { t } = useLanguage()
  const copy = useOcrCopy()
  const [selectedId, setSelectedId] = useState(draft.reportFiles[0]?.id ?? '')
  const selected = draft.reportFiles.find(file => file.id === selectedId) ?? draft.reportFiles[0]
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<keyof typeof copy | null>(null)
  const [pending, setPending] = useState<OcrResponse | null>(null)
  const [evidence, setEvidence] = useState<{ attachmentId: string; detections: Detection[]; readings?: FieldReading[]; image?: OcrResponse['image'] } | null>(null)
  const [finished, setFinished] = useState(false)
  const requestRef = useRef<AbortController | null>(null)
  const latestDraft = useRef(draft)
  latestDraft.current = draft
  const filesKey = draft.reportFiles.map(file => file.id).join(',')
  const raw = selected ? draft.reportOcr[selected.id] : undefined

  // Invalidate requests when the selection/files change or the screen unmounts.
  useEffect(() => {
    setBusy(false); setError(null); setPending(null); setFinished(false); setEvidence(null)
    return () => { requestRef.current?.abort(); requestRef.current = null }
  }, [filesKey, selected?.id])

  function cancel() { requestRef.current?.abort(); requestRef.current = null; setBusy(false) }
  function accept(response: OcrResponse) {
    onChange(current => {
      if (current.reportFiles.map(file => file.id).join(',') !== filesKey) return current
      return { ...current, reportDetails: [...current.reportDetails, ...draftRows(response)], reportDetailsConfirmed: false }
    })
    setPending(null)
  }
  async function extract() {
    if (!selected || selected.kind !== 'image' || requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    setBusy(true); setError(null); setFinished(false); setEvidence(null)
    onChange(current => ({ ...current, reportDetailsConfirmed: false }))
    const valid = () => requestRef.current === controller && !controller.signal.aborted
      && latestDraft.current.reportFiles.map(file => file.id).join(',') === filesKey
    try {
      const response = await extractReport(selected, controller.signal)
      if (!valid()) return
      onChange(current => ({ ...current, reportOcr: { ...current.reportOcr, [selected.id]: response }, reportDetailsConfirmed: false }))
      if (response.rows.length && latestDraft.current.reportDetails.length) setPending(response)
      else if (response.rows.length) accept(response)
      setFinished(true)
    } catch (cause) {
      if (!valid()) return
      const messages = { upload_too_large: 'tooLarge', image_dimensions: 'dimensions', invalid_image: 'invalid', unsupported_image: 'invalid', ocr_busy: 'busy', ocr_unavailable: 'unavailable', ocr_failed: 'failure', timeout: 'timeout', invalid_response: 'badResponse' } as const
      setError(cause instanceof OcrError ? messages[cause.code] : 'unavailable')
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setBusy(false) }
    }
  }
  function showSource(row: ReportDetail, field: ReportField) {
    const id = row.sourceAttachmentId!
    const next = { attachmentId: id, detections: row.evidence![field].sources, readings: row.evidence![field].readings, image: row.sourceImage ?? draft.reportOcr[id]?.image }
    if (draft.reportFiles.some(file => file.id === id) && selected?.id !== id) {
      setSelectedId(id)
      // Preserve the requested highlight across the selection reset effect.
      queuedEvidence.current = next
    } else setEvidence(next)
  }
  const queuedEvidence = useRef<typeof evidence>(null)
  useEffect(() => {
    if (queuedEvidence.current) { setEvidence(queuedEvidence.current); queuedEvidence.current = null }
  }, [selected?.id])
  const sourceAvailable = evidence && draft.reportFiles.some(file => file.id === evidence.attachmentId)
  const locked = busy || pending !== null
  return <>
    <div className="flow-heading"><span className="eyebrow">03 / {t('verify')}</span><h1>{t('verifyTitle')}</h1><p>{t('verifyIntro')}</p></div>
    <div className="manual-entry-notice"><ClipboardCheck size={19} /><span>{t('manualEntry')}</span></div>
    <div className="verification-workspace">
      <div className="verification-source">
        <ReportOriginal files={draft.reportFiles} selectedId={selected?.id ?? ''} onSelect={setSelectedId}
          highlight={evidence && sourceAvailable && evidence.attachmentId === selected?.id && evidence.image ? { image: evidence.image, detections: evidence.detections } : undefined} />
        <section className="source-evidence form-panel" aria-label={copy.sourceTitle}>
          <h2>{copy.sourceTitle}</h2>
          {!evidence ? <p>{copy.sourceHint}</p> : !sourceAvailable ? <p role="status">{copy.sourceMissing}</p> : <>
            {!!evidence.readings?.length && <div className="normalized-readings"><h3>{copy.normalized}</h3><p>{copy.readingHelp}</p><ul>{evidence.readings.map((r, i) => <li key={i}><span>{copy[r.sources[0]?.method ?? 'original']}</span><span lang="en">{r.normalized_text}</span></li>)}</ul></div>}
            <ul>{evidence.detections.map(d => <li key={d.id}><span>{copy.raw} · {copy[d.method ?? 'original']}</span><q lang="en">{d.text}</q><span>{copy.confidence}: {Math.round(d.confidence * 100)}%</span><span className="source-coordinates">{d.bbox.map(([x, y]) => `(${Math.round(x)}, ${Math.round(y)})`).join(' · ')}</span></li>)}</ul></>}
        </section>
      </div>
      <div className="form-panel verification-editor">
        <section className="ocr-controls" aria-labelledby="ocr-heading" aria-busy={busy}>
          <h2 id="ocr-heading"><ScanText size={19} />{copy.title}</h2>
          <p id="ocr-notice">{copy.notice}</p><p className="ocr-limits">{copy.limits}</p>
          {selected?.kind === 'pdf' && <p className="info-box">{copy.pdf}</p>}
          <div className="flex flex-wrap gap-3 mt-4">
            <button type="button" className="button button-secondary" onClick={extract} disabled={!selected || selected.kind === 'pdf' || locked} aria-describedby="ocr-notice">{busy ? copy.extracting : error ? t('retry') : copy.extract}</button>
            {busy && <button type="button" className="text-button" onClick={cancel}>{copy.cancel}</button>}
          </div>
          {error && <p className="ocr-error" role="alert">{copy[error]}</p>}
          <p role="status" className="ocr-status">{busy ? copy.extracting : finished && raw ? raw.rows.length ? copy.done : raw.detections.length ? copy.empty : copy.noText : ''}</p>
          {finished && raw?.warnings.some(code => ['refinement_budget_reached', 'refinement_detection_limit'].includes(code)) && <p className="info-box">{copy.partial}</p>}
        </section>
        <ReportDetailsTable rows={draft.reportDetails} confirmed={draft.reportDetailsConfirmed} onSource={showSource} onChange={(reportDetails) => onChange(current => ({ ...current, reportDetails }))} />
        <p className="manual-entry-help">{t('manualEntryHelp')}</p>
        {raw && <details className="raw-detections"><summary>{copy.raw} ({raw.detections.length})</summary><p>{copy.rawHelp}</p>{!raw.detections.length ? <p>{copy.noText}</p> : <ul>{raw.detections.map(d => <li key={d.id}><button type="button" onClick={() => setEvidence({ attachmentId: raw.source_attachment_id, image: raw.image, detections: [d] })}><span lang="en">{d.text}</span><small>{copy.confidence}: {Math.round(d.confidence * 100)}%</small></button></li>)}</ul>}</details>}
      </div>
    </div>
    <form className="verification-confirmation" onSubmit={(event) => { event.preventDefault(); if (draft.reportDetailsConfirmed && !locked) onContinue() }}>
      <label className="confirmation-label" htmlFor="report-details-confirmed">
        <input id="report-details-confirmed" type="checkbox" required disabled={locked} checked={draft.reportDetailsConfirmed} onChange={(event) => { const checked = event.target.checked; onChange(current => ({ ...current, reportDetailsConfirmed: checked })) }} aria-describedby="report-confirmation-help" />
        <span>{t('confirmReportDetails')}</span>
      </label>
      <p id="report-confirmation-help">{t('confirmationHelp')}</p>
      <div className="verification-next"><div><Info size={18} /><p>{t('verificationDemoNotice')}</p></div><button type="submit" className="button button-primary" disabled={!draft.reportDetailsConfirmed || locked}>{t('viewDemo')}<ArrowRight size={18} /></button></div>
    </form>
    {pending && <Dialog title={copy.pendingTitle} onClose={() => setPending(null)}><p className="muted mt-4">{copy.pendingBody}</p><div className="flex flex-wrap gap-3 mt-6"><button type="button" className="button button-primary" onClick={() => accept(pending)}>{copy.addDrafts}</button><button type="button" className="button button-secondary" onClick={() => setPending(null)}>{copy.discard}</button></div></Dialog>}
  </>
}
