import { expect, test } from '@playwright/test';
import legacy from '../worker/legacy-finanzas';

const oldOrigin = 'https://portfolio.matydesousa.workers.dev';
const newOrigin = 'https://arbitraje-financiero.matydesousa.workers.dev';

test('las rutas antiguas redirigen a Finanzas conservando idioma y sección', async () => {
  const assets = { fetch: async () => new Response('Portfolio') };
  for (const [oldPath, newPath] of [
    ['/finanzas', '/finanzas/'],
    ['/en/finanzas/?seccion=historico', '/en/finanzas/?seccion=historico'],
    ['/finanzas/?seccion=//example.com', '/finanzas/'],
  ]) {
    const response = await legacy.fetch(new Request(oldOrigin + oldPath), {
      ASSETS: assets,
    });
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(newOrigin + newPath);
  }
  const oldApi = await legacy.fetch(
    new Request(oldOrigin + '/api/auth/login'),
    { ASSETS: assets },
  );
  expect(await oldApi.text()).toBe('Portfolio');
});
