# Implementation Plan: Project decisions for Tasking Manager managers

**Branch**: `001-project-decisions` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

## Summary

The hourly job already reads each project. It will also read the daily numbers and the project's questions, work out the next steps, and write them into the project's file. The page shows them. The sample is checked on the page itself, on the project's own imagery with the current OSM data on top.

## Critique of the page before this change

| Finding | Severity | Change |
|---|---|---|
| The page opens with facts and a long list. Nothing says what to do | Critical | Next step on top, largest text |
| A sample task needs two other sites and 190 px of controls, 10 times over | Critical | One task at a time, imagery and drawn features on the page |
| "2 of 10 have a problem" means nothing to a manager | Critical | Say how many tasks in the whole project that could be |
| On a phone the map comes first and pushes the answer down | Moderate | Next step first, then the map |
| The map shows only the random tasks | Moderate | Color every task by its state |
| Projects are a row of buttons with numbers | Moderate | A list with the next step of each |
| Good: calm look, clear focus marks, works in dark mode, honest limits | | Keep |

## Technical context

**Language**: JavaScript, Node 22 for the job, no framework and no build step in the browser
**Dependencies**: Leaflet (already there). None new
**Storage**: JSON files on GitHub Pages, `localStorage` for a person's own answers
**Testing**: `node --test`, Playwright by hand for screens
**Constraints**: the Tasking Manager API blocks other websites, so the job reads it. OSM and the imagery servers allow the browser

## Decisions

| Question | Decision | Why |
|---|---|---|
| Where are the rules? | `app/steps.js`, limits at the top | One place to change them, tested without a browser |
| How long has a task waited? | Since the last time it was marked as mapped. Opening it doesn't reset the clock | The last activity would hide old tasks |
| Pace? | The Tasking Manager's own daily numbers, last 14 days | One request, also for large projects |
| Unanswered question? | A project comment to #managers or #author with no later comment by somebody else, or an OSM comment by a person outside the project that nobody followed | Managers can't be recognized by name, so the rule only looks at who spoke last |
| Range for the whole project? | Exact 95% range for a sample without replacement | Correct for small projects, where a normal formula is not |
| Sample size? | 20, then 40. The same tasks for everybody | 0 of 20 leaves room for about 15% bad tasks. 0 of 40 for about 8% |
| Bing or Mapbox imagery? | Show Esri and say so | Both need a key |

## Structure

```text
app/project.js   reads and counts (simpler: the failed signs are gone)
app/steps.js     next steps, messages (new)
app/sample.js    random tasks and what the result means (new, also in the browser)
app/project.html list, project, check
app/feeds.js     a feed item when the next step changes
test/steps.test.js, test/sample.test.js
```
