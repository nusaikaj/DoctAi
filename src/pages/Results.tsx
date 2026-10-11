import { useState } from 'react'
import { ArrowDownToLine, ArrowUpRight, BookOpen, Check, ChevronDown, CircleHelp, ClipboardList, FileText, Lightbulb, MessageCircle, Pencil, RotateCcw, Sparkles, Stethoscope } from 'lucide-react'
import { fictionalExample as sample, fictionalSummary } from '../data/demo'
import { useLanguage } from '../lib/i18n'
import type { Flow, SessionDraft } from '../lib/types'
import { InputSummary } from './Review'

function SampleContent() {
  return <div lang="en" data-testid="fictional-content" className="sample-content">
    <section className="result-card sample-report"><div className="result-card-heading"><span className="small-icon"><FileText size={20} /></span><div><p className="eyebrow">01 / THE REPORT, IN PLAIN LANGUAGE</p><h2>A small part of the bigger picture.</h2></div></div><div className="fictional-person"><span>FICTIONAL PERSON</span><b>{sample.name}</b><p>{sample.context}</p></div><div className="lab-result"><div><h3>{sample.test}</h3><p>Fictional lab value</p></div><div className="lab-value">{sample.value}<span>{sample.unit}</span></div></div><div className="sample-range"><span className="range-dot" /><p>Within the fictional example range <strong>{sample.range}</strong></p></div><p className="result-copy">{sample.explanation}</p><p className="result-footnote">Illustrative numbers only. Do not compare these with your own results.</p></section>
    <section className="uncertainty-card"><CircleHelp size={22} className="shrink-0" /><div><h2>What this example cannot tell us</h2><p>{sample.uncertainty}</p></div></section>
    <div className="results-two-column"><section className="result-card"><span className="small-icon"><Lightbulb size={21} /></span><p className="eyebrow mt-5">02 / A POSSIBLE NEXT STEP</p><h2>Make room for a conversation.</h2><p className="result-copy">{sample.nextStep}</p></section><section className="result-card"><span className="small-icon blue"><Stethoscope size={21} /></span><p className="eyebrow mt-5">03 / SPECIALTY GUIDANCE</p><h2>{sample.specialty}</h2><p className="result-copy">{sample.specialtyBody}</p></section></div>
    <section className="result-card"><div className="result-card-heading"><span className="small-icon"><MessageCircle size={21} /></span><div><p className="eyebrow">04 / GOOD QUESTIONS TO BRING</p><h2>A more prepared conversation.</h2></div></div><ul className="sample-questions">{sample.questions.map((question) => <li key={question}><span><Check size={15} /></span>{question}</li>)}</ul></section>
    <section className="result-card sources-card"><div className="flex items-start gap-3"><BookOpen size={21} className="shrink-0 mt-1" /><div><h2>Sources & references <span className="placeholder-badge">Placeholder</span></h2><p className="result-copy">Verified references connected to a person’s information would appear here in a future version. No sources have been matched to your files or details.</p><a href="https://medlineplus.gov/lab-tests/hemoglobin-test/" target="_blank" rel="noreferrer" className="source-link">General background: MedlinePlus — Hemoglobin Test <ArrowUpRight size={15} /><span className="sr-only"> (opens in a new tab)</span></a><p className="result-footnote">Educational background only; not evidence for the fictional values or your information.</p></div></div></section>
  </div>
}

export function Results({ flow, draft, showInputs, onEdit, onRestart }: { flow: Flow; draft: SessionDraft; showInputs: boolean; onEdit: () => void; onRestart: () => void }) {
  const { t, language } = useLanguage()
  const [downloaded, setDownloaded] = useState(false)

  function download() {
    const url = URL.createObjectURL(new Blob([fictionalSummary], { type: 'text/plain;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'doct-ai-fictional-consultation-summary.txt'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    // Keep the blob available until the browser has started the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setDownloaded(true)
  }

  return <><div className="flow-heading"><span className="eyebrow">{flow === 'report' && showInputs ? '04' : '03'} / {t('sample')}</span><h1 lang="en">Demo — sample results</h1>{language !== 'en' && <p className="font-medium">{t('demoTitle')}</p>}<p>{t('resultsIntro')}</p></div><div className="results-banner"><Sparkles size={24} className="shrink-0" /><div><strong>{t('demoNotice')}</strong><p>{t('demoNoticeBody')}</p><span>{t('englishOnly')}</span></div></div>
    {showInputs && <details className="user-inputs-details"><summary><span>{t('yourInputs')}<span className="not-analyzed">{t('notAnalyzed')}</span></span><ChevronDown size={18} /></summary><div className="p-5 pt-0"><InputSummary flow={flow} draft={draft} includeReportDetails={false} /><button type="button" className="text-button mt-5" onClick={onEdit}><Pencil size={15} />{t('edit')}</button></div></details>}
    <div className="sample-divider"><span>{t('fictional')}</span></div><SampleContent />
    <section className="consultation-card"><div className="flex items-start gap-4"><span className="summary-icon"><ClipboardList size={26} strokeWidth={1.6} /></span><div lang="en"><p className="eyebrow">05 / FICTIONAL CONSULTATION SUMMARY</p><h2>A sample to take away.</h2><p>A short recap of Alex’s fictional report, its limits, and questions for a clinician. Your own information is not included.</p></div></div><details className="summary-preview" lang="en"><summary>Read the fictional summary<ChevronDown size={17} /></summary><pre>{fictionalSummary}</pre></details><button type="button" className="button button-primary" onClick={download}><ArrowDownToLine size={18} />{t('download')}</button><p role="status" className="text-xs mt-3">{downloaded ? t('downloaded') : 'TXT · fictional example · English only'}</p></section>
    <div className="result-end"><button type="button" className="text-button" onClick={onRestart}><RotateCcw size={16} />{t('startOver')}</button></div>
  </>
}
