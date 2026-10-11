import { useEffect, useRef, useState } from 'react'
import { HeartHandshake, LockKeyhole } from 'lucide-react'
import { Dialog } from './components/Dialog'
import { FlowLayout, Footer, Header } from './components/Layout'
import { Home } from './pages/Home'
import { Entry } from './pages/Entry'
import { Review } from './pages/Review'
import { VerifyReport } from './pages/VerifyReport'
import { Results } from './pages/Results'
import { useLanguage } from './lib/i18n'
import { emptyDraft } from './lib/types'
import type { Flow, Screen, SessionDraft } from './lib/types'
import { releaseFiles } from './lib/files'

export function App() {
  const { t } = useLanguage()
  const [screen, setScreen] = useState<Screen>('home')
  const [flow, setFlow] = useState<Flow>('report')
  const [draft, setDraft] = useState(emptyDraft)
  const [about, setAbout] = useState(false)
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [directDemo, setDirectDemo] = useState(false)
  const draftRef = useRef(draft)
  const mainRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)

  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => () => { releaseFiles([...draftRef.current.reportFiles, ...draftRef.current.medicineFiles]) }, [])
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    window.scrollTo({ top: 0, behavior: 'instant' })
    mainRef.current?.focus({ preventScroll: true })
  }, [screen, flow])

  function start(selectedFlow: Flow) { setFlow(selectedFlow); setDirectDemo(false); setScreen('entry') }
  function restart() {
    releaseFiles([...draft.reportFiles, ...draft.medicineFiles])
    setDraft(emptyDraft())
    setConfirmRestart(false)
    setDirectDemo(false)
    setScreen('home')
  }
  function back() {
    if (screen === 'entry' || directDemo) setScreen('home')
    else if (screen === 'review') setScreen('entry')
    else if (screen === 'results' && flow === 'report') setScreen('verify')
    else setScreen('review')
  }
  function updateDraft(change: SessionDraft | ((current: SessionDraft) => SessionDraft)) {
    setDraft((current) => {
      const next = typeof change === 'function' ? change(current) : change
      const reportsChanged = next.reportFiles.length !== current.reportFiles.length
        || next.reportFiles.some((file, index) => file.id !== current.reportFiles[index]?.id)
      const detailsChanged = next.reportDetails !== current.reportDetails || next.reportOcr !== current.reportOcr
      const reportOcr = reportsChanged ? Object.fromEntries(Object.entries(next.reportOcr).filter(([id]) => next.reportFiles.some(file => file.id === id))) : next.reportOcr
      return { ...next, reportOcr, reportDetailsConfirmed: reportsChanged || detailsChanged ? false : next.reportDetailsConfirmed }
    })
  }
  function how() {
    setScreen('home')
    window.setTimeout(() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }), 0)
  }

  return <><a className="skip-link" href="#main-content">{t('skip')}</a><Header screen={screen} onHome={() => setScreen('home')} onHow={how} onAbout={() => setAbout(true)} /><main ref={mainRef} id="main-content" tabIndex={-1}>
    {screen === 'home' ? <Home onStart={start} onDemo={() => { setDirectDemo(true); setScreen('results') }} /> : <FlowLayout flow={flow} screen={screen} onBack={back}>
      {screen === 'entry' && <Entry key={flow} flow={flow} draft={draft} onChange={updateDraft} onContinue={() => setScreen('review')} />}
      {screen === 'review' && <Review flow={flow} draft={draft} onEdit={() => setScreen('entry')} onContinue={() => { setDirectDemo(false); setScreen(flow === 'report' ? 'verify' : 'results') }} />}
      {screen === 'verify' && flow === 'report' && <VerifyReport draft={draft} onChange={updateDraft} onContinue={() => { if (draft.reportDetailsConfirmed) setScreen('results') }} />}
      {screen === 'results' && <Results flow={flow} draft={draft} showInputs={!directDemo} onEdit={() => setScreen(flow === 'report' ? 'verify' : 'entry')} onRestart={() => setConfirmRestart(true)} />}
    </FlowLayout>}
  </main><Footer onAbout={() => setAbout(true)} />
    {about && <Dialog title={t('demoAboutTitle')} onClose={() => setAbout(false)}><span className="about-icon"><HeartHandshake size={32} /></span><p className="muted leading-relaxed">{t('demoAboutBody')}</p><div className="info-box mt-5"><LockKeyhole size={20} className="shrink-0" /><p>{t('privacyBody')}</p></div><p className="text-sm font-medium mt-5">{t('englishOnly')}</p><p className="text-sm muted mt-3" lang="en">AI guidance may contain errors. A qualified clinician confirms diagnosis.</p><button type="button" className="button button-primary w-full mt-6" onClick={() => setAbout(false)}>{t('close')}</button></Dialog>}
    {confirmRestart && <Dialog title={t('restartTitle')} onClose={() => setConfirmRestart(false)}><p className="muted mt-4 leading-relaxed">{t('restartBody')}</p><div className="flex flex-wrap justify-end gap-3 mt-6"><button type="button" className="button button-secondary" onClick={() => setConfirmRestart(false)}>{t('cancel')}</button><button type="button" className="button button-primary" onClick={restart}>{t('clear')}</button></div></Dialog>}
  </>
}
