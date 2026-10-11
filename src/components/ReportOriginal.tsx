import { useState } from 'react'
import { FileText, ImageOff, Maximize2 } from 'lucide-react'
import { Dialog } from './Dialog'
import { useLanguage } from '../lib/i18n'
import type { Attachment } from '../lib/types'
import { formatSize } from '../lib/files'
import type { Detection } from '../lib/ocr'

export function ReportOriginal({ files, selectedId, onSelect, highlight }: {
  files: Attachment[]; selectedId: string; onSelect: (id: string) => void
  highlight?: { image: { width: number; height: number }; detections: Detection[] }
}) {
  const { t } = useLanguage()
  const [expanded, setExpanded] = useState(false)
  const [failedImages, setFailedImages] = useState<string[]>([])
  const selected = files.find((file) => file.id === selectedId) ?? files[0]
  const failed = selected && failedImages.includes(selected.id)
  function overlay() {
    return highlight && <svg className="source-overlay" viewBox={`0 0 ${highlight.image.width} ${highlight.image.height}`} aria-hidden="true">
      {highlight.detections.map(d => <polygon key={d.id} points={d.bbox.map(point => point.join(',')).join(' ')} />)}
    </svg>
  }

  return <section className="report-original form-panel" aria-labelledby="report-original-heading">
    <h2 id="report-original-heading">{t('originalReport')}</h2>
    <p className="muted text-xs mt-2 mb-4">{t('compareOriginal')}</p>
    {files.length > 1 && <label className="original-file-picker" htmlFor="original-report-file">
      <span>{t('chooseOriginal')}</span>
      <select id="original-report-file" value={selected?.id} onChange={(event) => onSelect(event.target.value)}>
        {files.map((file) => <option key={file.id} value={file.id}>{file.file.name}</option>)}
      </select>
    </label>}
    {!selected ? <p className="muted text-sm">{t('noFiles')}</p> : <>
      {selected.kind === 'pdf' ? <div className="original-pdf"><FileText size={35} strokeWidth={1.5} /><p>PDF</p><span>{t('pdfOriginalHelp')}</span></div>
        : failed ? <div className="original-pdf" role="status"><ImageOff size={30} /><p>{t('imageUnavailable')}</p></div>
          : <button type="button" className="original-image-button" aria-label={`${t('view')}: ${selected.file.name}`} onClick={() => setExpanded(true)}>
            <span className="source-image"><img src={selected.url} alt={`${t('originalReport')}: ${selected.file.name}`} onError={() => setFailedImages((previous) => [...previous, selected.id])} />{overlay()}</span>
            <span><Maximize2 size={14} />{t('viewLarger')}</span>
          </button>}
      <p className="original-filename" title={selected.file.name}>{selected.file.name}</p>
      <p className="text-xs muted mt-1">{formatSize(selected.file.size)}{selected.kind === 'pdf' && <> · {t('allPages')}</>}</p>
    </>}
    {expanded && selected?.kind === 'image' && <Dialog title={selected.file.name} onClose={() => setExpanded(false)} wide>
      <div className="source-image expanded-source"><img src={selected.url} alt={`${t('originalReport')}: ${selected.file.name}`} />{overlay()}</div>
    </Dialog>}
  </section>
}
