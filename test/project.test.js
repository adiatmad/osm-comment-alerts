const test = require('node:test');
const assert = require('node:assert');
const { collect, report, periods, compact, plain, THEMES } = require('../app/project.js');
const { commentFeeds, projectFeed, rss } = require('../app/feeds.js');

const T0 = Date.parse('2026-12-18T10:00:00Z');
const at = min => new Date(T0 + min * 6e4).toISOString();
const state = (what, by, min) => ({ action: 'STATE_CHANGE', actionText: what, actionBy: by, actionDate: at(min) });
const check = (by, min, time) => ({ action: 'LOCKED_FOR_VALIDATION', actionText: time, actionBy: by, actionDate: at(min) });
const said = (by, min, text) => ({ action: 'COMMENT', actionText: text, actionBy: by, actionDate: at(min) });
const mapped = by => state('MAPPED', by, 0);
const square = n => [[n, 0], [n + .9, 0], [n + .9, .9], [n, .9], [n, 0]];
const upload = (id, by, min, n, more = {}) => ({ id, user: by, created_at: at(min), closed_at: at(min), comments_count: 0, min_lon: n + .1, max_lon: n + .2, min_lat: .1, max_lat: .2,
  tags: { comment: 'Buildings #hotosm-project-7' }, ...more });

/** A small Tasking Manager and OSM. */
function world(histories, changesets, { fail = () => false } = {}) {
  const calls = [];
  const summary = { projectInfo: { name: 'Test' }, organisationName: 'Org', status: 'PUBLISHED', created: '2026-12-16T00:00:00', lastUpdated: '2026-12-19T00:00:00', percentMapped: 100, percentValidated: 100 };
  const get = async url => {
    calls.push(url);
    if (fail(url)) throw new Error('down');
    if (url.endsWith('/queries/summary/')) return summary;
    if (url.endsWith('/activities/latest/')) return { activity: Object.entries(histories).map(([id, h]) => ({ taskId: Number(id), actionDate: h.at(-1).actionDate })) };
    const task = url.match(/tasks\/(\d+)\/$/);
    if (task) return { taskHistory: histories[task[1]] };
    if (url.includes('changesets.json')) return { changesets: changesets.filter(c => c.user === decodeURIComponent(url.match(/display_name=([^&]*)/)[1])) };
    if (url.includes('include_discussion')) return { changeset: { id: Number(url.match(/changeset\/(\d+)/)[1]), user: 'q', created_at: at(0), comments: [{ id: 5, user: 'val', date: at(90), text: 'Please square the buildings' }, { id: 6, visible: false, text: 'hidden' }] } };
    return { tasks: { features: Object.entries(histories).map(([id, h]) => ({ geometry: { type: 'MultiPolygon', coordinates: [[square(Number(id))]] },
      properties: { taskId: Number(id), taskStatus: h.findLast(e => e.action === 'STATE_CHANGE').actionText } })) } };
  };
  return { get, calls, summary };
}
const later = () => Date.now() + 1e5;
const why = (r, id) => (r.tasks.find(t => t.id === id).why || []).map(w => w.sign);

test('marks thin checks and empty tasks, and leaves careful ones alone', async () => {
  const w = world({
    1: [mapped('m'), check('val', 10, '00:00:07.5'), state('VALIDATED', 'val', 11)],
    2: [mapped('m'), check('val', 20, '00:05:00.0'), state('VALIDATED', 'val', 25)],
    3: [mapped('m'), check('val', 30, '00:00:05.0'), state('VALIDATED', 'val', 31)],
    4: [mapped('m')],
  }, [upload(1, 'm', 0, 1), upload(2, 'm', 0, 2), upload(3, 'm', 0, 3), upload(4, 'val', 31, 3)]);
  const r = report(await collect(7, null, later(), w.get));
  assert.deepEqual([why(r, 1), why(r, 2), why(r, 3), why(r, 4)], [['thin'], [], [], ['empty']]);
  assert.equal(r.totals.edited, 1, 'task 3 was fast, but the validator changed something');
});

test('shares the time when a validator opens many tasks at once', async () => {
  const h = n => [mapped('m'), check('val', 10, '00:01:00.0'), state('VALIDATED', 'val', 11 + n / 100)];
  const w = world({ 1: h(1), 2: h(2), 3: h(3), 4: h(4), 5: h(5) }, [1, 2, 3, 4, 5].map(n => upload(n, 'm', 0, n)));
  const r = report(await collect(7, null, later(), w.get));
  assert.deepEqual(r.tasks[0].why, [{ sign: 'thin', sec: 12, together: 5 }]);
});

test('rejected tasks show what the validator wrote, without names', async () => {
  const w = world({ 1: [mapped('m'), check('val', 10, '00:05:00'), said('val', 14, '@[m] The nodes are glued.<br>Use Q-key'), state('INVALIDATED', 'val', 15), state('MAPPED', 'm', 30), check('val', 40, '00:05:00'), state('VALIDATED', 'val', 45)] }, [upload(1, 'm', 0, 1)]);
  const r = report(await collect(7, null, later(), w.get));
  assert.deepEqual(r.tasks[0].why, [{ sign: 'rejected', text: '@mapper The nodes are glued. Use Q-key' }]);
  assert.deepEqual(r.themes.map(t => [t.name, t.count]).sort(), [['joined', 1], ['square', 1]]);
});

test('an unfinished project makes no claims that need all data, and goes on later', async () => {
  const w = world({ 1: [mapped('m'), check('val', 10, '00:00:01'), state('VALIDATED', 'val', 11)] }, []);
  const first = await collect(7, null, 0, w.get);
  assert.deepEqual([report(first).complete, why(report(first), 1)], [false, []]);
  const second = await collect(7, JSON.parse(JSON.stringify(first)), later(), w.get);
  assert.equal(report(second).complete, true);
});

test('keeps its progress when OSM is too busy', async () => {
  let busy = true;
  const w = world({ 1: [mapped('m')], 2: [mapped('n')] }, [upload(1, 'm', 0, 1), upload(2, 'n', 0, 2)], { fail: url => busy && url.includes('display_name=n') });
  const first = await collect(7, null, later(), w.get);
  assert.deepEqual([report(first).complete, Object.keys(first.changesets)], [false, ['1']]);
  busy = false;
  assert.equal(report(await collect(7, first, later(), w.get)).complete, true);
});

test('sandbox projects and missing hashtags: no claims about uploads', async () => {
  const thin = { 1: [mapped('m'), check('val', 10, '00:00:01'), state('VALIDATED', 'val', 11)], 2: [mapped('m'), check('val', 30, '00:01:00'), state('INVALIDATED', 'val', 31), state('MAPPED', 'm', 40)] };
  const sandbox = world(thin, []);
  sandbox.summary.sandbox = true;
  const r = report(await collect(7, null, later(), sandbox.get));
  assert.deepEqual([r.sandbox, r.complete, why(r, 1), why(r, 2)], [true, true, [], ['rejected']]);
  assert.ok(!sandbox.calls.some(u => u.includes('changesets.json')));
  const r2 = report(await collect(7, null, later(), world(thin, [upload(1, 'm', 0, 1, { tags: { comment: 'no hashtag' } })]).get));
  assert.deepEqual([r2.matched, why(r2, 1)], [false, []]);
});

test('asks OSM about short periods, one for work on close days', () => {
  const day = 1440, e = (by, min) => ({ list: [{ what: 'MAP', by, at: at(min) }] });
  const found = periods({ 1: e('a', 0), 2: e('a', 2 * day), 3: e('a', 30 * day), 4: e('b', 0), 5: { list: [{ what: 'SAID', by: 'c', at: at(0) }] } }, T0 + 1e10);
  assert.deepEqual(found.map(p => [p.by, (p.to - p.from) / 36e5]), [['a', 73], ['a', 25], ['b', 25]]);
});

test('asks only for what is new', async () => {
  const w = world({ 1: [mapped('m')], 2: [mapped('m')] }, [upload(1, 'm', 0, 1, { comments_count: 1 })]);
  const saved = await collect(7, null, later(), w.get);
  const before = w.calls.length;
  await collect(7, JSON.parse(JSON.stringify(saved)), later(), w.get);
  assert.deepEqual(w.calls.slice(before).filter(u => !u.includes('changesets.json')).length, 1, 'only the summary');
});

test('comments: hidden ones stay out, newer ones found elsewhere are added', async () => {
  const w = world({ 1: [mapped('m')] }, [upload(1, 'm', 0, 1, { comments_count: 1 }), upload(9, 'x', 0, 1, { comments_count: 3, tags: { comment: '#hotosm-project-77' } })]);
  const extra = [{ id: 1, mapper: 'm', tags: [], comments: [{ id: 8, by: 'm', time: at(95), text: 'Done' }] }, { id: 2, mapper: 'q', tags: [], comments: [{ id: 9, by: 'z', time: at(99), text: 'Outside the area' }] }];
  const r = report(await collect(7, null, later(), w.get), extra);
  assert.deepEqual(r.comments.map(c => [c.id, c.comments.map(m => m.id)]), [[2, [9]], [1, [5, 8]]]);
  assert.deepEqual(r.themes.map(t => t.name), ['square']);
});

test('comments outside the project area are read in full and kept', async () => {
  const w = world({ 1: [mapped('m')] }, []);
  const saved = await collect(7, null, later(), w.get, [{ id: 3, total: 2 }]);
  assert.deepEqual(report(saved).comments.map(c => [c.id, c.mapper, c.comments.length]), [[3, 'q', 1]]);
});

test('themes: real comments from validators', () => {
  const found = text => Object.keys(THEMES).filter(k => THEMES[k].test(text));
  assert.deepEqual(found('Added buildings and aligned some buildings'), ['missing', 'align']);
  assert.deepEqual(found('Removed a nonexistent building.'), ['old']);
  assert.deepEqual(found("Please orthogonalize the buildings; do not use area = yes while tagging swimming_pool."), ['square', 'tags']);
  assert.deepEqual(found('Task well mapped, thanks for mapping'), []);
  assert.deepEqual(found('Well done, all buildings were mapped.'), []);
  assert.deepEqual(found('Thank you for your contributions'), []);
});

test('cleans text and reads times with days', () => {
  assert.equal(plain('#mappers Hi @[Some One] ![image](https://x/y.png) a &lt; b'), 'Hi @mapper a < b');
  assert.equal(compact([check('v', 0, '1 day, 0:00:01')])[0].sec, 86401);
});

test('RSS: escapes everything, keeps quiet hashtags, one file per country', () => {
  const c = { id: 1, mapper: 'M & Co', country: 'ID', tags: ['hotosm-project-7', 'a/b'], comments: [{ id: 5, by: '<b>', time: at(0), text: 'x ]]> <script>\u0000' }] };
  const { files, tags } = commentFeeds([c], [['ID', 'Indonesia'], ['TL', 'Timor-Leste']], ['quiet']);
  assert.deepEqual(tags, ['hotosm', 'hotosm-project-7', 'quiet']);
  assert.ok(files['country/TL.xml'] && files['tag/quiet.xml'] && !Object.keys(files).some(f => f.includes('a/b')));
  assert.ok(!/<script>|<b>|\u0000/.test(files['country/ID.xml']) && files['country/ID.xml'].includes('comment-5'));
  assert.ok(rss('t', 'l', Array.from({ length: 80 }, (_, i) => ({ title: 'x', link: 'l', key: 'k' + i, time: at(i), text: '' }))).split('<item>').length === 51);
});

test('RSS: a project feed holds the comments, not a list of suspicious tasks', async () => {
  const w = world({ 1: [mapped('m')], 2: [mapped('m')] }, [upload(1, 'm', 0, 1, { comments_count: 1 })]);
  const feed = projectFeed(report(await collect(7, null, later(), w.get)));
  assert.ok(feed.includes('comment-5') && !feed.includes('Check task'));
});
