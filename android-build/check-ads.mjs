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
const picture = name => writeFileSync(name + '.png', adb('exec-out', 'screencap', '-p'));
const views = () => {
    adb('shell', 'uiautomator', 'dump', '/sdcard/ads.xml');
    return adb('exec-out', 'cat', '/sdcard/ads.xml').toString();
};
const until = async (what, test) => {
    for (let i = 0; i < 20; i++) {
        if (await test()) return console.log('ok   ' + what);
        await sleep(2000);
    }
    picture('failed');
    throw new Error('Not seen: ' + what);
};
const nativeShown = () => views().includes(APP + ':id/ad_headline');

await run(`showHome();
    document.getElementById('feed').replaceChildren(...rajanFeedAds()(Array.from({length: 6}, (_, i) => {
        const card = element('article', 'Photo ' + (i + 1), 'post');
        card.style.height = '420px';
        return card;
    })));
    document.querySelector('.ad-space').scrollIntoView({block: 'center'})`);
await until('a native ad in the feed', nativeShown).catch(async error => {
    await run('showSearch()');
    await sleep(12000);
    picture('ad-search');
    throw error;
});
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
await until('a banner in search', () => /Test Ad|android.webkit.WebView[\s\S]*android.webkit.WebView/.test(views()));
await sleep(4000);
picture('ad-search');
if (nativeShown()) throw new Error('The feed ad is still there in search');

await run('showMessages()');
await sleep(2000);
if (await run(`document.querySelectorAll('.ad-space').length`)) throw new Error('An ad in chats');
picture('ad-none');
console.log('ok   no ads in chats');
process.exit(0);
