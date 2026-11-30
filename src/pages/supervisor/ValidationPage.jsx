import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useVisitsPendingReview, useVisitParameters, usePreviousVisitParameters, useVisitEvents } from '../../hooks/useVisits'
import { approveVisit } from '../../api/visits'
import { requestVisitRepair } from '../../api/repairs'
import RepairRequestModal from '../../features/repairs/RepairRequestModal'
import { sendVisitResultsEmail } from '../../api/notifications'
import { logVisitEvent, sendSupervisorNote } from '../../api/visitEvents'
import { VISIT_STATUS, VISIT_EVENT_RESULTADOS_ENVIADOS } from '../../lib/constants'
import VisitReviewQueue from '../../features/visitReview/VisitReviewQueue'
import VisitDetailPanel from '../../features/visitReview/VisitDetailPanel'
import SupervisorNoteForm from '../../features/visitReview/SupervisorNoteForm'
import Button from '../../components/ui/Button'
import EmptyState from '../../components/ui/EmptyState'
import Spinner from '../../components/ui/Spinner'
import { SPLIT_COLUMN_CLASS } from '../../lib/layoutClasses'

export default function ValidationPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { data: visits, loading, reload } = useVisitsPendingReview()
  const [selectedId, setSelectedId] = useState(null)
  // La visita validada sale de la lista de "pendientes" al recargar; se
  // guarda una copia local para poder seguir mostrando su panel (el boton de
  // enviar resultados y las notas al tecnico) sin navegar a otra pantalla.
  const [approvedVisit, setApprovedVisit] = useState(null)
  // Caso que abrio (o al que se sumo) "Reparacion Solicitada" sobre la visita
  // que se esta viendo: { id, added }.
  const [openedRepair, setOpenedRepair] = useState(null)
  const [repairModalOpen, setRepairModalOpen] = useState(false)
  const detailRef = useRef(null)
  const [sendingEmail, setSendingEmail] = useState(false)
  const [emailMessage, setEmailMessage] = useState(null)

  const selectedVisit = approvedVisit ?? visits?.find((visit) => visit.id === selectedId) ?? null
  const { data: parameters } = useVisitParameters(selectedId)
  const { data: previousParameters } = usePreviousVisitParameters(selectedVisit)
  const { data: events, reload: reloadEvents } = useVisitEvents(selectedId)
  const resultsSentCount = (events ?? []).filter((event) => event.event_type === VISIT_EVENT_RESULTADOS_ENVIADOS).length

  function handleSelectVisit(id) {
    setApprovedVisit(null)
    setOpenedRepair(null)
    setEmailMessage(null)
    setSelectedId(id)
    // En columnas (desde lg), la visita nueva se ve desde arriba.
    if (detailRef.current) detailRef.current.scrollTop = 0
  }

  async function handleApprove() {
    await approveVisit(selectedVisit.id, profile.id, null)
    setApprovedVisit({ ...selectedVisit, status: VISIT_STATUS.APROBADA })
    reload()
  }

  // Despues de "Reparacion Solicitada": la visita queda aprobada y el caso
  // abierto (o el que ya esperaba presupuesto) queda a mano.
  function handleRepairDone(result) {
    setOpenedRepair(result)
    setApprovedVisit({ ...selectedVisit, status: VISIT_STATUS.APROBADA })
    setRepairModalOpen(false)
    reload()
    reloadEvents()
  }

  async function handleSendNote(text) {
    await sendSupervisorNote(selectedVisit.id, profile.id, text)
    reloadEvents()
  }

  async function handleSendResults() {
    setSendingEmail(true)
    setEmailMessage(null)
    try {
      const result = await sendVisitResultsEmail(selectedVisit.id)
      setEmailMessage({ error: false, text: `Resultados enviados a ${result.sentTo.join(', ')}.` })
      await logVisitEvent(selectedVisit.id, VISIT_EVENT_RESULTADOS_ENVIADOS, profile.id)
      reloadEvents()
    } catch (error) {
      setEmailMessage({ error: true, text: error.message || 'No se pudieron enviar los resultados.' })
    } finally {
      setSendingEmail(false)
    }
  }

  if (loading) return <Spinner label="Cargando visitas…" />

  return (
    <div>
      <h1 className="font-headline-lg text-headline-lg text-on-surface mb-xs">Validación de Supervisor</h1>
      <p className="font-body-md text-body-md text-on-surface-variant mb-lg">
        Revisá cada visita enviada: aprobala o, si el equipo necesita una reparación, abrí el caso en Reparaciones.
        Para indicarle algo al técnico, dejale una nota debajo del historial.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-12 lg:items-start gap-md">
        <div className={`lg:col-span-4 flex flex-col gap-md ${SPLIT_COLUMN_CLASS}`}>
          <VisitReviewQueue visits={visits ?? []} selectedId={selectedId} onSelect={handleSelectVisit} />
        </div>
        <div ref={detailRef} className={`lg:col-span-8 ${SPLIT_COLUMN_CLASS}`}>
          {selectedVisit ? (
            <VisitDetailPanel
              visit={selectedVisit}
              parameters={parameters ?? []}
              previousParameters={previousParameters ?? []}
              events={events ?? []}
              showEquipmentSheet
              showNoteReads
              previousNotes={selectedVisit.previous_supervisor_notes}
              historyFooter={<SupervisorNoteForm key={selectedVisit.id} onSend={handleSendNote} />}
              actions={
                <>
                  {openedRepair && (
                    <div className="w-full flex flex-wrap items-center justify-between gap-sm">
                      <p role="status" className="font-body-sm text-body-sm text-tertiary-fixed-dim">
                        {openedRepair.added
                          ? 'La visita quedó aprobada y se sumó a la reparación abierta del equipo.'
                          : 'La visita quedó aprobada y se abrió la reparación.'}
                      </p>
                      <Button
                        variant="secondary-outline"
                        icon="build"
                        onClick={() => navigate(`/supervisor/reparaciones?reparacion=${openedRepair.id}`)}
                      >
                        Ver Reparación
                      </Button>
                    </div>
                  )}
                  {emailMessage && (
                    <p role="alert" className={`w-full font-body-sm text-body-sm ${emailMessage.error ? 'text-error' : 'text-tertiary-fixed-dim'}`}>
                      {emailMessage.text}
                    </p>
                  )}
                  {approvedVisit ? (
                    <Button variant="secondary-outline" icon="mail" disabled={sendingEmail} onClick={handleSendResults}>
                      {sendingEmail ? 'Enviando…' : `Enviar Resultados por Mail${resultsSentCount > 0 ? ` (${resultsSentCount})` : ''}`}
                    </Button>
                  ) : (
                    <>
                      <Button variant="secondary-outline" icon="build" onClick={() => setRepairModalOpen(true)}>
                        Reparación Solicitada
                      </Button>
                      <Button variant="primary" icon="check" onClick={handleApprove}>
                        Aprobar
                      </Button>
                    </>
                  )}
                </>
              }
            />
          ) : (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-lg">
              <EmptyState icon="fact_check" title="Seleccioná una visita" description="Elegí una visita de la lista para ver su detalle." />
            </div>
          )}
        </div>
      </div>

      {selectedVisit && (
        <RepairRequestModal
          open={repairModalOpen}
          equipmentId={selectedVisit.equipment_id}
          // El punto de partida del trabajo a realizar es la falla que
          // describio el tecnico, si la reporto.
          initialDescription={selectedVisit.fault_description ?? ''}
          intro="La visita queda aprobada y el pedido va a Reparaciones, para seguir el presupuesto con el cliente."
          onClose={() => setRepairModalOpen(false)}
          onSubmit={(description, options) => requestVisitRepair(selectedVisit.id, description, options)}
          onDone={handleRepairDone}
        />
      )}
    </div>
  )
}
