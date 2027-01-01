// What check-ads.mjs and check-update.mjs share: the emulator, and the page inside the app.
import { execFileSync } from 'node:child_process';

export const APP = 'com.rajan.social.test';
export const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1 << 26 });
export const sleep = ms => new Promise(done => setTimeout(done, ms));
export const appProcess = () => {
    try { return adb('shell', 'pidof', APP).toString().trim(); } catch { return ''; }
};

// Returns a function that runs code in the app's page and gives back its value.
export async function openPage(pid) {
    adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid);
    const page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(tab => tab.url.endsWith('/assets/index.html'));
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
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
    run.close = () => socket.close();
    return run;
}
