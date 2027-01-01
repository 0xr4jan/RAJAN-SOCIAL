// Opens a new version of Social by itself at a moment when nobody is using the app. Until such a moment,
// or with Auto update switched off, a message offers it with one tap.
// sw.js downloads a new version by itself. The page that is already open keeps running the old one until
// it is loaded again. RAJAN_VERSION is the version of this page; sw.js answers with the version it holds.

RAJAN_ICONS.update = '<path d="M20.500 12a8.500 8.500 0 1 1-2.600-6.100L20.500 8.500M20.500 3v5.500H15"/>';

const RAJAN_UPDATE_EVERY = 600000;

const rajanVersionNumber = name => Number(/v(\d+)$/.exec(name)?.[1]) || 0;
// Stays null without a service worker, as in the Android app, which stores new versions itself.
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
    rajanUpdateHeld(held);
}
function rajanUpdateHeld(version) {
    // A page that came from the network can be newer than the worker for a moment.
    if (rajanVersionNumber(version) <= rajanVersionNumber(RAJAN_VERSION)) return;
    rajanUpdateReady = 'v' + rajanVersionNumber(version);
    if (!autoRajanUpdate()) showRajanUpdateBar();
}
// The Android app calls this when it has stored a whole new version, which loading the page again opens.
function rajanAndroidUpdate(version) { rajanUpdateHeld(version); }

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

// ---------- Auto update ----------
// Kept on this phone, for all its accounts. The Android app always starts with the newest version it has.
const rajanAutoUpdates = () => !!window.SocialAndroid || localStorage.getItem('rajan_auto_update') !== 'off';
const RAJAN_AWAY = 60000, RAJAN_JUST_OPENED = 10000;
// A link to a post or a shared video is opened first.
const rajanFromLink = !!rajanSharedState || window.location.hash.includes('=');
// When the app was opened, or opened again after a while. Nothing was touched since then, or touched is true.
let rajanShownAt = Date.now(), rajanHiddenAt = document.hidden ? Date.now() : 0;
let rajanTouched = rajanFromLink, rajanPicking = false;

function rajanUnused() {
    if (document.hidden) return Date.now() - rajanHiddenAt >= RAJAN_AWAY;
    return !rajanTouched && Date.now() - rajanShownAt < RAJAN_JUST_OPENED;
}
// Loading the page again leads back to this screen, and ends nothing that plays or is being written.
function rajanCanReopen() {
    if (rajanSaving.size || rajanPicking || rajanUnsaved()) return false;
    if (document.querySelector('dialog[open], .tour, .otp')) return false;
    // In the background no Short is playing.
    if (!document.hidden && document.querySelector('.reels-page')) return false;
    // Screens that the address does not name, such as another member's profile, would be lost.
    if (rajanScreen === '' && rajanUp) return false;
    return !!document.querySelector('.bottom-nav, .settings-page, .login, .splash');
}
// Returns true when the page is being loaded again.
function autoRajanUpdate() {
    if (!rajanUpdateReady || !rajanAutoUpdates() || !navigator.onLine || !rajanUnused() || !rajanCanReopen()) return false;
    // Once for each version, so that a page that stays old is not loaded again and again.
    if (sessionStorage.getItem('rajan_auto_tried') === rajanUpdateReady) return false;
    sessionStorage.setItem('rajan_auto_tried', rajanUpdateReady);
    window.location.reload();
    return true;
}

function watchRajanUse() {
    const touched = () => { rajanTouched = true; rajanPicking = false; };
    for (const name of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(name, touched, {capture: true, passive: true});
    // The phone's gallery or camera covers the app too, and its file arrives after that.
    window.addEventListener('click', ({target}) => { if (target.type === 'file') rajanPicking = true; }, true);
    for (const name of ['change', 'cancel']) window.addEventListener(name, ({target}) => { if (target.type === 'file') rajanPicking = false; }, true);
    let timer;
    document.addEventListener('visibilitychange', () => {
        clearTimeout(timer);
        if (document.hidden) {
            rajanHiddenAt = Date.now();
            timer = setTimeout(autoRajanUpdate, RAJAN_AWAY + 1000);
        } else if (Date.now() - rajanHiddenAt >= RAJAN_AWAY) {
            rajanShownAt = Date.now();
            rajanTouched = false;
            autoRajanUpdate();
        }
    });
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
function rajanUpdatePanel() {
    const view = panel('App update');
    const facts = element('div');
    const check = rajanSocialButton('', async () => {
        if (rajanUpdateReady) return applyRajanUpdate();
        check.textContent = 'Checking...';
        try { await lookForRajanUpdate(); } finally { show(); }
        if (!rajanUpdateReady) alert('Aapke paas Social ka sabse naya version hai (' + RAJAN_VERSION + ').');
    });
    check.className = 'primary';
    const show = () => {
        facts.replaceChildren(rajanFacts([['Your version', RAJAN_VERSION], ...(rajanUpdateReady ? [['New version', rajanUpdateReady]] : [])]));
        check.textContent = rajanUpdateReady ? 'Update now' : 'Check for a new version';
    };
    show();
    view.append(facts);
    if (!window.SocialAndroid) view.append(rajanSwitch('Auto update',
        'New versions open by themselves when you are not using the app.',
        rajanAutoUpdates(), on => on ? localStorage.removeItem('rajan_auto_update') : localStorage.setItem('rajan_auto_update', 'off')));
    view.append(check);
}

if ('serviceWorker' in navigator || window.SocialAndroid) {
    new MutationObserver(showRajanUpdateBar).observe(document.body, {childList: true});
    watchRajanUse();
}
if ('serviceWorker' in navigator && !window.SocialAndroid) {
    const quietly = error => console.warn('App update:', error);
    const look = () => {
        if (rajanUpdates && !document.hidden && Date.now() - rajanUpdateLast > RAJAN_UPDATE_EVERY) lookForRajanUpdate().catch(quietly);
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => noticeRajanUpdate().catch(quietly));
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
