-- =====================================================================
-- Migracion 002 (EVA 4): flujo nuevo de avisos. El conductor marca la
-- subida y la bajada de cada grupo con su codigo (100, 200...).
--
-- Solo hace falta en una base creada antes de este cambio, como la del
-- servidor. Una base nueva ya lo trae (inicio/01_esquema.sql y 03).
-- Se puede ejecutar mas de una vez. Correr con la cuenta duena, dentro
-- del contenedor (lee POSTGRES_API_USUARIO de su entorno):
--   docker compose exec -T postgres sh -c \
--     'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
--     < ../bd/postgres/migraciones/002_flujo_avisos.sql
-- Va junto con bd/mongo/migraciones/002_avisos_solicitud.js.
-- =====================================================================

\getenv api_usuario POSTGRES_API_USUARIO

BEGIN;

ALTER TABLE abordajes ADD COLUMN IF NOT EXISTS codigo smallint;
ALTER TABLE abordajes ADD COLUMN IF NOT EXISTS personas smallint NOT NULL DEFAULT 1;
ALTER TABLE abordajes ADD COLUMN IF NOT EXISTS bajado_en timestamptz;

DO $$
BEGIN
    ALTER TABLE abordajes ADD CONSTRAINT abordajes_codigo_valido
        CHECK (codigo IS NULL OR (codigo BETWEEN 100 AND 900 AND codigo % 100 = 0));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
    ALTER TABLE abordajes ADD CONSTRAINT abordajes_personas_validas CHECK (personas BETWEEN 1 AND 4);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
    ALTER TABLE abordajes ADD CONSTRAINT abordajes_bajada_despues
        CHECK (bajado_en IS NULL OR bajado_en >= abordado_en);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS abordajes_codigo_unico_a_bordo
    ON abordajes (jornada_id, codigo) WHERE bajado_en IS NULL AND codigo IS NOT NULL;

GRANT UPDATE (bajado_en) ON abordajes TO :"api_usuario";

COMMIT;

SELECT column_name, data_type FROM information_schema.columns
 WHERE table_name = 'abordajes' AND column_name IN ('codigo', 'personas', 'bajado_en')
 ORDER BY column_name;
