// What the phone keeps so that it does not have to be downloaded again: watched Shorts, and the last
// look at profiles, comments and stories. Lists and photos are kept by essentials.js and docs-worker.js.
// Cache Storage is used directly, because the Android app has no service worker. Logging out removes all of it.

// ================= WATCHED SHORTS =================
// Shorts are open to every member, so the accounts of one phone share them.

const RAJAN_VIDEOS = 'social-videos';
const RAJAN_VIDEOS_MOST = 150 * 1024 * 1024, RAJAN_VIDEO_MOST = 30 * 1024 * 1024;
const rajanVideoKey = id => new URL('kept-video/' + encodeURIComponent(id), window.location.href.split('#')[0]).href;
// One address per Short for as long as the page is open. The browser reads the file from the disk.
const rajanVideoAddresses = new Map();

// {id: [bytes, last played]}
function rajanVideoList() {
    try { return JSON.parse(localStorage.getItem('rajan_videos')) || {}; } catch { return {}; }
}
function saveRajanVideoList(list) {
    try { localStorage.setItem('rajan_videos', JSON.stringify(list)); } catch { /* Storage is full. */ }
}

async function keptRajanVideo(id) {
    const list = rajanVideoList();
    if (!list[id] || !window.caches) return '';
    try {
        if (!rajanVideoAddresses.has(id)) {
            const found = await (await window.caches.open(RAJAN_VIDEOS)).match(rajanVideoKey(id));
            if (!found) { void dropRajanVideo(id); return ''; }
            const file = await found.blob();
            if (!rajanVideoAddresses.has(id)) rajanVideoAddresses.set(id, URL.createObjectURL(file));
        }
        const now = rajanVideoList();
        if (now[id]) { now[id][1] = Date.now(); saveRajanVideoList(now); }
        return rajanVideoAddresses.get(id);
    } catch (error) { console.warn('Kept short:', error); return ''; }
}
async function dropRajanVideo(id) {
    const list = rajanVideoList();
    if (!list[id]) return;
    delete list[id];
    saveRajanVideoList(list);
    // A player may still use the address, so it is only forgotten here.
    rajanVideoAddresses.delete(id);
    try { await (await window.caches.open(RAJAN_VIDEOS)).delete(rajanVideoKey(id)); } catch { /* It is gone. */ }
}

// The address to play: the kept file, or the link to the server.
async function rajanShortSource(id, data) {
    return await keptRajanVideo(id) || (data.storagePath
        ? rajanReelViewUrl(auth.currentUser, id, data.storagePath) : data.videoUrl);
}

// Keeps a Short once the player has all of it. The same address then comes out of the browser's own cache,
// so this downloads nothing a second time.
function keepRajanVideo(video, id) {
    let asked = '';
    video.addEventListener('timeupdate', () => {
        const {buffered, duration, currentTime} = video, src = video.getAttribute('src');
        if (!src || src === asked || !src.startsWith('https://') || !(duration > 0) || currentTime < Math.min(2, duration / 2)) return;
        if (buffered.length !== 1 || buffered.start(0) > .1 || buffered.end(0) < duration - .3) return;
        asked = src;
        setTimeout(() => saveRajanVideo(id, src), 500);
    });
    video.addEventListener('error', () => {
        if (video.error && video.getAttribute('src')?.startsWith('blob:')) void dropRajanVideo(id);
    });
}
let rajanVideoSaving = Promise.resolve();
function saveRajanVideo(id, src) {
    // Other sites do not let the page read their videos.
    if (!window.caches || ![RAJAN_STORAGE_ORIGIN, 'https://upload.wikimedia.org'].includes(new URL(src).origin)) return;
    const uid = auth.currentUser?.uid;
    return rajanVideoSaving = rajanVideoSaving.then(async () => {
        if (!uid || auth.currentUser?.uid !== uid || rajanVideoList()[id] || rajanGoneShorts.has(id)) return;
        const response = await fetch(src, {cache: 'force-cache', credentials: 'omit', signal: AbortSignal.timeout(60000)});
        const type = response.headers.get('Content-Type') || '';
        if (!response.ok || !type.startsWith('video/') || Number(response.headers.get('Content-Length')) > RAJAN_VIDEO_MOST) {
            await response.body?.cancel();
            return;
        }
        const file = await response.blob();
        // A phone with little space left gives up less of it.
        const {quota = Infinity} = await navigator.storage?.estimate?.() || {};
        const most = Math.min(RAJAN_VIDEOS_MOST, quota / 5);
        if (!file.size || file.size > Math.min(RAJAN_VIDEO_MOST, most)) return;
        const store = await window.caches.open(RAJAN_VIDEOS), list = rajanVideoList();
        // The ones that were not played for the longest time make room.
        let used = file.size + Object.values(list).reduce((sum, [size]) => sum + size, 0);
        for (const [old, [size]] of Object.entries(list).sort((a, b) => a[1][1] - b[1][1])) {
            if (used <= most) break;
            used -= size;
            await dropRajanVideo(old);
        }
        await store.put(rajanVideoKey(id), new Response(file, {headers: {'Content-Type': type}}));
        if (auth.currentUser?.uid !== uid) return void clearRajanVideos();
        if (rajanGoneShorts.has(id)) return void store.delete(rajanVideoKey(id));
        saveRajanVideoList({...rajanVideoList(), [id]: [file.size, Date.now()]});
    }).catch(error => console.warn('Keeping a short:', error));
}
async function clearRajanVideos() {
    localStorage.removeItem('rajan_videos');
    rajanVideoAddresses.clear();
    try { await window.caches?.delete(RAJAN_VIDEOS); } catch { /* There was nothing to remove. */ }
}

// ================= KEPT PHOTOS =================
// docs-worker.js saves each photo with the other fields of its document.

const RAJAN_KEPT_PHOTO = '/start-copy/photo/';
// [{at, id, time}] of the kept photos of a kind, newest first.
async function rajanKeptList(kind) {
    try {
        const keys = await (await window.caches.open(RAJAN_START)).keys();
        return keys.map(({url}) => {
            const [name, time] = decodeURIComponent(url.split(RAJAN_KEPT_PHOTO)[1] || '').split('@');
            return name.startsWith(kind + '/') && {at: url, id: name.slice(kind.length + 1), time: Date.parse(time) || 0};
        }).filter(Boolean).sort((a, b) => b.time - a.time);
    } catch { return []; }
}
async function readRajanKept(kind, {at, id}) {
    try {
        const found = await (await window.caches.open(RAJAN_START)).match(at);
        const fields = JSON.parse(decodeURIComponent(found.headers.get('X-Doc')));
        fields[RAJAN_PICTURES[kind].field] = {stringValue: await found.text()};
        return rajanDocFrom({name: kind + '/' + id, fields});
    } catch { return null; }
}
async function keptRajanDocs(kind, limit, since = 0) {
    const list = (await rajanKeptList(kind)).filter(({time}) => time > since).slice(0, limit);
    return (await Promise.all(list.map(item => readRajanKept(kind, item)))).filter(doc => doc && !rajanBlocked(doc.data().userId || doc.id));
}
async function keptRajanPhoto(id) {
    const item = (await rajanKeptList('posts')).find(photo => photo.id === id);
    return item ? readRajanKept('posts', item) : null;
}
async function dropRajanPhoto(id) {
    rajanPhotoChecks.delete(id);
    const item = (await rajanKeptList('posts')).find(photo => photo.id === id);
    if (item) await (await window.caches.open(RAJAN_START)).delete(item.at);
}

// A tile for the grid of a profile. draw gets the kept photo at once and the server's answer when it differs;
// null means that the photo is gone. A photo that was checked a moment ago is not asked for again.
const rajanPhotoChecks = new Map();
async function rajanGridPhoto(id, draw) {
    const kept = await keptRajanPhoto(id);
    if (kept) {
        draw(kept);
        if (Date.now() - rajanPhotoChecks.get(id) < 600000) return kept;
    }
    let found;
    try { found = await rajanPhotoDoc(id); }
    catch (error) { if (kept) return kept; throw error; }
    if (!found.exists) void dropRajanPhoto(id).catch(() => {});
    else rajanPhotoChecks.set(id, Date.now());
    if (!kept || !found.exists || found.data().caption !== kept.data().caption) draw(found.exists ? found : null);
    return found;
}

// ================= ACCOUNT AND SPACE =================

// Chats and stories of the account that is left behind by a change of account. The rest of its copies carry
// its id and hold nothing that other members cannot see.
async function clearRajanPrivate(uid) {
    for (const [name, timer] of rajanCopyTimers) if (/^(chats$|messages-|story-)/.test(name)) clearTimeout(timer);
    try {
        const store = await window.caches.open(RAJAN_START), start = rajanStartKey(uid) + '/';
        for (const key of await store.keys())
            if (key.url.startsWith(start) && /^(chats$|messages-|story-)/.test(key.url.slice(start.length))) await store.delete(key);
    } catch { /* Nothing is kept in this browser. */ }
}

// For Settings > Data usage.
function rajanKeptBox() {
    const box = element('div', null, 'kept-box');
    const text = element('p', 'Checking...', 'muted');
    const paint = async () => {
        let bytes = 0;
        try { bytes = (await navigator.storage.estimate()).usage || 0; } catch { /* Not known in this browser. */ }
        text.textContent = (bytes ? 'Social uses about ' + Math.max(1, Math.round(bytes / 1048576)) + ' MB on this phone. ' : '')
            + 'Photos, chats and Shorts you have seen open from here and use less data. Old ones are removed by themselves.';
    };
    const clear = rajanSocialButton('Clear saved copies', async button => {
        await clearRajanStart();
        await paint();
        button.textContent = 'Cleared';
    });
    clear.className = 'primary';
    box.append(element('h3', 'Saved on this phone'), text, clear);
    void paint();
    return box;
}
