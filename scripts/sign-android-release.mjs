// Signs the file for Google Play on your own phone or computer: node scripts/sign-android-release.mjs
// It looks for social-release.aab in Downloads and puts social-play.aab next to it.
// The upload key is made the first time and stays in ~/.social-upload-key. It never leaves this device:
// do not send that folder to anyone and do not put it in the repository.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const stop = text => { console.error('\n' + text + '\n'); process.exit(1); };
const has = tool => { try { execFileSync(tool, ['-help'], { stdio: 'ignore' }); return true; } catch (error) { return error.code !== 'ENOENT'; } };

const downloads = process.env.SOCIAL_DOWNLOADS ||
    [join(homedir(), 'storage/downloads'), join(homedir(), 'Downloads')].find(existsSync);
if (!downloads) stop('Downloads folder nahi mila. Pehle yeh chalayein, Allow dabayein, phir dobara koshish karein:\n  termux-setup-storage');
if (!has('keytool') || !has('jarsigner')) stop('Pehle yeh chalayein, phir dobara koshish karein:\n  pkg install -y openjdk-17');

// The browser adds (1), (2) to the name of a file that is downloaded again. The newest one counts.
const [file] = readdirSync(downloads).filter(name => /^social-release.*\.aab$/.test(name))
    .map(name => join(downloads, name)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
if (!file) stop('Downloads me social-release.aab nahi mila. Pehle us file ko download karein.');

const folder = join(homedir(), '.social-upload-key'), key = join(folder, 'upload.p12'), secret = join(folder, 'password');
mkdirSync(folder, { recursive: true, mode: 0o700 });
if (!existsSync(key)) {
    writeFileSync(secret, randomBytes(24).toString('hex'), { mode: 0o600 });
}
if (!existsSync(secret)) stop('Key ka password nahi mila: ' + secret);
// Passed on in the environment, where other programs' process lists do not show it.
const env = { ...process.env, SOCIAL_KEY_PASSWORD: readFileSync(secret, 'utf8').trim() };
const store = ['-storetype', 'PKCS12', '-keystore', key, '-storepass:env', 'SOCIAL_KEY_PASSWORD'];
if (!existsSync(key)) {
    execFileSync('keytool', ['-genkeypair', '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000',
        '-dname', 'CN=Social', ...store], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    chmodSync(key, 0o600);
    console.log('Nayi upload key ban gayi: ' + folder);
}

const signed = join(downloads, 'social-play.aab'), half = join(folder, 'half.aab');
rmSync(half, { force: true });
try {
    execFileSync('jarsigner', [...store, '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', '-signedjar', half, file, 'upload'],
        { env, stdio: ['ignore', 'ignore', 'inherit'] });
    const checked = execFileSync('jarsigner', ['-verify', half], { env, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    if (!/jar verified/.test(checked)) throw new Error('not verified');
    // Downloads is another disk on a phone, where a file cannot simply be moved to.
    writeFileSync(signed, readFileSync(half));
} catch (error) {
    stop('Sign nahi hua: ' + error.message);
} finally {
    rmSync(half, { force: true });
}
console.log('\nHo gaya. Play Console me yeh file upload karein: Downloads > social-play.aab\n');
