-- Retirar el modo simple sin borrar cursos, matrículas ni calificaciones.
-- Restaurar PERSONAL_DEFAULT_MODULES únicamente si el menú estaba vacío.
UPDATE "institutions"
SET "settings" = ("settings" - 'classroomMode') ||
  CASE WHEN "settings"->'modules' = '[]'::jsonb THEN
    '{"modules":["academic","enrollment","activities","grades","attendance","tasks","schedules","calendar","reports","branding"]}'::jsonb
  ELSE '{}'::jsonb END
WHERE "settings"->>'accountType' = 'personal'
  AND "settings"->>'classroomMode' = 'simple';
