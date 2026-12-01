// GET /api/health → { ok, configured } (never shows the settings themselves)
import { fromEnv } from '../adaption-relay.js';
export function GET(request) { return fromEnv(request); }
