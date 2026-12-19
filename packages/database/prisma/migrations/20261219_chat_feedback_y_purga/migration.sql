-- =============================================================
-- #18 Feedback (👍/👎) del asistente y #22 borrado del historial (RGPD)
--
-- chat_historial solo tenía SELECT + INSERT:
--   · sin UPDATE no se puede guardar el feedback de una respuesta,
--   · sin DELETE no se puede cumplir el derecho de supresión.
-- El UPDATE va limitado a la columna "feedback" (GRANT por columna):
-- el usuario solo puede valorar, no reescribir su historial.
--
-- Idempotente. Ejecutar con:
--   pnpm --filter=database exec -- dotenv -e ../../.env.local -- tsx scripts/run-sql-pg.ts prisma/migrations/20261219_chat_feedback_y_purga/migration.sql
-- (NO con prisma db execute: rompe con dollar-quotes)
-- =============================================================

GRANT UPDATE (feedback) ON public.chat_historial TO authenticated;
GRANT DELETE ON public.chat_historial TO authenticated;
GRANT ALL ON public.chat_historial TO service_role;

DROP POLICY IF EXISTS "chat_historial_update_feedback" ON public.chat_historial;
CREATE POLICY "chat_historial_update_feedback" ON public.chat_historial
  FOR UPDATE USING (
    auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  ) WITH CHECK (
    auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  );

DROP POLICY IF EXISTS "chat_historial_delete_own_or_gestor" ON public.chat_historial;
CREATE POLICY "chat_historial_delete_own_or_gestor" ON public.chat_historial
  FOR DELETE USING (
    auth.uid()::text = "perfilId"
    OR public.es_gestor_del_perfil(auth.uid()::text, "perfilId")
  );
