-- ============================================================
-- 0040 · Un caso abierto por equipo mientras espera presupuesto
--
-- Hasta ahora cada "Reparacion Solicitada" abria un caso nuevo, aunque el
-- equipo ya tuviera uno abierto por la misma falla: al 27/11 habia 10 equipos
-- con 2 o 3 casos abiertos, casi todos la misma falla reportada otra vez en la
-- visita siguiente.
--
-- Regla nueva (pedido del 29/11/2026):
--   * Si el equipo tiene un caso en "Pendiente de Presupuesto", lo que se
--     reporta se suma a ese caso: se agrega al trabajo a realizar con la fecha
--     y queda en la bitacora como evento 'sumada', con la visita de la que vino.
--   * Si el caso ya tiene presupuesto enviado, esta aprobado o en ejecucion, se
--     abre uno nuevo: lo nuevo no esta en el presupuesto que ya se mando.
--   * p_new_case = true abre uno nuevo igual (para la excepcion).
--
-- Cambios:
--   * repair_events.visit_id y el tipo de evento 'sumada';
--   * repair_open_or_add: la logica compartida;
--   * request_visit_repair gana p_new_case (con default, asi el front viejo
--     que llama con dos argumentos sigue andando);
--   * request_equipment_repair: lo mismo desde el detalle del equipo, en una
--     sola transaccion (antes eran dos pasos desde el navegador).
--
-- Todas son security invoker: corren con los permisos de quien llama y la RLS
-- de repairs y repair_events (administrativo y supervisor) sigue aplicando.
-- Se puede volver a correr sin error.
-- ============================================================

alter table public.repair_events
  add column if not exists visit_id uuid references public.visits(id) on delete set null;

comment on column public.repair_events.visit_id is
  'Solo en los eventos ''sumada'': la visita cuyo reporte se sumo al caso. Null si se sumo desde el detalle del equipo.';

alter table public.repair_events drop constraint if exists repair_events_event_type_check;
alter table public.repair_events add constraint repair_events_event_type_check
  check (event_type in ('creada', 'estado', 'nota', 'datos', 'sumada'));

-- ============================================================
-- Abre el caso o lo suma al que espera presupuesto. Devuelve el id del caso y
-- si fue sumado. No toca la visita: eso lo hace request_visit_repair.
-- ============================================================
create or replace function public.repair_open_or_add(
  p_equipment_id uuid,
  p_visit_id uuid,
  p_description text,
  p_new_case boolean default false
)
returns table (repair_id uuid, added boolean)
language plpgsql
set search_path = public
as $$
declare
  v_description text := nullif(trim(p_description), '');
  v_repair_id uuid;
  v_date text := to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'DD/MM');
begin
  if public.current_staff_role() is null or public.current_staff_role() not in ('administrativo', 'supervisor') then
    raise exception 'Solo el supervisor o el administrativo pueden solicitar una reparación';
  end if;
  if v_description is null then
    raise exception 'Falta describir el trabajo a realizar';
  end if;

  if not coalesce(p_new_case, false) then
    -- El mas viejo, por si quedo mas de uno de antes de esta regla.
    select r.id into v_repair_id
    from public.repairs r
    where r.equipment_id = p_equipment_id
      and r.status = 'pendiente_presupuesto'
    order by r.created_at
    limit 1
    for update;
  end if;

  if v_repair_id is not null then
    update public.repairs
       set description = description || E'\n\n' || v_date || ': ' || v_description
     where id = v_repair_id;

    insert into public.repair_events (repair_id, event_type, notes, actor_id, visit_id)
    values (v_repair_id, 'sumada', v_description, auth.uid(), p_visit_id);

    return query select v_repair_id, true;
    return;
  end if;

  insert into public.repairs (visit_id, equipment_id, description, created_by)
  values (p_visit_id, p_equipment_id, v_description, auth.uid())
  returning id into v_repair_id;

  insert into public.repair_events (repair_id, event_type, to_status, notes, actor_id)
  values (v_repair_id, 'creada', 'pendiente_presupuesto', v_description, auth.uid());

  return query select v_repair_id, false;
end;
$$;

-- ============================================================
-- "Reparacion Solicitada" de la validacion. Igual que en 0024 (aprueba la
-- visita y deja el evento en su historial) salvo que el caso puede sumarse al
-- que ya espera presupuesto.
-- ============================================================
drop function if exists public.request_visit_repair(uuid, text);

create or replace function public.request_visit_repair(
  p_visit_id uuid,
  p_description text,
  p_new_case boolean default false
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_description text := nullif(trim(p_description), '');
  v_equipment_id uuid;
  v_repair_id uuid;
  v_added boolean;
begin
  if public.current_staff_role() is distinct from 'supervisor' then
    raise exception 'Solo el supervisor puede solicitar una reparación';
  end if;

  if v_description is null then
    raise exception 'Falta describir el trabajo a realizar';
  end if;

  -- Solo una visita que sigue pendiente de validacion: si otro supervisor ya
  -- la valido, no se pisa su decision.
  update public.visits
     set status = 'aprobada',
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         review_notes = v_description
   where id = p_visit_id
     and status = 'enviada'
  returning equipment_id into v_equipment_id;

  if v_equipment_id is null then
    raise exception 'La visita ya no está pendiente de validación';
  end if;

  select o.repair_id, o.added into v_repair_id, v_added
  from public.repair_open_or_add(v_equipment_id, p_visit_id, v_description, p_new_case) o;

  insert into public.visit_events (visit_id, event_type, actor_id, notes)
  values (
    p_visit_id,
    'reparacion_solicitada',
    auth.uid(),
    case when v_added then 'Sumada a la reparación abierta: ' || v_description else v_description end
  );

  return v_repair_id;
end;
$$;

-- ============================================================
-- "Reparacion Solicitada" desde el detalle del equipo (sin visita).
-- ============================================================
create or replace function public.request_equipment_repair(
  p_equipment_id uuid,
  p_description text,
  p_new_case boolean default false
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_repair_id uuid;
begin
  select o.repair_id into v_repair_id
  from public.repair_open_or_add(p_equipment_id, null, p_description, p_new_case) o;
  return v_repair_id;
end;
$$;

-- ============================================================
-- Permisos: solo usuarios logueados (el rol lo controla cada funcion). A anon
-- hay que sacarselo por nombre (ver 0026, seccion 6).
-- ============================================================
revoke execute on function public.repair_open_or_add(uuid, uuid, text, boolean) from public, anon;
revoke execute on function public.request_visit_repair(uuid, text, boolean) from public, anon;
revoke execute on function public.request_equipment_repair(uuid, text, boolean) from public, anon;
grant execute on function public.repair_open_or_add(uuid, uuid, text, boolean) to authenticated;
grant execute on function public.request_visit_repair(uuid, text, boolean) to authenticated;
grant execute on function public.request_equipment_repair(uuid, text, boolean) to authenticated;
