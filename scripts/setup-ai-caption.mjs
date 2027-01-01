// Turns on AI captions and the AI Assistant, or deploys a newer version of them. Run from the repository folder: node scripts/setup-ai-caption.mjs
// Needs Node.js 22 or newer, and scripts/setup-email-otp.mjs must have run before.
// Secrets are typed without being shown, are sent only to Cloudflare and Supabase, and are never saved here.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const SUPABASE_PROJECT = 'vuevrexekqglahqxhfky';
const API = 'https://api.supabase.com/v1/projects/' + SUPABASE_PROJECT;
const MODEL = '@cf/google/gemma-4-26b-a4b-it';
// A small plain picture, for one real try before anything is saved.
const PICTURE = '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCABAAEADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AgAJbdgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP/9k=';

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

// One real question with a picture, the same way the function asks. Returns what went wrong, or ''.
async function tryAi(account, token) {
  const response = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/ai/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, max_completion_tokens: 60, chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + PICTURE } },
        { type: 'text', text: 'Which colour is this picture? Answer in Hindi with one word.' },
      ] }],
    }),
  });
  const answer = await response.json().catch(() => null);
  const text = answer?.choices?.[0]?.message?.content;
  if (response.ok && text) {
    console.log('✔ AI ne laal tasveer dekhkar kaha: ' + text.trim().slice(0, 60));
    return '';
  }
  return response.status + ' ' + (answer?.errors?.[0]?.message || 'khaali jawab');
}

async function main() {
  const source = readFileSync(new URL('../supabase/functions/ai-caption/index.ts', import.meta.url));

  supabaseToken = await ask('1/3 Supabase token', true);
  const saved = new Set((await supabase('/secrets')).map((item) => item.name));
  console.log('✔ Supabase juda');
  if (!saved.has('FIREBASE_SERVICE_ACCOUNT')) throw new Error('Pehle node scripts/setup-email-otp.mjs chalayein');

  // Running this again needs only the Supabase token. --cloudflare asks for a new Cloudflare account or token.
  const known = saved.has('CLOUDFLARE_ACCOUNT_ID') && saved.has('CLOUDFLARE_AI_TOKEN') && !process.argv.includes('--cloudflare');
  if (known) console.log('✔ Cloudflare pehle se juda hai');
  let account, token;
  while (!known) {
    account = await ask('2/3 Cloudflare Account ID');
    token = await ask('3/3 Cloudflare API token', true);
    if (!/^[0-9a-f]{32}$/.test(account)) {
      console.log('✖ Account ID 32 akshar ka hota hai. Dobara copy karein.');
      continue;
    }
    const problem = await tryAi(account, token);
    if (!problem) break;
    console.log('✖ Cloudflare: ' + problem + '\nDono cheezein dobara copy karke dalein, ya Ctrl+C se band karein.');
  }

  if (!known) await supabase('/secrets', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ name: 'CLOUDFLARE_ACCOUNT_ID', value: account }, { name: 'CLOUDFLARE_AI_TOKEN', value: token }]),
  });
  console.log('✔ Secrets Supabase mein save');

  const form = new FormData();
  form.append('metadata', JSON.stringify({ name: 'ai-caption', entrypoint_path: 'index.ts', verify_jwt: false }));
  form.append('file', new Blob([source], { type: 'application/typescript' }), 'index.ts');
  await supabase('/functions/deploy?slug=ai-caption', { method: 'POST', body: form });
  console.log('✔ Function deploy');

  const url = 'https://' + SUPABASE_PROJECT + '.supabase.co/functions/v1/ai-caption';
  for (let attempt = 0; ; attempt++) {
    const answer = await fetch(url).then((r) => r.json()).catch(() => null);
    if (answer?.ready) break;
    if (attempt === 5) throw new Error('Function deploy hua par sahi jawab nahi de raha');
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  console.log('\n✔ AI chalu ho gaya. Ab app mein + dabakar AI Assistant dekhein. Supabase token ab delete kar dein.');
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
