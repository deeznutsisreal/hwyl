import type { LucideIcon } from 'lucide-react'
import { BarChart3, Calculator, Briefcase, Package, ClipboardList, Sparkles } from 'lucide-react'

export type CharacterKey = 'sales' | 'accountant' | 'gm' | 'inventory' | 'operations' | 'assistant'

export interface CharacterDef {
  key: CharacterKey
  defaultName: string
  title: string
  route: string
  station: string
  blurb: string
  icon: LucideIcon
  phase: number
}

/** The six café characters. Names can be changed in Settings (stored in business_settings.characters). */
export const CHARACTERS: CharacterDef[] = [
  { key: 'sales', defaultName: 'Bea', title: 'Sales Manager', route: '/sales', station: 'Cashier counter', blurb: 'Revenue, best-sellers and sales trends from Loyverse.', icon: BarChart3, phase: 5 },
  { key: 'accountant', defaultName: 'Lito', title: 'Accountant', route: '/expenses', station: "Manager's office", blurb: 'Every peso spent: bills, suppliers and receipts.', icon: Calculator, phase: 3 },
  { key: 'gm', defaultName: 'Ramon', title: 'General Manager', route: '/overview', station: 'Indoor dining', blurb: 'Is the café actually making money? Profit and cash flow.', icon: Briefcase, phase: 6 },
  { key: 'inventory', defaultName: 'Tess', title: 'Inventory Manager', route: '/inventory', station: 'Kitchen', blurb: 'Beans, milk, cups and everything on the shelves.', icon: Package, phase: 6 },
  { key: 'operations', defaultName: 'Jun', title: 'Operations Manager', route: '/operations', station: 'Coffee station', blurb: 'Staff, schedules, checklists and incidents.', icon: ClipboardList, phase: 6 },
  { key: 'assistant', defaultName: 'Mika', title: 'Personal Assistant', route: '/personal', station: 'Personal corner', blurb: 'Your tasks, habits, reminders and life goals.', icon: Sparkles, phase: 4 },
]

export function characterByRoute(route: string) {
  return CHARACTERS.find((c) => c.route === route)
}
