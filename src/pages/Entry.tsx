import { useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertCircle, ArrowRight, Info } from 'lucide-react'
import { FileUpload } from '../components/FileUpload'
import { NextNotice } from '../components/Layout'
import { useLanguage } from '../lib/i18n'
import type { TextKey } from '../lib/i18n'
import type { Flow, SessionDraft, SymptomsDraft } from '../lib/types'

function Field({ label, id, optional, children }: { label: string; id: string; optional?: boolean; children: ReactNode }) {
  const { t } = useLanguage()
  return <div className="form-field"><label htmlFor={id}>{label}{optional && <span className="optional">{t('optional')}</span>}</label>{children}</div>
}

export function Entry({ flow, draft, onChange, onContinue }: { flow: Flow; draft: SessionDraft; onChange: (next: SessionDraft) => void; onContinue: () => void }) {
  const { t } = useLanguage()
  const [error, setError] = useState<TextKey | null>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  const updateSymptoms = (key: keyof SymptomsDraft, value: string) => onChange({ ...draft, symptoms: { ...draft.symptoms, [key]: value } })
  const heading = flow === 'report' ? 'reportIntro' : flow === 'symptoms' ? 'symptomsIntro' : 'medicineIntro'
  const help = flow === 'report' ? 'reportHelp' : flow === 'symptoms' ? 'symptomsHelp' : 'medicineHelp'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    let issue: TextKey | null = null
    if (flow === 'report' && !draft.reportFiles.length) issue = 'needReport'
    if (flow === 'medicine' && !draft.medicineName.trim() && !draft.medicineFiles.length) issue = 'needMedicine'
    if (flow === 'symptoms') {
      const { description, duration, severity, age } = draft.symptoms
      if (!description.trim() || !duration.trim() || !severity) issue = 'needSymptoms'
      else if (age && (!/^\d+$/.test(age) || Number(age) > 120)) issue = 'invalidAge'
    }
    setError(issue)
    if (issue) requestAnimationFrame(() => errorRef.current?.focus())
    else onContinue()
  }

  return <><div className="flow-heading"><span className="eyebrow">01 / {t('addDetails')}</span><h1>{t(heading)}</h1><p>{t(help)}</p></div>
    <form onSubmit={submit} noValidate className="form-panel" aria-label={t(flow)}>
      {error && <div ref={errorRef} tabIndex={-1} className="error-box mb-6" role="alert"><AlertCircle size={20} className="shrink-0" /><div><p className="font-semibold">{t('validationTitle')}</p><p className="mt-1">{t(error)}</p></div></div>}
      {flow === 'report' && <><h2 className="form-section-title">{t('addFiles')} <span className="required-dot" aria-label={t('required')}>*</span></h2><FileUpload files={draft.reportFiles} onChange={(reportFiles) => onChange({ ...draft, reportFiles })} /><div className="mt-7"><Field label={t('notes')} id="report-notes" optional><textarea id="report-notes" value={draft.reportNotes} onChange={(event) => onChange({ ...draft, reportNotes: event.target.value })} placeholder={t('notesPlaceholder')} rows={3} maxLength={2000} /></Field></div></>}
      {flow === 'symptoms' && <div className="space-y-6">
        <Field label={t('description')} id="symptoms-description"><textarea id="symptoms-description" required aria-invalid={error === 'needSymptoms' && !draft.symptoms.description.trim()} value={draft.symptoms.description} onChange={(event) => updateSymptoms('description', event.target.value)} placeholder={t('descriptionPlaceholder')} rows={4} maxLength={2500} /></Field>
        <Field label={t('duration')} id="symptoms-duration"><input id="symptoms-duration" required aria-invalid={error === 'needSymptoms' && !draft.symptoms.duration.trim()} value={draft.symptoms.duration} onChange={(event) => updateSymptoms('duration', event.target.value)} placeholder={t('durationPlaceholder')} maxLength={120} /></Field>
        <fieldset><legend className="field-legend">{t('severity')}</legend><div className="severity-options">{(['mild', 'moderate', 'severe'] as const).map((level, index) => <label key={level} className={`severity-option ${draft.symptoms.severity === level ? 'selected' : ''}`}><input type="radio" name="severity" value={level} required checked={draft.symptoms.severity === level} onChange={() => updateSymptoms('severity', level)} /><span className={`severity-dots severity-${index}`} aria-hidden="true"><i /><i /><i /></span><span>{t(level)}</span></label>)}</div></fieldset>
        <div className="optional-context"><h2 className="form-section-title">{t('optionalContext')} <span className="optional">{t('optional')}</span></h2><p className="text-sm muted -mt-1 mb-5">{t('optionalHelp')}</p><div className="grid sm:grid-cols-2 gap-5">
          <Field label={t('age')} id="symptoms-age"><input id="symptoms-age" inputMode="numeric" type="number" min="0" max="120" step="1" aria-invalid={error === 'invalidAge'} value={draft.symptoms.age} onChange={(event) => updateSymptoms('age', event.target.value)} placeholder="—" /></Field>
          <Field label={t('conditions')} id="symptoms-conditions"><input id="symptoms-conditions" value={draft.symptoms.conditions} onChange={(event) => updateSymptoms('conditions', event.target.value)} placeholder={t('conditionsPlaceholder')} maxLength={600} /></Field>
          <Field label={t('allergies')} id="symptoms-allergies"><input id="symptoms-allergies" value={draft.symptoms.allergies} onChange={(event) => updateSymptoms('allergies', event.target.value)} placeholder={t('allergiesPlaceholder')} maxLength={600} /></Field>
          <Field label={t('medicines')} id="symptoms-medicines"><input id="symptoms-medicines" value={draft.symptoms.medicines} onChange={(event) => updateSymptoms('medicines', event.target.value)} placeholder={t('medicinesPlaceholder')} maxLength={600} /></Field>
        </div></div>
      </div>}
      {flow === 'medicine' && <><Field label={t('medicineName')} id="medicine-name"><input id="medicine-name" value={draft.medicineName} onChange={(event) => onChange({ ...draft, medicineName: event.target.value })} placeholder={t('medicinePlaceholder')} maxLength={200} /></Field><div className="form-divider"><span>{t('or')}</span></div><h2 className="form-section-title">{t('packaging')}</h2><FileUpload imagesOnly files={draft.medicineFiles} onChange={(medicineFiles) => onChange({ ...draft, medicineFiles })} /><div className="info-box mt-6"><Info size={20} className="shrink-0 mt-0.5" /><div><p className="font-semibold">{t('loosePills')}</p><p className="mt-1 leading-relaxed">{t('loosePillsBody')}</p></div></div></>}
      <div className="form-actions"><span className="text-xs muted">{t('private')}</span><button type="submit" className="button button-primary">{t('continue')}<ArrowRight size={18} /></button></div>
    </form><NextNotice /></>
}
