// Turns the numbers of a project into one suggested next step. All limits are here.
const LIMITS = {
  waitDays: 14,      // a mapped task should be validated within this time
  waitTasks: 3,      // fewer old tasks than this are not worth a message
  queueTasks: 20,    // a queue is only a queue from here on
  queueDays: 14,     // clearing the queue should not take longer than this
  mappingDays: 3,    // one mapathon day alone says nothing about the pace
  quietDays: 30,     // no mapping and no validation for this long
  leftShare: 0.05,   // a few tasks that nobody can finish don't make a project unfinished
  teachTasks: 5,     // the same kind of problem in at least this many tasks within 30 days
};

const LESSONS = {
  missing: ['Finding every building', 'Scan a task in rows, zoomed in, before you mark it as mapped.'],
  align: ['Matching the imagery', 'Use the imagery the project asks for, and check the offset before you draw.'],
  square: ['Building shapes', 'Square the corners with the Q key, unless the building is really round.'],
  joined: ['Joined or overlapping features', 'Buildings should not share points with roads or each other. The Issues panel shows where they do.'],
  old: ['Buildings that no longer exist', 'Compare what is already in OSM with the imagery before you draw something new.'],
  tags: ['Tags', 'Follow the tag list in the project instructions.'],
};

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const has = n => (n === 1 ? 'has' : 'have');
const TM = 'https://tasks.hotosm.org/projects/';
const time = days => (days < 14 ? plural(Math.max(1, Math.round(days)), 'day') : days < 70 ? 'about ' + Math.round(days / 7) + ' weeks' : days < 700 ? 'about ' + Math.round(days / 30) + ' months' : 'years');

/** All steps that apply, the most important first. There is always at least one. */
function steps(p) {
  const { counts: c, pace } = p, all = Object.values(c).reduce((a, b) => a + b, 0), out = [];
  const left = c.open + c.back, archived = p.status === 'ARCHIVED';
  const late = pace.waits.filter(d => d > LIMITS.waitDays).length, oldest = pace.waits[0] || 0;
  const queue = pace.validated ? c.waiting / (pace.validated / pace.days) : Infinity;
  const finished = !left && !c.waiting, link = TM + p.id;
  const cloudy = c.cloudy ? ' ' + plural(c.cloudy, 'task') + ' could not be mapped because of bad imagery.' : '';

  if (p.sandbox) {
    return [{
      kind: 'go', title: archived ? 'Nothing to do' : 'Archive it when the training is over', size: 0,
      why: 'This is a sandbox project: its uploads are practice and not in the real OSM. ' + (finished ? 'All tasks are validated.' : plural(left + c.waiting, 'task') + (left + c.waiting === 1 ? ' is' : ' are') + ' not validated, which only matters while people are learning.'),
      rule: 'Shown for every sandbox project.',
    }];
  }
  if (p.askCount && (archived || finished)) out.push(answerStep(p));
  if (archived) {
    out.push(finished ? {
      kind: 'close', title: 'Check a sample before you share the data',
      why: 'The project is archived and ' + (c.cloudy ? 'its other tasks' : 'all ' + plural(all, 'task')) + ' are validated.' + cloudy + ' That means somebody looked at each one, not that the mapping is right.',
      rule: 'Suggested for every archived project. The page can’t judge the mapping, only a person who compares it with the imagery can.',
    } : {
      kind: 'close', title: 'Say what is missing before you share the data',
      why: 'The project is archived, but ' + c.validated + ' of ' + all + ' tasks were validated. ' + (c.waiting ? plural(c.waiting, 'task') + (c.waiting === 1 ? ' was' : ' were') + ' mapped and never checked. ' : '') + (left ? plural(left, 'task') + (left === 1 ? ' was' : ' were') + ' never finished.' : ''),
      rule: 'Suggested when an archived project still has tasks that are not validated.',
    });
  } else {
    const quiet = pace.quiet > LIMITS.quietDays, unmapped = left / all >= LIMITS.leftShare;
    if (quiet && (unmapped || c.waiting)) {
      const rest = [c.waiting && plural(c.waiting, 'mapped task') + ' ' + (c.waiting === 1 ? 'was' : 'were') + ' never validated', left && plural(left, 'task') + ' ' + (left === 1 ? 'is' : 'are') + ' not finished'].filter(Boolean).join(', and ');
      out.push({
        kind: 'stalled', title: unmapped ? 'Restart the project, or stop it' : 'Validate it, or archive it', size: pace.quiet,
        why: 'Nobody has mapped or validated for ' + pace.quiet + ' days. ' + rest[0].toUpperCase() + rest.slice(1) + '.',
        act: 'Is the data still needed? If yes, plan a day for it and invite people. If not, archive the project and tell the people who use the data what was not checked.',
        rule: 'Suggested when nobody has worked for ' + LIMITS.quietDays + ' days, and tasks still wait for validation or at least ' + 100 * LIMITS.leftShare + '% are unfinished.',
        message: 'Can you help finish a project in the Tasking Manager? Project ' + p.id + ', ' + p.name + '. ' + [c.waiting && plural(c.waiting, 'task') + ' to validate', left && plural(left, 'task') + ' to map'].filter(Boolean).join(' and ') + '.\n' + link, copy: 'Copy an invitation',
      });
    }
    const old = late >= LIMITS.waitTasks || (late > 0 && late === c.waiting);
    const slow = c.waiting >= LIMITS.queueTasks && pace.mappingDays >= LIMITS.mappingDays && queue > LIMITS.queueDays;
    if (!quiet && (old || slow)) {
      const period = pace.days < 14 ? 'Since the project began' : 'In the last 14 days';
      out.push({
        kind: 'validators', title: 'Get more validators', size: c.waiting,
        why: plural(c.waiting, 'mapped task') + ' ' + (c.waiting === 1 ? 'waits' : 'wait') + ' for validation. '
          + (old ? (late === 1 ? 'One has' : late + ' have') + ' waited more than ' + LIMITS.waitDays + ' days, the oldest ' + oldest + ' days.'
            : period + ', people mapped ' + pace.mapped + ' and validated ' + (pace.validated || 'none') + '.'),
        act: /TEAM/.test(p.whoValidates) ? 'Only the project’s teams can validate. Ask those teams, or add another one in the project settings.'
          : p.validateLevel > 1 ? 'Everybody from ' + (p.validateLevel === 2 ? 'intermediate' : 'advanced') + ' mapper level can validate, so you can ask widely.'
            : 'Everybody can validate, beginners too. Ask experienced people directly, and consider raising the level in the project settings.',
        rule: 'Suggested when at least ' + LIMITS.waitTasks + ' tasks have waited more than ' + LIMITS.waitDays + ' days, or when clearing ' + LIMITS.queueTasks + ' or more waiting tasks would take longer than ' + LIMITS.queueDays + ' days at the present pace.',
        message: 'Can you help validate tasks in the Tasking Manager? Project ' + p.id + ', ' + p.name + '. ' + plural(c.waiting, 'mapped task') + ' ' + (c.waiting === 1 ? 'waits' : 'wait') + ' for validation' + (oldest > 1 ? ', the oldest for ' + oldest + ' days' : '') + '.\n' + link + '/tasks/', copy: 'Copy a message for validators',
      });
    }
  }

  if (p.askCount && !archived && !finished) out.push(answerStep(p));

  if (!archived) {
    const topics = p.themes.filter(t => t.recent >= LIMITS.teachTasks && LESSONS[t.name]).slice(0, 3);
    if (topics.length && !finished) {
      out.push({
        kind: 'teach', title: 'Brief your mappers', size: topics[0].recent,
        why: 'In the last 30 days, validators wrote about “' + LESSONS[topics[0].name][0].toLowerCase() + '” in ' + topics[0].recent + ' places' + (topics.length > 1 ? ', and also about ' + topics.slice(1).map(t => '“' + LESSONS[t.name][0].toLowerCase() + '”').join(' and ') : '') + '.',
        act: 'Tell the mappers now, while they are still mapping. If the instructions don’t cover it, add it there too.',
        rule: 'Suggested when validators wrote about the same kind of problem in at least ' + LIMITS.teachTasks + ' tasks or changesets within 30 days.',
        message: 'Thank you for mapping in project ' + p.id + ', ' + p.name + '. Validators often correct the same things. Please check them before you finish a task:\n' + topics.map(t => '- ' + LESSONS[t.name][0] + ': ' + LESSONS[t.name][1]).join('\n') + '\n' + link, copy: 'Copy a message for mappers',
      });
    }
    if (finished) {
      out.push({
        kind: 'close', title: 'Check a sample, then close the project', size: all,
        why: (c.cloudy ? 'All other tasks' : 'All ' + plural(all, 'task')) + ' are validated.' + cloudy + ' That means somebody looked at each one, not that the mapping is right.',
        rule: 'Suggested when every task is validated or marked as bad imagery.',
      });
    }
    if (!out.length) {
      out.push({
        kind: 'go', title: 'Keep going', size: 0,
        why: [left && plural(left, 'task') + ' ' + (left === 1 ? 'is' : 'are') + ' left to map', c.waiting && plural(c.waiting, 'task') + ' ' + (c.waiting === 1 ? 'waits' : 'wait') + ' for validation'].filter(Boolean).join(' and ') + '. No limit is reached.',
        rule: 'Shown when none of the other suggestions apply.',
      });
    }
  }
  return out;
}

function answerStep(p) {
  const one = p.askCount === 1;
  return {
    kind: 'answer', title: one ? 'Answer an open comment' : 'Answer ' + p.askCount + ' open comments', size: p.askCount,
    why: (one ? 'It is' : 'They are') + ' addressed to the managers, or written on OpenStreetMap by somebody outside the project. Nobody has replied since.',
    act: 'If a comment needs no answer, ignore it. A short reply still shows the OSM community that somebody is responsible.',
    rule: 'Suggested when the last word is a project comment to #managers or #author, or an OSM comment by somebody who never worked in the project. Only the last 180 days count.',
  };
}

/** Numbers under the bar: only what helps to judge the suggestion. */
function facts(p) {
  const { counts: c, pace } = p, out = [];
  if (p.status !== 'ARCHIVED' && !p.sandbox && (c.waiting || c.open || c.back)) {
    out.push([pace.days < 14 ? 'Since the start' : 'Last 14 days', pace.mapped + ' mapped, ' + pace.validated + ' validated']);
    if (pace.validators !== null) out.push(['People who validated in the last 14 days', String(pace.validators)]);
    if (c.waiting) out.push(['Time to clear the waiting tasks', pace.validated >= 5 ? time(c.waiting / (pace.validated / pace.days)) + ' at this pace' : 'Too little validation to say']);
  }
  if (pace.topShare >= 0.8 && c.validated >= 20) out.push(['One person validated', Math.round(100 * pace.topShare) + '% of the tasks. A second pair of eyes finds more.']);
  return out;
}

const ORDER = ['validators', 'stalled', 'answer', 'teach', 'close', 'go'];
/** The project that needs somebody first comes first. Archived projects can wait, unless somebody waits for an answer. */
function byUrgency(a, b) {
  const rank = p => (p.status === 'ARCHIVED' && p.step.kind !== 'answer' ? 10 : 0) + ORDER.indexOf(p.step.kind);
  return rank(a) - rank(b) || (b.step.size || 0) - (a.step.size || 0) || a.id - b.id;
}

/** Remembers when the next step changed, for the RSS feed. */
function follow(history = [], step, now) {
  if (history[0]?.kind === step.kind) return history;
  return [{ kind: step.kind, title: step.title, why: step.why, since: new Date(now).toISOString() }, ...history].slice(0, 20);
}

module.exports = { steps, facts, byUrgency, follow, LIMITS, LESSONS };
