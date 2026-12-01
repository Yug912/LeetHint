// tools/finish-plan.mjs — what is still missing, and how tools/finish-remaining.sh
// handles it (Feature 5: the last hard problems). Pure: no network, no files.
//
//   • no file yet, Easy/Medium   → generate on Groq (it handles these well)
//   • no file yet, Hard (or Groq failed twice) → generate on Adaption with a DIFFERENT model
//                                  (qwen3.5-397b; glm-5.2 already failed them)
//   • a file the strict check failed for good (wrong / too slow / not optimal)
//                                → regenerate it, telling the model what was wrong
// Each problem gets a limited number of tries here, so a problem no model can
// solve correctly stops costing credits; it simply stays off the site.

// Each new try on a hard problem uses the NEXT model (different families), never one that already failed it
export const ROTATION = ['qwen3.5-397b', 'deepseek-v4-flash', 'nemotron-SEA-LION-v4.8-120b-a12b', 'glm-5.3-flash'];
export const modelFor = n => ROTATION[n % ROTATION.length];
// The first model in ROTATION that has NOT tried this problem yet (finish.tried[slug] = [models]), or null
export const nextModel = (finish, slug) => ROTATION.find(m => !(finish.tried?.[slug] || []).includes(m)) || null;
export const LIMITS = { groqTries: 4, groqRuns: 2, hardTries: ROTATION.length, regenTries: ROTATION.length, perRun: { groq: 8, hard: 6, regen: 6 } };

// state: data/prefill-state.json · groqState / hardState: the side runs' state files
// finish: data/finish-state.json { regen: { slug: tries } } · strict: data/strict-results.json
// difficulty: { slug: 'Easy'|'Medium'|'Hard' } (free problems only) · hasFile(slug): current-version file exists
export function finishPlan({ state = {}, groqState = {}, hardState = {}, finish = {}, strict = {}, difficulty = {}, hasFile = () => false }, limits = LIMITS) {
  const tries = (st, s) => st.failed?.[s]?.attempts || 0;
  const missing = Object.keys(difficulty).filter(s => !hasFile(s) && !state.skipped?.[s]).sort();
  // Groq runs that made nothing (its free tier refuses big requests: "could not answer", not
  // counted as a try) move the problem to the other model after GROQ_RUNS attempts
  const groqGaveUp = s => (finish.groqRuns?.[s] || 0) >= limits.groqRuns;
  const groq = missing.filter(s => difficulty[s] !== 'Hard' && tries(groqState, s) < limits.groqTries && !groqGaveUp(s));
  const hard = missing.filter(s => (difficulty[s] === 'Hard' || groqGaveUp(s) || tries(groqState, s) >= limits.groqTries) && nextModel(finish, s));
  // strict failures that are final (not "check again later") and still have a model left to try
  const regen = Object.entries(strict)
    .filter(([s, r]) => r && r.ok === false && !r.retry && hasFile(s) && nextModel(finish, s))
    .map(([s, r]) => ({ slug: s, note: noteFor(r) }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
  const givenUp = [
    ...missing.filter(s => !groq.includes(s) && !hard.includes(s)),
    ...Object.entries(strict).filter(([s, r]) => r && r.ok === false && !r.retry && hasFile(s) && !nextModel(finish, s)).map(([s]) => s)
  ].sort();
  return {
    groq: groq.slice(0, limits.perRun.groq),
    // { slug, model }: the model this try uses (by how many tries the problem already had)
    hard: hard.slice(0, limits.perRun.hard).map(s => ({ slug: s, model: nextModel(finish, s) })),
    regen: regen.slice(0, limits.perRun.regen).map(r => ({ ...r, model: nextModel(finish, r.slug) })),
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
