// Reads the main numbers of every published project, so a manager only has to type a number or a name.
// A full reading asks for the history of each task. That is only done for the projects in projects.txt.
const fs = require('node:fs');
const path = require('node:path');
const { TM, getJson, ringOf, questionsIn, infoOf, daysOf } = require('./project.js');

const VERSION = 1, DAY = 864e5, LINES = 4;

/** The list has 14 projects a page. Sorted by number, so nothing moves while we read. */
async function readList(get = getJson) {
  const page = n => get(TM + '?orderBy=id&orderByType=ASC&page=' + n);
  const first = await page(1), rows = [...first.results], rest = [];
  for (let n = 2; n <= first.pagination.pages; n++) rest.push(n);
  await inLines(rest, async n => { rows.push(...(await page(n)).results); });
  return [...new Map(rows.map(r => [r.projectId, { id: r.projectId, changed: r.lastUpdated, country: r.country || [] }])).values()];
}

/** Works through a list with a few requests at a time. */
async function inLines(list, work, go = () => true) {
  const waiting = [...list];
  await Promise.all(Array.from({ length: LINES }, async () => { while (waiting.length && go()) await work(waiting.shift()); }));
  return waiting;
}

/** The answer looks like the state of a full reading, so report() can work with both. */
async function readOne(row, saved, get = getJson, now = Date.now()) {
  const url = TM + row.id + '/';
  const [latest, days, people, asks] = [(await get(url + 'activities/latest/')).activity, await get(url + 'contributions/queries/day/'), await get(url + 'contributions/'), await get(url + 'comments/')];
  const same = saved && saved.tasks.length === latest.length && latest.every(a => saved.events[a.taskId]);
  let { info, tasks, fullAt } = saved || {};
  // Outlines and settings rarely change. New task numbers mean that somebody split a task.
  if (!same || now - fullAt > 7 * DAY) {
    const full = await get(url);
    info = infoOf(row.id, full, full);
    tasks = full.tasks.features.map(f => ({ id: f.properties.taskId, status: f.properties.taskStatus, ring: ringOf(f.geometry) }));
    fullAt = now;
  }
  const last = Object.fromEntries(latest.map(a => [a.taskId, a]));
  return {
    version: VERSION, id: row.id, main: true, seen: row.changed, asksAt: now, fullAt, info, history: saved?.history,
    tasks: tasks.map(t => ({ ...t, status: last[t.id]?.taskStatus || t.status })),
    events: Object.fromEntries(tasks.map(t => [t.id, { list: last[t.id]?.actionDate ? [{ what: last[t.id].taskStatus, by: last[t.id].actionBy, at: last[t.id].actionDate }] : [] }])),
    people: (people.userContributions || []).map(u => u.username), days: daysOf(days), asks: questionsIn(asks.chat || []),
    changesets: {}, talks: {}, tasksDone: true, uploadsDone: true,
  };
}

/** Reads what is new. Stops at the deadline, the next run goes on. Returns everything known, also from earlier runs. */
async function readAll(folder, skip, deadline, get = getJson, now = Date.now()) {
  fs.mkdirSync(folder, { recursive: true });
  const fileOf = id => path.join(folder, id + '.json');
  const known = new Map();
  for (const name of fs.readdirSync(folder)) {
    const state = JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
    if (state.version === VERSION) known.set(state.id, state);
  }
  let list;
  try { list = await readList(get); } catch (e) {
    console.warn('The list of projects: ' + e.message);
    return { total: known.size, states: [...known.values()].filter(s => !skip.has(s.id)) };
  }
  const save = state => { known.set(state.id, state); fs.writeFileSync(fileOf(state.id), JSON.stringify(state)); };
  const todo = list.filter(r => !skip.has(r.id) && known.get(r.id)?.seen !== r.changed).sort((a, b) => (a.changed < b.changed ? 1 : -1));
  let failed = 0;
  // Stops asking when the server seems to be in trouble.
  const left = await inLines(todo, async row => {
    try { save({ ...await readOne(row, known.get(row.id), get, now), country: row.country }); } catch (e) { failed++; console.warn('Project ' + row.id + ': ' + e.message); }
  }, () => Date.now() < deadline && failed < 20);
  // A question to the managers may not count as a change of the project, so every project is asked once a day.
  const quiet = list.filter(r => known.has(r.id) && !skip.has(r.id) && now - known.get(r.id).asksAt > DAY).sort((a, b) => known.get(a.id).asksAt - known.get(b.id).asksAt).slice(0, 60);
  await inLines(quiet, async r => {
    try { save({ ...known.get(r.id), asksAt: now, asks: questionsIn((await get(TM + r.id + '/comments/')).chat || []) }); } catch (e) { failed++; }
  }, () => Date.now() < deadline && failed < 20);
  // Archived and withdrawn projects are no longer in the list.
  const listed = new Set(list.map(r => r.id));
  for (const id of known.keys()) if (!listed.has(id)) { known.delete(id); fs.rmSync(fileOf(id)); }
  console.log(`All projects: ${list.length} published, ${todo.length} new or changed, ${left.length} left for the next run, ${failed} failed.`);
  return { total: list.length, countries: Object.fromEntries(list.map(r => [r.id, r.country])), states: [...known.values()].filter(s => !skip.has(s.id)) };
}

module.exports = { readAll, readList, readOne };
