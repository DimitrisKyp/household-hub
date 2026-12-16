// The Content-Security-Policy for pages (set per request in src/proxy.ts).
//
// Scripts run only if they carry this request's nonce: Next.js adds it to its own <script> tags by
// reading the header. 'strict-dynamic' lets those scripts load the app's other chunks. So a script
// injected into the page (an XSS bug) doesn't run, even inline. Styles: style sheets and <style>
// tags need the nonce too; style="" attributes are allowed (React sets widths that way, and an
// attribute can't run script). In development React needs eval for its error overlay, and hot
// reloading adds <style> tags without the nonce: there styles drop the nonce and allow inline
// (a nonce in the list makes browsers ignore 'unsafe-inline').

/** A fresh, unguessable nonce: 128 random bits. */
export function createNonce() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

export function contentSecurityPolicy(nonce: string, { dev = false } = {}) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    dev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    // The service worker (public/sw.js). Without this, script-src applies, which wants a nonce.
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}
