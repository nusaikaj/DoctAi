import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, ClipboardList, Plus, Trash2 } from 'lucide-react'
import { useLanguage } from '../lib/i18n'
import type { ReportDetail } from '../lib/types'
import { useOcrCopy } from '../lib/ocrCopy'
import type { ReportField } from '../lib/ocr'

const fields = ['testName', 'result', 'unit', 'referenceRange'] as const
type DetailField = typeof fields[number]

export function ReportDetailsTable({ rows, confirmed, onChange, onSource }: {
  rows: ReportDetail[]
  confirmed: boolean
  onChange?: (rows: ReportDetail[]) => void
  onSource?: (row: ReportDetail, field: ReportField) => void
}) {
  const { t } = useLanguage()
  const copy = useOcrCopy()
  const addRef = useRef<HTMLButtonElement>(null)
  const focusTarget = useRef<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => {
    if (focusTarget.current) {
      const element = document.getElementById(focusTarget.current)
      if (element) element.focus()
      else addRef.current?.focus()
      focusTarget.current = null
    }
  }, [rows])

  function addRow() {
    const row: ReportDetail = { id: crypto.randomUUID(), testName: '', result: '', unit: '', referenceRange: '' }
    focusTarget.current = `report-${row.id}-testName`
    onChange?.([...rows, row])
    setAnnouncement(t('rowAdded'))
  }

  function editRow(id: string, field: DetailField, value: string) {
    onChange?.(rows.map((row) => row.id === id ? { ...row, [field]: value, correctedFields: [...new Set([...(row.correctedFields ?? []), field])] } : row))
  }

  function removeRow(index: number) {
    const next = rows.filter((_, rowIndex) => rowIndex !== index)
    const adjacent = next[Math.min(index, next.length - 1)]
    focusTarget.current = adjacent ? `report-${adjacent.id}-remove` : 'report-add-row'
    onChange?.(next)
    setAnnouncement(t('rowRemoved'))
  }

  return <div className="report-details">
    <div className="report-table-heading">
      <h2>{t('enteredDetails')} <span className="count-badge">{rows.length}</span></h2>
      {onChange && <button ref={addRef} id="report-add-row" type="button" className="button button-secondary" onClick={addRow}><Plus size={16} />{t('addRow')}</button>}
    </div>
    <p id="report-status-help" className="report-status-help">{t('statusHelp')}</p>
    <div className="report-table-scroll" role="region" tabIndex={0} aria-label={t('enteredDetails')}>
      <table className="report-details-table" aria-describedby="report-status-help">
        <caption className="sr-only">{t('enteredDetails')} — {t('manualEntry')}</caption>
        <thead><tr>
          {fields.map((field) => <th scope="col" key={field}>{t(field)}</th>)}
          <th scope="col">{t('reviewStatus')}</th>
          {onChange && <th scope="col"><span className="sr-only">{t('removeRow')}</span></th>}
        </tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={onChange ? 6 : 5} className="report-empty-table"><ClipboardList size={27} aria-hidden="true" /><p>{t('noReportDetails')}</p><span>{t('emptyReportHelp')}</span></td></tr>
            : rows.map((row, index) => {
              const incomplete = fields.some((field) => !row[field].trim())
              const status = incomplete ? 'incomplete' : confirmed ? 'checkedByYou' : 'needsReview'
              return <tr key={row.id}>
                {fields.map((field) => <td key={field}>
                  {onChange ? <input
                    id={`report-${row.id}-${field}`}
                    type="text"
                    value={row[field]}
                    maxLength={2000}
                    autoComplete="off"
                    aria-label={`${t(field)} — ${t('row')} ${index + 1}`}
                    aria-describedby={`report-${row.id}-status`}
                    placeholder={t('notEntered')}
                    className={row[field].trim() ? '' : 'report-missing-field'}
                    onChange={(event) => editRow(row.id, field, event.target.value)}
                  /> : <span className={row[field].trim() ? '' : 'muted'}>{row[field].trim() || t('notEntered')}</span>}
                  {row.evidence && <div className="field-evidence">
                    {row.correctedFields?.includes(field) ? <span>{copy.corrected}</span> : row.evidence[field].flag && <span>{copy[row.evidence[field].flag]}</span>}
                    {onSource && row.evidence[field].sources.length > 0 && <button type="button" className="text-button" onClick={() => onSource(row, field)} aria-label={`${copy.source}: ${t(field)} — ${t('row')} ${index + 1}`}>{copy.source}</button>}
                  </div>}
                </td>)}
                <td><span id={`report-${row.id}-status`} className={`report-row-status ${incomplete ? 'incomplete' : confirmed ? 'checked' : ''}`}>
                  {incomplete ? <AlertCircle size={13} /> : confirmed ? <Check size={13} /> : <ClipboardList size={13} />}{t(status)}
                </span>{row.evidence && !confirmed && <span className="ocr-unverified">{copy.unverified}</span>}</td>
                {onChange && <td><button id={`report-${row.id}-remove`} type="button" className="icon-button" aria-label={`${t('removeRow')} ${index + 1}`} onClick={() => removeRow(index)}><Trash2 size={16} /></button></td>}
              </tr>
            })}
        </tbody>
      </table>
    </div>
    {onChange && <p role="status" className="sr-only">{announcement}</p>}
  </div>
}
