# OSM comment alerts

**Look first, no setup: [adiatmad.github.io/osm-comment-alerts](https://adiatmad.github.io/osm-comment-alerts/)**

Type your project's hashtag to see recent comments on its changesets in all countries. The country list then shows only the countries where that hashtag has comments. Narrow it down further to comments that may still need a reply, or to mappers who joined in the last 30 days. You can share a search as a link:

- [Comments with #hotosm, all countries](https://adiatmad.github.io/osm-comment-alerts/?tag=hotosm)
- [All comments in Indonesia](https://adiatmad.github.io/osm-comment-alerts/?country=ID)
- [New mappers in Indonesia](https://adiatmad.github.io/osm-comment-alerts/?country=ID&show=new)

To hear about new comments without looking, use the script below.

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

**The page** is made by [`app/build.js`](app/build.js), which GitHub runs every hour ([`app.yml`](.github/workflows/app.yml)). It uses the same reading code as the script, keeps 14 days of comments, and needs no server or database. It leaves out comments by bots. The country comes from the middle of the changeset, so near a border it can be wrong, and a changeset wider than 5 degrees gets none. Comments that OSM hides within about a day disappear here too.

GitHub stops hourly runs after 60 days without a change to the repository, and emails the owner first. To switch them on again: **Actions → Update the page → Enable workflow**.

To test a change on your computer: `node --test test/*.test.js` (Node 22, nothing to install).

## Licence and credits

[GPL-3.0](LICENSE). Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Map: [Leaflet](https://leafletjs.com) (BSD-2-Clause). Countries: [country-coder](https://github.com/rapideditor/country-coder) (ISC). Built with AI assistance.

Two other sites shaped the page. Pascal Neis's [changeset discussions](https://resultmaps.neis-one.org/osm-discussions) showed that a country filter matters more than a hashtag. It also goes back 90 days. Anjar Akrimullah's [24statsindonesia](https://github.com/anjarakrim/24statsindonesia) marks new mappers and skips very wide changesets. Use it for daily OSM statistics about Indonesia. No code was copied from either.

This is not an official tool of OpenStreetMap or the Humanitarian OpenStreetMap Team.
