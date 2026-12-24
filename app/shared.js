// Used by both pages.
const $ = id => document.getElementById(id);
const OSM = 'https://www.openstreetmap.org/changeset/';
const names = new Intl.DisplayNames(['en'], { type: 'region' });

const clean = t => t.trim().replace(/^#/, '').toLowerCase();
// Same rule as Code.gs: "hotosm" also finds "hotosm-project-123".
const matches = (c, tag) => !tag || c.tags.some(t => t === tag || t.startsWith(tag + '-') || t.startsWith(tag + '_'));
const waiting = c => c.comments.at(-1).by !== c.mapper;
const isNew = c => Boolean(c.joined) && Date.now() - new Date(c.joined) < 30 * 864e5;
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const safeText = t => t.replace(/[&<>"]/g, x => '&#' + x.charCodeAt(0) + ';');

// Comments are written by strangers: always add them as text, never as HTML.
function el(name, props, ...children) {
  const node = Object.assign(document.createElement(name), props);
  node.append(...children);
  return node;
}
const linkTo = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);

function ago(time) {
  const min = Math.max(0, Math.round((Date.now() - new Date(time)) / 60000));
  if (min < 60) return plural(min, 'minute') + ' ago';
  if (min < 1440) return plural(Math.round(min / 60), 'hour') + ' ago';
  if (min < 1440 * 60) return plural(Math.round(min / 1440), 'day') + ' ago';
  return 'on ' + new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function freshness(time) {
  return 'Updated ' + ago(time) + (Date.now() - new Date(time) > 12 * 36e5 ? '. The automatic update seems to have stopped, so newer data is missing.' : '');
}

async function load(file) {
  const response = await fetch(file, { cache: 'no-cache' });
  if (!response.ok) throw Object.assign(new Error(file), { status: response.status });
  return response.json();
}

function makeMap() {
  const map = L.map('map', { worldCopyJump: true, preferCanvas: true }).setView([10, 60], 2);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' }).addTo(map);
  return map;
}

function goTo(id) {
  const node = $(id);
  if (!node) return;
  node.scrollIntoView({ block: 'start' });
  node.focus({ preventScroll: true });
}

function entry(c, map) {
  const li = el('li', { id: 'c' + c.id, tabIndex: -1 }, el('h3', {}, 'Changeset by ' + (c.mapper || 'a removed account')));
  const about = [c.country && names.of(c.country), c.about && '“' + c.about + '”', c.tags.map(t => '#' + t).join('  ')].filter(Boolean);
  if (about.length) li.append(el('p', { className: 'tags' }, about.join(' · ')));
  if (waiting(c)) li.append(el('span', { className: 'mark wait' }, 'May need a reply'));
  if (isNew(c)) li.append(el('span', { className: 'mark' }, 'New mapper'));
  c.comments.forEach(m => li.append(el('p', { className: 'said' },
    el('b', {}, m.by || 'removed account'), ' ', el('span', { title: new Date(m.time).toLocaleString() }, ago(m.time)), el('br'), m.text)));
  const rest = c.total - c.comments.length;
  if (rest > 0) li.append(el('p', { className: 'said rest' }, plural(rest, 'more comment') + ' on OpenStreetMap, older or written by a bot.'));
  const go = el('p', { className: 'go' }, linkTo(OSM + c.id, 'Open on OpenStreetMap'), linkTo('https://osmcha.org/changesets/' + c.id, 'Check in OSMCha'));
  if (c.at && map) go.append(el('button', { type: 'button', onclick: () => map.setView(c.at, 14) }, 'Show on map'));
  li.append(go);
  return li;
}

async function copy(button, text) {
  const label = button.textContent;
  try {
    if (!text) throw 0;
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch (e) {
    button.textContent = 'Could not copy' + (text && text.length < 200 ? ': ' + text : '. Try again, or open the setup guide');
  }
  setTimeout(() => { button.textContent = label; }, 4000);
}

// Loaded early, because some browsers only allow copying right after the click.
const loadScriptText = () => fetch('Code.gs').then(r => (r.ok ? r.text() : ''), () => '');

function copyScript(button, code, tag) {
  // Letters, numbers, - and _ only: this text becomes part of a script.
  const safe = tag.replace(/[^\p{L}\p{N}_-]/gu, '') || 'hotosm';
  return copy(button, code && code.replace("HASHTAGS: ['hotosm']", "HASHTAGS: ['" + safe + "']"));
}
