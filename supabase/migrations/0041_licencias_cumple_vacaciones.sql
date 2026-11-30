-- ============================================================
-- 0041 · Cumpleaños y vacaciones como dias pagos (29/11/2026)
--
-- Se suman a estudio y medico en timesheet_leave_days. Los cuatro pagan la
-- jornada de ese dia (paidLeaveMinutesFor en computeTimesheet.js, sin cambios).
--
-- Quien los marca:
--   * cumpleanos: igual que estudio y medico. El empleado (tecnico o
--     administrativo) solo el dia de hoy; el supervisor cualquier dia habil de
--     una semana abierta.
--   * vacaciones: el empleado carga y quita las suyas desde hoy en adelante (en
--     su pantalla ve "Confirma tus vacaciones con el supervisor"); un dia
--     pasado lo corrige el supervisor. El supervisor, cualquier dia habil de
--     una semana abierta, tambien futura.
--   * Sigue igual: el empleado no toca lo que marco el supervisor, y nadie toca
--     una semana cerrada.
--
-- Se puede volver a correr sin error.
-- ============================================================

alter table public.timesheet_leave_days drop constraint if exists timesheet_leave_days_kind_check;
alter table public.timesheet_leave_days add constraint timesheet_leave_days_kind_check
  check (kind in ('estudio', 'medico', 'cumpleanos', 'vacaciones'));

comment on table public.timesheet_leave_days is
  'Dia pago (estudio, medico, cumpleanos o vacaciones): paga la jornada de ese dia. Lo marca el empleado (hoy; vacaciones desde hoy) o el supervisor.';

create or replace function public.timesheet_leave_days_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_supervisor boolean := coalesce(public.current_staff_role() = 'supervisor', false);
  v_today date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_date date;
  v_old_date date;
  v_vacation boolean;
begin
  if tg_op = 'DELETE' then
    v_date := old.work_date;
  else
    v_date := new.work_date;
  end if;
  v_old_date := case when tg_op = 'INSERT' then v_date else old.work_date end;

  if exists (
    select 1 from public.timesheet_weeks
    where status = 'cerrada'
      and week_start in (date_trunc('week', v_date)::date, date_trunc('week', v_old_date)::date)
  ) then
    raise exception 'La semana ya está cerrada: pedile al supervisor que la reabra.';
  end if;

  if not v_supervisor then
    if tg_op <> 'INSERT' and old.marked_by_supervisor then
      raise exception 'Lo marcó el supervisor: pedile a él que lo cambie.';
    end if;

    -- Vacaciones: lo que se carga y lo que se reemplaza o quita tiene que ser
    -- vacaciones. Pasar un dia de vacaciones a estudio (o al reves) sigue la
    -- regla de "solo hoy".
    v_vacation := case tg_op
      when 'INSERT' then new.kind = 'vacaciones'
      when 'UPDATE' then new.kind = 'vacaciones' and old.kind = 'vacaciones'
      else old.kind = 'vacaciones'
    end;

    if v_vacation then
      if v_date < v_today or v_old_date < v_today then
        raise exception 'Las vacaciones se cargan desde hoy en adelante: para un día pasado, pedile al supervisor.';
      end if;
    elsif v_date <> v_today or v_old_date <> v_today then
      raise exception 'Solo se marca el día de hoy: pedile al supervisor que lo corrija.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  -- Quien, cuando y si fue el supervisor lo pone el servidor.
  new.marked_by_supervisor := v_supervisor;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
