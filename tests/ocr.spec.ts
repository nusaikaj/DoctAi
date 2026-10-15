import { test, expect } from '@playwright/test'
import type { Page, Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import type { OcrResponse, Detection } from '../src/lib/ocr'

async function verification(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 240
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 800, 240)
    ctx.font = '24px sans-serif'; ctx.fillStyle = 'black'; ctx.fillText('SYNTHETIC OCR FIXTURE', 10, 50)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.getByLabel('Add files', { exact: true }).setInputFiles([
    { name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(encoded, 'base64') },
    { name: 'manual.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
  ])
  await page.getByRole('button', { name: 'Review my information' }).click()
  await page.getByRole('button', { name: 'Verify Report Details', exact: true }).click()
}

function responseFor(route: Route, mode: 'rows' | 'raw' | 'empty' = 'rows'): OcrResponse {
  const id = route.request().headers()['x-attachment-id']
  const detection = (id: string, text: string, bbox: [number, number][]): Detection => ({ id, text, bbox, confidence: .97 })
  const name = detection('name', 'PRIVATE-SYNTHETIC-TEST', [[-8, 5], [160, -6], [165, 40], [-4, 45]])
  const value = detection('value', '7.2', [[250, 5], [310, 5], [310, 30], [250, 30]])
  const unit = detection('unit', 'xyz', [[410, 5], [450, 5], [450, 30], [410, 30]])
  const field = (d: Detection) => ({ value: d.text, flag: null, sources: [d] })
  return {
    source_attachment_id: id, image: { width: 800, height: 240 },
    detections: mode === 'empty' ? [] : [name, value, unit],
    rows: mode !== 'rows' ? [] : [{ id: 'draft', source_attachment_id: id, review_status: 'unverified', fields: {
      testName: field(name), result: field(value), unit: field(unit), referenceRange: { value: '', flag: 'missing', sources: [] },
    } }], parser_status: mode === 'rows' ? 'drafts' : 'no_table', warnings: [],
  }
}

test('OCR service failure is distinct from a successful empty detection, with retry and preserved manual input', async ({ page }) => {
  let calls = 0
  await page.route('**/api/ocr', async route => {
    calls++
    if (calls === 1) await route.fulfill({ status: 503, json: { detail: { code: 'ocr_failed', message: 'PRIVATE-SERVER-EXCEPTION' } } })
    else await route.fulfill({ json: responseFor(route, 'empty') })
  })
  await verification(page)
  expect(calls).toBe(0)
  await expect(page.getByText(/sends only the selected image to the local backend/)).toBeVisible()
  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  await page.getByLabel('Test name — Row 1', { exact: true }).fill('Manual correction')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('The local OCR service failed')
  await expect(page.getByRole('alert')).not.toContainText('clearer')
  await expect(page.getByText('PRIVATE-SERVER-EXCEPTION')).toHaveCount(0)
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await expect(page.getByLabel('Test name — Row 1', { exact: true })).toHaveValue('Manual correction')
  await expect(page.locator('.raw-detections')).toHaveCount(0)
  await page.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.ocr-status')).toContainText('No text detected.')
  await expect(page.getByLabel('Test name — Row 1', { exact: true })).toHaveValue('Manual correction')
  await expect(page.locator('.report-details-table tbody tr')).toHaveCount(1)
  expect(calls).toBe(2)
})

test('edge boxes retain source evidence; drafts require review and stay outside fictional results', async ({ page }, testInfo) => {
  let calls = 0
  await page.route('**/api/ocr', async route => {
    calls++
    expect(route.request().headers()['content-type']).toBe('image/png')
    expect(route.request().postDataBuffer()?.subarray(1, 4).toString()).toBe('PNG')
    await route.fulfill({ json: responseFor(route) })
  })
  await verification(page)
  await page.getByLabel('Choose original file').selectOption({ label: 'manual.pdf' })
  await expect(page.getByText(/PDF extraction is not supported yet/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Extract report details', exact: true })).toBeDisabled()
  expect(calls).toBe(0)
  await page.getByLabel('Choose original file').selectOption({ label: 'synthetic.png' })
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await expect(page.getByLabel('Test name — Row 1', { exact: true })).toHaveValue('PRIVATE-SYNTHETIC-TEST')
  await expect(page.getByLabel('Reference range — Row 1', { exact: true })).toHaveValue('')
  await expect(page.locator('.ocr-unverified')).toHaveText('Unverified')
  await expect(page.locator('.report-row-status')).toHaveText('Incomplete')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('button', { name: 'Show source: Test name — Row 1', exact: true }).click()
  await expect(page.locator('.source-evidence q')).toHaveText('PRIVATE-SYNTHETIC-TEST')
  await expect(page.locator('.source-overlay polygon')).toHaveAttribute('points', '-8,5 160,-6 165,40 -4,45')
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('ocr-source-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.screenshot({ path: testInfo.outputPath('ocr-source-mobile.png'), fullPage: true })
  await page.getByRole('checkbox').check()
  await page.getByLabel('Result — Row 1', { exact: true }).fill('Manually corrected')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Keep entries and add drafts' }).click()
  await expect(page.getByLabel('Result — Row 1', { exact: true })).toHaveValue('Manually corrected')
  await expect(page.getByLabel('Result — Row 2', { exact: true })).toHaveValue('7.2')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'View demo results', exact: true }).click()
  await page.locator('.user-inputs-details > summary').click()
  await expect(page.getByText('PRIVATE-SYNTHETIC-TEST', { exact: true })).toHaveCount(0)
  await expect(page.locator('.raw-detections, .report-details-table')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download sample summary' }).click()
  const text = await readFile((await (await download).path())!, 'utf8')
  expect(text).not.toContain('PRIVATE-SYNTHETIC-TEST')
  expect(text).not.toContain('Manually corrected')
})

test('raw-only OCR stays reviewable without fabricating table rows', async ({ page }) => {
  await page.route('**/api/ocr', route => route.fulfill({ json: { ...responseFor(route, 'raw'), parser_status: 'parser_failed', warnings: ['parser_failed_raw_available'] } }))
  await verification(page)
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await expect(page.locator('.ocr-status')).toContainText('No supported table rows found')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await page.locator('.raw-detections summary').click()
  await page.locator('.raw-detections button').first().click()
  await expect(page.locator('.source-overlay polygon')).toBeVisible()
  await expect(page.locator('.source-evidence q')).toHaveText('PRIVATE-SYNTHETIC-TEST')
})

test('disagreeing re-reads stay blank with raw evidence and normalized readings; correction clears confirmation', async ({ page }) => {
  await page.route('**/api/ocr', route => {
    const body = responseFor(route)
    const first = body.detections[1]
    const second: Detection = { ...first, id: 'region-value', text: ' 7.20 ', method: 'region',
      bbox: [[240, 1], [330, 1], [330, 36], [240, 36]] }
    body.detections.push(second)
    body.rows[0].fields.result = { value: '', flag: 'disagreement', sources: [first, second], readings: [
      { normalized_text: '7.2', sources: [first] }, { normalized_text: '7.20', sources: [second] },
    ] }
    return route.fulfill({ json: body })
  })
  await verification(page)
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  const result = page.getByLabel('Result — Row 1', { exact: true })
  await expect(result).toHaveValue('')
  await expect(page.getByText('Readings disagree', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Show source: Result — Row 1', exact: true }).click()
  await expect(page.locator('.normalized-readings')).toContainText('7.2')
  await expect(page.locator('.normalized-readings')).toContainText('7.20')
  await expect(page.locator('.source-evidence q')).toHaveText(['7.2', ' 7.20 '])
  await expect(page.locator('.source-overlay polygon')).toHaveCount(2)
  await page.getByRole('checkbox').check()
  await result.fill('User checked original')
  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await expect(page.getByText('Edited by you')).toBeVisible()
  await expect(page.locator('.source-evidence q')).toHaveText(['7.2', ' 7.20 '])
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await page.getByRole('button', { name: 'Discard new drafts' }).click()
  await expect(result).toHaveValue('User checked original')
})

test('normalized fields must be supported by the exact raw evidence; added digits are rejected', async ({ page }) => {
  await page.route('**/api/ocr', route => {
    const body = responseFor(route)
    body.rows[0].fields.result = { value: '7.20', flag: null, sources: [body.detections[1]],
      readings: [{ normalized_text: '7.20', sources: [body.detections[1]] }] }
    return route.fulfill({ json: body })
  })
  await verification(page)
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unexpected response')
  await expect(page.getByRole('textbox')).toHaveCount(0)
})

test('late OCR responses after selection or session changes are ignored', async ({ page }) => {
  // Simulate transport that cannot be cancelled, to exercise the identity guard.
  await page.addInitScript(() => {
    const nativeFetch = window.fetch.bind(window)
    window.fetch = (input, init) => nativeFetch(input, String(input).endsWith('/api/ocr') ? { ...init, signal: undefined } : init)
  })
  let release!: () => void
  let started!: () => void
  let done!: () => void
  const startedPromise = new Promise<void>(resolve => { started = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const completed = new Promise<void>(resolve => { done = resolve })
  await page.route('**/api/ocr', async route => {
    started(); await gate
    await route.fulfill({ json: responseFor(route) })
    done()
  })
  await verification(page)
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await startedPromise
  await expect(page.getByRole('checkbox')).toBeDisabled()
  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  await page.getByLabel('Test name — Row 1', { exact: true }).fill('Typed during extraction')
  await page.getByLabel('Choose original file').selectOption({ label: 'manual.pdf' })
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'View demo results', exact: true }).click()
  await page.getByRole('button', { name: 'Start a new session' }).click()
  await page.getByRole('button', { name: 'Clear and start again' }).click()
  release(); await completed
  await verification(page)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.locator('.raw-detections')).toHaveCount(0)
  await expect(page.getByRole('checkbox')).not.toBeChecked()
})

test('a successful response with malformed geometry is rejected as a service response error', async ({ page }) => {
  await page.route('**/api/ocr', route => {
    const data = responseFor(route, 'raw')
    data.detections[0].bbox = [[900, 0], [950, 0], [950, 50], [900, 50]]
    return route.fulfill({ json: data })
  })
  await verification(page)
  await page.getByRole('button', { name: 'Extract report details', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('unexpected response')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.locator('.raw-detections')).toHaveCount(0)
})
