import { useEffect, useState } from 'react'
import Modal from '../../components/ui/Modal'
import Field from '../../components/ui/Field'
import Button from '../../components/ui/Button'
import { LEAVE_KIND } from '../../lib/constants'
import { listLeaveDaysInRange, removeLeaveDays, removeLeaveRange, saveLeaveRange } from '../../api/leaveDays'
import { calendarDaysBetween, formatVacationDays, groupVacationRanges, savedRangeCalendarDays, weekdayKeysBetween } from './vacations'
import { addDaysToKey, formatDayKey, toDateKey } from './workTime'

const SELECT_CLASS =
  'w-full bg-surface-container-lowest border border-outline rounded-lg px-md py-sm font-body-md text-body-md text-on-surface focus:border-secondary focus:border-2 focus:outline-none transition-all'

// Vacaciones de un empleado por rango (pedido del 29/11/2026, ver 0041): se
// marcan todos los dias habiles entre las dos fechas, tambien en semanas
// futuras, y pagan la jornada como estudio y medico. Debajo, las proximas
// vacaciones de esa persona y quien las cargo; cada rango se puede modificar
// (sus fechas pasan a Desde/Hasta) o quitar.
//
// employees: filas de la grilla ({ employeeId, fullName }).
export default function VacationsModal({ open, employees, onClose, onSaved }) {
  const [employeeId, setEmployeeId] = useState('')
  const [fromKey, setFromKey] = useState('')
  const [toKey, setToKey] = useState('')
  const [upcoming, setUpcoming] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null) // { error, text }
  // Rango de la lista que se esta modificando (sus fechas estan en Desde/Hasta).
  const [editing, setEditing] = useState(null)

  useEffect(() => {
    if (!open) return
    setEmployeeId('')
    setFromKey('')
    setToKey('')
    setMessage(null)
    setEditing(null)
  }, [open])

  function handleEmployeeChange(value) {
    setEmployeeId(value)
    setEditing(null)
    setMessage(null)
  }

  function startEditing(range) {
    setEditing(range)
    setFromKey(range.fromKey)
    setToKey(range.toKey)
    setMessage(null)
  }

  function cancelEditing() {
    setEditing(null)
    setFromKey('')
    setToKey('')
  }

  const todayKey = toDateKey(Date.now())

  // Las proximas vacaciones de la persona elegida (un año para adelante).
  useEffect(() => {
    if (!open || !employeeId) {
      setUpcoming(null)
      return undefined
    }
    let cancelled = false
    listLeaveDaysInRange(todayKey, addDaysToKey(todayKey, 365), employeeId)
      .then((rows) => {
        if (!cancelled) setUpcoming(groupVacationRanges(rows.filter((row) => row.kind === LEAVE_KIND.VACACIONES)))
      })
      .catch(() => {
        if (!cancelled) setUpcoming([])
      })
    return () => {
      cancelled = true
    }
  }, [open, employeeId, todayKey, message])

  const dayCount = weekdayKeysBetween(fromKey, toKey).length
  const rangeDaysText = formatVacationDays(calendarDaysBetween(fromKey, toKey), dayCount)
  const rangeError = fromKey && toKey && fromKey > toKey ? 'La fecha "Hasta" es anterior a "Desde".' : null
  const employee = employees.find((row) => row.employeeId === employeeId)
  const ready = Boolean(employeeId && fromKey && toKey && !rangeError && dayCount > 0)

  async function run(action, range = null) {
    setSaving(true)
    setMessage(null)
    try {
      if (action === 'quitar-rango') {
        await removeLeaveDays({ employeeId, workDates: range.dateKeys, kind: LEAVE_KIND.VACACIONES })
        if (editing?.fromKey === range.fromKey) cancelEditing()
        setMessage({ error: false, text: `Se quitaron las vacaciones de ${employee.fullName} del ${formatDayKey(range.fromKey)} al ${formatDayKey(range.toKey)}.` })
      } else if (action === 'guardar-cambios') {
        // Lo que sale del rango se borra; lo nuevo se agrega sin pisar nada.
        const newKeys = new Set(weekdayKeysBetween(fromKey, toKey))
        await removeLeaveDays({ employeeId, workDates: editing.dateKeys.filter((key) => !newKeys.has(key)), kind: LEAVE_KIND.VACACIONES })
        await saveLeaveRange({ employeeId, fromKey, toKey, kind: LEAVE_KIND.VACACIONES })
        setMessage({ error: false, text: `Vacaciones de ${employee.fullName} modificadas: del ${formatDayKey(fromKey)} al ${formatDayKey(toKey)} (${rangeDaysText}).` })
        cancelEditing()
      } else if (action === 'marcar') {
        await saveLeaveRange({ employeeId, fromKey, toKey, kind: LEAVE_KIND.VACACIONES })
        setMessage({ error: false, text: `Vacaciones de ${employee.fullName}: del ${formatDayKey(fromKey)} al ${formatDayKey(toKey)} (${rangeDaysText}).` })
      } else {
        await removeLeaveRange({ employeeId, fromKey, toKey, kind: LEAVE_KIND.VACACIONES })
        setMessage({ error: false, text: `Se quitaron las vacaciones de ${employee.fullName} del ${formatDayKey(fromKey)} al ${formatDayKey(toKey)}.` })
      }
      onSaved()
    } catch (error) {
      setMessage({ error: true, text: error.message || 'No se pudieron guardar las vacaciones.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Vacaciones"
      size="lg-auto"
      onClose={saving ? () => {} : onClose}
      actions={
        editing
          ? [
              { label: 'Cancelar cambio', variant: 'secondary-outline', onClick: cancelEditing, disabled: saving },
              { label: saving ? 'Guardando…' : 'Guardar cambios', variant: 'primary', onClick: () => run('guardar-cambios'), disabled: saving || !ready },
            ]
          : [
              { label: 'Cerrar', variant: 'secondary-outline', onClick: onClose, disabled: saving },
              { label: 'Quitar vacaciones del rango', variant: 'destructive-outline', onClick: () => run('quitar'), disabled: saving || !ready },
              { label: saving ? 'Guardando…' : 'Marcar vacaciones', variant: 'primary', onClick: () => run('marcar'), disabled: saving || !ready },
            ]
      }
    >
      <div className="space-y-md">
        <p className="font-body-md text-body-md text-on-surface-variant">
          Se marcan todos los días hábiles (lunes a viernes) del rango y pagan la jornada, como estudio y médico. Lo que ya estaba marcado
          esos días no se pisa.
        </p>

        <div className="space-y-xs">
          <label htmlFor="vacations-employee" className="font-label-sm text-label-sm text-on-surface block">
            Empleado
          </label>
          <select id="vacations-employee" value={employeeId} onChange={(event) => handleEmployeeChange(event.target.value)} className={SELECT_CLASS}>
            <option value="">Elegí a quién</option>
            {employees.map((row) => (
              <option key={row.employeeId} value={row.employeeId}>
                {row.fullName}
              </option>
            ))}
          </select>
        </div>

        {editing && (
          <p className="font-label-md text-label-md text-secondary">
            Modificando las vacaciones del {formatDayKey(editing.fromKey)} al {formatDayKey(editing.toKey)}: cambiá las fechas y tocá "Guardar cambios".
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
          <Field label="Desde" type="date" value={fromKey} onChange={setFromKey} />
          <Field label="Hasta" type="date" value={toKey} min={fromKey || undefined} onChange={setToKey} />
        </div>

        {rangeError && <p className="font-body-sm text-body-sm text-error">{rangeError}</p>}
        {!rangeError && fromKey && toKey && (
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            {dayCount === 0 ? 'El rango no tiene días hábiles.' : `Son ${rangeDaysText}.`}
          </p>
        )}

        {message && (
          <p role={message.error ? 'alert' : 'status'} className={`font-body-sm text-body-sm ${message.error ? 'text-error' : 'text-secondary'}`}>
            {message.text}
          </p>
        )}

        {employeeId && (
          <div className="space-y-xs border-t border-outline-variant pt-sm">
            <p className="font-label-md text-label-md text-on-surface">Próximas vacaciones</p>
            {upcoming === null && <p className="font-body-sm text-body-sm text-on-surface-variant">Cargando…</p>}
            {upcoming?.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">No tiene vacaciones cargadas.</p>}
            {upcoming?.length > 0 && (
              <ul className="space-y-xs">
                {upcoming.map((range) => (
                  <li
                    key={range.fromKey}
                    className={`flex flex-wrap items-center justify-between gap-sm rounded-lg border px-sm py-xs ${
                      editing?.fromKey === range.fromKey ? 'border-secondary bg-secondary-fixed' : 'border-outline-variant'
                    }`}
                  >
                    <span className="font-body-sm text-body-sm text-on-surface">
                      Del {formatDayKey(range.fromKey)} al {formatDayKey(range.toKey)} · {formatVacationDays(savedRangeCalendarDays(range), range.dateKeys.length)}
                      <span className="text-on-surface-variant"> · {range.bySupervisor ? 'las cargó el supervisor' : 'las cargó el empleado'}</span>
                    </span>
                    <span className="flex gap-xs">
                      <Button variant="secondary-outline" icon="edit" disabled={saving} onClick={() => startEditing(range)}>
                        Modificar
                      </Button>
                      <Button variant="destructive-outline" icon="delete" disabled={saving} onClick={() => run('quitar-rango', range)}>
                        Quitar
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
