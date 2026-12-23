// RSS files: plain pages that a feed reader checks by itself, so nobody needs an account or a token here.
const PAGE = 'https://adiatmad.github.io/osm-comment-alerts/';
const OSM = 'https://www.openstreetmap.org/changeset/';

// Characters that XML does not allow are dropped, the rest is escaped: comments are written by strangers.
const xml = text => String(text).replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function rss(title, link, items) {
  const rows = items.sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 50).map(i =>
    `<item><title>${xml(i.title)}</title><link>${xml(i.link)}</link><guid isPermaLink="false">${xml(i.key)}</guid><pubDate>${new Date(i.time).toUTCString()}</pubDate><description>${xml(xml(i.text))}</description></item>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>${xml(title)}</title><link>${xml(link)}</link><description>${xml(title)}</description><ttl>60</ttl>\n${rows.join('\n')}\n</channel></rss>\n`;
}

const commentItems = changesets => changesets.flatMap(c => c.comments.map(m => ({
  title: (m.by || 'Removed account') + ' on a changeset by ' + (c.mapper || 'a removed account'), link: OSM + c.id, key: 'comment-' + m.id, time: m.time, text: m.text,
})));

const familyOf = tag => tag.replace(/-project-.*$/, '');
const fits = tag => /^[\p{L}\p{N}_-]{2,50}$/u.test(tag);

/** One file per country and per hashtag. Known hashtags keep their file when things go quiet, so subscriptions don't break. */
function commentFeeds(changesets, countries, knownTags) {
  const files = {}, byCountry = {}, byTag = {};
  knownTags.forEach(t => { byTag[t] = []; });
  changesets.forEach(c => {
    if (c.country) (byCountry[c.country] ??= []).push(c);
    new Set(c.tags.flatMap(t => [t, familyOf(t)]).filter(fits)).forEach(t => (byTag[t] ??= []).push(c));
  });
  countries.forEach(([code, name]) => {
    files['country/' + code + '.xml'] = rss('OSM comments in ' + name, PAGE + '?country=' + code, commentItems(byCountry[code] || []));
  });
  Object.entries(byTag).forEach(([tag, list]) => {
    files['tag/' + tag + '.xml'] = rss('OSM comments with #' + tag, PAGE + '?tag=' + encodeURIComponent(tag), commentItems(list));
  });
  return { files, tags: Object.keys(byTag).sort() };
}

const SIGNS = { empty: 'nothing uploaded', thin: 'little sign of a check', rejected: 'rejected before' };

function projectFeed(p) {
  const link = PAGE + 'project.html?id=' + p.id;
  const tasks = p.tasks.filter(t => t.why && t.at).map(t => ({
    title: 'Check task ' + t.id + ' again: ' + t.why.map(w => SIGNS[w.sign]).join(', '), link: link + '#t' + t.id,
    key: 'task-' + p.id + '-' + t.id + '-' + t.why.map(w => w.sign).join('-'), time: t.at, text: t.why.map(w => w.text).filter(Boolean).join(' ') || p.name,
  }));
  return rss('Project ' + p.id + ': ' + p.name, link, tasks.concat(commentItems(p.comments)));
}

module.exports = { commentFeeds, projectFeed, rss };
