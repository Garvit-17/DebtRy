// Lists every route on an Express 4 app that is neither public nor behind `authenticate`.
// Public routes: GET /health, plus anything a router lists in `router.publicRoutes` (e.g. 'POST /login').
export function findUnprotectedRoutes(app) {
  const problems = [];
  let inspected = 0;
  const layers = app._router?.stack ?? [];

  for (const layer of layers) {
    if (layer.route) {
      inspected++;
      const methods = Object.keys(layer.route.methods).map((m) => m.toUpperCase());
      const isHealth = layer.route.path === '/health' && methods.join() === 'GET';
      const guarded = layer.route.stack.some((l) => l.handle.isAuthenticate);
      if (!isHealth && !guarded) problems.push(`${methods.join(',')} ${layer.route.path}`);
    } else if (layer.handle?.stack) {
      const router = layer.handle;
      const base = router.basePath ?? '?';
      let authSeen = false;
      for (const sub of router.stack) {
        if (sub.handle?.isAuthenticate) authSeen = true;
        if (!sub.route) continue;
        inspected++;
        const methods = Object.keys(sub.route.methods).map((m) => m.toUpperCase());
        const key = `${methods[0]} ${sub.route.path}`;
        const isPublic = (router.publicRoutes ?? []).includes(key);
        const guarded = authSeen || sub.route.stack.some((l) => l.handle.isAuthenticate);
        if (!isPublic && !guarded) problems.push(`${methods.join(',')} ${base}${sub.route.path}`);
      }
    }
  }
  return { problems, inspected };
}
