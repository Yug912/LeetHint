# Store listing: Chrome Web Store and Edge Add-ons

Paste these into the store forms. Build the package with `sh store/build.sh` (makes `dist/leethint-<version>.zip`).

## Name
LeetHint *(the store shows the `name` in manifest.json; "LeetHints" already exists, so pick a clearly different name before
uploading, e.g. "LeetHint: Verified Hints & Mock Interviews", and put it in manifest.json)*

## One-line pitch (summary, max 132 characters)
Tested hints, brute force to optimal, solutions in 5 languages and voice mock interviews, right beside every LeetCode problem.

## Category
Developer Tools (Chrome) · Developer tools (Edge)

## Description
LeetHint opens beside any LeetCode problem and helps you solve it yourself, without spoiling it.

TESTED, NOT JUST GENERATED
Over 3,000 problems have hints and solutions that were run before you see them: the solution compiles, passes LeetCode's
examples and two independent stress tests, and is checked for the optimal time and space complexity. Problems not
covered yet get live AI hints, clearly marked "Not verified".

- Progressive hints: each a little more specific (approach, data structure, pseudocode, pitfalls), then the solution.
  Your score drops only as far as you needed to go.
- Brute force → optimal: see the simple solution first, what makes it slow, and the key idea that leads to the optimal one.
- Solutions in C++, Python, Java, JavaScript and C, each tested on LeetCode's examples.
- Check speed: will your own code get Time Limit Exceeded? An AI reads your exact code against the problem's constraints
  and names the slow line and the complexity to aim for (2 free checks a day, unlimited with your own free key).
  A quick in-browser estimate also warns when you click Run or Submit.
- Fix: paste LeetCode's failing test and get the bug explained and fixed.
- Voice mock interviews: an AI interviewer asks clarifying questions, pushes on your approach, and gives a scorecard.
  2 free interviews a day.
- Company lists: problems asked at 260 companies, sorted by how often and how recently, with ticks for what you've solved.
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

Certify: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used for
creditworthiness or lending.

Privacy policy URL: https://leethint.pages.dev/privacy

## Screenshots (1280×800, 3–5)
1. Hints tab: tested hints with the score bar
2. Solution: Brute force | Optimal tabs with the "From brute force to optimal" strip
3. Mock interview in progress, and the scorecard
4. Companies tab: a company's list with solved ticks and the CSV button
5. Stats tab: streak, pattern recognition, confidence

## After publishing
Send the extension ID so the Worker's `ALLOWED_ORIGINS` can be set to `chrome-extension://<id>` (then `npx wrangler deploy`).
