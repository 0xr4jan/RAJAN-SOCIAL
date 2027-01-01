// Shares freely licensed Wikimedia Commons videos as Shorts from your own account.
// Run: node scripts/add-free-shorts.mjs    Add --remove to take all of them away again.
// Needs a Firebase CLI that is signed in to the project's owner account.
// The Shorts link to Wikimedia's own copies, so they use none of Social's video storage.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const TEST = process.env.FIRESTORE_EMULATOR_HOST;
const DATABASE = 'projects/' + (TEST ? 'demo-rajan-social' : 'rajan-social-73292') + '/databases/(default)/documents';
const FIRESTORE = (TEST ? 'http://' + TEST : 'https://firestore.googleapis.com') + '/v1/' + DATABASE;
const COMMONS = (TEST && process.env.COMMONS_TEST_API) || 'https://commons.wikimedia.org/w/api.php';
// The daily limit of a member in firestore.rules. This script goes past those rules, so it keeps to it by itself.
const MOST = 30;
const LONGEST = 120, BIGGEST = 15e6;
const LICENSE = /^(CC0|Public domain|CC BY(-SA)? \d\.\d)/;

const VIDEOS = [
  ['Papilio xuthus flying x40 SlowMotion.webm', 'तितली की उड़ान, स्लो मोशन में', '#butterfly #slowmotion'],
  ['Time-lapse of a flower blooming.webm', 'फूल खिलते हुए', '#flower #timelapse'],
  ['Ganga Aarti - Sacred Ritual on the Banks of River Ganga 02.webm', 'गंगा आरती', '#gangaaarti #india'],
  ['Peacock walking and eating.webm', 'मोर की सैर', '#peacock #birds'],
  ['Aurora borealis timelapse.webm', 'आसमान में ऑरोरा की रोशनी', '#aurora #timelapse'],
  ['Puppy playing.webm', 'खेलता हुआ पिल्ला', '#puppy #dogs'],
  ['Gokak waterfalls video.webm', 'गोकाक झरना, कर्नाटक', '#waterfall #karnataka'],
  ['Jalebi being prepared, Bangalore.webm', 'गरमागरम जलेबी बनते हुए', '#jalebi #streetfood'],
  ['Time-lapse of lighthouse and Milky Way.webm', 'लाइटहाउस और आकाशगंगा', '#milkyway #night'],
  ['Kitten playing - Tokyo - Jan 7 2020.webm', 'खेलता हुआ बिल्ली का बच्चा', '#kitten #cats'],
  ['Overhead view of waves on the shore.webm', 'ऊपर से समुद्र की लहरें', '#sea #waves'],
  ['Hibiscus Blooming Time Lapse.webm', 'गुड़हल का फूल खिलते हुए', '#hibiscus #timelapse'],
  ['Common kingfisher (Alcedo atthis) in Slovakia.webm', 'किंगफ़िशर पक्षी', '#kingfisher #birds'],
  ['Kanyakumari Express Timelapse.webm', 'कन्याकुमारी एक्सप्रेस का सफ़र', '#train #india'],
  ['Snowfall-240fps.webm', 'गिरती बर्फ़, स्लो मोशन में', '#snow #slowmotion'],
  ['Time lapse of Peony flower blooming.webm', 'पियोनी का फूल खिलते हुए', '#flower #timelapse'],
  ["Di'krutpi Waterfall in Karbi Anglong (Video).webm", 'कार्बी आंगलोंग का झरना, असम', '#waterfall #assam'],
  ['Red Squirrel in Berlin.webm', 'लाल गिलहरी', '#squirrel #nature'],
  ['Clouds (time lapse).webm', 'दौड़ते हुए बादल', '#clouds #timelapse'],
  ['Cat play 02.webm', 'बिल्ली का खेल', '#cats'],
  ["Anna's hummingbird (Calypte anna) in Arizona.webm", 'हमिंगबर्ड', '#hummingbird #birds'],
  ['Aerial view of sand beach. Top view sea waves. Drone footage.webm', 'ड्रोन से समुद्र का किनारा', '#beach #drone'],
  ['Milky way -route 292 shiga kusatsu road- 1920x1080.webm', 'पहाड़ों के ऊपर आकाशगंगा', '#milkyway #japan'],
  ['Puddles of rain.webm', 'बारिश की बूँदें', '#rain'],
  ['Butterfly flying.webm', 'उड़ती हुई तितली', '#butterfly'],
  ['Time-lapse of cherry tree blossoms in Japan.webm', 'जापान में चेरी के फूल', '#cherryblossom #japan'],
  ['Flying Birds.webm', 'उड़ते हुए पक्षी', '#birds'],
  ['Sunset in Pantai Kukup.webm', 'समुद्र किनारे सूर्यास्त', '#sunset #beach'],
  ['Snowfall.webm', 'बर्फ़बारी', '#snow #winter'],
  ['Night sky time lapse.webm', 'तारों भरी रात', '#stars #timelapse'],
];

// The access token of the signed-in Firebase CLI. It is used here and never shown or saved.
async function ownerToken() {
  if (TEST) return 'owner';
  const cli = realpathSync(execFileSync('sh', ['-c', 'command -v firebase'], { encoding: 'utf8' }).trim());
  const require = createRequire(import.meta.url);
  const lib = (name) => require(join(dirname(dirname(cli)), name));
  const { getGlobalDefaultAccount, setActiveAccount } = lib('auth.js');
  const account = getGlobalDefaultAccount();
  if (!account) throw new Error('Firebase CLI mein login nahi hai');
  const options = { project: 'rajan-social-73292' };
  setActiveAccount(options, account);
  await lib('requireAuth.js').requireAuth(options);
  return await lib('apiv2.js').getAccessToken();
}

async function firestore(token, path, body) {
  const response = await fetch(FIRESTORE + path, {
    method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  if (response.status === 404) return null;
  const answer = await response.json();
  if (!response.ok) throw new Error('Firestore ' + response.status + ': ' + answer.error?.message);
  return answer;
}

const plain = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// A copy of about 480p: clear on a phone without using much data.
function rightCopy(info) {
  return (info.derivatives || [])
    .map((copy) => ({ src: copy.src, short: Math.min(copy.width, copy.height), bytes: copy.bandwidth * info.duration / 8, type: copy.type || '' }))
    .filter((copy) => /webm|mp4/.test(copy.type) && /^https:\/\/upload\.wikimedia\.org\//.test(copy.src) && copy.short >= 240 && copy.bytes > 0 && copy.bytes <= BIGGEST)
    .sort((a, b) => Math.abs(a.short - 480) - Math.abs(b.short - 480))[0];
}

async function findVideos() {
  const found = [], skipped = [];
  for (let start = 0; start < VIDEOS.length; start += 10) {
    const part = VIDEOS.slice(start, start + 10);
    const query = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', titles: part.map(([name]) => 'File:' + name).join('|'),
      prop: 'videoinfo', viprop: 'url|size|mime|extmetadata|derivatives', viextmetadatalanguage: 'en',
      viextmetadatafilter: 'LicenseShortName|Artist|NonFree',
    });
    const response = await fetch(COMMONS + '?' + query, { headers: { 'User-Agent': 'SocialFreeShorts/1.0 (https://github.com/0xr4jan/RAJAN-SOCIAL)' } });
    if (!response.ok) throw new Error('Wikimedia ' + response.status + '. Thodi der baad phir chalayein');
    const { query: answer } = await response.json();
    for (const [name, text, tags] of part) {
      const page = answer.pages.find((entry) => entry.title === 'File:' + name);
      const info = page?.videoinfo?.[0], meta = info?.extmetadata || {};
      const license = plain(meta.LicenseShortName?.value), artist = plain(meta.Artist?.value).slice(0, 120);
      const copy = info && rightCopy(info);
      const problem = !info ? 'nahi mila' : meta.NonFree || !LICENSE.test(license) ? 'licence free nahi'
        : !artist && license.startsWith('CC BY') ? 'banane wale ka naam nahi' : !(info.duration >= 2 && info.duration <= LONGEST) ? 'bahut lamba ya chhota' : !copy ? 'sahi size nahi' : '';
      if (problem) { skipped.push(name + ' (' + problem + ')'); continue; }
      const link = 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(page.title.replaceAll(' ', '_')).replaceAll('%3A', ':').replaceAll("'", '%27').replaceAll('(', '%28').replaceAll(')', '%29');
      found.push({ id: 'commons-' + page.pageid, text, tags, artist, license, link, src: copy.src, bytes: copy.bytes, seconds: Math.round(info.duration) });
    }
  }
  return { found, skipped };
}

async function account(token, name) {
  name = name.trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,20}$/.test(name)) throw new Error('Yeh username sahi nahi hai');
  const uid = (await firestore(token, '/usernames/' + name))?.fields.uid.stringValue;
  const user = uid && await firestore(token, '/users/' + uid);
  if (!user) throw new Error('@' + name + ' naam ka koi account nahi mila');
  return { uid, username: user.fields.username?.stringValue || name, displayName: (user.fields.displayName?.stringValue || 'User').slice(0, 80) };
}

async function mineAlready(token, uid) {
  const rows = await firestore(token, ':runQuery', { structuredQuery: {
    from: [{ collectionId: 'reels' }], where: { fieldFilter: { field: { fieldPath: 'userId' }, op: 'EQUAL', value: { stringValue: uid } } },
    select: { fields: [{ fieldPath: 'createdAt' }] },
  } });
  return rows.filter((row) => row.document).map(({ document }) => ({ id: document.name.split('/').pop(), time: Date.parse(document.fields?.createdAt?.timestampValue) }));
}

async function share(token, me, video) {
  const text = (value) => ({ stringValue: value });
  const caption = video.text + '\n\nVideo: ' + video.artist + ' / Wikimedia Commons, ' + video.license + '\n' + video.link;
  await firestore(token, ':commit', { writes: [{
    update: { name: DATABASE + '/reels/' + video.id, fields: {
      userId: text(me.uid), displayName: text(me.displayName), username: text(me.username), videoUrl: text(video.src),
      caption: text(caption.slice(0, 1500)), hashtags: text(video.tags), taggedPeople: text(''), location: text(''), audioName: text('Original Audio'),
      aiLabel: { booleanValue: false }, audience: text('everyone'), storyRequested: { booleanValue: false }, poll: { nullValue: null },
    } },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    currentDocument: { exists: false },
  }] });
}

async function main() {
  const input = createInterface({ input: process.stdin, output: process.stdout });
  // Lines are read through the iterator, so none is lost when they arrive early.
  const lines = input[Symbol.asyncIterator]();
  // The question is the prompt itself: opening a phone's keyboard resizes the terminal, and only the prompt is drawn again.
  const ask = async (question) => {
    input.setPrompt(question);
    input.prompt();
    const answer = ((await lines.next()).value || '').trim();
    input.setPrompt('');
    return answer;
  };
  try {
    const token = await ownerToken();
    const me = await account(token, await ask('Social par aapka username: '));
    const mine = await mineAlready(token, me.uid);
    if (process.argv.includes('--remove')) {
      const old = mine.filter(({ id }) => id.startsWith('commons-'));
      if (!old.length) return console.log('Hatane ke liye koi free video nahi hai.');
      if (!/^(haan|ha|yes|y)$/i.test(await ask(old.length + ' free video @' + me.username + ' se hatayein? (haan / nahi): '))) return console.log('Kuch nahi hataya.');
      await firestore(token, ':commit', { writes: old.map(({ id }) => ({ delete: DATABASE + '/reels/' + id })) });
      return console.log('✔ ' + old.length + ' video hat gaye.');
    }
    console.log('\nWikimedia par video dekh rahe hain...');
    const { found, skipped } = await findVideos();
    const room = MOST - mine.filter(({ time }) => time > Date.now() - 86400000).length;
    const fresh = found.filter(({ id }) => !mine.some((old) => old.id === id)).slice(0, Math.max(0, room));
    if (skipped.length) console.log('\nChhod diye:\n  ' + skipped.join('\n  '));
    if (!fresh.length) return console.log(room > 0 ? '\nSab video pehle se Social par hain.' : '\nAaj ki 30 Shorts ki limit poori ho gayi. Kal phir chalayein.');
    console.log('\nYeh ' + fresh.length + ' video @' + me.username + ' se post honge (link kholkar dekh sakte hain):\n');
    fresh.forEach((video, index) => console.log((index + 1) + '. ' + video.text + ' - ' + video.seconds + ' sec, ' + (video.bytes / 1e6).toFixed(1) + ' MB, ' + video.license + '\n   ' + video.link));
    console.log();
    const drop = (await ask('Jo nahi chahiye unke number likhein (jaise 3 7), warna Enter dabayein: ')).match(/\d+/g) || [];
    const chosen = fresh.filter((_, index) => !drop.includes(String(index + 1)));
    if (!chosen.length || !/^(haan|ha|yes|y)$/i.test(await ask(chosen.length + ' video abhi post karein? (haan / nahi): '))) return console.log('Kuch post nahi kiya.');
    // The last one shared is on top, so the first of the list goes last.
    for (const [index, video] of chosen.reverse().entries()) {
      await share(token, me, video);
      console.log('✔ ' + (index + 1) + '/' + chosen.length + ' ' + video.text);
    }
    console.log('\n✔ Ho gaya. Social kholkar Shorts dekhein.');
  } finally { input.close(); }
}

try { await main(); }
catch (error) { console.log('✖ Ruk gaya: ' + error.message); process.exitCode = 1; }
