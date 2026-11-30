// tools/finish-plan.mjs — what is still missing, and how tools/finish-remaining.sh
// handles it (Feature 5: the last hard problems). Pure: no network, no files.
//
//   • no file yet, Easy/Medium   → generate on Groq (it handles these well)
//   • no file yet, Hard          → generate on Adaption with a DIFFERENT model
//                                  (qwen3.5-397b; glm-5.2 already failed them)
//   • a file the strict check failed for good (wrong / too slow / not optimal)
//                                → regenerate it, telling the model what was wrong
// Each problem gets a limited number of tries here, so a problem no model can
// solve correctly stops costing credits; it simply stays off the site.

export const LIMITS = { groqTries: 4, hardTries: 3, regenTries: 3, perRun: { groq: 8, hard: 4, regen: 4 } };

// state: data/prefill-state.json · groqState / hardState: the side runs' state files
// finish: data/finish-state.json { regen: { slug: tries } } · strict: data/strict-results.json
// difficulty: { slug: 'Easy'|'Medium'|'Hard' } (free problems only) · hasFile(slug): current-version file exists
export function finishPlan({ state = {}, groqState = {}, hardState = {}, finish = {}, strict = {}, difficulty = {}, hasFile = () => false }, limits = LIMITS) {
  const tries = (st, s) => st.failed?.[s]?.attempts || 0;
  const missing = Object.keys(difficulty).filter(s => !hasFile(s) && !state.skipped?.[s]).sort();
  const groq = missing.filter(s => difficulty[s] !== 'Hard' && tries(groqState, s) < limits.groqTries);
  const hard = missing.filter(s => difficulty[s] === 'Hard' && tries(hardState, s) < limits.hardTries);
  // strict failures that are final (not "check again later") and still have tries left
  const regen = Object.entries(strict)
    .filter(([s, r]) => r && r.ok === false && !r.retry && hasFile(s) && (finish.regen?.[s] || 0) < limits.regenTries)
    .map(([s, r]) => ({ slug: s, note: noteFor(r) }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const givenUp = [
    ...missing.filter(s => !groq.includes(s) && !hard.includes(s)),
    ...Object.entries(strict).filter(([s, r]) => r && r.ok === false && !r.retry && hasFile(s) && (finish.regen?.[s] || 0) >= limits.regenTries).map(([s]) => s)
  ].sort();
  return {
    groq: groq.slice(0, limits.perRun.groq),
    hard: hard.slice(0, limits.perRun.hard),
    regen: regen.slice(0, limits.perRun.regen),
    left: { groq: groq.length, hard: hard.length, regen: regen.length, givenUp: givenUp.length },
    givenUp
  };
}

// What the regenerating model is told about the previous solution
export function noteFor(r) {
  const why = String(r?.why || '').slice(0, 400);
  if (/^not optimal/i.test(why)) return `The previous solution was NOT optimal (${why}). Use the optimal approach for these constraints.`;
  if (r?.tle) return `The previous solution was TOO SLOW on the largest inputs (${why}). Use an approach fast enough for the maximum constraints.`;
  return `The previous solution gave a WRONG ANSWER or crashed in a stress test against a brute force (${why}). Re-derive the approach carefully and handle every edge case.`;
}

export const nothingLeft = plan => !plan.groq.length && !plan.hard.length && !plan.regen.length;
