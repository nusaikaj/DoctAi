import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { useLanguage } from '../lib/i18n'

export function Dialog({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const { t } = useLanguage()
  useEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement as HTMLElement | null
    dialog.showModal()
    return () => { dialog.close(); opener?.focus() }
  }, [])
  return <dialog ref={ref} className={`app-dialog ${wide ? 'dialog-wide' : ''}`} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); onClose() }} onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <div className="dialog-content">
      <div className="flex items-start justify-between gap-4"><h2 id="dialog-title" className="text-xl font-semibold">{title}</h2><button type="button" className="icon-button shrink-0" onClick={onClose} aria-label={t('close')}><X size={20} /></button></div>
      {children}
    </div>
  </dialog>
}
