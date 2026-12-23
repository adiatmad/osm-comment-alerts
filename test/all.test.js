const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readAll } = require('../app/all.js');
const { report } = require('../app/project.js');
const { steps } = require('../app/steps.js');

const now = Date.parse('2026-12-23T12:00:00Z'), ago = days => new Date(now - days * 864e5).toISOString();
const ring = [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]];

/** A Tasking Manager with a few projects. Each task is [status, person, days ago]. */
function world(projects) {
  const calls = [];
  const get = async url => {
    calls.push(url.replace(/.*\/projects\//, ''));
    const list = Object.keys(projects).map(Number);
    if (url.includes('?orderBy')) {
      const n = Number(url.match(/page=(\d+)/)[1]);
      return { pagination: { pages: Math.ceil(list.length / 2) }, results: list.slice(n * 2 - 2, n * 2).map(id => ({ projectId: id, lastUpdated: projects[id].changed || ago(1), country: ['Kenya'] })) };
    }
    const [, id, rest] = url.match(/projects\/(\d+)\/(.*)$/), p = projects[id];
    if (p.fail) throw new Error('down');
    if (rest === 'activities/latest/') return { activity: p.tasks.map(([status, by, days], i) => ({ taskId: i + 1, taskStatus: status, actionBy: by, actionDate: by && ago(days) })) };
    if (rest === 'contributions/') return { userContributions: [{ username: 'm' }, { username: 'val' }] };
    if (rest === 'contributions/queries/day/') return { stats: [{ date: ago(40).slice(0, 10), mapped: 5, validated: 0 }, { date: ago(2).slice(0, 10), mapped: 0, validated: 1 }] };
    if (rest === 'comments/') return { chat: p.chat || [] };
    return { projectInfo: { name: 'Project of ' + id }, organisationName: 'Org', status: 'PUBLISHED', validationPermission: 'ANY', validationPermissionLevelId: 2, database: 'osm',
      tasks: { features: p.tasks.map(([status], i) => ({ geometry: { type: 'Polygon', coordinates: ring }, properties: { taskId: i + 1, taskStatus: status } })) } };
  };
  return { get, calls, projects };
}
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'all-'));
const run = (w, dir, skip = [], deadline = Date.now() + 1e5, at = now) => { w.calls.length = 0; return readAll(dir, new Set(skip), deadline, w.get, at); };
const old = [['MAPPED', 'm', 20], ['MAPPED', 'm', 18], ['MAPPED', 'm', 16], ['VALIDATED', 'val', 2], ['READY', null, null]];

test('a project nobody added gets its next step', async () => {
  const { states, total } = await run(world({ 1: { tasks: old }, 2: { tasks: old }, 3: { tasks: old } }), folder());
  assert.deepEqual([total, states.map(s => s.id).sort()], [3, [1, 2, 3]]);
  const r = report(states[0], [], now);
  assert.deepEqual([r.main, r.sandbox, r.counts.waiting, r.counts.open, r.pace.waits, r.pace.validators], [true, false, 3, 1, [20, 18, 16], 1]);
  assert.match(steps(r)[0].why, /^3 mapped tasks wait for validation\. 3 have waited more than 14 days, the oldest 20 days\.$/);
});

test('the second run only reads what changed, and outlines are kept', async () => {
  const w = world({ 1: { tasks: old }, 2: { tasks: old } }), dir = folder();
  await run(w, dir);
  await run(w, dir);
  assert.deepEqual(w.calls, ['?orderBy=id&orderByType=ASC&page=1']);
  w.projects[2] = { changed: ago(0), tasks: old.map(() => ['VALIDATED', 'val', 0]) };
  const { states } = await run(w, dir);
  assert.deepEqual(w.calls.slice(1).sort(), ['2/activities/latest/', '2/comments/', '2/contributions/', '2/contributions/queries/day/']);
  assert.equal(report(states.find(s => s.id === 2), [], now).counts.validated, 5);
});

test('new task numbers: the outlines are read again', async () => {
  const w = world({ 1: { tasks: old } }), dir = folder();
  await run(w, dir);
  w.projects[1] = { changed: ago(0), tasks: [...old, ['READY', null, null]] };
  const { states } = await run(w, dir);
  assert.ok(w.calls.includes('1/'));
  assert.equal(states[0].tasks.length, 6);
});

test('archived projects leave, projects.txt is read elsewhere, one failure stops nothing', async () => {
  const w = world({ 1: { tasks: old }, 2: { tasks: old }, 3: { tasks: old, fail: true }, 4: { tasks: old } }), dir = folder();
  assert.deepEqual((await run(w, dir, [4])).states.map(s => s.id).sort(), [1, 2]);
  delete w.projects[1];
  assert.deepEqual((await run(w, dir, [4])).states.map(s => s.id), [2]);
  assert.deepEqual(fs.readdirSync(dir), ['2.json']);
});

test('without time or without a list, the earlier numbers stay', async () => {
  const w = world({ 1: { tasks: old } }), dir = folder();
  assert.equal((await run(w, dir, [], 0)).states.length, 0);
  await run(w, dir);
  const down = await readAll(dir, new Set(), Date.now() + 1e5, async () => { throw new Error('down'); }, now);
  assert.equal(down.states.length, 1);
});

test('questions are asked for once a day, also when the project did not change', async () => {
  const w = world({ 1: { tasks: old } }), dir = folder();
  await run(w, dir);
  w.projects[1].chat = [{ username: 'z', message: '#managers which imagery?', timestamp: ago(0) }];
  const { states } = await run(w, dir, [], Date.now() + 1e5, now + 1.5 * 864e5);
  assert.deepEqual([w.calls.slice(1), states[0].asks.length], [['1/comments/'], 1]);
});
