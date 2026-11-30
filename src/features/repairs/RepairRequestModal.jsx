import { useEffect, useState } from 'react'
import { REPAIR_STATUS_LABELS } from '../../lib/constants'
import { formatDate } from '../../lib/dateUtils'
import { findRepairToAddTo, listOpenRepairsForEquipment } from '../../api/repairs'
import Modal from '../../components/ui/Modal'
import TextAreaField from '../../components/ui/TextAreaField'
import ChecklistItem from '../../components/ui/ChecklistItem'

// "Solicitar reparacion", el mismo en Validacion y en el detalle del equipo.
//
// Regla (pedido del 29/11/2026, ver 0040): si el equipo ya tiene un caso
// esperando presupuesto, lo nuevo se suma a ese caso; si el caso ya tiene
// presupuesto enviado, aprobado o en ejecucion, se abre otro. Antes de
// confirmar se avisa cual de las dos cosas va a pasar.
//
// onSubmit(description, { newCase }) hace el pedido y devuelve el id del caso.
// onDone({ id, added }) recibe el caso y si se sumo a uno que ya estaba.
export default function RepairRequestModal({ open, equipmentId, initialDescription = '', intro, onClose, onSubmit, onDone }) {
  const [description, setDescription] = useState('')
  const [newCase, setNewCase] = useState(false)
  const [openRepairs, setOpenRepairs] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setDescription(initialDescription)
    setNewCase(false)
    setError(null)
    setOpenRepairs(null)
    listOpenRepairsForEquipment(equipmentId)
      .then((rows) => {
        if (!cancelled) setOpenRepairs(rows)
      })
      .catch(() => {
        // Sin la consulta igual se puede pedir: el servidor aplica la regla.
        if (!cancelled) setOpenRepairs([])
      })
    return () => {
      cancelled = true
    }
    // initialDescription se toma al abrir, no mientras se escribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, equipmentId])

  const target = openRepairs ? findRepairToAddTo(openRepairs) : null
  const adding = Boolean(target) && !newCase
  const otherOpen = !target && openRepairs?.length > 0 ? openRepairs[openRepairs.length - 1] : null

  async function handleConfirm() {
    setSaving(true)
    setError(null)
    try {
      const id = await onSubmit(description, { newCase })
      onDone({ id, added: Boolean(target) && id === target.id })
    } catch (submitError) {
      setError(submitError.message || 'No se pudo solicitar la reparación.')
    } finally {
      setSaving(false)
    }
  }

  let confirmLabel = adding ? 'Sumar a la reparación' : 'Abrir reparación'
  if (saving) confirmLabel = 'Guardando…'

  return (
    <Modal
      open={open}
      title="Solicitar reparación"
      onClose={saving ? () => {} : onClose}
      actions={[
        { label: 'Cancelar', variant: 'secondary-outline', onClick: onClose, disabled: saving },
        {
          label: confirmLabel,
          variant: 'primary',
          onClick: handleConfirm,
          disabled: saving || openRepairs === null || !description.trim(),
        },
      ]}
    >
      <div className="space-y-md">
        <p className="font-body-md text-body-md text-on-surface-variant">{intro}</p>

        {openRepairs === null && <p className="font-body-sm text-body-sm text-on-surface-variant">Buscando reparaciones abiertas del equipo…</p>}

        {target && (
          <div className="rounded-lg border border-secondary/40 bg-secondary-fixed px-md py-sm space-y-xs">
            <p className="font-label-md text-label-md text-on-secondary-fixed">
              Este equipo ya tiene una reparación esperando presupuesto (abierta el {formatDate(target.created_at)}):
            </p>
            <p className="font-body-sm text-body-sm text-on-secondary-fixed whitespace-pre-wrap line-clamp-3">{target.description}</p>
            <p className="font-body-sm text-body-sm text-on-secondary-fixed">
              {adding ? 'Lo que escribas se suma a ese caso, con la fecha de hoy.' : 'Se abre un caso nuevo, aparte de ese.'}
            </p>
            <ChecklistItem
              label="Abrir una reparación nueva igual"
              description="Solo si es un trabajo aparte, que va en otro presupuesto."
              checked={newCase}
              onChange={setNewCase}
            />
          </div>
        )}

        {otherOpen && (
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Este equipo tiene una reparación en curso ({REPAIR_STATUS_LABELS[otherOpen.status]}). Esta se abre aparte, porque ese presupuesto ya
            se envió.
          </p>
        )}

        <TextAreaField
          label="Trabajo a realizar"
          value={description}
          onChange={setDescription}
          rows={4}
          placeholder="Describí la reparación que hace falta…"
        />
        {error && (
          <p role="alert" className="font-body-sm text-body-sm text-error">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
