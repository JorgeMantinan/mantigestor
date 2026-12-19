-- =============================================================
-- Aprendizaje del asistente (#o): análisis semanal de las valoraciones.
--
-- · service_role escribe (el cron semanal) y lee.
-- · authenticated solo LEE (el chat lo inyecta en su prompt); sin policy
--   de INSERT/UPDATE/DELETE ningún usuario puede tocarlo.
--
-- Idempotente. Ejecutar con:
--   pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/20261219_ia_aprendizajes_rls/migration.sql
-- =============================================================

ALTER TABLE public.ia_aprendizajes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ia_aprendizajes FROM PUBLIC;
REVOKE ALL ON public.ia_aprendizajes FROM anon;
GRANT SELECT ON public.ia_aprendizajes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ia_aprendizajes TO service_role;

DROP POLICY IF EXISTS "ia_aprendizajes_select_authenticated" ON public.ia_aprendizajes;
CREATE POLICY "ia_aprendizajes_select_authenticated" ON public.ia_aprendizajes
  FOR SELECT USING (auth.uid() IS NOT NULL);
