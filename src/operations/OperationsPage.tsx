import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import CharacterHeader, { Tabs } from '../components/CharacterHeader'
import { useEmployees } from './data'
import TodayTab from './TodayTab'
import { ScheduleTab, StaffTab } from './StaffTabs'
import { AttendanceTab } from './AttendanceAdmin'
import { ChecklistsTab, DailyLogTab, IncidentForm, IncidentsTab, MaintenanceTab } from './OpsTabs'

const TABS = [
  { id: 'today', label: 'Today' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'staff', label: 'Staff' },
  { id: 'checklists', label: 'Checklists' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'log', label: 'Daily log' },
] as const
type TabId = (typeof TABS)[number]['id']

export default function OperationsPage() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'today') as TabId
  const setTab = (t: TabId) => setParams(t === 'today' ? {} : { tab: t }, { replace: true })
  const staff = useEmployees()
  const [reporting, setReporting] = useState(false)

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
      <CharacterHeader role="operations" fallbackName="Jun" roleTitle="Operations Manager" title="Operations" subtitle="Today’s checklists, who’s working, and anything that needs fixing." />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {staff.error && tab !== 'staff' && <p className="text-sm text-alert">{staff.error}</p>}
      {tab === 'today' && <TodayTab employees={staff.employees} onReportIncident={() => setReporting(true)} />}
      {tab === 'schedule' && <ScheduleTab employees={staff.employees} />}
      {tab === 'attendance' && <AttendanceTab employees={staff.employees} />}
      {tab === 'staff' && <StaffTab {...staff} />}
      {tab === 'checklists' && <ChecklistsTab employees={staff.employees} />}
      {tab === 'incidents' && <IncidentsTab employees={staff.employees} onNew={() => setReporting(true)} />}
      {tab === 'maintenance' && <MaintenanceTab />}
      {tab === 'log' && <DailyLogTab employees={staff.employees} />}
      <IncidentForm open={reporting} onClose={() => setReporting(false)} incident={null} employees={staff.employees} />
    </div>
  )
}
