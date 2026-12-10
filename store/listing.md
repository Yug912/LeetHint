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
<!-- As submitted 2026-12-10 after the keyword-spam rejection. Never list languages, companies or providers by name here. -->
Stuck on a LeetCode problem? Get a hint, not the answer.

LeetHint opens beside any LeetCode problem and guides you to the solution one step at a time, so you learn the pattern instead of copying code.


TESTED, NOT JUST GENERATED

More than 3,000 problems include hints and solutions that are tested before you see them:
• Every solution compiles and passes LeetCode's examples in 5 languages
• Every C++ solution was submitted to LeetCode and accepted on all of its tests
• Each one is reviewed for optimal time and space complexity
• Many are stress-tested against a brute-force solution

Problems not covered yet get live AI hints, clearly marked "Not verified yet".


PROGRESSIVE HINTS

• Guess the pattern first, then unlock hints one at a time: approach, data structure, pseudocode, pitfalls, and finally the solution
• Your score drops only as far as you needed to go. Solve it on your own to score 100
• Brute force to optimal: see the simple solution, why it is slow, and the key idea behind the optimal one
• Solutions in 11 programming languages, each with LeetCode's exact function signature


CHECK YOUR OWN CODE

• Check speed: find out whether your code will hit Time Limit Exceeded. AI reviews your exact code against the problem's constraints, points to the slow line and tells you the complexity to aim for
• A quick in-browser estimate also warns you when you click Run or Submit
• Fix: paste LeetCode's failing test case to get the bug explained and corrected


INTERVIEW PRACTICE

• Voice mock interviews with an AI interviewer who asks clarifying questions, challenges your approach and gives a Hire / No Hire scorecard
• Interview-style follow-up questions after you solve a problem


COMPANY QUESTIONS

• Problems asked at 268 companies, sorted by frequency and recency
• Solved problems are ticked so you can track your progress
• Download any list as CSV


REVISION AND PROGRESS

• Spaced-repetition reviews at 1, 3, 7, 21 and 60 days
• Any due review can be taken as a mock interview
• Streaks, notes, confidence tracking and pattern-recognition stats


QUALITY YOU CAN REPORT

Found a wrong hint? Report it. It is re-tested automatically and replaced if it is wrong.


FREE AND PRIVATE

• No account and no setup
• Your progress is stored in your browser
• When you use AI features, the problem and your code are sent only to generate the answer
• Hints are always free. Check speed and mock interviews include 2 free uses a day, and Fix 3
• For unlimited use, add your own free API key from a supported AI provider. It stays on your computer and is sent only to that provider


LeetHint is an independent project and is not affiliated with or endorsed by LeetCode.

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
