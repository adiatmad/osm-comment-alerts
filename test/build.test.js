const test = require('node:test');
const assert = require('node:assert');
const { loadScript, readNew, readGap, hasGap, merge, projectNumbers, stamp } = require('../app/build.js');

const NOW = Date.parse('2026-12-23T12:00:00Z');
const at = days => new Date(NOW - days * 864e5).toISOString();
const say = (id, days, text = 'x') => ({ id, by: 'a', time: at(days), text });
const cs = (id, ...comments) => ({ id, mapper: 'm', tags: ['hotosm'], at: null, comments });

const answer = text => ({ getResponseCode: () => 200, getContentText: () => text });
const item = (id, changeset, author = 'Ann', text = 'Hi &amp; bye') => `<item><link>https://www.openstreetmap.org/changeset/${changeset}#c${id}</link>
  <description><![CDATA[<time datetime="2026-12-23T10:46:12Z">now</time><div class="changeset-comment-text">${text}</div>]]></description>
  <dc:creator>${author}</dc:creator></item>`;
const box = (lat, lon, size = .01) => ({ min_lat: lat, max_lat: lat + size, min_lon: lon, max_lon: lon + size });
const read = (items, changesets, users) => JSON.parse(JSON.stringify(readNew(loadScript(url => {
  if (url.includes('users.json')) { if (!users) throw new Error('no users'); return answer(JSON.stringify({ users })); }
  return answer(url.includes('changesets.json') ? JSON.stringify({ changesets }) : '<rss>' + items.join(''));
}))));

test('reads every changeset with its country, mapper and hashtags', () => {
  const out = read([item(11, 1), item(10, 2)], [
    { id: 1, uid: 7, user: 'Bo', comments_count: 3, tags: { comment: 'Roads  in Bogor #HOTOSM-project-1' }, ...box(-6.6, 106.7) },
    { id: 2, comments_count: 1 },
  ], [{ user: { id: 7, account_created: '2026-12-22T07:31:23Z' } }]);
  assert.deepEqual(out, { from: 10, since: '2026-12-23T10:46:12Z', changesets: [
    { id: 1, mapper: 'Bo', joined: '2026-12-22', about: 'Roads in Bogor', tags: ['hotosm-project-1'], at: [-6.595, 106.705], country: 'ID', total: 3,
      comments: [{ id: 11, by: 'Ann', time: '2026-12-23T10:46:12Z', text: 'Hi & bye' }] },
    { id: 2, mapper: '', about: '', tags: [], at: null, total: 1, comments: [{ id: 10, by: 'Ann', time: '2026-12-23T10:46:12Z', text: 'Hi & bye' }] },
  ] });
});

test('countries: small ones, borders, and none for very wide changesets', () => {
  const place = where => read([item(1, 1)], [{ id: 1, ...where }], []).changesets[0].country;
  assert.equal(place(box(1.35, 103.82)), 'SG');
  assert.equal(place(box(-8.56, 125.57)), 'TL');
  assert.equal(place(box(-9.5, 124.4)), 'ID');
  assert.equal(place(box(-6, 100, 12)), undefined);
});

test('leaves out bots, but not people with bot in their name', () => {
  const out = read([item(9, 1, 'NeisBot'), item(8, 1, 'Abbot'), item(7, 2, 'some_bot')], [{ id: 1 }], []);
  assert.deepEqual([out.from, out.changesets.map(c => c.comments.map(m => m.by))], [7, [['Abbot']]]);
});

test('shows that a long comment was cut, and works without the user list', () => {
  const [c] = read([item(1, 1, 'Ann', 'x'.repeat(600))], [{ id: 1, uid: 7 }]).changesets;
  assert.equal(c.comments[0].text, 'x'.repeat(500) + '…');
  assert.equal(c.joined, undefined);
});

test('adds new comments, without doubles, newest changeset first', () => {
  const out = merge([cs(1, say(5, 3), say(20, 1)), cs(2, say(6, 2))], { from: 20, changesets: [cs(1, say(20, 1), say(21, 0))] }, NOW);
  assert.deepEqual(out.map(c => [c.id, c.comments.map(m => m.id)]), [[1, [5, 20, 21]], [2, [6]]]);
});

test('drops comments that OSM has hidden and comments older than 30 days', () => {
  const out = merge([cs(1, say(5, 31)), cs(2, say(25, 1)), cs(3, say(7, 29))], { from: 20, changesets: [] }, NOW);
  assert.deepEqual(out.map(c => c.id), [3]);
});

test('reads projects.txt with comments, blanks and doubles', () => {
  assert.deepEqual(projectNumbers('# list\n71055  # DRC\n\n 68745\r\nabc\n71055\n'), [71055, 68745]);
});

test('both pages load the current style and script', () => {
  for (const page of ['index.html', 'project.html']) {
    const html = stamp(require('node:fs').readFileSync(require('node:path').join(__dirname, '../app', page), 'utf8'));
    assert.match(html, /href="style\.css\?v=[0-9a-f]{8}"[^]*src="shared\.js\?v=[0-9a-f]{8}"/);
  }
});

test('notices a gap, and none when readings overlap', () => {
  assert.equal(hasGap([cs(1, say(19, 1))], { from: 20 }), true);
  assert.equal(hasGap([cs(1, say(20, 1))], { from: 20 }), false);
});

test('fills a gap with whole conversations from OSM, without bots and hidden comments', async () => {
  const page = 'x <a href="https://osm.org/changeset/5">5</a> <a href="https://osm.org/changeset/5">5</a> <a href="https://osm.org/changeset/6">6</a>';
  const asked = [];
  const get = async url => { asked.push(url.match(/changeset\/(\d+)/)[1]); return { changeset: { id: 5, user: 'Bo', comments_count: 3, tags: { comment: '#hotosm-project-9' }, ...box(17.3, 95.9), comments: [
    { id: 2, user: 'NeisBot', date: at(2), text: 'auto' }, { id: 3, user: 'cuzi', date: at(1), text: 'Hi,\n there' }, { id: 4, visible: false, text: 'x' }] } }; };
  const [c] = await readGap(loadScript(() => { throw new Error('offline'); }), { changesets: [{ id: 6, total: 1, comments: [1] }] }, { readList: () => answer(page), get });
  assert.deepEqual(asked, ['5']);
  assert.deepEqual([c.country, c.tags[0], c.comments.map(m => m.by + ': ' + m.text)], ['MM', 'hotosm-project-9', ['cuzi: Hi, there']]);
});
