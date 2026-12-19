-- =============================================================
-- Métricas de la cadena de IA: histórico PERSISTENTE (ia_metricas)
--
-- Diagnóstico de plataforma: solo el administrador lo consulta (a través
-- del cliente service_role). RLS habilitada SIN policies + revocación a
-- anon/authenticated → un usuario normal no puede ni leer ni escribir.
--
-- Idempotente. Ejecutar con:
--   pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/20261219_ia_metricas_rls/migration.sql
-- =============================================================

ALTER TABLE public.ia_metricas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ia_metricas FROM PUBLIC;
REVOKE ALL ON public.ia_metricas FROM anon;
REVOKE ALL ON public.ia_metricas FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ia_metricas TO service_role;
