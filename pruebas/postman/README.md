# Colección de Postman

`Colectivos-EVA4.postman_collection.json` recorre la API publicada con los
cuatro roles: 52 peticiones en 8 carpetas y unas 200 comprobaciones
automáticas. Sirve para mostrar la API funcionando con la base de datos y como
evidencia de pruebas.

| Carpeta | Qué muestra | Casos de uso |
|---|---|---|
| 00 Salud y cabeceras | La API responde y el proxy agrega HSTS, CSP, nosniff y X-Frame-Options | RNF-07, RNF-09 |
| 01 Inicio de sesión | Mensaje genérico ante credenciales malas; token JWT; token de refresco solo en una cookie HttpOnly, Secure y SameSite=Strict; rotación al renovar | CU-01 |
| 02 Accesos bloqueados | Sin sesión, token alterado, rol equivocado, asignación masiva, inyección SQL y trazado ajeno: 401, 403, 400 o 404 | RNF-02 |
| 03 Pasajero: consultas | Trazados, tarifas, recorrido, colectivos que vienen, catálogo del MTT y «¿Cómo llego?» | CU-03, CU-17, CU-18 |
| 04 Viaje completo | El conductor abre jornada y envía posición; el pasajero pide; el conductor acepta, marca la subida (un segundo toque no duplica) y la bajada; el pasajero califica | CU-08, CU-04, CU-16, CU-05, CU-06, CU-25 |
| 05 Representante | Demanda, resumen por conductor sin datos de pasajeros, quejas, tarifas y CSV (máximo 31 días) | CU-10, CU-11, CU-12, CU-28 |
| 06 Administrador | Auditoría de accesos denegados y representantes | CU-13, CU-14 |
| 07 Cierre de sesión | Después de salir, renovar responde 401 | CU-01 |

Además, en todas las peticiones se comprueba que:
- responda en menos de `max_ms` (1.500 ms en local y 2.000 ms en Azure);
- nunca aparezcan hashes de contraseñas ni de tokens;
- no haya errores 5xx.

## Usarla en Postman

1. **Importar:** Import → arrastra los tres archivos de esta carpeta: la colección y los entornos `local` y `azure`.
2. **Elegir entorno:** arriba a la derecha, «Colectivos - Azure».
3. **Escribir la clave:** en el entorno, escribe la clave de las cuentas de prueba en `clave_demo`, en la columna **Current value**. No la pongas en *Initial value*: esa columna se exporta y se sincroniza. La clave puede tener cualquier carácter, también comillas o barras: un script de la colección la escapa antes de ponerla en el cuerpo (variable `clave_demo_json`, Parte 20).
4. **Correr:**
   - una petición: ábrela y toca **Send**;
   - toda la colección: clic derecho en la colección → **Run** → **Run Colectivos**.

Las carpetas dependen de las anteriores: la 01 guarda los tokens que usan las demás. Para una petición suelta, corre primero la carpeta 01.

## Usarla por terminal (Newman)

```bash
read -rsp "Clave de las cuentas de prueba: " CLAVE_DEMO; echo
npx --yes -p newman@6 -p newman-reporter-htmlextra@1 newman run \
  pruebas/postman/Colectivos-EVA4.postman_collection.json \
  -e pruebas/postman/azure.postman_environment.json \
  --env-var "clave_demo=$CLAVE_DEMO" \
  --reporters cli,htmlextra --reporter-htmlextra-skipSensitiveData \
  --reporter-htmlextra-export pruebas/resultados/postman.html
```

`pasada-azure.sh` ya hace esto, junto con las demás pruebas del servidor.

## Cuidados

- Usa `pasajero3` y `conductor3`, que no usa el guion de la demostración.
- Cada vuelta completa suma un viaje a `pasajero3`, y el tope es 6 al día. Si la carpeta 04 falla por el tope, espera al día siguiente o cambia `correo_pasajero` en las variables de la colección.
- No uses el reporte JSON de Newman como evidencia: incluye el cuerpo de las peticiones, con la clave. El HTML con `--reporter-htmlextra-skipSensitiveData` no la incluye.
- Si cambia una ruta de la API, hay que actualizar la colección: edítala en Postman y expórtala como «Collection v2.1» en esta misma carpeta.
