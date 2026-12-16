// api/config.js
// Where the extension sends AI requests. These are PUBLIC URLs, not secrets —
// all API keys live on the server (see backend/README.md).
//
// After `npm run deploy` in backend/, paste your Worker URL here. While
// developing locally with `npm run dev`, use 'http://localhost:8787'.
// The server and the hint site answer with CORS headers, so no host permission is needed for them.
export const BACKEND_URL = 'https://leethint-api.yugthakral07.workers.dev';

// Static hint files (this repo's cache-site/ folder on Cloudflare Pages), read
// before the server: a problem with a file costs no AI call at all
export const CACHE_URL = 'https://leethint.pages.dev';

// Accuracy first: hints and solutions come ONLY from verified static files
// (compiled, LeetCode's examples or two independent stress tests, optimality
// review — tools/trust.mjs). A problem without one shows "being verified"
// instead of an unchecked AI answer. Fix, translations and mock interviews
// still use the AI (they are about the user's own code or language).
export const VERIFIED_ONLY = true;
// No verified file yet (a new or rare problem): ask the AI live instead of
// showing nothing — always with a "Not verified yet" notice. A verified file,
// once published, always wins.
export const LIVE_FALLBACK = true;
