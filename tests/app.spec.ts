import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64')
const image = { name: 'report.png', mimeType: 'image/png', buffer: png }
async function accessibilityViolations(page: Page) {
  return (await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => ({ id, elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })) }))
}
// A two-page PDF fixture: the app retains the original bytes without parsing pages.
const twoPagePdf = Buffer.from('%PDF-1.4\n1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj\n2 0 obj <</Type /Pages /Kids [3 0 R 4 0 R] /Count 2>> endobj\n3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]>> endobj\n4 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]>> endobj\ntrailer <</Root 1 0 R>>\n%%EOF')

test('home is accessible, responsive, and links to all three workflows', async ({ page }, testInfo) => {
  const runtimeErrors: string[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Your health')
  await expect(page.getByRole('button', { name: /Understand My/ })).toHaveCount(2)
  expect(await accessibilityViolations(page)).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('home-desktop.png'), fullPage: true })
  await page.getByRole('button', { name: 'About this demo' }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'About this demo' }).first()).toBeFocused()
  for (const width of [1280, 1024, 768, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `No horizontal overflow at ${width}px`).toBeTruthy()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: testInfo.outputPath('home-mobile.png'), fullPage: true })
  await page.getByRole('button', { name: /Describe My Symptoms/ }).click()
  await expect(page.getByLabel('What symptoms are you experiencing?')).toBeVisible()
  expect(runtimeErrors).toEqual([])
})

test('symptoms-only flow validates, supports edits, and clears on refresh', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Describe My Symptoms/ }).click()
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByRole('alert')).toContainText('Describe your symptoms')
  await page.getByLabel('What symptoms are you experiencing?').fill('Fictional test description')
  await page.getByLabel('How long has this been happening?').fill('Three days')
  await page.getByRole('radio', { name: 'Mild', exact: true }).check()
  await page.getByLabel('Age (years)').fill('121')
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByRole('alert')).toContainText('between 0 and 120')
  await page.getByLabel('Age (years)').fill('')
  expect(await accessibilityViolations(page)).toEqual([])
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByText('Fictional test description', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Edit information' }).click()
  await expect(page.getByLabel('What symptoms are you experiencing?')).toHaveValue('Fictional test description')
  await page.getByLabel('How long has this been happening?').fill('Four days')
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByText('Four days', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Describe My Symptoms/ }).click()
  await expect(page.getByLabel('What symptoms are you experiencing?')).toHaveValue('')
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 })
})

test('report files accept images and multipage PDFs, reject invalid files, preview and remove', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByRole('alert')).toContainText('Add at least one report')
  await page.getByLabel('Add files', { exact: true }).setInputFiles([
    image,
    { name: 'two-pages.pdf', mimeType: 'application/pdf', buffer: twoPagePdf },
    { name: 'bad.txt', mimeType: 'text/plain', buffer: Buffer.from('not a report') },
    { name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) },
    { name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) },
    { name: 'disguised.png', mimeType: 'text/plain', buffer: Buffer.from('not an image') },
  ])
  await expect(page.getByText('two-pages.pdf', { exact: true })).toBeVisible()
  await expect(page.getByText('PDF · all pages retained')).toBeVisible()
  await expect(page.getByText(/This file is over 10 MB/)).toBeVisible()
  await expect(page.getByText(/This file is empty/)).toBeVisible()
  await expect(page.getByText('Use a JPG, PNG, or PDF file with a matching file type.')).toHaveCount(2)
  await page.getByRole('button', { name: 'Preview: report.png', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Remove: report.png', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Remove: report.png', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByText('two-pages.pdf', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Edit information' }).click()
  await expect(page.getByText('two-pages.pdf', { exact: true })).toBeVisible()
})

test('file count and total size are bounded', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  await page.getByLabel('Add files', { exact: true }).setInputFiles(Array.from({ length: 11 }, (_, index) => ({ ...image, name: `report-${index}.png` })))
  await expect(page.getByRole('button', { name: /^Remove:/ })).toHaveCount(10)
  await expect(page.getByText('You can add up to 10 files. Remove a file before adding another.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  // Keep each Playwright protocol transfer below its own 50 MB limit.
  for (const batch of [0, 3]) {
    await page.getByLabel('Add files', { exact: true }).setInputFiles(Array.from({ length: 3 }, (_, index) => ({ name: `large-${batch + index}.pdf`, mimeType: 'application/pdf', buffer: Buffer.alloc(10 * 1024 * 1024) })))
  }
  await expect(page.getByRole('button', { name: /^Remove:/ })).toHaveCount(5)
  await expect(page.getByText(/exceed the 50 MB total limit/)).toBeVisible()
})

test('medicine accepts a name or packaging; sample and download never incorporate inputs', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore sample results' }).click()
  const originalSample = await page.getByTestId('fictional-content').innerText()
  await page.getByRole('button', { name: 'Doct AI — Home', exact: true }).click()
  await page.getByRole('button', { name: /Understand My Medicine/ }).click()
  await expect(page.getByText(/Loose pills cannot be reliably identified/)).toBeVisible()
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByRole('alert')).toContainText('Enter a medicine name')
  await page.getByLabel('Add files', { exact: true }).setInputFiles({ name: 'package.pdf', mimeType: 'application/pdf', buffer: twoPagePdf })
  await expect(page.getByText('Use a JPG or PNG photo with a matching file type.')).toBeVisible()
  await page.getByLabel('Medicine name', { exact: true }).fill('PRIVATE-TEST-MEDICINE-93827')
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByText('PRIVATE-TEST-MEDICINE-93827', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View demo results', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Demo — sample results')
  expect(await page.getByTestId('fictional-content').innerText()).toBe(originalSample)
  expect(await accessibilityViolations(page)).toEqual([])
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download sample summary' }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toBe('doct-ai-fictional-consultation-summary.txt')
  const downloadedText = await readFile((await download.path())!, 'utf8')
  expect(downloadedText).toContain('FICTIONAL CONSULTATION SUMMARY')
  expect(downloadedText).not.toContain('PRIVATE-TEST-MEDICINE-93827')
  await page.getByRole('button', { name: 'Start a new session' }).click()
  await page.getByRole('button', { name: 'Clear and start again' }).click()
  await page.getByRole('button', { name: /Understand My Medicine/ }).click()
  await expect(page.getByLabel('Medicine name', { exact: true })).toHaveValue('')
  await page.getByLabel('Add files', { exact: true }).setInputFiles({ ...image, name: 'label.png' })
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByText('label.png', { exact: true })).toBeVisible()
})

test('Tamil and Sinhala translate navigation and form labels and identify English-only results', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('combobox').selectOption('ta')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ta')
  await page.getByRole('button', { name: /என் அறிகுறிகளை விவரிக்க/ }).click()
  await expect(page.getByLabel('என்ன அறிகுறிகளை உணர்கிறீர்கள்?')).toBeVisible()
  await page.getByRole('combobox').selectOption('si')
  await expect(page.locator('html')).toHaveAttribute('lang', 'si')
  await expect(page.getByLabel('ඔබට ඇති රෝග ලක්ෂණ මොනවාද?')).toBeVisible()
  await page.getByRole('button', { name: 'Doct AI — මුල් පිටුව', exact: true }).click()
  await page.getByRole('button', { name: 'ආදර්ශ ප්‍රතිඵල බලන්න', exact: true }).click()
  await expect(page.getByText('වෛද්‍ය ආදර්ශ අන්තර්ගතය ඉංග්‍රීසියෙන් පමණයි')).toBeVisible()
  await expect(page.getByTestId('fictional-content')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Demo — sample results')
})

test('camera denial provides file fallback and Escape restores focus', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')) })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  await page.getByRole('button', { name: 'Take a photo', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Camera permission was not granted')
  expect(await accessibilityViolations(page)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Take a photo', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Take a photo', exact: true }).click()
  const pickerEvent = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Upload a file instead' }).click()
  await (await pickerEvent).setFiles(image)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('report.png', { exact: true })).toBeVisible()
})

test('camera capture supports preview, retake, confirm, and stops every stream', async ({ page }) => {
  await page.addInitScript(() => {
    const streams: MediaStream[] = []
    Object.assign(window, { cameraTestStreams: streams })
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints)
      streams.push(stream)
      return stream
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Understand My Medicine/ }).click()
  await page.getByRole('button', { name: 'Take a photo', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Capture photo', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Capture photo', exact: true }).click()
  await expect(page.getByAltText('Captured photo preview')).toBeVisible()
  await page.getByRole('button', { name: 'Retake', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Capture photo', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Capture photo', exact: true }).click()
  await page.getByRole('button', { name: 'Use this photo', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/capture-\d+\.jpg/, { exact: true })).toBeVisible()
  const allStopped = () => page.evaluate(() => (window as unknown as { cameraTestStreams: MediaStream[] }).cameraTestStreams.every((stream) => stream.getTracks().every((track) => track.readyState === 'ended')))
  await expect.poll(allStopped).toBeTruthy()
  await page.getByRole('button', { name: 'Take a photo', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Capture photo', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect.poll(allStopped).toBeTruthy()
})

test('closing while permission is pending stops the late camera stream', async ({ page }) => {
  await page.addInitScript(() => {
    const streams: MediaStream[] = []
    Object.assign(window, { cameraTestStreams: streams })
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints)
      streams.push(stream)
      await new Promise((resolve) => setTimeout(resolve, 400))
      return stream
    }
  })
  await page.goto('/')
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  await page.getByRole('button', { name: 'Take a photo', exact: true }).click()
  await expect(page.getByText('Waiting for camera permission…')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect.poll(() => page.evaluate(() => {
    const streams = (window as unknown as { cameraTestStreams: MediaStream[] }).cameraTestStreams
    return streams.length > 0 && streams.every((stream) => stream.getTracks().every((track) => track.readyState === 'ended'))
  })).toBeTruthy()
})

test('mobile form and result screens remain accessible without horizontal scrolling', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: /Describe My Symptoms/ }).click()
  await page.getByLabel('What symptoms are you experiencing?').fill('Fictional symptom')
  await page.getByLabel('How long has this been happening?').fill('2 days')
  await page.getByRole('radio', { name: 'Moderate', exact: true }).check()
  await page.screenshot({ path: testInfo.outputPath('symptoms-mobile.png'), fullPage: true })
  await page.getByRole('button', { name: 'Review my information' }).click()
  await page.getByRole('button', { name: 'View demo results', exact: true }).click()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  }
  expect(await accessibilityViolations(page)).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: testInfo.outputPath('results-mobile.png'), fullPage: true })
})

async function enterReportVerification(page: Page) {
  await page.getByRole('button', { name: /Understand My Report/ }).click()
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 620
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#233c40'
    context.font = '22px sans-serif'
    context.fillText('Original upload — test fixture', 25, 50)
    context.font = '16px sans-serif'
    context.fillText('For interface testing only.', 25, 90)
    context.fillStyle = '#dae8e2'
    for (let row = 0; row < 8; row++) context.fillRect(25, 130 + row * 45, 430, 2)
    return canvas.toDataURL('image/png')
  })
  await page.getByLabel('Add files', { exact: true }).setInputFiles([
    { name: 'original-report.png', mimeType: 'image/png', buffer: Buffer.from(dataUrl.split(',')[1], 'base64') },
    { name: 'original-report.pdf', mimeType: 'application/pdf', buffer: twoPagePdf },
  ])
  await page.getByRole('button', { name: 'Review my information' }).click()
  await expect(page.getByRole('button', { name: 'View demo results', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Verify Report Details', exact: true }).click()
}

test('report verification starts empty, edits manual rows, and keeps fictional output independent', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore sample results', exact: true }).click()
  const originalSample = await page.getByTestId('fictional-content').innerText()
  await page.getByRole('button', { name: 'Doct AI — Home', exact: true }).click()
  await enterReportVerification(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Verify Report Details')
  await expect(page.locator('.manual-entry-notice')).toHaveText('Manual entry + optional local OCR')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  for (const name of ['Test name', 'Result', 'Unit', 'Reference range', 'Review status']) {
    await expect(page.getByRole('columnheader', { name, exact: true })).toBeVisible()
  }
  const confirmation = page.getByRole('checkbox', { name: 'I checked the entered details against the original report.', exact: true })
  const continueButton = page.getByRole('button', { name: 'View demo results', exact: true })
  await expect(confirmation).not.toBeChecked()
  await expect(continueButton).toBeDisabled()
  await expect(page.getByRole('img', { name: 'Original report: original-report.png', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Preview: original-report.png', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Choose original file').selectOption({ label: 'original-report.pdf' })
  await expect(page.locator('.original-filename')).toHaveText('original-report.pdf')
  await expect(page.getByText('PDF pages are not rendered. Check the original PDF in your own viewer when entering details.')).toBeVisible()
  await expect(page.locator('.report-original img, iframe, embed, object')).toHaveCount(0)
  await page.getByLabel('Choose original file').selectOption({ label: 'original-report.png' })

  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  await expect(page.getByRole('textbox')).toHaveCount(4)
  for (const field of await page.getByRole('textbox').all()) await expect(field).toHaveValue('')
  await expect(page.getByLabel('Test name — Row 1', { exact: true })).toBeFocused()
  await page.getByLabel('Test name — Row 1', { exact: true }).fill('PRIVATE-REPORT-DETAIL-4821')
  await page.getByLabel('Result — Row 1', { exact: true }).fill('<5')
  await page.getByLabel('Unit — Row 1', { exact: true }).fill('custom unit')
  await page.getByLabel('Reference range — Row 1', { exact: true }).fill('See original')
  await expect(page.locator('.report-row-status')).toHaveText('Needs review')
  await confirmation.check()
  await expect(page.locator('.report-row-status')).toHaveText('Checked by you')
  await page.getByLabel('Result — Row 1', { exact: true }).fill('<7')
  await expect(confirmation).not.toBeChecked()
  await expect(continueButton).toBeDisabled()
  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  await page.getByLabel('Test name — Row 2', { exact: true }).fill('Unfinished manual row')
  await expect(page.locator('.report-row-status.incomplete')).toHaveCount(1)
  await confirmation.check()
  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  await expect(confirmation).not.toBeChecked()
  await confirmation.check()
  await page.getByRole('button', { name: 'Remove row 3', exact: true }).click()
  await expect(confirmation).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Remove row 2', exact: true })).toBeFocused()
  await confirmation.check()
  await expect(page.locator('.report-row-status.incomplete')).toHaveText('Incomplete')
  expect(await accessibilityViolations(page)).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('verify-report-desktop.png'), fullPage: true })
  await continueButton.click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Demo — sample results')
  expect(await page.getByTestId('fictional-content').innerText()).toBe(originalSample)
  await page.locator('.user-inputs-details > summary').click()
  await expect(page.getByText('PRIVATE-REPORT-DETAIL-4821', { exact: true })).toHaveCount(0)
  await expect(page.locator('.report-details-table')).toHaveCount(0)
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download sample summary' }).click()
  const download = await downloadEvent
  const summary = await readFile((await download.path())!, 'utf8')
  expect(summary).toContain('FICTIONAL CONSULTATION SUMMARY')
  expect(summary).not.toContain('PRIVATE-REPORT-DETAIL-4821')
  expect(summary).not.toContain('Unfinished manual row')

  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Verify Report Details')
  await expect(page.getByLabel('Result — Row 1', { exact: true })).toHaveValue('<7')
  await expect(confirmation).toBeChecked()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Edit information', exact: true }).click()
  await page.getByRole('button', { name: 'Remove: original-report.png', exact: true }).click()
  await page.getByRole('button', { name: 'Review my information' }).click()
  await page.getByRole('button', { name: 'Verify Report Details', exact: true }).click()
  await expect(confirmation).not.toBeChecked()
  await expect(continueButton).toBeDisabled()
  await expect(page.getByLabel('Test name — Row 1', { exact: true })).toHaveValue('PRIVATE-REPORT-DETAIL-4821')

  await page.reload()
  await enterReportVerification(page)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(confirmation).not.toBeChecked()
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 })
})

test('report verification allows an empty table only after confirmation', async ({ page }) => {
  await page.goto('/')
  await enterReportVerification(page)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'View demo results', exact: true })).toBeDisabled()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'View demo results', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Demo — sample results')
})

test('report verification supports mobile editing and translated labels', async ({ page }, testInfo) => {
  await page.goto('/')
  await enterReportVerification(page)
  await page.getByRole('button', { name: 'Add row', exact: true }).click()
  await page.getByLabel('Test name — Row 1', { exact: true }).fill('Manual entry persists')
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `No horizontal overflow at ${width}px`).toBeTruthy()
  }
  await page.getByLabel('Reference range — Row 1', { exact: true }).fill('Copied manually')
  await expect(page.getByLabel('Test name — Row 1', { exact: true })).toHaveValue('Manual entry persists')
  expect(await accessibilityViolations(page)).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: testInfo.outputPath('verify-report-mobile.png'), fullPage: true })
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('ta')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('அறிக்கை விவரங்களைச் சரிபார்க்கவும்')
  await expect(page.getByLabel('பரிசோதனையின் பெயர் — வரிசை 1', { exact: true })).toHaveValue('Manual entry persists')
  await page.getByRole('combobox', { name: 'மொழி', exact: true }).selectOption('si')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('වාර්තා විස්තර තහවුරු කරන්න')
  await expect(page.getByLabel('පරීක්ෂණයේ නම — පේළිය 1', { exact: true })).toHaveValue('Manual entry persists')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
})
