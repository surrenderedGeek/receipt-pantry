// Small response helpers. Every response gets the same security headers.
const HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  // Not "no-referrer": that makes browsers send "Origin: null" on the sign-in form, which the origin check refuses.
  "referrer-policy": "same-origin",
  "x-robots-tag": "noindex, nofollow",
};

export function secure(response, cache = "no-store") {
  const res = new Response(response.body, response);
  for (const [k, v] of Object.entries(HEADERS)) res.headers.set(k, v);
  res.headers.set("cache-control", cache);
  return res;
}

export const text = (body, status = 200, headers = {}) =>
  secure(new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", ...headers } }));

export const json = (value, status = 200) =>
  secure(new Response(typeof value === "string" ? value : JSON.stringify(value), { status, headers: { "content-type": "application/json" } }));

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
