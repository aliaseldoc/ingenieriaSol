import { supabase } from '../lib/supabaseClient'
import { weekdayKeysBetween } from '../features/timesheet/vacations'

// Dias pagos (timesheet_leave_days, ver 0036 y 0041): estudio, medico,
// cumpleaños y vacaciones pagan la jornada de ese dia. El tecnico y el
// administrativo marcan solo el de hoy, salvo las vacaciones, que cargan desde
// hoy en adelante; el supervisor, cualquier dia de lunes a viernes de una
// semana abierta. Lo demas la base lo rechaza con un mensaje para mostrar. Ver
// paidLeaveMinutesFor en computeTimesheet.js.

// fromKey/toKey: 'AAAA-MM-DD', ambos inclusive. employeeId opcional: el
// tecnico y el administrativo solo pueden leer lo suyo igual (RLS).
export async function listLeaveDaysInRange(fromKey, toKey, employeeId = null) {
  let query = supabase.from('timesheet_leave_days').select('*').gte('work_date', fromKey).lte('work_date', toKey)
  if (employeeId) query = query.eq('employee_id', employeeId)
  const { data, error } = await query.order('work_date')
  if (error) throw error
  return data
}

// kind: ver LEAVE_KIND. Quien, cuando y si fue el supervisor lo pone la base.
export async function saveLeaveDay({ employeeId, workDate, kind }) {
  const { error } = await supabase
    .from('timesheet_leave_days')
    .upsert({ employee_id: employeeId, work_date: workDate, kind }, { onConflict: 'employee_id,work_date' })
  if (error) throw error
}

export async function removeLeaveDay({ employeeId, workDate }) {
  const { error } = await supabase.from('timesheet_leave_days').delete().eq('employee_id', employeeId).eq('work_date', workDate)
  if (error) throw error
}

// Un rango desde-hasta (vacaciones): un dia por cada lunes a viernes. Lo que ya
// estaba marcado esos dias (un estudio, lo que cargo el supervisor) no se pisa.
// Devuelve cuantos dias habiles tenia el rango.
export async function saveLeaveRange({ employeeId, fromKey, toKey, kind }) {
  const rows = weekdayKeysBetween(fromKey, toKey).map((workDate) => ({ employee_id: employeeId, work_date: workDate, kind }))
  if (rows.length === 0) return 0
  const { error } = await supabase
    .from('timesheet_leave_days')
    .upsert(rows, { onConflict: 'employee_id,work_date', ignoreDuplicates: true })
  if (error) throw error
  return rows.length
}

// Quita los dias de esa clase del rango (el supervisor). Los de otra clase
// quedan.
export async function removeLeaveRange({ employeeId, fromKey, toKey, kind }) {
  const { error } = await supabase
    .from('timesheet_leave_days')
    .delete()
    .eq('employee_id', employeeId)
    .eq('kind', kind)
    .gte('work_date', fromKey)
    .lte('work_date', toKey)
  if (error) throw error
}

// Quita dias puntuales (un rango de vacaciones de la lista). kind opcional:
// solo los de esa clase.
export async function removeLeaveDays({ employeeId, workDates, kind = null }) {
  if (workDates.length === 0) return
  let query = supabase.from('timesheet_leave_days').delete().eq('employee_id', employeeId).in('work_date', workDates)
  if (kind) query = query.eq('kind', kind)
  const { error } = await query
  if (error) throw error
}
