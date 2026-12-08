import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Download, Pencil, Plus, Wrench } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { errorMessage, formatPeso, manilaToday } from '../lib/format'
import { downloadCsv, toCsv } from '../lib/csv'
import { emitDataChanged, useDataChanged } from '../lib/events'
import { useAuth } from '../auth/AuthProvider'
import { useBusiness } from '../business/BusinessProvider'
import { Modal } from '../components/Modal'
import { EmptyState, ErrorState, LoadingState } from '../components/States'
import { PAYMENT_METHODS, useCategories } from '../accountant/data'
import { addDays } from '../sales/periods'
import { CHECKLIST_LABEL, INCIDENT_TYPES, SEVERITY, cap, empName, fmtDay, type ChecklistType, type Employee, type Incident, type Maintenance } from './data'

/* ---------------- Checklist templates ---------------- */
interface Template { id: string; name: string; checklist_type: ChecklistType; is_active: boolean; sort_order: number; checklist_template_items: TItem[] }
interface TItem { id: string; title: string; description: string | null; default_assignee_id: string | null; sort_order: number; is_active: boolean }

export function ChecklistsTab({ employees }: { employees: Employee[] }) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [tpls, setTpls] = useState<Template[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newItem, setNewItem] = useState<Record<string, string>>({})
  const [newTpl, setNewTpl] = useState({ name: '', type: 'custom' as ChecklistType })
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('checklist_templates').select('*, checklist_template_items(*)').eq('business_id', business.id).order('sort_order').order('name')
    if (error) { setError(errorMessage(error)); return }
    setError(null)
    setTpls((data as Template[]).map((t) => ({ ...t, checklist_template_items: [...t.checklist_template_items].sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title)) })))
  }, [business.id])
  useEffect(() => { load() }, [load])
  useDataChanged(load)

  const run = async (p: PromiseLike<{ error: unknown }>) => { const { error } = await p; if (error) setError(errorMessage(error)); else { emitDataChanged(); load() } }
  const addItem = (t: Template) => {
    const title = newItem[t.id]?.trim()
    if (!title) return
    setNewItem({ ...newItem, [t.id]: '' })
    const max = Math.max(0, ...t.checklist_template_items.map((i) => i.sort_order))
    run(supabase.from('checklist_template_items').insert({ business_id: business.id, template_id: t.id, title, sort_order: max + 10 }))
  }
  const swap = (t: Template, i: number, j: number) => {
    const a = t.checklist_template_items[i], b = t.checklist_template_items[j]
    if (!a || !b) return
    const ao = a.sort_order === b.sort_order ? a.sort_order + (j > i ? 1 : -1) : b.sort_order
    run(Promise.all([
      supabase.from('checklist_template_items').update({ sort_order: ao }).eq('id', a.id),
      supabase.from('checklist_template_items').update({ sort_order: a.sort_order }).eq('id', b.id),
    ]).then((r) => ({ error: r.find((x) => x.error)?.error ?? null })))
  }

  if (error) return <ErrorState message={error} onRetry={load} />
  if (!tpls) return <LoadingState />
  return (
    <div className="space-y-4">
      <p className="text-sm text-sepia">These lists create each day’s checklist on the Today board. Changes apply from the next day you open; past days keep what was recorded.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {tpls.map((t) => {
          const items = t.checklist_template_items
          return (
            <section key={t.id} className={`card p-4 ${t.is_active ? '' : 'opacity-60'}`}>
              <div className="flex items-center justify-between gap-2">
                <div><h3 className="font-display text-lg text-maroon">{t.name}</h3><div className="text-xs text-sepia">{CHECKLIST_LABEL[t.checklist_type]} · {items.filter((i) => i.is_active).length} tasks</div></div>
                {canEdit && <label className="flex items-center gap-1.5 text-xs text-roast"><input type="checkbox" checked={t.is_active} onChange={(e) => run(supabase.from('checklist_templates').update({ is_active: e.target.checked }).eq('id', t.id))} /> In use</label>}
              </div>
              <ul className="mt-3 space-y-1">
                {items.map((i, idx) => (
                  <li key={i.id} className={`flex flex-wrap items-center gap-1.5 rounded-lg border border-latte bg-white px-2 py-1.5 text-sm ${i.is_active ? '' : 'opacity-50'}`}>
                    {editing?.id === i.id ? (
                      <form className="flex flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); if (editing.title.trim()) run(supabase.from('checklist_template_items').update({ title: editing.title.trim() }).eq('id', i.id)); setEditing(null) }}>
                        <input className="input !py-1" autoFocus value={editing.title} onChange={(e) => setEditing({ id: i.id, title: e.target.value })} aria-label="Task name" />
                        <button className="btn-ghost !py-1 text-xs">Save</button>
                      </form>
                    ) : <span className={`min-w-0 flex-1 ${i.is_active ? '' : 'line-through'}`}>{i.title}</span>}
                    {canEdit && editing?.id !== i.id && (
                      <>
                        <select aria-label={`Usually done by (${i.title})`} className="rounded border border-latte px-1 py-0.5 text-xs" value={i.default_assignee_id ?? ''} onChange={(e) => run(supabase.from('checklist_template_items').update({ default_assignee_id: e.target.value || null }).eq('id', i.id))}>
                          <option value="">Anyone</option>{employees.filter((e) => e.employment_status === 'active' || e.id === i.default_assignee_id).map((e) => <option key={e.id} value={e.id}>{empName(e)}</option>)}
                        </select>
                        <button className="p-1 text-sepia hover:text-roast" aria-label={`Rename ${i.title}`} onClick={() => setEditing({ id: i.id, title: i.title })}><Pencil className="h-3.5 w-3.5" /></button>
                        <button className="p-1 text-sepia hover:text-roast disabled:opacity-30" disabled={idx === 0} aria-label={`Move ${i.title} up`} onClick={() => swap(t, idx, idx - 1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                        <button className="p-1 text-sepia hover:text-roast disabled:opacity-30" disabled={idx === items.length - 1} aria-label={`Move ${i.title} down`} onClick={() => swap(t, idx, idx + 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
                        <button className="rounded px-1 text-[11px] font-bold text-sepia hover:text-roast" onClick={() => run(supabase.from('checklist_template_items').update({ is_active: !i.is_active }).eq('id', i.id))}>{i.is_active ? 'Turn off' : 'Turn on'}</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {canEdit && (
                <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); addItem(t) }}>
                  <input className="input !py-1.5" placeholder="Add a task" value={newItem[t.id] ?? ''} onChange={(e) => setNewItem({ ...newItem, [t.id]: e.target.value })} aria-label={`Add a task to ${t.name}`} />
                  <button className="btn-ghost border border-latte !py-1.5" disabled={!newItem[t.id]?.trim()}><Plus className="h-4 w-4" /></button>
                </form>
              )}
            </section>
          )
        })}
      </div>
      {canEdit && (
        <form className="card flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); if (newTpl.name.trim()) { run(supabase.from('checklist_templates').insert({ business_id: business.id, name: newTpl.name.trim(), checklist_type: newTpl.type, sort_order: 200 })); setNewTpl({ name: '', type: 'custom' }) } }}>
          <div className="flex-1"><label className="label" htmlFor="nt-name">New checklist</label><input id="nt-name" className="input" placeholder="e.g. Weekly deep clean" value={newTpl.name} onChange={(e) => setNewTpl({ ...newTpl, name: e.target.value })} /></div>
          <div><label className="label" htmlFor="nt-type">Type</label><select id="nt-type" className="input" value={newTpl.type} onChange={(e) => setNewTpl({ ...newTpl, type: e.target.value as ChecklistType })}>{(Object.keys(CHECKLIST_LABEL) as ChecklistType[]).map((k) => <option key={k} value={k}>{CHECKLIST_LABEL[k]}</option>)}</select></div>
          <button className="btn-primary" disabled={!newTpl.name.trim()}><Plus className="h-4 w-4" /> Create</button>
        </form>
      )}
    </div>
  )
}

/* ---------------- Incidents ---------------- */
export function IncidentForm({ open, onClose, incident, employees }: { open: boolean; onClose: () => void; incident: Incident | null; employees: Employee[] }) {
  const { business } = useBusiness()
  const local = (ts: string) => new Date(new Date(ts).getTime() + 8 * 3_600_000).toISOString().slice(0, 16)
  const blank = { title: '', incident_type: 'equipment', severity: 'low', description: '', reported_by: '', status: 'open', resolution: '', occurred_at: local(new Date().toISOString()) }
  const [f, setF] = useState(blank)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setF(incident ? { title: incident.title, incident_type: incident.incident_type, severity: incident.severity, description: incident.description ?? '', reported_by: incident.reported_by ?? '', status: incident.status, resolution: incident.resolution ?? '', occurred_at: local(incident.occurred_at) } : { ...blank, occurred_at: local(new Date().toISOString()) })
  }, [open, incident]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(null)
    if (f.status === 'resolved' && !f.resolution.trim()) { setErr('Say how it was resolved.'); return }
    const row = {
      business_id: business.id, title: f.title.trim(), incident_type: f.incident_type, severity: f.severity, description: f.description.trim() || null,
      reported_by: f.reported_by || null, status: f.status, resolution: f.resolution.trim() || null,
      occurred_at: new Date(`${f.occurred_at}:00+08:00`).toISOString(),
      resolved_at: f.status === 'resolved' ? incident?.resolved_at ?? new Date().toISOString() : null,
    }
    const { error } = incident ? await supabase.from('operational_incidents').update(row).eq('id', incident.id) : await supabase.from('operational_incidents').insert(row)
    if (error) setErr(errorMessage(error)); else { emitDataChanged(); onClose() }
  }
  return (
    <Modal open={open} onClose={onClose} title={incident ? 'Update incident' : 'Report an incident'}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label" htmlFor="in-title">What happened?</label><input id="in-title" className="input" value={f.title} onChange={set('title')} required placeholder="e.g. Espresso machine leaking" /></div>
        <div><label className="label" htmlFor="in-type">Type</label><select id="in-type" className="input" value={f.incident_type} onChange={set('incident_type')}>{INCIDENT_TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select></div>
        <div><label className="label" htmlFor="in-sev">Severity</label><select id="in-sev" className="input" value={f.severity} onChange={set('severity')}>{['low', 'medium', 'high', 'critical'].map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select></div>
        <div><label className="label" htmlFor="in-when">When</label><input id="in-when" type="datetime-local" className="input" value={f.occurred_at} onChange={set('occurred_at')} required /></div>
        <div><label className="label" htmlFor="in-by">Reported by</label><select id="in-by" className="input" value={f.reported_by} onChange={set('reported_by')}><option value="">—</option>{employees.map((e) => <option key={e.id} value={e.id}>{empName(e)}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="in-desc">Details</label><textarea id="in-desc" className="input" rows={3} value={f.description} onChange={set('description')} /></div>
        <div><label className="label" htmlFor="in-status">Status</label><select id="in-status" className="input" value={f.status} onChange={set('status')}><option value="open">Open</option><option value="in_progress">Being handled</option><option value="resolved">Resolved</option></select></div>
        {f.status === 'resolved' && <div className="sm:col-span-2"><label className="label" htmlFor="in-res">How was it resolved?</label><textarea id="in-res" className="input" rows={2} value={f.resolution} onChange={set('resolution')} /></div>}
        {err && <p className="text-sm text-alert sm:col-span-2">{err}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary">Save</button></div>
      </form>
    </Modal>
  )
}

export function IncidentsTab({ employees, onNew }: { employees: Employee[]; onNew: () => void }) {
  const { business, role } = useBusiness()
  const canEdit = role !== 'staff'
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [rows, setRows] = useState<Incident[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<Incident | null>(null)
  const load = useCallback(async () => {
    let q = supabase.from('operational_incidents').select('*').eq('business_id', business.id).order('occurred_at', { ascending: false }).limit(300)
    if (filter === 'open') q = q.neq('status', 'resolved')
    const { data, error } = await q
    if (error) { setError(errorMessage(error)); return }
    setError(null); setRows(data as Incident[])
  }, [business.id, filter])
  useEffect(() => { setRows(null); load() }, [load])
  useDataChanged(load)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select className="input w-auto" aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as 'open' | 'all')}><option value="open">Open and in progress</option><option value="all">All incidents</option></select>
        {canEdit && <button className="btn-primary ml-auto" onClick={onNew}><Plus className="h-4 w-4" /> Report incident</button>}
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!rows && !error && <LoadingState />}
      {rows && rows.length === 0 && <EmptyState title={filter === 'open' ? 'No open incidents' : 'No incidents recorded'}>Broken equipment, spills, customer complaints, power outages: record them here so nothing is forgotten.</EmptyState>}
      {rows && rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((i) => (
            <li key={i.id}><button disabled={!canEdit} onClick={() => setEdit(i)} className="card flex w-full flex-wrap items-center gap-3 p-3 text-left hover:border-caramel">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${SEVERITY[i.severity]}`}>{i.severity}</span>
              <div className="min-w-0 flex-1"><div className="font-bold text-espresso">{i.title}</div><div className="text-xs text-sepia">{cap(i.incident_type)} · {new Date(i.occurred_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}{i.reported_by && ` · by ${empName(employees.find((e) => e.id === i.reported_by))}`}</div>{i.resolution && <div className="mt-1 text-xs text-leaf">Resolved: {i.resolution}</div>}</div>
              <span className={`text-xs font-bold ${i.status === 'resolved' ? 'text-leaf' : i.status === 'in_progress' ? 'text-roast' : 'text-alert'}`}>{i.status === 'in_progress' ? 'Being handled' : cap(i.status)}</span>
            </button></li>
          ))}
        </ul>
      )}
      <IncidentForm open={edit !== null} onClose={() => setEdit(null)} incident={edit} employees={employees} />
    </div>
  )
}

/* ---------------- Maintenance ---------------- */
export function MaintenanceTab() {
  const { business, role } = useBusiness()
  const { user } = useAuth()
  const canEdit = role !== 'staff'
  const cats = useCategories()
  const opCats = cats.categories.filter((c) => c.pl_class !== 'cogs_purchase' && c.is_active)
  const [rows, setRows] = useState<Maintenance[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<Maintenance | 'new' | null>(null)
  const blank = { equipment_name: '', maintenance_type: 'preventive', status: 'done', performed_on: manilaToday(), performed_by: '', cost: '', next_due_date: '', notes: '', expense: false, category: '', method: 'cash', paid: true }
  const [f, setF] = useState(blank)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('maintenance_records').select('*').eq('business_id', business.id).order('performed_on', { ascending: false, nullsFirst: true }).limit(300)
    if (error) { setError(errorMessage(error)); return }
    setError(null); setRows((data as Maintenance[]).map((m) => ({ ...m, cost: m.cost === null ? null : Number(m.cost) })))
  }, [business.id])
  useEffect(() => { load() }, [load])
  useDataChanged(load)
  useEffect(() => {
    setErr(null)
    if (edit === 'new') setF(blank)
    else if (edit) setF({ ...blank, equipment_name: edit.equipment_name, maintenance_type: edit.maintenance_type, status: edit.status, performed_on: edit.performed_on ?? '', performed_by: edit.performed_by ?? '', cost: edit.cost?.toString() ?? '', next_due_date: edit.next_due_date ?? '', notes: edit.notes ?? '' })
  }, [edit]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(null)
    try {
      const cost = f.cost.trim() ? Number(f.cost) : null
      if (cost !== null && (Number.isNaN(cost) || cost < 0)) throw new Error('Cost must be 0 or more.')
      if (f.status === 'done' && !f.performed_on) throw new Error('When was it done?')
      let expense_id = edit !== 'new' && edit ? edit.expense_id : null
      if (f.expense && !expense_id) {
        if (!cost) throw new Error('Enter the cost to record it as an expense.')
        if (!f.category) throw new Error('Choose an expense category.')
        const { data, error } = await supabase.from('expenses').insert({
          business_id: business.id, name: `${f.equipment_name.trim()}: ${cap(f.maintenance_type)}`, category_id: f.category, amount: cost,
          transaction_date: f.performed_on || manilaToday(), payment_method: f.method, payment_status: f.paid ? 'paid' : 'unpaid', payment_date: f.paid ? f.performed_on || manilaToday() : null,
          description: f.notes.trim() || 'Maintenance recorded by the Operations Manager', created_by: user?.id,
        }).select('id').single()
        if (error) throw error
        expense_id = data.id
      }
      const row = { business_id: business.id, equipment_name: f.equipment_name.trim(), maintenance_type: f.maintenance_type, status: f.status, performed_on: f.performed_on || null, performed_by: f.performed_by.trim() || null, cost, expense_id, next_due_date: f.next_due_date || null, notes: f.notes.trim() || null }
      const { error } = edit === 'new' ? await supabase.from('maintenance_records').insert(row) : await supabase.from('maintenance_records').update(row).eq('id', (edit as Maintenance).id)
      if (error) throw error
      emitDataChanged(); setEdit(null)
    } catch (x) { setErr(errorMessage(x)) }
  }

  const today = manilaToday()
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!rows) return <LoadingState />
  const due = rows.filter((r) => (r.status === 'scheduled' && (r.performed_on ?? r.next_due_date ?? '9999') <= addDays(today, 7)) || (r.status === 'done' && r.next_due_date && r.next_due_date <= addDays(today, 7)))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {due.length > 0 && <span className="rounded-full bg-amber/25 px-3 py-1 text-sm font-bold text-roast"><Wrench className="mr-1 inline h-4 w-4" />{due.length} due within 7 days</span>}
        {canEdit && <button className="btn-primary ml-auto" onClick={() => setEdit('new')}><Plus className="h-4 w-4" /> Add maintenance</button>}
      </div>
      {rows.length === 0 ? <EmptyState title="No maintenance records">Log machine servicing, repairs, filter changes and inspections, and set when each is next due.</EmptyState> : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-latte text-left text-xs uppercase text-sepia"><th className="p-3">Equipment</th><th className="p-3">Type</th><th className="p-3">Status</th><th className="p-3">Date</th><th className="p-3 text-right">Cost</th><th className="p-3">Next due</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className="cursor-pointer border-b border-latte/60 hover:bg-cream/40" onClick={() => canEdit && setEdit(r)}>
                <td className="p-3 font-bold text-espresso">{r.equipment_name}{r.performed_by && <div className="text-xs font-normal text-sepia">{r.performed_by}</div>}</td>
                <td className="p-3">{cap(r.maintenance_type)}</td><td className="p-3">{cap(r.status)}</td>
                <td className="p-3">{r.performed_on ? fmtDay(r.performed_on, { month: 'short', day: 'numeric', year: 'numeric' }) : '–'}</td>
                <td className="p-3 text-right tabular-nums">{r.cost === null ? '–' : formatPeso(r.cost)}{r.expense_id && <div className="text-[10px] font-bold text-sepia">in expenses</div>}</td>
                <td className={`p-3 ${r.next_due_date && r.next_due_date <= addDays(today, 7) ? 'font-bold text-alert' : ''}`}>{r.next_due_date ? fmtDay(r.next_due_date, { month: 'short', day: 'numeric', year: 'numeric' }) : '–'}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === 'new' ? 'Add maintenance' : 'Edit maintenance'}>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label" htmlFor="m-eq">Equipment</label><input id="m-eq" className="input" value={f.equipment_name} onChange={set('equipment_name')} required placeholder="e.g. Espresso machine" /></div>
          <div><label className="label" htmlFor="m-type">Type</label><select id="m-type" className="input" value={f.maintenance_type} onChange={set('maintenance_type')}>{['preventive', 'repair', 'inspection', 'cleaning'].map((t) => <option key={t} value={t}>{cap(t)}</option>)}</select></div>
          <div><label className="label" htmlFor="m-status">Status</label><select id="m-status" className="input" value={f.status} onChange={set('status')}><option value="done">Done</option><option value="scheduled">Scheduled</option><option value="cancelled">Cancelled</option></select></div>
          <div><label className="label" htmlFor="m-on">{f.status === 'scheduled' ? 'Scheduled for' : 'Done on'}</label><input id="m-on" type="date" className="input" value={f.performed_on} onChange={set('performed_on')} /></div>
          <div><label className="label" htmlFor="m-by">Done by</label><input id="m-by" className="input" value={f.performed_by} onChange={set('performed_by')} placeholder="Technician or staff" /></div>
          <div><label className="label" htmlFor="m-cost">Cost (₱)</label><input id="m-cost" type="number" min="0" step="any" className="input" value={f.cost} onChange={set('cost')} /></div>
          <div><label className="label" htmlFor="m-next">Next due</label><input id="m-next" type="date" className="input" value={f.next_due_date} onChange={set('next_due_date')} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="m-notes">Notes</label><textarea id="m-notes" className="input" rows={2} value={f.notes} onChange={set('notes')} /></div>
          {(edit === 'new' || (edit && !edit.expense_id)) && (
            <label className="flex items-start gap-2 rounded-xl border border-latte p-3 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5" checked={f.expense} onChange={(e) => setF({ ...f, expense: e.target.checked, category: f.category || opCats.find((c) => /repair|mainten/i.test(c.name))?.id || opCats[0]?.id || '' })} /><span><b>Also record the cost as an expense</b> in Lito’s books. Leave unticked if the bill is already there.</span></label>
          )}
          {f.expense && (
            <>
              <div><label className="label" htmlFor="m-cat">Expense category</label><select id="m-cat" className="input" value={f.category} onChange={set('category')}><option value="">Choose…</option>{opCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
              <div><label className="label" htmlFor="m-pay">Paid with</label><select id="m-pay" className="input" value={f.method} onChange={set('method')}>{PAYMENT_METHODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.paid} onChange={(e) => setF({ ...f, paid: e.target.checked })} /> Already paid</label>
            </>
          )}
          {edit && edit !== 'new' && edit.expense_id && <p className="text-xs text-sepia sm:col-span-2">This cost is linked to an expense. Change the amount in Lito’s Expenses page so both stay in step.</p>}
          {err && <p className="text-sm text-alert sm:col-span-2">{err}</p>}
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary">Save</button></div>
        </form>
      </Modal>
    </div>
  )
}

/* ---------------- Daily log (report history) ---------------- */
export function DailyLogTab({ employees }: { employees: Employee[] }) {
  const { business } = useBusiness()
  const [from, setFrom] = useState(addDays(manilaToday(), -13))
  const [to, setTo] = useState(manilaToday())
  const [data, setData] = useState<{ status: { status_date: string; status: string }[]; tasks: { task_date: string; status: string }[]; att: { work_date: string; status: string }[]; inc: { occurred_at: string; title: string }[]; notes: { note_date: string; content: string; user_id: string }[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const tsFrom = new Date(`${from}T00:00:00+08:00`).toISOString(), tsTo = new Date(`${addDays(to, 1)}T00:00:00+08:00`).toISOString()
    const r = await Promise.all([
      supabase.from('daily_operating_status').select('status_date, status').eq('business_id', business.id).gte('status_date', from).lte('status_date', to),
      supabase.from('operational_tasks').select('task_date, status').eq('business_id', business.id).gte('task_date', from).lte('task_date', to).limit(10000),
      supabase.from('attendance_records').select('work_date, status').eq('business_id', business.id).gte('work_date', from).lte('work_date', to),
      supabase.from('operational_incidents').select('occurred_at, title').eq('business_id', business.id).gte('occurred_at', tsFrom).lt('occurred_at', tsTo),
      supabase.from('daily_notes').select('note_date, content, user_id').eq('business_id', business.id).eq('scope', 'business').gte('note_date', from).lte('note_date', to),
    ])
    const bad = r.find((x) => x.error)
    if (bad?.error) { setError(errorMessage(bad.error)); return }
    setError(null)
    setData({ status: r[0].data as never, tasks: r[1].data as never, att: r[2].data as never, inc: r[3].data as never, notes: r[4].data as never })
  }, [business.id, from, to])
  useEffect(() => { setData(null); load() }, [load])
  useDataChanged(load)

  const days = useMemo(() => {
    if (!data) return []
    const out: { day: string; status: string | null; done: number; total: number; present: number; absent: number; incidents: string[]; notes: string[] }[] = []
    for (let d = to; d >= from; d = addDays(d, -1)) {
      const t = data.tasks.filter((x) => x.task_date === d), a = data.att.filter((x) => x.work_date === d)
      out.push({
        day: d, status: data.status.find((x) => x.status_date === d)?.status ?? null, done: t.filter((x) => x.status === 'done').length, total: t.length,
        present: a.filter((x) => ['present', 'late', 'half_day'].includes(x.status)).length, absent: a.filter((x) => x.status === 'absent').length,
        incidents: data.inc.filter((x) => new Date(x.occurred_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) === d).map((x) => x.title),
        notes: data.notes.filter((x) => x.note_date === d).map((x) => x.content),
      })
    }
    return out
  }, [data, from, to])
  void employees

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <div><label className="label" htmlFor="dl-from">From</label><input id="dl-from" type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="dl-to">To</label><input id="dl-to" type="date" className="input" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
        <button className="btn-ghost ml-auto border border-latte" disabled={!days.length} onClick={() => downloadCsv(`hwyl-daily-operations-${from}-to-${to}.csv`, toCsv(['Date', 'Café status', 'Checklist done', 'Checklist total', 'Staff present', 'Absent', 'Incidents', 'Manager notes'], days.map((d) => [d.day, d.status ?? 'not set', d.done, d.total, d.present, d.absent, d.incidents.join('; '), d.notes.join(' | ')])))}><Download className="h-4 w-4" /> Export</button>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!data && !error && <LoadingState />}
      {data && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-latte text-left text-xs uppercase text-sepia"><th className="p-3">Day</th><th className="p-3">Status</th><th className="p-3">Checklist</th><th className="p-3">Staff</th><th className="p-3">Incidents</th><th className="p-3">Manager’s note</th></tr></thead>
            <tbody>{days.map((d) => (
              <tr key={d.day} className="border-b border-latte/60 align-top">
                <td className="p-3 font-bold text-espresso">{fmtDay(d.day)}</td>
                <td className="p-3">{d.status ? cap(d.status) : <span className="text-sepia">–</span>}</td>
                <td className="p-3">{d.total ? `${d.done}/${d.total}` : <span className="text-sepia">–</span>}</td>
                <td className="p-3">{d.present || d.absent ? `${d.present} in${d.absent ? `, ${d.absent} absent` : ''}` : <span className="text-sepia">–</span>}</td>
                <td className="p-3 text-xs">{d.incidents.join(', ') || <span className="text-sepia">–</span>}</td>
                <td className="max-w-xs p-3 text-xs text-roast">{d.notes.join(' · ') || <span className="text-sepia">–</span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-sepia">“–” means nothing was recorded that day, not zero.</p>
    </div>
  )
}
