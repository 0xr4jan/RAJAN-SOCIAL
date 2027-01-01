// Gives the app a newer version of its pages, as the website would, and looks whether it takes it.
// Needs a test app built with -Psite=http://127.0.0.1:8123/. Run by .github/workflows/android.yml.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { APP, adb, sleep, appProcess, openPage } from './emulator.mjs';

const pages = new URL('../public/', import.meta.url);
const now = /v(\d+)"/.exec(readFileSync(new URL('sw.js', pages), 'utf8'))[1];
const next = '999';
let give;
const given = new Promise(done => { give = done; });
const site = createServer(async (request, response) => {
    const name = new URL(request.url, 'http://site').pathname.slice(1);
    await given;
    try {
        const file = readFileSync(new URL(name, pages));
        response.end(/\.(js|html)$/.test(name) ? file.toString().replaceAll('social-v' + now, 'social-v' + next)
            .replace(`RAJAN_VERSION = 'v${now}'`, `RAJAN_VERSION = 'v${next}'`) : file);
    } catch { response.writeHead(404).end(); }
}).listen(8123, '127.0.0.1');

const open = () => adb('shell', 'am', 'start', '-W', '-n', APP + '/com.rajan.social.MainActivity');
// The page may be loading, so every question opens it anew.
const ask = async expression => {
    try {
        const run = await openPage(appProcess());
        try { return await run(expression); } finally { run.close(); }
    } catch { return undefined; }
};
const until = async (what, expression) => {
    for (let i = 0; i < 30; i++) {
        if (await ask(expression) === true) return console.log('ok   ' + what);
        await sleep(2000);
    }
    throw new Error('Not seen: ' + what);
};

adb('reverse', 'tcp:8123', 'tcp:8123');
adb('shell', 'pm', 'clear', APP);
open();
await until('the version inside the app opens', `RAJAN_VERSION === 'v${now}'`);
await until('the page waits for an update', `localStorage.setItem('check', 'kept');
    window.rajanAndroidUpdate = version => { window.told = version }; true`);
give();
await until('the page hears about the new version and goes on', `told === 'v${next}' && RAJAN_VERSION === 'v${now}'`);
await ask('location.reload()');
await until('loading again opens the new version, with what the phone had saved',
    `RAJAN_VERSION === 'v${next}' && localStorage.getItem('check') === 'kept'`);

// js/update.js loads a new version while the app is in the background, so the page must know that it is.
adb('shell', 'input', 'keyevent', 'HOME');
await until('the page knows that the app is in the background', 'document.hidden');
open();
await until('and that it is open again', '!document.hidden');

site.closeAllConnections();
site.close();
adb('shell', 'am', 'force-stop', APP);
open();
await until('the new version opens again without the site', `RAJAN_VERSION === 'v${next}'`);
process.exit(0);
