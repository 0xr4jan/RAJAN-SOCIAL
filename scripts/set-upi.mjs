// Saves where members pay for Premium. It asks for the UPI number and the name, and keeps the number nowhere else.
// The same as Settings > Premium members > UPI number and prices in Social, for the phone's terminal.
// Needs a Firebase CLI that is signed in to the project's owner account: node scripts/set-upi.mjs
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

const PROJECT = process.env.FIRESTORE_EMULATOR_HOST ? 'demo-rajan-social' : 'rajan-social-73292';
const HOST = process.env.FIRESTORE_EMULATOR_HOST ? 'http://' + process.env.FIRESTORE_EMULATOR_HOST : 'https://firestore.googleapis.com';
const DOCUMENTS = HOST + '/v1/projects/' + PROJECT + '/databases/(default)/documents/';

// The access token of the signed-in Firebase CLI. It is used here and never shown or saved.
async function ownerToken() {
  if (process.env.FIRESTORE_EMULATOR_HOST) return 'owner';
  const cli = realpathSync(execFileSync('sh', ['-c', 'command -v firebase'], { encoding: 'utf8' }).trim());
  const require = createRequire(import.meta.url);
  const lib = (name) => require(join(dirname(dirname(cli)), name));
  const { getGlobalDefaultAccount, setActiveAccount } = lib('auth.js');
  const account = getGlobalDefaultAccount();
  if (!account) throw new Error('Firebase CLI mein login nahi hai');
  const options = { project: PROJECT };
  setActiveAccount(options, account);
  await lib('requireAuth.js').requireAuth(options);
  return await lib('apiv2.js').getAccessToken();
}

async function firestore(token, method, path, body) {
  const response = await fetch(DOCUMENTS + path, {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  if (response.status === 404) return null;
  const answer = await response.json();
  if (!response.ok) throw new Error('Firestore ' + response.status + ': ' + answer.error?.message);
  return answer;
}

const PRICES = { month: 99, year: 999, plus: 1999 };
// The same checks as rajanUpiPanel() in public/js/premium.js and as firestore.rules.
const UPI = /^([6-9][0-9]{9}|[A-Za-z0-9._-]{2,60}@[A-Za-z0-9.-]{2,19})$/;

async function main() {
  const token = await ownerToken();
  const saved = (await firestore(token, 'GET', 'premiumInfo/upi'))?.fields;
  const input = createInterface({ input: process.stdin });
  const lines = input[Symbol.asyncIterator]();
  const ask = async (question) => {
    process.stdout.write(question);
    const { value, done } = await lines.next();
    if (done) throw new Error('Kuch save nahi hua');
    return value.trim();
  };
  try {
    if (saved) console.log('Ek UPI number pehle se save hai. Aage badhne par woh badal jayega.');
    let upi, name;
    while (!upi) {
      const typed = await ask('UPI number (10 ank) ya UPI ID: ');
      const digits = typed.replace(/^\+91/, '').replace(/[\s-]/g, '');
      const wanted = /^[0-9]+$/.test(digits) ? digits : typed;
      if (UPI.test(wanted)) upi = wanted;
      else console.log('Yeh sahi nahi lagta. 10 ank ka number likhein, ya naam@bank jaisi UPI ID.');
    }
    while (!name) {
      const typed = await ask('UPI app mein dikhne wala naam: ');
      if (typed && typed.length <= 80) name = typed;
      else console.log('Naam likhein, 80 akshar tak.');
    }
    const prices = Object.fromEntries(Object.entries(PRICES).map(([plan, price]) => [plan, saved ? Number(saved[plan]?.integerValue || 0) : price]));
    console.log('\nSab members ko yeh dikhega:\n  UPI: ' + upi + '\n  Naam: ' + name + '\n  Premium 1 mahina: ₹' + prices.month
      + '\n  Premium 1 saal: ₹' + prices.year + '\n  Premium Plus 1 saal: ₹' + prices.plus);
    if (!/^(h|haan|ha|y|yes)$/i.test(await ask('Sab sahi hai? (haan / nahi): '))) throw new Error('Kuch save nahi hua');
    await firestore(token, 'PATCH', 'premiumInfo/upi', { fields: {
      upi: { stringValue: upi }, name: { stringValue: name }, updatedAt: { timestampValue: new Date().toISOString() },
      ...Object.fromEntries(Object.entries(prices).map(([plan, price]) => [plan, { integerValue: String(price) }])),
    } });
    console.log('✔ Save ho gaya. Ab members Premium khareed sakte hain.');
  } finally { input.close(); }
}

try { await main(); }
catch (error) { console.log('✖ Ruk gaya: ' + error.message); process.exitCode = 1; }
