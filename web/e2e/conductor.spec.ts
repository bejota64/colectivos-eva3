import { expect, test } from '@playwright/test';
import { simularApi } from './api-simulada';
import { entrar, vigilarErrores } from './ayudas';

test.describe('App del conductor', () => {
  test('acepta la ubicación, inicia la jornada, cuenta pasajeros y la termina', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    const estado = await simularApi(page, { sinConsentimiento: true });
    await page.goto('/conductor/');
    await expect(page.getByRole('heading', { name: 'Entra para iniciar tu jornada' })).toBeVisible();
    await entrar(page, 'conductor1@colectivos.ejemplo.cl');

    await expect(page.getByRole('heading', { name: 'Hola, Pedro' })).toBeVisible();
    await page.getByRole('radio', { name: /ZZZZ01/ }).check({ force: true });
    await page.getByRole('radio', { name: /Hacia Hospital Sótero del Río/ }).check({ force: true });
    await page.getByRole('button', { name: 'Iniciar jornada' }).click();

    // La API pide consentimiento la primera vez.
    await page.getByRole('dialog', { name: 'Tu ubicación durante la jornada' }).getByRole('button', { name: 'Aceptar e iniciar jornada' }).click();
    await expect(page.getByRole('heading', { name: 'Asientos libres' })).toBeVisible();
    await expect(page.getByText('En el mapa')).toBeVisible({ timeout: 10_000 });

    // Los botones dicen lo que pasó, no «+» y «−».
    await page.getByRole('button', { name: /Subió alguien sin app/ }).click();
    await expect(page.locator('.c-cifra b')).toHaveText('3');
    await expect.poll(() => estado.jornada?.asientos_disponibles).toBe(3);
    await page.getByRole('button', { name: /Se bajó alguien/ }).click();
    await page.getByRole('dialog', { name: '¿Quién se bajó?' }).getByRole('button', { name: 'Alguien sin app' }).click();
    await expect.poll(() => estado.jornada?.asientos_disponibles).toBe(4);
    await expect(page.getByText('340 m')).toBeVisible();

    await page.getByRole('button', { name: 'Terminar jornada' }).click();
    const confirmar = page.getByRole('dialog', { name: '¿Terminar la jornada?' });
    // «Seguir» no termina nada.
    await confirmar.getByRole('button', { name: 'Seguir' }).click();
    await expect(confirmar).toBeHidden();
    expect(estado.jornada).not.toBeNull();

    await page.getByRole('button', { name: 'Terminar jornada' }).click();
    await confirmar.getByRole('button', { name: 'Terminar', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Jornada terminada' })).toBeVisible();
    expect(estado.jornada).toBeNull();
    await expect(page.getByRole('button', { name: 'Abrir una nueva jornada' })).toBeVisible();
    sinErrores();
  });

  test('le llega una solicitud a pantalla completa, la acepta, marca la subida y la bajada del grupo', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    const estado = await simularApi(page, { sesion: 'conductor1@colectivos.ejemplo.cl', conJornada: true, conSolicitud: true });
    await page.goto('/conductor/');
    const solicitud = page.getByRole('alertdialog', { name: 'Camila · 2 personas' });
    await expect(solicitud).toBeVisible();
    await expect(solicitud).toContainText('Te pidieron a ti');
    await expect(solicitud).toContainText('A 260 m');
    await solicitud.getByRole('button', { name: 'Aceptar' }).click();
    await expect(solicitud).toBeHidden();

    // «Te esperan» con el código del grupo; al llegar marca la subida.
    const esperan = page.getByRole('region', { name: 'Te esperan' });
    await expect(esperan).toContainText('100');
    await expect(esperan).toContainText('Camila');
    await esperan.getByRole('button', { name: 'Subió el 100' }).click();
    await expect(page.locator('.c-cifra b')).toHaveText('1');
    await expect(page.getByText('A bordo: 100 (2)')).toBeVisible();

    // «¿Quién se bajó?» libera los asientos de ese grupo.
    await page.getByRole('button', { name: /Se bajó alguien/ }).click();
    await page.getByRole('dialog', { name: '¿Quién se bajó?' }).getByRole('button', { name: /100/ }).click();
    await expect(page.locator('.c-cifra b')).toHaveText('3');
    expect(estado.aBordo).toEqual([]);
    sinErrores();
  });

  test('lee la solicitud en voz alta sin decir el nombre, y calla al aceptar (Ley 21.377)', async ({ page }) => {
    // Se reemplaza la voz del navegador para saber qué dijo y cuándo se cortó.
    await page.addInitScript(() => {
      const registro = { dichos: [] as string[], cortes: 0 };
      (window as unknown as { vozRegistrada: typeof registro }).vozRegistrada = registro;
      class Frase {
        lang = '';
        voice = null;
        constructor(public text: string) {}
      }
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Frase, configurable: true });
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [],
          cancel: () => {
            registro.cortes += 1;
          },
          speak: (frase: Frase) => {
            registro.dichos.push(`${frase.lang}|${frase.text}`);
          },
        },
      });
    });
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'conductor1@colectivos.ejemplo.cl', conJornada: true, conSolicitud: true });
    await page.goto('/conductor/');
    const solicitud = page.getByRole('alertdialog', { name: 'Camila · 2 personas' });
    await expect(solicitud).toBeVisible();
    const voz = () => page.evaluate(() => (window as unknown as { vozRegistrada: { dichos: string[]; cortes: number } }).vozRegistrada);
    await expect.poll(async () => (await voz()).dichos).toEqual([
      'es-CL|Te pidieron a ti. 2 personas, a 260 metros, más adelante en tu recorrido.',
    ]);
    const cortesAntes = (await voz()).cortes;
    await solicitud.getByRole('button', { name: 'Aceptar' }).click();
    await expect(solicitud).toBeHidden();
    expect((await voz()).cortes).toBeGreaterThan(cortesAntes);
    sinErrores();
  });

  test('retoma la jornada abierta y cambia de sentido al llegar al final', async ({ page }) => {
    const estado = await simularApi(page, { sesion: 'conductor1@colectivos.ejemplo.cl', conJornada: true, metrosAlTerminal: 120 });
    await page.goto('/conductor/');
    await expect(page.locator('.c-ruta-actual .letrero')).toContainText('Hospital Sótero del Río');
    await expect(page.getByRole('button', { name: 'Al Hospital' })).toHaveAttribute('aria-pressed', 'true');
    // A 120 m del final la API lo permite y la app lo dice.
    await expect(page.getByText('Llegaste al terminal: ya puedes cambiar a «A la Plaza».')).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'A la Plaza' }).click();
    await page.getByRole('dialog', { name: '¿Cambiar a «A la Plaza»?' }).getByRole('button', { name: 'Sí, cambiar' }).click();
    await expect(page.locator('.c-ruta-actual .letrero')).toContainText('Plaza de Puente Alto');
    await expect(page.getByRole('button', { name: 'A la Plaza' })).toHaveAttribute('aria-pressed', 'true');
    expect(estado.jornada?.sentido_id).toBe('00000000-0000-4000-8000-000000000102');
  });

  test('lejos del terminal no deja cambiar de sentido y dice cuánto falta (CU-08)', async ({ page }) => {
    const estado = await simularApi(page, { sesion: 'conductor1@colectivos.ejemplo.cl', conJornada: true });
    await page.goto('/conductor/');
    await expect(
      page.getByText('Podrás cambiar a «A la Plaza» al llegar a Hospital Sótero del Río (faltan 2,1 km).'),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'A la Plaza' })).toBeDisabled();
    expect(estado.jornada?.sentido_id).toBe('00000000-0000-4000-8000-000000000101');
  });

  test('abre el mapa de su recorrido, que lo sigue solo, y lo cierra', async ({ page }) => {
    const sinErrores = vigilarErrores(page);
    await simularApi(page, { sesion: 'conductor1@colectivos.ejemplo.cl', conJornada: true });
    await page.goto('/conductor/');
    await expect(page.getByText(/faltan 2,1 km/)).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Ver mi recorrido' }).click();

    const mapa = page.getByRole('dialog', { name: 'Hacia Hospital Sótero del Río' });
    await expect(mapa).toBeVisible();
    await expect(mapa.locator('.leaflet-container')).toBeVisible();
    await expect(mapa.locator('.leaflet-overlay-pane path').first()).toBeVisible();
    await expect(mapa.getByText('Faltan 2,1 km para el terminal')).toBeVisible();
    // Detenido puede ver el recorrido completo y volver a seguir al auto.
    await mapa.getByRole('button', { name: 'Ver todo el recorrido' }).click();
    await expect(mapa.getByRole('button', { name: 'Seguir al auto' })).toBeVisible();

    await mapa.getByRole('button', { name: 'Cerrar el mapa' }).click();
    await expect(mapa).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Asientos libres' })).toBeVisible();
    sinErrores();
  });
});
