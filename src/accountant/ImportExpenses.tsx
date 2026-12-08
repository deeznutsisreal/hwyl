import { useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileUp, Undo2 } from 'lucide-react'
import { Modal } from '../components/Modal'
import { Spinner } from '../components/States'
import { supabase } from '../lib/supabase'
import { formatPeso } from '../lib/format'
import { downloadCsv, parseAmount, parseCsvFile, parseDate, toCsv } from '../lib/csv'
import { useAuth } from '../auth/AuthProvider'
import { useBusiness } from '../business/BusinessProvider'
import { emitDataChanged } from '../lib/events'
import { PAYMENT_METHODS, explainError, fetchExpenses, formatDate, type Category, type Supplier } from './data'

const ALIASES: Record<string, string[]> = {
  name: ['name', 'expense', 'expense_name', 'item', 'particulars'],
  category: ['category', 'expense_category'],
  amount: ['amount', 'amount_(php)', 'amount_php', 'total', 'cost'],
  date: ['date', 'transaction_date', 'expense_date'],
  method: ['payment_method', 'method', 'paid_via', 'mode_of_payment'],
  status: ['status', 'payment_status'],
  paid_on: ['date_paid', 'payment_date', 'paid_on'],
  vendor: ['vendor', 'supplier', 'supplier_/_vendor', 'vendor_name', 'payee'],
  notes: ['notes', 'description', 'memo', 'remarks'],
}

interface Parsed {
  line: number
  include: boolean
  errors: string[]
  warnings: string[]
  duplicate: boolean
  row?: {
    name: string; category_id: string; categoryName: string; amount: number; transaction_date: string; payment_method: string
    payment_status: 'paid' | 'unpaid'; payment_date: string | null; supplier_id: string | null; vendor_name: string | null; description: string | null
  }
}

export default function ImportExpenses({ open, onClose, categories, suppliers, onImported }: {
  open: boolean
  onClose: () => void
  categories: Category[]
  suppliers: Supplier[]
  onImported: () => void
}) {
  const { business } = useBusiness()
  const { user } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [parsed, setParsed] = useState<Parsed[] | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ count: number; total: number; batchId: string } | null>(null)
  const [undone, setUndone] = useState(false)

  function reset() {
    setFileName(null); setParsed(null); setMissing([]); setError(null); setDone(null); setUndone(false)
    if (input.current) input.current.value = ''
  }

  function downloadTemplate() {
    const cats = categories.filter((c) => c.is_active).map((c) => c.name)
    downloadCsv('HWYL expense import template.csv', toCsv(
      ['Date', 'Expense', 'Category', 'Amount', 'Payment method', 'Status', 'Date paid', 'Vendor', 'Notes'],
      [
        ['2026-12-01', 'December rent', 'Rent', '25000', 'Bank transfer', 'Paid', '2026-12-01', 'Landlord', ''],
        ['2026-12-03', 'House blend beans 5kg', 'Coffee beans', '4750.00', 'GCash', 'Unpaid', '', 'Bean supplier', 'Invoice #123'],
        [], ['Valid categories: ' + cats.join(', ')],
      ],
    ))
  }

  async function handleFile(file: File) {
    reset()
    setFileName(file.name)
    setBusy(true)
    try {
      const { headers, rows } = await parseCsvFile(file)
      const col = (key: string) => ALIASES[key].find((a) => headers.includes(a))
      const need = ['name', 'category', 'amount', 'date'].filter((k) => !col(k))
      if (need.length) {
        setMissing(need)
        setParsed([])
        return
      }
      const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]))
      const supByName = new Map(suppliers.map((s) => [s.name.toLowerCase(), s]))
      const get = (r: Record<string, string>, k: string) => { const c = col(k); return c ? (r[c] ?? '').trim() : '' }

      const out: Parsed[] = rows.map((r, i) => {
        const errors: string[] = [], warnings: string[] = []
        const name = get(r, 'name')
        const catRaw = get(r, 'category')
        // skip footer notes like "Valid categories: …"
        if (!name && !get(r, 'amount') && !get(r, 'date')) return { line: i + 2, include: false, errors: ['skip'], warnings, duplicate: false }
        const cat = catByName.get(catRaw.toLowerCase())
        const amount = parseAmount(get(r, 'amount'))
        const date = parseDate(get(r, 'date'))
        if (!name) errors.push('Missing expense name')
        if (!cat) errors.push(catRaw ? `Unknown category “${catRaw}”` : 'Missing category')
        if (amount === null) errors.push('Amount is not a number')
        else if (amount <= 0) errors.push('Amount must be more than 0')
        if (!date) errors.push('Date must be YYYY-MM-DD or MM/DD/YYYY')

        const methodRaw = get(r, 'method').toLowerCase()
        let method = 'cash'
        if (methodRaw) {
          const m = PAYMENT_METHODS.find((p) => p.value === methodRaw.replace(/\s+/g, '_') || p.label.toLowerCase() === methodRaw)
          if (m) method = m.value
          else { method = 'other'; warnings.push(`Payment method “${get(r, 'method')}” saved as Other`) }
        }
        const statusRaw = get(r, 'status').toLowerCase()
        const paidOnRaw = get(r, 'paid_on')
        const paidOn = paidOnRaw ? parseDate(paidOnRaw) : null
        if (paidOnRaw && !paidOn) errors.push('Date paid is not a valid date')
        let status: 'paid' | 'unpaid' = 'paid'
        if (statusRaw.startsWith('un') || statusRaw === 'not paid' || statusRaw === 'pending') status = 'unpaid'
        else if (statusRaw && statusRaw !== 'paid') warnings.push(`Status “${get(r, 'status')}” treated as Paid`)
        const vendorRaw = get(r, 'vendor')
        const sup = vendorRaw ? supByName.get(vendorRaw.toLowerCase()) : undefined

        return {
          line: i + 2, include: errors.length === 0, errors, warnings, duplicate: false,
          row: errors.length ? undefined : {
            name, category_id: cat!.id, categoryName: cat!.name, amount: amount!, transaction_date: date!, payment_method: method,
            payment_status: status, payment_date: status === 'paid' ? paidOn ?? date! : null,
            supplier_id: sup?.id ?? null, vendor_name: sup ? null : vendorRaw || null, description: get(r, 'notes') || null,
          },
        }
      }).filter((p) => !(p.errors.length === 1 && p.errors[0] === 'skip'))

      // Flag likely duplicates of what's already recorded (same date, name and amount)
      const dates = out.filter((p) => p.row).map((p) => p.row!.transaction_date).sort()
      if (dates.length) {
        const existing = await fetchExpenses(business.id, dates[0], dates[dates.length - 1], 20000)
        const keys = new Set(existing.map((e) => `${e.transaction_date}|${e.name.toLowerCase()}|${e.amount.toFixed(2)}`))
        const seen = new Set<string>()
        for (const p of out) {
          if (!p.row) continue
          const k = `${p.row.transaction_date}|${p.row.name.toLowerCase()}|${p.row.amount.toFixed(2)}`
          if (keys.has(k) || seen.has(k)) { p.duplicate = true; p.include = false }
          seen.add(k)
        }
      }
      setParsed(out)
    } catch (err) {
      setError(explainError(err))
    } finally {
      setBusy(false)
    }
  }

  const chosen = useMemo(() => (parsed ?? []).filter((p) => p.include && p.row), [parsed])
  const counts = useMemo(() => ({
    ok: (parsed ?? []).filter((p) => p.row && !p.duplicate).length,
    dup: (parsed ?? []).filter((p) => p.duplicate).length,
    bad: (parsed ?? []).filter((p) => !p.row).length,
  }), [parsed])

  async function doImport() {
    setBusy(true); setError(null)
    const batchId = crypto.randomUUID()
    try {
      const rows = chosen.map(({ row }) => {
        const { categoryName: _unused, ...rest } = row!
        void _unused
        return { ...rest, business_id: business.id, import_batch_id: batchId, created_by: user?.id }
      })
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await supabase.from('expenses').insert(rows.slice(i, i + 200))
        if (error) throw error
      }
      setDone({ count: rows.length, total: rows.reduce((s, r) => s + r.amount, 0), batchId })
      emitDataChanged()
      onImported()
    } catch (err) {
      setError(`${explainError(err)} Some rows may have been saved. You can undo this import below.`)
      setDone({ count: 0, total: 0, batchId })
    } finally {
      setBusy(false)
    }
  }

  async function undo() {
    if (!done) return
    setBusy(true)
    const { error } = await supabase.from('expenses').delete().eq('business_id', business.id).eq('import_batch_id', done.batchId)
    if (error) setError(explainError(error))
    else { setUndone(true); emitDataChanged(); onImported() }
    setBusy(false)
  }

  const toggle = (line: number) => setParsed((ps) => ps!.map((p) => (p.line === line && p.row ? { ...p, include: !p.include } : p)))

  return (
    <Modal open={open} onClose={() => { if (!busy) { reset(); onClose() } }} title="Import expenses from a spreadsheet" wide>
      {!parsed && !done && (
        <div className="space-y-4 text-sm">
          <p>Save your spreadsheet as <b>CSV</b> (in Excel or Google Sheets: File → Download / Save as → CSV). Needed columns: <b>Date</b>, <b>Expense</b>, <b>Category</b> and <b>Amount</b>. Optional: Payment method, Status, Date paid, Vendor, Notes.</p>
          <ul className="list-disc space-y-1 pl-5 text-espresso/80">
            <li>Categories must match yours exactly (e.g. “Coffee beans”, “Rent”). The template lists them.</li>
            <li>Dates as <b>2026-12-01</b> or <b>12/01/2026</b> (month/day/year). Amounts can include ₱ and commas.</li>
            <li>You’ll see a preview first. Nothing is saved until you confirm.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost border border-latte" onClick={downloadTemplate}><Download className="h-4 w-4" /> Download template</button>
            <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
            <button className="btn-primary" onClick={() => input.current?.click()} disabled={busy}>
              {busy ? <Spinner className="!h-4 !w-4" /> : <FileUp className="h-4 w-4" />} Choose CSV file
            </button>
          </div>
          {error && <p className="rounded-lg bg-alert/10 p-2 text-alert">{error}</p>}
        </div>
      )}

      {parsed && !done && (
        <div className="space-y-3 text-sm">
          <p className="text-sepia">File: <b className="text-espresso">{fileName}</b></p>
          {missing.length > 0 ? (
            <div className="rounded-lg bg-alert/10 p-3 text-alert">
              This file is missing required column{missing.length > 1 ? 's' : ''}: <b>{missing.join(', ')}</b>. Download the template to see the expected headings.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-3">
                <span className="rounded-full bg-sage/20 px-3 py-1 font-bold text-leaf">{counts.ok} ready</span>
                {counts.dup > 0 && <span className="rounded-full bg-amber/25 px-3 py-1 font-bold text-sepia">{counts.dup} possible duplicate{counts.dup > 1 ? 's' : ''} (unticked)</span>}
                {counts.bad > 0 && <span className="rounded-full bg-alert/15 px-3 py-1 font-bold text-alert">{counts.bad} with problems (skipped)</span>}
              </div>
              <div className="max-h-[45vh] overflow-auto rounded-xl border border-latte">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-cream text-left uppercase tracking-wide text-sepia">
                    <tr><th className="p-2">Import</th><th>Row</th><th>Date</th><th>Expense</th><th>Category</th><th className="text-right">Amount</th><th className="pl-3">Status / notes</th></tr>
                  </thead>
                  <tbody className="divide-y divide-latte">
                    {parsed.map((p) => (
                      <tr key={p.line} className={!p.row ? 'bg-alert/5' : p.duplicate ? 'bg-amber/10' : ''}>
                        <td className="p-2"><input type="checkbox" className="accent-maroon" disabled={!p.row} checked={p.include} onChange={() => toggle(p.line)} aria-label={`Import row ${p.line}`} /></td>
                        <td>{p.line}</td>
                        <td>{p.row ? formatDate(p.row.transaction_date) : ''}</td>
                        <td className="max-w-[180px] truncate">{p.row?.name}</td>
                        <td>{p.row?.categoryName}</td>
                        <td className="text-right tabular-nums">{p.row ? formatPeso(p.row.amount) : ''}</td>
                        <td className="pl-3">
                          {p.errors.map((e) => <div key={e} className="flex items-center gap-1 text-alert"><AlertTriangle className="h-3 w-3" />{e}</div>)}
                          {p.duplicate && <div className="text-sepia">Already recorded? Tick to import anyway.</div>}
                          {p.row && !p.duplicate && <span className="text-leaf">{p.row.payment_status === 'paid' ? 'Paid' : 'Unpaid'}</span>}
                          {p.warnings.map((w) => <div key={w} className="text-sepia">{w}</div>)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {error && <p className="rounded-lg bg-alert/10 p-2 text-alert">{error}</p>}
          <div className="flex justify-between gap-2 border-t border-latte pt-3">
            <button className="btn-ghost" onClick={reset} disabled={busy}>Choose a different file</button>
            <button className="btn-primary" onClick={doImport} disabled={busy || chosen.length === 0}>
              {busy && <Spinner className="!h-4 !w-4" />} Import {chosen.length} expense{chosen.length === 1 ? '' : 's'} · {formatPeso(chosen.reduce((s, p) => s + p.row!.amount, 0))}
            </button>
          </div>
        </div>
      )}

      {done && (
        <div className="space-y-4 text-sm">
          {undone ? (
            <p className="flex items-center gap-2 font-bold text-espresso"><Undo2 className="h-5 w-5" /> Import undone. Those expenses were removed.</p>
          ) : done.count > 0 ? (
            <p className="flex items-center gap-2 font-bold text-leaf"><CheckCircle2 className="h-5 w-5" /> Imported {done.count} expense{done.count === 1 ? '' : 's'} totalling {formatPeso(done.total)}.</p>
          ) : null}
          {error && <p className="rounded-lg bg-alert/10 p-2 text-alert">{error}</p>}
          <div className="flex justify-between gap-2 border-t border-latte pt-3">
            {!undone ? (
              <button className="btn-ghost text-alert" onClick={undo} disabled={busy}><Undo2 className="h-4 w-4" /> Undo this import</button>
            ) : <span />}
            <button className="btn-primary" onClick={() => { reset(); onClose() }}>Done</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
