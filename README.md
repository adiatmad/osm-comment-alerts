# OSM comment alerts

**Look first, no setup: [adiatmad.github.io/osm-comment-alerts](https://adiatmad.github.io/osm-comment-alerts/)**

There are two pages.

**[Comments](https://adiatmad.github.io/osm-comment-alerts/)** finds recent comments on OSM changesets. Type your project's hashtag to search all countries. The country list then shows only the countries where that hashtag has comments. Choose 7, 14 or 30 days, and narrow it down to comments that may still need a reply, or to mappers who joined in the last 30 days. You can share a search as a link:

- [Comments with #hotosm, all countries](https://adiatmad.github.io/osm-comment-alerts/?tag=hotosm)
- [All comments in Indonesia](https://adiatmad.github.io/osm-comment-alerts/?country=ID)
- [New mappers in Indonesia](https://adiatmad.github.io/osm-comment-alerts/?country=ID&show=new)

**[Projects](https://adiatmad.github.io/osm-comment-alerts/project.html)** is for people who manage HOT Tasking Manager projects. It suggests one next step for each project and says why. The project that needs somebody first is on top. Each project page also has:

- a message you can copy, for example to ask for validators
- comments that nobody has answered
- a random sample to check on the page, with the project's imagery and what is drawn in OSM. The page then says how many tasks in the whole project could have a problem
- what mappers need to learn, in validators' own words

Your answers stay in your browser. You can copy the result for a partner.

## Find your project

Type its number, its name, your organisation or a country. Every published project of the HOT Tasking Manager is here, and new ones usually appear within a few hours. Nobody has to add anything.

Select **Add to my list** to keep the projects you manage. The list stays in your browser, without an account. **Copy a link to my list** gives you an address that works on another device or for a colleague.

For most projects the page reads the main numbers: the state of each task, who worked when, and the questions on the project page. A project in [`projects.txt`](projects.txt) is read in full: also what validators wrote in each task, and every OSM comment since it began. Archived projects are only here if they are in that file. To add one, put its number on a new line and select **Commit changes**. Keep the file short, because each task costs the Tasking Manager a request.

## How the next step is chosen

| Suggestion | When |
|---|---|
| Restart the project or stop it, validate it or archive it | Nobody has worked for 30 days, and tasks still wait for validation or at least 5% are unfinished |
| Get more validators | At least 3 tasks have waited more than 14 days, or clearing 20 or more waiting tasks would take longer than 14 days at the present pace. One busy day is not enough for this |
| Answer open comments | The last word is a project comment to #managers or #author, or an OSM comment by somebody who never worked in the project. Only the last 180 days count |
| Brief your mappers | Validators wrote about the same kind of problem at least 5 times in 30 days |
| Check a sample | All tasks are validated, or the project is archived |
| Keep going | None of these |

If several apply, the page shows the first one in this order, and the others under "Also". In a finished project, open comments come before the sample. The limits are at the top of [`app/steps.js`](app/steps.js).

They are a starting point, not HOT policy. If they don't fit how your projects work, please open an issue.

**The page never says that a project is good.** It has no scores, and its suggestions name nobody.

### Why a random sample

Until 23 December 2026 there was a list of suspicious tasks here, based on uploads, checking time and rejections. We compared 10 tasks from that list with 10 random ones, without knowing which was which. The list had no task with a visible problem, the random tasks had two. So the list is gone. In 857 tasks from four projects, fast mapping, missing uploads and new mappers did not predict a rejection either.

The sample has 20 tasks, or 40 if you want to know more. If none of 20 has a problem, about 15% of the tasks in a project could still have one. With 40 it is about 8%. The page works out the exact range for the size of your project (95%, both sides).

The page can't show Bing, Mapbox and other imagery that needs a key. It then shows Esri imagery and says so.

## Alerts

- **RSS:** each country, hashtag and project has a feed. Choose one on the page and copy its address into a feed reader. The project feed also says when the next step changes. Country and hashtag feeds hold the last 30 days, 50 entries at most.
- **Google Chat:** use the script below.

## The alert script

Get a Google Chat message when somebody comments on an OpenStreetMap changeset that carries your project's hashtag.

Mappers often ask questions or report problems in changeset comments. The mapper gets an email. The project team doesn't. This script tells the team, so nobody waits for an answer.

It's free, runs in your own Google account, and needs no server.

![Tests](https://github.com/adiatmad/osm-comment-alerts/actions/workflows/tests.yml/badge.svg)

## What you get

```
OSM changeset comments: 1 new

Changeset by new_mapper
local_mapper: This road is a river. Can you check it again?
new_mapper: Thank you, I will fix it today.
https://www.openstreetmap.org/changeset/123456789
```

- One message per check, and none when there is nothing new.
- Comments from the whole world, or only from areas you choose.
- Forum posts that use your words, for example `HOT`. You can switch this off.

## Set it up (about 10 minutes)

You need a Google Chat space where you may add webhooks. Personal Google accounts usually can't do this.

1. **Get the chat address.** In Google Chat, open the space, select its name, then **Apps & integrations → Webhooks**. Add one and copy its address. Keep it secret: anyone who has it can post in your space.
2. **Create the script.** Go to [script.new](https://script.new). Delete what is there and paste all of [`Code.gs`](Code.gs).
3. **Choose your hashtag.** At the top of the code, change `hotosm` to your own hashtag, without `#`. Save.
4. **Add two properties.** Select **Project Settings** (the gear), then **Add script property**:

   | Property | Value |
   |---|---|
   | `CHAT_WEBHOOK_URL` | The address from step 1 |
   | `CONTACT` | Your email or OSM user name. OSM asks scripts to say who runs them |

5. **Try it.** Back in the editor, choose `preview` and select **Run**. Google asks for permission the first time. The log shows what the last 1,000 OSM comments would have sent you. Nothing is sent.
6. **Start it.** Choose `setup` and select **Run**. A test message appears in your space, and the script then checks every hour.

## Change it

All settings are at the top of `Code.gs`.

| Setting | Example | Meaning |
|---|---|---|
| `HASHTAGS` | `['hotosm', 'myproject']` | `hotosm` also finds `hotosm-project-123` |
| `AREAS` | `[[95, -11, 141, 6]]` | Only this box: west, south, east, north. `[]` means the whole world |
| `FORUM_WORDS` | `['HOT']` | Words in capitals must match exactly. `[]` switches the forum off |

If you switch the forum on later, run `setup` again.

**To stop:** in the editor, select **Triggers** (the clock) and delete the trigger.

## Good to know

- **Quiet is normal.** Few changeset comments are about any one project. Run `preview` first to see whether it's worth it for you.
- **Areas are boxes, not borders.** Changesets just outside a country can pass too.
- **When something breaks, you hear about it.** Google emails you when a run fails. An empty answer from OSM counts as a failure.
- **After a stop,** it catches up on about the last 1,000 comments worldwide, roughly one to two days. The forum only covers the last 50 posts, about two hours.
- **Comments are public, but people are not targets.** Use this to answer mappers, not to track them. Be careful in places where being known as a mapper can put someone at risk.

## How it works

Each hour it reads OSM's own [list of new comments](https://www.openstreetmap.org/history/comments), asks the OSM API which changesets they belong to, and keeps those with your hashtag. It remembers only the number of the last comment it read. It moves on only after the message was delivered.

**The page** is made by [`app/build.js`](app/build.js), which GitHub should run every hour ([`app.yml`](.github/workflows/app.yml)). In practice GitHub skips runs, and gaps of a few hours are normal. The page shows how old it is. It uses the same reading code as the script, keeps 30 days of comments, and needs no server or database. It leaves out comments by bots. The country comes from the middle of the changeset, so near a border it can be wrong, and a changeset wider than 5 degrees gets none. Comments that OSM hides within about a day disappear here too.

OSM's list only goes back about two days. If the runs pause for longer, the page looks up the missing changeset numbers in [Pascal Neis's list](https://resultmaps.neis-one.org/osm-discussions) of the last 7 days and reads their comments from OSM. The page says from when on its comments are complete. To read the last 7 days again: **Actions → Update the page → Run workflow**, and tick the box.

**The projects:** [`app/all.js`](app/all.js) reads the list of published projects at each run, and then only the few that changed. [`app/project.js`](app/project.js) reads a project from `projects.txt` in full: the history of every task from the Tasking Manager. It then asks OSM for the uploads of the people who worked there, around the times they did. After that it only asks for what is new. GitHub does this because the Tasking Manager doesn't let other websites read its data. The rules for the next step are in [`app/steps.js`](app/steps.js), the sample is in [`app/sample.js`](app/sample.js). During a check, your browser loads the imagery and the current OSM data of one task directly.

GitHub stops scheduled runs after 60 days without a change to the repository, and emails the owner first. To switch them on again: **Actions → Update the page → Enable workflow**.

To test a change on your computer: `node --test test/*.test.js` (Node 22, nothing to install).

## Licence and credits

[GPL-3.0](LICENSE). Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Map: [Leaflet](https://leafletjs.com) (BSD-2-Clause). Countries: [country-coder](https://github.com/rapideditor/country-coder) (ISC). Built with AI assistance.

Two other sites shaped the page. Pascal Neis's [changeset discussions](https://resultmaps.neis-one.org/osm-discussions) showed that a country filter matters more than a hashtag. It also goes back 90 days. Anjar Akrimullah's [24statsindonesia](https://github.com/anjarakrim/24statsindonesia) marks new mappers and skips very wide changesets. Use it for daily OSM statistics about Indonesia. No code was copied from either.

This is not an official tool of OpenStreetMap or the Humanitarian OpenStreetMap Team.
