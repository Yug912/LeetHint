// POST /api/v1/chat/completions → relay/adaption-relay.js
import { fromEnv } from '../../../adaption-relay.js';
export const maxDuration = 300;   // a long interviewer reply may stream for a while
export function POST(request) { return fromEnv(request); }
