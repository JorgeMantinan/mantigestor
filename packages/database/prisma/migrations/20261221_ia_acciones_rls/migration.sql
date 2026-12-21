-- =============================================================
-- Acciones ejecutadas por el asistente (#x): auditoría + deshacer.
--
-- El INSERT lo hace la ruta del chat tras confirmar el usuario; el SELECT y
-- el DELETE los hace el propio usuario (o su gestor) para listarlas y
-- deshacerlas. Sin UPDATE: una acción registrada no se reescribe.
--
-- Idempotente. Ejecutar con:
--   pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/20261221_ia_acciones_rls/migration.sql
-- =============================================================

ALTER TABLE public.ia_acciones ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON public.ia_acciones TO authenticated;
GRANT ALL ON public.ia_acciones TO service_role;

DROP POLICY IF EXISTS "ia_acciones_select_own_or_gestor" ON public.ia_acciones;
CREATE POLICY "ia_acciones_select_own_or_gestor" ON public.ia_acciones
  FOR SELECT USING (
    auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  );

DROP POLICY IF EXISTS "ia_acciones_insert_own_or_gestor" ON public.ia_acciones;
CREATE POLICY "ia_acciones_insert_own_or_gestor" ON public.ia_acciones
  FOR INSERT WITH CHECK (
    auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  );

DROP POLICY IF EXISTS "ia_acciones_delete_own_or_gestor" ON public.ia_acciones;
CREATE POLICY "ia_acciones_delete_own_or_gestor" ON public.ia_acciones
  FOR DELETE USING (
    auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  );
