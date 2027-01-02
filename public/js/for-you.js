// The order of photos and Shorts: what a member likes first, what many members watch and like right now,
// and a place for new creators. "Latest first" in the settings turns it off.
// What the feed learns about a member stays on this phone. It is never sent anywhere, and logging out removes it.

// The ids are the ones a member can pick for their profile (users/{uid}.interests).
// A word of four letters or more also finds longer words that start with it.
const RAJAN_TOPIC_WORDS = {
    music: 'music song songs singer singing sing guitar piano drum beat melody bhajan gana gaana sangeet गाना गाने संगीत गीत भजन',
    dance: 'dance dancing dancer choreography bhangra garba naach nritya डांस नाच नृत्य',
    comedy: 'funny comedy joke jokes memes meme lol mazedaar mazak hasi हंसी हँसी मजाक मज़ाक कॉमेडी मज़ेदार मजेदार चुटकुला 😂 🤣',
    cricket: 'cricket ipl batting bowling wicket kohli dhoni rohit क्रिकेट विकेट',
    food: 'food cooking recipe chef tasty biryani pizza khana खाना रेसिपी स्वाद',
    travel: 'travel trip tour tourism vlog journey yatra safar यात्रा सफर सफ़र घूमना',
    tech: 'tech technology robot phone mobile coding computer software gadget android तकनीक रोबोट मोबाइल',
    gaming: 'game games gaming gamer bgmi pubg freefire minecraft esports गेम',
    fashion: 'fashion style outfit dress saree kurta फैशन फ़ैशन साड़ी',
    beauty: 'beauty makeup skincare hairstyle mehndi मेकअप मेहंदी',
    fitness: 'fitness gym workout yoga running exercise health फिटनेस जिम योग कसरत',
    art: 'art arts artist drawing painting sketch craft animation कला चित्र पेंटिंग कार्टून',
    education: 'education study learn learning school exam science knowledge padhai पढ़ाई शिक्षा विज्ञान ज्ञान',
    business: 'business startup money marketing finance shop stock vyapar व्यापार बिजनेस',
    movies: 'movie movies film films cinema bollywood hollywood actor trailer फिल्म फ़िल्म सिनेमा',
    nature: 'nature flower flowers sea waves mountain river rain snow sunset sunrise forest garden waterfall timelapse प्रकृति फूल समुद्र पहाड़ नदी बारिश बर्फ जंगल',
    sports: 'sport sports football kabaddi hockey badminton tennis olympics khel खेल फुटबॉल कबड्डी हॉकी',
    news: 'news breaking khabar samachar खबर ख़बर समाचार',
    photography: 'photography photographer camera photoshoot portrait फोटोग्राफी कैमरा',
    cars: 'car cars bike bikes motorcycle racing supercar gaadi गाड़ी कार बाइक',
    spiritual: 'spiritual bhakti mandir temple krishna shiva mahadev hanuman puja meditation prayer भक्ति मंदिर कृष्ण महादेव हनुमान पूजा',
    motivation: 'motivation motivational inspiration success mindset quotes सफलता प्रेरणा मोटिवेशन',
    family: 'family mother father baby wedding shaadi parivar परिवार शादी बच्चे',
    pets: 'pet pets dog dogs cat cats puppy kitten bird birds animal animals kutta billi parrot rabbit hamster कुत्ता कुत्ते पिल्ला बिल्ली पक्षी जानवर'
};
const RAJAN_TOPIC_LISTS = Object.entries(RAJAN_TOPIC_WORDS).map(([id, words]) => [id, words.split(' ')]);

// A creator is new with at most this many posts and fewer followers than this. One of their posts comes second,
// and then one in every five places.
const RAJAN_NEW = {posts: 10, followers: 100, days: 14, first: 1, every: 5};
const RAJAN_HEAT_MINUTES = 30;
const RAJAN_DAY = 86400000;

// ================= WHAT THE PHONE REMEMBERS =================
// likes: what the member likes, {key: [value, day]}. seen and no (not interested): {'reels/ID': day}.
// heat: {'reels/ID': [views, likes, minute]}. creators: {uid: [1 when new, day]}.

let rajanTasteKept = null, rajanTasteTimer, rajanHeatVersion = 0;
const rajanBoosted = new Set();
const rajanToday = () => Math.floor(Date.now() / RAJAN_DAY);
const rajanTasteKey = uid => 'rajan_taste:' + uid;

function rajanTaste() {
    const uid = auth.currentUser?.uid || '';
    if (rajanTasteKept?.uid === uid) return rajanTasteKept;
    saveRajanTaste();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(rajanTasteKey(uid))); } catch { /* It starts again. */ }
    rajanTasteKept = {likes: {}, seen: {}, no: {}, heat: {}, creators: {}, follows: [], ...saved, uid};
    rajanBoosted.clear();
    if (uid && !rajanFeedIsLatest()) void loadRajanTaste(rajanTasteKept);
    return rajanTasteKept;
}
async function loadRajanTaste(taste) {
    try {
        const saved = await readRajanCopy(taste.uid, 'follows');
        if (saved) taste.follows = saved;
        else if (taste.followsDay !== rajanToday()) { taste.follows = await rajanFollowedIds(); taste.followsDay = rajanToday(); }
        keepRajanTaste();
    } catch (error) { console.warn('Follows:', error); }
}
function keepRajanTaste() {
    clearTimeout(rajanTasteTimer);
    rajanTasteTimer = setTimeout(saveRajanTaste, 1500);
}
function saveRajanTaste() {
    clearTimeout(rajanTasteTimer);
    const taste = rajanTasteKept;
    if (!taste?.uid || taste.uid !== auth.currentUser?.uid) return;
    // Only the newest entries stay.
    const newest = (list, most, at) => Object.fromEntries(Object.entries(list).sort((a, b) => at(b[1]) - at(a[1])).slice(0, most));
    Object.assign(taste, {
        likes: newest(taste.likes, 250, ([value, day]) => day + Math.abs(value)),
        seen: newest(taste.seen, 600, day => day), no: newest(taste.no, 200, day => day),
        heat: newest(taste.heat, 200, ([, , minute]) => minute), creators: newest(taste.creators, 100, ([, day]) => day)
    });
    try { localStorage.setItem(rajanTasteKey(taste.uid), JSON.stringify(taste)); } catch { /* Storage is full. */ }
}
// Used when the member logs out, and by the button in the settings.
function forgetRajanTaste(uid = auth.currentUser?.uid) {
    clearTimeout(rajanTasteTimer);
    rajanTasteKept = null;
    rajanBoosted.clear();
    try { localStorage.removeItem(rajanTasteKey(uid)); } catch { /* There is nothing to remove. */ }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) saveRajanTaste(); });

// ================= LEARNING =================

// The author, hashtags and topics of a post.
function rajanTasteKeys({userId, caption, hashtags}) {
    // Free videos name their source below the caption. That says nothing about the topic.
    const text = (String(caption || '').split('\n\nVideo: ')[0].slice(0, 400) + ' ' + String(hashtags || ''))
        .toLowerCase().replace(/https?:\S+/g, ' ');
    const tags = [...new Set(text.match(/#[\p{L}\p{M}\p{N}_]+/gu))].slice(0, 8);
    const words = [...new Set(text.match(/[\p{L}\p{M}\p{N}]+|[😂🤣]/gu))];
    const topics = RAJAN_TOPIC_LISTS.filter(([, list]) => list.some(word =>
        words.some(said => said === word || word.length > 3 && said.startsWith(word)))).map(([id]) => id);
    return {author: 'u/' + userId, subjects: [...tags, ...topics.map(id => 't/' + id)], topics};
}
function rajanLiking(taste, key) {
    const [value, day] = taste.likes[key] || [0, 0];
    // Half of it is forgotten after three weeks.
    return value * 0.5 ** ((rajanToday() - day) / 21);
}
function learnRajanTaste(data, weight) {
    if (!rajanLearningAllowed()) return;
    if (!auth.currentUser || !data?.userId || data.userId === auth.currentUser.uid) return;
    const taste = rajanTaste(), {author, subjects} = rajanTasteKeys(data);
    for (const [key, share] of [[author, 1], ...subjects.map(key => [key, .7])])
        taste.likes[key] = [Math.round(100 * Math.max(-12, Math.min(12, rajanLiking(taste, key) + weight * share))) / 100, rajanToday()];
    keepRajanTaste();
}
function learnRajanFollow(uid, follows) {
    if (!rajanLearningAllowed()) return;
    const taste = rajanTaste();
    taste.follows = [...taste.follows.filter(id => id !== uid), ...(follows ? [uid] : [])];
    learnRajanTaste({userId: uid}, follows ? 4 : -4);
}
function seenRajanPost(kind, id) {
    if (!rajanLearningAllowed()) return;
    const taste = rajanTaste(), key = kind + '/' + id;
    if (taste.seen[key] === rajanToday()) return;
    taste.seen[key] = rajanToday();
    keepRajanTaste();
}
function rajanUnwanted(kind, id) { return kind + '/' + id in rajanTaste().no; }
function refuseRajanPost(kind, doc) {
    rajanTaste().no[kind + '/' + doc.id] = rajanToday();
    learnRajanTaste(doc.data(), -6);
    keepRajanTaste();
    document.querySelectorAll('article').forEach(card => {
        if (card.dataset.id !== doc.id) return;
        card.querySelectorAll('video').forEach(video => video.pause());
        card.dataset.unwanted = '';
        hideRajanContent(card);
    });
}
// Watching most of a Short counts as liking it a little. Swiping it away at once counts against it,
// but only in the player: on Home it may just have been between two photos.
function learnFromRajanVideo(card, video, doc, player) {
    let watched = 0, last = 0, steps = 0;
    video.addEventListener('timeupdate', () => {
        const passed = video.currentTime - last;
        last = video.currentTime;
        if (!(passed > 0 && passed < 1.5)) return;
        watched += passed;
        if (watched > 2) seenRajanPost('reels', doc.id);
        const enough = Math.min(video.duration * .8 || Infinity, 12);
        if (steps < 2 && watched >= enough * (steps ? 2.5 : 1)) { steps++; learnRajanTaste(doc.data(), 1.5); }
    });
    video.addEventListener('pause', () => {
        if (!player || steps || watched < .2 || watched > 2 || document.hidden || !card.isConnected || card.stoppedByTap || document.querySelector('dialog[open]')) return;
        steps = 2;
        seenRajanPost('reels', doc.id);
        learnRajanTaste(doc.data(), -.7);
    });
}

// ================= THE ORDER =================

// Both controls use the same device preference. Start in chronological order.
function rajanFeedIsLatest() {
    return globalThis.rajanDiscover ? rajanDiscover.state().smart !== true : rajanSettings().feedOrder === 'latest';
}
function refreshRajanOrder() {
    const feed = typeof rajanFeed !== 'undefined' && rajanFeed;
    if (feed) {
        feed.order = null;
        feed.ranked = false;
        feed.heated = 0;
        feed.shorts.rankedDocs = null;
    }
    rajanHeatVersion++;
    const current = rajanTasteKept;
    if (!rajanFeedIsLatest() && current?.uid && current.uid === auth.currentUser?.uid) void loadRajanTaste(current);
}
function rajanLearningAllowed() {
    return !globalThis.rajanDiscover || (!rajanFeedIsLatest() && !rajanDiscover.state().pauseFeedback);
}

function rajanInterest(taste, {author, subjects, topics}) {
    // Picked for the profile (smart-profile.js).
    const picked = (rajanMe?.uid === taste.uid && rajanMe.data.interests) || [];
    const values = subjects.map(key => rajanLiking(taste, key));
    const sum = rajanLiking(taste, author) + Math.max(0, ...values) + Math.min(0, ...values)
        + (topics.some(id => picked.includes(id)) ? 4 : 0) + (taste.follows.includes(author.slice(2)) ? 3 : 0);
    return Math.tanh(sum / 8);
}
// Views and likes for its age. A view is one member, so nobody can raise it by watching again.
function rajanHeat(taste, kind, {id, time}) {
    const [views, likes] = taste.heat[kind + '/' + id] || [0, 0];
    const hours = Math.max(0, Date.now() - time) / 3600000;
    return {count: views + likes, value: (views + 5 * likes) / (hours + 12) ** .7};
}

// items: [{id, time, data}]. Returns their ids, best first. The fixed ones stay in front, in the order given.
function rankRajanPosts(kind, items, fixed = []) {
    const taste = rajanTaste(), me = taste.uid, now = Date.now(), today = rajanToday();
    const byId = new Map(items.map(item => [item.id, item]));
    const ranked = fixed.filter(id => byId.has(id)), used = new Set(ranked);
    const rows = items.filter(({id}) => !used.has(id)).map(item => {
        const age = Math.max(0, now - item.time), key = kind + '/' + item.id;
        const unseen = !(key in taste.seen);
        return {
            ...item, owner: item.data.userId, heat: rajanHeat(taste, kind, item),
            // What the member has just shared is shown to them first.
            own: item.data.userId === me && (item.time === Infinity || age < 3600000),
            fresh: unseen && age < RAJAN_NEW.days * RAJAN_DAY && item.data.userId !== me && taste.creators[item.data.userId]?.[0] === 1,
            score: 1 / (1 + age / 3600000 / 36) + 1.2 * rajanInterest(taste, rajanTasteKeys(item.data))
                - (unseen ? 0 : 1.2 * 0.5 ** ((today - taste.seen[key]) / 5))
        };
    });
    const hottest = Math.max(...rows.map(row => row.heat.value), 0);
    // With only a few views nothing is popular yet.
    if (hottest) for (const row of rows) row.score += row.heat.value / hottest * Math.min(1, row.heat.count / 5);
    // The place of a new creator counts only what this ranking puts there, so the label tells the truth.
    for (const {id} of rows) rajanBoosted.delete(kind + '/' + id);
    const own = rows.filter(row => row.own).sort((a, b) => b.time - a.time || 0).map(({id}) => id);
    const left = rows.filter(row => !row.own).sort((a, b) => b.score - a.score || b.time - a.time || 0);
    const owners = ranked.map(id => byId.get(id).data.userId);
    while (left.length) {
        const recent = owners.slice(-3);
        let best = -1;
        if (ranked.length % RAJAN_NEW.every === RAJAN_NEW.first) {
            best = left.findIndex(row => row.fresh && !recent.slice(-1).includes(row.owner));
            if (best > 0) rajanBoosted.add(kind + '/' + left[best].id);
        }
        // Several posts in a row by the same member are spread out.
        if (best < 0) {
            let top = -Infinity;
            for (let i = 0; i < left.length && left[i].score > top; i++) {
                const score = left[i].score - .5 * recent.filter(owner => owner === left[i].owner).length;
                if (score > top) { top = score; best = i; }
            }
        }
        const [{id, owner}] = left.splice(best, 1);
        ranked.push(id);
        owners.push(owner);
    }
    paintRajanBoosts();
    return [...own, ...ranked];
}

// The screens sort by time. The best post gets the newest time of the list, the next one the second newest and so on,
// so that new photos, reposts and ads find their places as before.
function rajanRankTimes(ids, items) {
    const times = items.map(({time}) => time).sort((a, b) => a === b ? 0 : b > a ? 1 : -1);
    let before = Infinity;
    return new Map(ids.map((id, i) => {
        if (times[i] !== Infinity) times[i] = Math.min(times[i], before - .01);
        before = times[i];
        return [id, times[i]];
    }));
}
function rajanRankItem(doc) { return {id: doc.id, time: rajanPhotoTime(doc), data: doc.data()}; }
function rajanRankedDocs(kind, docs, fixed) {
    const wanted = docs.filter(doc => !rajanUnwanted(kind, doc.id));
    if (rajanFeedIsLatest()) return wanted.sort((a, b) => rajanPhotoTime(b) - rajanPhotoTime(a) || 0);
    const byId = new Map(wanted.map(doc => [doc.id, doc]));
    return rankRajanPosts(kind, wanted.map(rajanRankItem), fixed).map(id => byId.get(id));
}

// ================= WHAT IS POPULAR, AND WHO IS NEW =================

// Asks for the numbers that are missing or old, and tells whether the order may be different now.
// One read per post for views. Likes are counted only for the ten that are watched most.
async function loadRajanHeat(kind, items) {
    const uid = auth.currentUser?.uid;
    if (!uid || rajanFeedIsLatest() || navigator.onLine === false) return false;
    const taste = rajanTaste(), minute = Math.floor(Date.now() / 60000), key = id => kind + '/' + id;
    const old = items.filter(({id, time}) => time !== Infinity && !(minute - taste.heat[key(id)]?.[2] < RAJAN_HEAT_MINUTES)).slice(0, 100);
    const root = 'projects/' + firebaseConfig.projectId + '/databases/(default)/documents/';
    try {
        if (old.length) {
            const answer = await askRajanServer('', 'batchGet', {documents: old.map(({id}) => root + key(id) + '/stats/views')});
            for (const {id} of old) taste.heat[key(id)] = [0, taste.heat[key(id)]?.[1] || 0, minute];
            for (const {found} of answer) {
                const [, name] = /documents\/(\w+\/[^/]+)\/stats\/views$/.exec(found?.name) || [];
                if (taste.heat[name]) taste.heat[name][0] = Number(found.fields?.count?.integerValue) || 0;
            }
            const watched = old.filter(({id}) => taste.heat[key(id)][0] > 1)
                .sort((a, b) => rajanHeat(taste, kind, b).value - rajanHeat(taste, kind, a).value).slice(0, 10);
            await Promise.all(watched.map(async ({id}) => { taste.heat[key(id)][1] = await rajanCount(key(id), 'likes'); }));
        }
        const asked = await loadRajanCreators(taste, items);
        if (auth.currentUser?.uid !== uid || rajanTasteKept !== taste) return false;
        if (!old.length && !asked) return false;
        rajanHeatVersion++;
        keepRajanTaste();
        return true;
    } catch (error) {
        // The feed works without the numbers. The next visit asks again.
        console.warn('Popular posts:', error);
        return false;
    }
}
async function loadRajanCreators(taste, items) {
    const today = rajanToday(), counts = new Map();
    for (const {time, data: {userId}} of items)
        if (userId && userId !== taste.uid && Date.now() - time < RAJAN_NEW.days * RAJAN_DAY) counts.set(userId, (counts.get(userId) || 0) + 1);
    const unknown = [...counts].filter(([uid, count]) => count <= RAJAN_NEW.posts && !(taste.creators[uid]?.[1] === today))
        .sort((a, b) => a[1] - b[1]).slice(0, 6);
    await Promise.all(unknown.map(async ([uid]) => {
        const few = async (name, field, most) => await rajanCount('', name, [[field, uid]], most + 1) <= most;
        const fresh = await few('follows', 'followingId', RAJAN_NEW.followers - 1)
            && (await Promise.all(['posts', 'reels'].map(kind => rajanCount('', kind, [['userId', uid]], RAJAN_NEW.posts + 1))))
                .reduce((sum, count) => sum + count) <= RAJAN_NEW.posts;
        taste.creators[uid] = [fresh ? 1 : 0, today];
    }));
    return unknown.length;
}

// Tells why a post of somebody unknown stands so high.
function rajanBoostLabel(kind, id) {
    const label = element('span', 'New creator', 'promo-label boost-label');
    label.dataset.boost = kind + '/' + id;
    label.hidden = !rajanBoosted.has(label.dataset.boost);
    return label;
}
function paintRajanBoosts() {
    document.querySelectorAll('[data-boost]').forEach(label => { label.hidden = !rajanBoosted.has(label.dataset.boost); });
}

// ================= PHOTOS ON HOME =================
// Author, caption and time of the 30 newest photos arrive with the list of reposts, without the photos.
// They are put in order first, so only photos that are about to be shown are downloaded.

function orderRajanPhotos(feed, fixed = []) {
    if (!feed.metas || rajanFeedIsLatest()) { feed.order = null; return; }
    const items = feed.metas.filter(({id, data}) => !feed.deleted.has(id) && !rajanUnwanted('posts', id)
        && !rajanBlocked(data.userId) && !rajanIsMuted(data.userId));
    feed.gone.clear();
    feed.order = rajanRankTimes(rankRajanPosts('posts', items, fixed), items);
}
// On a later visit to Home the best of the photos that are already here come first, so nothing has to be waited for.
function reorderRajanPhotos(feed) {
    orderRajanPhotos(feed);
    if (!feed.order) return;
    const here = [...feed.order.keys()].filter(id => feed.docs.has(id) || feed.picked.has(id)).slice(0, RAJAN_FIRST_PHOTOS);
    orderRajanPhotos(feed, here);
}
function pickRajanPhoto(feed, id) {
    if (feed.docs.has(id) || feed.picked.has(id) || feed.gone.has(id)) return Promise.resolve();
    if (!feed.picking.has(id)) feed.picking.set(id, rajanPhotoDoc(id).then(doc => {
        if (doc.exists) feed.picked.set(id, doc);
        else feed.gone.add(id);
    }).catch(error => { feed.gone.add(id); console.warn('Photo:', error); }).then(() => { feed.picking.delete(id); }));
    return feed.picking.get(id);
}
// Once all of them are loaded, the list goes on by time with the photos that are older.
function settleRajanPicks(feed) {
    if (!feed.order || ![...feed.order.keys()].every(id => feed.docs.has(id) || feed.picked.has(id) || feed.gone.has(id) || feed.deleted.has(id))) return;
    for (const [id, doc] of feed.picked) if (!feed.deleted.has(id)) feed.docs.set(id, doc);
}
// The photos that stand first on Home now, for the next start.
function rajanTopPhotos(feed) {
    const docs = new Map([...feed.picked, ...feed.docs]);
    const time = doc => feed.order?.get(doc.id) ?? rajanPhotoTime(doc);
    return [...docs.values()].filter(doc => !feed.deleted.has(doc.id) && !rajanUnwanted('posts', doc.id))
        .sort((a, b) => time(a) === time(b) ? 0 : time(b) > time(a) ? 1 : -1);
}

// ================= SETTINGS =================

function feedPanel() {
    const view = panel('Your feed');
    const learned = element('p', null, 'muted note-hint');
    const paint = () => {
        const taste = rajanTaste();
        const names = Object.keys(taste.likes).filter(key => !key.startsWith('u/') && rajanLiking(taste, key) > 1)
            .sort((a, b) => rajanLiking(taste, b) - rajanLiking(taste, a)).slice(0, 8).map(key => key.replace('t/', ''));
        learned.textContent = names.length ? 'You seem to like: ' + names.join(', ') : 'Nothing learned yet. Like and watch a few posts first.';
    };
    const forget = rajanSocialButton('Forget what the feed learned', async () => {
        if (!confirm('Start again? Your likes and follows stay.')) return;
        forgetRajanTaste();
        globalThis.rajanDiscover?.change(d=>{delete d.weights;delete d.less;});
        refreshRajanOrder();
        paint();
    });
    paint();
    view.append(rajanChoices('Order of posts', [['', 'For you'], ['latest', 'Latest first']], rajanFeedIsLatest() ? 'latest' : '',
            feedOrder => {
                if (!rajanDiscover.change(d => {d.smart = feedOrder !== 'latest';})) throw Error('Could not save the order.');
                refreshRajanOrder();
            }),
        element('p', 'For you puts together what you like, what many members watch and like now, and posts by new creators. Latest first shows everything by time.', 'muted note-hint'),
        element('h3', 'Learned on this phone'), learned,
        element('p', 'It learns from your likes, comments, saves, reposts, follows and the Shorts you watch. This stays on this phone and is removed when you log out. To see less of something, tap the three dots on a post and choose Not interested.', 'muted note-hint'), forget);
}
// When a login has ended somewhere else, only the accounts that are still on this phone keep theirs.
function forgetOtherRajanTastes() {
    const uids = rajanAccounts().map(({uid}) => rajanTasteKey(uid));
    Object.keys(localStorage).filter(key => key.startsWith('rajan_taste:') && !uids.includes(key)).forEach(key => localStorage.removeItem(key));
}
