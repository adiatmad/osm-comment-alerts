// Makes the public pages: reads the newest OSM comments, adds them to what the page
// already has, checks the projects in projects.txt, and writes everything to site/.
// GitHub runs this every hour.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { collect, report, getJson } = require('./project.js');
const { steps, facts, byUrgency, follow } = require('./steps.js');
const { readAll } = require('./all.js');
const { commentFeeds, projectFeed } = require('./feeds.js');

const PAGE = 'https://adiatmad.github.io/osm-comment-alerts/';
const DAYS = 30;
// Phones only load the last week unless somebody asks for more.
const FIRST_DAYS = 7;
const PROJECT_MINUTES = 12, ALL_MINUTES = 10;
const NEIS = 'https://resultmaps.neis-one.org/osm-discussions';
const ROOT = path.join(__dirname, '..');
const { iso1A2Code, borders } = vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'lib/country-coder.js'), 'utf8') + ';countryCoder');

/** Uses the reading functions of Code.gs, so the page and the script always agree. */
function loadScript(fetch) {
  const context = vm.createContext({
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => PAGE }) },
    UrlFetchApp: { fetch },
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8'), context);
  return context;
}

function curl(url, { headers = {} } = {}) {
  const args = ['-sSL', '--compressed', '--max-time', '60', '--retry', '3', '-w', '\n%{http_code}'];
  Object.entries(headers).forEach(([k, v]) => args.push('-H', k + ': ' + v));
  const out = execFileSync('curl', [...args, url], { encoding: 'utf8', maxBuffer: 1e8 });
  const cut = out.lastIndexOf('\n');
  return { getResponseCode: () => Number(out.slice(cut + 1)), getContentText: () => out.slice(0, cut) };
}

// Automatic comments would bury the ones that people wrote.
const BOT = /(Bot|[ _-]bot)$|^NeisAgent$/;

function readNew(script) {
  const all = script.readComments(1000);
  const comments = all.filter(c => !BOT.test(c.author));
  const details = Object.values(script.readChangesets([...new Set(comments.map(c => c.changeset))]));
  const joined = readJoined(script, [...new Set(details.map(c => c.uid).filter(Boolean))]);
  const changesets = details.map(c => entryOf(script, c, comments.filter(m => m.changeset === c.id), joined));
  const first = all.reduce((a, b) => (a.id < b.id ? a : b));
  return { from: first.id, since: first.time, changesets };
}

function entryOf(script, c, comments, joined) {
  const place = placeOf(c), tags = c.tags || {};
  return {
    id: c.id,
    mapper: c.user || '',
    joined: joined[c.uid],
    about: cut(String(tags.comment || '').replace(/#\S+/g, '').replace(/\s+/g, ' ').trim(), 140),
    tags: script.hashtagsOf(tags),
    at: place,
    country: place && iso1A2Code([place[1], place[0]], { level: 'territory' }) || undefined,
    total: c.comments_count,
    comments: comments.map(m => ({ id: m.id, by: m.author, time: m.time, text: cut(m.text, 500) })).sort((a, b) => a.id - b.id),
  };
}

/**
 * OSM's list only goes back about two days. When the hourly runs paused for longer, the missing changesets are looked up
 * in Pascal Neis's list of the last 7 days. Only their numbers come from there, the comments come from OSM.
 */
async function readGap(script, fresh, { readList = () => curl(NEIS), get = getJson } = {}) {
  const response = readList();
  if (response.getResponseCode() !== 200) throw new Error('Error ' + response.getResponseCode() + ' from ' + NEIS);
  const known = new Set(fresh.changesets.filter(c => c.total <= c.comments.length).map(c => c.id));
  const ids = [...new Set([...response.getContentText().matchAll(/osm\.org\/changeset\/(\d+)/g)].map(m => Number(m[1])))].filter(id => !known.has(id));
  if (!ids.length) throw new Error('No changesets found in ' + NEIS);
  const found = [];
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (ids.length) {
      const id = ids.shift();
      found.push((await get('https://api.openstreetmap.org/api/0.6/changeset/' + id + '.json?include_discussion=true')).changeset);
    }
  }));
  const joined = readJoined(script, [...new Set(found.map(c => c.uid).filter(Boolean))]);
  return found.map(c => entryOf(script, c, (c.comments || []).filter(m => m.visible !== false && !BOT.test(m.user || ''))
    .map(m => ({ id: m.id, author: m.user || '', time: m.date, text: m.text.replace(/\s+/g, ' ').trim() })), joined));
}

/** True when comments were written between the last reading and this one that nobody has read. */
function hasGap(old, fresh) {
  const last = Math.max(0, ...old.flatMap(c => c.comments.map(m => m.id)));
  return last < fresh.from;
}

/** The middle of the changeset. A very wide one has no useful middle: it can lie in a country nobody touched. */
function placeOf(c) {
  if (c.min_lon === undefined || c.max_lon - c.min_lon > 5 || c.max_lat - c.min_lat > 5) return null;
  return [round((c.min_lat + c.max_lat) / 2), round((c.min_lon + c.max_lon) / 2)];
}

/** The day each mapper joined OSM. Only used for the "New mapper" mark, so the page can do without. */
function readJoined(script, ids) {
  const joined = {};
  try {
    for (let i = 0; i < ids.length; i += 100) {
      JSON.parse(script.get('https://www.openstreetmap.org/api/0.6/users.json?users=' + ids.slice(i, i + 100).join(',')))
        .users.forEach(({ user }) => { joined[user.id] = user.account_created.slice(0, 10); });
    }
  } catch (e) {
    console.warn('Could not read when mappers joined: ' + e.message);
  }
  return joined;
}

/** The new reading wins where both overlap, so comments that OSM has hidden disappear here too. */
function merge(old, fresh, now) {
  const all = new Map();
  old.forEach(c => all.set(c.id, { ...c, comments: c.comments.filter(m => m.id < fresh.from) }));
  fresh.changesets.forEach(c => all.set(c.id, { ...c, comments: [...(all.get(c.id)?.comments || []), ...c.comments] }));
  const limit = now - DAYS * 864e5;
  return [...all.values()]
    .map(c => ({ ...c, comments: c.comments.filter(m => new Date(m.time) > limit) }))
    .filter(c => c.comments.length)
    .sort((a, b) => b.comments.at(-1).id - a.comments.at(-1).id);
}

/** Stops on any answer except "no page yet": otherwise one bad hour would wipe the history. */
function readPage(file) {
  const response = curl(PAGE + file);
  if (response.getResponseCode() === 404) return null;
  if (response.getResponseCode() !== 200) throw new Error('Could not read ' + file + ': error ' + response.getResponseCode());
  return JSON.parse(response.getContentText());
}

function round(n) { return Math.round(n * 1000) / 1000; }
function cut(text, max) { return text.length > max ? text.slice(0, max).trimEnd() + '…' : text; }

function projectNumbers(text) {
  return [...new Set(text.split('\n').map(line => line.replace(/#.*/, '').trim()).filter(line => /^\d+$/.test(line)).map(Number))];
}

/** Adds the next steps to the numbers, and remembers when the first one changed. */
function finish(state, extra, updated) {
  const result = { ...report(state, extra), updated };
  Object.assign(result, { steps: steps(result), facts: facts(result) });
  // A half-read project can still change its mind, so the feed waits.
  if (result.complete) state.history = follow(state.history, result.steps[0], Date.now());
  result.history = state.history || [];
  return result;
}

/** A project that fails must not stop the others or the comments. Its last good report stays online. */
async function buildProjects(changesets, write) {
  const cache = path.join(ROOT, 'cache'), list = [];
  fs.mkdirSync(cache, { recursive: true });
  const ids = projectNumbers(fs.readFileSync(path.join(ROOT, 'projects.txt'), 'utf8'));
  const deadline = Date.now() + PROJECT_MINUTES * 6e4;
  const byProject = {};
  changesets.forEach(c => c.tags.forEach(t => { const m = /^hotosm-project-(\d+)$/.exec(t); if (m) (byProject[m[1]] ??= []).push(c); }));
  const publish = (result, more) => {
    write('projects/' + result.id + '.json', JSON.stringify(result));
    write('feeds/project/' + result.id + '.xml', projectFeed(result));
    const { kind, title, why, size } = result.steps[0];
    list.push({ id: result.id, name: result.name, organisation: result.organisation, status: result.status, updated: result.updated, counts: result.counts, step: { kind, title, why, size }, ...more });
  };
  for (const [i, id] of ids.entries()) {
    const file = path.join(cache, id + '.json');
    let result;
    try {
      const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
      // Every project gets a fair share of the time that is left.
      const state = await collect(id, saved, Date.now() + (deadline - Date.now()) / (ids.length - i), undefined, byProject[id]);
      result = finish(state, byProject[id], new Date().toISOString());
      fs.writeFileSync(file, JSON.stringify(state));
    } catch (e) {
      console.warn('Project ' + id + ': ' + e.message);
      try { result = readPage('projects/' + id + '.json'); } catch (again) { console.warn(again.message); }
    }
    if (!result?.steps) continue;
    publish(result, { followed: true, complete: result.complete });
    console.log(`Project ${id}: ${result.read} of ${result.tasks.length} tasks with history, complete: ${result.complete}. ${result.steps[0].title}: ${result.steps[0].why}`);
  }

  const folder = path.join(cache, 'all');
  const all = await readAll(folder, new Set(ids), Date.now() + ALL_MINUTES * 6e4);
  const updated = new Date().toISOString();
  for (const state of all.states) {
    const before = JSON.stringify(state.history);
    publish(finish(state, byProject[state.id], updated), { complete: true });
    if (JSON.stringify(state.history) !== before) fs.writeFileSync(path.join(folder, state.id + '.json'), JSON.stringify(state));
  }
  list.forEach(p => { p.country = all.countries?.[p.id] || all.states.find(s => s.id === p.id)?.country || []; });
  write('projects.json', JSON.stringify({ updated, total: all.total, projects: list.sort(byUrgency) }));
}

/** Browsers keep files for a while. The stamp changes with the content, so a new page never meets an old style or script. */
function stamp(html) {
  return html.replace(/(href|src)="(style\.css|shared\.js|sample\.js)"/g, (all, name, file) =>
    `${name}="${file}?v=${createHash('sha1').update(fs.readFileSync(path.join(__dirname, file))).digest('hex').slice(0, 8)}"`);
}

async function main() {
  const site = path.join(ROOT, 'site');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(site, file)), { recursive: true });
    fs.writeFileSync(path.join(site, file), text);
  };
  const now = Date.now(), updated = new Date(now).toISOString();
  const page = readPage('data.json'), older = readPage('older.json');
  const script = loadScript(curl), fresh = readNew(script);
  let old = [...(older?.changesets || []), ...(page?.changesets || [])];
  // From this moment on nothing is missing. The page shows it, so nobody takes a hole for silence.
  let since = page?.since || old.flatMap(c => c.comments.map(m => m.time)).sort()[0] || fresh.since;
  if (process.env.FILL === 'true' || hasGap(old, fresh)) {
    try {
      const gap = await readGap(script, fresh);
      const week = new Date(now - 7 * 864e5).toISOString();
      if (hasGap(old, fresh) || week < since) since = week;
      const again = new Set(gap.map(c => c.id));
      old = old.filter(c => !again.has(c.id)).concat(gap);
      console.log('Filled the gap with ' + gap.length + ' changesets.');
    } catch (e) {
      console.warn('Could not fill the gap: ' + e.message);
      if (hasGap(old, fresh)) since = fresh.since;
    }
  }
  since = new Date(Math.max(new Date(since), now - DAYS * 864e5)).toISOString();
  const changesets = merge(old, fresh, now);
  const isRecent = c => now - new Date(c.comments.at(-1).time) < FIRST_DAYS * 864e5;
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const countries = [...new Set(borders.features.map(f => f.properties.iso1A2).filter(Boolean))].map(code => [code, names.of(code)]);
  const feeds = commentFeeds(changesets, countries, page?.feeds || []);

  ['index.html', 'project.html', 'shared.js', 'sample.js', 'style.css'].forEach(f => write(f, stamp(fs.readFileSync(path.join(__dirname, f), 'utf8'))));
  fs.cpSync(path.join(__dirname, 'vendor'), path.join(site, 'vendor'), { recursive: true });
  write('Code.gs', fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8'));
  write('data.json', JSON.stringify({ updated, since, feeds: feeds.tags, changesets: changesets.filter(isRecent) }));
  write('older.json', JSON.stringify({ updated, changesets: changesets.filter(c => !isRecent(c)) }));
  Object.entries(feeds.files).forEach(([file, text]) => write('feeds/' + file, text));
  console.log(changesets.length + ' changesets with recent comments, ' + Object.keys(feeds.files).length + ' feeds.');
  await buildProjects(changesets, write);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });

module.exports = { loadScript, readNew, readGap, hasGap, merge, projectNumbers, stamp };
