// Turns on the email code. Run from the repository folder: node scripts/setup-email-otp.mjs
// Needs Node.js 22 or newer and a Firebase CLI that is signed in to the project's owner account.
// Secrets are typed without being shown, are sent only to Google and Supabase, and are never saved here.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { connect } from 'node:tls';

const FIREBASE_PROJECT = 'rajan-social-73292';
const SUPABASE_PROJECT = 'vuevrexekqglahqxhfky';
const API = 'https://api.supabase.com/v1/projects/' + SUPABASE_PROJECT;

let hidden = false;
const screen = new Writable({
  write(chunk, _, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const input = createInterface({ input: process.stdin, output: screen, terminal: true });
async function ask(question, secret) {
  if (!secret) return (await input.question(question + ': ')).trim();
  process.stdout.write(question + ' (likhte samay kuch nahi dikhega): ');
  hidden = true;
  const answer = await input.question('');
  hidden = false;
  process.stdout.write('\n');
  return answer.trim();
}

let supabaseToken = '';
async function supabase(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + supabaseToken, ...options.headers },
  });
  if (!response.ok) {
    const message = (await response.json().catch(() => null))?.message;
    throw Object.assign(new Error('Supabase ' + response.status + (message ? ': ' + message : '')), { status: response.status });
  }
  return response.status === 204 ? null : response.json().catch(() => null);
}

// true: accepted, false: refused, null: this network does not let us check.
function gmailAccepts(user, password) {
  return new Promise((resolve) => {
    const socket = connect({ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com' });
    const finish = (result) => { socket.destroy(); resolve(result); };
    const commands = ['EHLO localhost', 'AUTH PLAIN ' + Buffer.from('\0' + user + '\0' + password).toString('base64')];
    let received = '';
    socket.setTimeout(15000, () => finish(null));
    socket.on('error', () => finish(null));
    socket.on('data', (data) => {
      received += data;
      // The last line of an SMTP reply has a space after its code.
      const reply = received.match(/^(\d{3}) .*\r\n$/m);
      if (!reply) return;
      received = '';
      if (commands.length) {
        if (reply[1][0] !== '2') return finish(null);
        socket.write(commands.shift() + '\r\n');
      } else finish(reply[1] === '235' ? true : reply[1] === '535' ? false : null);
    });
  });
}

// Uses the signed-in Firebase CLI to make the same key as "Generate new private key" in the console.
async function firebaseKey() {
  const cli = realpathSync(execFileSync('sh', ['-c', 'command -v firebase'], { encoding: 'utf8' }).trim());
  const require = createRequire(import.meta.url);
  const lib = (name) => require(join(dirname(dirname(cli)), name));
  const { getGlobalDefaultAccount, setActiveAccount } = lib('auth.js');
  const account = getGlobalDefaultAccount();
  if (!account) throw new Error('Firebase CLI mein login nahi hai');
  const options = { project: FIREBASE_PROJECT };
  setActiveAccount(options, account);
  await lib('requireAuth.js').requireAuth(options);
  const { Client } = lib('apiv2.js');
  const iam = new Client({ urlPrefix: 'https://iam.googleapis.com', apiVersion: 'v1' });
  const base = '/projects/' + FIREBASE_PROJECT + '/serviceAccounts';
  const { body } = await iam.get(base, { queryParams: { pageSize: 100 } });
  const admin = (body.accounts || []).find((item) => item.email.startsWith('firebase-adminsdk-'));
  if (!admin) throw new Error('Firebase ka admin account nahi mila');
  const created = await iam.post(base + '/' + admin.email + '/keys', {}, { skipLog: { resBody: true } });
  return Buffer.from(created.body.privateKeyData, 'base64').toString('utf8');
}

async function main() {
  const source = readFileSync(new URL('../supabase/functions/email-otp/index.ts', import.meta.url));

  supabaseToken = await ask('1/3 Supabase token', true);
  const saved = new Set((await supabase('/secrets')).map((item) => item.name));
  console.log('✔ Supabase juda');

  const gmail = (await ask('2/3 Gmail address jisse code jayega')).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail)) throw new Error('Gmail address sahi nahi hai');
  let password;
  for (;;) {
    password = (await ask('3/3 Gmail app password', true)).replace(/\s/g, '');
    const accepted = password.length === 16 ? await gmailAccepts(gmail, password) : false;
    if (accepted === null) console.log('! Gmail se jaanch nahi ho payi, aage badh rahe hain');
    else if (accepted) console.log('✔ Gmail ne password maan liya');
    if (accepted !== false) break;
    console.log('✖ Gmail ne yeh password nahi maana. 16 akshar wala app password dobara dalein.');
  }

  const secrets = [
    { name: 'GMAIL_USER', value: gmail },
    { name: 'GMAIL_APP_PASSWORD', value: password },
  ];
  // Running the setup again must not pile up new keys.
  if (saved.has('FIREBASE_SERVICE_ACCOUNT')) console.log('✔ Firebase key pehle se hai');
  else {
    console.log('… Firebase key ban rahi hai');
    secrets.push({ name: 'FIREBASE_SERVICE_ACCOUNT', value: await firebaseKey() });
  }
  await supabase('/secrets', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(secrets),
  });
  console.log('✔ Secrets Supabase mein save');

  const form = new FormData();
  form.append('metadata', JSON.stringify({ name: 'email-otp', entrypoint_path: 'index.ts', verify_jwt: false }));
  form.append('file', new Blob([source], { type: 'application/typescript' }), 'index.ts');
  await supabase('/functions/deploy?slug=email-otp', { method: 'POST', body: form });
  console.log('✔ Function deploy');

  // Without a login the function itself must answer "login". Supabase's own refusal looks different.
  const url = 'https://' + SUPABASE_PROJECT + '.supabase.co/functions/v1/email-otp';
  for (let attempt = 0; ; attempt++) {
    const answer = await fetch(url, { method: 'POST', body: '{}' }).then((r) => r.json()).catch(() => null);
    if (answer?.error === 'login') break;
    if (attempt === 5) throw new Error('Function deploy hua par sahi jawab nahi de raha');
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  console.log('\n✔ OTP chalu ho gaya. Ab app mein naya test account banakar dekhein.');
}

try {
  await main();
} catch (error) {
  console.log('\n✖ Ruk gaya: ' + error.message);
  if (error.status === 401) console.log('Supabase token galat ya purana hai. Naya token banakar dobara chalayein.');
  process.exitCode = 1;
} finally {
  input.close();
}
