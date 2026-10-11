import { ArrowRight, FileCheck2, Pencil, Sparkles } from 'lucide-react'
import { FileList } from '../components/FileUpload'
import { ReportDetailsTable } from '../components/ReportDetailsTable'
import { useLanguage } from '../lib/i18n'
import type { TextKey } from '../lib/i18n'
import type { Flow, SessionDraft } from '../lib/types'

export function InputSummary({ flow, draft, includeReportDetails = true }: { flow: Flow; draft: SessionDraft; includeReportDetails?: boolean }) {
  const { t } = useLanguage()
  const rows: [TextKey, string][] = flow === 'symptoms' ? [
    ['description', draft.symptoms.description], ['duration', draft.symptoms.duration], ['severity', draft.symptoms.severity ? t(draft.symptoms.severity) : ''],
    ['age', draft.symptoms.age], ['conditions', draft.symptoms.conditions], ['allergies', draft.symptoms.allergies], ['medicines', draft.symptoms.medicines],
  ] : flow === 'medicine' ? [['medicineName', draft.medicineName]] : [['notes', draft.reportNotes]]
  const files = flow === 'report' ? draft.reportFiles : flow === 'medicine' ? draft.medicineFiles : null
  return <div className="input-summary"><dl className="summary-list">{rows.map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd className={!value.trim() ? 'muted' : ''}>{value.trim() || t('notProvided')}</dd></div>)}</dl>{files && <div className="mt-6"><p className="text-sm font-semibold mb-3">{t('files')} <span className="count-badge">{files.length}</span></p>{files.length ? <FileList files={files} /> : <p className="text-sm muted">{t('noFiles')}</p>}</div>}{includeReportDetails && flow === 'report' && draft.reportDetails.length > 0 && <div className="mt-6"><p className="text-xs muted mb-3">{t('manualEntry')}</p><ReportDetailsTable rows={draft.reportDetails} confirmed={draft.reportDetailsConfirmed} /></div>}</div>
}

export function Review({ flow, draft, onEdit, onContinue }: { flow: Flow; draft: SessionDraft; onEdit: () => void; onContinue: () => void }) {
  const { t } = useLanguage()
  return <><div className="flow-heading"><span className="eyebrow">02 / {t('review')}</span><h1>{t('reviewTitle')}</h1><p>{t('reviewBody')}</p></div><section className="form-panel"><div className="panel-heading"><div className="flex items-center gap-3"><span className="small-icon"><FileCheck2 size={21} /></span><div><h2 className="font-semibold">{t('yourInputs')}</h2><span className="text-xs muted">{t('notAnalyzed')}</span></div></div><button type="button" className="text-button" onClick={onEdit}><Pencil size={15} />{t('edit')}</button></div><InputSummary flow={flow} draft={draft} /></section><div className="demo-notice"><Sparkles size={24} className="shrink-0" /><div><h2 className="font-semibold">{t(flow === 'report' ? 'reportReviewNotice' : 'demoNotice')}</h2><p className="text-sm leading-relaxed mt-2">{t(flow === 'report' ? 'reportReviewBody' : 'demoNoticeBody')}</p><p className="text-xs mt-3 font-semibold">{t('englishOnly')}</p></div></div><div className="flex justify-end mt-6"><button type="button" className="button button-primary" onClick={onContinue}>{t(flow === 'report' ? 'verifyTitle' : 'viewDemo')}<ArrowRight size={18} /></button></div></>
}
