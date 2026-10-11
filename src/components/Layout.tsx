import type { ReactNode } from 'react'
import { ArrowLeft, Check, ChevronDown, Globe2, HeartHandshake, Info, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react'
import { Brand } from './Brand'
import { useLanguage } from '../lib/i18n'
import type { Language } from '../lib/i18n'
import type { Flow, Screen } from '../lib/types'

export function Header({ screen, onHome, onHow, onAbout }: { screen: Screen; onHome: () => void; onHow: () => void; onAbout: () => void }) {
  const { t, language, setLanguage } = useLanguage()
  return <header className="site-header"><div className="header-inner page-width">
    <button type="button" onClick={onHome} aria-label={`Doct AI — ${t('home')}`} className="brand-link"><Brand /></button>
    <nav aria-label="Main navigation" className="desktop-nav"><button type="button" className={screen === 'home' ? 'nav-link active' : 'nav-link'} onClick={onHome}>{t('home')}</button><button type="button" className="nav-link" onClick={onHow}>{t('howItWorks')}</button><button type="button" className="nav-link" onClick={onAbout}>{t('about')}</button></nav>
    <div className="flex items-center gap-4"><label className="language-select"><Globe2 size={16} aria-hidden="true" /><span className="sr-only">{t('language')}</span><select value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="ta">தமிழ்</option><option value="si">සිංහල</option></select><ChevronDown size={13} aria-hidden="true" /></label><span className="prototype-badge"><span />{t('prototype')}</span></div>
  </div></header>
}

export function Footer({ onAbout }: { onAbout: () => void }) {
  const { t } = useLanguage()
  return <footer className="site-footer"><div className="page-width"><div className="footer-top"><div><Brand small /><p className="text-xs muted mt-3">{t('footerLine')}</p></div><div className="footer-disclaimer" lang="en"><ShieldCheck size={18} className="shrink-0" /><p>AI guidance may contain errors.<br className="hidden sm:block" /> A qualified clinician confirms diagnosis.</p></div><button type="button" className="footer-link" onClick={onAbout}>{t('about')}<Info size={14} /></button></div><div className="footer-bottom"><span>© {new Date().getFullYear()} Doct AI</span><span>{t('questions')}</span><span>{t('prototype')}</span></div></div></footer>
}

export function FlowLayout({ flow, screen, onBack, children }: { flow: Flow; screen: Exclude<Screen, 'home'>; onBack: () => void; children: ReactNode }) {
  const { t } = useLanguage()
  const steps = flow === 'report' ? ['addDetails', 'review', 'verify', 'sample'] as const : ['addDetails', 'review', 'sample'] as const
  const currentStep = screen === 'entry' ? 0 : screen === 'review' ? 1 : screen === 'verify' ? 2 : steps.length - 1
  return <div className={`page-width flow-page ${screen === 'verify' ? 'verification-flow' : ''}`}>
    <button type="button" className="text-button back-button" onClick={onBack}><ArrowLeft size={17} />{t(screen === 'entry' ? 'backHome' : 'back')}</button>
    <div className="flow-grid"><aside className="flow-sidebar"><span className={`flow-label ${flow}`}><Sparkles size={15} />DOCT AI</span><h2 className="mt-4 text-2xl font-semibold tracking-tight">{t(flow)}</h2><p className="muted text-sm mt-3 leading-relaxed">{t('supportNote')}</p>
      <ol className={`step-list ${flow === 'report' ? 'report-steps' : ''}`} aria-label={t('howItWorks')}>{steps.map((step, index) => <li key={step} className={index === currentStep ? 'current' : index < currentStep ? 'complete' : ''} aria-current={index === currentStep ? 'step' : undefined}><span className="step-number">{index < currentStep ? <Check size={16} /> : index + 1}</span><span>{t(step)}</span></li>)}</ol>
      <div className="session-note"><LockKeyhole size={19} /><p className="eyebrow mt-3">{t('session')}</p><p className="text-sm muted mt-2 leading-relaxed">{t('sessionBody')}</p></div>
    </aside><div className="min-w-0">{children}</div></div>
  </div>
}

export function NextNotice() {
  const { t } = useLanguage()
  return <div className="next-notice"><HeartHandshake size={23} className="shrink-0" /><div><p className="font-semibold text-sm">{t('whatNext')}</p><p className="text-sm mt-1 leading-relaxed">{t('whatNextBody')}</p></div></div>
}
