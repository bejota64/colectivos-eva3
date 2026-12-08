-- =====================================================================
-- Migracion 001 (EVA 4): cada trazado guarda la linea del catalogo de la
-- que salio (hallazgo H-03: la linea real 9001 aparecia como «usa la
-- aplicacion» porque solo se comparaba el numero con el trazado ficticio).
--
-- Solo hace falta en una base creada antes de este cambio, como la del
-- servidor. Una base nueva ya la trae (inicio/07_administracion.sql).
-- Se puede ejecutar mas de una vez. Correr con la cuenta duena:
--   docker compose exec -T postgres sh -c \
--     'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
--     < bd/postgres/migraciones/001_trazado_linea_catalogo.sql
-- =====================================================================

BEGIN;

ALTER TABLE trazados ADD COLUMN IF NOT EXISTS linea_catalogo_id integer REFERENCES catalogo_lineas (id);

-- Trazados ya creados desde el panel: su recorrido es una copia exacta del
-- catalogo, asi que se reconocen comparando los puntos de ida y de vuelta.
-- El trazado ficticio 9001 no calza con ninguna linea y queda vacio.
UPDATE trazados t
   SET linea_catalogo_id = c.id
  FROM catalogo_lineas c
 WHERE t.linea_catalogo_id IS NULL
   AND (SELECT count(*) FROM catalogo_puntos cp WHERE cp.linea_id = c.id) >= 4
   AND (SELECT count(*) FROM catalogo_puntos cp WHERE cp.linea_id = c.id)
     = (SELECT count(*) FROM puntos_ruta pr JOIN sentidos s ON s.id = pr.sentido_id WHERE s.trazado_id = t.id)
   AND NOT EXISTS (
         SELECT cp.sentido, cp.orden, cp.latitud, cp.longitud
           FROM catalogo_puntos cp WHERE cp.linea_id = c.id
         EXCEPT
         SELECT s.sentido, pr.orden, pr.latitud, pr.longitud
           FROM puntos_ruta pr JOIN sentidos s ON s.id = pr.sentido_id
          WHERE s.trazado_id = t.id);

-- Misma funcion que en inicio/07_administracion.sql, ahora guarda la linea.
-- CREATE OR REPLACE conserva los permisos (GRANT EXECUTE) que ya tenia.
CREATE OR REPLACE FUNCTION administrar_crear_trazado(
    p_administrador uuid,
    p_codigo text,
    p_nombre text,
    p_comuna text,
    p_representante uuid,
    p_linea_catalogo integer,
    p_origen text,
    p_destino text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_trazado uuid;
    v_ida uuid;
    v_vuelta uuid;
    v_puntos_ida integer;
    v_puntos_vuelta integer;
BEGIN
    PERFORM exigir_administrador(p_administrador);

    PERFORM 1 FROM usuarios
     WHERE id = p_representante AND rol = 'representante' AND activo AND eliminado_en IS NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'El representante no existe o no esta activo' USING ERRCODE = '22023';
    END IF;

    SELECT count(*) FILTER (WHERE sentido = 'ida'), count(*) FILTER (WHERE sentido = 'vuelta')
      INTO v_puntos_ida, v_puntos_vuelta
      FROM catalogo_puntos WHERE linea_id = p_linea_catalogo;
    IF v_puntos_ida < 2 OR v_puntos_vuelta < 2 THEN
        RAISE EXCEPTION 'La linea del catalogo no tiene su recorrido dibujado en ambos sentidos'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO trazados (codigo, nombre, comuna, representante_id, linea_catalogo_id)
    VALUES (btrim(p_codigo), btrim(p_nombre), btrim(p_comuna), p_representante, p_linea_catalogo)
    RETURNING id INTO v_trazado;

    INSERT INTO sentidos (trazado_id, sentido, origen, destino)
    VALUES (v_trazado, 'ida', btrim(p_origen), btrim(p_destino))
    RETURNING id INTO v_ida;
    INSERT INTO sentidos (trazado_id, sentido, origen, destino)
    VALUES (v_trazado, 'vuelta', btrim(p_destino), btrim(p_origen))
    RETURNING id INTO v_vuelta;

    INSERT INTO puntos_ruta (sentido_id, orden, latitud, longitud, distancia_acumulada_m)
    SELECT CASE p.sentido WHEN 'ida' THEN v_ida ELSE v_vuelta END,
           p.orden, p.latitud, p.longitud, p.distancia_acumulada_m
      FROM catalogo_puntos p
     WHERE p.linea_id = p_linea_catalogo;

    RETURN v_trazado;
END;
$$;

COMMIT;

SELECT codigo, linea_catalogo_id FROM trazados ORDER BY codigo;
