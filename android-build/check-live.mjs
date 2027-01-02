// Looks whether the page inside the app gets the camera and microphone, which a live video needs.
// Run by .github/workflows/android.yml while the app is open.
import { APP, adb, sleep, appProcess, openPage } from './emulator.mjs';

for (const name of ['CAMERA', 'RECORD_AUDIO']) adb('shell', 'pm', 'grant', APP, 'android.permission.' + name);
const run = await openPage(appProcess());
// The app may have replaced its pages with a newer version from the website, so nothing of the page's own code is used.
if (await run('typeof window.SocialAndroid.keepScreenOn') !== 'function') throw new Error('The page cannot tell that this app has a camera');
await run(`window.liveCheck = '';
    navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(stream => {
        window.liveCheck = stream.getTracks().map(track => track.kind + ' ' + track.readyState).sort().join();
        stream.getTracks().forEach(track => track.stop());
    }, error => { window.liveCheck = error.name + ': ' + error.message; }); 0`);
for (let i = 0; i < 20 && !await run('window.liveCheck'); i++) await sleep(1000);
const found = await run('window.liveCheck');
if (found !== 'audio live,video live') throw new Error('Camera and microphone: ' + (found || 'no answer'));
console.log('ok   the page gets the camera and microphone');
process.exit(0);
