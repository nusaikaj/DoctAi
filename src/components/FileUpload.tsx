import { useId, useRef, useState } from 'react'
import { AlertCircle, Camera, FileText, ImagePlus, Upload, X } from 'lucide-react'
import { CameraCapture } from './CameraCapture'
import { Dialog } from './Dialog'
import { useLanguage } from '../lib/i18n'
import type { TextKey } from '../lib/i18n'
import { formatSize, makeAttachment, validateFile } from '../lib/files'
import type { Attachment } from '../lib/types'

export function FileList({ files, onRemove }: { files: Attachment[]; onRemove?: (id: string) => void }) {
  const { t } = useLanguage()
  const [preview, setPreview] = useState<Attachment | null>(null)
  return <>
    <ul className="file-list">
      {files.map((item) => <li key={item.id} className="file-item">
        {item.kind === 'image' ? <button type="button" className="file-thumbnail" aria-label={`${t('view')}: ${item.file.name}`} onClick={() => setPreview(item)}><img src={item.url} alt="" onError={(event) => { event.currentTarget.style.display = 'none' }} /><ImagePlus className="thumbnail-fallback" size={20} /></button> : <span className="pdf-thumbnail"><FileText size={24} /></span>}
        <div className="min-w-0 flex-1"><p className="truncate font-medium" title={item.file.name}>{item.file.name}</p><p className="text-xs muted mt-1">{item.kind === 'pdf' ? t('allPages') : item.file.name.split('.').pop()?.toUpperCase()} <span className="mx-1">·</span> {formatSize(item.file.size)}</p></div>
        {onRemove && <button type="button" className="icon-button" aria-label={`${t('remove')}: ${item.file.name}`} onClick={() => onRemove(item.id)}><X size={18} /></button>}
      </li>)}
    </ul>
    {preview && <Dialog title={preview.file.name} onClose={() => setPreview(null)} wide><img className="preview-image" src={preview.url} alt={`${t('view')}: ${preview.file.name}`} /><p className="text-sm muted mt-3">{formatSize(preview.file.size)}</p></Dialog>}
  </>
}

export function FileUpload({ files, onChange, imagesOnly = false }: { files: Attachment[]; onChange: (files: Attachment[]) => void; imagesOnly?: boolean }) {
  const { t } = useLanguage()
  const inputRef = useRef<HTMLInputElement>(null)
  const [camera, setCamera] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [errors, setErrors] = useState<{ name: string; key: TextKey }[]>([])
  const id = useId()

  function addFiles(incoming: File[]) {
    const next = [...files]
    const issues: { name: string; key: TextKey }[] = []
    for (const file of incoming) {
      const issue = validateFile(file, next, imagesOnly)
      if (issue) issues.push({ name: file.name, key: issue })
      else next.push(makeAttachment(file))
    }
    setErrors(issues)
    onChange(next)
  }

  function removeFile(id: string) {
    const removed = files.find((file) => file.id === id)
    if (removed) URL.revokeObjectURL(removed.url)
    onChange(files.filter((file) => file.id !== id))
    setErrors([])
  }

  function chooseFiles() { inputRef.current?.click() }

  return <div>
    <div className={`drop-zone ${dragging ? 'is-dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false) }} onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(Array.from(event.dataTransfer.files)) }}>
      <span className="upload-icon"><Upload size={25} strokeWidth={1.6} /></span>
      <p className="font-semibold mt-4">{t('drop')}</p>
      <p id={`${id}-help`} className="text-sm muted mt-2">{t(imagesOnly ? 'photoHelp' : 'uploadHelp')}</p>
      <div className="flex flex-wrap items-center justify-center gap-3 mt-5"><button type="button" className="button button-primary" onClick={chooseFiles}><Upload size={17} />{t('browse')}</button><span className="text-xs muted">{t('or')}</span><button type="button" className="button button-secondary" onClick={() => setCamera(true)}><Camera size={18} />{t('camera')}</button></div>
      <input ref={inputRef} type="file" className="sr-only" tabIndex={-1} aria-label={t('addFiles')} aria-describedby={`${id}-help`} accept={imagesOnly ? '.jpg,.jpeg,.png,image/jpeg,image/png' : '.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf'} multiple onChange={(event) => { addFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
    </div>
    <p className="text-xs muted mt-3">{t('fileLimits')}</p>
    {!imagesOnly && <p className="text-xs muted mt-2 leading-relaxed">{t('pdfHelp')}</p>}
    {errors.length > 0 && <div className="error-box mt-4" role="alert"><AlertCircle size={19} className="shrink-0 mt-0.5" /><div><p className="font-semibold">{t('uploadIssues')}</p><ul className="mt-1 space-y-1">{errors.map((error, index) => <li key={index}><span className="font-medium break-all">{error.name}:</span> {t(error.key)}</li>)}</ul></div></div>}
    {files.length > 0 && <div className="mt-6"><p className="text-sm font-semibold mb-3">{t('files')} <span className="count-badge">{files.length}</span></p><FileList files={files} onRemove={removeFile} /></div>}
    {camera && <CameraCapture onClose={() => setCamera(false)} onConfirm={(file) => { addFiles([file]); setCamera(false) }} onUpload={() => { setCamera(false); chooseFiles() }} />}
  </div>
}
