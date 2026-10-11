import type { ExtractedField, OcrResponse, ReportField } from './ocr'

export type Flow = 'report' | 'symptoms' | 'medicine'
export type Screen = 'home' | 'entry' | 'review' | 'verify' | 'results'
export type Severity = '' | 'mild' | 'moderate' | 'severe'

export interface Attachment {
  id: string
  file: File
  url: string
  kind: 'image' | 'pdf'
}

export interface SymptomsDraft {
  description: string
  duration: string
  severity: Severity
  age: string
  conditions: string
  allergies: string
  medicines: string
}

export interface ReportDetail {
  id: string
  testName: string
  result: string
  unit: string
  referenceRange: string
  sourceAttachmentId?: string
  sourceImage?: { width: number; height: number }
  evidence?: Record<ReportField, ExtractedField>
  correctedFields?: ReportField[]
}

export interface SessionDraft {
  reportFiles: Attachment[]
  reportNotes: string
  reportDetails: ReportDetail[]
  reportDetailsConfirmed: boolean
  reportOcr: Record<string, OcrResponse>
  symptoms: SymptomsDraft
  medicineName: string
  medicineFiles: Attachment[]
}

export function emptyDraft(): SessionDraft {
  return {
    reportFiles: [], reportNotes: '', reportDetails: [], reportDetailsConfirmed: false, reportOcr: {},
    medicineName: '', medicineFiles: [],
    symptoms: { description: '', duration: '', severity: '', age: '', conditions: '', allergies: '', medicines: '' },
  }
}
