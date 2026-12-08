import { useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/format'
import { Spinner } from '../components/States'

const MAX_BYTES = 2 * 1024 * 1024
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']

/** Upload or remove the business logo (stored in the "branding" bucket). */
export default function LogoUploader() {
  const { business, refresh, role } = useBusiness()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canEdit = role !== 'staff'

  async function upload(file: File) {
    setError(null)
    if (!TYPES.includes(file.type)) return setError('Please choose a PNG, JPG, WebP or SVG image.')
    if (file.size > MAX_BYTES) return setError('That image is larger than 2 MB. Please use a smaller one.')
    setBusy(true)
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
      const path = `${business.id}/logo-${Date.now()}.${ext}`
      const { error: upErr } = await supabase.storage.from('branding').upload(path, file, { contentType: file.type, upsert: false })
      if (upErr) {
        if (/bucket not found/i.test(upErr.message)) throw new Error('Logo storage isn’t set up yet. Run the SQL file 0009_branding.sql in Supabase first.')
        throw upErr
      }
      const { data } = supabase.storage.from('branding').getPublicUrl(path)
      const { error: dbErr } = await supabase.from('businesses').update({ logo_url: data.publicUrl }).eq('id', business.id)
      if (dbErr) throw dbErr
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    setBusy(true); setError(null)
    try {
      const { error } = await supabase.from('businesses').update({ logo_url: null }).eq('id', business.id)
      if (error) throw error
      await refresh()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="label">Logo</div>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-latte bg-cream">
          {business.logo_url ? <img src={business.logo_url} alt="Business logo" className="h-full w-full object-contain" /> : <span className="text-xs text-sepia">No logo</span>}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept={TYPES.join(',')} className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            <button type="button" className="btn-ghost border border-latte" onClick={() => input.current?.click()} disabled={busy}>
              {busy ? <Spinner className="!h-4 !w-4" /> : <ImagePlus className="h-4 w-4" />} {business.logo_url ? 'Replace logo' : 'Upload logo'}
            </button>
            {business.logo_url && (
              <button type="button" className="btn-ghost text-alert" onClick={remove} disabled={busy}>
                <Trash2 className="h-4 w-4" /> Remove
              </button>
            )}
          </div>
        )}
      </div>
      <p className="mt-1 text-xs text-sepia">PNG, JPG, WebP or SVG, up to 2 MB. Shown in the top bar.</p>
      {error && <p className="mt-2 text-sm text-alert">{error}</p>}
    </div>
  )
}
