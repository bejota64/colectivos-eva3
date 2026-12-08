#!/usr/bin/env bash
# Vuelve a dibujar los diagramas de docs/uml desde sus fuentes PlantUML.
# Necesita Java 17 o superior, Graphviz (comando dot) y plantuml.jar
# (https://plantuml.com/download). Uso, desde la raiz del repositorio:
#   PLANTUML_JAR=~/plantuml.jar bash docs/uml/fuentes/regenerar.sh
#
# El modelo de datos (10-modelo-de-datos.puml) sale de la base real. Para
# rehacerlo despues de una migracion, con la base local levantada:
#   bash docs/uml/fuentes/regenerar.sh --modelo
set -euo pipefail
cd "$(dirname "$0")"
JAR=${PLANTUML_JAR:-plantuml.jar}

if [ "${1:-}" = "--modelo" ]; then
  tmp=$(mktemp -d)
  cd ../../../despliegue
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d colectivos -At -F "|"' > "$tmp/columnas.txt" <<'SQL'
SELECT c.table_name, c.ordinal_position, c.column_name, c.data_type, c.udt_name, c.is_nullable
FROM information_schema.columns c JOIN information_schema.tables t
  ON t.table_name = c.table_name AND t.table_schema = c.table_schema
WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' ORDER BY 1, 2;
SQL
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d colectivos -At -F "|"' > "$tmp/restricciones.txt" <<'SQL'
SELECT conrelid::regclass, contype, conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE connamespace = 'public'::regnamespace AND contype IN ('p', 'f', 'u') ORDER BY 1, 2, 3;
SQL
  cd - > /dev/null
  python3 generar-modelo-de-datos.py "$tmp" > 10-modelo-de-datos.puml
  rm -rf "$tmp"
fi

java -DPLANTUML_LIMIT_SIZE=12000 -jar "$JAR" -tsvg -o .. '[0-9]*.puml'
echo "Listo: docs/uml/*.svg"
