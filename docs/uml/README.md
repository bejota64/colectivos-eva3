# Diagramas UML

Versión de la EVA 4 (diciembre de 2026). Reemplaza a los diagramas de la Evaluación 4 de Ingeniería de Software, que mostraban el flujo anterior (el pasajero marcaba «me subí»). Todos salen del código de este repositorio: rutas, tablas, reglas y números (30 s, 200 m, 5 km/h, 15 min) son los mismos que usa la API. El modelo de datos se genera desde la base real.

Están escritos como código en PlantUML (`fuentes/`), así que se revisan en los pull request igual que el resto. Las imágenes `.svg` de esta carpeta se rehacen con `bash docs/uml/fuentes/regenerar.sh` (instrucciones dentro del archivo).

| Vista (4+1) | Diagrama | Archivo |
|---|---|---|
| Escenarios | Casos de uso: general, del pasajero, del conductor, y de cuentas y gestión | `01` a `04` |
| Proceso | Diagrama de flujo: pedir un colectivo y viajar (con calles) | `05-flujo-viaje` |
| Física | Despliegue en Azure | `06-despliegue` |
| Desarrollo | Componentes (las dependencias son los `imports` reales de cada módulo) | `07-componentes` |
| Lógica | Clases: cuentas, trazado y flota; operación del viaje | `08`, `09` |
| Lógica | Modelo de datos: PostgreSQL (18 tablas, 24 claves foráneas) y MongoDB (3 colecciones) | `10-modelo-de-datos` |
| Proceso | Secuencias: inicio de sesión con JWT, pedir un colectivo, «¿Cómo llego?», gestión de una queja | `11`, `12`, `13`, `17` |
| Lógica | Estados: solicitud de viaje, jornada, queja, colectivo en el mapa | `14`, `15`, `16`, `18` |

En los casos de uso, el amarillo marca lo nuevo o cambiado en la EVA 4.

## Casos de uso

![Diagrama general de casos de uso](01-casos-de-uso-general.svg)

![Casos de uso del pasajero](02-casos-de-uso-pasajero.svg)

![Casos de uso del conductor](03-casos-de-uso-conductor.svg)

![Casos de uso de cuentas y gestión](04-casos-de-uso-gestion.svg)

### Dónde está cada caso de uso en el código

| CU | Nombre | Actor | Relación | Rutas o archivos |
|---|---|---|---|---|
| CU-01 | Iniciar y cerrar sesión | Usuario | base | `POST /autenticacion/inicio-sesion`, `/renovar`, `/cierre-sesion` |
| CU-02 | Registrarse | Pasajero | base | `POST /autenticacion/registro` |
| CU-03 | Ver colectivos en el mapa | Pasajero | base | `GET /tiempo-real/colectivos`, `GET /trazados/sentidos/:id/recorrido`, `GET /trazados/:id/tarifas` |
| CU-04 | Pedir un colectivo | Pasajero | base | `POST /avisos-espera`, `GET /avisos-espera/actual` |
| CU-05 | Registrar subida y bajada del grupo | Conductor | base | `POST /jornadas/actual/pasajeros/grupos/:codigo/subio` y `/bajo` |
| CU-06 | Calificar o reportar el viaje | Pasajero | base | `POST /abordajes/:id/calificacion` y `/reporte`, `GET /abordajes/mios` |
| CU-07 | Autorizar el uso de la ubicación | Pasajero | extiende CU-04 y CU-18 | `POST` y `DELETE /usuarios/yo/consentimientos/geolocalizacion` |
| CU-08 | Iniciar jornada y transmitir posición | Conductor | base | `GET /flota/vehiculos-disponibles`, `POST /jornadas`, `POST /tiempo-real/posiciones` |
| CU-09 | Ajustar asientos (pasajero sin la app) | Conductor | base | `PATCH /jornadas/actual/asientos` |
| CU-10 | Revisar la demanda | Representante | base | `GET /estadisticas/trazados/:id/demanda` y `/conductores`, `GET /trazados/:id/avisos` |
| CU-11 | Gestionar quejas y felicitaciones | Representante | base | `GET` y `PATCH /trazados/:id/reportes` |
| CU-12 | Gestionar tarifas, autos y conductores | Representante | base | `/trazados/:id/tarifas`, `/vehiculos`, `/conductores` |
| CU-13 | Crear trazados y representantes | Administrador | base | `/administracion/trazados`, `/administracion/representantes` |
| CU-14 | Revisar la auditoría | Administrador | base | `GET /auditoria` |
| CU-15 | Editar perfil o eliminar la cuenta | Usuario (eliminar: solo pasajero) | base | `PATCH /usuarios/yo`, `DELETE /usuarios/yo` |
| CU-16 | Responder solicitudes | Conductor | base | `GET /jornadas/actual/pasajeros`, `POST .../solicitudes/:id/aceptar` y `/rechazar`, `GET /avisos-espera/adelante` |
| CU-17 | Buscar qué colectivo me sirve | Pasajero | base | `GET /catalogo/lineas`, `/lineas/cercanas`, `/lineas/:id`, `/comunas`, `/mapa` |
| CU-18 | Consultar cómo llegar | Pasajero | base | `GET /como-llegar/opciones` |
| CU-19 | Aceptar términos y política de privacidad | Pasajero | incluido en CU-02 | `acepta_terminos` en `registro.dto.ts` |
| CU-20 | Cancelar la solicitud | Pasajero | extiende CU-04 | `DELETE /avisos-espera/actual` |
| CU-21 | Marcar «no estaba» | Conductor | extiende CU-05 | `POST .../grupos/:codigo/no-estaba` |
| CU-22 | Verificar vehículo detenido (Ley 21.377) | — | incluido en CU-05 y CU-09 | `reglas-jornada.ts` (5 km/h) y `solicitudes.servicio.ts` (200 m) |
| CU-23 | Buscar un lugar | Pasajero y OpenStreetMap | incluido en CU-18 | `GET /como-llegar/lugares` |
| CU-24 | Elegir el punto en el mapa | Pasajero | extiende CU-18 | `web/src/pasajero/ComoLlegar.tsx` |
| CU-25 | Cerrar la jornada | Conductor y representante | base | `POST /jornadas/actual/cierre`, `POST /trazados/:id/jornadas/:id/cierre` |
| CU-26 | Cambiar de sentido (regla del terminal) | Conductor | extiende CU-08 | `PATCH /jornadas/actual/sentido` |
| CU-27 | Bloquear la cuenta 15 minutos | — | extiende CU-01 | `intentos.servicio.ts` (5 fallos en 15 min) |
| CU-28 | Exportar a CSV | Representante | extiende CU-10 | `GET /estadisticas/trazados/:id/demanda/csv` y `/reportes/csv` |
| CU-29 | Elegir una línea del catálogo MTT | Administrador | incluido en CU-13 | `administrar_crear_trazado` (`bd/postgres/inicio/07_administracion.sql`) |

Desde la EVA 4 el pasajero ya no registra su subida (el «me subí» de la EVA 3, `POST /abordajes`, se quitó): la marca el conductor con el código del grupo (CU-05), detenido y a 200 m o menos. Así nadie puede inventarse un viaje para calificar o reportar a un conductor.

## Diagrama de flujo

![Diagrama de flujo: pedir un colectivo y viajar](05-flujo-viaje.svg)

## Despliegue

![Diagrama de despliegue](06-despliegue.svg)

## Componentes

![Diagrama de componentes](07-componentes.svg)

## Clases

![Clases: cuentas, trazado y flota](08-clases-cuentas-y-trazado.svg)

![Clases: operación del viaje](09-clases-operacion.svg)

## Modelo de datos

![Modelo de datos](10-modelo-de-datos.svg)

## Secuencias

![Inicio de sesión con JWT](11-secuencia-inicio-sesion.svg)

![Pedir un colectivo](12-secuencia-pedir-colectivo.svg)

![Cómo llego](13-secuencia-como-llegar.svg)

![Gestión de una queja](17-secuencia-gestion-reporte.svg)

## Estados

![Estados de la solicitud de viaje](14-estados-solicitud.svg)

![Estados de la jornada](15-estados-jornada.svg)

![Estados de la queja o felicitación](16-estados-reporte.svg)

![Estados del colectivo en el mapa](18-estados-colectivo-en-el-mapa.svg)
