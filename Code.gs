/**
 * OSM comment alerts
 * Posts a Google Chat message when somebody comments on an OpenStreetMap
 * changeset that carries your hashtag, or uses your words in the community forum.
 * Setup guide: README.md. Start with setup().
 */

const SETTINGS = {
  // Hashtags without "#". "hotosm" also finds "hotosm-project-123".
  HASHTAGS: ['hotosm'],

  // [] = the whole world. Or boxes of [west, south, east, north], for example
  // [[95, -11, 141, 6]] for Indonesia. A box may cross the 180° line: west > east.
  AREAS: [],

  // Words to find in the forum. [] = do not check the forum.
  // A word in CAPITALS must match exactly, so "HOT" does not find "hot weather".
  FORUM_WORDS: ['HOT', 'HOTOSM'],
};

const OSM = 'https://www.openstreetmap.org';
const FORUM_FEED = 'https://community.openstreetmap.org/posts.rss';

/** Run this once. It checks your settings, sends a test message and starts the hourly check. */
function setup() {
  send('OSM comment alerts are connected. You will only get a message when there is something new.');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('LAST_COMMENT', String(newest(readComments(100))));
  if (SETTINGS.FORUM_WORDS.length) props.setProperty('LAST_POST', String(newest(readPosts())));

  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'checkNow')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkNow').timeBased().everyHours(1).create();
  console.log('Ready. The check runs every hour.');
}

/** Shows what the last 1,000 OSM comments would have sent you. Sends nothing, changes nothing. */
function preview() {
  const comments = readComments(1000);
  const found = matchComments(comments);
  console.log(comments.length + ' comments read, ' + found.length + ' match.');
  if (found.length) console.log(commentMessage(found));
}

/** The hourly check. If one source fails, the other still runs, and Google emails you the error. */
function checkNow() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  const errors = [];
  [checkComments, checkForum].forEach(check => {
    try { check(); } catch (e) { errors.push(e.message); }
  });
  lock.releaseLock();
  if (errors.length) throw new Error(errors.join(' | '));
}

function checkComments() {
  handleNew('LAST_COMMENT', last => {
    const comments = readComments(100);
    // A busy hour or a missed run: read further back.
    return oldest(comments) > last + 1 ? readComments(1000) : comments;
  }, matchComments, commentMessage);
}

function checkForum() {
  if (!SETTINGS.FORUM_WORDS.length) return;
  // The forum feed holds 50 posts, about two hours. Posts from a longer outage are missed.
  handleNew('LAST_POST', readPosts, matchPosts, forumMessage);
}

/** Saves the position only after the message was delivered, so a failed run is repeated. */
function handleNew(key, read, match, format) {
  const props = PropertiesService.getScriptProperties();
  const last = Number(props.getProperty(key));
  if (!last) throw new Error('Run setup() first.');
  const items = read(last);
  if (oldest(items) > last + 1) console.warn(key + ': some older items may have been missed.');
  const found = match(items.filter(i => i.id > last));
  if (found.length) send(format(found));
  props.setProperty(key, String(Math.max(last, newest(items))));
}

// Reading

function readComments(limit) {
  return readItems(OSM + '/history/comments/feed?limit=' + limit, item => {
    const link = item.match(/changeset\/(\d+)#c(\d+)/);
    return link && {
      id: Number(link[2]),
      changeset: Number(link[1]),
      author: plainText(tag(item, 'dc:creator')),
      time: (item.match(/datetime="([^"]+)"/) || [])[1],
      text: plainText((item.match(/class="changeset-comment-text">([\s\S]*?)<\/div>/) || [])[1]),
    };
  });
}

function readPosts() {
  return readItems(FORUM_FEED, item => {
    const id = tag(item, 'guid').match(/(\d+)\s*$/);
    return id && {
      id: Number(id[1]),
      author: plainText(tag(item, 'dc:creator')),
      title: plainText(tag(item, 'title')),
      // Leave out quotes: otherwise every reply repeats the alert.
      text: plainText(tag(item, 'description').replace(/<aside class="quote[\s\S]*?<\/aside>/g, ' ')),
      link: tag(item, 'link'),
    };
  });
}

function readItems(url, parse) {
  const items = get(url).split('<item>').slice(1).map(parse).filter(Boolean);
  // An empty answer is a fault, not "no news". Never report it as success.
  if (!items.length) throw new Error('No entries found in ' + url);
  return items;
}

/** Adds the changeset details OSM keeps apart from the comments. 100 changesets per request. */
function readChangesets(ids) {
  const byId = {};
  for (let i = 0; i < ids.length; i += 100) {
    const url = OSM + '/api/0.6/changesets.json?changesets=' + ids.slice(i, i + 100).join(',');
    JSON.parse(get(url)).changesets.forEach(c => { byId[c.id] = c; });
  }
  return byId;
}

function get(url) {
  const contact = PropertiesService.getScriptProperties().getProperty('CONTACT');
  if (!contact) throw new Error('Add the script property CONTACT: your email or OSM user name.');
  const response = UrlFetchApp.fetch(url, {
    headers: { 'User-Agent': 'osm-comment-alerts/1.0 (' + contact + ')' },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) throw new Error('Error ' + response.getResponseCode() + ' from ' + url);
  return response.getContentText();
}

// Matching

/** Returns one entry per changeset, with all its new comments, oldest first. */
function matchComments(comments) {
  const changesets = readChangesets(Array.from(new Set(comments.map(c => c.changeset))));
  const found = {};
  comments.slice().sort((a, b) => a.id - b.id).forEach(c => {
    const changeset = changesets[c.changeset];
    if (!changeset || !hasHashtag(changeset.tags || {}) || !inAreas(changeset)) return;
    found[c.changeset] = found[c.changeset] || { id: c.changeset, mapper: changeset.user || 'unknown', comments: [] };
    found[c.changeset].comments.push(c);
  });
  return Object.keys(found).map(id => found[id]);
}

function hashtagsOf(tags) {
  const inComment = String(tags.comment || '').match(/#[^\s,;#]+/g) || [];
  const all = inComment.concat(String(tags.hashtags || '').split(';'))
    .map(t => t.trim().replace(/^#/, '').replace(/"/g, '').toLowerCase());
  // Without a letter it is a changeset, relation or ticket number, not a hashtag.
  return Array.from(new Set(all)).filter(t => /\p{L}/u.test(t));
}

function hasHashtag(tags) {
  const used = hashtagsOf(tags);
  return SETTINGS.HASHTAGS.some(h => {
    const wanted = h.replace(/^#/, '').toLowerCase();
    return used.some(t => t === wanted || t.indexOf(wanted + '-') === 0 || t.indexOf(wanted + '_') === 0);
  });
}

/** Uses the middle of the changeset. A changeset without a location always passes. */
function inAreas(c) {
  if (!SETTINGS.AREAS.length || c.min_lon === undefined) return true;
  const lon = (c.min_lon + c.max_lon) / 2;
  const lat = (c.min_lat + c.max_lat) / 2;
  return SETTINGS.AREAS.some(([west, south, east, north]) =>
    lat >= south && lat <= north &&
    (west <= east ? lon >= west && lon <= east : lon >= west || lon <= east));
}

function matchPosts(posts) {
  return posts.filter(p => SETTINGS.FORUM_WORDS.some(word => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const flags = word === word.toUpperCase() ? 'u' : 'iu';
    return new RegExp('(^|[^\\p{L}\\p{N}_])' + escaped + '(?![\\p{L}\\p{N}_])', flags).test(p.title + ' ' + p.text);
  })).sort((a, b) => a.id - b.id);
}

// Messages

function commentMessage(found) {
  return list('OSM changeset comments', found, c =>
    '*Changeset by ' + safe(c.mapper) + '*\n' +
    c.comments.map(m => safe(m.author) + ': ' + safe(shorten(m.text))).join('\n') +
    '\n' + OSM + '/changeset/' + c.id);
}

function forumMessage(posts) {
  return list('OSM forum posts', posts, p =>
    '*' + safe(p.title) + '*\n' + safe(p.author) + ': ' + safe(shorten(p.text)) + '\n' + p.link);
}

function list(title, items, format) {
  const more = items.length > 10 ? '\n\nAnd ' + (items.length - 10) + ' more.' : '';
  return '*' + title + ': ' + items.length + ' new*\n\n' + items.slice(0, 10).map(format).join('\n\n') + more;
}

/**
 * Anyone can write an OSM comment. In Google Chat "<users/all>" notifies the whole
 * space and "<link|text>" hides where a link goes, so take the angle brackets out.
 */
function safe(text) {
  return String(text).replace(/</g, '‹').replace(/>/g, '›');
}

function shorten(text) {
  return text.length > 280 ? text.slice(0, 279) + '…' : text;
}

function send(text) {
  const webhook = PropertiesService.getScriptProperties().getProperty('CHAT_WEBHOOK_URL');
  if (!webhook) throw new Error('Add the script property CHAT_WEBHOOK_URL.');
  const response = UrlFetchApp.fetch(webhook, {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    payload: JSON.stringify({ text: text }),
    muteHttpExceptions: true,
  });
  // Leave the address out of the error: whoever has it can post in your chat.
  if (response.getResponseCode() !== 200) throw new Error('Chat refused the message: error ' + response.getResponseCode());
}

// Small helpers

function newest(items) { return items.reduce((n, i) => Math.max(n, i.id), 0); }
function oldest(items) { return items.reduce((n, i) => Math.min(n, i.id), Infinity); }

function tag(xml, name) {
  const match = xml.match(new RegExp('<' + name + '[^>]*>([\\s\\S]*?)</' + name + '>'));
  return match ? match[1].replace('<![CDATA[', '').replace(']]>', '').trim() : '';
}

function plainText(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
