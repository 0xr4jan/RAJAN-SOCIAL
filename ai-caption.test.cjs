// Tests the AI caption function and its part of the app. Run through: npm run test:ai
// The real Edge Function code runs against the local emulators. Cloudflare is simulated.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { generateKeyPairSync } = require('node:crypto');
const { JSDOM } = require('jsdom');
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST, dbHost = process.env.FIRESTORE_EMULATOR_HOST;
for (const host of [authHost, dbHost]) assert.match(host || '', /^127\.0\.0\.1:\d+$/);
const projectId = 'demo-rajan-social';
const documents = 'http://' + dbHost + '/v1/projects/' + projectId + '/databases/(default)/documents';
const picture = '/9j/2Q==';

const asked = [], logged = [], state = {};
const answer = (content, finish_reason = 'stop') => () => Response.json({ choices: [{ message: { content }, finish_reason }] });
const secrets = {
  CLOUDFLARE_ACCOUNT_ID: 'account', CLOUDFLARE_AI_TOKEN: 'secret-token',
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
    project_id: projectId, client_email: 'admin@example.test',
    private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }),
};
let handler;
const env = {
  Deno: { env: { get: (name) => secrets[name] }, serve: (fn) => { handler = fn; } },
  Date: class extends Date { static now() { return Date.now() + state.skew; } },
  console: { error: (...parts) => logged.push(parts.join(' ')) },
  fetch: async (url, options = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'owner', expires_in: 3600 });
    if (url.startsWith('https://api.cloudflare.com/')) {
      asked.push({ url, token: options.headers.Authorization, ...JSON.parse(options.body) });
      return state.ai();
    }
    const local = url.replace('https://identitytoolkit.googleapis.com/', 'http://' + authHost + '/identitytoolkit.googleapis.com/')
      .replace('https://firestore.googleapis.com/', 'http://' + dbHost + '/');
    if (!local.startsWith('http://127.0.0.1:')) throw Error('unexpected request to ' + url);
    return fetch(local, options);
  },
};
Function(...Object.keys(env), readFileSync('supabase/functions/ai-caption/index.ts', 'utf8'))(...Object.values(env));

const send = async (token, body) => {
  const response = await handler(new Request('https://mock.test/functions/v1/ai-caption', {
    method: 'POST', headers: { Origin: 'https://0xr4jan.github.io', ...(token && { Authorization: 'Bearer ' + token }) },
    body: typeof body === 'string' ? body : JSON.stringify({ kind: 'photo', language: 'hi', pictures: [picture], ...body }),
  }));
  return { status: response.status, ...(await response.json()) };
};
const post = async (action, body, admin) => (await fetch('http://' + authHost + '/identitytoolkit.googleapis.com/v1/' + (admin ? 'projects/' + projectId + '/' : '') + 'accounts:' + action + '?key=demo', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(admin && { Authorization: 'Bearer owner' }) }, body: JSON.stringify(body),
})).json();
const member = async (name, verified = true) => {
  const { idToken, localId } = await post('signUp', { email: name + '@ai.test', password: 'secret12', returnSecureToken: true });
  if (verified) await post('update', { localId, emailVerified: true }, true);
  return { localId, idToken, ask: (body) => send(idToken, body) };
};
const everyone = (count) => fetch(documents + '/aiCaptions/everyone', {
  method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: { day: { stringValue: new Date().toISOString().slice(0, 10) }, count: { integerValue: count } } }),
});
before(() => fetch('http://' + dbHost + '/emulator/v1/projects/' + projectId + '/databases/(default)/documents', { method: 'DELETE' }));
beforeEach(() => { asked.length = 0; logged.length = 0; Object.assign(state, { skew: 0, ai: answer('एक\nदो\nतीन') }); });

test('a member gets three captions, and Cloudflare gets the picture without who they are', async () => {
  const user = await member('one');
  assert.deepEqual(await user.ask({ hint: 'Goa trip' }), { status: 200, captions: ['एक', 'दो', 'तीन'], left: 9 });
  const [{ url, token, model, chat_template_kwargs, messages }] = asked;
  assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/account/ai/v1/chat/completions');
  assert.equal(token, 'Bearer secret-token');
  assert.equal(model, '@cf/google/gemma-4-26b-a4b-it');
  assert.equal(chat_template_kwargs.enable_thinking, false);
  assert.equal(messages[1].content[0].image_url.url, 'data:image/jpeg;base64,' + picture);
  assert.match(messages[1].content[1].text, /a photo.*Hindi[^]*"Goa trip"/);
  assert.doesNotMatch(JSON.stringify(asked), new RegExp(user.localId + '|ai\\.test'));
});
test('numbers, quotes and a cut-off line are removed, and NONE means no idea', async () => {
  const user = await member('lines');
  state.ai = answer('1. "Sea days"\n\n- Salt & sun\n* Half a cap', 'length');
  assert.deepEqual((await user.ask({ language: 'en', kind: 'short', pictures: [picture, picture, picture] })).captions, ['Sea days', 'Salt & sun']);
  assert.match(asked[0].messages[1].content[3].text, /a short video.*English/);
  state.ai = answer('NONE');
  assert.equal((await user.ask()).error, 'none');
});
test('strangers, unverified members and bad requests never reach the AI', async () => {
  const user = await member('strict');
  assert.equal((await send('', {})).status, 401);
  assert.equal((await send('forged.token.x', {})).status, 401);
  assert.equal((await (await member('new', false)).ask()).error, 'verify');
  for (const body of [{ pictures: [] }, { pictures: Array(4).fill(picture) }, { pictures: ['https://evil.example/x.jpg'] }, { pictures: ['iVBORw0KGgo='] },
    { language: 'fr' }, { language: 'constructor' }, { kind: 'other' }, { hint: 5 }, 'not json', 'null']) assert.equal((await user.ask(body)).error, 'input');
  assert.equal((await user.ask({ pictures: ['/9j/' + 'A'.repeat(900000)] })).status, 413);
  assert.equal(asked.length, 0);
});
test('ten a day per member, also when sent together, and ten more the next day', async () => {
  const user = await member('limit');
  let given = 0;
  for (let round = 0; round < 15 && given < 10; round++) {
    given += (await Promise.all([1, 2, 3].map(() => user.ask()))).filter((result) => result.captions).length;
  }
  assert.equal(given, 10);
  assert.equal(asked.length, 10);
  assert.equal((await user.ask()).error, 'limit');
  state.skew = 24 * 3600e3;
  assert.equal((await user.ask()).left, 9);
});
test('everyone together stops at the free amount', async () => {
  const user = await member('full');
  await everyone(300);
  assert.equal((await user.ask()).error, 'full');
  assert.equal(asked.length, 0);
  await everyone(0);
  state.ai = () => Response.json({ errors: [{ code: 4006 }] }, { status: 429 });
  assert.equal((await user.ask()).error, 'full');
});
test('a failed answer does not count, and the log holds no picture', async () => {
  const user = await member('broken');
  for (const ai of [() => { throw Error('offline'); }, () => new Response('down', { status: 500 }), answer(null)]) {
    state.ai = ai;
    assert.deepEqual(await user.ask(), { status: 502, error: 'ai' });
  }
  assert.equal(logged.length, 3);
  assert.doesNotMatch(logged.join(), /9j|secret/);
  state.ai = answer('a\nb\nc');
  assert.equal((await user.ask()).left, 9);
});
test('the app learns whether it is set up, and only the app may read it', async () => {
  const get = async (origin) => handler(new Request('https://mock.test/', { headers: { Origin: origin } }));
  assert.deepEqual(await (await get('https://0xr4jan.github.io')).json(), { ready: true });
  assert.equal((await get('https://0xr4jan.github.io')).headers.get('Access-Control-Allow-Origin'), 'https://0xr4jan.github.io');
  assert.equal((await get('https://evil.example')).headers.get('Access-Control-Allow-Origin'), null);
  const { CLOUDFLARE_AI_TOKEN } = secrets;
  delete secrets.CLOUDFLARE_AI_TOKEN;
  try { assert.deepEqual(await (await get('https://0xr4jan.github.io')).json(), { ready: false }); } finally { secrets.CLOUDFLARE_AI_TOKEN = CLOUDFLARE_AI_TOKEN; }
});

// The app's side. Pictures are made in a real browser only, so they are replaced here.
const app = ({ ready = true, agree = true, result = { captions: ['A', 'B', 'C'], left: 9 } } = {}) => {
  const { window } = new JSDOM('<input type="file" id="media"><textarea id="caption"></textarea><main></main>', { url: 'https://example.test/' });
  const { document } = window, sent = [], asks = [];
  const file = { name: 'a.jpg' };
  Object.defineProperty(document.getElementById('media'), 'files', { value: [file], configurable: true });
  const names = {
    document, window, Event: window.Event, localStorage: window.localStorage, RAJAN_STORAGE_ORIGIN: 'https://storage.test', console: { warn() {} },
    auth: { currentUser: { uid: 'a', getIdToken: async () => 'token' } }, confirm: (text) => { asks.push(text); return agree; },
    fetch: async (url, options) => { if (options.method !== 'POST') return Response.json({ ready }); sent.push(JSON.parse(options.body)); return Response.json(result); },
  };
  const api = Function(...Object.keys(names), readFileSync('public/js/ai-caption.js', 'utf8') +
    '\nrajanAiPictures = async () => ["/9j/"]; return { rajanAiCaption, askRajanAi };')(...Object.values(names));
  document.querySelector('main').innerHTML = api.rajanAiCaption('photo');
  const box = document.querySelector('.ai-caption'), input = document.getElementById('caption');
  return { document, box, input, sent, asks, ideas: () => [...box.querySelectorAll('.ai-ideas button')], status: () => box.querySelector('p').textContent,
    choose: async () => { document.getElementById('media').dispatchEvent(new window.Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 20)); },
    ask: () => api.askRajanAi(box.querySelector('.ai-ask button'), 'hi') };
};
test('the buttons show only after a photo is chosen and the service is set up', async () => {
  const on = app(), off = app({ ready: false });
  assert.equal(on.box.hidden, true);
  await on.choose(); await off.choose();
  assert.equal(on.box.hidden, false);
  assert.equal(off.box.hidden, true);
  assert.equal(on.sent.length, 0);
});
test('nothing is sent without a yes, and the question comes once', async () => {
  const no = app({ agree: false }), yes = app();
  await no.ask();
  assert.equal(no.sent.length, 0);
  await yes.ask(); await yes.ask();
  assert.equal(yes.asks.length, 1);
  assert.match(yes.asks[0], /Cloudflare/);
  assert.equal(yes.sent.length, 2);
});
test('a tapped idea fills the caption, and the member\'s own words stay', async () => {
  const page = app();
  page.input.value = 'my words';
  await page.ask();
  assert.equal(page.input.value, 'my words');
  page.ideas()[1].click();
  assert.equal(page.input.value, 'B');
  await page.ask();
  assert.equal(page.sent[1].hint, 'my words');
  page.ideas()[3].click();
  assert.equal(page.input.value, 'my words');
});
test('limits and failures are explained', async () => {
  const page = app({ result: { error: 'limit' } });
  await page.ask();
  assert.match(page.status(), /10 sujhaav/);
  const other = app({ result: { error: 'ai' } });
  await other.ask();
  assert.match(other.status(), /Apna caption/);
});
