import { useCallback, useEffect, useState } from 'react'
import Button from '../../components/ui/Button'
import Field from '../../components/ui/Field'
import { LEAVE_KIND } from '../../lib/constants'
import { listLeaveDaysInRange, removeLeaveDays, saveLeaveRange } from '../../api/leaveDays'
import { calendarDaysBetween, formatVacationDays, groupVacationRanges, savedRangeCalendarDays, weekdayKeysBetween } from './vacations'
import { addDaysToKey, formatDayKey, toDateKey } from './workTime'

// "Mis vacaciones" del tecnico y el administrativo (pedido del 29/11/2026, ver
// 0041): cargan las suyas por rango, desde hoy en adelante, y cuentan directo;
// el supervisor las ve y las puede corregir. Lo que cargo el supervisor no se
// quita desde aca. Necesita conexion, como estudio y medico.
export default function MyVacations({ employeeId, online, onChanged }) {
  const todayKey = toDateKey(Date.now())
  const [ranges, setRanges] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [fromKey, setFromKey] = useState('')
  const [toKey, setToKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const load = useCallback(async () => {
    try {
      const rows = await listLeaveDaysInRange(todayKey, addDaysToKey(todayKey, 183), employeeId)
      setRanges(groupVacationRanges(rows.filter((row) => row.kind === LEAVE_KIND.VACACIONES)))
    } catch {
      setRanges([])
    }
  }, [employeeId, todayKey])

  useEffect(() => {
    if (online) load()
  }, [load, online])

  const dayCount = weekdayKeysBetween(fromKey, toKey).length
  let rangeError = ''
  if (fromKey && fromKey < todayKey) rangeError = 'Se cargan desde hoy en adelante. Para un día pasado, pedíselo al supervisor.'
  else if (fromKey && toKey && fromKey > toKey) rangeError = 'La fecha "Hasta" es anterior a "Desde".'

  async function handleSave() {
    setSaving(true)
    setErrorMessage('')
    try {
      await saveLeaveRange({ employeeId, fromKey, toKey, kind: LEAVE_KIND.VACACIONES })
      setFormOpen(false)
      setFromKey('')
      setToKey('')
      await load()
      onChanged()
    } catch (error) {
      setErrorMessage(error.message || 'No se pudieron guardar las vacaciones.')
    } finally {
      setSaving(false)
    }
  }

  async function handleRemove(range) {
    setSaving(true)
    setErrorMessage('')
    try {
      await removeLeaveDays({ employeeId, workDates: range.dateKeys.filter((key) => key >= todayKey) })
      await load()
      onChanged()
    } catch (error) {
      setErrorMessage(error.message || 'No se pudieron quitar las vacaciones.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section aria-labelledby="my-vacations-title" className="mb-sm p-sm rounded-lg border border-outline-variant bg-surface-container-lowest space-y-sm">
      <div>
        <h2 id="my-vacations-title" className="font-label-md text-label-md text-on-surface">
          Mis vacaciones
        </h2>
        <p className="font-body-sm text-body-sm text-on-surface-variant">
          Cada día hábil de vacaciones se paga como la jornada (9 h, el viernes 8 h).
        </p>
      </div>

      {ranges?.length > 0 && (
        <ul className="space-y-xs">
          {ranges.map((range) => (
            <li key={range.fromKey} className="flex flex-wrap items-center justify-between gap-sm">
              <span className="font-body-sm text-body-sm text-on-surface">
                Del {formatDayKey(range.fromKey)} al {formatDayKey(range.toKey)} · {formatVacationDays(savedRangeCalendarDays(range), range.dateKeys.length)}
                {range.bySupervisor && <span className="text-on-surface-variant"> · las cargó el supervisor</span>}
              </span>
              {!range.bySupervisor && (
                <Button variant="secondary-outline" icon="close" disabled={!online || saving} onClick={() => handleRemove(range)}>
                  Quitar
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {ranges?.length === 0 && !formOpen && <p className="font-body-sm text-body-sm text-on-surface-variant">No tenés vacaciones cargadas.</p>}

      {formOpen ? (
        <div className="space-y-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
            <Field label="Desde" type="date" value={fromKey} min={todayKey} onChange={setFromKey} />
            <Field label="Hasta" type="date" value={toKey} min={fromKey || todayKey} onChange={setToKey} />
          </div>
          {rangeError && <p className="font-body-sm text-body-sm text-error">{rangeError}</p>}
          {!rangeError && fromKey && toKey && (
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              {dayCount === 0 ? 'El rango no tiene días hábiles.' : `Son ${formatVacationDays(calendarDaysBetween(fromKey, toKey), dayCount)}.`}
            </p>
          )}
          <p className="font-label-md text-label-md text-warning">Confirmá tus vacaciones con el supervisor.</p>
          <div className="flex flex-wrap gap-sm">
            <Button variant="secondary-outline" disabled={saving} onClick={() => setFormOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" icon="beach_access" disabled={!online || saving || !fromKey || !toKey || Boolean(rangeError) || dayCount === 0} onClick={handleSave}>
              {saving ? 'Guardando…' : 'Guardar vacaciones'}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary-outline" icon="beach_access" disabled={!online || saving} onClick={() => setFormOpen(true)}>
          Cargar vacaciones
        </Button>
      )}

      {!online && <p className="font-body-sm text-body-sm text-warning">Sin conexión: las vacaciones se cargan con señal.</p>}
      {errorMessage && (
        <p role="alert" className="font-body-sm text-body-sm text-error">
          {errorMessage}
        </p>
      )}
    </section>
  )
}
