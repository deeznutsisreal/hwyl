import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useBusiness } from '../business/BusinessProvider'
import { supabase } from '../lib/supabase'
import { Modal, ConfirmDialog } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/States'
import { PL_CLASS, explainError, type Category, type PlClass, type Supplier } from './data'

// ------------------------------------------------------------------ suppliers

export function SuppliersTab({ suppliers, loading, error, reload }: { suppliers: Supplier[]; loading: boolean; error: string | null; reload: () => void }) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [editing, setEditing] = useState<Partial<Supplier> | null>(null)
  const [toDelete, setToDelete] = useState<Supplier | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing?.name?.trim()) return setFormError('Please enter a name.')
    setBusy(true); setFormError(null)
    const row = {
      name: editing.name.trim(), contact_person: editing.contact_person?.trim() || null, phone: editing.phone?.trim() || null,
      email: editing.email?.trim() || null, address: editing.address?.trim() || null, notes: editing.notes?.trim() || null,
      is_active: editing.is_active ?? true,
    }
    const { error } = editing.id
      ? await supabase.from('suppliers').update(row).eq('id', editing.id)
      : await supabase.from('suppliers').insert({ ...row, business_id: business.id })
    setBusy(false)
    if (error) return setFormError(explainError(error))
    setEditing(null)
    reload()
  }

  async function remove() {
    if (!toDelete) return
    setBusy(true); setListError(null)
    const { error } = await supabase.from('suppliers').delete().eq('id', toDelete.id)
    setBusy(false)
    setToDelete(null)
    if (error) setListError(explainError(error))
    reload()
  }

  const field = (k: keyof Supplier, label: string, type = 'text') => (
    <div>
      <label className="label" htmlFor={`sup-${k}`}>{label}</label>
      <input id={`sup-${k}`} type={type} className="input" value={(editing?.[k] as string) ?? ''} onChange={(e) => setEditing((s) => ({ ...s, [k]: e.target.value }))} />
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-sepia">People and companies you buy from. Pick them when adding expenses (and later, stock purchases).</p>
        {canEdit && <button className="btn-primary" onClick={() => { setFormError(null); setEditing({ is_active: true }) }}><Plus className="h-4 w-4" /> Add supplier</button>}
      </div>
      {listError && <ErrorState message={listError} />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <LoadingState />}
      {!loading && !error && suppliers.length === 0 && <EmptyState title="No suppliers yet"><p>Add the places you regularly buy from.</p></EmptyState>}
      {suppliers.length > 0 && (
        <ul className="card divide-y divide-latte">
          {suppliers.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-[180px] flex-1">
                <div className="font-bold text-espresso">{s.name} {!s.is_active && <span className="ml-1 rounded-full bg-latte px-2 py-0.5 text-[10px] uppercase text-sepia">Inactive</span>}</div>
                <div className="text-xs text-sepia">{[s.contact_person, s.phone, s.email].filter(Boolean).join(' · ') || 'No contact details'}</div>
              </div>
              {canEdit && (
                <div className="flex gap-1">
                  <button className="btn-ghost !px-2 !py-1" onClick={() => { setFormError(null); setEditing(s) }} aria-label={`Edit ${s.name}`}><Pencil className="h-4 w-4" /></button>
                  <button className="btn-ghost !px-2 !py-1 text-alert" onClick={() => setToDelete(s)} aria-label={`Delete ${s.name}`}><Trash2 className="h-4 w-4" /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? 'Edit supplier' : 'Add supplier'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{field('name', 'Name *')}</div>
          {field('contact_person', 'Contact person')}
          {field('phone', 'Phone', 'tel')}
          {field('email', 'Email', 'email')}
          {field('address', 'Address')}
          <div className="sm:col-span-2">
            <label className="label" htmlFor="sup-notes">Notes</label>
            <textarea id="sup-notes" className="input" rows={2} value={editing?.notes ?? ''} onChange={(e) => setEditing((s) => ({ ...s, notes: e.target.value }))} />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="accent-maroon" checked={editing?.is_active ?? true} onChange={(e) => setEditing((s) => ({ ...s, is_active: e.target.checked }))} /> Active (shown when adding expenses)
          </label>
          {formError && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert sm:col-span-2">{formError}</p>}
          <div className="flex justify-end gap-2 border-t border-latte pt-3 sm:col-span-2">
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} Save</button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog open={Boolean(toDelete)} title="Delete supplier?" busy={busy} onConfirm={remove} onCancel={() => setToDelete(null)}
        message={<p><b>{toDelete?.name}</b> will be deleted. If expenses already use this supplier, it can’t be deleted. Mark it inactive instead.</p>} />
    </div>
  )
}

// ------------------------------------------------------------------ categories

export function CategoriesTab({ categories, loading, error, reload }: { categories: Category[]; loading: boolean; error: string | null; reload: () => void }) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [editing, setEditing] = useState<Partial<Category> | null>(null)
  const [toDelete, setToDelete] = useState<Category | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing?.name?.trim()) return setFormError('Please enter a name.')
    setBusy(true); setFormError(null)
    const row = { name: editing.name.trim(), pl_class: editing.pl_class ?? 'operating', is_active: editing.is_active ?? true }
    const { error } = editing.id
      ? await supabase.from('expense_categories').update(row).eq('id', editing.id)
      : await supabase.from('expense_categories').insert({ ...row, business_id: business.id, sort_order: 500 })
    setBusy(false)
    if (error) return setFormError(explainError(error))
    setEditing(null)
    reload()
  }

  async function remove() {
    if (!toDelete) return
    setBusy(true); setListError(null)
    const { error } = await supabase.from('expense_categories').delete().eq('id', toDelete.id)
    setBusy(false)
    setToDelete(null)
    if (error) setListError(explainError(error))
    reload()
  }

  const classes: PlClass[] = ['operating', 'cogs_purchase', 'capital']

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-sepia">Each category has a <b>type</b> that decides how it counts in the profit report. The 16 built-in categories can be renamed or hidden but not deleted.</p>
        {canEdit && <button className="btn-primary" onClick={() => { setFormError(null); setEditing({ pl_class: 'operating', is_active: true }) }}><Plus className="h-4 w-4" /> Add category</button>}
      </div>
      {listError && <ErrorState message={listError} />}
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <LoadingState />}
      {!loading && classes.map((cls) => (
        <section key={cls} className="card">
          <div className="flex items-center gap-2 border-b border-latte px-4 py-2">
            <span className="h-3 w-3 rounded-full" style={{ background: PL_CLASS[cls].color }} />
            <h3 className="font-display text-lg text-espresso">{PL_CLASS[cls].label}</h3>
            <span className="hidden text-xs text-sepia md:inline">· {PL_CLASS[cls].help}</span>
          </div>
          <ul className="divide-y divide-latte">
            {categories.filter((c) => c.pl_class === cls).map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-2">
                <span className={`flex-1 text-sm ${c.is_active ? 'text-espresso' : 'text-sepia line-through'}`}>{c.name}</span>
                {c.is_system && <span className="rounded-full bg-latte px-2 py-0.5 text-[10px] font-bold uppercase text-sepia">Built-in</span>}
                {!c.is_active && <span className="rounded-full bg-latte px-2 py-0.5 text-[10px] font-bold uppercase text-sepia">Hidden</span>}
                {canEdit && (
                  <>
                    <button className="btn-ghost !px-2 !py-1" onClick={() => { setFormError(null); setEditing(c) }} aria-label={`Edit ${c.name}`}><Pencil className="h-4 w-4" /></button>
                    {!c.is_system && <button className="btn-ghost !px-2 !py-1 text-alert" onClick={() => setToDelete(c)} aria-label={`Delete ${c.name}`}><Trash2 className="h-4 w-4" /></button>}
                  </>
                )}
              </li>
            ))}
            {categories.filter((c) => c.pl_class === cls).length === 0 && <li className="px-4 py-2 text-sm text-sepia">None</li>}
          </ul>
        </section>
      ))}

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? 'Edit category' : 'Add category'}>
        <form onSubmit={save} className="space-y-4">
          <div>
            <label className="label" htmlFor="cat-name">Name *</label>
            <input id="cat-name" className="input" value={editing?.name ?? ''} onChange={(e) => setEditing((s) => ({ ...s, name: e.target.value }))} placeholder="e.g. Pastries, Permits & licenses" />
          </div>
          <div>
            <div className="label">Type</div>
            <div className="space-y-2">
              {classes.map((cls) => (
                <label key={cls} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${editing?.pl_class === cls ? 'border-maroon bg-latte/40' : 'border-latte bg-white'}`}>
                  <input type="radio" name="pl_class" className="mt-1 accent-maroon" checked={editing?.pl_class === cls} onChange={() => setEditing((s) => ({ ...s, pl_class: cls }))} />
                  <span><span className="flex items-center gap-2 font-bold"><span className="h-2.5 w-2.5 rounded-full" style={{ background: PL_CLASS[cls].color }} />{PL_CLASS[cls].label}</span><span className="text-xs text-sepia">{PL_CLASS[cls].help}</span></span>
                </label>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-maroon" checked={editing?.is_active ?? true} onChange={(e) => setEditing((s) => ({ ...s, is_active: e.target.checked }))} /> Show this category when adding expenses
          </label>
          {formError && <p className="rounded-lg bg-alert/10 p-2 text-sm text-alert">{formError}</p>}
          <div className="flex justify-end gap-2 border-t border-latte pt-3">
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner className="!h-4 !w-4" />} Save</button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog open={Boolean(toDelete)} title="Delete category?" busy={busy} onConfirm={remove} onCancel={() => setToDelete(null)}
        message={<p><b>{toDelete?.name}</b> will be deleted. If any expense uses it, it can’t be deleted. Hide it instead.</p>} />
    </div>
  )
}
