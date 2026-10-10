import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Check, RotateCcw, Upload } from 'lucide-react'
import { Dialog } from './Dialog'
import { useLanguage } from '../lib/i18n'
import type { TextKey } from '../lib/i18n'

export function CameraCapture({ onConfirm, onClose, onUpload }: { onConfirm: (file: File) => void; onClose: () => void; onUpload: () => void }) {
  const { t } = useLanguage()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const mounted = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<TextKey | null>(null)
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [capturing, setCapturing] = useState(false)

  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (photo) return
    let cancelled = false
    let localStream: MediaStream | null = null
    setReady(false)
    setError(null)
    async function startCamera() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setError('cameraUnsupported'); return }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return }
        localStream = stream
        streamRef.current = stream
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play() }
      } catch (cause) {
        if (cancelled) return
        localStream?.getTracks().forEach((track) => track.stop())
        const name = cause instanceof DOMException ? cause.name : ''
        setError(name === 'NotAllowedError' || name === 'SecurityError' ? 'cameraDenied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'cameraMissing' : 'cameraBusy')
      }
    }
    void startCamera()
    return () => {
      cancelled = true
      localStream?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [attempt, photo])

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  async function capture() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !ready || capturing) return
    setCapturing(true)
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 2000 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
      if (!mounted.current) return
      if (!blob) throw new Error('Capture unavailable')
      streamRef.current?.getTracks().forEach((track) => track.stop())
      setPhoto({ blob, url: URL.createObjectURL(blob) })
    } catch {
      if (mounted.current) {
        streamRef.current?.getTracks().forEach((track) => track.stop())
        setReady(false)
        setError('cameraFailed')
      }
    } finally { if (mounted.current) setCapturing(false) }
  }

  return <Dialog title={t('cameraTitle')} onClose={onClose} wide>
    <p className="muted mt-2 mb-5">{t('cameraHint')}</p>
    <div className="camera-frame">
      <video ref={videoRef} className={photo || error ? 'hidden' : ''} autoPlay muted playsInline aria-label={t('cameraTitle')} onLoadedData={() => setReady(true)} />
      {photo && <img src={photo.url} alt={t('capturePreview')} />}
      {!photo && error && <div className="camera-message" role="alert"><CameraOff size={36} /><p>{t(error)}</p><button type="button" className="button button-secondary" onClick={() => setAttempt((value) => value + 1)}><RotateCcw size={17} />{t('retry')}</button></div>}
      {!photo && !error && !ready && <div className="camera-message" role="status"><span className="spinner" /><p>{t('requesting')}</p></div>}
      {!photo && !error && ready && <span className="camera-status"><span />{t('cameraReady')}</span>}
    </div>
    <div className="mt-5 flex flex-wrap justify-center gap-3">
      {photo ? <><button type="button" className="button button-secondary" onClick={() => { setPhoto(null); setReady(false) }}><RotateCcw size={18} />{t('retake')}</button><button type="button" className="button button-primary" onClick={() => onConfirm(new File([photo.blob], `capture-${Date.now()}.jpg`, { type: 'image/jpeg' }))}><Check size={18} />{t('usePhoto')}</button></>
        : <button type="button" className="button button-primary" disabled={!ready || !!error || capturing} onClick={() => void capture()}><Camera size={18} />{t('capture')}</button>}
    </div>
    <button type="button" className="text-button mx-auto mt-5" onClick={onUpload}><Upload size={16} />{t('uploadInstead')}</button>
  </Dialog>
}
