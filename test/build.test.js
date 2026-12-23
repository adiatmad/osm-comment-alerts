const test = require('node:test');
const assert = require('node:assert');
const { loadScript, readNew, merge } = require('../app/build.js');

const NOW = Date.parse('2026-12-23T12:00:00Z');
const at = days => new Date(NOW - days * 864e5).toISOString();
const say = (id, days, text = 'x') => ({ id, by: 'a', time: at(days), text });
const cs = (id, ...comments) => ({ id, mapper: 'm', tags: ['hotosm'], at: null, comments });

test('reads comments and keeps only changesets with a hashtag', () => {
  const item = (id, changeset) => `<item><link>https://www.openstreetmap.org/changeset/${changeset}#c${id}</link>
    <description><![CDATA[<time datetime="2026-12-23T10:46:12Z">now</time><div class="changeset-comment-text">Hi &amp; bye</div>]]></description>
    <dc:creator>Ann</dc:creator></item>`;
  const answer = text => ({ getResponseCode: () => 200, getContentText: () => text });
  const script = loadScript(url => answer(url.includes('changesets.json')
    ? JSON.stringify({ changesets: [
      { id: 1, user: 'Bo', tags: { comment: 'Roads #HOTOSM-project-1', hashtags: '#hotosm-project-1' }, min_lat: 1, max_lat: 2, min_lon: 3, max_lon: 4 },
      { id: 2, user: 'Cy', tags: { comment: 'no tag' } },
    ] })
    : '<rss>' + item(11, 1) + item(10, 2)));
  const plain = JSON.parse(JSON.stringify(readNew(script)));
  assert.deepEqual(plain, { from: 10, changesets: [{
    id: 1, mapper: 'Bo', tags: ['hotosm-project-1'], at: [1.5, 3.5],
    comments: [{ id: 11, by: 'Ann', time: '2026-12-23T10:46:12Z', text: 'Hi & bye' }],
  }] });
});

test('adds new comments, without doubles, newest changeset first', () => {
  const out = merge([cs(1, say(5, 3), say(20, 1)), cs(2, say(6, 2))], { from: 20, changesets: [cs(1, say(20, 1), say(21, 0))] }, NOW);
  assert.deepEqual(out.map(c => [c.id, c.comments.map(m => m.id)]), [[1, [5, 20, 21]], [2, [6]]]);
});

test('drops comments that OSM has hidden and comments older than 30 days', () => {
  const out = merge([cs(1, say(5, 31)), cs(2, say(25, 1)), cs(3, say(7, 29))], { from: 20, changesets: [] }, NOW);
  assert.deepEqual(out.map(c => c.id), [3]);
});
