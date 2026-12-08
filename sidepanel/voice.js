// sidepanel/voice.js — Mock Interview voice: the interviewer speaks with
// speechSynthesis; the candidate answers with webkitSpeechRecognition.
// Both are built into Chrome (free, no API key). Note: Chrome's speech
// recognition sends the audio to Google's servers to transcribe it.

// ─────────────────────────────────────────────
// 1. SPEAKING
// ─────────────────────────────────────────────
let muted = false;
let speaking = false;
let preferredVoice = null;
const speakListeners = new Set();

export const isSpeaking = () => speaking;
export const isMuted = () => muted;
export function setMuted(value) {
  muted = !!value;
  if (muted) stopSpeaking();
}
// fn(true) when the interviewer starts talking, fn(false) when done
export const onSpeakingChange = fn => speakListeners.add(fn);

function setSpeaking(value) {
  speaking = value;
  speakListeners.forEach(fn => fn(value));
}

// ── The interviewer's voice: a natural-sounding FEMALE English voice ──
// Voice names differ per system, so they're ranked by name:
//   Windows/Edge: "Microsoft Neerja/Aria/Jenny Online (Natural)", Heera, Zira
//   Mac: Veena (en-IN), Samantha, Ava/Zoe/Allison (Premium/Enhanced), Karen, Moira, Tessa
//   Chrome's own: "Google UK English Female", "Google US English" (female)
const FEMALE = /\b(neerja|aria|jenny|ava|emma|michelle|sonia|libby|natasha|clara|heera|zira|hazel|susan|veena|samantha|allison|zoe|karen|moira|tessa|fiona|victoria|serena|kate|female|google us english|nicky|joelle|isha|lekha)\b/i;
const MALE = /\b(male|david|mark|ravi|prabhat|guy|ryan|daniel|alex|fred|rishi|aaron|arthur|gordon|oliver|thomas|james|lee|reed|rocko|grandpa|eddy|ralph|albert|junior)\b/i;
const NATURAL = /natural|online|premium|enhanced|neural/i;
// Mac's joke and robotic voices — never the interviewer
const NOVELTY = /\b(bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|grandma|grandpa|junior|ralph|albert|fred|kathy|flo|sandy|shelley|eddy|reed|rocko)\b/i;

// → the best voice, or null. Pure, so it can be tested.
export function rankVoices(voices) {
  const score = v => {
    if (!/^en/i.test(v.lang || '')) return -1000;
    let s = NOVELTY.test(v.name) ? -300 : 0;
    const female = FEMALE.test(v.name) && !/\bmale\b/i.test(v.name.replace(/female/i, ''));
    if (female) s += 100; else if (MALE.test(v.name)) s -= 100;
    if (NATURAL.test(v.name)) s += 40;                 // neural voices sound far more human
    if (/^google/i.test(v.name)) s += 20;              // Chrome's own voices beat the old system ones
    if (v.lang === 'en-IN') s += 8; else if (/en-(US|GB)/i.test(v.lang)) s += 5;   // matches the en-IN recogniser
    if (v.localService === false) s += 2;
    return s;
  };
  return [...voices].filter(v => score(v) > -1000).sort((a, b) => score(b) - score(a))[0] || null;
}
function pickVoice() {
  const voices = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : [];
  return voices.length ? rankVoices(voices) : null;
}
if (typeof speechSynthesis !== 'undefined') {
  speechSynthesis.addEventListener?.('voiceschanged', () => { preferredVoice = pickVoice(); });
}

// ── What the voice reads: no markdown, and code-ish notation said the way a person says it ──
export function speechText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')                              // a code block isn't read out
    .replace(/[*_`#>~]+/g, '')                                    // markdown marks
    .replace(/\bO\(\s*([^()]*(?:\([^()]*\)[^()]*)*)\s*\)/g, (_, x) => `O of ${x}`)   // O(n log n) → O of n log n
    .replace(/\b(\w+)\s*\^\s*2\b/g, '$1 squared').replace(/\b(\w+)\s*\^\s*3\b/g, '$1 cubed')
    .replace(/\b10\s*\^\s*(\d+)/g, '10 to the power $1').replace(/\b(\w+)\s*\^\s*(\w+)/g, '$1 to the power $2')
    .replace(/[²]/g, ' squared').replace(/[³]/g, ' cubed')
    .replace(/<=|≤/g, ' less than or equal to ').replace(/>=|≥/g, ' greater than or equal to ')
    .replace(/!=|≠/g, ' not equal to ').replace(/==/g, ' equals ')
    .replace(/(\w)\[(\w+)\]/g, '$1 of $2')                        // nums[i] → nums of i
    .replace(/\blog\s*\(\s*(\w+)\s*\)/gi, 'log $1')                  // log(n) → log n
    .replace(/\s+/g, ' ').trim();
}
// Sentence by sentence: natural pauses, and Chrome's Google voices stop after ~15 s in one utterance
export function sentences(text) {
  const out = [];
  for (const part of String(text || '').match(/[^.!?]+[.!?]+["')]*\s*|[^.!?]+$/g) || []) {
    const t = part.trim();
    if (!t) continue;
    if (out.length && (out.at(-1).length < 25 || t.length < 12)) out[out.length - 1] += ' ' + t;   // don't chop tiny bits
    else if (t.length > 220) out.push(...t.split(/(?<=[,;:])\s+/));                                 // a very long one: at commas
    else out.push(t);
  }
  return out;
}

let speakRun = 0;
// Resolves when the interviewer has finished speaking (or immediately if muted)
export function speak(text) {
  return new Promise(resolve => {
    const parts = sentences(speechText(text));
    if (muted || !parts.length || typeof speechSynthesis === 'undefined') return resolve();
    speechSynthesis.cancel();
    const run = ++speakRun;
    preferredVoice = preferredVoice || pickVoice();
    let ended = false;
    const finish = () => {
      if (ended) return;
      ended = true;
      setSpeaking(false);
      resolve();
    };
    const next = i => {
      if (run !== speakRun || muted || i >= parts.length) return finish();   // stopped, or all said
      const u = new SpeechSynthesisUtterance(parts[i]);
      if (preferredVoice) { u.voice = preferredVoice; u.lang = preferredVoice.lang; } else u.lang = 'en-IN';
      u.rate = 0.98;      // a calm interviewer's pace
      u.pitch = 1.0;
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        clearTimeout(guard);
        setTimeout(() => next(i + 1), 120);   // a short breath between sentences
      };
      // Chrome sometimes never fires onend — don't leave the mic locked forever
      const guard = setTimeout(go, 3000 + parts[i].length * 90);
      u.onend = go;
      u.onerror = go;
      speechSynthesis.speak(u);
    };
    setSpeaking(true);
    next(0);
  });
}

export function stopSpeaking() {
  speakRun++;   // ends a sentence-by-sentence run
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  if (speaking) setSpeaking(false);
}


// ─────────────────────────────────────────────
// 2. MICROPHONE PERMISSION
//    A side panel can't show Chrome's "allow microphone" prompt, so the first
//    time it's opened once in a normal extension tab (mic-permission.html).
//    After that the permission covers the side panel too.
// ─────────────────────────────────────────────
export const speechSupported = () => !!(globalThis.webkitSpeechRecognition || globalThis.SpeechRecognition);

export async function micPermission() {
  try {
    return (await navigator.permissions.query({ name: 'microphone' })).state;   // granted | denied | prompt
  } catch {
    return 'prompt';
  }
}

export function openMicPermissionPage() {
  return chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/mic-permission.html') });
}


// ─────────────────────────────────────────────
// 3. LISTENING — push-to-talk
//    start() begins a listening session; recognition runs continuously and
//    restarts itself after silences until stop(). stop() resolves with
//    everything that was said. Never listens while the interviewer speaks.
// ─────────────────────────────────────────────
export class Listener {
  constructor({ onTranscript, onStateChange, onError } = {}) {
    this.onTranscript = onTranscript || (() => {});
    this.onStateChange = onStateChange || (() => {});
    this.onError = onError || (() => {});
    this.active = false;     // the user wants to be listening
    this.finalText = '';     // finished phrases from earlier recognition runs
    this.runFinal = '';      // finished phrases in the current run
    this.interim = '';
    this.rec = null;
    this.stopResolve = null;
  }

  get text() {
    return [this.finalText, this.runFinal, this.interim].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  start() {
    if (this.active || speaking) return false;
    const Rec = globalThis.webkitSpeechRecognition || globalThis.SpeechRecognition;
    if (!Rec) { this.onError('unsupported'); return false; }
    this.active = true;
    this.finalText = this.runFinal = this.interim = '';
    this.onTranscript('');
    this.onStateChange(true);
    this.spawn(Rec);
    return true;
  }

  spawn(Rec = globalThis.webkitSpeechRecognition || globalThis.SpeechRecognition) {
    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = e => {
      let fin = '', interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += t + ' '; else interim += t;
      }
      this.runFinal = fin.trim();
      this.interim = interim.trim();
      this.onTranscript(this.text);
    };
    rec.onerror = e => {
      // 'no-speech' / 'aborted' just end this run; onend restarts it
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.active = false;
        this.onError('not-allowed');
      } else if (e.error === 'network') {
        this.onError('network');
      } else if (e.error === 'audio-capture' || e.error === 'language-not-supported') {
        // No microphone (or none Chrome can use): stop, or onend would restart it in a tight loop
        this.active = false;
        this.onError(e.error === 'audio-capture' ? 'no-mic' : 'unsupported');
      }
    };
    rec.onend = () => {
      // Keep what this run heard, then restart if still in a listening session
      if (this.runFinal || this.interim) {
        this.finalText = [this.finalText, this.runFinal, this.interim].filter(Boolean).join(' ');
      }
      this.runFinal = this.interim = '';
      this.rec = null;
      if (this.active && !speaking) {
        try { this.spawn(); return; } catch { this.active = false; }
      }
      this.finishStop();
    };
    this.rec = rec;
    try { rec.start(); } catch { /* already started — harmless */ }
  }

  // Ends the session; resolves with the full transcript
  stop() {
    return new Promise(resolve => {
      this.stopResolve = resolve;
      this.active = false;
      if (this.rec) {
        try { this.rec.stop(); } catch { this.finishStop(); }
        // Final results arrive in onend; don't wait forever for them
        setTimeout(() => this.finishStop(), 1500);
      } else {
        this.finishStop();
      }
    });
  }

  // Drops everything (e.g. the interviewer started speaking)
  abort() {
    this.active = false;
    this.finalText = this.runFinal = this.interim = '';
    try { this.rec?.abort(); } catch { /* ignore */ }
    this.rec = null;
    this.onStateChange(false);
  }

  finishStop() {
    const resolve = this.stopResolve;
    if (!resolve && this.active) return;
    this.stopResolve = null;
    this.onStateChange(false);
    resolve?.(this.text);
  }
}
