-- =============================================================
-- Latido de los crons (#s): tabla de diagnóstico de plataforma.
-- Solo service_role (la escribe verificarCron y la lee el panel admin);
-- RLS habilitada SIN policies + revocación → usuario normal no puede
-- ni leer ni escribir.
--
-- Idempotente. Ejecutar con:
--   pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/20261221_cron_heartbeats_rls/migration.sql
-- =============================================================

ALTER TABLE public.cron_heartbeats ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.cron_heartbeats FROM PUBLIC;
REVOKE ALL ON public.cron_heartbeats FROM anon;
REVOKE ALL ON public.cron_heartbeats FROM authenticated;

GRANT SELECT, INSERT, DELETE ON public.cron_heartbeats TO service_role;
