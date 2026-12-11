import { expect, test, type Page } from '@playwright/test';
import { simularApi } from './api-simulada';
import { entrar, vigilarErrores } from './ayudas';

test.describe('App del pasajero', () => {
  test('entra, pide el primero que venga, recibe su código, el conductor lo sube y lo baja, y califica', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    const estado = await simularApi(page);
    await anotarLoDicho(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Mira dónde viene tu colectivo' })).toBeVisible();
    await entrar(page, 'pasajero1@colectivos.ejemplo.cl');

    // Sin permiso de ubicacion todavia: ve el proximo colectivo, pero sin minutos.
    await expect(page.getByRole('button', { name: 'Al Hospital' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Próximo: ZZZZ01')).toBeVisible();
    await expect(page.getByText('Sin ubicación')).toBeVisible();
    await expect(page.getByText('Recorrido completo')).toBeVisible();
    // Parte 20: «Escuchar» dice el próximo colectivo, para quien lee con dificultad.
    await page.getByRole('button', { name: 'Escuchar', exact: true }).click();
    await expect.poll(() => loUltimoDicho(page)).toContain('El próximo colectivo hacia Hospital Sótero del Río es el Z Z Z Z 0 1');

    // Sin <input type="radio">: en Android tocarlos abria el teclado.
    await expect(page.locator('input[type="radio"]')).toHaveCount(0);
    await page.getByRole('radio', { name: '2', exact: true }).click();
    await expect(page.getByRole('radio', { name: '2', exact: true })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: /^Avisar al conductor/ }).click();
    const permiso = page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' });
    await permiso.getByRole('button', { name: 'Aceptar' }).click();

    // Con la ubicacion, el aviso sale solo: espera que un conductor acepte (30 s).
    await expect(page.getByRole('heading', { name: 'Esperando que un colectivo acepte' })).toBeVisible();
    await expect(page.getByText('Pediste para 2 personas.')).toBeVisible();
    expect(estado.solicitud).toMatchObject({ jornada_id: null, personas: 2 });
    // Mientras tanto no puede cambiar de sentido por error.
    await expect(page.getByRole('button', { name: 'A la Plaza' })).toBeDisabled();

    // El conductor del ZZZZ01 acepta: aparece el código del grupo.
    if (!estado.solicitud) throw new Error('sin solicitud');
    Object.assign(estado.solicitud, { estado: 'aceptado', jornada_id: 'j-1', codigo: 200 });
    await expect(page.getByLabel('Tu código es 200')).toBeVisible();
    await expect(page.getByText('El ZZZZ01 te va a buscar')).toBeVisible();
    await page.getByRole('button', { name: 'Escuchar mi código' }).click();
    await expect.poll(() => loUltimoDicho(page)).toContain('Tu código es 200. Repito: 200.');

    // El conductor marca la subida: el pasajero no toca nada.
    estado.solicitud.estado = 'a_bordo';
    await expect(page.getByRole('heading', { name: 'Vas en el ZZZZ01' })).toBeVisible();
    await expect(page.getByText('No tienes que hacer nada más.')).toBeVisible();

    // Y la bajada: puede calificar si quiere.
    estado.solicitud.estado = 'bajado';
    const calificar = page.getByRole('dialog', { name: 'Califica tu viaje' });
    await calificar.getByRole('radio', { name: '5 estrellas' }).check({ force: true });
    await calificar.getByRole('button', { name: 'Enviar calificación' }).click();
    await expect(calificar.getByLabel('Calificaste con 5 de 5 estrellas')).toBeVisible();
    await calificar.getByRole('button', { name: 'Listo' }).click();
    await expect(page.getByRole('button', { name: /^Avisar al conductor/ })).toBeVisible();
    sinErrores();
  });

  test('«Vienen hacia ti»: elige un colectivo, el lleno no se puede pedir, y si no lo aceptan vuelve a la lista', async ({ page, context }) => {
    const sinErrores = vigilarErrores(page);
    await context.grantPermissions(['geolocation']);
    const estado = await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Mostrar mi ubicación' }).click();
    await page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' }).getByRole('button', { name: 'Aceptar' }).click();

    const lista = page.getByRole('radiogroup', { name: 'Vienen hacia ti' });
    await expect(lista.getByRole('radio', { name: /El primero que venga/ })).toHaveAttribute('aria-checked', 'true');
    await expect(lista.getByRole('radio', { name: /ZZ9903.*Va lleno/ })).toBeDisabled();
    await lista.getByRole('radio', { name: /ZZZZ02/ }).click();
    // El ZZZZ02 trae 1 asiento: no se puede pedir para 2.
    await expect(page.getByRole('radio', { name: '2', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: /^Avisar al conductor/ }).click();
    await expect(page.getByRole('heading', { name: 'Esperando que el ZZZZ02 acepte' })).toBeVisible();
    expect(estado.solicitud).toMatchObject({ jornada_id: 'j-2', personas: 1 });

    if (!estado.solicitud) throw new Error('sin solicitud');
    estado.solicitud.estado = 'rechazado';
    await expect(page.getByText('El conductor no puede llevarte. Elige otro colectivo')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Avisar al conductor/ })).toBeVisible();
    sinErrores();
  });

  test('ve las líneas del catálogo en el mapa y al tocar una sabe desde dónde y hacia dónde va', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await expect(page.getByRole('button', { name: /líneas aquí/ })).toBeVisible();
    await expect(page.locator('path.linea-catalogo').first()).toBeAttached();

    // Parte 20: al abrir, el mapa se acerca al colectivo que viene; se espera a que termine de moverse.
    await expect(page.locator('.marcador-colectivo.seleccionado')).toBeVisible();
    await page.waitForTimeout(600);

    // Un punto sobre una linea, en la parte del mapa que no tapan el letrero, la hoja ni los letreros de los colectivos.
    const hoja = await page.locator('.hoja').boundingBox();
    const arriba = 200;
    const abajo = (hoja?.y ?? 600) - 10;
    const letreros = await page.locator('.marcador-colectivo').evaluateAll((cajas) =>
      cajas.map((caja) => {
        const r = caja.getBoundingClientRect();
        return { izq: r.left - 12, der: r.right + 12, sup: r.top - 12, inf: r.bottom + 20 };
      }),
    );
    const punto = await page.locator('path.linea-catalogo').evaluateAll(
      (caminos, { desde, hasta, tapados }) => {
        for (const camino of caminos as SVGPathElement[]) {
          const largo = camino.getTotalLength();
          const matriz = camino.getScreenCTM();
          if (!matriz) continue;
          for (let d = 0; d <= largo; d += 10) {
            const p = camino.getPointAtLength(d);
            const x = p.x * matriz.a + p.y * matriz.c + matriz.e;
            const y = p.x * matriz.b + p.y * matriz.d + matriz.f;
            const bajoUnLetrero = tapados.some((t) => x > t.izq && x < t.der && y > t.sup && y < t.inf);
            if (y > desde && y < hasta && x > 20 && x < window.innerWidth - 150 && !bajoUnLetrero) return { x, y };
          }
        }
        return null;
      },
      { desde: arriba, hasta: abajo, tapados: letreros },
    );
    expect(punto, 'una linea visible en el mapa').not.toBeNull();
    await page.mouse.click(punto?.x ?? 0, punto?.y ?? 0);

    // Si pasan varias juntas, se elige una; si pasa una sola, se abre su ficha.
    const elegir = page.getByRole('dialog', { name: /Por aquí pasan \d+ líneas/ });
    const ficha = page.getByRole('dialog', { name: /^Línea / });
    await expect(elegir.or(ficha)).toBeVisible();
    if (await elegir.isVisible()) await elegir.getByRole('listitem').first().getByRole('button').click();
    await expect(ficha).toContainText(/Ida: hacia|Recorrido circular/);
    await expect(ficha).toContainText('todavía no usa la aplicación');

    await ficha.getByRole('button', { name: 'Ver el recorrido en el mapa' }).click();
    await expect(ficha).toBeHidden();
    await expect(page.locator('path.linea-resaltada-ida')).toBeAttached();
    await expect(page.locator('.mapa-elegida')).toContainText('Línea');
    await page.getByRole('button', { name: /^Quitar la Línea/ }).click();
    await expect(page.locator('path.linea-resaltada-ida')).toHaveCount(0);
    sinErrores();
  });

  test('lista las líneas de la zona sin tocar el mapa, con ida y vuelta, y las puede ocultar', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await page.getByRole('button', { name: /líneas aquí/ }).click();
    const zona = page.getByRole('dialog', { name: 'Líneas en esta zona' });
    await zona.getByRole('button', { name: /Los Lirios – Doctor Eduardo Cordero/ }).click();

    const ficha = page.getByRole('dialog', { name: 'Línea 4001' });
    await expect(ficha).toContainText('Ida: hacia Doctor Eduardo Cordero');
    await expect(ficha).toContainText('Vuelta: hacia Los Lirios');
    await expect(ficha).toContainText('Pasa por Puente Alto.');
    await expect(ficha.getByRole('link', { name: 'Calles por donde pasa' })).toHaveAttribute('href', '/recorridos/351');
    await ficha.getByRole('button', { name: 'Cerrar' }).click();

    await page.getByRole('button', { name: /líneas aquí/ }).click();
    await zona.getByLabel('Mostrar las líneas en el mapa').uncheck();
    await zona.getByRole('button', { name: 'Cerrar' }).click();
    await expect(page.locator('path.linea-catalogo')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Líneas ocultas' })).toBeVisible();
    // Se recuerda en este navegador.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Líneas ocultas' })).toBeVisible();
  });

  test('cada letrero dice sus asientos libres y, sin tocar nada, el mapa sigue al colectivo que viene (Parte 20)', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await expect(page.getByText('Próximo: ZZZZ01')).toBeVisible();
    // Sin recuadro aparte («3 = asientos libres»): el letrero se explica solo.
    await expect(page.getByText('= asientos libres')).toHaveCount(0);
    await expect(page.locator('.marcador-colectivo b')).toHaveText(['3 libres', '1 libre', 'Completo']);

    const auto = page.locator('.marcador-colectivo', { hasText: 'ZZZZ01' });
    const seVe = async () => {
      const caja = await auto.boundingBox();
      const hoja = await page.locator('.hoja').boundingBox();
      return Boolean(caja && hoja && caja.y > 140 && caja.y + caja.height < hoja.y);
    };
    // Al abrir, el próximo colectivo queda en la parte del mapa que se ve (bajo el letrero y sobre la hoja).
    await expect(async () => expect(await seVe()).toBe(true)).toPass();
    const volver = page.getByRole('button', { name: 'Ver el colectivo que viene' });
    await expect(volver).toHaveCount(0);

    // La persona mueve el mapa con la mano: deja de seguirlo y aparece el botón para volver.
    const hoja = await page.locator('.hoja').boundingBox();
    if (!hoja) throw new Error('sin hoja');
    for (let vez = 0; vez < 2; vez += 1) {
      await page.mouse.move(24, hoja.y - 20);
      await page.mouse.down();
      await page.mouse.move(24, 150, { steps: 8 });
      await page.mouse.up();
    }
    await expect(volver).toBeVisible();
    await expect(async () => expect(await seVe()).toBe(false)).toPass();

    await volver.click();
    await expect(volver).toHaveCount(0);
    await expect(async () => expect(await seVe()).toBe(true)).toPass();
    sinErrores();
  });

  test('en el celular baja el panel para ver el mapa, con un toque o deslizando, y lo vuelve a subir', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    const esperar = page.getByRole('button', { name: /^Avisar al conductor/ });
    await expect(esperar).toBeVisible();
    const altoAbierta = (await page.locator('.hoja').boundingBox())?.height ?? 0;

    await page.getByRole('button', { name: 'Bajar el panel para ver el mapa' }).click();
    await expect(esperar).toBeHidden();
    // Plegada queda una linea con lo importante.
    await expect(page.getByRole('button', { name: /^Próximo: ZZZZ01/ })).toBeVisible();
    expect((await page.locator('.hoja').boundingBox())?.height ?? 0).toBeLessThan(altoAbierta / 2);
    await page.getByRole('button', { name: /^Próximo: ZZZZ01/ }).click();
    await expect(esperar).toBeVisible();

    // Deslizar el asa hacia abajo tambien la baja.
    const asa = await page.getByRole('button', { name: 'Bajar el panel para ver el mapa' }).boundingBox();
    if (!asa) throw new Error('sin asa');
    await page.mouse.move(asa.x + asa.width / 2, asa.y + asa.height / 2);
    await page.mouse.down();
    await page.mouse.move(asa.x + asa.width / 2, asa.y + 150, { steps: 5 });
    await page.mouse.up();
    await expect(esperar).toBeHidden();
    await expect(page.getByRole('button', { name: 'Subir el panel' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('el botón de mi ubicación pide el permiso y centra el mapa en la persona', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await expect(page.locator('.marcador-yo')).toHaveCount(0);
    await page.getByRole('button', { name: 'Mostrar mi ubicación' }).click();
    await page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' }).getByRole('button', { name: 'Aceptar' }).click();

    const yo = page.locator('.marcador-yo');
    await expect(yo).toBeVisible();
    // Queda en la parte del mapa que se ve: bajo el letrero y sobre la hoja.
    await expect(async () => {
      const punto = await yo.boundingBox();
      const hoja = await page.locator('.hoja').boundingBox();
      expect(punto && hoja && punto.y > 140 && punto.y + punto.height < hoja.y).toBe(true);
    }).toPass();
    sinErrores();
  });

  test('si nadie acepta en 30 s vuelve a la lista y lo dice; al recargar no pierde el viaje (D-15)', async ({ page }) => {
    const estado = await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await page.getByRole('button', { name: /^Avisar al conductor/ }).click();
    await page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' }).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('heading', { name: 'Esperando que un colectivo acepte' })).toBeVisible();

    // Recargar la pagina retoma la espera desde la API.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Esperando que un colectivo acepte' })).toBeVisible();

    if (!estado.solicitud) throw new Error('sin solicitud');
    estado.solicitud.estado = 'vencido';
    await expect(page.getByText(/Nadie respondió a tiempo/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Avisar al conductor/ })).toBeVisible();
  });

  test('cambia de sentido con un toque y el letrero muestra el nuevo destino', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await expect(page.locator('.inicio-letrero')).toContainText('Hospital Sótero del Río');
    await page.getByRole('button', { name: 'A la Plaza' }).click();
    await expect(page.getByRole('button', { name: 'A la Plaza' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.inicio-letrero')).toContainText('Plaza de Puente Alto');
  });

  test('la primera vez explica en cuatro pasos cómo se usa', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl', conGuia: true });
    await page.goto('/');
    const guia = page.getByRole('dialog', { name: 'Así funciona' });
    await expect(guia).toContainText('Paso 1 de 4');
    await expect(guia.getByRole('heading', { name: 'Elige hacia dónde vas' })).toBeVisible();
    // Parte 20: explica el flujo nuevo, muestra cómo se ve cada cosa y se puede escuchar.
    await expect(guia).toContainText('En la app se ve así');
    await expect(guia.getByRole('button', { name: 'Escuchar' })).toBeVisible();
    const titulos = ['Pide el colectivo', 'Dile tu código al conductor', 'Al bajar, repite tu código'];
    for (let paso = 2; paso <= 4; paso++) {
      await guia.getByRole('button', { name: 'Siguiente' }).click();
      await expect(guia).toContainText(`Paso ${paso} de 4`);
      await expect(guia.getByRole('heading', { name: titulos[paso - 2] })).toBeVisible();
    }
    await expect(guia).not.toContainText('Estoy esperando');
    await guia.getByRole('button', { name: 'Atrás' }).click();
    await expect(guia).toContainText('Paso 3 de 4');
    await guia.getByRole('button', { name: 'Siguiente' }).click();
    await guia.getByRole('button', { name: 'Entendido' }).click();
    await expect(guia).toBeHidden();

    // No vuelve a aparecer al recargar, pero se puede abrir desde el menú.
    await page.reload();
    await expect(page.getByText('Próximo: ZZZZ01')).toBeVisible();
    await expect(guia).toBeHidden();
    await page.getByRole('button', { name: 'Menú' }).click();
    await page.getByRole('button', { name: '¿Cómo funciona?' }).click();
    await expect(guia).toContainText('Paso 1 de 4');
  });

  test('busca qué colectivo le sirve entre los recorridos reales del registro', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    // Parte 20: la búsqueda de líneas quedó en el menú; en la hoja solo está «¿Cómo llego?».
    await expect(page.getByRole('link', { name: '¿Qué colectivo me sirve?' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Menú' }).click();
    await page.getByRole('link', { name: 'Buscar una línea' }).click();
    await expect(page.getByRole('heading', { name: 'Buscar una línea' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Quieres ir de un lugar a otro/ })).toBeVisible();

    await page.getByLabel('Escribe una calle, un lugar o el número de la línea').fill('eduardo cordero');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page.getByText(/\d+ recorridos?$/)).toBeVisible();
    const linea = page.getByRole('link', { name: /Arturo Prat.*Ramon Corvalan Melgarejo/ }).first();
    await expect(linea).toContainText('4008');
    await linea.click();

    await expect(page.getByRole('heading', { name: 'Línea 4008' })).toBeVisible();
    await expect(page.getByText('ESTRELLAS LTDA.')).toBeVisible();
    await expect(page.locator('.recorrido-mapa .leaflet-interactive').first()).toBeVisible();
    const calles = page.locator('.calles li');
    await expect(calles.first()).toContainText('Arturo Prat');
    await expect(page.getByText("Av. Libertador Bernardo O'Higgins").first()).toBeVisible();

    // La vuelta tiene sus propias calles.
    await page.getByRole('button', { name: 'Hacia Arturo Prat' }).click();
    await expect(calles.first()).toContainText('Doctor Ramon Corvalan');
    sinErrores();
  });

  test('«¿Cómo llego?»: busca el destino, parte desde su ubicación y ve el viaje paso a paso', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await page.getByRole('link', { name: '¿Cómo llego?' }).click();
    await expect(page.getByRole('heading', { name: '¿Cómo llego?' })).toBeVisible();

    // El buscador del destino ya esta abierto; busca solo al tocar «Buscar».
    const hasta = page.getByRole('searchbox', { name: '¿Adónde vas?' });
    await expect(hasta).toBeFocused();
    await hasta.fill('calle ejemplo');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page.getByText('Direcciones: © colaboradores de OpenStreetMap')).toBeVisible();
    await page.getByRole('button', { name: /Calle Ejemplo 123/ }).click();

    // Sin el permiso todavia: lo pide antes de usar la ubicacion como punto de partida.
    await page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' }).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByText('2 formas de llegar con un solo colectivo')).toBeVisible();
    const primera = page.locator('.viaje-opcion').first();
    await expect(primera).toContainText('4008');
    await expect(primera).toContainText('+2');
    await expect(primera).toContainText('12 min');
    await expect(primera).toContainText('Puedes ver dónde viene');
    // Los puntos quedan en la direccion: se puede recargar o volver atras.
    await expect(page).toHaveURL(/hasta=-33\.57900%2C-70\.58350/);
    // Su ubicacion, redondeada a unos 10 m.
    await expect(page).toHaveURL(/desde=-33\.6012%2C-70\.5774&/);

    await primera.click();
    await expect(page.getByRole('heading', { name: 'Unos 12 minutos hasta Calle Ejemplo 123' })).toBeVisible();
    await expect(page.getByText('Sales desde donde estás')).toBeVisible();
    await expect(page.getByText('Camina 140 m hacia el sur')).toBeVisible();
    await expect(page.getByText('Toma cualquiera de estas líneas')).toBeVisible();
    await expect(page.getByText('Viaja 2,5 km')).toBeVisible();
    await expect(page.getByText('Camina 310 m hacia el noroeste')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver las calles en Google Maps' }).first()).toHaveAttribute(
      'href',
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&origin=-33\.601200,-70\.577400&/,
    );
    // En el mapa: el tramo en colectivo, las dos caminatas y el origen y el destino.
    await expect(page.locator('.viaje-mapa .marcador-extremo')).toHaveCount(2);
    await expect(page.locator('.viaje-mapa .marcador-lugar-texto')).toHaveText(['Súbete aquí', 'Bájate aquí']);

    // «Atrás» vuelve a la lista sin buscar de nuevo.
    await page.goBack();
    await expect(page.getByText('2 formas de llegar con un solo colectivo')).toBeVisible();

    // La 4008 usa la app: lleva al mapa con esa linea.
    await primera.click();
    await page.getByRole('button', { name: 'Ver dónde viene la 4008' }).click();
    await expect(page.getByRole('button', { name: 'Al Hospital' })).toHaveAttribute('aria-pressed', 'true');
    sinErrores();
  });

  test('«¿Cómo llego?» diciendo el lugar con la voz, y los lugares elegidos antes quedan a un toque (Parte 20)', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.addInitScript(() => {
      window.localStorage.setItem('colectivos.ubicacion', 'aceptada');
      // El dictado del navegador, falso: «escucha» siempre lo mismo.
      class DictadoFalso extends EventTarget {
        lang = '';
        interimResults = true;
        continuous = true;
        maxAlternatives = 5;
        start() {
          setTimeout(() => {
            this.dispatchEvent(Object.assign(new Event('result'), { results: [[{ transcript: 'ospital sotero' }]] }));
            this.dispatchEvent(new Event('end'));
          }, 100);
        }
        abort() {
          this.dispatchEvent(new Event('end'));
        }
      }
      Object.assign(window, { SpeechRecognition: DictadoFalso, webkitSpeechRecognition: DictadoFalso });
    });
    await page.goto('/como-llegar');

    await page.getByRole('button', { name: 'Decir el lugar con la voz' }).click();
    await expect(page.getByRole('searchbox', { name: '¿Adónde vas?' })).toHaveValue('ospital sotero');
    // Lo dicho pasa por el mismo corrector que lo escrito.
    await expect(page.getByRole('status').filter({ hasText: 'tal cual' })).toContainText('«hospital sotero del rio»');
    await page.getByRole('button', { name: /Hospital Sótero del Río/ }).click();
    await expect(page.getByText('Tu ubicación', { exact: true })).toBeVisible();

    // La próxima vez, el lugar está a un toque, sin escribir ni hablar. «Tu ubicación» no se guarda.
    await page.getByRole('button', { name: 'Cambiar el lugar adonde vas' }).click();
    const antes = page.getByRole('list', { name: 'Elegiste antes' });
    await expect(antes.getByRole('button')).toHaveText(['Hospital Sótero del Río']);
    await page.reload();
    await page.getByRole('button', { name: 'Cambiar dónde estás' }).click();
    await expect(page.getByRole('list', { name: 'Elegiste antes' }).getByRole('button')).toHaveText(['Hospital Sótero del Río']);

    // Al cerrar sesión se borran de este teléfono.
    await page.goto('/');
    await page.getByRole('button', { name: 'Menú' }).click();
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('colectivos.recientes'))).toBeNull();
    sinErrores();
  });

  test('en Mi cuenta se pueden releer los términos de uso y la política de privacidad (Parte 20)', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/cuenta');
    await page.getByRole('button', { name: 'Términos de uso' }).click();
    const terminos = page.getByRole('dialog', { name: 'Términos de uso' });
    await expect(terminos).toContainText('te da un código para subir');
    await expect(terminos).toContainText('menos de 14 años');
    await expect(terminos).toContainText('Versión 1.1, diciembre de 2026.');
    // Ya no promete volver a mostrarlos: eso la app no lo hace.
    await expect(terminos).not.toContainText('te los volvemos a mostrar');
    await terminos.getByRole('button', { name: 'Entendido' }).click();
    await page.getByRole('button', { name: 'Cómo usamos tus datos' }).click();
    const politica = page.getByRole('dialog', { name: 'Cómo usamos tus datos' });
    await expect(politica).toContainText('Tu voz:');
    // Con el flujo nuevo el conductor sí ve el primer nombre de quien pide: la política lo dice.
    await expect(politica).toContainText('el conductor ve tu primer nombre');
    await expect(politica).toContainText('Versión 1.1, diciembre de 2026.');
    sinErrores();
  });

  test('si el navegador no puede dictar, no muestra el micrófono', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.addInitScript(() => {
      Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
    });
    await page.goto('/como-llegar');
    await expect(page.getByRole('searchbox', { name: '¿Adónde vas?' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Decir el lugar con la voz' })).toHaveCount(0);
  });

  test('«¿Cómo llego?»: si no encuentra el lugar lo elige en el mapa, y si está cerca le dice que camine', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.addInitScript(() => window.localStorage.setItem('colectivos.ubicacion', 'aceptada'));
    await page.goto('/como-llegar');

    // Parte 20: con faltas de ortografía igual lo encuentra, y avisa qué buscó.
    await page.getByRole('searchbox', { name: '¿Adónde vas?' }).fill('ospital sotero');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'tal cual' })).toContainText('«hospital sotero del rio»');
    await expect(page.getByRole('button', { name: /Hospital Sótero del Río/ })).toBeVisible();

    await page.getByRole('searchbox', { name: '¿Adónde vas?' }).fill('donde la tía <b>');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page.getByText('No encontramos «donde la tía b». Prueba con la calle y el número, o elige el punto en el mapa.')).toBeVisible();

    await page.getByRole('button', { name: 'Elegir en el mapa' }).click();
    const elegir = page.getByRole('dialog', { name: 'Elige a dónde vas' });
    await expect(elegir.locator('.leaflet-container')).toBeVisible();
    await elegir.getByRole('button', { name: 'Usar este punto' }).click();
    await expect(page.getByText('Punto elegido en el mapa')).toBeVisible();
    await expect(page.getByText('Tu ubicación', { exact: true })).toBeVisible();
    await expect(page.getByText('2 formas de llegar con un solo colectivo')).toBeVisible();

    // A menos de 400 m no propone colectivo.
    await page.goto('/como-llegar?desde=-33.60120,-70.57740&desde_nombre=Tu+ubicación&hasta=-33.60300,-70.57700&hasta_nombre=Kiosco');
    await expect(page.getByRole('heading', { name: 'Está cerca: mejor camina' })).toBeVisible();
    await expect(page.getByText('Son 200 m, unos 3 minutos a pie.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver el camino en Google Maps' })).toHaveAttribute('href', /travelmode=walking$/);
    sinErrores();
  });

  test('busca líneas que pasan cerca, con su distancia', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.addInitScript(() => window.localStorage.setItem('colectivos.ubicacion', 'aceptada'));
    await page.goto('/recorridos');
    await page.getByRole('button', { name: 'Cerca de mí' }).click();
    await expect(page.getByText(/recorridos? pasan? a menos de 500 m de ti/)).toBeVisible();
    await expect(page.locator('.lineas .pildora-verde').first()).toContainText(/^A \d+ m$/);
  });

  test('califica un viaje reciente y reporta un problema', async ({ page }) => {
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/viajes');
    await expect(page.getByRole('heading', { name: 'Mis viajes' })).toBeVisible();
    await expect(page.getByText('Respuesta del trazado')).toBeVisible();
    await expect(page.getByText('El plazo para calificar este viaje terminó.')).toBeVisible();

    await page.getByRole('radio', { name: '4 estrellas' }).check({ force: true });
    await page.getByRole('button', { name: 'Enviar calificación' }).click();
    await expect(page.getByLabel('Calificaste con 4 de 5 estrellas')).toBeVisible();

    await page.getByRole('button', { name: 'Felicitar o reportar un problema' }).click();
    const dialogo = page.getByRole('dialog', { name: 'Reportar un problema' });
    await expect(dialogo).toContainText('El conductor no verá quién lo escribió');
    await dialogo.getByLabel('Motivo').selectOption('trato_al_pasajero');
    await dialogo.getByLabel('Cuéntanos qué pasó').fill('No respondió el saludo y cerró la puerta muy fuerte.');
    await dialogo.getByRole('button', { name: 'Enviar queja' }).click();
    await expect(page.getByText('Enviaste una queja')).toBeVisible();
  });

  test('el registro explica cada requisito antes de enviar', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await page.getByRole('tab', { name: 'Crear cuenta' }).click();
    const crear = page.getByRole('button', { name: 'Crear cuenta', exact: true });
    await page.getByLabel('Nombre y apellido').fill('Camila Rojas');
    await page.getByLabel('Correo electrónico').fill('camila@ejemplo.cl');
    await page.getByLabel('Contraseña', { exact: true }).fill('corta');
    await expect(page.getByText('Muy corta: usa al menos 12 caracteres')).toBeVisible();
    await crear.click();
    await expect(page.getByRole('alert')).toContainText('al menos 12 caracteres');

    await page.getByLabel('Contraseña', { exact: true }).fill('una frase larga y facil');
    await crear.click();
    await expect(page.getByRole('alert')).toContainText('debes aceptar los términos');

    // Con todo en orden se envia; la API simulada responde que el correo ya existe.
    await page.getByRole('checkbox').check();
    await crear.click();
    await expect(page.getByRole('alert')).toHaveText('Ya existe una cuenta con ese correo');
  });

  test('una cuenta de conductor no puede usar la app del pasajero', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await entrar(page, 'conductor1@colectivos.ejemplo.cl');
    await expect(page.getByRole('heading', { name: 'Esta app no es para tu cuenta' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ir a la app del conductor' })).toHaveAttribute('href', '/conductor/');
  });

  test('una contraseña equivocada muestra el error de la API', async ({ page }) => {
    await simularApi(page);
    await page.goto('/');
    await page.getByLabel('Correo electrónico').fill('pasajero1@colectivos.ejemplo.cl');
    await page.getByLabel('Contraseña', { exact: true }).fill('no-es-la-clave-correcta');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Correo o contraseña incorrectos');
  });
  test('con más de una línea en la app, elige la suya y la recuerda', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl', variosTrazados: true });
    await page.goto('/');
    const letrero = page.getByRole('button', { name: /^Línea 9001 hacia .*Cambiar de línea$/ });
    await expect(letrero).toBeVisible();
    await letrero.click();

    const lineas = page.getByRole('dialog', { name: '¿En qué línea vas?' });
    await expect(lineas.getByRole('button', { name: /9001/ })).toHaveAttribute('aria-pressed', 'true');
    await lineas.getByRole('button', { name: /4008/ }).click();

    await expect(page.getByRole('button', { name: /^Línea 4008 hacia Ramon Corvalan Melgarejo/ })).toBeVisible();
    await expect(page.getByText('$1.300')).toBeVisible();

    // Al volver a abrir la app sigue en la misma línea.
    await page.reload();
    await expect(page.getByRole('button', { name: /^Línea 4008 hacia/ })).toBeVisible();
    sinErrores();
  });
});

test.describe('Pasajero lejos del recorrido (en la casa o en la sala de clases)', () => {
  // Santiago centro: a unos 17 km del recorrido del 9001.
  test.use({ geolocation: { latitude: -33.4521, longitude: -70.6536 } });

  test('sigue viendo moverse los colectivos y la app le explica por qué no hay minutos', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    const conUbicacion: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/tiempo-real/colectivos') && r.url().includes('latitud=')) conUbicacion.push(r.url());
    });
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await page.getByRole('button', { name: /^Avisar al conductor/ }).click();
    await page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' }).getByRole('button', { name: 'Aceptar' }).click();

    // No se manda el aviso: se explica que hay que estar en el recorrido.
    await expect(page.getByText(/Estás a [\d,]+ km del recorrido\. Para avisar que esperas/)).toBeVisible();
    await expect(page.getByText(/Estás a [\d,]+ km del recorrido: ves por dónde van los colectivos/)).toBeVisible();
    await expect(page.getByText('Lejos del recorrido')).toBeVisible();
    // Los colectivos se piden sin la ubicacion (la API la rechazaria y el mapa quedaria congelado).
    await expect(page.getByText('Próximo: ZZZZ01')).toBeVisible();
    expect(conUbicacion).toEqual([]);
    sinErrores();
  });

  test('una cuenta de la demo puede simular su ubicación en el recorrido, y la pantalla lo dice', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'pasajero1@colectivos.ejemplo.cl' });
    await page.goto('/');
    await page.getByRole('button', { name: 'Menú' }).click();
    await page.getByRole('button', { name: 'Simular mi ubicación (demostración)' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Ubicación simulada (demostración)' })).toBeVisible();

    await page.getByRole('button', { name: /^Avisar al conductor/ }).click();
    await page.getByRole('dialog', { name: '¿Nos dejas usar tu ubicación?' }).getByRole('button', { name: 'Aceptar' }).click();
    await expect(page.getByRole('heading', { name: 'Esperando que un colectivo acepte' })).toBeVisible();

    // Se recuerda al recargar, y se quita con un toque.
    await page.reload();
    await expect(page.getByText('Ubicación simulada (demostración)')).toBeVisible();
    await page.getByRole('button', { name: 'Usar mi ubicación real' }).click();
    await expect(page.getByText('Ubicación simulada (demostración)')).toHaveCount(0);
    sinErrores();
  });
});

/** Parte 20: reemplaza la voz del teléfono por una que anota lo que habría dicho. */
async function anotarLoDicho(page: Page) {
  await page.addInitScript(() => {
    const dicho: string[] = [];
    Object.assign(window, { lineasDichas: dicho });
    window.speechSynthesis.speak = (frase: SpeechSynthesisUtterance) => {
      dicho.push(frase.text);
      setTimeout(() => frase.dispatchEvent(new Event('end')), 30);
    };
    window.speechSynthesis.cancel = () => undefined;
  });
}

function loUltimoDicho(page: Page): Promise<string> {
  return page.evaluate(() => (window as unknown as { lineasDichas: string[] }).lineasDichas.at(-1) ?? '');
}
