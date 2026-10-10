import { Plus, Sparkle } from 'lucide-react'

export function Brand({ small = false }: { small?: boolean }) {
  return <span className={`brand ${small ? 'brand-small' : ''}`}><span className="brand-mark" aria-hidden="true"><Plus strokeWidth={3.5} /><Sparkle className="brand-sparkle" fill="currentColor" /></span><span>Doct <span className="brand-ai">AI</span></span></span>
}
