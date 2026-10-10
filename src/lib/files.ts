import type { Attachment } from './types'
import type { TextKey } from './i18n'

export const MAX_FILE_SIZE = 10 * 1024 * 1024
export const MAX_TOTAL_SIZE = 50 * 1024 * 1024
export const MAX_FILES = 10

export function validateFile(file: File, existing: Attachment[], imagesOnly = false): TextKey | null {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const expectedMime = extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
    : extension === 'png' ? 'image/png' : !imagesOnly && extension === 'pdf' ? 'application/pdf' : null
  if (!expectedMime || (file.type && file.type !== expectedMime)) return imagesOnly ? 'wrongPhoto' : 'wrongType'
  if (!file.size) return 'emptyFile'
  if (file.size > MAX_FILE_SIZE) return 'tooLarge'
  if (existing.some(({ file: added }) => added.name === file.name && added.size === file.size && added.lastModified === file.lastModified)) return 'duplicate'
  if (existing.length >= MAX_FILES) return 'tooMany'
  if (existing.reduce((sum, item) => sum + item.file.size, 0) + file.size > MAX_TOTAL_SIZE) return 'tooMuch'
  return null
}

export function makeAttachment(file: File): Attachment {
  return { id: crypto.randomUUID(), file, url: URL.createObjectURL(file), kind: /\.pdf$/i.test(file.name) ? 'pdf' : 'image' }
}

export function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function releaseFiles(files: Attachment[]) {
  files.forEach((file) => URL.revokeObjectURL(file.url))
}
