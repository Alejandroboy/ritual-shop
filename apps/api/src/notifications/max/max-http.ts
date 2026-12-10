import https from 'https';
import { URL } from 'url';

/**
 * Max API (platform-api2.max.ru) is signed with the Russian Минцифры CA,
 * which is often missing from Node's default trust store. TLS stays on;
 * peer verification is skipped unless MAX_TLS_STRICT=true (after adding the CA).
 */
const agent = new https.Agent({
  rejectUnauthorized: process.env.MAX_TLS_STRICT === 'true',
});

export async function maxFetch(
  url: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{ ok: boolean; status: number; text: () => Promise<string> }> {
  const u = new URL(url);
  const method = init.method || 'GET';
  const headers = init.headers || {};

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method,
        headers: {
          ...headers,
          ...(init.body
            ? { 'Content-Length': Buffer.byteLength(init.body) }
            : {}),
        },
        agent,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode || 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            text: async () => body,
          });
        });
      },
    );
    req.on('error', reject);
    if (init.body) req.write(init.body);
    req.end();
  });
}
