// Turns on live videos. Run from the repository folder: node scripts/setup-live.mjs
// Needs Node.js 22 or newer, and scripts/setup-email-otp.mjs must have run before.
// Secrets are typed without being shown, are sent only to LiveKit and Supabase, and are never saved here.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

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

// Asks LiveKit for the list of rooms, to see that the three values belong together. Returns what went wrong, or ''.
async function tryLiveKit(url, key, secret) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = part({ alg: 'HS256', typ: 'JWT' }) + '.' + part({ iss: key, nbf: now - 60, exp: now + 60, video: { roomList: true } });
  const token = unsigned + '.' + createHmac('sha256', secret).update(unsigned).digest('base64url');
  try {
    const response = await fetch(url.replace(/^ws/, 'http') + '/twirp/livekit.RoomService/ListRooms', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: '{}',
    });
    return response.ok ? '' : 'LiveKit ne mana kiya (' + response.status + ')';
  } catch (error) { return 'LiveKit se jawab nahi aaya: ' + error.message; }
}

async function main() {
  const source = readFileSync(new URL('../supabase/functions/live/index.ts', import.meta.url));

  supabaseToken = await ask('1/4 Supabase token', true);
  const saved = new Set((await supabase('/secrets')).map((item) => item.name));
  console.log('✔ Supabase juda');
  if (!saved.has('FIREBASE_SERVICE_ACCOUNT')) throw new Error('Pehle node scripts/setup-email-otp.mjs chalayein');

  let url, key, secret;
  for (;;) {
    url = (await ask('2/4 LiveKit URL (wss:// se shuru)')).replace(/\/$/, '');
    key = await ask('3/4 LiveKit API key');
    secret = await ask('4/4 LiveKit API secret', true);
    // The app may connect only to this kind of address (public/index.html).
    const problem = /^wss:\/\/[a-z0-9-]+\.livekit\.cloud$/.test(url) ? await tryLiveKit(url, key, secret)
      : 'URL aisa hota hai: wss://naam.livekit.cloud';
    if (!problem) break;
    console.log('✖ ' + problem + '\nTeeno cheezein dobara copy karke dalein, ya Ctrl+C se band karein.');
  }
  console.log('✔ LiveKit juda');

  await supabase('/secrets', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ name: 'LIVEKIT_URL', value: url }, { name: 'LIVEKIT_API_KEY', value: key }, { name: 'LIVEKIT_API_SECRET', value: secret }]),
  });
  console.log('✔ Secrets Supabase mein save');

  const form = new FormData();
  form.append('metadata', JSON.stringify({ name: 'live', entrypoint_path: 'index.ts', verify_jwt: false }));
  form.append('file', new Blob([source], { type: 'application/typescript' }), 'index.ts');
  await supabase('/functions/deploy?slug=live', { method: 'POST', body: form });
  console.log('✔ Function deploy');

  const address = 'https://' + SUPABASE_PROJECT + '.supabase.co/functions/v1/live';
  for (let attempt = 0; ; attempt++) {
    const answer = await fetch(address).then((r) => r.json()).catch(() => null);
    if (answer?.ready) break;
    if (attempt === 5) throw new Error('Function deploy hua par sahi jawab nahi de raha');
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  console.log('\n✔ Live video chalu ho gaya. Ab app mein Home > + > Live dabayein. Supabase token ab delete kar dein.');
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
