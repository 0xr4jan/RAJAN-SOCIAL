// Opens the app's own screens on an emulator with Google's test ads. Nobody can log in there, so
// the feed is filled with empty cards. Run by .github/workflows/android.yml while the app is open.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const APP = 'com.rajan.social.test';
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 26 });
const sleep = ms => new Promise(done => setTimeout(done, ms));

const pid = adb('shell', 'pidof', APP).toString().trim();
adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(tab => tab.url.endsWith('/assets/index.html'));
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(done => { socket.onopen = done; });
let calls = 0;
const run = expression => new Promise((done, fail) => {
    const id = ++calls;
    const answer = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id !== id) return;
        socket.removeEventListener('message', answer);
        const { result, exceptionDetails } = message.result;
        exceptionDetails ? fail(new Error(JSON.stringify(exceptionDetails))) : done(result.value);
    };
    socket.addEventListener('message', answer);
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
});
// The emulator's network sometimes loses one of Firebase's files, and then the page does not start.
for (let i = 1; !(await run(`(() => { try { return !!(auth && db && RAJAN_ICONS) } catch { return false } })()`)); i++) {
    if (i > 5) throw new Error('The page did not start');
    console.log('     loading the page again');
    await run('location.reload()');
    await sleep(15000);
}
const picture = name => writeFileSync(name + '.png', adb('exec-out', 'screencap', '-p'));
// The spaces that show now, with the views inside them. The screen reader's list, which other tools
// read, leaves out everything that lies on top of a web page.
const shown = () => {
    const lines = adb('shell', 'dumpsys', 'activity', APP + '/com.rajan.social.MainActivity').toString().split('\n');
    const depth = line => line.search(/\S/);
    return lines.flatMap((line, i) => {
        if (!/AdSpaces\$Space\{\w+ V/.test(line)) return [];
        const after = lines.slice(i + 1), end = after.findIndex(next => depth(next) <= depth(line));
        return [after.slice(0, end < 0 ? undefined : end).join('\n')];
    });
};
const alive = () => {
    if (adb('shell', 'pidof', APP).toString().trim() !== pid) throw new Error('The app closed');
};
const until = async (what, test) => {
    for (let i = 0; i < 20; i++) {
        alive();
        if (await test()) return console.log('ok   ' + what);
        await sleep(2000);
    }
    picture('failed');
    throw new Error('Not seen: ' + what);
};
const nativeShown = () => shown().some(ad => ad.includes('id/ad_headline'));
// Google puts the banner's own views in its AdView once an ad is there.
const bannerShown = () => shown().some(ad => /banner\.AdView\{.*\n\s+\S/.test(ad));

const openFeed = () => run(`showHome();
    document.getElementById('feed').replaceChildren(...rajanFeedAds()(Array.from({length: 6}, (_, i) => {
        const card = element('article', 'Photo ' + (i + 1), 'post');
        card.style.height = '420px';
        return card;
    })));
    document.querySelector('.ad-space').scrollIntoView({block: 'center'})`);
// Nobody is there to close a message, and the page would wait for that.
await run('window.alert = text => console.log(text)');
await openFeed();
await until('a native ad in the feed', nativeShown);
await sleep(3000);
picture('ad-feed');

const before = await run('scrollY');
const [x, y] = JSON.parse(await run(`(() => { const box = document.querySelector('.ad-space').getBoundingClientRect();
    return JSON.stringify([box.left + box.width / 2, box.top + box.height / 2].map(n => Math.round(n * devicePixelRatio))) })()`));
adb('shell', 'input', 'swipe', x, y, x, y + 250, '400');
await sleep(1500);
const moved = before - await run('scrollY');
if (moved < 50) throw new Error('A swipe on the ad moved the page by ' + moved);
console.log('ok   a swipe on the ad scrolls the page by ' + Math.round(moved));
picture('ad-scrolled');

await run(`document.getElementById('createSheet').showModal()`);
await until('no ad over an open panel', () => !nativeShown());
picture('ad-panel');
await run(`document.getElementById('createSheet').close()`);
await until('the ad again after the panel closes', nativeShown);

await run('showSearch()');
await until('a banner in search', bannerShown);
await sleep(4000);
picture('ad-search');
if (nativeShown()) throw new Error('The feed ad is still there in search');

// Chats and the other screens without ads need a member, so an empty screen stands for them.
await run(`document.body.replaceChildren(element('main', 'No ads here'))`);
await until('no ads on a screen without them', () => !shown().length);
picture('ad-none');

// Each visit brings another test ad: pictures, videos, long and short texts.
for (let i = 1; i <= 8; i++) {
    await openFeed();
    await until('native ad ' + i, nativeShown);
    await sleep(2500);
    alive();
    if (i % 3 === 0) picture('ad-feed-' + i);
}
process.exit(0);
