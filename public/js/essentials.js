// Things every screen relies on: limits per member, cheap totals, drafts, screen addresses,
// the phone's Back button, logged-in devices and the first tour.
// Loaded before app.js, so nothing here may use app.js until a function is called.

// Phones that stopped at iOS 15 do not have this, and every request that uses it would fail there.
// Firebase comes from another server. Without it nothing works, so this says why instead of showing the logo for ever.
if (typeof firebase === 'undefined') {
    document.documentElement.classList.remove('opening');
    document.body.innerHTML = '<div class="login"><h1>Social</h1><p class="otp-status" role="status">Internet connection check karein.</p>' +
        '<button class="primary" type="button" onclick="location.reload()">Dobara try karein</button></div>';
    window.addEventListener('online', () => location.reload(), {once: true});
}

AbortSignal.timeout ||= time => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), time);
    return stop.signal;
};

// ================= LIMITS PER MEMBER =================
// firestore.rules enforces the same numbers. One member cannot use up the free daily quota of everyone.

const RAJAN_LIMITS = {posts: 30, reels: 30, comments: 300, reports: 30, groups: 3, groupPosts: 30, groupReplies: 300, groupLive: 500};

async function addRajanCounted(kind, ref, data) {
    const uid = auth.currentUser?.uid;
    try {
        await saveRajanCounted(kind, ref, data);
        if (uid && auth.currentUser?.uid === uid && (kind === 'posts' || kind === 'reels')) didRajanDaily('create');
        globalThis.rajanDiscover?.record(uid, kind);
    }
    finally {
        rajanOwnPhotos = null;
        if (kind === 'reels') forgetRajanShort();
    }
}
// more(batch) adds what has to be saved in the same step.
async function saveRajanCounted(kind, ref, data, more) {
    const mine = db.collection('limits').doc(rajanSocialUser().uid);
    let used;
    try { used = (await mine.get({source: 'server'})).data()?.[kind]; }
    catch (error) {
        // Rules from before v32 have no limits and refuse this read.
        if (error.code !== 'permission-denied') throw error;
        return ref.set(data);
    }
    const {serverTimestamp, increment} = firebase.firestore.FieldValue;
    const full = used?.count >= RAJAN_LIMITS[kind];
    const batch = db.batch();
    batch.set(ref, data);
    more?.(batch);
    // Only the server's clock decides whether a full count may start again.
    batch.set(mine, {[kind]: used && !full
        ? {count: increment(1), last: ref.path}
        : {start: serverTimestamp(), count: 1, last: ref.path}}, {merge: true});
    try { await batch.commit(); }
    catch (error) {
        if (full && error.code === 'permission-denied') throw new Error('24 ghante ki limit (' + RAJAN_LIMITS[kind] + ') poori ho gayi. Baad mein try karein.');
        throw error;
    }
}

// ================= POSTS BEING SAVED =================
// An update of the app waits for these (update.js). Call the returned function when the saving has ended.
const rajanSaving = new Set();
function startRajanSaving() {
    let end;
    const saving = new Promise(resolve => { end = resolve; });
    rajanSaving.add(saving);
    return () => { rajanSaving.delete(saving); end(); };
}

// ================= TOTALS =================
// Firestore counts on the server for the price of one read. Reading the entries costs one read each.
// Totals stop at 101 because the rules allow no longer list. where is [[field, value], ...].

async function askRajanServer(parent, action, body) {
    const response = await fetch('https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId +
        '/databases/(default)/documents' + (parent && '/' + parent) + ':' + action, {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: {Authorization: 'Bearer ' + await rajanSocialUser().getIdToken(), 'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error('Server answer ' + response.status);
    return response.json();
}

async function rajanCount(parent, name, where = [], most = 101) {
    try {
        const answer = await askRajanServer(parent, 'runAggregationQuery', {structuredAggregationQuery: {
            aggregations: [{alias: 'n', count: {}}],
            structuredQuery: {
                from: [{collectionId: name}],
                limit: most,
                ...(where.length && {where: {compositeFilter: {op: 'AND', filters: where.map(([fieldPath, stringValue]) =>
                    ({fieldFilter: {field: {fieldPath}, op: 'EQUAL', value: {stringValue}}}))}}})
            }
        }});
        const total = Number.parseInt(answer[0].result.aggregateFields.n.integerValue, 10);
        if (total >= 0) return total;
        throw new Error('No total');
    } catch (error) {
        console.warn('Total:', error);
        let query = (parent ? db.doc(parent) : db).collection(name);
        for (const [field, value] of where) query = query.where(field, '==', value);
        // Without a connection a normal read finds nothing, which would look like a total of 0.
        return (await query.limit(most).get({source: 'server'})).size;
    }
}

// ================= LISTS WITHOUT PICTURES =================
// Pictures are stored inside their documents. The Firebase library always fetches whole documents,
// so a list that only needs names or times asks the server for just those fields.

async function rajanFields(name, limit, fields, where, order = {orderBy: [{field: {fieldPath: 'createdAt'}, direction: 'DESCENDING'}]}) {
    const answer = await askRajanServer('', 'runQuery', {structuredQuery: {
        select: {fields: fields.map(fieldPath => ({fieldPath}))},
        from: [{collectionId: name}],
        ...(where && {where}),
        ...order,
        limit
    }});
    return answer.filter(row => row.document).map(({document}) =>
        ({id: document.name.split('/').pop(), path: document.name, fields: document.fields || {}}));
}

// All photos, shorts or reposts of a member, newest first, as [{id}, ...]. Firestore can only sort them
// itself with an index of its own, so their times are fetched and sorted here.
async function rajanOwnItems(kind, uid) {
    // The rules allow at most 101 reposts in one answer.
    const found = [], size = 100;
    try {
        for (let startAt; ;) {
            const page = await rajanFields(kind, size, ['createdAt'],
                {fieldFilter: {field: {fieldPath: 'userId'}, op: 'EQUAL', value: {stringValue: uid}}},
                {orderBy: [{field: {fieldPath: '__name__'}}], ...(startAt && {startAt})});
            found.push(...page.map(({id, fields}) => ({id, time: Date.parse(fields.createdAt?.timestampValue) || 0})));
            if (page.length < size) {
                found.sort((a, b) => b.time - a.time);
                keepRajanCopy('items-' + kind + '-' + uid, () => found);
                return found;
            }
            startAt = {values: [{referenceValue: page.at(-1).path}], before: false};
        }
    } catch (error) {
        console.warn('Own items:', error);
        const saved = () => readRajanCopy(auth.currentUser?.uid, 'items-' + kind + '-' + uid);
        let list = navigator.onLine === false && await saved();
        if (list) return list;
        try { list = await db.collection(kind).where('userId', '==', uid).limit(48).get({source: 'server'}); }
        catch (failed) {
            list = await saved();
            if (list) return list;
            throw failed;
        }
        return list.docs.map(doc => ({id: doc.id, doc, time: rajanPhotoTime(doc)})).sort((a, b) => b.time - a.time || 0);
    }
}
// The whole documents of some of them. One that was deleted in the meantime is left out.
async function rajanItemDocs(kind, items) {
    const docs = await Promise.all(items.map(({id, doc}) => doc || rajanContentDoc(kind, id)));
    return docs.filter(doc => doc.exists);
}
async function rajanNewestAuthors(kind, limit) {
    try {
        return (await rajanFields(kind, limit, ['userId', 'createdAt'])).map(({id, fields}) =>
            ({id, userId: fields.userId?.stringValue, time: Date.parse(fields.createdAt?.timestampValue) || 0}));
    } catch (error) {
        console.warn('Authors:', error);
        const list = await db.collection(kind).orderBy('createdAt', 'desc').limit(limit).get();
        return list.docs.map(doc => ({id: doc.id, userId: doc.data().userId, time: rajanPhotoTime(doc)}));
    }
}
// The same text as rajanStoryKey() makes from a whole story.
async function rajanStoryKeys(since) {
    const list = await rajanFields('stories', 20, ['createdAt', 'itemId'],
        {fieldFilter: {field: {fieldPath: 'createdAt'}, op: 'GREATER_THAN', value: {timestampValue: since.toISOString()}}});
    return list.map(({id, fields}) => id + '@' + Date.parse(fields.createdAt.timestampValue) + '@' + (fields.itemId?.stringValue || ''));
}

// ================= DOCUMENTS WITH PICTURES =================
// The Firebase library reads these slowly and on the same thread that draws the screen, so they are
// fetched directly by a worker. The library is the fallback.

let rajanWorker;
let rajanWorkerCalls = 0;
const rajanWorkerWaiting = new Map();
// The field with the photo, and all other fields that firestore.rules allows. A new field belongs here too.
const RAJAN_PICTURES = {
    posts: {field: 'mediaData', others: ['userId', 'displayName', 'username', 'caption', 'mediaType', 'createdAt']},
    stories: {field: 'photo', others: ['username', 'reelId', 'createdAt', 'caption', 'music', 'video', 'itemId']}
};
function rajanWorkerFetch(url, init, time, picture) {
    if (rajanWorker === undefined) {
        rajanWorker = null;
        try {
            const worker = new Worker('js/docs-worker.js?v=social-v86');
            worker.onmessage = ({data: {id, answer, error}}) => {
                const call = rajanWorkerWaiting.get(id);
                rajanWorkerWaiting.delete(id);
                if (error) call?.reject(new Error(error)); else call?.resolve(answer);
            };
            worker.onerror = () => {
                rajanWorker = null;
                rajanWorkerWaiting.forEach(call => call.reject(new Error('Worker stopped')));
                rajanWorkerWaiting.clear();
            };
            rajanWorker = worker;
        } catch { /* This browser has no workers. */ }
    }
    if (!rajanWorker) return fetch(url, {...init, signal: AbortSignal.timeout(time)}).then(response => {
        if (!response.ok) throw new Error('Server answer ' + response.status);
        return response.json();
    });
    return new Promise((resolve, reject) => {
        rajanWorkerWaiting.set(++rajanWorkerCalls, {resolve, reject});
        rajanWorker.postMessage({id: rajanWorkerCalls, url, init, time, picture});
    });
}

function rajanFieldValue(value) {
    if ('stringValue' in value) return value.stringValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('timestampValue' in value) {
        const [, whole, part = ''] = /^([^.Z]+)(?:\.(\d+))?Z$/.exec(value.timestampValue);
        return new firebase.firestore.Timestamp(Date.parse(whole + 'Z') / 1000, Number(part.padEnd(9, '0')));
    }
    if ('mapValue' in value) return rajanFieldValues(value.mapValue.fields);
    if ('arrayValue' in value) return (value.arrayValue.values || []).map(rajanFieldValue);
    return Object.values(value)[0];
}
function rajanFieldValues(fields = {}) {
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, rajanFieldValue(value)]));
}
// The parts of a Firebase document that the screens use. raw is kept for the saved copy.
function rajanDocFrom(raw) {
    const [name, id] = raw.name.split('/').slice(-2);
    const data = rajanFieldValues(raw.fields);
    return {id, raw, exists: true, ref: db.collection(name).doc(id), data: () => data};
}
function rajanTimeText(time) {
    if (time instanceof Date) return time.toISOString();
    return new Date(time.seconds * 1000).toISOString().slice(0, 19) + '.' + String(time.nanoseconds).padStart(9, '0') + 'Z';
}

// where is [field, '==' or '>', value]. order names a time field, newest first; without it, by id.
async function rajanDocs(name, {where, order, limit, after}) {
    const root = 'projects/' + firebaseConfig.projectId + '/databases/(default)/documents';
    try {
        const start = after && [...(order ? [{timestampValue: rajanTimeText(after.data()[order])}] : []),
            {referenceValue: root + '/' + name + '/' + after.id}];
        const direction = order ? 'DESCENDING' : 'ASCENDING';
        const query = {
            from: [{collectionId: name}],
            ...(where && {where: {fieldFilter: {field: {fieldPath: where[0]}, op: where[1] === '==' ? 'EQUAL' : 'GREATER_THAN',
                value: typeof where[2] === 'string' ? {stringValue: where[2]} : {timestampValue: rajanTimeText(where[2])}}}}),
            orderBy: [order, '__name__'].filter(Boolean).map(fieldPath => ({field: {fieldPath}, direction})),
            ...(start && {startAt: {values: start, before: false}}),
            limit
        };
        const answer = await rajanWorkerFetch('https://firestore.googleapis.com/v1/' + root + ':runQuery', {
            method: 'POST', headers: {Authorization: 'Bearer ' + await rajanSocialUser().getIdToken(), 'Content-Type': 'application/json'},
            body: JSON.stringify({structuredQuery: query})
        }, 45000, RAJAN_PICTURES[name]);
        return answer.filter(row => row.document).map(row => rajanDocFrom(row.document));
    } catch (error) {
        console.warn('Direct read:', error);
        // The library would try for ten seconds first.
        if (navigator.onLine === false) throw Object.assign(new Error('No connection'), {code: 'unavailable'});
        let query = db.collection(name);
        if (where) query = query.where(...where);
        query = order ? query.orderBy(order, 'desc') : query.orderBy(firebase.firestore.FieldPath.documentId());
        if (after) query = query.startAfter(order ? after.data()[order] : after.id);
        return (await query.limit(limit).get({source: 'server'})).docs;
    }
}
async function rajanPhotoDoc(id) {
    const ref = db.collection('posts').doc(id);
    try {
        const answer = await rajanWorkerFetch('https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId +
            '/databases/(default)/documents/posts/' + encodeURIComponent(id),
            {headers: {Authorization: 'Bearer ' + await rajanSocialUser().getIdToken()}}, 45000, RAJAN_PICTURES.posts);
        return rajanDocFrom(answer);
    } catch (error) {
        const kept = navigator.onLine === false && await keptRajanPhoto(id);
        if (kept) return kept;
        // A deleted photo ends here too. The library tells it apart from a failed read.
        return ref.get().catch(async failed => await keptRajanPhoto(id) || Promise.reject(failed));
    }
}
async function rajanContentDoc(kind, id) {
    if (kind === 'posts') return rajanPhotoDoc(id);
    const saved = async () => kind === 'reels' && (await savedRajanList('shorts')).find(doc => doc.id === id);
    return navigator.onLine === false && await saved() || db.collection(kind).doc(id).get()
        .catch(async error => await saved() || Promise.reject(error));
}

// ================= OPENING =================
// The profile and the first photos of the last visit stay on this device, so that the app opens
// with them instead of an empty screen. Logging out removes them.

let rajanStart = null;
const RAJAN_START = 'social-start';
const rajanStartKey = uid => new URL('start-copy/' + uid, window.location.href.split('#')[0]).href;
async function readRajanStart(uid) {
    try {
        const known = await readRajanCopy(uid, 'known');
        if (known) {
            Object.assign(rajanKnown.avatars, known.avatars);
            for (const [id, name] of Object.entries(known.handles)) rajanHandles.set(id, name);
        }
        const saved = await (await (await window.caches.open(RAJAN_START)).match(rajanStartKey(uid)))?.json();
        if (saved?.uid !== uid) return null;
        return {...saved, photos: saved.photos.map(rajanDocFrom)};
    } catch { return null; }
}
let rajanStartTimer;
function keepRajanStart(feed, wait = 4000) {
    if (!window.caches) return;
    clearTimeout(rajanStartTimer);
    // After the first screen is drawn, because writing photos takes a moment. It is written again when a photo is
    // deleted or a choice changes, so that the next start does not show what the member has removed or hidden.
    rajanStartTimer = setTimeout(async () => {
        try {
            const profile = await loadRajanMe();
            await rajanSafety.ready;
            if (rajanFeed !== feed || auth.currentUser?.uid !== feed.uid || !profile.username || profile.leavingAt) return;
            const photos = rajanTopPhotos(feed).filter(doc => doc.raw && !rajanBlocked(doc.data().userId)).slice(0, RAJAN_FIRST_PHOTOS).map(doc => doc.raw);
            const reposts = (feed.repostGroups || []).map(({id, names, time, recent}) => ({id, names, time, recent}));
            const cache = await window.caches.open(RAJAN_START);
            const blocks = {mine: [...rajanSafety.mine], by: [...rajanSafety.by]};
            await cache.put(rajanStartKey(feed.uid), new Response(JSON.stringify({uid: feed.uid, profile, photos, reposts, blocks})));
            if (auth.currentUser?.uid !== feed.uid) await clearRajanStart();
        } catch (error) { console.warn('Saved start:', error); }
    }, wait);
}
async function clearRajanStart() {
    clearTimeout(rajanStartTimer);
    rajanStart = null;
    rajanLists.clear();
    rajanCopyTimers.forEach(timer => clearTimeout(timer));
    await clearRajanVideos();
    try { await window.caches?.delete(RAJAN_START); } catch { /* There was nothing to remove. */ }
}

// ================= SAVED LISTS =================
// Shorts, chats and messages are drawn at once from what this device saw last, while the server is
// asked for the current ones. Only answers of the server are saved.

const rajanLists = new Map();
const rajanCopyTimers = new Map();
const RAJAN_COPIES = {messages: 12, items: 60, member: 40, comments: 40, story: 15};
// Faces and usernames that were already looked up.
const rajanKnown = {avatars: {}};

async function readRajanCopy(uid, name) {
    try {
        const text = await (await (await window.caches.open(RAJAN_START)).match(rajanStartKey(uid) + '/' + name))?.text();
        return text ? JSON.parse(text, (_, value) => value && typeof value === 'object' && Object.keys(value).join() === 'seconds,nanoseconds'
            ? new firebase.firestore.Timestamp(value.seconds, value.nanoseconds) : value) : null;
    } catch { return null; }
}
// Written after a pause, so that it never competes with drawing the screen.
function keepRajanCopy(name, value) {
    const uid = auth.currentUser?.uid;
    if (!window.caches || !uid) return;
    clearTimeout(rajanCopyTimers.get(name));
    rajanCopyTimers.set(name, setTimeout(async () => {
        try {
            if (auth.currentUser?.uid !== uid) return;
            const store = await window.caches.open(RAJAN_START);
            await store.put(rajanStartKey(uid) + '/' + name, new Response(JSON.stringify(value())));
            // Only of the chats, profiles, comments and stories that were opened last.
            const kind = name.split('-')[0];
            if (RAJAN_COPIES[kind]) {
                const copies = (await store.keys()).filter(({url}) => url.includes('/' + kind + '-'));
                for (const old of copies.slice(0, Math.max(0, copies.length - RAJAN_COPIES[kind]))) await store.delete(old);
            }
            if (auth.currentUser?.uid !== uid) await clearRajanStart();
        } catch (error) { console.warn('Saved copy:', error); }
    }, 1500));
}
function keepRajanKnown() {
    keepRajanCopy('known', () => ({handles: Object.fromEntries([...rajanHandles].slice(-300)),
        avatars: Object.fromEntries(Object.entries(rajanKnown.avatars).slice(-60))}));
}
async function savedRajanList(name) {
    const uid = auth.currentUser?.uid;
    let list = rajanLists.get(name);
    if (!list) {
        list = await readRajanCopy(uid, name);
        if (auth.currentUser?.uid !== uid) return [];
        // The server may have answered in the meantime.
        list = rajanLists.get(name) || list || [];
    }
    return list.filter(({data}) => !rajanBlocked(data.userId))
        .map(({path, data}) => ({id: path.split('/').pop(), exists: true, ref: db.doc(path), data: () => data}));
}
function keepRajanList(name, snapshot) {
    if (snapshot.metadata?.fromCache !== false || snapshot.metadata.hasPendingWrites) return;
    const list = snapshot.docs.map(doc => ({path: doc.ref.path, data: doc.data()}));
    rajanLists.set(name, list);
    keepRajanCopy(name, () => list);
}
function dropRajanList(name) {
    rajanLists.delete(name);
    clearTimeout(rajanCopyTimers.get(name));
    window.caches?.open(RAJAN_START).then(store => store.delete(rajanStartKey(auth.currentUser?.uid) + '/' + name)).catch(() => {});
}

// Firebase asks its server about a stored login before it tells the page who is logged in, and on a phone
// that is a second of waiting or more. Without a connection it goes on with the stored login, so it is
// answered that way while the app opens. checkRajanLogin() then asks for real.
let rajanLoginHeld = false;
const releaseRajanLogin = (() => {
    const real = window.fetch;
    if (!real || !document.documentElement.classList.contains('opening')) return () => {};
    window.fetch = function (input, init) {
        if (!/^https:\/\/(securetoken\.googleapis\.com\/|identitytoolkit\.googleapis\.com\/v1\/accounts:lookup)/.test(input?.url || input))
            return real.call(this, input, init);
        rajanLoginHeld = true;
        return Promise.reject(new TypeError('Failed to fetch'));
    };
    return () => { window.fetch = real; };
})();
function checkRajanLogin(user) {
    if (!rajanLoginHeld) return;
    rajanLoginHeld = false;
    user.reload().catch(async error => {
        console.warn('Login check:', error);
        // The account was disabled or deleted, or got a new password elsewhere. Signing out shows the login page.
        if (['auth/user-disabled', 'auth/user-token-expired', 'auth/user-not-found', 'auth/invalid-user-token'].includes(error.code)
            && auth.currentUser?.uid === user.uid) await auth.signOut();
    });
}

// ================= DRAFTS =================
// Unsent text stays on this device and is removed on log out.

function rajanDraftKey(name) { return 'rajan_draft:' + auth.currentUser?.uid + ':' + name; }
function keepRajanDraft(name, text) {
    try {
        if (text.trim()) localStorage.setItem(rajanDraftKey(name), text);
        else localStorage.removeItem(rajanDraftKey(name));
    } catch { /* Storage is full or blocked; writing still works. */ }
}
function restoreRajanDraft(name, input) {
    if (!input.value) input.value = localStorage.getItem(rajanDraftKey(name)) || '';
}
// Only of the account that logs out. Others on this phone keep theirs.
function clearRajanDrafts(uid = auth.currentUser?.uid) {
    Object.keys(localStorage).filter(key => /^rajan_((reel_)?draft|searches|discover|schedule|daily|translate|taste):/.test(key) && (!uid || (key + ':').includes(':' + uid + ':'))).forEach(key => localStorage.removeItem(key));
}
document.addEventListener('input', ({target}) => {
    if (!auth.currentUser) return;
    if (target.id === 'caption') keepRajanDraft('photo', target.value);
    else if (target.id === 'chatText' && rajanActiveChatId) keepRajanDraft('chat:' + rajanActiveChatId, target.value);
    else if (target.closest('#reelSheet') && target.type !== 'file') saveRajanReelDraft();
});

// ================= SCREEN ADDRESSES AND BACK =================

const rajanScreens = () => ({shorts: showReels, search: showSearch, chats: showMessages, groups: showGroups, you: showProfile, settings: showSettings});

// Every screen names itself, so a reload or a link opens it again. up is where Back leads.
let rajanBackWatcher = null;
let rajanUp = null;
let rajanScreen = null;
function rajanAt(name, up) {
    // A screen that is drawn at once would otherwise keep the scroll position of the one before.
    if (name !== rajanScreen) window.scrollTo(0, 0);
    rajanScreen = name;
    rajanUp = up;
    window.history.replaceState(null, '', window.location.pathname + (name && '#' + name));
    rajanBackWatcher?.destroy();
    rajanBackWatcher = null;
    // Chrome on Android sends its Back button here. Open panels close first, by themselves.
    // Without this support, Back leaves the app as before.
    if (!up || !window.CloseWatcher || !matchMedia('(pointer: coarse)').matches) return;
    rajanBackWatcher = new window.CloseWatcher();
    rajanBackWatcher.onclose = () => { rajanBackWatcher = null; up(); };
}

// The Android app calls this for its Back button, because the screens are not in the browser's history.
// Returns false on the first screen, where Back leaves the app.
function rajanBack() {
    const open = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (open) {
        // As in Chrome, a dialog can ask first, for example before an unfinished story is lost.
        if (open.dispatchEvent(new Event('cancel', {cancelable: true}))) open.close();
    } else if (rajanUp) rajanUp();
    else return false;
    return true;
}

function openRajanAddress(hash) {
    const screens = rajanScreens(), name = hash.slice(1);
    if (!Object.hasOwn(screens, name)) return false;
    screens[name]();
    return true;
}

// Nobody gets into the app before accepting the terms, because Google Play asks for that before
// anyone can post. Kept on this phone for each account. A higher number asks everyone again.
const RAJAN_TERMS = '1';
const rajanTermsKey = () => 'rajan_terms:' + auth.currentUser.uid;
function showRajanTerms(next) {
    document.body.className = '';
    const page = element('div', null, 'login'), box = element('div', null, 'login-form');
    const link = (text, href) => Object.assign(element('a', text), {href});
    const links = element('p', null, 'login-legal');
    links.append(link('Terms', 'terms.html'), link('Privacy Policy', 'privacy.html'), link('Child safety', 'child-safety.html'));
    const agree = rajanSocialButton('I agree', () => { localStorage.setItem(rajanTermsKey(), RAJAN_TERMS); next(); });
    agree.className = 'primary';
    const leave = rajanSocialButton('Log out', logoutRajan);
    leave.className = 'quiet';
    box.append(element('h2', 'The rules of Social'),
        element('p', 'मेरी उम्र 13 साल या उससे ज़्यादा है। 18 से कम हो तो माता-पिता या अभिभावक की अनुमति है। मुझे Social के नियम मंज़ूर हैं। अश्लीलता, नफ़रत, धमकी, धोखा और बच्चों को नुकसान पहुँचाने वाली कोई भी चीज़ यहाँ मना है। नियम तोड़ने पर पोस्ट और अकाउंट हट सकते हैं।'),
        element('p', 'I am 13 or older and, if I am under 18, a parent or guardian allows it. I accept the Terms of Use. Sexual content, hate, threats, fraud and anything that harms a child are not allowed. Posts and accounts that break the rules can be removed.', 'muted'),
        agree, leave);
    page.append(box, links);
    document.body.replaceChildren(page);
}

// The first screen after login: the one in the address, or Home.
function openRajanStart(profile) {
    if (localStorage.getItem(rajanTermsKey()) !== RAJAN_TERMS) return showRajanTerms(() => openRajanStart(profile));
    // Login has just read the profile, so the first screen does not read it again.
    if (profile) rajanMe = {uid: auth.currentUser.uid, data: profile, ready: Promise.resolve()};
    if (rajanSafety.uid !== auth.currentUser.uid) loadRajanSafety();
    const hash = window.location.hash;
    if (openRajanAddress(hash)) return;
    showHome();
    if (hash) openSharedLink(hash);
    // A shared video opens before the tour, which then waits for the next visit.
    else openRajanSharedVideo().then(opened => { if (!opened) startRajanTour(); });
}
window.addEventListener('hashchange', () => {
    if (!auth.currentUser?.emailVerified || !document.querySelector('.home-page')) return;
    if (!openRajanAddress(window.location.hash)) openSharedLink(window.location.hash);
});

// Names the icon buttons for people who use a mouse.
document.addEventListener('pointerover', ({target}) => {
    const button = target.closest?.('button[aria-label]');
    if (button) button.title = button.getAttribute('aria-label');
});

// ================= LOGGED-IN DEVICES =================
// Kept in the private profile. A device that was logged out here signs itself out when it next opens
// Social. Only a new password ends a login that a changed app might keep using.

function rajanDeviceId() {
    let id = localStorage.getItem('rajan_device');
    if (!/^d[0-9a-f]{16}$/.test(id || '')) {
        id = 'd' + Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('rajan_device', id);
    }
    return id;
}
function rajanDeviceName() {
    const ua = navigator.userAgent;
    const match = list => list.find(([pattern]) => pattern.test(ua))?.[1];
    const system = match([[/Android/, 'Android'], [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Windows/, 'Windows'], [/CrOS/, 'Chromebook'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]);
    const browser = window.SocialAndroid ? 'Social app'
        : match([[/SamsungBrowser/, 'Samsung Internet'], [/Edg/, 'Edge'], [/OPR/, 'Opera'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]) || 'Browser';
    return browser + (system ? ' on ' + system : '');
}

// Records this device. Returns true when it was logged out from another one and is now signed out.
// Any failure lets the member in: this must never stand between them and their account.
let rajanDeviceChecked = 0;
async function checkRajanDevice(user, devices = {}) {
    try {
        rajanDeviceChecked = Date.now();
        const id = rajanDeviceId(), mine = devices[id], ref = db.collection('users').doc(user.uid);
        // A login made after the request is a new one and stays.
        if (mine?.out && rajanTimeValue(mine.out) > Date.parse((await user.getIdTokenResult()).authTime)) {
            await forgetRajanDevice(user.uid);
            // Keeps the sign-out from reloading the page before its message is read.
            rajanAuthActionInProgress = true;
            await signOutRajanHere();
            alert('Aapke doosre device se yahan logout kiya gaya hai. Dobara Login karein.');
            window.location.reload();
            return true;
        }
        const {serverTimestamp, delete: remove} = firebase.firestore.FieldValue;
        // Only the request that was seen here is cleared. This write can wait for a connection for hours,
        // and a newer request to log out must not be lost with it.
        const entry = 'devices.' + id, change = {[entry + '.name']: rajanDeviceName(), [entry + '.seen']: serverTimestamp()};
        if (mine?.out) change[entry + '.out'] = remove();
        // Keep the list short: forget the ones that have not been used for the longest time.
        Object.entries(devices).filter(([key, device]) => key !== id && !device.out)
            .sort((a, b) => rajanTimeValue(b[1].seen) - rajanTimeValue(a[1].seen)).slice(14)
            .forEach(([key]) => { change['devices.' + key] = remove(); });
        ref.update(change).catch(error => console.warn('Device list:', error));
    } catch (error) { console.warn('Device check:', error); }
    return false;
}
async function forgetRajanDevice(uid) {
    // Offline writes wait for a connection, and log out must not wait with them.
    await Promise.race([
        db.collection('users').doc(uid).update({['devices.' + rajanDeviceId()]: firebase.firestore.FieldValue.delete()}).catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 2000))
    ]);
}
async function signOutRajanHere() {
    clearRajanDrafts();
    void forgetRajanSharedVideo();
    stopRajanPostsListener();
    forgetRajanTaste();
    await auth.signOut();
    leaveRajanAccount();
    await clearRajanStart();
    window.history.replaceState(null, '', window.location.pathname);
}
document.addEventListener('visibilitychange', async () => {
    const user = auth.currentUser;
    if (document.hidden || !user?.emailVerified || !rajanDeviceChecked || Date.now() - rajanDeviceChecked < 900000) return;
    rajanDeviceChecked = Date.now();
    try {
        // The phone may not have a connection yet. An old list would hide a request to log out.
        const latest = await rajanServerDoc(db.collection('users').doc(user.uid));
        if (auth.currentUser?.uid !== user.uid || !latest.exists) return;
        if (!await checkRajanDevice(user, latest.data().devices)) refreshRajanMe(user.uid, latest.data());
    } catch (error) { console.warn('Device check:', error); }
});

async function devicesPanel() {
    const user = rajanSocialUser();
    const view = panel('Logged-in devices');
    const list = element('div');
    view.append(element('p', 'Devices where your account was opened since this list was added.', 'muted note-hint'), list,
        element('p', 'A device you log out here closes your account the next time Social is opened on it. Lost a phone, or see one that is not yours? Change your password too: that ends the login on every device within an hour.', 'muted note-hint'),
        rajanSocialButton('Change password', () => sendRajanPasswordLink()));
    const draw = async () => {
        const devices = Object.entries((await loadRajanMe(true)).devices || {})
            .sort((a, b) => rajanTimeValue(b[1].seen) - rajanTimeValue(a[1].seen));
        list.replaceChildren(...devices.map(([id, device]) => {
            const here = id === rajanDeviceId();
            const row = element('div', null, 'rs-row device-row');
            const text = element('span', null, 'set-text');
            const seen = rajanTimeValue(device.seen);
            text.append(element('strong', String(device.name || 'Device').slice(0, 60)), element('small', here ? 'This device'
                : device.out ? 'Will be logged out when it opens Social'
                : 'Last opened ' + (seen ? new Date(seen).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'}) : 'recently')));
            row.append(text);
            if (!here && !device.out) row.append(rajanSocialButton('Log out', async () => {
                await db.collection('users').doc(user.uid).update({['devices.' + id + '.out']: firebase.firestore.FieldValue.serverTimestamp()});
                await draw();
            }));
            return row;
        }));
        if (!devices.length) list.append(element('p', 'Could not load. Check your connection.', 'empty'));
    };
    await draw();
}

// ================= FIRST TOUR =================
// A card above the navigation that points at one button of the screen at a time. The app stays usable behind it.

const RAJAN_TOUR = [
    ['Home', 'Welcome to Social!', 'Home shows photos, shorts and stories from members.'],
    ['Shorts', 'Shorts', 'Watch short videos. Swipe up for the next one.'],
    ['Create', 'Share something', 'Tap + at the top to share a photo, a short or a story.'],
    ['Chats', 'Chats', 'Private messages. People you do not follow wait under Requests.'],
    ['You', 'You', 'Your profile and settings. Add a photo so friends can find you.']
];
function startRajanTour(again) {
    const user = auth.currentUser, key = 'rajan_tour:' + user?.uid;
    // Only for new accounts, once.
    if (!again && (localStorage.getItem(key) || !(Date.now() - Date.parse(user?.metadata?.creationTime) < 3 * 86400000))) return;
    const nav = document.querySelector('.bottom-nav');
    if (!nav) return;
    localStorage.setItem(key, '1');
    document.querySelector('.tour')?.remove();
    const card = element('aside', null, 'tour');
    card.setAttribute('aria-label', 'Tour');
    const buttons = () => [...document.querySelectorAll('.top-bar > button, .bottom-nav button')];
    const spot = button => buttons().forEach(node => node.classList.toggle('tour-spot', node === button));
    const end = () => { spot(null); card.remove(); };
    const show = step => {
        if (step === RAJAN_TOUR.length) return end();
        const [name, title, text] = RAJAN_TOUR[step];
        spot(buttons().find(node => (node.getAttribute('aria-label') || node.textContent.trim()).endsWith(name)));
        const body = element('div');
        body.setAttribute('role', 'status');
        body.append(element('strong', title), element('p', text));
        const row = element('div', null, 'tour-row');
        const next = rajanSocialButton(step === RAJAN_TOUR.length - 1 ? 'Done' : 'Next', () => show(step + 1));
        next.className = 'primary';
        row.append(element('small', step + 1 + ' of ' + RAJAN_TOUR.length, 'muted'), rajanSocialButton('Skip', end), next);
        card.replaceChildren(body, row);
    };
    show(0);
    document.body.append(card);
}
