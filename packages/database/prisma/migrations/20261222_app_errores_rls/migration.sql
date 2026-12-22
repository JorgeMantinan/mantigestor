-- =============================================================
-- Errores de la app (#z1): tabla de diagnóstico para el admin.
--
-- · INSERT: cualquier sesión (el perfilId puede ser NULL cuando lo graba
--   el servidor sin contexto de usuario); si lleva perfilId debe ser suyo.
-- · SELECT/DELETE: solo service_role → un usuario NUNCA puede leer los
--   errores (ni los) de otros.
--
-- Idempotente. Ejecutar con:
--   pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/20261222_app_errores_rls/migration.sql
-- =============================================================

ALTER TABLE public.app_errores ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.app_errores FROM PUBLIC;
REVOKE ALL ON public.app_errores FROM anon;
GRANT INSERT ON public.app_errores TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_errores TO service_role;

DROP POLICY IF EXISTS "app_errores_insert" ON public.app_errores;
CREATE POLICY "app_errores_insert" ON public.app_errores
  FOR INSERT WITH CHECK (
    "perfilId" IS NULL
    OR auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  );
