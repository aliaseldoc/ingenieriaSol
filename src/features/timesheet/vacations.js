// Vacaciones (pedido del 29/11/2026, ver 0041): se guardan como dias pagos de
// lunes a viernes en timesheet_leave_days (kind 'vacaciones'). Estas funciones
// pasan de un rango desde-hasta a dias y de dias a rangos para mostrarlos.
import { addDaysToKey, weekdayOfKey } from './workTime.js'

// Los dias habiles (lunes a viernes) entre dos fechas 'AAAA-MM-DD', ambas
// inclusive. El sabado y el domingo no se guardan: no tienen jornada.
export function weekdayKeysBetween(fromKey, toKey) {
  const keys = []
  if (!fromKey || !toKey || fromKey > toKey) return keys
  for (let key = fromKey; key <= toKey; key = addDaysToKey(key, 1)) {
    const weekday = weekdayOfKey(key)
    if (weekday >= 1 && weekday <= 5) keys.push(key)
  }
  return keys
}

// El dia habil que sigue: despues del viernes, el lunes.
function nextWeekdayKey(dateKey) {
  return addDaysToKey(dateKey, weekdayOfKey(dateKey) === 5 ? 3 : 1)
}

// Filas de timesheet_leave_days de vacaciones de una persona -> rangos de dias
// habiles seguidos: [{ fromKey, toKey, dateKeys, bySupervisor }]. Un viernes y
// el lunes siguiente son el mismo rango. bySupervisor: si algun dia lo cargo el
// supervisor (el empleado no lo puede quitar).
export function groupVacationRanges(rows) {
  const sorted = [...rows].sort((a, b) => a.work_date.localeCompare(b.work_date))
  const ranges = []
  for (const row of sorted) {
    const last = ranges[ranges.length - 1]
    if (last && nextWeekdayKey(last.toKey) === row.work_date) {
      last.toKey = row.work_date
      last.dateKeys.push(row.work_date)
      last.bySupervisor ||= row.marked_by_supervisor
    } else {
      ranges.push({ fromKey: row.work_date, toKey: row.work_date, dateKeys: [row.work_date], bySupervisor: row.marked_by_supervisor })
    }
  }
  return ranges
}
