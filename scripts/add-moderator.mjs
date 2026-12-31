// Lets a member look after reports in Social. Run from the repository folder: node scripts/add-moderator.mjs
// Needs a Firebase CLI that is signed in to the project's owner account. Add --remove to take the role away.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';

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

async function main() {
  const [given] = process.argv.slice(2).filter((word) => !word.startsWith('--'));
  let name = given;
  if (!name) {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    name = await input.question('Social par aapka username: ');
    input.close();
  }
  name = name.trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,20}$/.test(name)) throw new Error('Yeh username sahi nahi hai');
  const token = await ownerToken();
  const uid = (await firestore(token, 'GET', 'usernames/' + name))?.fields.uid.stringValue;
  if (!uid) throw new Error('@' + name + ' naam ka koi account nahi mila');
  if (process.argv.includes('--remove')) {
    await firestore(token, 'DELETE', 'moderators/' + uid);
    console.log('✔ @' + name + ' ab reports nahi dekh sakte.');
    return;
  }
  await firestore(token, 'PATCH', 'moderators/' + uid, { fields: { username: { stringValue: name } } });
  console.log('✔ @' + name + ' ab reports dekh sakte hain: Social > You > Settings > Reports.');
}

try { await main(); }
catch (error) { console.log('✖ Ruk gaya: ' + error.message); process.exitCode = 1; }
