// Collects one Tasking Manager project and works out which tasks deserve a second look.
const TM = 'https://tasking-manager-production-api.hotosm.org/api/v2/projects/';
const OSM = 'https://api.openstreetmap.org/api/0.6/';
const AGENT = 'osm-comment-alerts/1.0 (https://adiatmad.github.io/osm-comment-alerts/)';
const MIN = 6e4, HOUR = 36e5, DAY = 864e5;

// Below this, a validator hardly had time to look. See "Which warning signs" in the README.
const THIN_SECONDS = 15;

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
  if (state.lastUpdated !== summary.lastUpdated || !state.tasksDone) await collectTasks(id, state, summary, deadline, get);
  // OSM is sometimes too busy. What was read so far is kept, and the next run goes on from there.
  if (state.info && !state.info.sandbox) await collectUploads(id, state, deadline, get, extra).catch(e => console.warn('Project ' + id + ', uploads: ' + e.message));
  return state;
}

async function collectTasks(id, state, summary, deadline, get) {
  const full = await get(TM + id + '/');
  state.info = {
    name: summary.projectInfo?.name || 'Project ' + id, organisation: summary.organisationName || '', status: summary.status,
    created: summary.created + 'Z', changed: summary.lastUpdated + 'Z', mapped: summary.percentMapped, validated: summary.percentValidated,
    // Sandbox projects upload to a practice copy, so their work is not in the real OSM.
    imagery: summary.imagery || '', sandbox: Boolean(summary.sandbox) || (summary.database || 'OSM') !== 'OSM',
  };
  state.tasks = full.tasks.features.map(f => ({ id: f.properties.taskId, status: f.properties.taskStatus, ring: ringOf(f.geometry) }));
  const latest = (await get(TM + id + '/activities/latest/')).activity;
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
  return String(text || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/<[^>]+>/g, ' ').replace(/@\[[^\]]*\]/g, '@mapper')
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

/** What the page shows. Pure: same input, same answer. "extra" are commented changesets found by hashtag, also outside the area. */
function report(state, extra = []) {
  const { sandbox } = state.info, complete = Boolean(state.tasksDone && (sandbox || state.uploadsDone));
  const uploads = Object.values(state.changesets).filter(c => c.box);
  const share = shares(state.events);
  const themes = Object.fromEntries(Object.keys(THEMES).map(key => [key, { tasks: new Set(), quotes: [] }]));
  // If most tasks seem to have no upload, the uploads are somewhere else or lost their hashtag. Then these signs mean nothing.
  const touched = box => uploads.filter(c => c.box[0] <= box[2] && c.box[2] >= box[0] && c.box[1] <= box[3] && c.box[3] >= box[1]);
  const done = state.tasks.filter(t => ['MAPPED', 'VALIDATED'].includes(t.status));
  const matched = complete && !sandbox && done.filter(t => touched(boxOf(t.ring)).length).length >= done.length / 2;
  let edited = 0, validated = 0, rejected = 0;

  const tasks = state.tasks.map(task => {
    const list = state.events[task.id]?.list || [], why = [];
    const checks = list.filter(e => e.what === 'CHECK');
    const accepted = list.findLast(e => e.what === 'VALIDATED');
    const checkers = new Set(list.filter(e => ['CHECK', 'VALIDATED', 'INVALIDATED'].includes(e.what)).map(e => e.by));
    const mappers = new Set(list.filter(e => e.what === 'MAPPED').map(e => e.by));
    const here = touched(boxOf(task.ring));

    if (matched && ['MAPPED', 'VALIDATED'].includes(task.status) && !here.length) why.push({ sign: 'empty' });
    if (task.status === 'VALIDATED' && accepted) {
      validated++;
      const from = new Date(checks[0]?.at || accepted.at) - 5 * MIN, to = +new Date(accepted.at) + 60 * MIN;
      const changed = here.some(c => checkers.has(c.by) && new Date(c.to) >= from && new Date(c.from) <= to);
      if (changed) edited++;
      const sec = checks.reduce((sum, e) => sum + share.get(e).sec, 0);
      if (matched && !changed && sec < THIN_SECONDS) why.push({ sign: 'thin', sec: Math.round(sec), together: Math.max(1, ...checks.map(e => share.get(e).size)) });
    }
    const no = list.findLast(e => e.what === 'INVALIDATED');
    if (no) {
      rejected++;
      const said = list.filter(e => e.what === 'SAID' && e.by === no.by && Math.abs(new Date(e.at) - new Date(no.at)) < 10 * MIN).at(-1);
      why.push({ sign: 'rejected', text: said && cut(said.text, 300) });
    }
    list.filter(e => e.what === 'SAID' && checkers.has(e.by) && !mappers.has(e.by)).forEach(e => sort(e.text, e.at, { task: task.id }, 't' + task.id));
    return { id: task.id, status: task.status, ring: task.ring, at: (accepted || list.at(-1))?.at, why: why.length ? why : undefined };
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
      if (!themes[name].quotes.some(q => q.text === cut(text, 240))) themes[name].quotes.push({ text: cut(text, 240), time, ...where });
    }
  }
  return {
    id: state.id, ...state.info, complete, matched, read: Object.keys(state.events).length, tasks,
    totals: { tasks: tasks.length, validated, edited, rejected, uploads: Object.keys(state.changesets).length },
    themes: Object.entries(themes).filter(([, t]) => t.tasks.size).sort((a, b) => b[1].tasks.size - a[1].tasks.size)
      .map(([name, t]) => ({ name, count: t.tasks.size, quotes: t.quotes.sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 4) })),
    comments,
  };
}

/** Validators can open many tasks at once. The clock then runs for all of them, so each task gets its share. */
function shares(events) {
  const checks = Object.values(events).flatMap(t => t.list.filter(e => e.what === 'CHECK'));
  checks.sort((a, b) => (a.by === b.by ? new Date(a.at) - new Date(b.at) : a.by < b.by ? -1 : 1));
  const out = new Map();
  for (let i = 0; i < checks.length;) {
    let j = i + 1;
    while (j < checks.length && checks[j].by === checks[i].by && new Date(checks[j].at) - new Date(checks[i].at) <= 2000) j++;
    for (let k = i; k < j; k++) out.set(checks[k], { sec: checks[k].sec / (j - i), size: j - i });
    i = j;
  }
  return out;
}

function boxOf(ring) {
  const lat = ring.map(p => p[0]), lon = ring.map(p => p[1]);
  return [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)];
}

function cut(text, max) { return text.length > max ? text.slice(0, max).trimEnd() + '…' : text; }

module.exports = { getJson, collect, report, periods, compact, plain, THEMES };
