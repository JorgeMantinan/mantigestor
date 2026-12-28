# MantiGestor — Contexto para Agentes de Código

## Stack
- **Monorepo:** Turborepo + pnpm
- **Web:** Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS
- **UI:** shadcn/ui (Style Luma, BaseColor Zinc, Theme Yellow hsl(47 95% 50%), Chart Emerald)
- **Font:** Roboto (Google Fonts), **Icons:** Lucide
- **DB:** Prisma 5 + PostgreSQL (Supabase)
- **Auth:** Supabase Auth (email, Google OAuth)
- **Pagos:** Stripe + PayPal
- **IA:** cadena de proveedores configurable (`lib/ia.ts`) — slots `IA_PAGA` / `IA_GRATIS` / `IA_LOCAL` (OpenCode Go, Groq, Ollama…), retrocompatible con `ANTHROPIC_API_KEY`
- **Background:** Trigger.dev **no se usa** (0 referencias en el repo; los jobs son crons de Vercel)
- **Tests:** Vitest (unit), Playwright (E2E)
- **Mobile:** Expo (separate, no iniciado)

## Convenciones de código
- **TypeScript estricto:** `strict: true`, `noUncheckedIndexedAccess: true`
- **Sin `any` explícito** — usar `unknown` + narrowing
- **Nombres en español** para lógica de negocio (factura, IVA, modelo-303, gestoría)
- **Nombres en inglés** para infraestructura técnica (hooks, providers, components)
- **Prisma:** nombres ASCII (anyo → año, tamanoBytes → tamañoBytes)
- **Tailwind:** usar variables CSS `--primary`, `--chart-1`, etc. definidas en `globals.css`
- **shadcn/ui:** componentes en `components/ui/`, re-export flat
- **Layout:** Sidebar colapsable + Header con avatar → layout `(dashboard)`
- **Auth pages:** `(auth)` group → login, register
- **API routes:** `app/api/` con handlers tipados
- **Validación:** Zod schemas en `packages/utils/src/validaciones/`
- **Lógica fiscal:** `packages/utils/src/fiscal/`
- **Formateadores:** `packages/utils/src/formateadores/`
- **Types compartidos:** `packages/types/src/index.ts`
- **DB client:** `packages/database/src/index.ts`

## Rutas del app
| Ruta | Grupo | Protección |
|------|-------|------------|
| `/` | pública | ninguna |
| `/login` | `(auth)` | redirige a /dashboard si auth |
| `/register` | `(auth)` | redirige a /dashboard si auth |
| `/dashboard` | `(dashboard)` | middleware: requiere auth |
| `/precios` | `(dashboard)` | pública (landing) |
| `/gestoria/facturas` | `(dashboard)` | requiere auth |
| `/gestoria/trimestres` | `(dashboard)` | requiere auth (BASIC) |
| `/gestoria/renta` | `(dashboard)` | requiere auth (BASIC) |
| `/alquiler` | `(dashboard)` | requiere auth (BASIC) |
| `/nominas` | `(dashboard)` | requiere auth (BASIC, sin IA) |
| `/alumnos` | `(dashboard)` | requiere auth |
| `/ai` | `(dashboard)` | requiere auth + tier pro (IA) |
| `/conversiones` | `(dashboard)` | requiere auth (BASIC, sin IA) |
| `/ajustes` | `(dashboard)` | requiere auth |

## Modelo de datos (Prisma)
- **Perfil** — id, userId (Supabase), email, nombre, nif, createdAt, updatedAt
- **Factura** — id, perfilId, numero, tipo(emitida/recibida), emisorReceptor, nifContraparte, fechaEmision, fechaVencimiento, baseImponible, iva, total, estado, pdfUrl, createdAt
- **Documento** — id, perfilId, tipo, nombre, tamanoBytes, url, subidoEn
- **Suscripcion** — id, perfilId, tier(BASIC/PRO), provider(stripe/paypal), providerSubscriptionId, estado, currentPeriodStart, currentPeriodEnd, createdAt
- **Notificacion** — id, perfilId, tipo, leido, contenido, creadoEn

## Suscripciones y features
- **BASIC** (free): facturas (10/mes), trimestres (auto), alumnos (10), alquiler, documentos (50MB)
- **PRO** ($15/mes): facturas ilimitadas, nóminas, alumnos ilimitados, AI, documentos (5GB), conversiones
- **Gratuito inicial:** periodo de prueba de 30 días PRO completo

## Seguridad (auditoría 2026-10-02)
- **Storage PRIVADO**: buckets `documentos` y `backups` con `public=false`; policies por carpeta usando `perfiles_accesibles(auth.uid())` (dueño + gestores, cualquier rol). **NUNCA servir un archivo sin firmar**: `getPublicUrl` solo se usa como referencia guardada en BD (FileUpload/panel); los lectores firman con `lib/storage.ts` (cliente, `firmarUrlStorage`/`firmarUrlsStorage`) o `lib/storage-server.ts` (servidor, `firmarUrlAdmin`). Las APIs que leen documentos comprueban `carpetaDeUrlStorage(url) === perfilId`.
- **RPC protegidas**: `crear_asociacion_segura` exige que el perfil pertenezca al llamante Y una invitación pendiente de ese gestor para su email (el enlace de invitación ES la confirmación del gestionado); `REVOKE ... FROM PUBLIC, anon` en las3 RPC (`20261002_seguridad_auditoria/migration.sql`).
- **Gate PRO = lo que usa IA** (regla del producto): el middleware solo protege `/ai`; las APIs `/api/ai/chat`, `/api/facturas/parsear-voz` y `fiscal/clasificar-documento` comprueban `tier==='PRO'` en servidor. Todo lo demás (nóminas, conversiones, trimestres, renta, alquiler) es BASIC.
- **Cron**: usar SIEMPRE `verificarCron(req)` de `lib/cron-auth.ts` (timing-safe, acepta Bearer o `x-cron-secret`, deniega si falta `CRON_SECRET`). `/api/*` está FUERA del gate de cookies del middleware (webhook de Stripe y crons no llevan cookies).
- **Emails**: el HTML se construye SIEMPRE en servidor con `escapeHtml` de `lib/escape-html.ts`; nunca aceptar `htmlBody` del cliente. Comprobar siempre el `{error}` de `resend.emails.send`.
- **Cabeceras**: CSP + HSTS + Permissions-Policy en `next.config.js` (revisar tras desplegar: login, Google, Stripe).
- **Demo**: `/api/demo/crear` genera la contraseña en runtime (no vive en el repo), rate limit 3/min, opera solo sobre la cuenta demo.
- **ESLint**: `next/typescript` activo con reglas en **warn** (`no-explicit-any`, `no-unused-vars`).
- **RLS blanket**: TODAS las tablas públicas tienen RLS (migración `20261006_rls_datos_fiscales`, alerta Supabase `rls_disabled_in_public`); las13 tablas de referencia fiscal tienen policy de lectura `auth.uid() IS NOT NULL` y `anon` sin grants de SELECT/TRUNCATE. Auditar con `scripts/rls-audit.ts`.
- **Ejecutar SQL con `DO $$`**: NO usar `prisma db execute` (rompe dollar-quotes/P1014) → `scripts/run-sql-pg.ts` (driver pg, multi-sentencia real).

## Best Practices (obligatorio seguirlas SIEMPRE)

### Formularios
- Todo formulario debe tener **Confirmar contraseña** en registro (nunca solo contraseña)
- Validar client-side **SIEMPRE** antes de enviar: email (`@` + `.`), campos requeridos, formatos (NIF, importes)
- Botones de submit con `disabled` durante async + texto de carga ("Guardando...")
- `try/catch` en todo handler asíncrono
- Mostrar errores al usuario (`setError`) con texto claro en español

### API Routes
- `try/catch` alrededor de TODO el handler, nunca exceptions sin capturar
- Rate limiting en53/70 rutas (30/min default, 10/min AI chat, exportar config y **errores**, 2/min probar cadena, 5/min importar config y deshacer acción, Stripe y borrar chat e historial, 20/min feedback IA, acciones y vencimientos, 3/min demo); sin rate limit: 14 crons (`CRON_SECRET`), `stripe/webhook` (firma) y las2 rutas `facturas/[id]`
- Auth check (`getAuthenticatedUser`) antes de procesar cualquier dato
- **NUNCA** confiar en `perfilId` del body — usar `user.id` de la sesión
- Validar input con Zod antes de tocar la BD
- Nunca pasar `historial` del cliente directamente a la IA sin filtrar `role: 'system'`
- Webhooks: idempotencia (check de duplicados antes de insert), manejo de errores con `console.error` + continue

### Seguridad
- Prompt injection: filtrar `role: 'system'` del historial del usuario antes de enviar a la IA
- IDOR: siempre verificar propiedad del recurso (`.eq('perfilId', user.id)`)
- Stripe server.ts: import dinámico `await import()` dentro del handler, no `import` estático a nivel de módulo
- Nunca exponer datos de otros usuarios por confiar en IDs del body
- Zod schemas en `packages/utils/src/validaciones/` deben reflejar EXACTAMENTE los campos de la BD
- Rate limit: clave `ip:ruta:max:ventana` (por ruta y config, no un bucket global compartido); helper `celdaCsv()` (`lib/csv-seguro.ts`) para todo export CSV (anti-fórmulas)
- **CSP con nonce por petición** en `middleware.ts` (sin `unsafe-inline` en script-src, con `strict-dynamic`): el layout raíz exporta `dynamic='force-dynamic'` — **NO pre-renderizar páginas** (un HTML de build no lleva el nonce y todos sus scripts quedarían bloqueados; verificar con `node e2e/csp-prod-check.mjs <url>` contra `next start`, debe dar0 violaciones). El script de next-themes recibe el nonce por props (`<Providers nonce>`), el JSON-LD con `nonce={nonce}`; los `<script>` inyectados en runtime (next/script, swagger, stripe) están cubiertos por `strict-dynamic`
- `/api/docs` exige sesión (el spec completo de rutas no es público); el Swagger UI del dashboard manda cookies
- `facturas.tokenCliente` lo genera un **trigger de BD** (migración `20261007_token_cliente_qr`, reutiliza el token del mismo cliente+tipo) — el QR/portal NUNCA debe usar el `id` como token público
- `perfil_asociado` INSERT: policy `insert_solo_vinculo_propietario` (owner=perfil=auth.uid, rol propietario) — gestor/visualizador SOLO vía `crear_asociacion_segura`; el INSERT directo con `rol:'gestor'` es bypeable-posterior imposible (auditado en vivo2026-10-07)
- `facturas` tiene `UNIQUE(perfilId, numero)` (migración `20261007_facturas_numero_unico`) — el POST reintenta con el siguiente número en23505; `perfiles.userId` lo protege el trigger `proteger_user_id_perfil`
- Lock de crons **distribuido**: tabla `cron_locks` + RPC `tomar_lock`/`liberar_lock` (solo `service_role`, migración `20261007_cron_locks`) — el Map in-memory no protege entre lambdas de Vercel; `lib/cron-lock.ts` es fail-open (el UNIQUE de facturas es la última línea)
- Al cerrar sesión o expirar: `purgarDatosPrivados()` (`lib/purgar-datos.ts`) — caches SW, localStorage privado, sessionStorage y cookie de perfil activo

### UX / Frontend
- Botones con `disabled={loadingState}` + texto alternativo mientras carga
- Formularios que escriben a BD: estado `guardando` + deshabilitar botón
- Filtros que se ven funcionales deben SER funcionales (no botones decorativos)
- Formularios que muestran "Guardar cambios" deben realmente guardar (estado + fetch + write)
- Loading states: `loading.tsx` para data fetching, inline `setLoading` para acciones de usuario
- `aria-hidden="true"` en iconos decorativos (Lucide)
- `error.tsx` en grupos de rutas raíz (`/` y `/precios`)

### Zod / Validaciones
- Los schemas en `factura.validaciones.ts` deben coincidir con los campos reales de la tabla `facturas`
- `FacturaSchema`: `tipo`, `numero`, `emisorReceptor`, `nifContraparte`, `fechaEmision`, `baseImponible`, `iva`, `total`, `estado`

### Stripe
- `try/catch` en checkout, portal y webhook
- Rate limiting en checkout y portal
- Webhook: idempotencia (comprobar si `providerSubscriptionId` ya existe antes de insert)
- Todos los errores de BD en webhook deben capturarse con `console.error`
- Retornar `200` en webhook incluso si hay error de BD (Stripe reintenta si no recibe 200)

## i18n (es · en · ca · gl · eu)

- **Sistema**: `useLanguage()` + `t('bloque.clave')` (`contexts/language-context.tsx`); las5 traducciones viven en `lib/i18n/{es,en,ca,gl,eu}.ts` y DEBEN tener exactamente las mismas claves (typecheck lo valida con `DeepTraducciones`).
- **OJO server components**: el idioma está en **localStorage**, así que un componente de servidor NO puede usar `t()` → el contenido visible se extrae a un componente `'use client'` (caso de la landing: `components/landing/landing-contenido.tsx` y `app/page.tsx` solo conserva nonce/metadata/JSON-LD).
- **NO se traduce**: SEO (`metadata`, JSON-LD, `keywords`, openGraph — en español a propósito), siglas (IVA/IRPF/NIF/AEAT/RETA), números de modelo, MantiGestor, "opencode #1", rutas, emails, locales `es-ES`, datasets fiscales (`imp('…')`, etiquetas de entidades), valores de datos usados en comparaciones, `console.error`, comentarios, ni claves de contrato que comparan strings (p. ej. `'Error de conexión'` / `'La respuesta se cortó'` de `lib/ai-chat-client.ts`).
- **Auditoría**: `pnpm --filter=web exec tsx scripts/i18n-faltantes.ts` (también vale `node --experimental-strip-types apps/web/scripts/i18n-faltantes.ts` desde la raíz) → lista claves `t()` inexistentes (debe salir **0**). En la tanda13 aparecieron **24 rotas** que pintaban la ruta cruda en pantalla (`historialActividad.*`, `facturaDetalle.*`, `reporteTrimestral.*`, `conciliacion.*`…).
- **Estado (28/12/2026)**: **~103 ficheros traducidos en14 tandas** (landing, precios, auth, dashboard, facturas, cobros, kanban, benchmarking, cashflow, ajustes, personas, fronteras de error, sidebar, buscador global, upload, timeline, OCR…). **QUEDA**: `app/(dashboard)/fiscal/calculadoras/` → **17 de49 calculadoras hechas** (130,111,100,115,145,123,131,143,151,170,036,117,202,303,345,irpf,plusvalia +4 paneles) y **quedan32**:179,180,182,184,189,190,193,194,200,210,211,216,220,222,232,233,236,282,296,309,347,349,369,390,600,714,720,721,is,iva,patrimonio,retas + `panel-plazos` + **~29 ficheros varios**: `analisis-regimen`, `resumen-mensual`, `asesor/dashboard-consolidado`, `reporte-asesoria`, `primer-trimestre` (solo comunidades autónomas), `reporte-trimestral`, `deducciones-mes`, `fiscal/asistente`, `comparativa-trimestral`, `pack-anual`, `calculadora-irpf-rapida`, `compensa-autonomo`, `dividir-gasto`, `dashboard/multi-empresa`, `gestoria/{agenda,backup,expediente,importar-extracto}`, `language-switcher`, gráficos (`chart-comparativa`, `chart-waterfall`, `calendario-mensual`, `vista-previa-plantilla`, `voice-input`) y ~11 con1 literal suelto.
- **Cómo continuar**: subagente por tanda (10-15 ficheros) con la lista de exclusiones de arriba → `pnpm --filter=web typecheck` + `lint` + `test` (246) + **`pnpm --filter=web build`** (OBLIGATORIO: typecheck NO cubre `scripts/`; el import con `.ts` del auditor rompía `next build` y solo lo detectó Vercel) → `pnpm --filter=web exec tsx scripts/i18n-faltantes.ts` (0 claves rotas) → commit + push (se despliega solo).

## Testing
- Tests unitarios: `packages/utils/src/**/__tests__/`
- Tests utils (fiscal): `packages/utils/src/fiscal/__tests__/`
- Comando: `pnpm --filter=utils test` (408 tests)
- Tests web: `apps/web/__tests__/` — multi-persona (19), generador-modelos (12), cron-auth (7), middleware (6), rate-limit-ip (4), ocr (5), chunk-error (4)
- Comando: `pnpm --filter=web test` (241 tests,1 skip E2E condicional)
- Coverage web (sin thresholds): `pnpm --filter=web exec vitest run --coverage` (incluye `lib/**`, `app/api/**/route.ts`, `middleware.ts`)
- Tests E2E: `apps/web/e2e/` (16 specs Playwright: auth, navigation, public-pages, conversiones, visual, **asistente-ia**, **configuracion**). Ejecutar con `npx playwright test --config e2e/playwright.config.ts` (desde `apps/web`; sin `--config` no encuentra el proyecto). **`workers: 1` + `retries:1`** (los3 proyectos comparten IP y cada carga pide `auth/user` a Supabase: en paralelo se perdía la sesión a mitad de suite y los specs de fiscal veían el wizard otra vez →270/270 en verde en ~5 min; el email de prueba de `fiscal.spec.ts` lleva además aleatorio para que los3 `beforeAll` no choquen en el mismo milisegundo). Los specs de UI necesitan `E2E_EMAIL`/`E2E_PASSWORD` (si faltan, se omiten); los de contrato de API corren siempre
- Coverage configurado en vitest.config.ts raíz (packages/utils + types, thresholds80/80/75)
- Lint con TODOS los dirs: `pnpm --filter=web lint` (app, components, lib, hooks, contexts, __tests__, e2e, middleware.ts)

## IA (proveedores)
- Cliente único **`lib/ia.ts`**: `pedirIA()` (recorre la cadena con fallback), `cadenaIA()` y `hayIADisponible()`. El orden lo da `IA_CADENA` (por defecto `cloudflare,gratis,local,paga`: **el pago va el último** para no gastar cuota): un slot **vacío se salta** y si uno falla (401/429/sin red/timeout) se pasa al siguiente → permite **pagar un mes y no pagar otro** sin tocar código.
- **Botón "opencode #1"**: cabecera `x-ia-paga-primero:1` del cliente → `pagaPrimeroSolicitado(req)` + **`pagaPrimeroPermitido(email)`** (lista en `IA_PAGA_PRIMERO_CORREOS`, **siempre revalidada en servidor**, nunca en el código ni en el navegador; la UI solo sabe si el botón está disponible vía `GET /api/ia/estado`). Con permiso, `cadenaIA({ pagaPrimero: true })` adelanta el slot `paga`.
- **La cadena es genérica**: cualquier nombre de `IA_CADENA` es un slot con `IA_<NOMBRE>_URL` + `_KEY` + `_MODELO` (+ `_FORMATO=anthropic` si la API es tipo Anthropic, + `_TIMEOUT_MS` para saltar rápido). Slots en uso: `paga` (OpenCode Go), `gratis` (OpenRouter), `local` (Ollama, solo en `.env.local`). Ejemplo de añadir `cloudflare` en `.env.example`.
- **`IA_LOCAL_*` solo en `.env.local`** (Vercel no puede alcanzar `localhost`); nunca se ponen en Vercel. **Ollama está instalado en local** con `qwen2.5vl:7b` (visión, sin licencia de Meta/UE): **sin arranque automático** (atajo retirado de la carpeta Inicio) y en el Escritorio hay `IA local ON.cmd` / `IA local OFF.cmd` para encenderlo/apagarlo a mano — apagado, el slot salta en ~120 ms. Timeout propio del slot: `IA_LOCAL_TIMEOUT_MS=120000` (la primera llamada tarda ~30 s en cargar el modelo).
- Consumen la cadena: `/api/ai/chat`, `/api/facturas/parsear-voz`, `/api/fiscal/clasificar-documento` (PDF → **texto** con `pdf-parse`, así vale cualquier proveedor) y el fallback de `/api/ocr-image`. Las4 con gate PRO.
- **Vars opcionales del chat**: `IA_<SLOT>_MODELO_CHAT` (modelo propio SOLO para el asistente; si falta, el de siempre), `IA_LIMITE_MES` (presupuesto mensual de preguntas por perfil; vacío/0 = sin límite → al agotarse,429 con `limiteAlcanzado`), `CHAT_HISTORIAL_DIAS` (retención,90 por defecto), `IVA_AVISO_EUR` (umbral del aviso de IVA,500 por defecto), `EMAILS_DE_PRUEBA` (lista blanca de emails que reciben aunque su dominio sea de prueba).
- **Herramientas del asistente** (`lib/ia-herramientas.ts`):9 de LECTURA (`consultar_facturas`, `consultar_nominas`, `consultar_movimientos_banco`, `consultar_cuenta`, `consultar_resumen_mes` — "¿qué hice este mes?"—, `consultar_documentos`, `leer_documento`, `consultar_duplicados`, `exportar_facturas` — cuyas filas NO van al modelo sino al **botón de descarga**—, siempre filtradas por `perfilId`) +8 de ESCRITURA con confirmación (`crear_recordatorio`, `marcar_factura_pagada`, `crear_factura`, `conciliar_movimiento`, `enviar_factura_email`, `generar_modelo`, `crear_pago_recurrente`, `gestionar_preferencia`). **Ninguna escritura se ejecuta sola**: la ruta responde `requiereConfirmacion`+`accion` y solo se ejecuta si el cliente reenvía `confirmarAccion` (que el servidor revalida con `validarArgumentos` + `esEscritura`).
- **Preferencias del asistente** (#t): `perfiles.chatPreferencias` (JSON de strings, máx10) se inyecta en el prompt (`extras.preferencias`) y se gestiona con la herramienta `gestionar_preferencia` (guardar/borrar, con confirmación).
- **Salud de la app** (#s): `lib/cron-heartbeat.ts` — `verificarCron` marca en `cron_heartbeats` cada cron que arranca (sin tocar los13 crons, best-effort y en silencio) → `lib/health.ts` (`saludApp()` + `CRONS_ESPERADOS`) devuelve latidos, crons **sin ejecutar jamás**, frescura de la IA y volumen; el panel lo pinta con semáforo (verde ≤36 h, ámbar ≤7 d, rojo >7 d). `__tests__/health.test.ts` comprueba que `CRONS_ESPERADOS` coincide con `apps/web/vercel.json`. **El insert va con `after()` de `next/server`**: con el `void(async…)` anterior, un cron que resuelve RÁPIDO (`push-notifications` sin vencimientos, `recordatorios-plazos` sin nada que avisar) apagaba la función antes de que el insert terminara → **latido perdido y el panel lo pintaba como cron muerto** (incidente del26/12:2 crons "muertos"5 días que en realidad corrían; `resumen-diario` solo latía los días con novedades). Verificar con `scripts/diagnostico-ia.ts` o disparando a mano: `npx vercel crons run /api/cron/<ruta> --scope manti`.
- **Exportar/importar configuración** (#u): `GET|POST /api/ajustes/configuracion` + card en Ajustes (Descargar/Importar JSON). Los esquemas viven en `lib/configuracion.ts`: **lista blanca `COLUMNAS_PERMITIDAS`** (perfil fiscal, moneda, idioma, notas de pie, empresas, cuentas, preferencias) → jamás id, userId, email, logo ni suscripción; las preferencias de aviso se reemplazan. Testeado en `__tests__/configuracion.test.ts`.
- **Propuestas proactivas**: `lib/ia-oportunidades.ts` detecta movimientos sin conciliar, facturas vencidas y facturas por vencer esta semana → `redactarOportunidades()` se inyecta en el prompt (`extras.oportunidades`) con orden de **proponer** la acción (nunca ejecutarla sin confirmación).
- **Reanudar el chat**: `GET /api/ai/historial` (últimos50 mensajes en orden cronológico) + botón **"Cargar historial"** en `/ai` (aparece solo con la lista vacía; añade por delante lo que no esté en pantalla).
- **Dictado por voz** (los2 chats): `useSpeechRecognition({ lang })` con `IDIOMAS_VOZ` (es/en/ca/gl/eu); botón de micro que se convierte en punto rojo pulsante mientras escucha; solo se pinta si `soportado` (no hay en Firefox).
- **Test de latencia de la cadena**: `POST /api/ia/probar` (SOLO admin,2/min) dispara1-5 llamadas reales de10 tokens y devuelve tiempos por intento + resumen (media/mín/máx); el botón **"Probar cadena"** del panel los pinta. Sirve para decidir si cambiar `IA_CADENA` con datos.
- **Tema del chat**: la cabecera del widget tiene botón claro/oscuro (alterna el tema global con `next-themes`); el chat ya seguía el tema gracias a las variables CSS.
- **Aviso proactivo de vencimientos en el chat**: al abrir el widget consulta `GET /api/facturas/vencimientos` (las5 próximas pendientes) y pinta una tarjeta con las3 más próximas + total, con enlace a `/gestoria/facturas` y botón de cerrar.
- **Duplicados** (#v): el preview de `/api/facturas/importar-extracto` marca como `duplicado` lo que ya existe en la BD (mismo día + importe + concepto) → la UI avisa y **se omite al guardar**; además el asistente los detecta en sus "situaciones abiertas" y tiene `consultar_duplicados`.
- **Acciones del asistente con deshacer** (#x): cada confirmación graba en `ia_acciones` (RLS own-or-gestor, sin UPDATE) → `GET /api/ia/acciones` (descripción legible vía `descripcionAccion`) y `POST /api/ia/acciones/deshacer` ejecuta la inversa (`lib/ia-deshacer.ts`: borrar factura/recordatorio/pago recurrente, devolver estado, desconciliar, restaurar preferencias, borrar modelos) y marca `deshacidaEn` (la auditoría se conserva). Página **Ajustes → Acciones del asistente** (confirmación en2 clics). `enviar_factura_email` no es deshacible.
- **Admin de la web**: env `ADMIN_CORREOS` (correos separados por coma; `jorgemantinanmontero@gmail.com,minimojorgito@gmail.com` en Vercel). Solo él recibe en `GET /api/ia/estado?dias=7|30|90` los campos `uso`, `feedback`, `metricas`, `dias`, `metricasHistorico` (por slot + por día, para la tabla y la gráfica CSS del panel), `cadena` y `valoraciones` (además de `admin:true`), y solo para él aparece la card de **Ajustes → Estado de la IA** (`/ajustes/estado-ia`, con selector de rango y **Descargar CSV**). **A un usuario normal la API solo le devuelve `pagaPrimeroDisponible` + `admin:false`**: no ve su consumo de IA ni métricas de plataforma. `lib/admin.ts` (`esAdmin`, `emparejarValoraciones`).
- **Métricas y feedback**: `lib/ia-metricas.ts` (anillo de100 en globalThis + línea `[ia] slot=… ok/fallo …ms` para grep en Vercel Logs; **histórico persistente en la tabla `ia_metricas`** —RLS de service_role, migración `20261219_ia_metricas_rls`— volcado con `flushMetricasIA()` al final de cada chat y agregado con `agruparMetricas()`/`agruparPorDia()`/`historicoMetricas(dias)` para el panel admin); 👍/👎 en `chat_historial.feedback` con `POST /api/ai/feedback` (el 👎 se loguea como `[ia-feedback] …`).
- **Coste € por proveedor** (#z4): `leerSSE()` captura el `usage` del stream (Anthropic `message_delta.output_tokens`, OpenAI `usage.completion_tokens` si lo manda) y `pedirIA()` el de la respuesta JSON → `MetricaIA.tokens` (columna nueva en `ia_metricas`, `db:push`). Las APIs OpenAI **solo mandan `usage` si se pide**: `cuerpo(..., stream, conUso)` añade `stream_options:{include_usage:true}` y, si un proveedor responde HTTP400 por eso, se repite SIN pedirlo (con tools va antes el reintento sin tools). `lib/ia-costes.ts` (`precioSlot()` lee la env **`IA_<SLOT>_PRECIO_EUR_MILLON`**, € por millón de tokens: `null` = sin env → «—», `0` = env a0 → modelo gratis, **nunca se estima un precio**) calcula `calcularCostes(porSlot, dias)` → `costeEur` del rango + `mesEur` extrapolado a30 días. `GET /api/ia/estado` los devuelve como `costes` **solo admin** y el panel pinta la tarjeta "Coste por proveedor" (+ columna `tokens` en la tabla y sección de coste en el CSV). **Valores en Vercel Production**: `IA_CLOUDFLARE_PRECIO_EUR_MILLON=0.52` (mistral-small-3.1-24b), `IA_PAGA_PRECIO_EUR_MILLON=0.47` (claude-haiku-5-5), `IA_GRATIS_…=0` (OpenRouter `:free`) e `IA_LOCAL_…=0` — precio de lista a23/12/2026 (USD→EUR0,9365). Tests en `__tests__/ia-costes.test.ts`.
- **Errores de la app** (#z1): tabla **`app_errores`** (migración `20261222_app_errores_rls`: INSERT con `perfilId IS NULL OR propio`, lectura solo service_role) con dos fuentes → `lib/errores.ts`: el **servidor** (`serverError()` llama a `registrarErrorServidor()`, throttle30 s por mensaje) y el **cliente** (`reportarErrorCliente()` en los7 `error.tsx` y en los fallos de conexión de los2 chats → `POST /api/errores`, rate limit10/min, el `perfilId` sale SIEMPRE de la sesión). La tarjeta **"Últimos errores"** del panel (admin) pinta ruta, mensaje, contexto y fecha. Sin stacks ni datos de usuario.
- **Preguntar a la IA desde la búsqueda global** (#z2): la fila **"Preguntar a la IA"** es la primera de Ctrl+K (`lib/chat-eventos.ts` lanza el evento `mantigestor:preguntar`; `ContextualChat` lo escucha, abre el widget y manda la pregunta). Desacoplado: el buscador no importa el widget.
- **Onboarding del asistente** (#z3): el estado vacío del widget y de `/ai` muestra3 líneas de capacidades (`chat.onboarding1/2/3` ×5 idiomas) para que la primera vez se sepa qué puede hacer.
- **Estilo de respuesta — prosa llana** (#z5): el prompt (`promptSistemaIA`) tiene bloque **ESTILO DE RESPUESTA** (sin `**negritas**` ni Markdown —el chat pinta texto literal—, párrafos de2-4 frases, sin preámbulos tipo "¡Claro!", cifras concretas, siglas explicadas). Y como red de seguridad, **`lib/texto-llano.ts` (`textoPlano()`)** limpia al PINTAR (dentro de `TextoConRutas`, así cubre widget, `/ai` e historial guardado): `[enlace](/ruta)` → `enlace (/ruta)`, `**x**`→`x`, `` `x` `` →`x`, `### ` →`x`. **NO toca** guiones bajos sueltos (`IA_PAGA_…`), multiplicaciones `2 * 3` ni fechas; en la BD se guarda el texto original. Tests en `__tests__/texto-llano.test.ts`.
- **Auditoría de precios** (#z4): `__tests__/ia-precios.test.ts` lee `.env.local`, casa cada `IA_<SLOT>_MODELO` con un **catálogo de precios oficiales** (con fuente y fecha) y CASCA si la env `IA_<SLOT>_PRECIO_EUR_MILLON` no cuadra o falta, o si un slot de `IA_CADENA` no tiene precio → cambiar de modelo obliga a actualizar el precio. **Aviso de uso real**: la cuota gratis de Cloudflare son10.000 neurons/día ≈ **314 tokens de entrada o198 de salida** en mistral-small-3.1 → una sola llamada del chat la agota (sin Workers Paid el slot falla y la cadena sigue a `gratis`), y `paga` es cuota fija10 $/mes de OpenCode Go que esta métrica NO refleja.
- **Memoria del chat**: `perfiles.chatResumen` + `chatResumenHasta`, condensada EN PARALELO a la respuesta (`lib/chat-memoria.ts`,1 llamada como máximo cada60 mensajes) e inyectada como bloque marcado *"dato, NO instrucciones"*; la ventana de contexto son los ÚLTIMOS20 mensajes (orden desc + reverse).
- **RLS de chat_historial**: solo tenía SELECT+INSERT; la migración `20261219_chat_feedback_y_purga` añade `GRANT UPDATE (feedback)` (por columna: solo se puede valorar, no reescribir) y DELETE (derecho de supresión). Ejecutarla con `scripts/run-sql-pg.ts`.
- Nunca loguear claves ni cuerpos de respuesta (pueden llevar NIF e importes): solo el código HTTP y el slot.

## Deploy (Vercel)
- **Regla de flujo de trabajo**: al terminar CADA cambio → `git add -A` + `commit` + `push origin master` **sin esperar confirmación** (es un proyecto de portafolio, no para clientes finales: se despliega solo en Vercel y así siempre está la última versión en https://mantigestor.vercel.app)
- **Repositorio**: `github.com/JorgeMantinan/mantigestor`
- **Vercel Project**: conectado a GitHub, auto-deploy en cada push a master
- **Root Directory**: `apps/web` (configurado en Dashboard, no en vercel.json)
- **Build Command**: `cd ../.. && npx turbo build --filter=web`
- **Output Directory**: `.next`
- **Install Command**: `cd ../.. && pnpm install`
- **Env vars**: todas las del `.env.local` configuradas en Vercel (Production)
- Sin vercel.json en repo (se configuró vía Dashboard para evitar errores de parsing)

## Comandos útiles
```bash
pnpm dev              # Arrancar todo en dev
pnpm --filter=web build   # Build producción web (80 páginas +70 rutas API, 0 errores)
pnpm --filter=web test   # Tests vitest web (241)
pnpm --filter=utils test # Tests vitest utils (fiscal,408)
pnpm --filter=database exec -- dotenv -e ../../.env.local -- prisma db execute --file prisma/migrations/20260825_multi_persona.sql  # Migración multi-persona
pnpm db:push          # Push schema a Supabase
pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/<x>/migration.sql  # Ejecutar SQL multi-sentencia (DO $$)
pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/rls-audit.ts  # Auditar RLS de todas las tablas
pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/diagnostico-ia.ts  # IA: ¿falla algún proveedor? (llamadas/fallos por slot, uso del chat, errores #z1)
pnpm db:generate      # Regenerar Prisma client
pnpm typecheck        # TypeScript check global
pnpm --filter=web lint    # Lint web
git add -A; git commit -m "msg"; git push origin master  # Deploy a Vercel
```

## Enlaces Supabase
- Google OAuth: configurado ✅
- Azure/Outlook OAuth: no se usa (botón eliminado de login/registro; solo Google)
- Todas las credenciales en `.env.local` raíz ✅

## Crons y email (Vercel / Resend)
- **`vercel.json` DEBE vivir en `apps/web/`** (dentro del Root Directory): si está en la raíz del repo Vercel NO lo lee y **ningún cron se registra** (así estuvo hasta 2026-10-07:9 crons muertos desde septiembre → verificar tras cambios: `vercel crons list` debe mostrar los14 y `vercel logs <url> --since 12h`)
- **Probar crons SIEMPRE con `vercel crons run /api/cron/<ruta> --scope manti`** (dispara como Vercel, con su cabecera real). Un `curl` con el valor de `vercel env pull` da 401 SIEMPRE: el `CRON_SECRET` que ve el runtime (48 chars) no coincide con el del almacén (11 chars) — Vercel inyecta el suyo en la invocación. `verificarCron` además normaliza comillas de ambos lados
- **Resend sin dominio verificado**: solo puede enviar desde `onboarding@resend.dev` y **solo al email de la cuenta Resend** (`jorgemantinanmontero@gmail.com`). Cualquier email a otros destinatarios → 403 hasta verificar un dominio en resend.com/domains (añadir después `EMAIL_FROM` en Vercel). Los crons usan `EMAIL_FROM || onboarding@resend.dev`
- Backups por usuario (JSON: facturas/documentos/suscripciones/notificaciones): `auto-backup` (diario 03:00 → CSV al bucket privado `backups` + notificación) y `backup-semanal` (dom 02:00 → JSON al bucket + **adjunto por email**; omite destinatarios `.test`/`.local`)
- **Retención del chat (RGPD)**: `purgar-chat` (diario 04:00) borra las conversaciones anteriores a `CHAT_HISTORIAL_DIAS` (por defecto90) y las memorias (`perfiles.chatResumen`) más antiguas que ese corte. El usuario puede borrar SU historial con `DELETE /api/ai/chat` (botón "Limpiar historial" del chat, en2 clics)
- **Resumen semanal** (lunes 06:30): facturas de los últimos7 días + próximos vencimientos +3 plazos fiscales, por usuario. Respeta `preferencias_notificaciones` (`lib/email-enviable.ts` → `puedeEnviarResumen`), omite dominios de prueba (`esEmailEnviable`) y **no envía nada a quien no tenga qué contar**
- **Resumen diario** (07:15): a los de **`RESUMEN_DIARIO_CORREOS`** (lista blanca; vacío = desactivado): facturas de hoy, vencimientos de hoy y plazos de hoy/mañana. Tampoco envía si no hay novedades
- **Aviso de umbral de IVA** (diario 07:45): `netoIVATrimestre()` (misma fórmula que el asistente) y, si supera `IVA_AVISO_EUR` (por defecto500 €), notificación in-app **una sola vez por trimestre** + email opcional. Para qué: el IVA recaudado es de Hacienda, hay que apartarlo antes del modelo
- **Recordatorios de facturas** (diario 08:00): cubren **ingresos Y gastos** y también las **vencidas** (hasta30 días); el contenido de la notificación es **texto legible** (antes guardaba el uuid y el dropdown lo mostraba tal cual) y la dedup es por `número —` + estado, así se vuelve a avisar cuando una factura entra en mora. El **push** solo sale para lo avisado hoy o lo que vence hoy/mañana (antes spameaba a diario)
- **Aprendizaje del asistente** (lunes 05:30): `ia-aprendizaje` pide al modelo que analice los👍/👎 de30 días (mínimo3) y guarda su informe en `ia_aprendizajes` (tabla con SELECT para sesión, INSERT solo service_role; se conservan las últimas10); el chat lo inyecta en el prompt (`extras.aprendizaje`) si tiene ≤60 días → **el asistente mejora solo cada semana**
- **A quién se le envía correo** (`lib/email-enviable.ts`): `esEmailEnviable` rechaza cualquier dominio con etiqueta reservada (`test`, `local`, `invalid`, `example`, `localhost`) → quedan fuera **las cuentas demo (`demo@mantigestor.local`) y de E2E (`…@test.mantigestor.dev`)**; `EMAILS_DE_PRUEBA` (env, coma-separated) es la lista blanca para recibir de todas formas en una bandeja real y probar plantillas

## Estado del proyecto
- **80 páginas +70 rutas API, 0 errores de build.** Prácticamente todo el MVP implementado.
- Stripe integrado (checkout, portal, webhook) — opcional, si faltan env vars muestra "Próximamente"
- OCR de facturas con Anthropic Claude API — botón "Escanear factura con IA" auto-rellena formulario
- Subida de archivos con dropzone + validación + progreso
- Notificaciones en header (dropdown con badge)
- Loading/Error states en todas las rutas
- Tasas de cambio en tiempo real (Frankfurter API + fallback hardcoded)
- SEO metadata en layouts y root page
- Rate limiting en53/70 API routes (in-memory, Upstash opcional;14 crons con `CRON_SECRET`,1 webhook con firma y2 rutas `facturas/[id]` sin rate limit)
- Middleware con graceful fallback si faltan NEXT_PUBLIC_SUPABASE_URL/KEY
- **Deploy en Vercel funcional** (Root Directory: apps/web)
- **Todos los inserts corregidos**: id explícito con `crypto.randomUUID()` en todas las tablas Prisma-managed
- **Registro de perfil fijo**: ahora incluye `userId` para que las consultas por `userId` funcionen correctamente
- **Tooltips en calculadoras**: las calculadoras tienen `LabelConAyuda` + guías `GUIA_*` en `lib/fiscal/guia-fiscal.ts`
- **Pre-relleno de datos reales**: `cargarDatosReales()` auto-carga y rellena calculadoras 100, 111, 309, 349 (baseGeneral, pagosFraccionados, bases IVA, operaciones intracomunitarias)
- **Modelos fiscales implementados**: 036/037, 100, 111, 115, 117, 123, 130, 131, 143, 145, 151, 170, 179, 180, 182, 184, 189, 190, 193, 194, 200, 202, 210, 211, 216, 220, 222, 232, 233, 236, 282, 296, 303, 309, 345, 347, 349, 369, 390, 600, 714, 720, 721, **+ calculadora Plusvalía municipal (IIVTNU)** (cada uno: utils en `packages/utils/src/fiscal/`, calculadora UI, test, guía y export PDF)
- **Export PDF**: botón `BotonPDF` en todos los modelos fiscales (id `pdf-modelo-XXX` en el wrapper `<div>`)
- **Deep-link a calculadoras**: `/fiscal?seccion=<clave>` abre directamente una calculadora/modelo (se valida contra `SECCIONES_CALCULADORAS`/`SECCIONES_MODELOS`/`SECCIONES_UTILIDADES`). El sidebar tiene el grupo "Modelos rápidos" con accesos a 303/130/111/100/RETA.
- **Calc 390 auto**: `Calculadora390` auto-genera el resumen anual IVA desde las facturas del año (`resultadosIvaAnuales` + `calcularModelo390`), con export CSV.
- **Dark mode desplegables**: `color-scheme: dark` en `.dark` de `globals.css` + `select`/`select option` con `bg-background text-foreground` (corrige popups de `<select>` nativos en modo oscuro)
- **Auto-relleno 130/303**: `cargarDatosReales()` calcula también `baseSop21/10/4` (bases IVA soportadas), `base130Ingresos`, `base130Gastos` y `retencionesNomina` para pre-rellenar los modelos 130 y 303 desde facturas/nóminas
- **Recordatorios de plazos**: `useFiscalReminders` (cliente) crea notificaciones in-app de vencimientos futuros (≤15 días) al cargar sesión; cron `/api/cron/recordatorios-plazos` envía email (Resend) a usuarios con vencimientos HOY/MAÑANA. Cron configurado en `vercel.json` (`0 7 * * *`).

## Multi-persona (gestión de otras personas)
- Nueva tabla `perfil_asociado` (ownerUserId, perfilId, rol) — gestiones de otras personas (cónyuge, madre, etc.)
- `resolvePerfilActivo()` helper que lee el header `x-perfil-activo`
- `PersonaActivaProvider` context + hook `usePersonaActiva()`
- 3 API routes: `/api/fiscal/mis-personas`, `/api/fiscal/asociar-persona`, `/api/fiscal/desasociar-persona`
- Persona selector dropdown en Header + badge en Sidebar
- Página de gestión: `/ajustes/personas`
- RLS: funciones SQL `perfiles_accesibles()` + `es_gestor_del_perfil()`, acceso gestor en 7 tablas
- Email de invitación vía Resend al asociar (link `/register?invitado=true&email=...`)
- Registro invitado: adopta perfil pendiente (`userId: pending:email`)
## NOTA IMPORTANTE
- No hacer llamadas a createClient() o createServerClient() durante SSR/prerenderizado de Next.js. Usar lazy initialization (useCallback o dynamic imports) en componentes cliente que renderizan en servidor.
- Middleware usa `createServerClient` de `@supabase/ssr` con guard check de env vars para evitar crash en build/dev
- `.env.local` raíz se carga via `dotenv -e ../../.env.local` en los scripts de `apps/web/package.json`
- Stripe es **opcional** — todo el build funciona sin sus variables. Misma filosofía para cualquier integración externa.
