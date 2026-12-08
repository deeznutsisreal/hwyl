import Papa from 'papaparse'

/** Build a CSV string (Excel-friendly, with a UTF-8 BOM so ₱ shows correctly). */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const body = Papa.unparse({ fields: headers, data: rows.map((r) => r.map((v) => (v === null || v === undefined ? '' : v))) })
  return '﻿' + body
}

export function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function parseCsvFile(file: File): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (h) => h.replace(/^﻿/, '').trim().toLowerCase().replace(/[\s-]+/g, '_'),
      complete: (res) => resolve({ headers: res.meta.fields ?? [], rows: res.data }),
      error: (err) => reject(err),
    })
  })
}

/** "₱1,234.50" / "1234.5" / "1 234,50"? -> number, or null if not a valid amount. */
export function parseAmount(raw: string | undefined): number | null {
  if (!raw) return null
  const cleaned = raw.replace(/[₱$\s]/g, '').replace(/php/i, '').replace(/,/g, '')
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null
  return Math.round(Number(cleaned) * 100) / 100
}

/** Accepts YYYY-MM-DD, YYYY/MM/DD, MM/DD/YYYY. Returns YYYY-MM-DD or null. */
export function parseDate(raw: string | undefined): string | null {
  if (!raw) return null
  const v = raw.trim()
  let y: number, m: number, d: number
  let match = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/)
  if (match) { y = +match[1]; m = +match[2]; d = +match[3] }
  else if ((match = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) { m = +match[1]; d = +match[2]; y = +match[3] }
  else return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
