// Tells the member that a new version of Social is ready, and opens it with one tap.
// sw.js downloads a new version by itself. The page that is already open keeps running the old one until
// it is loaded again. RAJAN_VERSION is the version of this page; sw.js answers with the version it holds.

RAJAN_ICONS.update = '<path d="M20.500 12a8.500 8.500 0 1 1-2.600-6.100L20.500 8.500M20.500 3v5.500H15"/>';

const RAJAN_UPDATE_EVERY = 600000;

const rajanVersionNumber = name => Number(/v(\d+)$/.exec(name)?.[1]) || 0;
// The app without a service worker, such as the Android APK, cannot update itself this way.
let rajanUpdates = null;
let rajanUpdateReady = '', rajanUpdateClosed = '', rajanUpdateLast = 0;

// The version the service worker holds, or '' when it is one from before v44, which does not answer.
function heldRajanVersion() {
    const worker = navigator.serviceWorker.controller;
    if (!worker) return Promise.resolve('');
    return new Promise(resolve => {
        const {port1, port2} = new MessageChannel();
        port1.onmessage = ({data}) => { port1.close(); resolve(String(data)); };
        setTimeout(resolve, 5000, '');
        worker.postMessage('version', [port2]);
    });
}

async function noticeRajanUpdate() {
    const held = await heldRajanVersion();
    // A page that came from the network can be newer than the worker for a moment.
    if (rajanVersionNumber(held) <= rajanVersionNumber(RAJAN_VERSION)) return;
    rajanUpdateReady = 'v' + rajanVersionNumber(held);
    showRajanUpdateBar();
}

async function lookForRajanUpdate() {
    rajanUpdateLast = Date.now();
    await rajanUpdates.update();
    // Resolves when the new version is stored, or right away when there is none.
    const worker = rajanUpdates.installing || rajanUpdates.waiting;
    if (worker) await new Promise(resolve => {
        const done = () => { if (['activated', 'redundant'].includes(worker.state)) resolve(); };
        worker.addEventListener('statechange', done);
        done();
    });
    await noticeRajanUpdate();
}

// Text and files that loading the page again would lose. The caption, chat messages and the text of a
// new short are kept as drafts.
function rajanUnsaved() {
    return [...document.querySelectorAll('input, textarea')].some(input =>
        input.type === 'file' ? input.files.length
            : !['checkbox', 'radio', 'range', 'search', 'hidden'].includes(input.type) &&
                !['caption', 'chatText'].includes(input.id) && !input.closest('#reelSheet') &&
                input.value !== input.defaultValue);
}

async function applyRajanUpdate(button) {
    if (rajanSaving.size) {
        if (button?.closest('.update-bar')) button.textContent = 'Uploading...';
        await Promise.all(rajanSaving);
        // The result of the upload is shown first.
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    if (rajanUnsaved() && !confirm('Update karne par abhi likha hua ya chuni hui file hat jayegi. Update karein?')) {
        if (button?.closest('.update-bar')) button.textContent = 'Update';
        return;
    }
    window.location.reload();
}

// Screens replace the whole page, so the message is put back after each of them. It stays away from
// Shorts and open chats, where it would cover the video or the message box, and waits for the tour.
function showRajanUpdateBar() {
    const old = document.querySelector('.update-bar');
    const fits = document.querySelector('.bottom-nav, .login') && !document.querySelector('.reels-page, .tour');
    if (!rajanUpdateReady || rajanUpdateClosed === rajanUpdateReady || !fits) return old?.remove();
    if (old) return;
    const bar = element('aside', null, 'update-bar');
    const text = element('span');
    text.setAttribute('role', 'status');
    text.append(element('strong', 'New version of Social'), element('small', 'Tap Update to get it now'));
    const update = rajanSocialButton('Update', applyRajanUpdate);
    update.className = 'primary';
    const close = rajanSocialButton('×', () => {
        rajanUpdateClosed = rajanUpdateReady;
        bar.remove();
    });
    close.setAttribute('aria-label', 'Close update message');
    bar.append(text, update, close);
    document.body.append(bar);
}

// Settings > App update.
async function rajanUpdateRow() {
    if (!rajanUpdateReady) await lookForRajanUpdate();
    if (rajanUpdateReady) return applyRajanUpdate();
    alert('Aapke paas Social ka sabse naya version hai (' + RAJAN_VERSION + ').');
}

if ('serviceWorker' in navigator && !window.SocialAndroid) {
    const quietly = error => console.warn('App update:', error);
    const look = () => {
        if (rajanUpdates && !document.hidden && Date.now() - rajanUpdateLast > RAJAN_UPDATE_EVERY) lookForRajanUpdate().catch(quietly);
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => noticeRajanUpdate().catch(quietly));
    new MutationObserver(showRajanUpdateBar).observe(document.body, {childList: true});
    // An installed app often stays open for days, so it also looks when the member comes back to it.
    document.addEventListener('visibilitychange', look);
    setInterval(look, RAJAN_UPDATE_EVERY);
    window.addEventListener('load', async () => {
        try {
            // This looks for a new version too.
            rajanUpdates = await navigator.serviceWorker.register('./sw.js');
            rajanUpdateLast = Date.now();
            await noticeRajanUpdate();
        } catch (error) { console.error('PWA Service Worker:', error); }
    });
}
