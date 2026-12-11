const FINANCE_ORIGIN = 'https://arbitraje-financiero.matydesousa.workers.dev';

export default {
  fetch(
    request: Request,
    env: { ASSETS: { fetch(request: Request): Promise<Response> } },
  ) {
    const url = new URL(request.url);
    const oldPath = /^\/(en\/)?finanzas(?:\/|$)/.exec(url.pathname);
    if (!oldPath) return env.ASSETS.fetch(request);

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      });
    }
    const target = new URL(
      oldPath[1] ? '/en/finanzas/' : '/finanzas/',
      FINANCE_ORIGIN,
    );
    const section = url.searchParams.get('seccion');
    if (section === 'entidades' || section === 'historico') {
      target.searchParams.set('seccion', section);
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: target.href,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  },
};
