// Collects one Tasking Manager project and counts what a project manager needs to know.
const TM = 'https://tasking-manager-production-api.hotosm.org/api/v2/projects/';
const OSM = 'https://api.openstreetmap.org/api/0.6/';
const AGENT = 'osm-comment-alerts/1.0 (https://adiatmad.github.io/osm-comment-alerts/)';
const MIN = 6e4, HOUR = 36e5, DAY = 864e5;

// Raise this when the saved copies need to be read again.
const VERSION = 2;

const THEMES = {
  missing: /\bmissing|unmapped|not (yet )?mapped|more (new )?buildings|more mapping|\badded (and aligned|(mroe|more|some|a few|\d+)( more)?|buildings)|manquant|faltan|belum dipetakan/i,
  align: /\balign|\boffset|match (the |background )?imagery|imagery is used|note the imagery|décal|desalinea|geser/i,
  square: /\bsquar|orthogonal|right angle|\(?\bq\)?[- ]?(key|tool)|\bshapes?\b/i,
  joined: /glued|overlap|shar(e|ed|ing) (a )?nodes?|combin|cross or connect|duplicat|superpos|tumpang/i,
  old: /no longer|non-?exist|\bold(er)? (mapping|building)|outdated|not present/i,
  tags: /\btags?\b|\btagging|area ?= ?(yes|true)|attribute|roof[:_]|étiquette|etiqueta/i,
};

async function getJson(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(60000) });
      if (response.ok) return await response.json();
      if (response.status < 500 && response.status !== 429) throw Object.assign(new Error('Error ' + response.status + ' from ' + url), { final: true });
      throw new Error('Error ' + response.status + ' from ' + url);
    } catch (e) {
      if (e.final || i >= tries) throw e;
      await new Promise(done => setTimeout(done, 2000 * i));
    }
  }
}

/** Brings the saved copy of a project up to date. Stops at the deadline and goes on in the next run. */
async function collect(id, saved, deadline, get = getJson, extra = []) {
  const state = saved?.version === VERSION ? saved : { version: VERSION, id, events: {}, changesets: {}, talks: {}, asked: {} };
  const summary = await get(TM + id + '/queries/summary/');
  if (state.lastUpdated !== summary.lastUpdated || !state.tasksDone || !state.days || !state.info.validateLevel) await collectTasks(id, state, summary, deadline, get);
  state.asks = questionsIn((await get(TM + id + '/comments/')).chat || []);
  // OSM is sometimes too busy. What was read so far is kept, and the next run goes on from there.
  if (state.info && !state.info.sandbox) await collectUploads(id, state, deadline, get, extra).catch(e => console.warn('Project ' + id + ', uploads: ' + e.message));
  return state;
}

function infoOf(id, summary, full) {
  return {
    name: (summary.projectInfo?.name || 'Project ' + id).replace(/\s+/g, ' ').trim(), organisation: summary.organisationName || '', status: summary.status,
    // Sandbox projects upload to a practice copy, so their work is not in the real OSM.
    imagery: summary.imagery || '', whoValidates: summary.validationPermission || '', validateLevel: full.validationPermissionLevelId || 1, sandbox: Boolean(summary.sandbox) || (summary.database || 'OSM').toUpperCase() !== 'OSM',
  };
}

const daysOf = answer => (answer.stats || []).map(d => ({ date: d.date, mapped: d.mapped, validated: d.validated }));

async function collectTasks(id, state, summary, deadline, get) {
  const full = await get(TM + id + '/');
  state.info = infoOf(id, summary, full);
  state.tasks = full.tasks.features.map(f => ({ id: f.properties.taskId, status: f.properties.taskStatus, ring: ringOf(f.geometry) }));
  const latest = (await get(TM + id + '/activities/latest/')).activity;
  state.latest = Object.fromEntries(latest.map(a => [a.taskId, a.actionDate]));
  state.days = daysOf(await get(TM + id + '/contributions/queries/day/'));
  const waiting = latest.filter(a => state.events[a.taskId]?.seen !== a.actionDate);
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (waiting.length && Date.now() < deadline) {
      const a = waiting.shift();
      const task = await get(TM + id + '/tasks/' + a.taskId + '/').catch(e => { if (e.final) return { taskHistory: [] }; throw e; });
      state.events[a.taskId] = { seen: a.actionDate, list: compact(task.taskHistory || []) };
    }
  }));
  state.tasksDone = !waiting.length;
  if (state.tasksDone) state.lastUpdated = summary.lastUpdated;
}

/** Comments on the project page that ask the managers something, and that nobody else has followed. The newest comes first. */
function questionsIn(chat) {
  const asks = m => /(#|<h\d>)\s*(managers?|author)\b/i.test(m.message || '');
  // HOT announces in this way that it archives old projects. That needs no answer.
  const notice = m => /project has been (scheduled for archival|archived)/i.test(m.message || '');
  return chat.filter((m, i) => asks(m) && !notice(m) && !chat.slice(0, i).some(later => later.username !== m.username))
    .map(m => ({ time: m.timestamp, text: cut(plain(m.message), 240) }));
}

function compact(history) {
  return history.map(h => {
    const at = h.actionDate, by = h.actionBy;
    if (h.action === 'STATE_CHANGE') return { what: h.actionText, by, at };
    if (/LOCKED_FOR_VALIDATION/.test(h.action) && h.actionText) return { what: 'CHECK', by, at, sec: seconds(h.actionText) };
    if (/LOCKED_FOR_MAPPING/.test(h.action)) return { what: 'MAP', by, at };
    if (h.action === 'COMMENT') return { what: 'SAID', by, at, text: plain(h.actionText) };
    return null;
  }).filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : 1));
}

function seconds(text) {
  const m = /(?:(\d+) days?, )?(\d+):(\d+):([\d.]+)/.exec(text);
  return m ? (m[1] || 0) * 86400 + m[2] * 3600 + m[3] * 60 + Number(m[4]) : 0;
}

/** Names are left out on purpose: the page is about the mapping, not about a person. */
function plain(text) {
  // The Tasking Manager turns "#managers" at the start of a line into a heading.
  return String(text || '').replace(/<h1>\s*(mappers|contributors|validators|managers|author)\b/gi, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/<[^>]+>/g, ' ').replace(/@\[[^\]]*\]/g, '@mapper')
    .replace(/#(mappers|contributors|validators|managers|author)/gi, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

function ringOf(geometry) {
  const polygon = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates[0];
  return polygon[0].map(([lon, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5]);
}

/**
 * OSM can't search by hashtag, and is too slow when asked for an area. But the Tasking Manager says who worked
 * in the project and when, so each person's uploads around those times are enough.
 */
async function collectUploads(id, state, deadline, get, extra) {
  const tag = new RegExp('#hotosm-project-' + id + '(?!\\d)', 'i');
  const waiting = periods(state.events).filter(p => state.asked[p.by + p.from] !== p.to);
  const keep = c => {
    state.changesets[c.id] = { by: c.user || '', from: c.created_at, to: c.closed_at || c.created_at, talks: c.comments_count,
      box: c.min_lon === undefined ? null : [c.min_lon, c.min_lat, c.max_lon, c.max_lat], about: plain((c.tags?.comment || '').replace(/#\S+/g, '')).slice(0, 140) };
  };
  await Promise.all([1, 2, 3].map(async () => {
    while (waiting.length && Date.now() < deadline) {
      const p = waiting.shift();
      for (let to = p.to; to > p.from;) {
        const url = OSM + 'changesets.json?limit=100&display_name=' + encodeURIComponent(p.by) + '&time=' + iso(p.from) + ',' + iso(to);
        // Renamed and deleted accounts are not found.
        const page = (await get(url).catch(e => { if (e.final) return { changesets: [] }; throw e; })).changesets;
        page.filter(c => tag.test((c.tags?.comment || '') + ' ' + (c.tags?.hashtags || ''))).forEach(keep);
        const oldest = page.length && +new Date(page.at(-1).created_at);
        to = page.length < 100 || oldest >= to ? 0 : oldest;
      }
      state.asked[p.by + p.from] = p.to;
    }
  }));
  state.uploadsDone = Boolean(state.tasksDone) && !waiting.length;

  // The hourly comments may already know more than an older reading.
  const talks = Object.fromEntries(Object.entries(state.changesets).map(([cid, c]) => [cid, c.talks]));
  extra.forEach(c => { talks[c.id] = Math.max(c.total || 0, talks[c.id] || 0); });
  for (const [cid, count] of Object.entries(talks)) {
    if (!count || state.talks[cid]?.count >= count) continue;
    if (Date.now() > deadline) break;
    const full = (await get(OSM + 'changeset/' + cid + '.json?include_discussion=true')).changeset;
    if (!state.changesets[cid]) keep(full);
    state.talks[cid] = { count, comments: (full.comments || []).filter(m => m.visible !== false).map(m => ({ id: m.id, by: m.user || '', time: m.date, text: plain(m.text) })) };
  }
}

/** When each person worked here. Times less than three days apart become one period, to ask OSM as little as possible. */
function periods(events, now = Date.now()) {
  const times = {}, out = [];
  Object.values(events).forEach(t => t.list.forEach(e => { if (e.by && e.what !== 'SAID') (times[e.by] ??= []).push(+new Date(e.at)); }));
  for (const [by, list] of Object.entries(times)) {
    let last;
    list.sort((a, b) => a - b).forEach(at => {
      const from = Math.floor((at - HOUR) / HOUR) * HOUR, to = Math.min(Math.ceil((at + DAY) / HOUR) * HOUR, Math.ceil(now / HOUR) * HOUR);
      if (last && from - last.to < 3 * DAY) last.to = to; else out.push(last = { by, from, to });
    });
  }
  return out;
}

function iso(time) { return new Date(time).toISOString().slice(0, 19) + 'Z'; }

const STATES = { VALIDATED: 'validated', MAPPED: 'waiting', LOCKED_FOR_VALIDATION: 'waiting', INVALIDATED: 'back', BADIMAGERY: 'cloudy' };

/** What the page shows. Pure: same input, same answer. "extra" are commented changesets found by hashtag, also outside the area. */
function report(state, extra = [], now = Date.now()) {
  const { sandbox } = state.info, complete = Boolean(state.tasksDone && (sandbox || state.uploadsDone));
  const themes = Object.fromEntries(Object.keys(THEMES).map(key => [key, { tasks: new Set(), recent: new Set(), quotes: [] }]));
  const counts = { validated: 0, waiting: 0, back: 0, open: 0, cloudy: 0 }, sentBack = [], people = new Set(state.people), team = {}, validations = {};

  const tasks = state.tasks.map(task => {
    const list = state.events[task.id]?.list || [], is = STATES[task.status] || 'open';
    counts[is]++;
    list.forEach(e => {
      if (e.by) people.add(e.by);
      if (e.what !== 'VALIDATED') return;
      validations[e.by] = (validations[e.by] || 0) + 1;
      if (now - new Date(e.at) < 14 * DAY) team[e.by] = true;
    });
    const checkers = new Set(list.filter(e => ['CHECK', 'VALIDATED', 'INVALIDATED'].includes(e.what)).map(e => e.by));
    const mappers = new Set(list.filter(e => e.what === 'MAPPED').map(e => e.by));
    list.filter(e => e.what === 'SAID' && checkers.has(e.by) && !mappers.has(e.by)).forEach(e => sort(e.text, e.at, { task: task.id }, 't' + task.id));
    const no = list.findLast(e => e.what === 'INVALIDATED');
    if (no) {
      const said = list.filter(e => e.what === 'SAID' && e.by === no.by && Math.abs(new Date(e.at) - new Date(no.at)) < 10 * MIN).at(-1);
      sentBack.push({ id: task.id, is, text: said && cut(said.text, 300) });
    }
    // Opening a task doesn't make it new: the clock runs since it was marked as mapped.
    const since = is === 'waiting' ? list.findLast(e => e.what === 'MAPPED')?.at || state.latest?.[task.id] : undefined;
    return { id: task.id, is, ring: task.ring, days: since && Math.floor((now - new Date(since)) / DAY) };
  });

  const talks = new Map(extra.map(c => [c.id, c]));
  Object.entries(state.talks).forEach(([cid, talk]) => {
    const c = state.changesets[cid];
    const newer = (talks.get(Number(cid))?.comments || []).filter(m => !talk.comments.some(t => t.id === m.id));
    const all = talk.comments.concat(newer).sort((x, y) => x.id - y.id);
    if (all.length) talks.set(Number(cid), { id: Number(cid), mapper: c.by, about: c.about, tags: [], total: all.length, at: c.box && [(c.box[1] + c.box[3]) / 2, (c.box[0] + c.box[2]) / 2], comments: all });
  });
  const comments = [...talks.values()].sort((a, b) => (a.comments.at(-1).time < b.comments.at(-1).time ? 1 : -1));
  comments.forEach(c => c.comments.filter(m => m.by !== c.mapper).forEach(m => sort(m.text, m.time, { changeset: c.id }, 'c' + c.id)));

  function sort(text, time, where, key) {
    for (const [name, words] of Object.entries(THEMES)) {
      if (!words.test(text)) continue;
      themes[name].tasks.add(key);
      if (now - new Date(time) < 30 * DAY) themes[name].recent.add(key);
      if (!themes[name].quotes.some(q => q.text === cut(text, 240))) themes[name].quotes.push({ text: cut(text, 240), time, ...where });
    }
  }

  // Somebody from outside the project had the last word. Only known when everybody inside is known.
  const outside = !complete || sandbox ? [] : comments.filter(c => { const last = c.comments.at(-1); return last.by && last.by !== c.mapper && !people.has(last.by); })
    .map(c => ({ time: c.comments.at(-1).time, text: cut(c.comments.at(-1).text, 240), changeset: c.id }));
  const asks = (state.asks || []).concat(outside).filter(a => now - new Date(a.time) < 180 * DAY).sort((a, b) => (a.time < b.time ? 1 : -1));

  const days = state.days || [], recent = days.filter(d => now - new Date(d.date) < 14 * DAY);
  const sum = key => recent.reduce((n, d) => n + d[key], 0), all = Object.values(validations);
  const waits = tasks.filter(t => t.is === 'waiting').map(t => t.days || 0).sort((a, b) => b - a);
  const worked = days.filter(d => d.mapped || d.validated).at(-1)?.date;
  return {
    id: state.id, ...state.info, complete, main: state.main, read: Object.keys(state.events).length, tasks, counts, sentBack, asks: asks.slice(0, 5), askCount: asks.length, comments,
    pace: {
      days: Math.max(1, Math.min(14, days.length ? Math.ceil((now - new Date(days[0].date)) / DAY) : 14)), mapped: sum('mapped'), validated: sum('validated'),
      mappingDays: recent.filter(d => d.mapped).length, waits, quiet: worked ? Math.floor((now - new Date(worked)) / DAY) : null,
      validators: complete ? Object.keys(team).length : null, topShare: complete && all.length ? Math.max(...all) / all.reduce((a, b) => a + b) : null,
    },
    themes: Object.entries(themes).filter(([, t]) => t.tasks.size).sort((a, b) => b[1].tasks.size - a[1].tasks.size)
      .map(([name, t]) => ({ name, count: t.tasks.size, recent: t.recent.size, quotes: t.quotes.sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 3) })),
  };
}

function cut(text, max) { return text.length > max ? text.slice(0, max).trimEnd() + '…' : text; }

module.exports = { TM, getJson, ringOf, infoOf, daysOf, collect, report, periods, compact, plain, questionsIn, THEMES };
