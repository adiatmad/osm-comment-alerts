// Makes the public page: reads the newest OSM comments, adds them to what the page
// already has, and writes everything to site/. GitHub runs this every hour.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = 'https://adiatmad.github.io/osm-comment-alerts/';
const DAYS = 30;
const ROOT = path.join(__dirname, '..');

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

/** Only changesets with a hashtag are kept: those are the ones people can search for. */
function readNew(script) {
  const comments = script.readComments(1000);
  const details = script.readChangesets([...new Set(comments.map(c => c.changeset))]);
  const changesets = Object.values(details).map(c => ({
    id: c.id,
    mapper: c.user || '',
    tags: script.hashtagsOf(c.tags || {}),
    at: c.min_lon === undefined ? null : [round((c.min_lat + c.max_lat) / 2), round((c.min_lon + c.max_lon) / 2)],
    comments: comments.filter(m => m.changeset === c.id)
      .map(m => ({ id: m.id, by: m.author, time: m.time, text: m.text.slice(0, 600) }))
      .sort((a, b) => a.id - b.id),
  })).filter(c => c.tags.length);
  return { from: Math.min(...comments.map(c => c.id)), changesets };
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

/** Stops on any answer except "no page yet": otherwise one bad hour would wipe 30 days. */
function readOld() {
  const response = curl(PAGE + 'data.json');
  if (response.getResponseCode() === 404) return [];
  if (response.getResponseCode() !== 200) throw new Error('Could not read the current page: error ' + response.getResponseCode());
  return JSON.parse(response.getContentText()).changesets;
}

function round(n) { return Math.round(n * 1000) / 1000; }

if (require.main === module) {
  const changesets = merge(readOld(), readNew(loadScript(curl)), Date.now());
  const site = path.join(ROOT, 'site');
  fs.mkdirSync(site, { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'index.html'), path.join(site, 'index.html'));
  fs.cpSync(path.join(__dirname, 'vendor'), path.join(site, 'vendor'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'Code.gs'), path.join(site, 'Code.gs'));
  fs.writeFileSync(path.join(site, 'data.json'), JSON.stringify({ updated: new Date().toISOString(), changesets }));
  console.log(changesets.length + ' changesets with a hashtag and recent comments.');
}

module.exports = { loadScript, readNew, merge };
