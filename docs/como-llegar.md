# «¿Cómo llego?»: de un punto a otro con un colectivo

La pantalla «¿Cómo llego?» de la app del pasajero (`/como-llegar`) responde
qué colectivo tomar, dónde subirse y dónde bajarse para ir de un lugar a otro.
Usa el [catálogo de recorridos reales](catalogo-recorridos.md), así que sirve
aunque la línea todavía no use la aplicación. Si la línea sí la usa, ofrece
«Ver dónde viene» y lleva al mapa con sus autos.

| | |
|---|---|
| Web | `web/src/pasajero/ComoLlegar.tsx` |
| API | `GET /api/como-llegar/lugares?texto=` y `GET /api/como-llegar/opciones?desde_latitud=&desde_longitud=&hasta_latitud=&hasta_longitud=` (exigen sesión) |
| Código | `api/src/modulos/como-llegar/` (reglas puras en `reglas-viaje.ts`) |
| Pruebas | `reglas-viaje.spec.ts`, `geocodificador.servicio.spec.ts`, `api/test/como-llegar.e2e-spec.ts`, `web/test/como-llegar.test.ts` y dos pruebas en `web/e2e/pasajero.spec.ts` |

## Cómo se calcula

1. **Desde y hasta.** El punto de partida es la ubicación de la persona (con su
   permiso) o un lugar buscado; el destino es un lugar buscado. Si la búsqueda
   no lo encuentra, se elige moviendo el mapa bajo un alfiler.
2. **Líneas candidatas.** Para cada línea y sentido del catálogo se toma el
   punto del recorrido más cercano al origen y el más cercano al destino, los
   dos a menos de **800 m** a pie, y el de bajada tiene que venir después del
   de subida (una sola consulta SQL con `DISTINCT ON`).
3. **Tiempo.** Caminata a 4,5 km/h (75 m por minuto) más el viaje en colectivo
   a 25 km/h, la misma velocidad que usan los minutos de llegada. No incluye la
   espera, y la pantalla lo dice.
4. **Agrupar.** Las líneas que se toman y se dejan a menos de **150 m** son la
   misma opción para la persona: se muestran juntas («4022, 4019, 4008 y 6
   más»). Se muestran hasta 5 opciones, de la más rápida a la más lenta.
5. **Caminar.** Si el destino está a menos de **400 m**, no propone colectivo.
   La caminata se describe en línea recta (metros y hacia dónde) y cada tramo
   tiene un enlace a Google Maps a pie, que abre la persona si quiere ver las
   calles.

Ejemplo con los datos reales: de la Plaza de Puente Alto a Vicuña Mackenna en
La Florida, la primera opción junta 9 líneas que paran en el mismo lugar
(4022, 4019, 4008, 4018, 4036, 4017, 4028, 4035 y 4058): 90 m a pie, 10,3 km
en colectivo y 300 m a pie, unos 31 minutos. La consulta tarda unos 0,1 s.

**Límites de esta versión:** un solo colectivo (sin trasbordos) y caminata en
línea recta. Los trasbordos quedan como mejora futura.

## Buscador de direcciones (OpenStreetMap)

Las direcciones las busca el **servidor** en Nominatim, el buscador de
OpenStreetMap, cumpliendo su [política de uso](https://operations.osmfoundation.org/policies/nominatim/):

- se busca solo al tocar «Buscar», nunca letra por letra;
- como máximo una petición por segundo, en fila, desde el servidor;
- la misma búsqueda queda guardada 24 h (hasta 500 búsquedas en memoria);
- se identifica con un User-Agent propio y, si se configura, un correo de
  contacto (`NOMINATIM_CONTACTO`);
- la pantalla muestra «Direcciones: © colaboradores de OpenStreetMap» cuando
  hay resultados suyos (licencia ODbL).

Si Nominatim no responde en 4 s, la búsqueda sigue con los terminales del
catálogo y la persona puede elegir el punto en el mapa: la pantalla funciona
sin internet hacia afuera. Con `GEOCODIFICADOR=desactivado` no se consulta
Nominatim (así corren las pruebas automáticas).

### Faltas de ortografía (Parte 20)

En las pruebas de usabilidad del 08-12-2026 una persona de más de 50 años no
logró buscar su destino porque «todo debe tener las letras perfectas». Ahora,
si una búsqueda no encuentra nada, el servidor corrige cada palabra que no
existe por la más parecida de un vocabulario propio y busca otra vez:

- el vocabulario sale del catálogo del MTT (calles de los recorridos, comunas y
  terminales, unas 2.200 palabras) más palabras comunes de lugares («hospital»,
  «plaza», «metro», «consultorio»…); se lee una vez y se renueva cada 24 h;
- se permite 1 letra distinta en palabras de 4 o 5 letras y 2 en las más
  largas, contando las letras cambiadas de lugar («hopsital»);
- no se corrigen números ni palabras de menos de 4 letras;
- la pantalla avisa: «No encontramos «plasa puente alto» tal cual. Te
  mostramos lo que encontramos para «plaza puente alto»».

Ejemplos verificados con el catálogo real: «plasa puente alto», «ospital
sotero del rio», «consha y toro», «vicuna makena», «tobalava» y «eyzaguire»
se corrigen; «Gabriela Mistral» (bien escrita) no se toca. Código:
`api/src/modulos/como-llegar/corrector.ts`.

### Decir el lugar y lugares elegidos antes (Parte 20)

Para quien no sabe o no puede escribir en el teléfono:

- **«Decir el lugar»:** usa el dictado del navegador (`SpeechRecognition`, en
  Chrome de Android y en Safari), en español de Chile. Lo dicho se escribe en el
  buscador y se busca solo, con el mismo corrector. Si el navegador no puede
  dictar, el botón no aparece. Código: `web/src/comun/dictado.ts`.
  - El audio lo procesa el servicio de dictado del navegador (Google o Apple),
    como en el teclado del teléfono; la app recibe solo el texto. Lo explica
    «Cómo usamos tus datos».
  - El servidor permite el micrófono solo al propio sitio
    (`Permissions-Policy: microphone=(self)` en el `Caddyfile`).
- **«Elegiste antes»:** los últimos 4 lugares elegidos, como botones, para no
  escribirlos otra vez. Se guardan solo en el teléfono, con la cuenta que los
  eligió, y se borran al cerrar sesión. No se guarda «Tu ubicación» ni un punto
  del mapa. Código: `web/src/pasajero/recientes.ts`.

## Datos personales y seguridad

- A Nominatim viaja **solo el texto buscado**, nunca la ubicación ni la cuenta
  de la persona.
- La ubicación se usa para calcular y **no se guarda** en las bases. En la
  dirección de la página queda redondeada a 4 decimales (unos 10 m).
- Las búsquedas se validan en el servidor (3 a 80 caracteres; letras, números
  y `. , ' ° # -`) y las coordenadas, dentro de Chile; un viaje de más de
  60 km se rechaza.
- Límites propios además del general: 20 búsquedas y 30 consultas de viaje por
  minuto.
- La web solo enlaza a `https://www.google.com/maps/dir/?…`, aunque la API
  entregue otra cosa.
