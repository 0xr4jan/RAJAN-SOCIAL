// Tests the live video function. Run through: npm run test:live
// The real Edge Function code runs against the local emulators. LiveKit is simulated.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { generateKeyPairSync, createHmac } = require('node:crypto');
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST, dbHost = process.env.FIRESTORE_EMULATOR_HOST;
for (const host of [authHost, dbHost]) assert.match(host || '', /^127\.0\.0\.1:\d+$/);
const projectId = 'demo-rajan-social';
const documents = 'http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents';

const logged = [], state = {}, rooms = new Map();
const secrets = {
  LIVEKIT_URL: 'wss://demo.livekit.cloud', LIVEKIT_API_KEY: 'key', LIVEKIT_API_SECRET: 'live-secret',
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
    project_id: projectId, client_email: 'admin@example.test',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }),
};
const claims = (token) => {
  const [head, body, signature] = token.split('.');
  assert.equal(createHmac('sha256', 'live-secret').update(head + '.' + body).digest('base64url'), signature);
  return JSON.parse(Buffer.from(body, 'base64url'));
};
function liveKit(url, options) {
  const method = url.replace('https://demo.livekit.cloud/twirp/livekit.RoomService/', ''), body = JSON.parse(options.body);
  assert.equal(claims(options.headers.Authorization.slice(7)).iss, 'key');
  if (state.refuse) return Response.json({ code: 'resource_exhausted' }, { status: 429 });
  const missing = Response.json({ code: 'not_found' }, { status: 404 });
  if (method === 'CreateRoom') { rooms.set(body.name, { ...body, people: new Set() }); return Response.json({}); }
  const room = rooms.get(body.room);
  if (!room) return missing;
  if (method === 'DeleteRoom') { rooms.delete(body.room); return Response.json({}); }
  if (!room.people.has(body.identity)) return missing;
  if (method === 'RemoveParticipant') room.people.delete(body.identity);
  return Response.json({ identity: body.identity });
}
let handler;
const env = {
  Deno: { env: { get: (name) => secrets[name] }, serve: (fn) => { handler = fn; } },
  Date: class extends Date { static now() { return Date.now() + state.skew; } },
  console: { error: (...parts) => logged.push(parts.join(' ')) },
  fetch: async (url, options = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'owner', expires_in: 3600 });
    if (url.startsWith('https://demo.livekit.cloud/')) return liveKit(url, options);
    const local = url.replace('https://identitytoolkit.googleapis.com/', 'http://' + authHost + '/identitytoolkit.googleapis.com/')
      .replace('https://firestore.googleapis.com/', 'http://' + dbHost + '/');
    if (!local.startsWith('http://127.0.0.1:')) throw Error('unexpected request to ' + url);
    return fetch(local, options);
  },
};
Function(...Object.keys(env), readFileSync('supabase/functions/live/index.ts', 'utf8'))(...Object.values(env));


const send = async (token, body) => {
  const response = await handler(new Request('https://mock.test/functions/v1/live', {
    method: 'POST', headers: { Origin: 'https://0xr4jan.github.io', ...(token && { Authorization: 'Bearer ' + token }) }, body: JSON.stringify(body),
  }));
  return { status: response.status, ...(await response.json()) };
};
const post = async (action, body, admin) => (await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/' + (admin ? 'projects/' + projectId + '/' : '') + 'accounts:' + action + '?key=demo', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(admin && { Authorization: 'Bearer owner' }) }, body: JSON.stringify(body),
})).json();
const save = (path, fields) => fetch(documents + '/' + path, {
  method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, { stringValue: value }])) }),
});
const saved = async (path) => (await fetch(documents + '/' + path, { headers: { Authorization: 'Bearer owner' } })).json();
const member = async (name, { verified = true, username = name } = {}) => {
  const { idToken, localId: uid } = await post('signUp', { email: name + '@live.test', password: 'secret12', returnSecureToken: true });
  if (verified) await post('update', { localId: uid, emailVerified: true }, true);
  await save('users/' + uid, username ? { username } : { uid });
  return { uid, ask: (action, body) => send(idToken, { action, ...body }) };
};
// A live whose host has connected.
const goLive = async (host, title) => {
  const live = await host.ask('start', { title });
  assert.equal(live.status, 200, JSON.stringify([live, logged]));
  rooms.get(live.live).people.add(host.uid);
  return live;
};
const report = (who, live, reason) => save('reports/' + who.uid + '~lives~' + live, { reporterId: who.uid, path: 'lives/' + live, reason });
before(() => fetch('http://' + dbHost + '/emulator/v1/projects/' + projectId + '/databases/(default)/documents', { method: 'DELETE' }));
beforeEach(async () => {
  logged.length = 0;
  rooms.clear();
  Object.assign(state, { skew: 0, refuse: false });
  for (const { name } of (await saved('lives')).documents || []) await fetch('http://' + dbHost + '/v1/' + name, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
});

test('a member goes live, and a viewer may watch and comment but not send video', async () => {
  const [host, viewer] = [await member('host1'), await member('viewer1')];
  const live = await goLive(host, ' Hello ');
  const { fields } = await saved('lives/' + live.live);
  assert.deepEqual([fields.userId.stringValue, fields.username.stringValue, fields.title.stringValue], [host.uid, 'host1', 'Hello']);
  assert.equal(rooms.get(live.live).max_participants, 31);
  const own = claims(live.token);
  assert.deepEqual([own.sub, own.video.canPublish, own.video.canPublishSources], [host.uid, true, ['camera', 'microphone']]);
  const answer = await viewer.ask('join', { live: live.live });
  assert.deepEqual([answer.host, answer.title], [host.uid, 'Hello']);
  const theirs = claims(answer.token);
  assert.deepEqual([theirs.sub, theirs.name, theirs.video.room, theirs.video.canPublish, theirs.video.roomAdmin], [viewer.uid, 'viewer1', live.live, false, undefined]);
  assert.equal((await viewer.ask('stop', { live: live.live })).error, 'moderator');
  assert.equal((await host.ask('stop', { live: live.live })).ended, true);
  assert.equal(rooms.size, 0);
  assert.equal((await viewer.ask('join', { live: live.live })).error, 'ended');
});
test('strangers, unverified members, members without a name and bad requests get nothing', async () => {
  const user = await member('strict1');
  assert.equal((await send('', { action: 'start' })).status, 401);
  assert.equal((await send('forged.token.x', { action: 'start' })).status, 401);
  assert.equal((await (await member('unverified1', { verified: false })).ask('start')).error, 'verify');
  assert.equal((await (await member('nameless1', { username: '' })).ask('start')).error, 'username');
  for (const [action, body] of [['start', { title: 5 }], ['start', { title: 'x'.repeat(81) }], ['constructor'], ['join', { live: '../users/x' }], ['stop', {}]])
    assert.equal((await user.ask(action, body)).status, 400, action);
  assert.equal(rooms.size, 0);
});
test('two lives a day, three at once, and a new live ends the earlier one of the same member', async () => {
  const people = await Promise.all(['a2', 'b2', 'c2', 'd2'].map((name) => member('many' + name)));
  const first = await goLive(people[0]);
  await goLive(people[0]);
  assert.equal(rooms.has(first.live), false);
  assert.equal((await people[0].ask('start')).error, 'limit');
  await goLive(people[1]);
  await goLive(people[2]);
  assert.equal((await people[3].ask('start')).error, 'busy');
  // After the time limit the places are free again, also when nobody ended them.
  state.skew = 21 * 60_000;
  await goLive(people[3]);
  assert.equal(rooms.size, 1);
});
test('blocked and removed members cannot watch, a moderator can', async () => {
  const [host, blocked, blocker, guest] = await Promise.all(['host3', 'blocked3', 'blocker3', 'guest3'].map((name) => member(name)));
  const { live } = await goLive(host);
  await save('blocks/' + host.uid + '_' + blocked.uid, { ownerId: host.uid });
  await save('blocks/' + blocker.uid + '_' + host.uid, { ownerId: blocker.uid });
  assert.equal((await blocked.ask('join', { live })).error, 'closed');
  assert.equal((await blocker.ask('join', { live })).error, 'closed');
  assert.equal((await guest.ask('join', { live })).status, 200);
  rooms.get(live).people.add(guest.uid);
  assert.equal((await guest.ask('remove', { live, member: blocked.uid })).status, 403);
  assert.equal((await host.ask('remove', { live, member: guest.uid })).removed, true);
  assert.equal(rooms.get(live).people.has(guest.uid), false);
  assert.equal((await guest.ask('join', { live })).error, 'closed');
  await save('moderators/' + guest.uid, { username: 'guest3' });
  assert.equal((await guest.ask('join', { live })).status, 200);
});
test('one report about a child or three others stop a live, without a saved report nothing happens', async () => {
  const [host, one, two, three] = await Promise.all(['host4', 'one4', 'two4', 'three4'].map((name) => member(name)));
  const first = (await goLive(host)).live;
  assert.equal((await one.ask('reported', { live: first })).status, 403);
  for (const [who, ended] of [[one, false], [two, false], [three, true]]) {
    await report(who, first, 'spam');
    assert.equal((await who.ask('reported', { live: first })).ended, ended);
  }
  assert.equal(rooms.size, 0);
  assert.equal((await host.ask('start')).error, 'paused');
  state.skew = 61 * 60_000;
  // Only the pause has ended: the token of the emulator does not look at the clock.
  const other = await member('other4');
  const second = (await goLive(other)).live;
  await report(one, second, 'child');
  assert.equal((await one.ask('reported', { live: second })).ended, true);
});
test('a moderator stops a live for 7 days, also after it has ended', async () => {
  const [host, late, mod] = await Promise.all(['host5', 'late5', 'mod5'].map((name) => member(name)));
  await save('moderators/' + mod.uid, { username: 'mod5' });
  const { live } = await goLive(host);
  assert.equal((await mod.ask('stop', { live })).ended, true);
  assert.equal(rooms.size, 0);
  state.skew = 6 * 24 * 3_600_000;
  assert.equal((await host.ask('start')).error, 'paused');
  state.skew = 0;
  const old = (await goLive(late)).live;
  await late.ask('stop', { live: old });
  await goLive(late);
  assert.equal((await mod.ask('stop', { live: old, host: late.uid })).ended, true);
  assert.equal(rooms.size, 0);
  assert.equal((await late.ask('start')).error, 'paused');
});
test('a live whose phone is gone is cleared up, but not in its first seconds', async () => {
  const [host, viewer] = [await member('host6'), await member('viewer6')];
  const { live } = await goLive(host);
  rooms.get(live).people.clear();
  assert.equal((await viewer.ask('look', { live })).error, 'ended');
  assert.equal(rooms.has(live), true);
  state.skew = 40_000;
  assert.equal((await viewer.ask('look', { live })).error, 'ended');
  assert.equal(rooms.has(live), false);
  assert.ok((await saved('lives/' + live)).error);
});
test('used up free minutes are explained, and secrets stay out of every answer', async () => {
  const host = await member('host7');
  state.refuse = true;
  const answer = await host.ask('start');
  assert.deepEqual(answer, { status: 429, error: 'full' });
  state.refuse = false;
  assert.doesNotMatch(JSON.stringify(await goLive(host)), /live-secret/);
  const key = secrets.LIVEKIT_API_KEY;
  secrets.LIVEKIT_API_KEY = '';
  assert.equal((await host.ask('start')).error, 'setup');
  const ready = await handler(new Request('https://mock.test/functions/v1/live'));
  assert.deepEqual(await ready.json(), { ready: false });
  secrets.LIVEKIT_API_KEY = key;
});
