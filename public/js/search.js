// Search for people, photos and Shorts.
// Firestore cannot search inside text. So this phone keeps a small list with only the words of the newest
// photos and Shorts (no pictures), and searches in that. The first search downloads the list, later ones ask
// only for what is new. Every entry costs one read of the free daily limit, so older ones come on request.

// ================= MATCHING WORDS =================

// One form for the same letters: small, without accents, and without the fancy fonts of some captions.
function rajanPlain(text) {
    return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f\u093c\u200c\u200d]/g, '').toLowerCase();
}
function rajanWordsOf(text) {
    const words = rajanPlain(text).split(/[^\p{L}\p{M}\p{N}_]+/u).filter(Boolean);
    return [...new Set(words.flatMap(word => word.includes('_') ? [word, ...word.split('_').filter(Boolean)] : word))];
}

const RAJAN_LETTERS = (() => {
    const pairs = (letters, latin) => [...letters].map((letter, i) => [letter, latin.split(' ')[i]]);
    return {
        consonants: new Map(pairs('कखगघङचछजझञटठडढणतथदधनपफबभमयरलवशषसह',
            'k kh g gh n ch ch j jh n t th d dh n t th d dh n p ph b bh m y r l v sh sh s h')),
        vowels: new Map(pairs('अआइईउऊऋएऐओऔऑऍ', 'a aa i ii u uu ri e ai o au o e')),
        signs: new Map(pairs('ािीुूृेैोौॉॅ', 'aa i ii u uu ri e ai o au o e'))
    };
})();
// Hindi letters in the way people type them on an English keyboard.
function rajanLatin(word) {
    if (!/[\u0900-\u097f]/.test(word)) return word;
    const {consonants, vowels, signs} = RAJAN_LETTERS, letters = [...word];
    return letters.map((letter, i) => {
        if (consonants.has(letter)) return consonants.get(letter) + (signs.has(letters[i + 1]) || letters[i + 1] === '्' ? '' : 'a');
        if (letter === 'ं' || letter === 'ँ') return 'n';
        if (letter >= '०' && letter <= '९') return String(letter.charCodeAt(0) - 0x966);
        return vowels.get(letter) || signs.get(letter) || (/[\u0900-\u097f]/.test(letter) ? '' : letter);
    }).join('');
}
// How a word sounds, roughly, so that नाच, nach and naach are the same.
const rajanSounds = new Map();
function rajanSound(word) {
    let sound = rajanSounds.get(word);
    if (sound === undefined) {
        sound = rajanLatin(word).replace(/chh?/g, 'C').replace(/c(?=[eiy])/g, 's').replace(/ck?|q/g, 'k').replace(/x/g, 'ks')
            .replace(/ph/g, 'f').replace(/([kgtdbsj])h/g, '$1').replace(/w/g, 'v').replace(/z/g, 'j').replace(/m(?=[pb])/g, 'n')
            .replace(/ee|ii/g, 'i').replace(/oo|uu/g, 'u').replace(/a+[iy]/g, 'e').replace(/[ao]u/g, 'o').replace(/y$/, 'i').replace(/(.)\1+/g, '$1');
        if (sound.length > 3) sound = sound.replace(/[ae]$/, '');
        if (rajanSounds.size > 20000) rajanSounds.clear();
        rajanSounds.set(word, sound);
    }
    return sound;
}
// Whether one word becomes the other with at most this many wrong, missing, extra or swapped letters.
function rajanNearly(a, b, most) {
    if (Math.abs(a.length - b.length) > most) return false;
    let before, last = Array.from({length: b.length + 1}, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        for (let j = 1; j <= b.length; j++) {
            row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
        }
        if (Math.min(...row) > most) return false;
        before = last;
        last = row;
    }
    return last[b.length] <= most;
}
// 0: no match. An exact word counts most and a spelling mistake least.
function rajanWordScore(asked, word) {
    if (word === asked) return 10;
    if (word.startsWith(asked)) return 7;
    const sound = rajanSound(asked), other = rajanSound(word);
    if (sound.length > 2 && sound === other) return 6;
    if (asked.length > 2 && word.includes(asked)) return 4;
    if (sound.length > 2 && other.startsWith(sound)) return 3;
    // लड़की is written ladki, without the a that the letters have.
    const short = sound.replace(/(?!^)a/g, '');
    if (short.length > 3 && short === other.replace(/(?!^)a/g, '')) return 3;
    return asked.length > 4 && asked[0] === word[0] && rajanNearly(asked, word, asked.length > 7 ? 2 : 1) ? 2 : 0;
}

// Words that say what kind of thing is wanted, and small words that say nothing.
const RAJAN_ASKS = {
    reels: 'video videos vedio reel reels short shorts clip clips वीडियो विडियो रील शॉर्ट शॉर्ट्स',
    posts: 'photo photos foto pic pics picture pictures image images फोटो तस्वीर',
    none: 'a an the of in on and for ka ke ki ko se me mein wala wale wali का के की को से में वाला वाले वाली और'
};
// {words, tag, member, kind, text}: what the member wrote, ready for the search.
function readRajanSearch(text) {
    const plain = rajanPlain(text).trim(), tag = plain.startsWith('#'), member = plain.startsWith('@');
    let words = plain.split(/[^\p{L}\p{M}\p{N}_]+/u).filter(Boolean), kind = '';
    if (!tag && !member) {
        const is = (word, name) => RAJAN_ASKS[name].split(' ').map(rajanPlain).includes(word);
        const rest = words.filter(word => !is(word, 'reels') && !is(word, 'posts') && !is(word, 'none'));
        // "video" alone is a word like any other.
        if (rest.length) {
            kind = ['reels', 'posts'].find(name => words.some(word => is(word, name))) || '';
            words = rest;
        }
    }
    return {words, tag, member, kind, text: words.join(' ')};
}

// An entry of the word list, from the fields of a photo or Short.
function rajanWordEntry(kind, id, data, time) {
    // The credit under the free videos is the same on all of them, and nobody searches for links.
    const caption = String(data.caption || '').replace(/^Video: .*Wikimedia Commons.*$/gm, '').replace(/https?:\/\/\S+/g, '');
    return {kind, id, time, uid: data.userId || '', user: data.username || '', name: data.displayName || '', caption: caption.trim().slice(0, 600),
        tags: String(data.hashtags || ''), more: [data.location, data.taggedPeople, data.audioName === 'Original Audio' ? '' : data.audioName].filter(Boolean).join(' ')};
}
function rajanTagsOf(entry) {
    return [...new Set([...(rajanPlain(entry.tags + ' ' + entry.caption).matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu))].map(found => found[1]))];
}
const rajanEntryWords = new WeakMap();
function rajanFieldsOf(entry) {
    let fields = rajanEntryWords.get(entry);
    if (!fields) {
        fields = {tags: rajanTagsOf(entry), user: rajanWordsOf(entry.user), name: rajanWordsOf(entry.name),
            caption: rajanWordsOf(entry.caption + ' ' + entry.tags), more: rajanWordsOf(entry.more)};
        rajanEntryWords.set(entry, fields);
    }
    return fields;
}
// Gives the points of one entry. Every word has to be found somewhere.
function rajanScorer({words, tag, member}) {
    const known = words.map(() => new Map());
    const best = (i, list) => list.reduce((most, word) => {
        let points = known[i].get(word);
        if (points === undefined) known[i].set(word, points = rajanWordScore(words[i], word));
        return Math.max(most, points);
    }, 0);
    return fields => {
        let total = 0;
        for (let i = 0; i < words.length; i++) {
            const points = tag ? Math.max(...fields.tags.map(name => name === words[i] ? 10 : name.startsWith(words[i]) ? 7 : 0), 0)
                : member ? best(i, fields.user)
                : Math.max(best(i, fields.tags) * 1.2, best(i, fields.caption), best(i, [...fields.user, ...fields.name]) * .9, best(i, fields.more) * .8);
            if (!points) return 0;
            total += points;
        }
        return words.length ? total / words.length : 0;
    };
}
function findRajanContent(entries, asked, kind = '') {
    const score = rajanScorer(asked);
    return entries.filter(entry => (!kind || entry.kind === kind) && (!asked.kind || entry.kind === asked.kind))
        .map(entry => ({entry, points: score(rajanFieldsOf(entry))})).filter(({points}) => points)
        .sort((a, b) => b.points - a.points || b.entry.time - a.entry.time).map(({entry}) => entry);
}
// people is [{uid, user, name}]. The ones the member follows come first among equals.
function findRajanPeople(people, asked, follows = []) {
    if (asked.tag) return [];
    const whole = asked.words.join(''), plain = text => rajanPlain(text).replaceAll('_', '');
    const score = rajanScorer({words: asked.words, member: true});
    return people.map(person => {
        const user = plain(person.user), names = rajanWordsOf(person.user);
        // A username counts more than the same word in a real name.
        const points = Math.max(score({user: names}), asked.member ? 0 : score({user: [...names, ...rajanWordsOf(person.name)]}) * .8, user === plain(whole) ? 12 : user.startsWith(plain(whole)) ? 9.5 : 0);
        return {person, points: points && points + (follows.includes(person.uid) ? .5 : 0)};
    }).filter(({points}) => points).sort((a, b) => b.points - a.points || (a.person.user < b.person.user ? -1 : 1)).map(({person}) => person);
}

// ================= THE WORD LIST =================

const RAJAN_WORDS_PAGE = 200;
const RAJAN_WORDS_FIELDS = {
    posts: ['userId', 'displayName', 'username', 'caption', 'createdAt'],
    reels: ['userId', 'displayName', 'username', 'caption', 'hashtags', 'taggedPeople', 'location', 'audioName', 'createdAt']
};
// {uid, made, checked, lists: {posts: {entries, newest, last, ended}, reels: ...}}
let rajanWords = null;
let rajanWordsLoading = null;
const rajanWordsGone = new Set();
function forgetRajanWords(kind, id) {
    rajanWordsGone.add(kind + '/' + id);
    const list = rajanWords?.lists[kind];
    if (!list?.entries.some(entry => entry.id === id)) return;
    list.entries = list.entries.filter(entry => entry.id !== id);
    keepRajanWords();
}
function keepRajanWords() {
    const words = rajanWords;
    keepRajanCopy('words', () => words);
}
// What the phone has, without asking the server.
async function savedRajanWords() {
    const uid = auth.currentUser?.uid;
    if (rajanWords?.uid !== uid) {
        const saved = await readRajanCopy(uid, 'words');
        if (rajanWords?.uid !== uid) rajanWords = saved?.uid === uid && saved.lists ? saved : {uid, made: 0, checked: 0, lists: {}};
    }
    return rajanWords;
}
// Brings the list up to date, or adds older entries to it. Starts again after a week, because nothing tells this
// phone that somebody has deleted a photo or changed its caption.
function loadRajanWords(older = false) {
    if (rajanWordsLoading) return older ? rajanWordsLoading.catch(() => {}).then(() => loadRajanWords(true)) : rajanWordsLoading;
    const loading = (async () => {
        const words = await savedRajanWords(), now = Date.now();
        const again = now - words.made > 604800000;
        if (!older && !again && now - words.checked < 120000) return;
        const ask = async (kind, where, order) => {
            const page = await rajanFields(kind, RAJAN_WORDS_PAGE, RAJAN_WORDS_FIELDS[kind], where, order);
            return {page, full: page.length === RAJAN_WORDS_PAGE, entries: page.map(({id, fields}) =>
                rajanWordEntry(kind, id, rajanFieldValues(fields), Date.parse(fields.createdAt?.timestampValue) || 0))};
        };
        const place = ({path, fields}) => ({path, time: fields.createdAt.timestampValue});
        const lists = Object.fromEntries(await Promise.all(['posts', 'reels'].map(async kind => {
            const list = words.lists[kind];
            if (list?.newest && !again) {
                if (older) {
                    if (list.ended) return [kind, list];
                    const next = await ask(kind, undefined, {
                        orderBy: ['createdAt', '__name__'].map(fieldPath => ({field: {fieldPath}, direction: 'DESCENDING'})),
                        startAt: {values: [{timestampValue: list.last.time}, {referenceValue: list.last.path}], before: false}
                    });
                    return [kind, {...list, entries: [...list.entries, ...next.entries], last: next.page.length ? place(next.page.at(-1)) : list.last, ended: !next.full}];
                }
                const added = await ask(kind, {fieldFilter: {field: {fieldPath: 'createdAt'}, op: 'GREATER_THAN', value: {timestampValue: list.newest}}});
                if (!added.page.length) return [kind, list];
                // With a full page there can be more between it and the known ones, so the list starts from this page.
                if (!added.full) return [kind, {...list, entries: [...added.entries, ...list.entries], newest: place(added.page[0]).time}];
                return [kind, {entries: added.entries, newest: place(added.page[0]).time, last: place(added.page.at(-1)), ended: false}];
            }
            const first = await ask(kind);
            return [kind, {entries: first.entries, newest: first.page.length ? place(first.page[0]).time : '',
                last: first.page.length ? place(first.page.at(-1)) : null, ended: !first.full}];
        })));
        if (auth.currentUser?.uid !== words.uid) return;
        for (const [kind, list] of Object.entries(lists)) list.entries = list.entries.filter(entry => !rajanWordsGone.has(kind + '/' + entry.id));
        rajanWords = {uid: words.uid, made: again ? now : words.made, checked: older ? words.checked : now, lists};
        keepRajanWords();
    })();
    rajanWordsLoading = loading;
    const done = () => { if (rajanWordsLoading === loading) rajanWordsLoading = null; };
    loading.then(done, done);
    return loading;
}

// Everything that can be found now: the word list, and what Search and Home have already loaded.
// docs has the whole documents of those, so that they are not asked for again.
let rajanSearchShorts = [];
function rajanSearchable() {
    const entries = new Map(), docs = new Map();
    const key = (kind, id) => kind + '/' + id;
    const uid = auth.currentUser?.uid;
    if (!uid) return {docs, entries: []};
    if (rajanWords?.uid === uid)
        for (const list of Object.values(rajanWords.lists)) for (const entry of list.entries) entries.set(key(entry.kind, entry.id), entry);
    const loaded = [...(rajanFeed ? rajanFeedDocs(rajanFeed) : []).map(doc => ['posts', doc]),
        ...[...rajanSearchShorts, ...(rajanFeed?.shorts.docs || [])].map(doc => ['reels', doc])];
    for (const [kind, doc] of loaded) {
        docs.set(key(kind, doc.id), doc);
        const known = entries.get(key(kind, doc.id)), entry = rajanWordEntry(kind, doc.id, doc.data(), rajanPhotoTime(doc));
        if (known?.caption !== entry.caption) entries.set(key(kind, doc.id), entry);
    }
    return {docs, entries: [...entries.values()].filter(rajanMayFind)};
}
// Not what was deleted, and not what this member has muted, blocked or hidden.
function rajanMayFind({kind, id, uid, caption, tags}) {
    const {muted = {}, hiddenWords = []} = rajanSettings();
    return !rajanWordsGone.has(kind + '/' + id) && (uid === auth.currentUser?.uid || !(uid in muted || rajanBlocked(uid)
        || hiddenWords.some(word => (caption + ' ' + tags).toLowerCase().includes(word))));
}

// ================= TRENDING NOW =================
// What members watch and like most among the newest photos and Shorts. Everyone's views and likes count the same.
// Counting costs reads of the free daily limit, so the result is used for six hours.

const RAJAN_TREND = {newest: 15, liked: 10, shown: 8, hours: 6};
let rajanTrend = null;
let rajanTrendLoading = null;
// A like says more than a view, and what is new needs less of both.
function rajanTrendPoints({views, likes}, time, now = Date.now()) {
    return (views + likes * 4) / Math.pow(Math.max(0, now - time) / 86400000 + 1, .8);
}
async function savedRajanTrend() {
    const uid = auth.currentUser?.uid;
    if (rajanTrend?.uid !== uid) {
        const saved = await readRajanCopy(uid, 'trend');
        if (rajanTrend?.uid !== uid) rajanTrend = saved?.uid === uid && Array.isArray(saved.list) ? saved : {uid, at: 0, list: []};
    }
    return rajanTrend;
}
function loadRajanTrend() {
    return rajanTrendLoading ??= (async () => {
        const {uid, at} = await savedRajanTrend();
        if (Date.now() - at < RAJAN_TREND.hours * 3600000) return;
        const newest = async kind => {
            // With a word list, only what is new has to be asked for.
            if ((await savedRajanWords()).lists[kind]?.newest) {
                await loadRajanWords();
                return rajanWords.lists[kind].entries.slice(0, RAJAN_TREND.newest);
            }
            return (await rajanFields(kind, RAJAN_TREND.newest, RAJAN_WORDS_FIELDS[kind])).map(({id, fields}) =>
                rajanWordEntry(kind, id, rajanFieldValues(fields), Date.parse(fields.createdAt?.timestampValue) || 0));
        };
        const entries = (await Promise.all(['posts', 'reels'].map(newest))).flat();
        const root = 'projects/' + firebaseConfig.projectId + '/databases/(default)/documents/';
        const views = new Map();
        if (entries.length) for (const {found} of await askRajanServer('', 'batchGet', {documents: entries.map(({kind, id}) => root + kind + '/' + id + '/stats/views')}))
            if (found) views.set(found.name.slice(root.length), Number(found.fields?.count?.integerValue) || 0);
        const points = item => rajanTrendPoints(item, item.entry.time);
        // Likes are asked for one by one, so only for the ones that are watched most.
        const list = entries.map(entry => ({entry, views: views.get(entry.kind + '/' + entry.id + '/stats/views') || 0, likes: 0}))
            .sort((a, b) => points(b) - points(a) || b.entry.time - a.entry.time).slice(0, RAJAN_TREND.liked);
        await Promise.all(list.map(async item => { item.likes = await rajanCount(item.entry.kind + '/' + item.entry.id, 'likes'); }));
        if (auth.currentUser?.uid !== uid) return;
        const trend = rajanTrend = {uid, at: Date.now(), list: list.filter(item => points(item) > 0).sort((a, b) => points(b) - points(a)).map(({entry}) => entry)};
        keepRajanCopy('trend', () => trend);
    })().finally(() => { rajanTrendLoading = null; });
}
// One or two alone are no trend.
function rajanTrendRow(docs) {
    if (!auth.currentUser?.uid) return [];
    const list = rajanTrend?.uid === auth.currentUser?.uid ? rajanTrend.list.filter(rajanMayFind).slice(0, RAJAN_TREND.shown) : [];
    if (list.length < 3) return [];
    const row = element('div', null, 'trend-row');
    row.append(...list.map((entry, i) => {
        const item = element('div', null, 'trend-item');
        item.append(rajanFoundTile(entry, docs), element('b', String(i + 1)));
        return item;
    }));
    return [rajanSearchHead('Trending Now'), row];
}

// ================= PEOPLE =================

// Answers of the username directory. A longer beginning is looked up in the answer for a shorter one, if that was complete.
const rajanNameSearches = new Map();
async function askRajanPeople(start) {
    for (let size = start.length; size > 1; size--) {
        const known = rajanNameSearches.get(start.slice(0, size));
        if (known && Date.now() - known.at < 300000 && (size === start.length || known.people.length < 20))
            return known.people.filter(({user}) => user.startsWith(start));
    }
    const found = await db.collection('usernames').orderBy('username').startAt(start).endAt(start + '\uf8ff').limit(20).get();
    const people = found.docs.map(doc => ({uid: doc.data().uid, user: doc.data().username || doc.id, name: ''}));
    if (!found.metadata.fromCache) rajanNameSearches.set(start, {people, at: Date.now()});
    else if (!people.length) throw Object.assign(new Error('No connection'), {code: 'unavailable'});
    return people;
}
// A username has only small Latin letters, so राजन is looked up as rajan, and "Rajan Raj" as rajanraj and rajan_raj.
function rajanNameStarts({words, tag}) {
    if (tag) return [];
    const latin = words.map(word => word === rajanLatin(word) ? word : rajanLatin(word).replace(/aa/g, 'a').replace(/ii/g, 'i').replace(/uu/g, 'u').replace(/(..)a$/, '$1'));
    return [...new Set([latin.join(''), latin.join('_'), latin[0] || ''])].filter(name => /^[a-z0-9_]{2,20}$/.test(name));
}
// Members whose name is known from their photos and Shorts. This finds them by their real name too.
function rajanKnownPeople(entries) {
    const people = new Map();
    for (const {uid, user, name} of [...entries].sort((a, b) => b.time - a.time))
        if (uid && user && user !== RAJAN_LEFT && !people.has(uid)) people.set(uid, {uid, user: rajanHandles.get(uid) || user, name});
    for (const [uid, user] of rajanHandles) if (!people.has(uid)) people.set(uid, {uid, user, name: ''});
    return people;
}
function rajanPersonRow({uid, user, name}) {
    const item = element('div', null, 'person-row');
    const profile = rajanSocialButton('', () => publicCard(uid));
    profile.className = 'person';
    const text = element('span', null, 'person-text');
    text.append(rajanName(uid, user, '@'));
    if (name && rajanPlain(name) !== user) text.append(element('small', name));
    profile.append(rajanAvatar(user, uid), text);
    item.append(profile);
    if (uid !== auth.currentUser.uid) item.append(rajanSocialButton('Message', () => openChatWithUser(uid, user)));
    addRajanFollow(item, uid);
    return item;
}

// ================= LAST SEARCHES =================
// Only on this phone, for each account. Logging out removes them, see clearRajanDrafts().

const rajanSearchesKey = () => 'rajan_searches:' + auth.currentUser.uid;
function rajanSearches() {
    try { const list = JSON.parse(localStorage.getItem(rajanSearchesKey())); return Array.isArray(list) ? list : []; } catch { return []; }
}
function saveRajanSearches(list) {
    try { localStorage.setItem(rajanSearchesKey(), JSON.stringify(list.slice(0, 5))); } catch { /* Storage is full. */ }
}
function rememberRajanSearch() {
    const text = document.getElementById('searchInput')?.value.trim().slice(0, 60);
    if (!text || readRajanSearch(text).text.length < 2) return;
    saveRajanSearches([text, ...rajanSearches().filter(old => old.toLowerCase() !== text.toLowerCase())]);
}

// ================= SCREEN =================

function showSearch() {
    if (typeof stopRajanReelsListener === 'function') stopRajanReelsListener();
    if (typeof stopRajanChatListeners === 'function') stopRajanChatListeners();
    rajanAt("search", showHome);
    document.body.className = "home-page";
    document.body.innerHTML = `
      <header class="search-bar">
        <label class="search-pill">${rajanIcon('search')}
          <input id="searchInput" type="search" aria-label="Search people, photos and Shorts" placeholder="People, photos, Shorts" maxlength="100"
            autocapitalize="none" autocomplete="off" enterkeyhint="search" oninput="queueRajanSearch()">
        </label>
        <button type="button" id="searchGroups" aria-label="Groups" onclick="showGroups()" hidden>${rajanIcon('groups')}</button>
        <button type="button" aria-label="Saved" onclick="savedPanel()">${rajanIcon('bookmark')}</button>
      </header>
      <div class="set-tabs search-kinds" role="group" aria-label="Show">
        ${['All', 'People', 'Photos', 'Shorts'].map(kind => '<button type="button" aria-pressed="' + (kind === 'All') + '" onclick="filterRajanSearch(this)">' + kind + '</button>').join('')}
      </div>
      <div id="searchStart"></div>
      <div id="searchResults"></div>
      <p id="searchState" class="search-state" role="status" hidden></p>
      <section id="foundGrid" class="profile-grid" aria-label="Photos and Shorts found" hidden></section>
      <main id="exploreGrid" class="profile-grid"></main>
      ${rajanNav('Search')}
    `;
    const ad = rajanAdSpace('banner');
    if (ad) document.getElementById('foundGrid').before(ad);
    // Android may navigate here before Firebase restores a session or during sign-out.
    // Keep the shell and Back action available without reading another account's cache.
    if (!auth.currentUser?.uid) {
        rajanFound = null;
        document.getElementById('searchInput').disabled = true;
        document.getElementById('searchStart').textContent = 'Log in to search.';
        return;
    }
    showRajanGroupsButton(document.getElementById('searchGroups'));
    const input = document.getElementById('searchInput');
    input.onkeydown = event => {
        if (event.key !== 'Enter' || event.isComposing) return;
        rememberRajanSearch();
        input.blur();
        void searchUsers();
    };
    // Opening something from the results says that the search was a good one.
    for (const id of ['searchResults', 'foundGrid']) document.getElementById(id).addEventListener('click', rememberRajanSearch, true);
    rajanFound = {tiles: new Map(), shown: 12, text: '', people: [], failed: false};
    loadRajanMe();
    drawRajanSearchStart();
    Promise.all([savedRajanWords(), savedRajanTrend()]).then(drawRajanSearchStart);
    loadRajanExplore();
    loadRajanTrend().then(drawRajanSearchStart).catch(error => console.warn('Trending:', error));
}

// Last searches, what is trending and the hashtags that are used most, until something is written.
function drawRajanSearchStart() {
    const box = document.getElementById('searchStart');
    if (!box || !auth.currentUser?.uid || !rajanFound) return;
    box.hidden = !!document.getElementById('searchInput').value.trim() || rajanSearchKind() !== 'All';
    if (box.hidden) return;
    const use = text => () => {
        document.getElementById('searchInput').value = text;
        rememberRajanSearch();
        return searchUsers();
    };
    const rows = [], last = rajanSearches();
    if (last.length) {
        const clear = rajanSocialButton('Clear all', () => { saveRajanSearches([]); drawRajanSearchStart(); });
        rows.push(rajanSearchHead('Recent', clear), ...last.map(text => {
            const row = element('div', null, 'recent-row'), open = rajanSocialButton('', use(text)), drop = rajanSocialButton('', () => {
                saveRajanSearches(rajanSearches().filter(old => old !== text));
                drawRajanSearchStart();
            });
            open.innerHTML = rajanIcon('clock');
            open.append(element('span', text));
            drop.innerHTML = rajanIcon('close');
            drop.setAttribute('aria-label', 'Remove ' + text);
            row.append(open, drop);
            return row;
        }));
    }
    const {entries, docs} = rajanSearchable(), tags = new Map();
    rows.push(...rajanTrendRow(docs));
    for (const entry of entries) for (const tag of rajanTagsOf(entry)) tags.set(tag, (tags.get(tag) || 0) + 1);
    if (tags.size) {
        const line = element('div', null, 'tag-line');
        line.append(...[...tags].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([tag]) => rajanSocialButton('#' + tag, use('#' + tag))));
        rows.push(rajanSearchHead('Popular hashtags'), line);
    }
    box.replaceChildren(...rows);
}
function rajanSearchHead(text, button) {
    const head = element('div', null, 'search-head');
    head.append(element('h2', text), ...(button ? [button] : []));
    return head;
}

async function loadRajanExplore() {
    const grid = document.getElementById('exploreGrid');
    grid.append(element('p', 'Loading...', 'empty'));
    try {
        const feed = openRajanFeed();
        // What this device already has is shown at once. The current list follows.
        let shorts = await savedRajanList('shorts'), finished = false, started = false;
        rajanSearchShorts = shorts;
        shorts = shorts.slice(0, 12);
        const asked = db.collection('reels').orderBy('createdAt', 'desc').limit(12).get().then(snap => {
            shorts = snap.docs;
            rajanSearchShorts = shorts;
            if (started && grid.isConnected) paint();
        });
        if (shorts.length && feed.docs.size) asked.catch(error => console.warn('Explore:', error));
        else {
            await Promise.all([asked, feed.first]);
            if (feed.error) throw feed.error;
        }
        const tiles = new Map();
        const tileFor = (kind, doc) => {
            const key = kind + '/' + doc.id;
            if (!tiles.has(key)) {
                const tile = rajanMediaTile(kind, doc);
                if (tile) {
                    tile.dataset.kind = kind === 'posts' ? 'Photos' : 'Shorts';
                    markRajanContent(tile, doc.data().userId, [doc.data().caption, doc.data().hashtags].join(' '));
                }
                tiles.set(key, tile);
            }
            return tiles.get(key);
        };
        const paint = () => {
            started = true;
            const photos = rajanFeedDocs(feed).slice(0, 24);
            const oldest = photos.length ? rajanPhotoTime(photos.at(-1)) : 0;
            const items = [...photos.map(doc => ['posts', doc]), ...shorts.map(doc => ['reels', doc])]
                .map(([kind, doc]) => ({time: rajanPhotoTime(doc), tile: tileFor(kind, doc)})).filter(({tile}) => tile)
                .sort((a, b) => a.time === b.time ? 0 : b.time > a.time ? 1 : -1);
            // Shorts older than the photos so far wait, so that later photos do not move them.
            for (const {time, tile} of items) tile.toggleAttribute('data-waiting', !finished && time < oldest);
            grid.replaceChildren(...items.map(({tile}) => tile));
            if (!items.length) grid.append(element('p', 'No posts yet.', 'empty'));
            paintRajanExplore();
            drawRajanSearchStart();
        };
        while (grid.isConnected) {
            finished = feed.ended || !feed.docs.size || feed.docs.size >= 24;
            paint();
            if (finished) return;
            // The photos so far are from the last visit.
            if (!feed.ready && !feed.stale) { await feed.first; continue; }
            const before = feed.docs.size;
            try { await loadOlderRajanPhotos(feed, 6); }
            catch (error) { console.warn('Explore:', error); }
            if (feed.docs.size === before && !feed.ended) { finished = true; if (grid.isConnected) paint(); return; }
        }
    } catch (error) {
        grid.replaceChildren(element('p', rajanLoadError('Explore', error), 'empty'));
    }
}

function rajanSearchKind() {
    return document.querySelector('.search-kinds [aria-pressed=true]').textContent;
}
// Without a search, the tabs choose among the newest photos and Shorts.
function paintRajanExplore() {
    const grid = document.getElementById('exploreGrid'), kind = rajanSearchKind();
    grid.hidden = kind === 'People' || !!document.getElementById('searchInput').value.trim();
    let shown = 0;
    grid.querySelectorAll('[data-kind]').forEach(tile => {
        const match = kind === 'All' ? !('waiting' in tile.dataset) : kind === tile.dataset.kind;
        tile.classList.toggle('filtered', !match);
        if (match && !tile.hidden) shown++;
    });
    grid.querySelector('.no-match')?.remove();
    if (!shown && kind !== 'All' && grid.querySelector('[data-kind]'))
        grid.append(element('p', 'Nothing found in the newest ' + kind.toLowerCase() + '.', 'empty no-match'));
}
function filterRajanSearch(pressed) {
    document.querySelectorAll('.search-kinds button').forEach(tab => tab.setAttribute('aria-pressed', String(tab === pressed)));
    rajanFound.shown = 12;
    drawRajanSearch();
}

let rajanSearchTimer;
function queueRajanSearch() {
    clearTimeout(rajanSearchTimer);
    rajanSearchTimer = setTimeout(() => { if (document.getElementById('searchInput')) searchUsers(); }, 300);
}

// The results on screen. tiles keeps those that were drawn, so that a new answer does not load them again.
let rajanFound = null;
async function searchUsers() {
    clearTimeout(rajanSearchTimer);
    const input = document.getElementById('searchInput'), found = rajanFound;
    const text = input.value.trim(), asked = readRajanSearch(text), uid = auth.currentUser?.uid;
    if (!uid) { alert('Pehle login karein'); return; }
    if (text !== found.text) Object.assign(found, {text, people: [], failed: false, shown: 12});
    found.busy = asked.text.length > 1;
    // What this phone knows is shown at once.
    await savedRajanWords();
    found.follows ??= await readRajanCopy(uid, 'follows') || [];
    const current = () => input.isConnected && rajanFound === found && input.value.trim() === text;
    if (!current()) return;
    drawRajanSearch();
    if (!found.busy) return;
    const people = Promise.all(rajanNameStarts(asked).map(askRajanPeople)).then(lists => {
        if (!current()) return;
        found.people = lists.flat();
        drawRajanSearch();
    });
    const answers = await Promise.allSettled([people, loadRajanWords()]);
    for (const {reason} of answers) if (reason) console.warn('Search:', reason);
    if (!current()) return;
    found.busy = false;
    found.failed = answers.some(({status}) => status === 'rejected');
    drawRajanSearch();
}

function drawRajanSearch() {
    const input = document.getElementById('searchInput');
    if (!input) return;
    const found = rajanFound, asked = readRajanSearch(input.value), kind = rajanSearchKind(), written = !!input.value.trim();
    const results = document.getElementById('searchResults'), grid = document.getElementById('foundGrid'), state = document.getElementById('searchState');
    drawRajanSearchStart();
    paintRajanExplore();
    const say = (text, retry) => {
        state.hidden = !text;
        state.textContent = text;
        if (retry) state.append(' ', rajanSocialButton('Try again', () => searchUsers()));
    };
    results.hidden = grid.hidden = true;
    if (!written) return say(kind === 'People' ? 'Naam ya username likhein.' : '');
    if (asked.text.length < 2) return say('Kam se kam 2 letters likhein.');

    const {entries, docs} = rajanSearchable();
    let people = [], content = [];
    if (kind === 'All' || kind === 'People') {
        const known = rajanKnownPeople(entries);
        for (const person of found.people) known.set(person.uid, {...person, name: known.get(person.uid)?.name || ''});
        people = findRajanPeople([...known.values()].filter(({uid}) => !rajanBlocked(uid)), asked, found.follows);
    }
    if (kind !== 'People') content = findRajanContent(entries, asked, {Photos: 'posts', Shorts: 'reels'}[kind]);

    const few = kind === 'All' && people.length > 4 && content.length > 0;
    const list = people.slice(0, few ? 3 : 40), names = JSON.stringify([kind, few, list]);
    // A row asks for the face and the follow, so the rows stay when nothing has changed.
    if (results.dataset.names !== names) {
        results.dataset.names = names;
        const all = few && rajanSocialButton('See all', () => filterRajanSearch([...document.querySelectorAll('.search-kinds button')][1]));
        results.replaceChildren(...(list.length && kind === 'All' ? [rajanSearchHead('People', all)] : []), ...list.map(rajanPersonRow));
    }
    results.hidden = !list.length;

    const ended = ['posts', 'reels'].every(name => rajanWords?.lists[name]?.ended);
    const items = content.slice(0, found.shown).map(entry => rajanFoundTile(entry, docs));
    if (kind === 'All' && items.length) items.unshift(rajanSearchHead('Photos and Shorts'));
    if (content.length > found.shown) items.push(rajanMoreButton('Show more', () => { found.shown += 12; drawRajanSearch(); }));
    else if (kind !== 'People' && !found.busy && !found.failed && !ended) items.push(rajanMoreButton('Search older posts', async button => {
        button.textContent = 'Searching...';
        try { await loadRajanWords(true); found.shown += 12; }
        catch (error) { console.warn('Older posts:', error); found.failed = true; }
        if (grid.isConnected && rajanFound === found) drawRajanSearch();
    }));
    grid.replaceChildren(...items);
    grid.hidden = !items.length;
    if (found.busy) say(people.length || content.length ? '' : 'Searching...');
    else if (found.failed) say(people.length || content.length ? 'Kuch results load nahi hue.' : RAJAN_NOT_LOADED, true);
    else say(people.length || content.length ? '' : kind === 'People' ? 'Koi user nahi mila.' : 'Kuch nahi mila. Doosre shabd se dhoondhein.');
}
function rajanMoreButton(text, action) {
    const button = rajanSocialButton(text, action);
    button.className = 'profile-more';
    return button;
}
// A photo or Short in the results. Its picture is loaded when it comes on screen.
function rajanFoundTile(entry, docs) {
    const {kind, id} = entry, key = kind + '/' + id, {tiles} = rajanFound;
    if (tiles.has(key)) return tiles.get(key);
    const keep = node => { tiles.get(key)?.replaceWith(node); tiles.set(key, node); };
    const empty = element('div', null, 'profile-grid-item');
    const draw = doc => {
        const tile = doc?.exists !== false && doc && rajanMediaTile(kind, doc);
        if (!tile) {
            // Deleted, or not fit to be shown. The next one takes its place.
            forgetRajanWords(kind, id);
            setTimeout(drawRajanSearch);
            return;
        }
        tile.dataset.kind = kind === 'posts' ? 'Photos' : 'Shorts';
        markRajanContent(tile, doc.data().userId, [doc.data().caption, doc.data().hashtags].join(' '));
        keep(tile);
    };
    tiles.set(key, empty);
    if (docs.has(key)) draw(docs.get(key));
    else onFirstView(empty, async () => {
        try {
            if (kind === 'posts') await rajanGridPhoto(id, draw);
            else draw(await rajanContentDoc(kind, id));
        } catch (error) {
            console.warn('Search result:', error);
            const retry = rajanSocialButton('Try again', () => { const old = tiles.get(key); tiles.delete(key); old.replaceWith(rajanFoundTile(entry, docs)); });
            retry.className = 'profile-grid-item';
            keep(retry);
        }
    });
    return tiles.get(key);
}
