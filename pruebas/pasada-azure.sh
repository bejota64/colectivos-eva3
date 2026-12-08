#!/usr/bin/env bash
# =====================================================================
# Pasada de pruebas contra el servidor publicado en Azure (EVA 4).
#
# Corre, en este orden y sin atacar el servidor:
#   1. revision de seguridad desde afuera (27 comprobaciones);
#   2. la coleccion de Postman con Newman (52 peticiones, ~200 pruebas);
#   3. Lighthouse en las tres apps, como celular;
#   4. OWASP ZAP pasivo (necesita Docker Desktop abierto).
#
# La prueba de penetracion completa NO se corre aqui: crea cuentas y datos
# y provoca bloqueos. Se hizo contra una copia local identica
# (pruebas/README.md, seccion 5).
#
# Uso (Git Bash, en la carpeta del repositorio):
#   bash pruebas/pasada-azure.sh
#
# Pide la clave de las cuentas de prueba sin mostrarla y no la guarda en
# ningun archivo. Necesita Node (npx), curl, openssl y Google Chrome;
# Docker solo para ZAP. Dura unos 10 minutos.
#
# Resultados: pruebas/resultados/azure-AAAAMMDD-HHMM/, con resumen.txt.
#
# Para ensayarlo contra una copia local:
#   DOMINIO=localhost ENTORNO=local INSEGURO=1 bash pruebas/pasada-azure.sh
# =====================================================================
set -u

DOMINIO="${DOMINIO:-colectivos-inacap.chilecentral.cloudapp.azure.com}"
ENTORNO="${ENTORNO:-azure}"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
CARPETA="$RAIZ/pruebas/resultados/azure-$(date +%Y%m%d-%H%M)"
[ "$ENTORNO" = "azure" ] || CARPETA="$RAIZ/pruebas/resultados/$ENTORNO-$(date +%Y%m%d-%H%M)"
RESUMEN="$CARPETA/resumen.txt"
CURL_OPC=(-s --max-time 15)
NEWMAN_OPC=(--color off)
if [ "${INSEGURO:-0}" = "1" ]; then
  CURL_OPC+=(-k)
  NEWMAN_OPC+=(--insecure)
fi

mkdir -p "$CARPETA"
anotar() { echo "$*" | tee -a "$RESUMEN"; }

anotar "Pasada de pruebas contra https://$DOMINIO"
anotar "Fecha: $(date '+%d-%m-%Y %H:%M')"
anotar ""

# --- 0. El servidor responde ------------------------------------------
codigo=$(curl "${CURL_OPC[@]}" -o /dev/null -w '%{http_code}' "https://$DOMINIO/api/salud")
if [ "$codigo" != "200" ]; then
  anotar "El servidor no responde (/api/salud dio HTTP $codigo). Revisa que este publicado y vuelve a intentar."
  exit 1
fi
anotar "0. /api/salud responde 200"

if [ -z "${CLAVE_DEMO:-}" ]; then
  read -rsp "Clave de las cuentas de prueba (no se muestra ni se guarda): " CLAVE_DEMO
  echo
fi

# --- 1. Seguridad del servidor, desde afuera ---------------------------
echo
echo "1/4 Seguridad del servidor..."
bash "$RAIZ/pruebas/seguridad/revisar-servidor.sh" "$DOMINIO" > "$CARPETA/1-seguridad.txt" 2>&1
anotar "1. Seguridad del servidor: $(tail -n 1 "$CARPETA/1-seguridad.txt")"

# --- 2. Coleccion de Postman con Newman --------------------------------
echo "2/4 Coleccion de Postman (Newman)..."
npx --yes -p newman@6 -p newman-reporter-htmlextra@1 newman run \
  "$RAIZ/pruebas/postman/Colectivos-EVA4.postman_collection.json" \
  -e "$RAIZ/pruebas/postman/$ENTORNO.postman_environment.json" \
  --env-var "clave_demo=$CLAVE_DEMO" \
  "${NEWMAN_OPC[@]}" \
  --reporters cli,htmlextra \
  --reporter-htmlextra-export "$CARPETA/2-postman.html" \
  --reporter-htmlextra-title "Colectivos EVA 4 - API en $DOMINIO" \
  --reporter-htmlextra-skipSensitiveData \
  > "$CARPETA/2-postman.txt" 2>&1
fila() { grep -E "│ +$1 │" "$CARPETA/2-postman.txt" | tr -d '│' | awk '{print $2 " ejecutadas, " $3 " fallidas"}'; }
anotar "2. Postman: peticiones $(fila requests); pruebas $(fila assertions)"
anotar "   $(grep -E 'average response time' "$CARPETA/2-postman.txt" | tr -d '│' | sed -E 's/^ +| +$//g')"
unset CLAVE_DEMO

# La coleccion hace ~50 peticiones; se espera un minuto para no chocar con
# el limite de 100 por minuto por IP durante Lighthouse.
echo "   (esperando 60 s por el limite de peticiones)"
sleep 60

# --- 3. Lighthouse en las tres apps ------------------------------------
echo "3/4 Lighthouse..."
anotar "3. Lighthouse (celular): rendimiento / accesibilidad / buenas practicas"
for pagina in "pasajero:/" "conductor:/conductor/" "panel:/panel/"; do
  nombre="${pagina%%:*}"
  ruta="${pagina#*:}"
  base="$CARPETA/3-lighthouse-$nombre"
  npx --yes lighthouse@12 "https://$DOMINIO$ruta" --quiet \
    --chrome-flags="--headless=new ${LH_EXTRA:-} $([ "${INSEGURO:-0}" = "1" ] && echo --ignore-certificate-errors)" \
    --only-categories=performance,accessibility,best-practices \
    --output=json --output=html --output-path="$base" > "$base.txt" 2>&1
  if [ -f "$base.report.json" ]; then
    # shellcheck disable=SC2016 # el $ es de JavaScript, no de bash
    puntajes=$(node -e '
      const r = require(process.argv[1]);
      const p = (c) => Math.round((r.categories[c].score ?? 0) * 100);
      console.log(`${p("performance")} / ${p("accessibility")} / ${p("best-practices")}`);
    ' "$base.report.json")
    anotar "   $ruta  $puntajes"
  else
    anotar "   $ruta  no se pudo medir (revisa 3-lighthouse-$nombre.txt; necesita Google Chrome)"
  fi
done

# --- 4. OWASP ZAP pasivo -----------------------------------------------
echo "4/4 OWASP ZAP pasivo..."
if docker info > /dev/null 2>&1; then
  if [ "$DOMINIO" = "localhost" ]; then
    anotar "4. ZAP: se omite contra localhost (el contenedor no ve tu localhost)"
  else
    MSYS_NO_PATHCONV=1 docker run --rm -v "$(cd "$CARPETA" && (pwd -W 2>/dev/null || pwd)):/zap/wrk:rw" \
      ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t "https://$DOMINIO" -r 4-zap.html > "$CARPETA/4-zap.txt" 2>&1
    anotar "4. ZAP: $(grep -E '^FAIL-NEW' "$CARPETA/4-zap.txt" | tr '\t' ' ')"
  fi
else
  anotar "4. ZAP: se omite (Docker Desktop no esta abierto). Abrelo y corre solo la seccion 2 de pruebas/README.md"
fi

anotar ""
anotar "Resultados en: $CARPETA"
echo
echo "Listo. Comprime la carpeta $(basename "$CARPETA") y mandasela a quien arma los resultados."
