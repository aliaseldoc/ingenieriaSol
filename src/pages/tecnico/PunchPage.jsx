import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useMyTimesheet } from '../../hooks/useMyTimesheet'
import { useConnectivityStatus } from '../../offline/useOfflineSync'
import { isNetworkError } from '../../offline/network'
import { savePunchOrQueue } from '../../offline/punchQueue'
import { getCurrentLocation } from '../../features/timesheet/geolocation'
import { DAY_STATUS, DAY_TYPE, DAY_TYPE_LABELS, LUNCH_SOURCE, PUNCH_ISSUE_LABELS } from '../../features/timesheet/computeTimesheet'
import { getPunchFlags, isDayWithoutLunch } from '../../features/timesheet/punchFlags'
import {
  currentWeekStartKey,
  formatMinutes,
  formatPunchDateTime,
  formatShortDayLabel,
  toDateKey,
  toTimeString,
  weekdayOfKey,
} from '../../features/timesheet/workTime'
import WeekPicker from '../../features/timesheet/WeekPicker'
import TotalsSummary from '../../features/timesheet/TotalsSummary'
import FixedHoursWeek from '../../features/timesheet/FixedHoursWeek'
import MyVacations from '../../features/timesheet/MyVacations'
import {
  LEAVE_KIND,
  LEAVE_KIND_LABELS,
  LOCATION_ERROR_LABELS,
  LOCATION_STATUS,
  PUNCH_SOURCE,
  PUNCH_SOURCE_LABELS,
  PUNCH_TYPE,
  PUNCH_TYPE_LABELS,
  TIMESHEET_RULES,
} from '../../lib/constants'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import StatusChip from '../../components/ui/StatusChip'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'

const MINUTE_MS = 60 * 1000

// Como va el guardado del check de almuerzo de hoy.
const LUNCH_SAVE = {
  GUARDANDO: 'guardando',
  GUARDADO: 'guardado',
  PENDIENTE: 'pendiente',
}

function punchInstant(punch) {
  return new Date(punch.punched_at).getTime()
}

// Aviso de posible duplicado: el ultimo fichaje por app del mismo tipo es
// de hace menos de TIMESHEET_RULES.duplicateWarningMinutes.
function hasRecentSamePunch(punches, punchType, now) {
  return punches.some(
    (punch) =>
      punch.source === PUNCH_SOURCE.APP &&
      !punch.voided_at &&
      punch.punch_type === punchType &&
      now - punchInstant(punch) >= 0 &&
      now - punchInstant(punch) < TIMESHEET_RULES.duplicateWarningMinutes * MINUTE_MS
  )
}

function LocationStatus({ location }) {
  if (!location) {
    return (
      <p className="flex items-center gap-xs font-body-md text-body-md text-on-surface-variant">
        <span className="material-symbols-outlined text-[2rem] animate-pulse">location_searching</span>
        Obteniendo ubicación…
      </p>
    )
  }
  if (location.status === LOCATION_STATUS.OK) {
    return (
      <p className="flex items-center gap-xs font-body-md text-body-md text-on-surface">
        <span className="material-symbols-outlined text-[2rem] text-secondary">location_on</span>
        Ubicación registrada (precisión ±{Math.round(location.accuracy)} m)
      </p>
    )
  }
  return (
    <p className="flex items-start gap-xs font-body-md text-body-md text-warning">
      <span className="material-symbols-outlined text-[2rem]">location_off</span>
      <span>
        Sin ubicación: {LOCATION_ERROR_LABELS[location.error]}. El fichaje se guarda igual y queda marcado para revisión del supervisor.
      </span>
    </p>
  )
}

function MyPunch({ punch }) {
  const flags = getPunchFlags(punch)
  const struck = Boolean(punch.voided_at) || punch.ignored
  return (
    <li className="flex flex-wrap items-center gap-xs py-xs">
      <span className={`font-label-md text-label-md text-on-surface ${struck ? 'line-through text-on-surface-variant' : ''}`}>
        {toTimeString(punchInstant(punch))} · {PUNCH_TYPE_LABELS[punch.resolvedType] ?? 'Sin tipo'}
      </span>
      <StatusChip label={PUNCH_SOURCE_LABELS[punch.source]} tone="neutral" variant="tag" />
      {punch.pending && <StatusChip label={punch.pendingError ? 'Error al sincronizar' : 'Sin sincronizar'} tone={punch.pendingError ? 'error' : 'warning'} variant="tag" />}
      {!punch.pending && flags.offline && <StatusChip label="Registrado sin conexión" tone="neutral" variant="tag" />}
      {flags.withoutLocation && <StatusChip label="Sin ubicación" tone="warning" variant="tag" />}
      {punch.voided_at && <StatusChip label="Anulado por el supervisor" tone="error" variant="tag" />}
      {flags.manual && <StatusChip label="Cargado por el supervisor" tone="neutral" variant="tag" />}
      {punch.ignored && <StatusChip label="Repetido (no cuenta)" tone="neutral" variant="tag" />}
    </li>
  )
}

function MyDay({ day }) {
  const hasHours = day.totalMinutes > 0
  return (
    <li className="bg-surface-container-lowest border border-outline-variant rounded-lg p-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <p className="flex flex-wrap items-center gap-xs font-label-md text-label-md text-on-surface">
          <span>
            {formatShortDayLabel(day.dateKey)}
            {day.dayType !== DAY_TYPE.HABIL && <span className="text-on-surface-variant"> · {DAY_TYPE_LABELS[day.dayType]}</span>}
          </span>
          {isDayWithoutLunch(day) && <StatusChip label="Sin almuerzo" tone="neutral" variant="tag" />}
        </p>
        {day.status === DAY_STATUS.INCOMPLETO && <StatusChip label="Incompleto" tone="error" variant="tag" />}
        {day.status === DAY_STATUS.EN_CURSO && <StatusChip label="En curso" tone="warning" variant="tag" />}
        {(day.status === DAY_STATUS.OK || day.status === DAY_STATUS.SIN_FICHAJES) && hasHours && (
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Normales {formatMinutes(day.normalMinutes)}
            {day.paidHolidayMinutes > 0 && ' (feriado pago)'}
            {day.leaveKind && ` (${LEAVE_KIND_LABELS[day.leaveKind].toLowerCase()})`}
            {day.extra50Minutes > 0 && ` · 50% ${formatMinutes(day.extra50Minutes)}`}
            {day.extra100Minutes > 0 && ` · 100% ${formatMinutes(day.extra100Minutes)}`}
          </p>
        )}
      </div>
      {day.punches.length > 0 && (
        <ul className="mt-xs">
          {day.punches.map((punch) => (
            <MyPunch key={punch.id} punch={punch} />
          ))}
        </ul>
      )}
      {day.earlyStartMinutes > 0 && (
        <p className="font-body-sm text-body-sm text-on-surface-variant mt-xs">
          Fichaste antes de las 08:00: se cuenta desde las 08:00.
        </p>
      )}
      {day.lateExitMinutes > 0 && (
        <p className="font-body-sm text-body-sm text-on-surface-variant mt-xs">
          Fichaste la salida hasta {TIMESHEET_RULES.lateExitToleranceMinutes} minutos después del fin de la jornada: se cuenta hasta el fin.
        </p>
      )}
      {day.issues.length > 0 && (
        <p className="font-body-sm text-body-sm text-error mt-xs">
          {day.issues.map((issue) => PUNCH_ISSUE_LABELS[issue.kind]).join(' · ')}. Avisá al supervisor para que lo corrija.
        </p>
      )}
    </li>
  )
}

// Dia de estudio, medico o cumpleaños de hoy (ver 0036 y 0041): paga la
// jornada. El empleado solo marca el de hoy y necesita conexion; lo que marco
// el supervisor no lo cambia. Las vacaciones van aparte (MyVacations).
function TodayLeave({ todayKey, leave, online, saving, errorMessage, onChange }) {
  const jornadaHours = (TIMESHEET_RULES.weekdayNormalMinutes[weekdayOfKey(todayKey)] ?? 0) / 60
  let text
  if (leave?.marked_by_supervisor) text = `El supervisor marcó hoy: ${LEAVE_KIND_LABELS[leave.kind]}. Se te paga la jornada (${jornadaHours} h).`
  else if (leave) text = `Marcaste hoy: ${LEAVE_KIND_LABELS[leave.kind]}. Se te paga la jornada (${jornadaHours} h).`
  else text = `Si hoy no trabajás por un día de estudio, porque vas al médico o por tu cumpleaños, marcalo.`
  const editable = !leave?.marked_by_supervisor

  return (
    <section aria-labelledby="today-leave-title" className="mb-sm p-sm rounded-lg border border-outline-variant bg-surface-container-lowest space-y-sm">
      <div>
        <h2 id="today-leave-title" className="font-label-md text-label-md text-on-surface">
          Día de estudio, médico o cumpleaños
        </h2>
        <p className="font-body-sm text-body-sm text-on-surface-variant">{text}</p>
      </div>
      {editable && (
        <div className="flex flex-wrap gap-sm">
          {leave ? (
            <Button variant="secondary-outline" icon="close" disabled={!online || saving} onClick={() => onChange(null)}>
              {saving ? 'Guardando…' : 'Quitar'}
            </Button>
          ) : (
            <>
              <Button variant="secondary-outline" icon="school" disabled={!online || saving} onClick={() => onChange(LEAVE_KIND.ESTUDIO)}>
                Día de estudio
              </Button>
              <Button variant="secondary-outline" icon="medical_services" disabled={!online || saving} onClick={() => onChange(LEAVE_KIND.MEDICO)}>
                Médico
              </Button>
              <Button variant="secondary-outline" icon="cake" disabled={!online || saving} onClick={() => onChange(LEAVE_KIND.CUMPLEANOS)}>
                Cumpleaños
              </Button>
            </>
          )}
        </div>
      )}
      {editable && !online && <p className="font-body-sm text-body-sm text-warning">Sin conexión: marcalo cuando tengas señal.</p>}
      {saving && !leave && <p className="font-body-sm text-body-sm text-secondary">Guardando…</p>}
      {errorMessage && (
        <p role="alert" className="font-body-sm text-body-sm text-error">
          {errorMessage}
        </p>
      )}
    </section>
  )
}

export default function PunchPage() {
  const { profile } = useAuth()
  const online = useConnectivityStatus()
  const [weekStartKey, setWeekStartKey] = useState(() => currentWeekStartKey())
  const { employee, loadingEmployee, loadingWeek, fromCache, cachedAt, allPunches, days, totals, reloadWeek, saveLunch, leaveRows, saveLeave } =
    useMyTimesheet(profile?.id, weekStartKey)
  const [draft, setDraft] = useState(null) // { punchType, startedAt, location }
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null) // { error, text }
  // El check de almuerzo se guarda apenas se toca, asi vale aunque la salida se
  // fiche en el reloj (timesheet_lunch_checks). Mientras se guarda, o si no hay
  // senal, manda lo que se toco: { dateKey, taken, status }.
  const [lunchSave, setLunchSave] = useState(null)
  const [lunchError, setLunchError] = useState('')
  const [savingLeave, setSavingLeave] = useState(false)
  const [leaveError, setLeaveError] = useState('')

  // El check es de hoy: se ve con la semana actual, que trae el dia ya
  // calculado por el motor (asi coincide con lo que se liquida). Cuando hoy ya
  // hay una salida, del reloj o de la app (aunque espere conexion), queda como
  // se marco; si lo marco el supervisor, muestra lo suyo.
  const todayKey = toDateKey(Date.now())
  const today = days.find((day) => day.dateKey === todayKey)
  const showLunchCheck = weekStartKey === currentWeekStartKey()
  const exitedToday = Boolean(today?.punches.some((punch) => punch.resolvedType === PUNCH_TYPE.SALIDA && !punch.ignored && !punch.voided_at))
  const lunchBySupervisor = today?.lunchSource === LUNCH_SOURCE.SUPERVISOR
  const lunchLocked = lunchBySupervisor || exitedToday
  const unsavedLunch = lunchSave?.dateKey === todayKey && lunchSave.status !== LUNCH_SAVE.GUARDADO ? lunchSave : null
  const lunchTaken = !lunchLocked && unsavedLunch ? unsavedLunch.taken : (today?.lunchTaken ?? true)
  // Sin el dia de hoy a mano (mirando otra semana) la salida no lleva el dato:
  // decide el check guardado.
  const lunchKnown = Boolean(today) || Boolean(unsavedLunch)
  // El dia de estudio o medico, como el almuerzo, es solo de hoy: se ve con la
  // semana actual y en un dia habil que no sea feriado.
  const showTodayLeave = showLunchCheck && today?.dayType === DAY_TYPE.HABIL
  const todayLeave = leaveRows.find((row) => row.work_date === todayKey) ?? null

  async function storeLeave(kind) {
    setSavingLeave(true)
    setLeaveError('')
    try {
      await saveLeave(todayKey, kind)
    } catch (error) {
      setLeaveError(
        isNetworkError(error) ? 'Sin conexión: marcalo cuando tengas señal.' : error?.message || 'No se pudo guardar el día de estudio o médico.'
      )
    } finally {
      setSavingLeave(false)
    }
  }

  async function storeLunch(taken) {
    const workDate = toDateKey(Date.now())
    setLunchError('')
    setLunchSave({ dateKey: workDate, taken, status: LUNCH_SAVE.GUARDANDO })
    try {
      await saveLunch(workDate, taken)
      setLunchSave({ dateKey: workDate, taken, status: LUNCH_SAVE.GUARDADO })
    } catch (error) {
      if (isNetworkError(error)) {
        setLunchSave({ dateKey: workDate, taken, status: LUNCH_SAVE.PENDIENTE })
      } else {
        setLunchSave(null)
        setLunchError(error?.message || 'No se pudo guardar el almuerzo.')
      }
    }
  }

  // Lo que se marco sin senal se guarda solo al volver la conexion.
  useEffect(() => {
    if (online && lunchSave?.status === LUNCH_SAVE.PENDIENTE && lunchSave.dateKey === toDateKey(Date.now())) storeLunch(lunchSave.taken)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online])

  function startPunch(punchType) {
    const startedAt = Date.now()
    setMessage(null)
    setDraft({ punchType, startedAt, location: null })
    // El modal se abre enseguida; la ubicacion llega cuando el GPS responde.
    getCurrentLocation().then((location) => {
      setDraft((current) => (current?.startedAt === startedAt ? { ...current, location } : current))
    })
  }

  async function confirmPunch() {
    const { punchType, location } = draft
    const now = new Date()
    const punch = {
      id: crypto.randomUUID(),
      employee_id: employee.id,
      source: PUNCH_SOURCE.APP,
      punch_type: punchType,
      punched_at: now.toISOString(),
      latitude: location.latitude ?? null,
      longitude: location.longitude ?? null,
      accuracy_m: location.accuracy ?? null,
      location_status: location.status,
      location_error: location.error ?? null,
      created_by: profile.id,
      // Lo marcado del almuerzo viaja tambien con la salida: llega aunque el
      // check no se haya podido guardar por falta de senal.
      ...(punchType === PUNCH_TYPE.SALIDA && lunchKnown ? { lunch_taken: lunchTaken } : {}),
    }
    setSaving(true)
    try {
      const { queued } = await savePunchOrQueue(punch)
      const label = PUNCH_TYPE_LABELS[punchType]
      setMessage({
        error: false,
        text: queued
          ? `${label} guardada sin conexión a las ${toTimeString(now.getTime())}. Se envía sola al recuperar la señal.`
          : `${label} registrada a las ${toTimeString(now.getTime())}.`,
      })
      if (weekStartKey !== currentWeekStartKey()) setWeekStartKey(currentWeekStartKey())
      else if (!queued) reloadWeek()
    } catch (error) {
      setMessage({ error: true, text: error?.message || 'No se pudo registrar el fichaje.' })
    } finally {
      setSaving(false)
      setDraft(null)
    }
  }

  if (loadingEmployee) return <Spinner label="Cargando tu legajo…" />

  if (!employee) {
    return (
      <div className="bg-surface-container-lowest border border-outline-variant rounded-lg">
        <EmptyState
          icon="badge"
          title="Tu usuario no tiene legajo de fichaje"
          description="Pedile al supervisor que lo configure. Si estás sin conexión, abrí esta pantalla una vez con señal para descargarlo."
        />
      </div>
    )
  }

  // Quien tiene horas fijas no ficha: ve su semana como sale en el reporte y
  // carga las horas de mas (ver FixedHoursWeek).
  if (employee.fixed_weekly_minutes) {
    return <FixedHoursWeek employee={employee} weekStartKey={weekStartKey} onChangeWeek={setWeekStartKey} online={online} />
  }

  const duplicateWarning = draft && hasRecentSamePunch(allPunches, draft.punchType, draft.startedAt)

  return (
    <div>
      <h1 className="font-headline-lg text-headline-lg text-on-surface mb-xs">Fichaje</h1>
      <p className="font-body-md text-body-md text-on-surface-variant mb-lg">
        Registrá tu entrada y tu salida cuando empezás o terminás la jornada fuera de la fábrica.
      </p>

      <div className="grid grid-cols-2 gap-md mb-sm">
        <button
          type="button"
          onClick={() => startPunch(PUNCH_TYPE.ENTRADA)}
          disabled={saving}
          className="flex flex-col items-center justify-center gap-xs min-h-[12rem] rounded-lg bg-secondary text-on-secondary shadow-elevation-1 hover:bg-secondary-container transition-colors disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[4rem]">login</span>
          <span className="font-label-md text-label-md uppercase tracking-wider">Registrar entrada</span>
        </button>
        <button
          type="button"
          onClick={() => startPunch(PUNCH_TYPE.SALIDA)}
          disabled={saving}
          className="flex flex-col items-center justify-center gap-xs min-h-[12rem] rounded-lg bg-primary-container text-on-primary shadow-elevation-1 hover:bg-primary transition-colors disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[4rem]">logout</span>
          <span className="font-label-md text-label-md uppercase tracking-wider">Registrar salida</span>
        </button>
      </div>

      {showLunchCheck && (
        <label
          className={`flex items-start gap-sm mb-sm p-sm rounded-lg border border-outline-variant bg-surface-container-lowest ${
            lunchLocked ? 'cursor-not-allowed' : 'cursor-pointer'
          }`}
        >
          <input
            type="checkbox"
            checked={lunchTaken}
            disabled={lunchLocked || saving || loadingWeek || lunchSave?.status === LUNCH_SAVE.GUARDANDO}
            onChange={(event) => storeLunch(event.target.checked)}
            className="mt-[0.2rem] w-[2rem] h-[2rem] shrink-0 accent-secondary"
          />
          <span>
            <span className="block font-label-md text-label-md text-on-surface">Hoy frené a almorzar (se descuenta 1 h)</span>
            <span className="block font-body-sm text-body-sm text-on-surface-variant">
              {lunchBySupervisor && 'Lo marcó el supervisor.'}
              {!lunchBySupervisor && exitedToday && 'Ya fichaste la salida de hoy: queda como lo marcaste.'}
              {!lunchLocked && 'Si hoy no frenaste a comer, destildalo antes de fichar la salida, en la app o en el reloj.'}
            </span>
            {!lunchLocked && lunchSave?.dateKey === todayKey && (
              <span className={`block font-body-sm text-body-sm ${lunchSave.status === LUNCH_SAVE.PENDIENTE ? 'text-warning' : 'text-secondary'}`}>
                {lunchSave.status === LUNCH_SAVE.GUARDANDO && 'Guardando…'}
                {lunchSave.status === LUNCH_SAVE.GUARDADO && 'Guardado.'}
                {lunchSave.status === LUNCH_SAVE.PENDIENTE &&
                  'Sin conexión: se guarda solo al recuperar la señal. Si registrás la salida en la app, viaja con ella.'}
              </span>
            )}
            {lunchError && <span className="block font-body-sm text-body-sm text-error">{lunchError}</span>}
          </span>
        </label>
      )}

      {showTodayLeave && (
        <TodayLeave
          todayKey={todayKey}
          leave={todayLeave}
          online={online}
          saving={savingLeave}
          errorMessage={leaveError}
          onChange={storeLeave}
        />
      )}

      {employee && <MyVacations employeeId={employee.id} online={online} onChanged={reloadWeek} />}

      <p className="font-body-sm text-body-sm text-on-surface-variant mb-md">
        Los fichajes del reloj de fábrica aparecen cuando el supervisor importa el archivo.
      </p>

      {message && (
        <p role="status" className={`font-body-md text-body-md mb-md ${message.error ? 'text-error' : 'text-secondary'}`}>
          {message.text}
        </p>
      )}

      <section className="mt-xl">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-sm mb-md">
          <h2 className="font-headline-md text-headline-md text-on-surface">Mis fichajes</h2>
          <WeekPicker weekStartKey={weekStartKey} onChange={setWeekStartKey} disabled={!online} />
        </div>

        {fromCache && (
          <p className="font-body-sm text-body-sm text-warning mb-sm">
            Sin conexión: {cachedAt ? `se muestra lo descargado el ${formatPunchDateTime(new Date(cachedAt).getTime())}` : 'no hay datos descargados de esta semana'}.
          </p>
        )}

        {loadingWeek ? (
          <Spinner label="Cargando tus fichajes…" />
        ) : (
          <>
            <TotalsSummary totals={totals} />
            <ul className="space-y-sm">
              {days.map((day) => (
                <MyDay key={day.dateKey} day={day} />
              ))}
            </ul>
          </>
        )}
      </section>

      <Modal
        open={Boolean(draft)}
        title={draft ? `Registrar ${PUNCH_TYPE_LABELS[draft.punchType].toLowerCase()}` : ''}
        onClose={saving ? () => {} : () => setDraft(null)}
        actions={[
          { label: 'Cancelar', variant: 'secondary-outline', onClick: () => setDraft(null), disabled: saving },
          {
            label: saving ? 'Guardando…' : `Confirmar ${draft ? PUNCH_TYPE_LABELS[draft.punchType].toLowerCase() : ''}`,
            variant: 'primary',
            onClick: confirmPunch,
            disabled: saving || !draft?.location,
          },
        ]}
      >
        {draft && (
          <div className="space-y-md">
            <dl className="grid grid-cols-2 gap-sm">
              <div>
                <dt className="font-label-sm text-label-sm text-on-surface-variant uppercase">Tipo</dt>
                <dd className="font-headline-md text-headline-md text-on-surface">{PUNCH_TYPE_LABELS[draft.punchType]}</dd>
              </div>
              <div>
                <dt className="font-label-sm text-label-sm text-on-surface-variant uppercase">Hora</dt>
                <dd className="font-headline-md text-headline-md text-on-surface">{toTimeString(draft.startedAt)}</dd>
              </div>
            </dl>
            {draft.punchType === PUNCH_TYPE.SALIDA && lunchKnown && (
              <p className="font-body-md text-body-md text-on-surface">
                {lunchTaken ? 'Almuerzo: frenaste a almorzar, se descuenta 1 h.' : 'Almuerzo: no frenaste a almorzar, no se descuenta.'}
              </p>
            )}
            <LocationStatus location={draft.location} />
            {!online && (
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Estás sin conexión: el fichaje se guarda en el celular con esta hora y se envía solo al recuperar la señal.
              </p>
            )}
            {duplicateWarning && (
              <p role="alert" className="font-body-sm text-body-sm text-warning">
                Ya registraste una {PUNCH_TYPE_LABELS[draft.punchType].toLowerCase()} hace menos de {TIMESHEET_RULES.duplicateWarningMinutes} minutos.
                ¿Seguro que querés registrar otra?
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
