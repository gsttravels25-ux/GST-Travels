import {createHandler} from '../server/handler.mjs';

const loopbackHosts = new Set(['localhost', '127.0.0.1']);

export function createLocalHandler({env = process.env, ...options} = {}) {
  const handler = createHandler({env, ...options});

  return (request, context = {}) => {
    const origin = request.headers.get('origin');
    const appOrigin = env.APP_ORIGIN?.replace(/\/$/, '');

    if (origin && appOrigin && origin !== appOrigin) {
      try {
        const actual = new URL(origin);
        const expected = new URL(appOrigin);
        // Only the local emulator accepts aliases of the same HTTP loopback port.
        if (actual.origin === origin && expected.origin === appOrigin &&
            actual.protocol === 'http:' && expected.protocol === 'http:' &&
            actual.port === expected.port &&
            loopbackHosts.has(actual.hostname) && loopbackHosts.has(expected.hostname)) {
          const headers = new Headers(request.headers);
          headers.set('origin', appOrigin);
          request = new Request(request, {headers});
        }
      } catch {
        // Invalid origins are rejected by the normal API origin check.
      }
    }

    return handler(request, context);
  };
}
