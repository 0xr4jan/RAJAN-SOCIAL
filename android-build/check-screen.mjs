// Looks whether the page stays clear of the phone's bars and keyboard, and whether Back works.
// Run by .github/workflows/android.yml while the app shows its login page.
import { writeFileSync } from 'node:fs';
import { APP, adb, sleep, appProcess, openPage } from './emulator.mjs';

const SCREEN = 1080; // config.ini
// Where Android says that the bars are. A phone can have no navigation bar.
const bars = adb('shell', 'dumpsys', 'window').toString();
const bar = type => {
    const found = [...bars.matchAll(new RegExp('InsetsSource.*' + type + '\\b.*rame=\\[\\d+,(\\d+)\\]\\[\\d+,(\\d+)\\]', 'g'))]
        .map(([, top, bottom]) => [Number(top), Number(bottom)]).find(([top, bottom]) => bottom > top);
    return found || [];
};
const top = bar('statusBars')[1] ?? 0, bottom = bar('navigationBars')[0] ?? SCREEN;
console.log(`     the page's place: ${top} to ${bottom}`);
if (!top) throw new Error('No status bar found:\n' + bars.split('\n').filter(line => /InsetsSource/.test(line)).slice(0, 8).join('\n'));
const android = Number(adb('shell', 'getprop', 'ro.build.version.sdk').toString());
const pid = appProcess();
const run = await openPage(pid);
const until = async (what, expression) => {
    for (let i = 0; i < 15; i++) {
        if (appProcess() !== pid) throw new Error('The app closed');
        if (await run(expression) === true) return console.log('ok   ' + what);
        await sleep(1000);
    }
    writeFileSync('ad-failed.png', adb('exec-out', 'screencap', '-p'));
    throw new Error('Not seen: ' + what + ', height ' + await run('innerHeight * devicePixelRatio'));
};
const back = () => adb('shell', 'input', 'keyevent', 'BACK');

await run('window.alert = text => console.log(text)');
const height = 'Math.round(innerHeight * devicePixelRatio)';
await until('the page fits between the bars', `Math.abs(${height} - ${bottom - top}) <= 2`);
const full = await run(height);

// Before Android 15 the system makes room for the keyboard in its own way.
if (android >= 35) {
    adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
    const [x, y] = JSON.parse(await run(`(() => { const box = document.querySelector('input[type=password]').getBoundingClientRect();
        return JSON.stringify([box.left + box.width / 2, box.top + box.height / 2].map(n => Math.round(n * devicePixelRatio))) })()`));
    adb('shell', 'input', 'tap', x, y + top);
    await until('the keyboard makes the page shorter', `${height} < ${full - 200}`);
    await until('the field stays in view', `(() => { const box = document.activeElement.getBoundingClientRect();
        return document.activeElement.type === 'password' && box.top >= 0 && box.bottom <= innerHeight })()`);
    back();
    await until('Back closes the keyboard first', `${height} === ${full} && !!document.querySelector('input[type=password]')`);
}

await run('showSearch()');
await until('search is open', `!!document.querySelector('.search-bar')`);
back();
await until('Back leads from search to Home', `!document.querySelector('.search-bar') && !document.hidden`);
back();
await until('Back on the first screen leaves the app', 'document.hidden');
adb('shell', 'am', 'start', '-W', '-n', APP + '/com.rajan.social.MainActivity');
await sleep(3000);
process.exit(0);
