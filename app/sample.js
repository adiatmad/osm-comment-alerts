// The random sample and what it says about the whole project. Used by the page and by the tests.
const SAMPLE = 20, LARGE = 40;

/** The same random tasks for everybody, so a team can share the work and compare results. */
function sampleOf(tasks, projectId, size) {
  const mix = n => { let h = Math.imul(n ^ projectId, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ (h >>> 13)) >>> 0; };
  return tasks.filter(t => t.is === 'validated').sort((a, b) => mix(a.id) - mix(b.id)).slice(0, size);
}

/**
 * How many of all tasks could have a problem, when "bad" of "done" checked tasks have one. Tries every possible number
 * and keeps those that fit the sample (95%, both sides). Exact, also for small projects.
 */
function rangeOf(bad, done, all) {
  const logs = [0];
  for (let i = 1; i <= all; i++) logs[i] = logs[i - 1] + Math.log(i);
  const choose = (n, k) => (k < 0 || k > n ? -Infinity : logs[n] - logs[k] - logs[n - k]);
  let low = null, high = bad;
  for (let total = bad; total <= all - (done - bad); total++) {
    const chance = x => Math.exp(choose(total, x) + choose(all - total, done - x) - choose(all, done));
    let upTo = 0, from = 0;
    for (let x = 0; x <= done; x++) { if (x <= bad) upTo += chance(x); if (x >= bad) from += chance(x); }
    if (upTo > .025 && from > .025) { low ??= total; high = total; }
  }
  return [low ?? bad, high];
}

/** "answers" holds fine, problem or unclear for each task number. Unclear ones don't count. */
function adviceOf(sample, answers, all) {
  const count = value => sample.filter(t => answers[t.id] === value).length;
  const bad = count('problem'), done = bad + count('fine'), unclear = count('unclear'), open = sample.length - done - unclear;
  const out = { bad, done, unclear, open, all };
  if (!done || done < Math.min(10, sample.length - unclear) && bad < 4) return out;
  const [low, high] = out.range = rangeOf(bad, done, all);
  const tasks = n => n + ' of ' + all + ' tasks';
  out.says = low === high ? (high ? tasks(high) + ' have a problem.' : 'None of the ' + all + ' tasks has a problem.')
    : bad ? 'In the whole project, probably between ' + low + ' and ' + tasks(high) + ' have one.' : 'In the whole project, up to ' + tasks(high) + ' could still have one.';
  if (bad >= 4 && bad / done >= .2) out.todo = 'Validate the project again before anybody uses the data.';
  else if (open) out.todo = 'Check the other ' + (open === 1 ? 'task' : open + ' tasks') + ' before you decide.';
  else if (bad && sample.length < LARGE && sample.length < all) out.todo = 'Fix ' + (bad === 1 ? 'this task' : 'these tasks') + ', then check more tasks to know how common it is.';
  else if (bad) out.todo = 'Fix ' + (bad === 1 ? 'this task' : 'these tasks') + '. Then ask the people who will use the data whether that many problems are acceptable.';
  else out.todo = high ? 'If the people who will use the data can accept that, close the project. If not, check more tasks.' : 'You can close the project.';
  return out;
}

if (typeof module !== 'undefined') module.exports = { sampleOf, rangeOf, adviceOf, SAMPLE, LARGE };
