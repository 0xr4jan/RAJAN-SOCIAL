// Tests the email code function. Run through: npm run test:otp
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const emailOtpService = require('./email-otp-service.cjs');
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST, dbHost = process.env.FIRESTORE_EMULATOR_HOST;
for (const host of [authHost, dbHost]) assert.match(host || '', /^127\.0\.0\.1:\d+$/);
const projectId = 'demo-rajan-social';
const accounts = 'http://' + authHost + '/identitytoolkit.googleapis.com/v1/accounts:';
const service = emailOtpService({ projectId, authHost, dbHost });
const { mails, state } = service;
const post = async (action, body) => (await fetch(accounts + action + '?key=demo', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})).json();
const signUp = async (name) => {
  const { idToken, localId } = await post('signUp', { email: name + '@example.test', password: 'secret12', returnSecureToken: true });
  const verified = async () => (await post('lookup', { idToken })).users[0].emailVerified === true;
  const ask = async (body) => {
    const response = await service.call(idToken, body);
    return { status: response.status, ...(await response.json()) };
  };
  return { idToken, localId, verified, ask, start: () => ask({ action: 'start' }), resend: () => ask({ action: 'resend' }), verify: (code) => ask({ action: 'verify', code }) };
};
const wrongFor = (code) => (code === '111111' ? '222222' : '111111');
before(() => fetch('http://' + dbHost + '/emulator/v1/projects/' + projectId + '/databases/(default)/documents', { method: 'DELETE' }));

test('the emailed code verifies exactly this address, once', async () => {
  const user = await signUp('one');
  assert.deepEqual(await user.start(), { status: 200, sent: true, wait: 60 });
  assert.equal(mails.at(-1).to, 'one@example.test');
  const { code } = mails.at(-1);
  assert.equal((await user.verify(wrongFor(code))).error, 'wrong');
  assert.equal(await user.verified(), false);
  assert.deepEqual(await user.verify(code), { status: 200, verified: true });
  assert.equal(await user.verified(), true);
  assert.deepEqual(await user.start(), { status: 200, verified: true });
});
test('reopening the app keeps the code that is already in the inbox', async () => {
  const user = await signUp('reopen');
  await user.start();
  const count = mails.length;
  assert.equal((await user.start()).sent, false);
  assert.equal(mails.length, count);
  assert.equal((await user.resend()).error, 'wait');
  assert.equal((await user.verify(mails.at(-1).code)).verified, true);
});
test('five wrong guesses lock the code, also when sent together', async () => {
  const user = await signUp('guess');
  await user.start();
  const { code } = mails.at(-1);
  const results = await Promise.all(Array.from({ length: 12 }, () => user.verify(wrongFor(code))));
  assert.ok(results.filter((r) => ['wrong', 'locked'].includes(r.error)).length <= 5);
  let last;
  for (let i = 0; i < 6; i++) last = await user.verify(wrongFor(code));
  assert.equal(last.error, 'locked');
  assert.equal((await user.verify(code)).error, 'locked');
  assert.equal(await user.verified(), false);
});
test('codes expire, a new one replaces the old one, and sends are limited per day', async () => {
  const user = await signUp('slow');
  await user.start();
  const first = mails.at(-1).code;
  try {
    state.skew = 11 * 60e3;
    assert.equal((await user.verify(first)).error, 'expired');
    for (let i = 0; i < 4; i++) {
      assert.equal((await user.resend()).sent, true);
      state.skew += 61e3;
    }
    if (mails.at(-1).code !== first) assert.equal((await user.verify(first)).error, 'wrong');
    assert.equal((await user.resend()).error, 'limit');
    state.skew = 25 * 3600e3;
    assert.equal((await user.resend()).sent, true);
  } finally { state.skew = 0; }
});
test('two requests at once send one email', async () => {
  const user = await signUp('double');
  const count = mails.length;
  const results = await Promise.all([user.start(), user.start(), user.start()]);
  assert.equal(results.filter((r) => r.sent === true).length, 1);
  assert.equal(mails.length, count + 1);
});
test('one member cannot use another member\'s code', async () => {
  const a = await signUp('mine'), b = await signUp('theirs');
  await a.start();
  const { code } = mails.at(-1);
  await b.start();
  if (mails.at(-1).code !== code) assert.equal((await b.verify(code)).error, 'wrong');
  assert.equal(await b.verified(), false);
});
test('a recreated account gets a fresh code but keeps the limits', async () => {
  const old = await signUp('again');
  await old.start();
  const { code } = mails.at(-1);
  await post('delete', { idToken: old.idToken });
  const user = await signUp('again');
  assert.equal((await user.start()).error, 'wait');
  assert.equal((await user.verify(code)).error, 'wrong');
});
test('a failed email is reported and can be retried at once', async () => {
  const user = await signUp('mailfail');
  state.mailFails = true;
  try { assert.deepEqual(await user.start(), { status: 502, error: 'mail' }); } finally { state.mailFails = false; }
  assert.equal((await user.start()).sent, true);
});
test('failed emails also use up the daily limit, so the app must offer another way in', async () => {
  const user = await signUp('mailbroken');
  state.mailFails = true;
  try {
    for (let i = 0; i < 5; i++) assert.equal((await user.start()).error, 'mail');
    assert.equal((await user.start()).error, 'limit');
  } finally { state.mailFails = false; }
});
test('bad logins, codes, actions and origins are refused', async () => {
  const user = await signUp('strict');
  assert.equal((await service.call('', { action: 'start' })).status, 401);
  assert.equal((await service.call('forged.token.x', { action: 'start' })).status, 401);
  assert.equal((await user.verify('123456')).error, 'expired');
  for (const code of [undefined, 123456, '12345', '1234567', 'abcdef', { a: 1 }]) assert.equal((await user.verify(code)).status, 400);
  assert.equal((await user.ask({ action: 'other' })).error, 'action');
  const cors = async (origin) => (await service.handle(new Request('https://mock.test/', { method: 'OPTIONS', headers: { Origin: origin } }))).headers.get('Access-Control-Allow-Origin');
  assert.equal(await cors('https://0xr4jan.github.io'), 'https://0xr4jan.github.io');
  assert.equal(await cors('https://appassets.androidplatform.net'), 'https://appassets.androidplatform.net');
  assert.equal(await cors('https://evil.example'), null);
});
