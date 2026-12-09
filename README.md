<div align="center">

<img src="icons/logo.png" alt="LeetHint logo" width="160">

# LeetHint

### *Solve Smarter, Not Harder*

**Tested hints, brute force to optimal, company questions and voice mock interviews — beside every LeetCode problem.**

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-in%20review-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://leethint.pages.dev)
[![Accepted on LeetCode](https://img.shields.io/badge/Accepted%20on%20LeetCode-3%2C163-22c55e?style=for-the-badge&logo=leetcode&logoColor=white)](#-accuracy-first)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-orange?style=for-the-badge&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](LICENSE)

**[🌐 leethint.pages.dev](https://leethint.pages.dev)**

<br/>

> 🧠 Unlock 5 hints one at a time (pattern, technique, pseudocode, edge cases, then the solution), so you only see as much as you need.  
> Every hint is grounded on a C++ solution that was Accepted on LeetCode, so hints, code and complexity always agree.  
> 🎙️ Practise out loud with a voice mock interview, and 🔁 lock problems in with spaced-repetition revision.

<br/>

<img src="cache-site/img/overview.jpg" alt="LeetHint: your all-in-one DSA coach beside every LeetCode problem" width="860">

</div>

---

## ✨ Features

### 🎯 5 Progressive Hints
Unlock **one hint at a time**, from a nudge to the full solution — no account, API key or setup needed:

<img src="cache-site/img/hints.jpg" alt="Hint ladder: Hint 1 scores 100 down to the solution at 20" width="720">


| Hint | Name | What it gives you |
|------|------|-------------------|
| 💡 Hint 1 | **Pattern Recognition** | A pointed question about the real constraints — no algorithm spoilers |
| 🔑 Hint 2 | **Concrete Technique** | Names the exact data structure with a walkthrough step on a real example |
| 📋 Hint 3 | **Algorithm Skeleton** | Language-neutral pseudocode for the happy path |
| ⚠️ Hint 4 | **Edge Cases & Gotchas** | 3–5 valid edge cases with exact expected outputs and the concrete bug each one catches |
| 💀 Hint 5 | **Solution, 11 languages** | Copy-paste-ready code using LeetCode's exact signature — C++, Java, Python, C, JavaScript, TypeScript, C#, Go, Kotlin, Swift, Rust |

### ✅ Accuracy First
- **Accepted on LeetCode** — all **3,163** published C++ solutions were submitted to LeetCode on test accounts and passed **every** test, with the exact code read back. Wrong ones were fixed and re-submitted until Accepted
- **Tested before you see it** — each solution compiles and passes LeetCode's examples in C++, Java, Python, JavaScript and C, and is reviewed for optimal time and space; design and "any valid answer" problems get a **strict check** (two independent AI-written stress tests against a brute force, plus a maximum-size timing test)
- **Trust gate** — only files that passed are published; problems without one get live AI hints clearly marked **"Not verified yet"**
- **Report a wrong hint** — it is re-checked automatically and taken down if the failure is confirmed
- **Solve first, then teach** — the model solves the problem and traces its code on every example *before* writing hints, so every hint leads to the same correct approach
- **Exact problem data** — statement, constraints, topic tags, official hints and the C++ signature come straight from LeetCode's API (constraints like `10^5` are never mangled)
- **🔧 Fix button** — re-checks the solution against the examples and constraints and repairs it
- **Signature check** — the code is compared with LeetCode's own starter code; a renamed class or method is fixed automatically (design problems like `LRUCache` keep their own class)
- **Harder problems, more thinking** — Hard problems get extra reasoning time
- **Your language, instantly** — pick a language once; from then on its code arrives in the same reply as the hints (no extra wait). Switch to another language and only that one is translated, on demand
- **Translations, not re-solves** — other languages come from the verified C++ solution, so the algorithm and TC/SC stay identical

### ⚡ Fast & Live
- **Streaming** — the hints layout opens instantly and Hint 1 appears word by word as it's written
- **One request per problem**, sent to the fastest available AI provider
- **Cached** — revisiting a problem is instant, and every problem is cached on the server for everyone: once anyone has opened it, in any language, it loads instantly for all users without spending AI tokens
- **Follows you** — switch problems (Next, links, back/forward, tabs) and the panel updates automatically

### 📊 Smart Scoring System
Your **performance score** drops the more hints you use:

```
Hint 1 only  → 100 pts  (SOLO)
Hint 2 used  →  80 pts  (SHARP)
Hint 3 used  →  60 pts  (GOOD)
Hint 4 used  →  40 pts  (GUIDE)
Show Answer  →  20 pts  (READ)
```

Each solved problem logs to your **Stats tab** with timestamp, difficulty, and score.

### ✅ Automatic Solve Detection
Press **Submit** (or `Ctrl/Cmd + Enter`) and LeetHint notices when that submission comes back **Accepted** — no need to log the solve yourself. Detection is **read-only**: it only watches the page and never adds or changes anything on LeetCode. Old accepted submissions opened from the Submissions tab don't count.

### 🧠 Spaced-Repetition Revision
Problems you struggled with come back on a schedule until you can solve them cold:

- **Joins the queue** when you use **Hint 4 or the solution**, or solve at **GOOD or lower** — never twice. You can also add any problem with **Add to revision**
- **Review steps:** `1 → 3 → 7 → 21 → 60` days, counted in local calendar days (due from midnight)
- **Each review moves it:** SOLO → next step · SHARP / GOOD → same step again · GUIDE / READ → back to 1 day
- **Mastered** after a SOLO at the 60-day step, or whenever you press **✓ Done**
- **Fresh attempts** — a due problem reopens with hints locked and the score back at 100; a review never counts as a new solve in Stats
- **Daily limit** — set how many reviews you want per day; extra due problems roll over to the next days

The **Revision tab** shows **Due today** (with how many days overdue), **Upcoming** (with due dates) and **Mastered**. The number due today also appears as a 🔔 **badge on the extension icon**.

### 🎙️ Voice Mock Interview
A mock interview with an AI interviewer on the problem you have open — **2 free 15-minute interviews a day**, or the full 30 minutes with your own free key:

<img src="cache-site/img/interview.jpg" alt="An AI mock interview in progress, the Hire scorecard and the revision schedule" width="720">


- The interviewer **speaks** to you; answer **by voice** (tap or hold to talk) or by typing
- Moves through real interview stages: **Intro → Clarify → Approach → Coding → Testing → Complexity → Feedback**
- **Reads your editor** every minute and reacts to meaningful code changes; nudges you to think out loud after 3 quiet minutes
- Timer, stage tracker, hint counter and mute — the normal hint ladder is locked while it runs
- Survives a panel reload — the session is saved and resumed
- Ends with a **scorecard** (problem solving, communication, coding, testing) and a **Strong Hire / Hire / No Hire** signal; past interviews are listed on the Stats tab
- **Review as interview** — take a due revision as a mock interview; the signal sets the next review, capped by the hints you needed (a Strong Hire after 3 hints still resets)

> The first time, LeetHint opens a small page to ask for microphone access, since Chrome can't show the permission prompt inside the side panel.

### 🧩 Train How You Think
- **Guess the pattern** before Hint 1 — a skippable row of chips; Stats shows how often you spot each pattern, and patterns under 50% become revision suggestions
- **Confidence check** — "Will you solve this without hints?" — then Stats tells you if you're over- or underconfident, per difficulty
- **Tilt detector** — after 3 wrong submissions in 10 minutes, or a long time without progress, one gentle card: take a break, unlock the next hint, or try an easier problem on the same pattern
- **TLE warning** — a heuristic that compares your loops with the constraints ("nested loops look like O(n²); with n up to 10^5 aim for O(n log n)")
- **Déjà vu** — "This looks like #146 LRU Cache, which you solved 3 weeks ago with Hint 3"
- **Interview follow-ups** after a solve, answers hidden until clicked
- **Streaks** and a **CSV export** of your stats, revision and interviews

### 🏢 Companies Tab
Practise what companies actually ask: the most-asked problems at **268 companies**, ranked by how often and how recently they come up.

<img src="cache-site/img/companies.jpg" alt="Google's most-asked LeetCode problems with solved ticks" width="720">

- **Filters** — difficulty, and asked in the last 30 days, 3 months or 6 months; hide solved or Premium problems
- **✓ Solved ticks** read from your own LeetCode account (with your session, nothing leaves leetcode.com), plus Top 50 and overall progress
- **Practise a random unsolved top-50 problem**, and **download any list as CSV**
- **"Asked by"** — company chips on every problem

### 🪜 Brute Force → Optimal
See the simple solution first, why it is slow, and the key idea behind the optimal one — both in your language, with LeetCode's exact signature.

<img src="cache-site/img/optimal.jpg" alt="Brute force and optimal solutions with the TC/SC checker and Check speed" width="720">

- **⏱️ Check speed** — will *your* code get Time Limit Exceeded? An AI reads your exact code against the problem's constraints and names the slow line and the complexity to aim for. A quick in-browser estimate also warns when you press Run or Submit

### 📐 TC / SC Checker
Enter your own complexity and check it against the solution:
- **Time & Space Complexity** of the actual solution code — not a generic guess
- **Space breakdown** — shows exactly what uses memory (maps, recursion depth, queues…)
- **Smart matching** — equivalent forms count as correct: `m+n` = `n+m`, `n²` = `n^2`, `log₂ n` = `log n`
- **Algorithm Pattern** — e.g., Sliding Window, Two Pointers, DP, Backtracking

### 🔒 Privacy First
- **No API keys in the extension** — they live only on the server, as encrypted secrets
- Only the problem's public data is sent to the server — no account, no personal data
- Mock interview conversations are **never cached or logged** on the server
- Falls back to **Chrome's built-in AI** (`window.ai`) if the server can't be reached
- Zero data collection — your stats, revision queue and interview history stay in Chrome's local storage
- An **anonymous install ID** (a random number) is sent for fair-use limits and free trials — never linked to you
- **Your own key** (optional) is stored only in your browser and sent only to that provider — never to the LeetHint server

> **Note on voice:** spoken answers are transcribed by Chrome's built-in speech recognition, which sends the audio to Google's servers. Type your answers instead if you'd rather not.

---

## 🚀 Getting Started

### Chrome Web Store

LeetHint has been submitted to the Chrome Web Store and is **in review**. The link will appear on [leethint.pages.dev](https://leethint.pages.dev) once it is published.

### Installation (Developer Mode)

Load it locally in 30 seconds:

1. **Clone this repository**
   ```bash
   git clone https://github.com/Yug912/LeetHint.git
   cd LeetHint
   ```

2. **Open Chrome Extensions**
   - Go to `chrome://extensions/`
   - Toggle **Developer mode** ON (top-right)

3. **Load the extension**
   - Click **"Load unpacked"**
   - Select the cloned `LeetHint` folder

4. **Pin it** to your toolbar for quick access 📌

---

## 🔑 Zero Setup — No API Key Needed

Install the extension, open a problem, and hints start streaming. All AI calls go through the
**LeetHint server** (a Cloudflare Worker), which holds the API keys — users never see or enter one.

- **Instant for most problems** — pre-generated, compile-checked hint files are read first (no AI call at all)
- **Fast** — the server uses the fastest providers first (Groq, Cerebras, Adaption), then Workers AI, OpenRouter and Gemini
- **Shared cache** — once anyone has opened a problem, it loads instantly for everyone
- **Never stuck** — a provider that hits its limit is skipped automatically; if a reply is cut off before the code, the solution is fetched separately

> **Server unreachable?** LeetHint falls back to Chrome's built-in AI for basic hints (no solution code).
> **Server busy?** You wait in line (the panel shows it) instead of seeing an error.

### Free trials and your own key

Hints are always free. Without a key, **Fix** is free 3 times a day, **Check speed** 2 times a
day, and **2 mock interviews a day** (15 minutes each). Add a free key of your own (Gemini at
[aistudio.google.com/apikey](https://aistudio.google.com/apikey) or Groq at
[console.groq.com/keys](https://console.groq.com/keys), no card) in **Stats → Settings**
for unlimited Fix and full 30-minute interviews — requests then go straight from your
browser to that provider.

### Running your own server

Forked the project? Deploy your own backend in ~5 minutes — see **[backend/README.md](backend/README.md)** —
then set `BACKEND_URL` in [`api/config.js`](api/config.js). Your keys stay in Cloudflare's encrypted secrets.

---

## 🧩 How It Works

```
┌──────────────────────────── Chrome ─────────────────────────────┐
│  LeetCode tab                         LeetHint side panel       │
│  content.js ── problem data ───────▶  sidepanel.js + api/ai.js  │
│  (LeetCode GraphQL: statement,        • hints, score, stats     │
│   limits, C++ signature, tags;        • revision tab, TC/SC     │
│   "Accepted" solve detection)         • mock interview (voice)  │
│        ▲                                     │                  │
│  service-worker.js (navigation, relay,       │ problem data /   │
│   due-revisions badge)                       │ interview state  │
└──────────────────────────────────────────────┼──────────────────┘
                                               ▼  (no keys, no prompts)
                          ┌──────── LeetHint server (backend/) ────────┐
                          │ builds prompt (shared/prompts.js)           │
                          │ rate limit · shared cache · provider order  │
                          │ API keys = encrypted Worker secrets         │
                          └──────┬────────────────────────────────────┘
                                 ▼  streamed reply: solve → hints → code
                                    (or the interviewer's next turn)
          Groq · Cerebras · Adaption · Workers AI · OpenRouter · Gemini
```

### File Structure

```
LeetHint/
├── manifest.json          # Extension config (MV3)
├── api/
│   ├── ai.js              # Server client, streaming parser, built-in AI fallback, TC/SC matcher
│   ├── interview.js       # Mock interview: reply/scorecard parsing, stage rules, summaries
│   ├── direct.js          # Your own API key: calls Gemini / Groq / OpenRouter directly
│   ├── companies.js       # Company tags ("Asked by")
│   ├── company-lists.js   # Company lists: ranking, filters, period
│   ├── remote.js          # Remote switches (GET /config)
│   └── config.js          # BACKEND_URL + CACHE_URL (public — no secrets)
├── shared/
│   ├── prompts.js         # All prompts — used by the server AND the offline fallback
│   ├── revision.js        # Spaced-repetition schedule (pure logic, shared by panel + worker)
│   ├── patterns.js        # Pattern-guess matching
│   ├── complexity.js      # TLE heuristic (constraints vs loop nesting)
│   ├── insights.js        # Confidence, tilt, déjà vu, streaks, CSV
│   └── html-text.js       # Statement HTML → text without a DOM (Worker + tools)
├── backend/               # Cloudflare Worker that holds the API keys — see backend/README.md
│   ├── src/index.js       # Routes, validation, limits, trials, cache, streaming
│   ├── src/providers.js   # Cerebras / Groq / Workers AI / OpenRouter / Gemini with model fallbacks
│   ├── src/quota.js       # QuotaKeeper Durable Object (global limits, daily budget)
│   ├── src/gate.js        # ProblemGate Durable Object (merges identical misses)
│   ├── src/store.js       # D1 cache, reports, trials, blocklist
│   ├── src/refresh.js     # Monday cron: newest problems
│   ├── migrations/        # D1 schema
│   └── wrangler.toml      # Worker config (no secrets)
├── cache-site/            # leethint.pages.dev: homepage, privacy policy, tested hint files (cache/), index.json
├── tools/
│   ├── prefill.mjs        # Generates the static hint files (compile-checked)
│   ├── strict-check.mjs   # Stress tests + optimality review for files the normal checks can't verify
│   ├── trust.mjs          # Trust gate: which hint files may go live
│   ├── publish-cache.mjs  # Publishes trusted files to the cache site
│   └── export-d1.mjs      # Weekly export of new D1 rows to the cache site
├── store/                 # build.sh (Chrome Web Store / Edge zip), listing text, screenshots, promo tile
├── background/
│   └── service-worker.js  # Navigation detection, message relay, due-revisions badge
├── content/
│   ├── content.js         # LeetCode problem data (GraphQL + DOM fallback), solve detection
│   └── content.css        # Content-script styles
├── sidepanel/
│   ├── sidepanel.html     # Side panel UI (Hints · Revision · Companies · Stats tabs)
│   ├── sidepanel.css      # Styling (dark mode, glassmorphism)
│   ├── sidepanel.js       # Main logic: hints, score, stats, revision tab
│   ├── interview.js       # Mock interview UI and session flow
│   ├── companies.js       # Companies tab (lists, filters, solved ticks, CSV)
│   ├── extras.js          # Pattern guess, confidence, tilt, TLE, déjà vu, settings, reports
│   ├── editor.js          # Reads (never changes) the LeetCode editor
│   ├── voice.js           # Speech synthesis + speech recognition
│   └── mic-permission.*   # One-time microphone permission page
├── data/
│   ├── companies.json     # Problem → company mapping database
│   ├── company-problems.json # Company lists (268 companies, frequency + recency)
│   └── build_companies.py # Script to build the companies DB
├── tests/                 # node --test tests/*.test.mjs (LEETHINT_LIVE=1 adds the GraphQL smoke test)
└── icons/
```

---

## 🎨 UI Preview

<table>
  <tr>
    <td align="center"><strong>Hints</strong></td>
    <td align="center"><strong>Brute force → Optimal</strong></td>
  </tr>
  <tr>
    <td align="center"><img src="cache-site/img/hints.jpg" alt="Hints" width="420"/></td>
    <td align="center"><img src="cache-site/img/optimal.jpg" alt="Brute force to optimal" width="420"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Companies</strong></td>
    <td align="center"><strong>Mock interview &amp; revision</strong></td>
  </tr>
  <tr>
    <td align="center"><img src="cache-site/img/companies.jpg" alt="Companies tab" width="420"/></td>
    <td align="center"><img src="cache-site/img/interview.jpg" alt="Mock interview and revision" width="420"/></td>
  </tr>
</table>

**Design highlights:**
- 🌑 **Dark mode** by default — built for late-night grinding
- ✨ **Glassmorphism** — frosted-glass cards with backdrop blur
- 🎞️ **Micro-animations** — smooth hint unlock transitions
- 🔤 **Inter + JetBrains Mono** — premium typography combo

---

## 🧠 Prompt Engineering

LeetHint uses carefully tuned prompts that enforce:
- **Solve before hinting** — one reply contains approach → TC/SC → Hints 1–4 → code, all derived from a solution the model has traced on every example
- **Implementation-specific complexity** — space is derived item by item from the actual code
- **Verifiable edge cases** — Hint 4 must show exact expected outputs and a concrete wrong implementation, never vague "may fail" warnings
- **No spoilers in early hints** — Hint 1 never names the algorithm
- **Problem-specific examples** — uses *actual* numbers from the problem, not generic placeholders
- **Strict output format** — delimiter-based parsing (`---HINT1---`, `---TC---`, etc.), parsed incrementally while streaming
- **Nested Big-O parsing** — custom paren-counting extractor handles `O(n·log(log(n)))` correctly

---

## ⚙️ Permissions Explained

| Permission | Why it's needed |
|------------|----------------|
| `sidePanel` | Show the hint panel alongside LeetCode |
| `storage` | Save your hints cache, progress, stats, settings and own key locally |
| `tabs` | Detect when you navigate to a new problem; open linked problems |
| `scripting` | Inject the content script; read (never change) the editor code for interviews, the tilt detector and the TLE check |
| `webNavigation` | Track problem page transitions |
| `alarms` | Refresh the due-revisions badge just after local midnight |
| `https://leetcode.com/*` | Access LeetCode pages |
| `https://leethint-api.yugthakral07.workers.dev/*` | Call the LeetHint server (change it if you deploy your own) |
| `https://leethint.pages.dev/*` | Read the pre-generated hint files and company tags |
| `https://generativelanguage.googleapis.com/*`, `https://api.groq.com/*`, `https://openrouter.ai/*` | Only with your own key: call that provider directly |
| `http://localhost:8787/*` | Local server during development (removed by `store/build.sh`) |

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Extension Framework | Chrome Extension Manifest V3 |
| Backend | Cloudflare Worker (rate limiting, KV cache, encrypted secrets) |
| AI Providers | Groq (GPT-OSS 120B), Cerebras, Adaption, Cloudflare Workers AI, OpenRouter, Google Gemini |
| Problem Data | LeetCode GraphQL API (DOM scraping fallback) |
| Fallback AI | Chrome Built-in AI (`window.ai`) |
| Voice | Web Speech API (`speechSynthesis`, `webkitSpeechRecognition`) |
| Tests | Node's built-in test runner (`node --test`) |
| Styling | Vanilla CSS with CSS Variables |
| Fonts | Inter, JetBrains Mono (Google Fonts) |
| Data | Company lists (268 companies) + tested hint files on Cloudflare Pages |

---

## 🤝 Contributing

Contributions are welcome! Here's how to get started:

1. Fork the repository
2. Create your feature branch: `git checkout -b feature/amazing-feature`
3. Commit your changes: `git commit -m 'Add some amazing feature'`
4. Push to the branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

Run the tests before opening a PR (Node 18+, no install needed):

```bash
node --test tests/*.test.mjs
```

### Ideas for contributions
- [ ] Support for more coding platforms (HackerRank, Codeforces)
- [ ] Achievement badges
- [ ] Dark/light theme toggle
- [ ] Tested hints in more languages (Python run on LeetCode, like C++)

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

## 🙏 Acknowledgements

- [Google AI Studio](https://aistudio.google.com/) — for the Gemini API
- [OpenRouter](https://openrouter.ai/) — for multi-model API access
- [LeetCode](https://leetcode.com/) — for the amazing problem platform
- [Chrome for Developers](https://developer.chrome.com/docs/extensions/) — for MV3 documentation
- [liquidslr/leetcode-company-wise-problems](https://github.com/liquidslr/leetcode-company-wise-problems) — company-wise problem lists with frequency and recency (Companies tab and "Asked by"; rebuilt with `python3 -I data/build_company_data.py`)

---

<div align="center">

**Made with ❤️ by [Yug Thakral](https://github.com/Yug912)**

*If LeetHint helped you crack an interview, give it a ⭐!*

</div>
