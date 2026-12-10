# Store listing: Chrome Web Store and Edge Add-ons

Paste these into the store forms. Build the package with `sh store/build.sh` (makes `dist/leethint-<version>.zip`).

## Name
LeetHint *(the store shows the `name` in manifest.json; "LeetHints" already exists, so pick a clearly different name before
uploading, e.g. "LeetHint: Verified Hints & Mock Interviews", and put it in manifest.json)*

## One-line pitch (summary, max 132 characters)
Tested hints, brute force to optimal, solutions in 11 languages and voice mock interviews, right beside every LeetCode problem.

## Category
Education (Chrome) · Education (Edge)

## Description
<!-- Chrome Web Store rejected 1.4.0 for "keyword spam" over a list of language names: never list languages (or companies) by name here. -->
LeetHint opens beside any LeetCode problem and helps you solve it yourself, without spoiling it.

TESTED, NOT JUST GENERATED
Over 3,000 problems have hints and solutions that were run before you see them: the solution compiles and passes
LeetCode's examples in 5 languages, is reviewed for the optimal time and space complexity, and some are also
stress-tested against a brute force. Problems not covered yet get live AI hints, clearly marked "Not verified yet".

- Progressive hints: each a little more specific (approach, data structure, pseudocode, pitfalls), then the solution.
  Your score drops only as far as you needed to go.
- Brute force → optimal: see the simple solution first, what makes it slow, and the key idea that leads to the optimal one.
- Solutions in 11 programming languages, each with LeetCode's exact function signature. The 5 most popular
  are tested on LeetCode's examples.
- Check speed: will your own code get Time Limit Exceeded? An AI reads your exact code against the problem's constraints
  and names the slow line and the complexity to aim for (2 free checks a day, unlimited with your own free key).
  A quick in-browser estimate also warns when you click Run or Submit.
- Fix: paste LeetCode's failing test and get the bug explained and fixed.
- Voice mock interviews: an AI interviewer asks clarifying questions, pushes on your approach, and gives a scorecard.
  2 free interviews a day.
- Company lists: problems asked at 268 companies, sorted by how often and how recently, with ticks for what you've solved.
  Download any list as CSV.
- Guess the pattern before Hint 1, track your confidence, and see which patterns you recognise.
- Spaced-repetition revision (1 → 3 → 7 → 21 → 60 days), streaks, notes and interview follow-up questions.
- Report a wrong hint: it is re-tested automatically and replaced if it really is wrong.

No sign-up and no setup. Your progress stays in your browser. Optional: add your own free Gemini, Groq or OpenRouter key
for unlimited Fix and interviews. The key stays on your computer and goes only to that provider.

## Single purpose (Chrome form)
Helps users solve LeetCode problems on leetcode.com with progressive hints, tested solutions and practice tools (mock
interviews, revision, company lists) shown in the side panel.

## Permission justifications (Chrome form)
| Permission | Justification |
|---|---|
| sidePanel | The whole UI lives in the side panel next to the LeetCode problem. |
| storage | Saves hints, progress, stats, revision schedule, notes and settings locally. |
| tabs | Knows which LeetCode problem the active tab shows, and opens a suggested problem. |
| scripting | Reads the problem and the editor code on leetcode.com (read-only), and injects the content script into tabs opened before install. |
| webNavigation | Detects moves between problems inside LeetCode's single-page app. |
| alarms | Updates the "problems due for revision" badge after midnight. |
| Host: leetcode.com | Reads the problem statement, submission results and (when signed in) which problems the user has solved, to tick them in the Companies tab. Nothing is submitted or changed. |
| Host: leethint-api.yugthakral07.workers.dev | LeetHint's server: live hints for problems not tested yet, Fix, Check speed, mock interviews, reports and feedback. |
| Host: leethint.pages.dev | Pre-tested hint files and company lists (static files). |
| Host: api.groq.com, openrouter.ai, generativelanguage.googleapis.com | Only when the user adds their own API key: requests go straight to that provider. |

Remote code: none. All code is in the package (hint files are JSON data, never executed).

## Data use (Chrome form)
Tick these categories (declaring them is safer than under-declaring):
- **Website content**: the LeetCode problem, the user's editor code (only for Fix, interviews and the AI Check speed the user
  clicks; the automatic Run/Submit estimate runs in the browser) and interview text are sent to LeetHint's server to produce
  hints, speed verdicts and interviewer replies. Interviews, Fix and Check speed requests are not stored.
- **Personally identifiable information**: only if the user chooses to type a contact (e.g. an email) in the Feedback box.
- **Location** (Chrome's form lists "IP address" here): the server uses the IP address to limit requests and free uses
  per address. It keeps only a keyed one-way hash of it in the daily/weekly counters (deleted after at most five weeks),
  never the address itself.

Certify: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used for
creditworthiness or lending.

Privacy policy URL: https://leethint.pages.dev/privacy

## Screenshots (1280×800) and promo tile — ready in store/
Designed screenshots (store/screenshots/), upload in this order:
1. `1-overview.png` — "Your All-in-One DSA Coach": every feature at a glance
2. `2-hints.png` — "Stuck? Get a Hint, Not the Answer": the 5 hints and the score for each
3. `3-companies.png` — "Practice What Companies Actually Ask": 268 company lists with solved ticks
4. `4-brute-force-to-optimal.png` — "From Brute Force to Optimal": both solutions and Check speed
5. `5-mock-interview-and-revision.png` — "Practice Like It's the Real Interview": AI interviewer, Hire / No Hire scorecard, revision

Small promo tile (440×280): `store/promo-small-440x280.png`. Store icon: `icons/icon128.png`.

## After publishing
Optional lock-down: set the Worker's `ALLOWED_ORIGINS` to `chrome-extension://<store id>,chrome-extension://<your unpacked
dev id>` (comma-separated, both, or your own unpacked copy stops working), then `npx wrangler deploy`.
