# FICHAJE.md

Módulo de fichaje de empleados (control horario mixto: reloj biométrico + app).
Complementa a CLAUDE.md: todas sus reglas de estilo, código y stack siguen vigentes.

---

## Objetivo

- Registrar la entrada y la salida de todo el personal de Ingeniería Sol.
- Sistema **mixto**:
    - **Reloj biométrico (huella)** instalado en la fábrica.
    - **Fichaje desde la app** (celular) para los técnicos que empiezan o terminan la jornada en la calle.
- El supervisor corrige lo que haga falta y cierra la semana.
- Resultado final: **reporte semanal** por empleado con horas normales, horas extras al 50% y horas extras al 100%.

## Situaciones reales que el sistema debe resolver

1. El técnico ficha la entrada con huella en la fábrica y la salida desde la app en la calle, sin volver a la fábrica.
2. El técnico empieza en la calle (entrada por app) y termina en la fábrica (salida con huella).
3. El técnico empieza y termina en la calle (entrada y salida por app).
4. Los empleados de fábrica solo usan el reloj biométrico.
5. Alguien se olvida de fichar: el supervisor lo corrige a mano.

---

## Roles

| Rol | Qué hace en este módulo |
|---|---|
| **Supervisor** | Único responsable del módulo. Da de alta y elimina empleados, importa el archivo del reloj, corrige fichajes, marca los feriados, ve el reporte, lo exporta, cierra o reabre semanas y define a quién le llega el reporte por mail. |
| **Técnico** | Ficha entrada y salida desde la app (con ubicación). Ve sus propios fichajes y sus horas calculadas, **solo lectura**. |
| **Administrativo** | **Ficha igual que el técnico** (cambió el 4/10/2026; antes no participaba): misma pantalla, ve lo suyo y no edita nada. |
| **Empleado de fábrica** | **No tiene usuario en la app.** Existe solo como legajo para el reloj y el reporte. |

> Excepción aprobada a CLAUDE.md ("todos deben tener su usuario y contraseña"): los empleados de fábrica son legajos sin usuario.

**Alcance del reporte:** todo el personal que fiche. Incluye técnicos, administrativos, empleados de fábrica y también supervisores si fichan en el reloj. Concretamente entran:
- los legajos activos con N° en el reloj;
- los técnicos y los administrativos (fichan por la app);
- cualquiera que tenga fichajes en la semana;
- los legajos activos con horas fijas, aunque no fichen.

Así, un supervisor que no ficha no aparece con el feriado pago como única hora. La regla vive en `src/features/timesheet/reportEmployees.js`, que comparten la pantalla y el cierre automático: el mail y la app no pueden dar números distintos.

**Orden (pedido del 21/10/2026).** El mail, el Excel (las dos hojas) y la pantalla "Reporte" siguen el orden de liquidación del contador (`Desing/ordenLiquidacion.jpeg`), guardado en `employees.report_position`.
- Quien no tiene lugar va al final, por nombre.
- La grilla "Semana" sigue por nombre.
- El lugar se carga por base de datos: no hay pantalla para cambiarlo.

**Horas fijas (pedidos del 21/10/2026 y del 24/10/2026).** Lautaro Dellolio no ficha y cobra 25 h por semana; está cargado en su legajo de técnico (`employees.fixed_weekly_minutes`).
- Su horario es simbólico: de lunes a viernes desde las 08:00, con la quinta parte de las horas fijas por día (25 h = de 8 a 13).
- **Horas de más:** si un día de lunes a viernes trabaja de más, las carga él mismo desde su pantalla "Fichaje" (`timesheet_extra_hours`, 0033).
    - De a media hora, hasta 10 h.
    - Se suman a ese día y le corren la salida: con 2 h, de 8 a 15.
    - Van como **normales**, no al 50% ni al 100%.
    - Nadie más las carga: el supervisor solo las ve.
    - Con la semana cerrada no se cambian, y un día que todavía no pasó no se carga.
- En el reporte sale en su lugar, con todo como normales. No cuentan sus fichajes ni el almuerzo.
- **Feriado (pedido del 07/11/2026):** un feriado de lunes a viernes le paga sus horas fijas del día (5 h) como **"Feriado pago"**, y se ve por adelantado como el de los demás. La semana sigue dando 25 h. Las horas de más de ese día también van como normales.
- En "Detalle por día" lleva sus 5 días con entrada y salida, como cualquiera.
- Su pantalla "Fichaje" no tiene los botones de entrada y salida: muestra su semana como sale en el reporte, con la carga de horas de más de cada día.

---

## Lector biométrico

### Equipo elegido
El cliente confirmó **un reloj con WiFi integrado**, para no depender de que alguien pase el pendrive todas las semanas.
Modelo elegido: **ZKTeco F22** (3.000 huellas, 30.000 eventos, pantalla táctil de 2,4", WiFi de fábrica más TCP/IP y RS485 por si el WiFi no llega a la puerta).
Su ficha declara compatibilidad con *BioTime PRO (requiere ADMS)*: **ADMS es el protocolo de esta integración**, así que el equipo sirve.
La variante **MF** (tarjetas Mifare) y la **ID** (tarjetas EM) son la misma máquina con distinto lector de tarjetas: para el fichaje por huella da igual.

Dos detalles prácticos del F22:
- **La fuente de 12V 3A no viene incluida.** Hay que comprarla aparte.
- **No trae batería de respaldo.** Sin luz no ficha; los fichajes de ese rato se corrigen a mano (el técnico igual puede fichar por la app). Si la fábrica tiene UPS, conviene colgarlo de ahí.

Requisitos, por si hay que cambiar de modelo:
- **Protocolo push / ADMS** con **dirección y puerto editables** (en el menú aparece como "Servidor en la nube" o "ADMS"). Es el requisito crítico: que el equipo tenga WiFi no alcanza. Los modelos chicos tipo **ZKTeco M1 funcionan solo contra BioTime Cloud**, la nube de la marca, y no se pueden apuntar a nuestro servidor: no sirven para este proyecto.
- **Exportación de registros a pendrive USB** (TXT/DAT/CSV), que es el respaldo cuando el equipo se queda sin red.
- Capacidad de huellas y registros holgada, batería de respaldo y reloj interno.
- ⚠️ **Preguntar por la versión de firmware y si el ADMS soporta HTTPS** antes de comprar (ver "Si el reloj no habla HTTPS").

### Integración de respaldo: importación de archivo
- El supervisor descarga el archivo del reloj (USB) y lo sube en la app.
- Sin hardware ni programas extra, sin dependencias nuevas.
- Los fichajes del reloj aparecen en la app **cuando se importan** (no en tiempo real).
- Se arranca **ya** con dos formatos:
    1. **CSV genérico**, con fila de encabezado `legajo,fecha,hora`:
        - separador `,` o `;`;
        - fecha `AAAA-MM-DD` o `DD/MM/AAAA`;
        - hora `HH:MM` o `HH:MM:SS`.
    2. **Archivo típico de ZKTeco** (`attlog`, texto separado por tabulaciones):
        - columna 1: N° de usuario en el reloj;
        - columna 2: `AAAA-MM-DD HH:MM:SS`;
        - el resto de las columnas se ignora.
- ⚠️ El formato ZKTeco se **valida y ajusta con un archivo real** cuando llegue el equipo. El parser debe quedar aislado en un solo archivo para que ese ajuste sea trivial.

---

## Integración directa con el reloj (WiFi)

El reloj manda cada fichaje **apenas ocurre**, sin que nadie pase el pendrive. Usa el protocolo **push (ADMS)** de ZKTeco: el equipo sale a buscar al servidor por su cuenta, así que **no hace falta IP fija en la fábrica ni abrir puertos** en su router.

### Cómo se conecta
- En el reloj: **Menú → Comunicación → Servidor en la nube (ADMS)**. Dirección `ingenieria-sol.vercel.app`, puerto `443`, conexión segura activada.
- Se carga **solo el dominio**: el equipo arma `/iclock/...` por su cuenta. Por eso el endpoint no puede vivir en una subruta, y las Edge Functions de Supabase (`/functions/v1/...`) no sirven para esto.
- Lo atiende `api/iclock.js` (función del deploy de Vercel del mismo repo), con la traducción del protocolo aislada en `api/_reloj/protocolo.js`. Sin dependencias nuevas.
- Variables de entorno en Vercel: `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. Sin prefijo `VITE_`, así no terminan en el paquete del navegador.
- El endpoint no decide nada del negocio: llama a `ingest_clock_punches`, que valida, guarda y cuenta en una sola transacción.

### Lo que habla el equipo (verificado con un F22/ID real)

Puesto en marcha el 3/10/2026 contra el equipo `CQZ7232760113` (`FirmVer 8.0.4.3-20220708`, `PushVersion 2.0.33S`, `DeviceType=acc`). Dos cosas no coincidían con el protocolo genérico y hay que tenerlas presentes al sumar otro reloj:

- **El alta es obligatoria y va antes que todo.** El equipo saluda y acto seguido hace `POST /iclock/registry` con su ficha técnica completa. Espera que el servidor le conteste `RegistryCode=<algo>`. Si recibe cualquier otra cosa (un `OK`, por ejemplo) **se queda sin registrar, repite el ciclo cada 15 s y no manda un solo fichaje**. En la pantalla se ve como un ✗ rojo sobre el ícono del servidor.
- **Los equipos de control de acceso no mandan `ATTLOG`, mandan `RTLOG`**, con otro formato: pares `clave=valor` separados por tabulaciones, un evento por línea, apenas ocurre.

```
time=2026-10-03 14:10:32	pin=9999	cardno=0	event=3	verifytype=1	index=10	...
```

En el mismo flujo vienen mezcladas líneas de estado de la puerta (`time=…	sensor=01	relay=00	door=01`), que no tienen `pin`.

**Qué cuenta como fichaje:** toda línea con hora válida y un `pin` distinto de 0. No se filtra por el código de `event` a propósito. En las pruebas el único código de verificación correcta fue el `3` (con huella, clave y tarjeta), y las tarjetas no reconocidas llegaron como `event=27` con `pin=0`. Pero la tabla de códigos de ZKTeco cambia entre modelos y firmwares, y descartar por un código desconocido perdería fichajes reales; en cambio, todo lo que no identifica a una persona ya viene con `pin=0` o sin `pin`, así que queda afuera solo.

**Método de identificación (desde 0039):** cada línea trae `verifytype`, con qué se identificó la persona. Se guarda el código tal cual en `time_punches.verify_type` (y en `clock_pending_punches`, que lo pasa al reclamar). La traducción vive en `CLOCK_VERIFY_TYPE` (`src/lib/constants.js`): según la tabla de ZKTeco, 1 huella, 3 clave, 4 tarjeta. **Sin confirmar en este equipo**: hay que hacer un fichaje de prueba con cada método y corregir la tabla si el número es otro. Todo lo que no sea huella se marca en rojo, porque con clave o tarjeta se puede fichar por otro. Los fichajes anteriores no tienen el dato.

Las tablas `options`, `rtstate`, `tabledata`, `operlog`, `attphoto` y `biodata` son sincronización del equipo (su configuración, su lista de usuarios, el estado de la puerta): se contestan OK y no se anotan, porque llegan todo el tiempo. Una tabla que no esté en esa lista **sí** se anota con su contenido: es la única forma de enterarse de que un modelo nuevo habla distinto.

### Reglas de la integración
- **Solo se contesta "OK" cuando el fichaje quedó guardado.** Si algo falla, se contesta error: el reloj conserva los registros y reintenta. Contestar bien sin haber guardado los borra del equipo.
- **Un reloj no dado de alta no recibe configuración ni se le aceptan fichajes.** El alta es por número de serie, desde la pestaña Reloj. Hasta entonces el equipo guarda todo y lo manda cuando se lo habilita.
- La hora la pone el reloj (el fichaje ocurrió ahí, no en el servidor) y se interpreta en hora argentina.
- **El desfasaje de hora se mide y se avisa, pero no se corrige solo.** Un comando de hora mal armado correría todos los fichajes; el aviso aparece a partir de 2 minutos de diferencia y se corrige en el equipo.
- **Nada se descarta.** Lo que todavía no se puede guardar queda en `clock_pending_punches` con el motivo:
    - `sin_legajo`: ese N° de reloj no está cargado en ningún legajo. Entra solo en cuanto se carga (trigger sobre `employees`).
    - `semana_cerrada`: entra al reabrir la semana y tocar **Reprocesar**.
- Los repetidos se descartan solos por la unicidad `(employee_id, punched_at, source)`, la misma que ya protegía la importación. Que un fichaje llegue por WiFi y después en un archivo es inofensivo.

### Si el reloj no habla HTTPS
Los firmwares viejos de ZKTeco empujan por HTTP plano, y ni Vercel ni Supabase aceptan HTTP. En ese caso el mismo `protocolo.js` corre en una máquina dentro de la fábrica (una Raspberry o una PC siempre encendida) que atiende en HTTP y reenvía. El traductor del protocolo es puro justamente para eso: no sabe dónde corre.

### Seguridad
- El endpoint está abierto en internet y lo único que identifica al equipo es su número de serie, que viaja en la URL.
- Mitigaciones: lista blanca de series (`clock_devices`), poder desactivar un equipo, y diario de contactos y rechazos (`clock_device_events`, que se poda solo a los 30 días).
- `ingest_clock_punches`, `touch_clock_device` y `claim_pending_punches` son `security definer` y **solo las puede llamar el servidor** con la clave de servicio.
    - **Corregido el 5/10/2026 (0026):** la 0025 las había revocado de `public`, pero Supabase le da permiso de ejecución **directo** a `anon` y `authenticated` sobre cada función nueva. Hasta ese día, cualquiera con la clave pública de la app podía llamarlas, `anon` incluido. Regla para toda función nueva solo de servidor: `revoke execute ... from public, anon, authenticated`.
- Lo peor que puede hacer alguien que adivine una serie es inyectar fichajes, que el supervisor ve y anula. No hay lectura de datos.

### Casos de aceptación de la integración
Verificados contra un Postgres local (22 casos) y simulando al equipo contra el endpoint (16 casos):

1. Serie desconocida: no entra nada, queda el rechazo anotado y el reloj no recibe configuración.
2. Lote con un fichaje nuevo, uno repetido y uno de un N° sin legajo: entra uno, el repetido se descarta y el tercero queda en espera.
3. Reenviar el mismo lote no duplica nada.
4. Al cargar el N° en un legajo, lo que estaba en espera entra solo.
5. Fichaje de una semana cerrada: queda en espera; al reabrir y reprocesar, entra.
6. Filas ilegibles: se cuentan aparte y no rompen el lote.
7. Filas separadas por espacios en vez de tabulaciones: se leen igual.
8. Reloj adelantado 10 minutos: queda anotado el desfasaje.
9. Reloj desactivado: no se le aceptan fichajes.
10. Un usuario logueado no puede llamar a las funciones del endpoint.
11. Si la base falla, se contesta error y nunca "OK".

---

## Fichaje desde la app (técnico y administrativo)

- Pantalla **"Fichaje"** en la navegación del técnico (`/tecnico/fichaje`) y del administrativo (`/admin/fichaje`), ícono `fingerprint`. Es la misma pantalla: los dos fichan, ven lo suyo y no editan nada. El administrativo tiene además la barra de sincronización, para que sus fichajes hechos sin conexión suban al volver la red.
- Dos botones grandes: **"Registrar entrada"** y **"Registrar salida"**. El técnico elige el tipo de forma **explícita**: la app no puede deducirlo, porque la entrada por huella todavía no está importada cuando el técnico ficha la salida en la calle.
- Al tocar un botón se abre una confirmación con el estilo de la app (nunca `alert`) que muestra:
    - el tipo;
    - la hora;
    - el estado de la ubicación.

  Si el último fichaje por app del técnico es del mismo tipo y tiene menos de 10 minutos, se muestra un aviso de posible duplicado.
- El botón queda deshabilitado mientras se guarda, para evitar el doble toque.
- Debajo de los dos botones, el check **"Hoy frené a almorzar (se descuenta 1 h)"**: tildado cada día, viaja con la salida y se bloquea una vez registrada (ver "Almuerzo" en las reglas). La confirmación de la salida repite lo que se marcó.
- Texto de ayuda visible: *"Los fichajes del reloj de fábrica aparecen cuando el supervisor importa el archivo."*

### Ubicación: privada, solo la distancia
- Se usa `navigator.geolocation.getCurrentPosition` (API nativa): alta precisión, timeout de 15 s.
- **La ubicación de la persona no se guarda** (pedido del 5/10/2026). El celular la manda con el fichaje, y un trigger de la base (`time_punches_location_privacy`, migración 0026):
    - calcula a cuántos metros de la fábrica estaba (haversine) y lo guarda en `distance_to_factory_m`;
    - **borra latitud y longitud** antes de guardar.

  Lo que no se guarda no se puede ver ni filtrar, ni siquiera con herramientas técnicas. Se conserva la precisión del GPS, que no revela el lugar.
- **Si no se obtiene la ubicación** (permiso negado, GPS apagado, timeout):
    - el fichaje **se guarda igual**, marcado `sin_ubicacion` con el motivo (`permiso_denegado`, `no_disponible` o `tiempo_agotado`);
    - queda resaltado para que el supervisor lo revise.
- El supervisor ve **"A 3,2 km de la fábrica"** (o la etiqueta roja si está fuera de rango). No hay mapa ni coordenadas.
- **Rango de la fábrica:**
    - la distancia se calcula **al fichar**, con la ubicación de la fábrica cargada en ese momento. Si después se cambia la ubicación de la fábrica, los fichajes anteriores conservan su distancia: sin coordenadas, no hay con qué recalcular;
    - fichajes hechos mientras la fábrica no tenía ubicación cargada quedan sin distancia ("Ubicación registrada, sin distancia");
    - el radio sí se aplica al mostrar: cambiarlo cambia qué queda "fuera de rango";
    - la leyenda "Fichado fuera de rango" la ve **solo el supervisor**. El técnico no la ve, ni al confirmar ni en su lista;
    - no aplica a los fichajes del reloj ni a los manuales, que no tienen ubicación.

### Sin conexión
- El fichaje funciona offline, igual que el formulario de visita.
- Se guarda en IndexedDB con la **hora y la ubicación del momento** y se sube al reconectar. La ubicación queda en el celular solo hasta subir: al llegar a la base se convierte en distancia y se descarta, como cualquier otro fichaje.
- Queda marcado **"registrado sin conexión"** (`recorded_offline = true`).
- Con conexión, la hora la pone **el servidor** (`now()`), no el celular, para que no se pueda manipular.
- Cada fichaje lleva un `id` generado en el cliente (`crypto.randomUUID()`), así los reintentos de sincronización nunca lo duplican.

### Consulta propia (solo lectura)
- Debajo de los botones, el técnico ve **sus fichajes de la semana** (reloj, app y correcciones del supervisor) y **sus horas calculadas** con el mismo motor que el reporte.
- No puede editar ni anular nada. Si se equivocó, avisa al supervisor.

---

## Reglas de cálculo de horas

Reglas vigentes desde el 14/10/2026: reemplazaron a las anteriores, que eran 9 h por día y lo que pasara de 9 h ese día iba al 50%.

Configuración **igual para todos**. Las reglas viven como constantes en `src/lib/constants.js` (`TIMESHEET_RULES`), sin pantalla de configuración:

| Regla | Valor |
|---|---|
| Jornada | Lunes a jueves de 8 a 18 h (9 h netas) y viernes de 8 a 17 h (8 h netas): **44 h por semana**. El sábado no es laborable. |
| Pago por tiempo trabajado | Se paga desde el fichaje de entrada hasta el de salida. Llegar tarde está permitido y se cobra desde ese momento (ej.: entra 08:20, cobra desde las 08:20). No hay tolerancias ni penalizaciones. |
| Entrada antes de las 08:00 | Siempre se guarda la hora real del fichaje. En un día hábil (lunes a viernes que no sea feriado), una entrada **entre las 07:20 y las 08:00 cuenta desde las 08:00** (ej.: entra 07:40, cobra desde las 08:00). Una entrada **hasta las 07:19 cuenta desde la hora real**; antes de las 05:00 es una urgencia de madrugada y esos minutos van al 100%. El sábado, el domingo y el feriado no tienen horario: cuentan desde que se ficha. (Cambiado el 21/10/2026: antes la ventana arrancaba a las 06:00.) |
| Horas al 50% | **Por semana**: lo que pasa de **44 h** en la semana. Para las 44 h cuentan las horas diurnas de lunes a viernes (05 a 20), las del sábado de 05 a 13 y las horas que paga un feriado. Esas horas se ubican en los **días en que se trabajó más que la jornada** (por entrar antes, salir después, no almorzar, o el sábado). (Cambiado el 07/11/2026: antes aparecían en el día en que la semana superaba las 44 h.) |
| Horas al 100% | Siempre, sin importar las 44 h: la **noche (20 a 05)** de cualquier día, el **sábado desde las 13**, el **domingo** y lo trabajado en un **feriado**. (Cambiado el 23/10/2026 y el 24/10/2026: antes la noche iba de 22 a 06.) |
| Feriado de lunes a viernes | Se paga **siempre la jornada de ese día**: 9 h de lunes a jueves y 8 h el viernes, se trabaje o no. Esas horas son normales y **cuentan para las 44 h**, así que una semana con un feriado que nadie trabajó se cobra como cualquier semana normal. Si además se trabaja, esas horas se pagan aparte, al **100%** y sin descuento de almuerzo. |
| Feriado en sábado o domingo | Sin trabajar no suma horas. Si se trabaja, todo al **100%**. |
| Día pago: estudio, médico, cumpleaños o vacaciones | En un día hábil paga **la jornada de ese día** (9 h, el viernes 8 h) como horas normales que **cuentan para las 44 h**. Si además se trabajó, se completa hasta la jornada, no se suma de más. El feriado tiene prioridad. Lo marca el supervisor en el detalle del día, en cualquier día hábil de una semana abierta. El empleado que ficha en la app marca estudio, médico o cumpleaños solo el día de hoy, y carga sus **vacaciones por rango desde hoy en adelante** (ve "Confirmá tus vacaciones con el supervisor"). El supervisor las ve como cargadas por el empleado y las puede corregir, y también carga vacaciones por rango con el botón **Vacaciones** (`timesheet_leave_days`, migraciones 0036 y 0041). |
| Almuerzo | **60 min** en cada día hábil (lunes a viernes que no sea feriado) con horas trabajadas, **salvo que ese día no se haya almorzado** (ver "Almuerzo" abajo). Se descuenta solo de las horas diurnas, nunca de las que van al 100%, así un turno que pasa la medianoche no pierde dos almuerzos. Nunca deja un día en negativo. |
| Pausa fichada | Si el almuerzo se fichó (una salida y una nueva entrada **dentro de la jornada**: de 08 a 18, el viernes hasta las 17), el descuento es `máx(0, 60 − minutos de pausa fichada)`. **Nunca se descuenta dos veces.** Un corte que termina después del fin de la jornada o que empieza antes de las 08 no es el almuerzo: si alguien termina a las 18 y vuelve a las 20 por una urgencia, la jornada lleva su descuento (si almorzó) y lo de la vuelta suma aparte (decidido el 14/10/2026). |
| Redondeo | **Ninguno**: minutos exactos. |
| Semana | **Lunes a domingo.** Reutilizar `startOfWeek` de `src/lib/dateUtils.js`, que ya arranca el lunes. |
| Zona horaria | `America/Argentina/Buenos_Aires`, vía `Intl.DateTimeFormat` (nativo). Días, horas y los cortes de las 05:00, 13:00 y 20:00 se calculan en esa zona, nunca en la zona del navegador. |

### Almuerzo: si ese día se almorzó
Si nadie dice nada, **se almorzó** y se descuenta (el 95% de los días). Se apela a la honestidad de cada uno:
- **El empleado** (técnico o administrativo) tiene, debajo de los botones de la pantalla "Fichaje", el check **"Hoy frené a almorzar (se descuenta 1 h)"**.
    - Arranca tildado cada día.
    - Viaja con la salida (`time_punches.lunch_taken`), así funciona igual sin conexión.
    - Vale para el día en que empezó el tramo que cierra esa salida: un turno de 20:00 a 02:00 es del lunes. Si hay varias salidas en la jornada, vale la primera que trae el dato.
    - Una vez registrada la salida, el check queda bloqueado con lo que se marcó.
- **El supervisor** lo marca desde el detalle del día (`timesheet_lunch_overrides`) y **gana** a lo que dijo el empleado. Así se resuelve a los de fábrica, que fichan solo con el reloj y no ven el check.
- Corregir la hora de una salida conserva lo que el empleado declaró.

### Algoritmo por empleado
1. Tomar los fichajes **no anulados**, ordenados por fecha y hora.
2. **Rebote del reloj:** un fichaje del reloj a menos de 2 minutos del anterior del mismo empleado se ignora (doble apoyo del dedo).
3. **Tipo de cada fichaje:**
    - Los fichajes de app y manuales traen tipo explícito.
    - Los del reloj se infieren por alternancia: si el empleado está "afuera" es entrada, si está "adentro" es salida.
4. **Armar tramos** (entrada → salida). Varias entradas y salidas por día están permitidas y se suman.
5. **Inconsistencias:** el día queda **"fichaje incompleto"** y **no suma horas** (ni ocupa lugar en las 44 h) hasta que el supervisor lo corrija. Son inconsistencias:
    - una entrada sin salida;
    - una salida sin entrada;
    - dos entradas explícitas seguidas;
    - un tramo de más de 16 h.
6. **Cruce de medianoche:** el tramo se parte a las 00:00 y cada parte se clasifica según su propio día.
7. **Por cada día:** calcular los minutos trabajados y la pausa del almuerzo fichada (solo los cortes que caen enteros dentro de la jornada), aplicar el almuerzo si corresponde y separar las horas que cuentan para las 44 h (diurnas) de las que van directo al 100%.
8. **Por semana:** las horas que paga un feriado ocupan su lugar en el cupo de 44 h. Lo que la semana pasa del cupo va al 50%, y se ubica en los días en que se trabajó más que la jornada (9 h, el viernes 8 h; el sábado no tiene jornada), de lunes a domingo hasta cubrirlo. El resto de las diurnas llena el cupo de lunes a domingo. La cantidad al 50% de la semana es la misma que antes del 07/11/2026; solo cambió el día en que aparece.
9. **Totales:** sumar por empleado las horas normales, al 50%, al 100%, el total y la cantidad de días incompletos.

El motor va en funciones **puras**, sin React ni Supabase (`src/features/timesheet/computeTimesheet.js`), y se usa igual en:
- el reporte del supervisor;
- la vista del técnico y del administrativo;
- la foto que se guarda al cerrar la semana (también la del cierre automático, que corre el mismo motor en la Edge Function).

### Casos de aceptación (el motor debe dar exactamente esto)

Semana del lunes 12/10 al domingo 18/10/2026. "Con almuerzo" es lo que pasa si nadie marca nada.

| # | Situación | Resultado |
|---|---|---|
| 1 | Lun a jue 08:00 a 18:00 y vie 08:00 a 17:00 | **44:00 normales**, sin extras |
| 2 | Igual, pero el martes hasta las 20:00 | **44:00 normales + 2:00 al 50%**. El 50% aparece el martes (9:00 normales + 2:00 al 50%); el viernes, 8:00 normales |
| 3 | Mar 08:00 a 23:00 | 08 a 20 menos el almuerzo: **11:00 normales**. 20 a 23: **3:00 al 100%** |
| 4 | Lun 18:00 a mar 02:00 | Lun: 18 a 20 menos el almuerzo, **1:00 normal**, y 20 a 24 **4:00 al 100%**. Mar: **2:00 al 100%**, sin descuento. Si la salida dice "sin almuerzo", el lunes queda en **2:00 normales** |
| 5 | Sáb 08:00 a 15:00 | 08 a 13 **5:00** para las 44 h + 13 a 15 **2:00 al 100%** |
| 6 | Sáb 04:00 a 10:00 | 04 a 05 **1:00 al 100%** + 05 a 10 **5:00** para las 44 h |
| 7 | Dom 09:00 a 12:00 | **3:00 al 100%** |
| 8 | Mié feriado sin trabajar, el resto de la semana en horario | 35:00 trabajadas + 9:00 del feriado = **44:00 normales** |
| 9 | Mié feriado sin trabajar, el resto 10 h netas por día | **44:00 normales** (9:00 del feriado + 35:00) **+ 5:00 al 50%** |
| 10 | Mié feriado trabajado 08:00 a 18:00 | **9:00 normales** (feriado pago) **+ 10:00 al 100%** (sin descuento) |
| 11 | Vie feriado sin trabajar | **8:00 normales** |
| 12 | Sáb feriado | Sin trabajar: **0:00**. Trabajado de 10:00 a 15:00: **5:00 al 100%** |
| 13 | Mar 08:00 a 18:00, salida con "sin almuerzo" | **10:00** sin descuento. Si una segunda salida de esa jornada dice otra cosa, vale la primera |
| 14 | Mar 08:00 a 18:00 por reloj, el supervisor marca "no almorzó" | **10:00**. Si el empleado dijo "sin almuerzo" y el supervisor "almorzó": **9:00** (gana el supervisor) |
| 15 | Mar 08:00 a 12:30 y 13:00 a 18:00 (pausa fichada de 30 min) | Con almuerzo se descuentan 30 min más: **9:00**. Sin almuerzo: **9:30** |
| 15b | Mar 08:00 a 18:00 y vuelve de 19:00 a 23:00 por una urgencia | El corte de 18 a 19 no es el almuerzo: se descuenta 1 h. **10:00** para las 44 h y **3:00 al 100%** |
| 15c | Lun 22:00 a Mar 05:00 y Mar 08:00 a 18:00 | Martes: **5:00 al 100%** y **9:00** para las 44 h (el hueco de 05 a 08 no es el almuerzo) |
| 16 | El supervisor corrige la hora de una salida "sin almuerzo" | El fichaje que la reemplaza conserva "sin almuerzo" |
| 17 | Lunes incompleto y el resto de la semana 08:00 a 20:00 | El lunes no suma ni ocupa lugar en las 44 h: **44:00 normales**, sin extras |
| 17b | Mar 07:40 a 18:00 | Cuenta desde las 08:00: **9:00 normales**. Los 20 min se ven en el detalle del día como no contados |
| 17c | Mar 04:30 a 14:00 (urgencia de madrugada) | 04:30 a 05:00 **0:30 al 100%** + 05:00 a 14:00 menos el almuerzo **8:00 normales** |
| 17d | Sáb 07:00 a 12:00 / feriado 07:00 a 12:00 | Cuentan desde las 07:00: **5:00** para las 44 h / **5:00 al 100%** |
| 17e | Mar 07:30 a 07:50 (se fue antes de las 08) | **0:00**: el tramo entero cae en la ventana de 07:20 a 08:00 |
| 17f | Mar 07:00 a 18:00 | Cuenta desde las 07:00: 11:00 menos el almuerzo, **10:00** para las 44 h |
| 17g | Mar 07:19 a 18:00 / Mar 07:20 a 18:00 | Desde las 07:19: **9:41** / desde las 08:00: **9:00** |
| 18 | Lun: entrada reloj 08:00, sin salida | **Día incompleto, 0:00**, con alerta. Si el supervisor agrega la salida de las 18:00 con motivo, pasa a **9:00 normales** |
| 19 | Reloj 08:00:05 y 08:00:40 | El segundo se ignora por rebote |
| 20 | Salida app 18:00 sin señal, sube a las 20:15 | Hora 18:00, marcado **"registrado sin conexión"** |
| 21 | Salida app con el permiso de ubicación negado | Se guarda, marcado **"sin ubicación"** |
| 22 | Fábrica con radio de 500 m. Entrada app a 300 m de la fábrica | Sin leyenda |
| 23 | Fábrica con radio de 500 m. Salida app a 3,2 km, en un cliente | El supervisor ve **"Fichado fuera de rango · 3,2 km"**. Las horas no cambian. |

---

## Supervisor

Nuevo ítem **"Fichajes"** en la navegación del supervisor (`/supervisor/fichajes`, ícono `fingerprint`), con pestañas:

### 1. Semana (vista principal)
- Selector de semana (lunes a domingo).
- A la derecha del texto de cada día, un **check con la leyenda "Feriado"** (si la columna es angosta, pasa debajo del día):
    - tildado, ese día es feriado para todo el personal: de lunes a viernes paga la jornada de ese día (9 h, el viernes 8 h) y lo trabajado se paga aparte, al 100% y sin descuento de almuerzo;
    - destildado, vuelve a ser un día común;
    - con la semana cerrada no se puede cambiar.
- Tabla de **empleados × días** con las horas de cada día y distintivos:
    - incompleto (rojo);
    - sin ubicación;
    - sin conexión;
    - con corrección manual;
    - fichado fuera de rango;
    - sin almuerzo (no se descontó la hora);
    - fichó en el reloj sin huella (rojo; ver "Método de identificación").
- Al hacer clic en una celda se abre el **detalle del día**:
    - en los días hábiles con fichajes, el check **"Almorzó (se descuenta 1 h)"** con quién lo definió (el supervisor, el empleado o nadie). Lo que marca el supervisor gana; con la semana cerrada no se cambia;
    - lista de fichajes con hora, origen (reloj, app o manual), tipo, distancia a la fábrica (nunca el lugar, ver "Ubicación: privada") y marcas;
    - en los fichajes por app a más distancia de la fábrica que el radio configurado, la leyenda **"Fichado fuera de rango"** con la distancia (ej. *"Fichado fuera de rango · 3,2 km"*). Es solo informativa: no bloquea nada ni cambia las horas;
    - en los fichajes del reloj, con qué se identificó la persona: **"Huella"**, o en rojo **"Sin huella · Clave"** / **"Sin huella · Tarjeta"**. Es solo informativo: no bloquea nada ni cambia las horas;
    - los anulados se muestran **tachados** con su motivo.
- **Correcciones** (solo el supervisor, **motivo obligatorio** en todas):
    - **Agregar** fichaje manual (tipo + fecha y hora).
    - **Anular** fichaje. Nunca se borra: queda con `voided_at`, `voided_by` y `void_reason`.
    - **Corregir hora**: anula el original y crea uno manual que lo referencia (`replaces_punch_id`). El original siempre se conserva.

#### Feriados oficiales (botón en la pestaña Semana)
- Trae el **calendario oficial de feriados nacionales** del año y lo muestra para confirmar. **Nunca marca nada solo**: son horas que se pagan.
- Clasificación, que es lo que evita pagar de más:
    - `inamovible` y `trasladable` son feriados: llegan **tildados**;
    - `puente` (puente turístico) es un **día no laborable**, no un feriado: llega **sin tildar**, porque si se trabaja se paga como un día común. Si en la fábrica lo tratan como feriado, se tilda a mano;
    - cualquier tipo nuevo que el calendario agregue y no conozcamos llega sin tildar.
- Los días que ya están marcados aparecen como "Ya cargado" y no se tocan: no se pisa lo que marcó el supervisor.
- Los días de una semana cerrada aparecen como "Semana cerrada" y quedan afuera (la base los rechaza, ver 0022).
- Selector de año: el de la semana que se está viendo y el siguiente, para cargar el año que viene en diciembre.
- La fuente vive en un solo archivo (`officialHolidays.js`). Si deja de funcionar, se avisa en pantalla y los feriados se siguen marcando a mano con el check de cada día.
- Fechas ilegibles o imposibles (`2026-02-31`) se descartan antes de tocar la base: una sola fecha inválida haría fallar la carga entera.

### 2. Reporte semanal
- Una fila por empleado: legajo, nombre, **horas normales, al 50%, al 100%, total** y días incompletos. Formato `hh:mm`.
- Detalle por día desplegable, con los **horarios de entrada y salida** de cada día (en lugar del estado, desde el 14/10/2026). Se ve la hora fichada, aunque haya empezado a contar a las 08:00; si la salida es del día siguiente lleva "(+1)", y en un día incompleto lo que falta dice "falta".
- **Exportar Excel** (`.xlsx`): hoja **Resumen** (una fila por persona) y hoja **Detalle por día**, con las mismas columnas de horarios. Las horas van como duración de Excel (`[h]:mm`): se ven como en la app pero el contador las puede sumar. Es el mismo archivo que viaja adjunto en el mail (`weeklyReportXlsx.js`).
- **Cerrar semana (a mano):**
    - no se puede cerrar si hay días incompletos (se explica cuáles);
    - al cerrar se guarda una **foto** del reporte (`snapshot` jsonb) y la semana queda bloqueada;
    - el reporte y el Excel de una semana cerrada salen de esa foto.
- **Reabrir semana:** con motivo obligatorio. Cierres y reaperturas quedan en un historial.
- **Destinatarios del reporte:** la lista de mails (el dueño y el contador) se carga en esta misma pestaña. Sin destinatarios no sale ningún mail.
- **"Enviar reporte ahora"**: manda el reporte de una semana cerrada en el momento, aunque ya se haya enviado.

#### Cierre automático y mail (pedido del 5/10/2026)
- **Lunes 00:00**: la semana que terminó se cierra sola, con la misma foto que guarda el cierre manual. Lo hace la Edge Function `cierre-semanal`, disparada por `pg_cron` (migración 0027).
    - **Con días incompletos se cierra igual**: esos días no suman horas (como siempre) y el mail los señala en un recuadro. El supervisor puede reabrir, corregir y volver a cerrar.
    - Si el supervisor ya la había cerrado a mano, no hace nada.
    - En el historial aparece como "Cerrada … automáticamente".
- **09:00 todos los días**: sale por mail el reporte de cada semana cerrada que todavía no se mandó. El lunes es la recién cerrada. Si una semana se reabre después de enviada y se vuelve a cerrar, a la mañana siguiente sale **"(corregido)"**.
    - Solo se mandan solas las semanas cerradas en los últimos 7 días: así, el día que se cargan los destinatarios no llegan de golpe todas las semanas acumuladas. Una más vieja se manda con el botón.
- **El mail** usa el mismo armado que el de visita programada (membrete, caja de datos, pie). Lleva la tabla de horas por persona con una fila de totales y el **Excel adjunto**.
- **El cálculo es el mismo motor que la pantalla**: la Edge Function importa `src/features/timesheet/` tal cual. Por eso esos módulos llevan la extensión `.js` en sus imports: Deno no la adivina como Vite. Verificado el 5/10/2026 con la semana real del 28/09: el servidor y la pantalla dieron idéntico para las 13 personas, totales y detalle por día.
- **Si cambia el motor, hay que volver a desplegar `cierre-semanal`**: la función empaqueta el motor al desplegarse. Si no, la pantalla calcula con las reglas nuevas y el cierre de los lunes sigue con las viejas.
- **Seguridad**: la tarea se identifica con `CRON_SECRET`, guardado en Vault (`cierre_semanal_secret`) y como secret de la Edge Function, nunca en el repo. Una persona solo puede pedir "enviar", con su sesión de supervisor; "cerrar" es exclusivo de la tarea programada.
- **Horario**: `pg_cron` trabaja en UTC. Argentina es UTC-3 todo el año, así que 00:00 y 09:00 son las 03:00 y las 12:00 UTC. Si vuelve el horario de verano, hay que correr esas dos horas en la 0027.

### 3. Reloj (equipos conectados por WiFi)
- **Cómo se conecta**: la dirección y el puerto que hay que cargarle al equipo, a la vista para copiarlos.
- **Alta del reloj**: nombre y número de serie. Sin esto el servidor no le acepta fichajes.
- **Estado de cada equipo**: conectado o sin contacto (se considera caído a los 30 min sin comunicarse), fichajes recibidos, último fichaje, último contacto, dirección de red y botón para activarlo o desactivarlo.
- **Aviso de hora corrida** cuando el desfasaje pasa los 2 minutos.
- **Fichajes en espera**, con el motivo (sin legajo o semana cerrada) y el botón **Reprocesar**.
- **Últimos movimientos**: el diario del equipo, para la puesta en marcha y para diagnosticar cuando deja de aparecer.

### 4. Importar reloj (respaldo)
- Subir el archivo (se lee con `file.text()`, nativo).
- **Vista previa antes de confirmar**, con:
    - filas leídas;
    - fichajes nuevos;
    - duplicados, que se ignoran;
    - legajos desconocidos, que no se importan y se listan para dar de alta;
    - filas de semanas cerradas, que no se importan.
- Reimportar el mismo archivo es seguro: los duplicados se detectan por empleado + fecha y hora + origen.
- Historial de importaciones: fecha, archivo, quién la hizo y conteos.

### 5. Fábrica
- Ubicación de la fábrica para detectar los fichajes por app hechos lejos de ella:
    - nombre;
    - latitud y longitud;
    - **radio en metros, 500 m por defecto**, editable (ej. 500 m o 1.000 m).
- Dos formas de cargar la ubicación:
    - botón **"Usar mi ubicación actual"**, estando en la fábrica (geolocalización nativa);
    - pegar las coordenadas copiadas de Google Maps (ej. `-34.6037, -58.3816`).
- Enlace **"Ver en mapa"** para comprobar que quedó bien cargada (la ubicación de la fábrica no es privada; la de las personas sí).
- Mientras no haya una ubicación cargada, los fichajes quedan sin distancia y no aparece ninguna leyenda.

### Empleados (dentro de "Personal", sección existente)
- Nueva lista y alta de **empleados de fábrica**: nombre completo, DNI, **N° en el reloj**, teléfono, activo.
- En el alta y el detalle del personal **con usuario** se agrega el campo **"N° en el reloj"**, que vincula su legajo.

### Eliminar personal y empleados (pedido del 5/10/2026)
Lo hace solo el supervisor, con una advertencia que dice exactamente qué se pierde. No se puede deshacer.
- **Empleado de fábrica** (botón Eliminar al editarlo): se borra el legajo con sus fichajes y los que tenía en espera.
- **Personal** (botón Eliminar en el detalle; nadie se puede eliminar a sí mismo):
    - se borra la **cuenta de acceso** (ya no puede entrar) y sus **fichajes**;
    - se lo **saca de las hojas de ruta sin ninguna visita realizada**. Si era el único técnico de alguna, esa visita queda sin técnico y la advertencia lo avisa para reasignarla;
    - **las visitas que ya realizó quedan exactamente como están, con su nombre.** Para eso el perfil no se borra: queda como "lápida" (`deleted_at`), fuera de toda lista, solo para que el historial lo siga nombrando. Por esa misma razón se soltó la FK de `profiles` a `auth.users` (0026): con la cascada, borrar la cuenta arrastraba al perfil;
    - su usuario queda libre (`jperez.eliminado.ab12cd`) para poder volver a darlo de alta.
- **Semanas cerradas**: conservan su foto. Las horas se borran de la base, pero el reporte cerrado (el que ya se le mandó al contador) sigue mostrándolas.
- La cuenta se borra con la Edge Function `delete-staff`: **primero la cuenta y después los datos**. Si falla la cuenta, no se perdió ninguna hora; si falla la base, la persona ya no entra y reintentar termina el trabajo.

### Alertas en el Panel de Control
- `DashboardPage` es compartido con el administrativo: la tarjeta nueva se muestra **solo al supervisor**.
- Contadores de la semana en curso, cada uno con acceso directo al detalle para corregir:
    - fichajes incompletos;
    - fichajes sin ubicación;
    - fichajes registrados sin conexión;
    - fichajes llegados con la semana ya cerrada.

---

## Base de datos (Supabase)

Migraciones, que el usuario aplica pegándolas en el SQL Editor del Dashboard, en este orden:
1. `supabase/migrations/0021_fichaje.sql`: el módulo completo. Ya aplicada.
2. `supabase/migrations/0022_feriados_semana.sql`: check de feriado en la vista Semana, bloqueo de feriados con la semana cerrada y versión final de las políticas del técnico. Ya aplicada. Se puede correr más de una vez.
3. `supabase/migrations/0025_reloj_push.sql`: integración directa con el reloj por WiFi (equipos, fichajes en espera, diario y las funciones que usa el endpoint). Ya aplicada. Se puede correr más de una vez.
4. `supabase/migrations/0026_correcciones_510.sql`: cuentas desactivadas sin permisos, eliminación de personal y empleados, ubicación privada, administrativos que fichan, cierre automático y permisos de ejecución de las funciones (ver "Seguridad" abajo). Aplicada el 5/10/2026, validada antes con 54 casos contra un Postgres local. Se puede correr más de una vez.
5. `supabase/migrations/0027_cron_cierre_semanal.sql`: las dos tareas programadas (`pg_cron` + `pg_net`). Solo corre en Supabase. Aplicada el 5/10/2026.
6. `supabase/migrations/0029_reglas_horas.sql`: el almuerzo de cada día (`time_punches.lunch_taken` y `timesheet_lunch_overrides`). Las reglas nuevas de horas no tocan la base: están en el motor. Aplicada el 14/10/2026, validada antes con 17 casos contra un Postgres local. Se puede correr más de una vez.

Nombres de tablas en inglés y valores en español, igual que el resto del esquema.

### Tablas

- **`employees`** (legajo): `id`, `full_name`, `dni`, `clock_pin` (N° en el reloj, único), `phone`, `profile_id` (nullable, único, FK a `profiles`), `active`, `created_at`.
    - La migración crea un legajo para cada `profiles` existente, sin `clock_pin`.
- **`time_punches`** (fichajes): `id` (uuid, lo puede generar el cliente), `employee_id`, `punched_at` (timestamptz), `received_at` (default `now()`), `source` (`reloj` | `app` | `manual`), `punch_type` (`entrada` | `salida` | null para el reloj), `latitude` y `longitude` (desde la 0026 siempre nulas: el trigger de privacidad las borra), `distance_to_factory_m`, `accuracy_m`, `location_status` (`ok` | `sin_ubicacion` | null), `location_error`, `recorded_offline`, `arrived_after_close`, `import_id`, `replaces_punch_id`, `reason` (motivo de los manuales), `created_by`, `voided_at`, `voided_by`, `void_reason`.
    - Único `(employee_id, punched_at, source)`, que evita los duplicados de importación.
- **`punch_imports`**: `id`, `file_name`, `imported_by`, `imported_at`, `rows_total`, `rows_inserted`, `rows_duplicated`, `rows_unknown`, `rows_closed_week`.
- **`holidays`**: `date` (PK), `name` (desde 0022 vale "Feriado" por defecto: el check no pide nombre). Una fila por cada día marcado con el check de feriado.
- **`timesheet_weeks`**: `week_start` (date, PK, siempre lunes), `status` (`abierta` | `cerrada`), `closed_by`, `closed_at`, `snapshot` (jsonb).
- **`timesheet_week_events`**: `id`, `week_start`, `action` (`cerrada` | `reabierta`), `reason`, `actor_id`, `created_at`.
- **`timesheet_settings`** (una sola fila): `id` (boolean, PK, `check (id)`), `factory_name`, `factory_latitude`, `factory_longitude`, `factory_radius_m` (default `500`, `check > 0`), `updated_by`, `updated_at`.
- **`clock_devices`** (0025): `id`, `serial_number` (único), `name`, `active`, `last_seen_at`, `last_push_at`, `last_ip`, `attlog_stamp` (desde dónde sigue mandando el equipo), `clock_offset_seconds` (desfasaje medido), `punches_received`, `created_at`, `created_by`.
- **`clock_pending_punches`** (0025): fichajes que llegaron y todavía no se pueden guardar. `device_id`, `clock_pin`, `punched_at`, `reason` (`sin_legajo` | `semana_cerrada`), único `(clock_pin, punched_at)`.
- **`clock_device_events`** (0025): diario del equipo. `device_id`, `serial_number`, `kind` (`contacto` | `fichajes` | `rechazo`), `detail` jsonb. Se borra solo a los 30 días.
- **`time_punches.device_id`** (0025): qué reloj mandó el fichaje.
- **`time_punches.lunch_taken`** (0029): en una salida, si ese día el empleado frenó a almorzar. Null si no lo declaró. Solo puede ir en una salida.
- **`employees.report_position`** (0031): lugar en la liquidación del contador. Null = al final, por nombre.
- **`employees.fixed_weekly_minutes`** (0031): horas fijas por semana, en minutos. Con valor, no ficha y el reporte le paga esas horas como normales. Null = ficha.
- **`timesheet_extra_hours`** (0033): horas de más de quien tiene horas fijas. `employee_id` (borrado en cascada con el legajo), `work_date` (lunes a viernes), `minutes` (0 a 600, de a 30; 0 = ninguna), `updated_by`, `updated_at`. Clave `(employee_id, work_date)`. Las carga solo el propio empleado desde su usuario de técnico; el supervisor las lee.
- **`timesheet_lunch_overrides`** (0029): el almuerzo de un día marcado por el supervisor. `employee_id` (borrado en cascada con el legajo), `work_date`, `lunch_taken`, `updated_by`, `updated_at`. Clave `(employee_id, work_date)`.

### Seguridad (RLS)
- Nuevo helper `current_employee_id()` con `security definer`, mismo patrón que `current_staff_role()`.
- **Supervisor:** acceso total a todas las tablas del módulo.
- **Técnico y administrativo** (el administrativo desde la 0026):
    - `select` de su propio legajo y de sus fichajes;
    - `insert` en `time_punches` solo si es su `employee_id`, `source = 'app'`, `created_by = auth.uid()` y sin anular;
    - `select` de `holidays` y de su `timesheet_lunch_overrides` (los necesitan para calcular sus horas);
    - nada de `update` ni `delete`;
    - sin acceso a `timesheet_settings`, porque no ven la leyenda de rango.
- **Cuentas desactivadas o eliminadas** (0026): `current_staff_role()` no les devuelve rol, así que ninguna política las deja pasar. La app además las saca al iniciar sesión. Antes, desactivar solo cambiaba una marca y la cuenta seguía entrando con todos sus permisos.
    - Lo mismo `is_route_sheet_technician()`, que daba acceso a las visitas de la hoja con solo figurar en ella.
    - Las lecturas que estaban abiertas a "cualquier logueado" (clientes, equipos, vehículos, perfiles) ahora exigen cuenta activa. Cada uno puede seguir leyendo su propio perfil, para que la app le explique por qué no entra.
    - **Se cerró una escalada de privilegios**: la política de `profiles` dejaba a cada uno modificar su propio perfil, columnas incluidas, así que un técnico podía ponerse rol de supervisor y un desactivado reactivarse. Ahora solo el supervisor edita perfiles. La app nunca usaba la otra rama: "Mi perfil" solo cambia la contraseña.

### Triggers
- **Hora del servidor:** si `source = 'app'` y `recorded_offline = false`, se fuerza `punched_at := now()`.
- **Semana cerrada:**
    - un fichaje de app que llega sincronizado a una semana cerrada **se acepta** con `arrived_after_close = true` (no se pierde el dato) y dispara la alerta al supervisor;
    - cualquier otro alta o edición en una semana cerrada se rechaza con el mensaje *"La semana está cerrada. Reabrila para modificar fichajes."*
- **Feriados:** con la semana cerrada no se puede marcar ni desmarcar un feriado de esa semana.
- **Almuerzo marcado por el supervisor** (0029): con la semana cerrada no se puede cambiar. Quién y cuándo lo pone el servidor.

---

## Offline (técnico)

- Extender `src/offline/*`, sin cliente Supabase nuevo por fuera.
- En `src/offline/db.js`:
    - subir `DB_VERSION` a 2;
    - agregar el store `pendingPunches` con `keyPath: 'id'`. El store `pendingWrites` actual está indexado por `visitId` y no sirve para esto.
- La cola de fichajes se sincroniza con la misma detección de red y el mismo `SyncStatusBar` que las visitas.
- El insert usa el `id` del cliente, así un reintento nunca duplica.

---

## Estructura de archivos sugerida

```
api/iclock.js                    ← endpoint que atiende al reloj por WiFi (Vercel)
api/_reloj/protocolo.js          ← traducción del protocolo push, pura y portable
src/api/timePunches.js           ← fichajes, importación, correcciones
src/api/clockDevices.js          ← relojes, fichajes en espera, diario
src/api/employees.js
src/api/holidays.js
src/api/timesheetWeeks.js
src/api/timesheetSettings.js     ← ubicación y radio de la fábrica
src/hooks/useTimesheetWeek.js
src/features/timesheet/computeTimesheet.js   ← motor puro de cálculo
src/features/timesheet/clockFileParser.js    ← CSV genérico + ZKTeco (aislado)
src/features/timesheet/WeekGrid.jsx
src/features/timesheet/DayPunchesModal.jsx
src/features/timesheet/PunchCorrectionModal.jsx
src/features/timesheet/WeeklyReportTable.jsx
src/features/timesheet/ImportClockFile.jsx
src/features/timesheet/ClockDevicesSection.jsx
src/features/timesheet/OfficialHolidaysModal.jsx
src/features/timesheet/officialHolidays.js   ← calendario oficial de feriados (unica fuente externa)
src/features/timesheet/FactoryLocationSettings.jsx
src/features/timesheet/geo.js                ← distancia (haversine), función pura
src/features/dashboard/TimesheetAlerts.jsx
src/pages/supervisor/TimesheetPage.jsx       ← pestañas Semana / Reporte / Importar / Fábrica
src/pages/tecnico/PunchPage.jsx
src/offline/punchQueue.js
```

---

## Reglas de desarrollo

- Todo lo de CLAUDE.md sigue vigente:
    - textos en español;
    - `rem` con base de 10px;
    - HTML semántico;
    - `const` y `let`, nunca `var`;
    - sin `alert` ni modales nativos;
    - `preventDefault` en submit y click;
    - responsive (la pantalla del técnico se piensa primero para celular).
- **Sin dependencias nuevas.** Geolocalización, IndexedDB, lectura de archivos, CSV y zona horaria se resuelven con APIs nativas.
- Reutilizar los componentes existentes: `Modal`, `ConfirmModal`, `Button`, `Field`, `StatusChip`, `KpiCard`, `EmptyState`, `Spinner`.
- Diseño y colores de la carpeta `Desing`.
- Trabajar en la rama **`feature/fichaje`**, nunca en `main`.

## Orden de desarrollo

1. **Base de datos:** migración `0021_fichaje.sql` (tablas, RLS, triggers). La aplica el usuario.
2. **Motor de cálculo:** `computeTimesheet.js`, verificado contra los 17 casos de aceptación (los casos 16 y 17 verifican `geo.js`) antes de construir cualquier pantalla.
3. **Empleados:** alta de empleados de fábrica y el campo "N° en el reloj" en Personal.
4. **Fichaje del técnico:** online con ubicación, después la cola offline, después su vista de solo lectura.
5. **Supervisor, Semana:** grilla, check de feriado por día, detalle del día y correcciones con motivo.
6. **Supervisor, Reporte:** tabla, CSV, cierre y reapertura.
7. **Importación del reloj:** parser, vista previa e historial. Ubicación de la fábrica y leyenda "Fichado fuera de rango".
8. **Alertas** en el Panel de Control del supervisor.

---

## Supuestos por defecto (confirmar o corregir)

Estos detalles no se definieron explícitamente. Se tomó la opción más razonable:

- **Límites técnicos:**
    - rebote del reloj: 2 min;
    - tramo máximo: 16 h;
    - aviso de posible duplicado en la app: 10 min.
- **Fichajes que llegan offline con la semana ya cerrada:** se aceptan, se marcan y generan una alerta. No se descartan.
- **Formato ZKTeco:** se ajusta con un archivo real del equipo que se compre.
