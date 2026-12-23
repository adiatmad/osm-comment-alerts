// Runs Code.gs outside Google, with a stand-in for each Google service. Start: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');

const comment = (id, changeset, text, author = 'mapper_one') => `<item>
  <title>New comment on changeset #${changeset} by ${author}</title>
  <link>https://www.openstreetmap.org/changeset/${changeset}#c${id}</link>
  <guid>https://www.openstreetmap.org/changeset/${changeset}#c${id}</guid>
  <description>
    <![CDATA[
<h2>New comment on changeset #${changeset} by ${author}</h2>
<div class="changeset-comment" style="margin-top: 5px">
  <div class="changeset-comment-description">Updated 1 minute ago by ${author}</div>
  <div class="changeset-comment-text">${text}</div>
</div>
]]>
  </description>
  <dc:creator>${author}</dc:creator>
</item>`;

const post = (id, title, body) => `<item>
  <title>${title}</title>
  <dc:creator><![CDATA[@writer Writer]]></dc:creator>
  <description><![CDATA[ ${body} ]]></description>
  <link>https://community.openstreetmap.org/t/topic/1#post_${id}</link>
  <guid isPermaLink="false">community.openstreetmap.org-post-${id}</guid>
</item>`;

const HOT = { comment: 'Buildings #hotosm-project-1 #osm', hashtags: '#hotosm-project-1;#osm' };

function start({ comments = [comment(100, 1, 'old')], long, posts = [post(500, 'Old', '<p>old</p>')], changesets = {}, chatStatus = 200, props = {} } = {}) {
  const world = {
    sent: [], urls: [], triggers: [], comments, posts, long, chatStatus,
    props: { CHAT_WEBHOOK_URL: 'https://chat.example/secret', CONTACT: 'me', LAST_COMMENT: '100', LAST_POST: '500', ...props },
  };
  const answer = (status, text) => ({ getResponseCode: () => status, getContentText: () => text });
  const context = vm.createContext({
    console: { log() {}, warn() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => world.props[k] ?? null,
      setProperty: (k, v) => { world.props[k] = v; },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () => world.triggers.slice(),
      deleteTrigger: t => { world.triggers.splice(world.triggers.indexOf(t), 1); },
      newTrigger: name => ({ timeBased: () => ({ everyHours: () => ({ create: () => world.triggers.push({ getHandlerFunction: () => name }) }) }) }),
    },
    UrlFetchApp: { fetch(url, options) {
      world.urls.push(url);
      if (url.includes('chat.example')) {
        if (world.chatStatus === 200) world.sent.push(JSON.parse(options.payload).text);
        return answer(world.chatStatus, '');
      }
      if (url.includes('posts.rss')) return answer(200, '<rss>' + world.posts.join(''));
      if (url.includes('comments/feed')) return answer(200, '<rss>' + (url.endsWith('=1000') && world.long || world.comments).join(''));
      const ids = url.split('changesets=')[1].split(',').map(Number);
      assert.ok(ids.length <= 100);
      return answer(200, JSON.stringify({ changesets: ids.map(id => ({ id, user: 'owner', ...changesets[id] })) }));
    } },
  });
  vm.runInContext(CODE + '\n;this.SETTINGS = SETTINGS;', context);
  return Object.assign(world, { app: context });
}

test('sends one message with every new comment of a matching changeset', () => {
  const w = start({
    comments: [comment(103, 7, 'Second'), comment(102, 8, 'Other'), comment(101, 7, 'First, d&#39;accord &amp; ok'), comment(100, 7, 'old')],
    changesets: { 7: { tags: HOT }, 8: { tags: { comment: 'survey' } } },
  });
  w.app.checkNow();
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0], /1 new[\s\S]*Changeset by owner[\s\S]*First, d'accord & ok\nmapper_one: Second\nhttps:\/\/www\.openstreetmap\.org\/changeset\/7$/);
  assert.doesNotMatch(w.sent[0], /old|Other/);
  assert.equal(w.props.LAST_COMMENT, '103');
  w.app.checkNow();
  assert.equal(w.sent.length, 1, 'no repeat');
});

test('a failed delivery is repeated on the next run and does not leak the address', () => {
  const w = start({ comments: [comment(101, 7, 'Hello'), comment(100, 1, 'old')], changesets: { 7: { tags: HOT } }, chatStatus: 500 });
  assert.throws(() => w.app.checkNow(), e => /error 500/.test(e.message) && !/secret/.test(e.message));
  assert.equal(w.props.LAST_COMMENT, '100');
  w.chatStatus = 200;
  w.app.checkNow();
  assert.equal(w.sent.length, 1);
});

test('an empty or wrong answer is an error, and the other source still runs', () => {
  const w = start({ comments: [], posts: [post(501, 'A HOT project', '<p>x</p>'), post(500, 'Old', '')] });
  assert.throws(() => w.app.checkNow(), /No entries found/);
  assert.equal(w.sent.length, 1);
});

test('a comment cannot notify everyone or hide a link', () => {
  const w = start({ comments: [comment(101, 7, '&lt;users/all&gt; &lt;https://bad.example|Click&gt;'), comment(100, 1, 'old')], changesets: { 7: { tags: HOT } } });
  w.app.checkNow();
  assert.doesNotMatch(w.sent[0], /[<>]/);
  assert.match(w.sent[0], /‹users\/all›/);
});

test('reads further back after a gap', () => {
  const w = start({
    comments: [comment(300, 9, 'late')],
    long: [comment(300, 9, 'late'), comment(150, 7, 'missed'), comment(100, 1, 'old')],
    changesets: { 7: { tags: HOT } },
  });
  w.app.checkNow();
  assert.match(w.sent[0], /missed/);
});

test('asks for at most 100 changesets at a time', () => {
  const w = start({ comments: Array.from({ length: 250 }, (_, i) => comment(350 - i, 1000 + i, 'x')) });
  w.app.checkNow();
  assert.equal(w.urls.filter(u => u.includes('changesets.json')).length, 3);
});

test('hashtags', () => {
  const { app } = start();
  const has = (comment, hashtags) => app.hasHashtag({ comment, hashtags });
  assert.ok(has('Roads #HOTOSM-project-5'));
  assert.ok(has('', 'hotosm;disaster'));
  assert.ok(has('#hotosm_x'));
  assert.ok(!has('#hotosmm'));
  assert.ok(!has('hotosm without a hash'));
  assert.ok(!has(undefined, undefined));
  const tags = comment => Array.from(app.hashtagsOf({ comment }));
  assert.deepEqual(tags('Reverts #193628369, see #osmus-tasks"-953 #ဗမာ'), ['osmus-tasks-953', 'ဗမာ']);
});

test('areas, also across the 180° line', () => {
  const { app } = start();
  const at = (lon, lat) => app.inAreas({ min_lon: lon, max_lon: lon, min_lat: lat, max_lat: lat });
  assert.ok(at(-60, -10), 'no areas = the whole world');
  app.SETTINGS.AREAS = [[170, -25, -170, -10]];
  assert.ok(at(178, -18) && at(-175, -21));
  assert.ok(!at(110, -7));
  assert.ok(app.inAreas({}), 'no location = keep');
});

test('forum words: capitals count, parts of words and quotes do not', () => {
  const w = start({ posts: [
    post(506, 'Ask', '<aside class="quote no-group" data-post="1"><blockquote><p>HOT</p></blockquote></aside><p>I agree</p>'),
    post(505, 'Hotel and HOTEL', '<p>photo</p>'),
    post(504, 'Baths', '<p>bath:type=hot_spring and hot soup</p>'),
    post(503, 'Question', '<p>Mapped for a <b>HOT</b> activation</p>'),
    post(500, 'Old', ''),
  ] });
  w.app.checkNow();
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0], /1 new[\s\S]*Question/);
  assert.equal(w.props.LAST_POST, '506');
});

test('setup sends a test, saves the position and keeps one trigger', () => {
  const w = start({ comments: [comment(120, 1, 'x')], posts: [post(520, 'x', 'x')], props: { LAST_COMMENT: null, LAST_POST: null } });
  assert.throws(() => w.app.checkNow(), /Run setup\(\) first/);
  w.app.setup();
  w.app.setup();
  assert.equal(w.triggers.length, 1);
  assert.equal(w.props.LAST_COMMENT, '120');
  assert.equal(w.props.LAST_POST, '520');
});

test('preview sends nothing and saves nothing', () => {
  const w = start({ comments: [comment(101, 7, 'x')], changesets: { 7: { tags: HOT } } });
  w.app.preview();
  assert.equal(w.sent.length, 0);
  assert.equal(w.props.LAST_COMMENT, '100');
});
