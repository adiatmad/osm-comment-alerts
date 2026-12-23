// Makes the public page: reads the newest OSM comments, adds them to what the page
// already has, and writes everything to site/. GitHub runs this every hour.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = 'https://adiatmad.github.io/osm-comment-alerts/';
const DAYS = 14;
const ROOT = path.join(__dirname, '..');
const { iso1A2Code } = vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'lib/country-coder.js'), 'utf8') + ';countryCoder');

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
  const changesets = details.map(c => {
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
      comments: comments.filter(m => m.changeset === c.id)
        .map(m => ({ id: m.id, by: m.author, time: m.time, text: cut(m.text, 500) }))
        .sort((a, b) => a.id - b.id),
    };
  });
  return { from: Math.min(...all.map(c => c.id)), changesets };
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
function readOld() {
  const response = curl(PAGE + 'data.json');
  if (response.getResponseCode() === 404) return [];
  if (response.getResponseCode() !== 200) throw new Error('Could not read the current page: error ' + response.getResponseCode());
  return JSON.parse(response.getContentText()).changesets;
}

function round(n) { return Math.round(n * 1000) / 1000; }
function cut(text, max) { return text.length > max ? text.slice(0, max).trimEnd() + '…' : text; }

if (require.main === module) {
  const changesets = merge(readOld(), readNew(loadScript(curl)), Date.now());
  const site = path.join(ROOT, 'site');
  fs.mkdirSync(site, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'index.html'), path.join(site, 'index.html'));
  fs.cpSync(path.join(__dirname, 'vendor'), path.join(site, 'vendor'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'Code.gs'), path.join(site, 'Code.gs'));
  const json = JSON.stringify({ updated: new Date().toISOString(), changesets });
  fs.writeFileSync(path.join(site, 'data.json'), json);
  console.log(changesets.length + ' changesets with recent comments, ' + Math.round(json.length / 1000) + ' kB.');
}

module.exports = { loadScript, readNew, merge };
