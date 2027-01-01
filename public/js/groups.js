// Groups that every member can find, read and join. Only people who joined can write in one.
// firestore.rules decides all of this (groups and groupMembers). Until those rules are published, groups stay hidden.

Object.assign(RAJAN_ICONS, {
    groups: '<circle cx="8.500" cy="8" r="3.500"/><path d="M2 19.500c0-3.600 2.600-5.500 6.500-5.500s6.500 1.900 6.500 5.500M15 4.800a3.500 3.500 0 0 1 0 6.400M17.500 14.500c2.800.5 4.500 2.200 4.500 5"/>'
});

const RAJAN_GROUP_TOPICS = [
    ['friends', 'Friends and chat'], ['study', 'Study'], ['work', 'Work and business'], ['music', 'Music and films'],
    ['sport', 'Sport and health'], ['games', 'Games'], ['tech', 'Technology'], ['art', 'Art and photos'],
    ['food', 'Food'], ['travel', 'Travel and places'], ['news', 'News'], ['other', 'Something else']
];
// Each language under its own name, so that everyone finds theirs. mul: a group in several languages.
const RAJAN_GROUP_LANGUAGES = [
    ['mul', 'All languages'], ['hi', 'हिन्दी'], ['en', 'English'], ['ar', 'العربية'], ['bn', 'বাংলা'], ['de', 'Deutsch'], ['es', 'Español'],
    ['fa', 'فارسی'], ['fr', 'Français'], ['gu', 'ગુજરાતી'], ['id', 'Indonesia'], ['it', 'Italiano'], ['ja', '日本語'], ['kn', 'ಕನ್ನಡ'], ['ko', '한국어'],
    ['ml', 'മലയാളം'], ['mr', 'मराठी'], ['ne', 'नेपाली'], ['or', 'ଓଡ଼ିଆ'], ['pa', 'ਪੰਜਾਬੀ'], ['pt', 'Português'], ['ru', 'Русский'], ['sw', 'Kiswahili'],
    ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['th', 'ไทย'], ['tr', 'Türkçe'], ['ur', 'اردو'], ['vi', 'Tiếng Việt'], ['zh', '中文']
];
// Suggestions only, any city can be written. One spelling for each helps people of a city to find the same groups.
const RAJAN_GROUP_CITIES = ['Agra', 'Ahmedabad', 'Amritsar', 'Bengaluru', 'Bhopal', 'Bhubaneswar', 'Chandigarh', 'Chennai', 'Dehradun', 'Delhi', 'Guwahati',
    'Hyderabad', 'Indore', 'Jaipur', 'Kanpur', 'Kochi', 'Kolkata', 'Lucknow', 'Mumbai', 'Nagpur', 'Patna', 'Pune', 'Raipur', 'Ranchi', 'Srinagar', 'Surat',
    'Varanasi', 'Visakhapatnam', 'Bangkok', 'Berlin', 'Cairo', 'Colombo', 'Dhaka', 'Dubai', 'Istanbul', 'Jakarta', 'Karachi', 'Kathmandu', 'Lagos', 'Lahore',
    'London', 'Madrid', 'Manila', 'Mexico City', 'Moscow', 'Nairobi', 'New York', 'Paris', 'Riyadh', 'Rome', 'São Paulo', 'Singapore', 'Sydney', 'Tokyo', 'Toronto'];
const RAJAN_GROUP_PAGE = 15;

// on stays false while the published Firestore rules are from before groups.
// mine: the ids of the groups this member is in.
let rajanGroups = {uid: null, on: false, at: 0, mine: new Set(), ready: Promise.resolve()};
let rajanGroupUnsub = null;
let rajanGroupsTab = 'world';

function rajanGroupRef(id) { return db.collection('groups').doc(id); }
function rajanGroupMemberRef(id, uid) { return db.collection('groupMembers').doc(id + '_' + uid); }
function rajanGroupLabel(list, key) { return list.find(([value]) => value === key)?.[1] || key; }
function rajanGroupMembersText(count) { return count + (count === 1 ? ' member' : ' members'); }

function loadRajanGroups(again) {
    const uid = auth.currentUser?.uid;
    if (!uid) return Promise.resolve();
    if (!again && rajanGroups.uid === uid && Date.now() - rajanGroups.at < 600000) return rajanGroups.ready;
    const known = rajanGroups.uid === uid ? rajanGroups : null;
    const next = rajanGroups = {uid, on: !!known?.on, at: Date.now(), mine: known?.mine || new Set(), ready: null};
    return next.ready = (async () => {
        try {
            next.mine = new Set((await everyRajanDoc(db.collection('groupMembers').where('uid', '==', uid))).map(doc => doc.data().groupId));
            next.on = true;
        } catch (error) {
            console.warn('Groups:', error);
            if (error.code === 'permission-denied') next.on = false;
            // The next visit asks again.
            else next.at = 0;
        }
    })();
}

// Shows a button once it is known that groups work.
function showRajanGroupsButton(button) {
    button.hidden = !(rajanGroups.on && rajanGroups.uid === auth.currentUser?.uid);
    loadRajanGroups().then(() => { button.hidden = !rajanGroups.on; });
}

// All answers to a query, page after page. Firestore sorts them by id, which needs no index of its own.
async function everyRajanDoc(query, most = 500) {
    const found = [];
    for (let last; found.length < most;) {
        const ordered = query.orderBy(firebase.firestore.FieldPath.documentId()).limit(100);
        const {docs} = await (last ? ordered.startAfter(last) : ordered).get({source: 'server'});
        found.push(...docs);
        if (docs.length < 100) break;
        last = docs.at(-1);
    }
    return found;
}

function stopRajanGroup() {
    const stop = rajanGroupUnsub;
    rajanGroupUnsub = null;
    stop?.();
}

// ================= JOIN, LEAVE, DELETE =================

// The total of a group and the entry of the member are saved together, or not at all.
function changeRajanGroupMember(batch, id, uid, by, more = {}) {
    const member = rajanGroupMemberRef(id, uid);
    if (by > 0) batch.set(member, {groupId: id, uid, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
    else batch.delete(member);
    batch.update(rajanGroupRef(id), {members: firebase.firestore.FieldValue.increment(by), changed: uid, ...more});
}

async function joinRajanGroup(id) {
    const {uid} = rajanSocialUser();
    const batch = db.batch();
    changeRajanGroupMember(batch, id, uid, 1);
    try { await batch.commit(); }
    catch (error) {
        if (error.code !== 'permission-denied' && error.code !== 'not-found') throw error;
        // Another phone of this member may have joined already.
        if (!(await rajanGroupMemberRef(id, uid).get({source: 'server'})).exists) throw new Error('You can\'t join this group.');
    }
    rajanGroups.mine.add(id);
}

// An owner who leaves hands the group to the one who has been in it longest. Returns false if nothing was changed.
async function leaveRajanGroup(id, ask = true) {
    const {uid} = rajanSocialUser();
    const group = await rajanGroupRef(id).get({source: 'server'});
    if (!group.exists) await rajanGroupMemberRef(id, uid).delete();
    else if (group.data().ownerId !== uid) {
        if (ask && !confirm('Leave "' + group.data().name + '"? Your posts stay until you delete them.')) return false;
        const batch = db.batch();
        changeRajanGroupMember(batch, id, uid, -1);
        await batch.commit();
    } else {
        const others = (await db.collection('groupMembers').where('groupId', '==', id).limit(100).get({source: 'server'})).docs.map(doc => doc.data())
            .filter(member => member.uid !== uid).sort((a, b) => rajanTimeValue(a.createdAt) - rajanTimeValue(b.createdAt));
        if (!others.length) {
            if (ask && !confirm('You are the only one in this group. If you leave, it is deleted with its posts.')) return false;
            await deleteRajanGroup(id);
        } else {
            const next = others[0].uid;
            if (ask && !confirm('You own this group. If you leave, @' + (await handleFor(next) || 'unknown') + ' becomes the owner. Leave?')) return false;
            const batch = db.batch();
            changeRajanGroupMember(batch, id, uid, -1, {ownerId: next});
            await batch.commit();
        }
    }
    rajanGroups.mine.delete(id);
    return true;
}

// The posts go first: while the group is there, a deletion that broke off can be started again.
async function deleteRajanGroup(id) {
    const group = rajanGroupRef(id);
    const byId = query => query.orderBy(firebase.firestore.FieldPath.documentId());
    for (const name of ['replies', 'hearts', 'live', 'here', 'bans']) await deleteRajanFound(byId(group.collection(name)), 30);
    await deleteRajanFound(byId(group.collection('posts')), 30, doc => 'ratio' in doc.data() && group.collection('photos').doc(doc.id).delete());
    await group.delete();
    rajanGroups.mine.delete(id);
    await deleteRajanFound(byId(db.collection('groupMembers').where('groupId', '==', id)), 30);
}

async function deleteRajanGroupPost(groupId, postId) {
    const group = rajanGroupRef(groupId);
    for (const name of ['replies', 'hearts']) await deleteRajanFound(group.collection(name).where('postId', '==', postId)
        .orderBy(firebase.firestore.FieldPath.documentId()), 30);
    const post = group.collection('posts').doc(postId);
    const batch = db.batch();
    if ('ratio' in ((await post.get()).data() || {})) batch.delete(group.collection('photos').doc(postId));
    batch.delete(post);
    await batch.commit();
}

// Everything a member has in groups, for account-delete.js. They may have left a group and still have posts there.
async function deleteRajanGroupData(uid) {
    let groups;
    try { groups = await everyRajanDoc(db.collection('groups'), Infinity); }
    catch (error) {
        // Rules from before groups do not know them, and then there is nothing to delete.
        if (error.code === 'permission-denied') return;
        throw error;
    }
    await inRajanGroups(groups, 5, async group => {
        const own = (name, field) => everyRajanDoc(group.ref.collection(name).where(field, '==', uid), Infinity);
        for (const post of await own('posts', 'userId')) await deleteRajanGroupPost(group.id, post.id);
        await deleteRajanRefs([...await own('replies', 'userId'), ...await own('hearts', 'uid'), ...await own('live', 'userId')].map(doc => doc.ref));
        const here = await group.ref.collection('here').doc(uid).get({source: 'server'});
        if (here.exists) await here.ref.delete();
        const ban = await group.ref.collection('bans').doc(uid).get({source: 'server'});
        if (ban.exists) await ban.ref.delete();
    });
    for (const member of await everyRajanDoc(db.collection('groupMembers').where('uid', '==', uid), Infinity)) await leaveRajanGroup(member.data().groupId, false);
    const named = await everyRajanDoc(db.collection('groups').where('changed', '==', uid), Infinity);
    await inRajanGroups(named, 5, group => group.ref.update({changed: firebase.firestore.FieldValue.delete()}));
}

// ================= BLOCKED GROUPS =================
// A blocked group is hidden from this member only. People in it are blocked one by one, like everywhere.

function rajanBlockedGroups() { return rajanSettings().blockedGroups || {}; }
function rajanGroupHidden(doc) {
    return doc.id in rajanBlockedGroups() || rajanBlocked(doc.data().ownerId);
}
async function setRajanGroupBlocked(id, name) {
    await loadRajanMe(true);
    // Without the current list a save would drop the others.
    if (!rajanMe || rajanMe.failed) throw new Error('Check your connection and try again.');
    await saveRajanSettings(settings => {
        const blockedGroups = {...settings.blockedGroups};
        if (name) blockedGroups[id] = name;
        else delete blockedGroups[id];
        return {blockedGroups};
    });
}
async function blockRajanGroup(id, name) {
    if (Object.keys(rajanBlockedGroups()).length >= 100) throw new Error('You can block up to 100 groups.');
    if (!confirm('Block the group "' + name + '"? You leave it and do not see it any more. Nobody is told.')) return;
    if (rajanGroups.mine.has(id) && !await leaveRajanGroup(id, false)) return;
    await setRajanGroupBlocked(id, name);
    showGroups();
}
// A part of the Blocked panel in Settings.
function rajanBlockedGroupsBox() {
    const box = element('div');
    const draw = () => {
        const groups = Object.entries(rajanBlockedGroups());
        box.hidden = !groups.length;
        box.replaceChildren(element('h3', 'Groups'), ...groups.map(([id, name]) => {
            const row = element('div', null, 'rs-row');
            const text = element('span', null, 'person');
            text.append(rajanGroupPicture(name), element('strong', name));
            row.append(text, rajanSocialButton('Unblock', async () => { await setRajanGroupBlocked(id); draw(); }));
            return row;
        }));
    };
    draw();
    return box;
}

// ================= THE LIST OF GROUPS =================

function rajanGroupPicture(name) {
    const node = rajanAvatar(name);
    node.classList.add('group-picture');
    return node;
}

function rajanGroupSelect(label, choices, value, any) {
    const select = element('select');
    select.setAttribute('aria-label', label);
    for (const [key, text] of any ? [['', any], ...choices] : choices) {
        const option = element('option', text);
        option.value = key;
        select.append(option);
    }
    select.value = value;
    return select;
}

// A box for a city. The phone's location is never asked for.
function rajanCityInput(label, value) {
    const input = element('input');
    input.maxLength = 60;
    input.value = value || '';
    input.placeholder = 'City';
    input.dir = 'auto';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', label);
    input.setAttribute('list', 'rajanCities');
    const list = element('datalist');
    list.id = 'rajanCities';
    for (const city of RAJAN_GROUP_CITIES) list.append(Object.assign(element('option'), {value: city}));
    const box = element('div');
    box.append(input, list);
    return {box, value: () => input.value.trim().replace(/\s+/g, ' ')};
}
const rajanCityKey = city => city.toLowerCase().slice(0, 80);

// The city is part of the private settings. Nobody else sees it.
function rajanCityPanel(done) {
    const view = panel('Your city');
    const city = rajanCityInput('Your city', rajanSettings().city);
    const save = rajanSocialButton('Save', async () => {
        await saveRajanSettings({city: city.value()});
        view.close();
        return done();
    });
    save.className = 'primary';
    view.append(element('p', 'Write only the city or town, never your address. Only you see it, and Social does not use the location of your phone.', 'muted note-hint'), city.box, save);
}

// When this member last looked into a group. Kept on this phone.
const rajanGroupSeenKey = () => 'rajan_groups_seen:' + auth.currentUser?.uid;
function rajanGroupSeen() {
    try { return JSON.parse(localStorage.getItem(rajanGroupSeenKey())) || {}; } catch { return {}; }
}
function markRajanGroupSeen(id, time) {
    const seen = rajanGroupSeen();
    if (!(time > (seen[id] || 0))) return;
    try { localStorage.setItem(rajanGroupSeenKey(), JSON.stringify({...seen, [id]: time})); } catch { /* Only the dot stays. */ }
}

function rajanGroupRow(doc, mine) {
    const {name, topic, language, city, members, lastPostAt} = doc.data();
    const row = element('div', null, 'person-row group-row');
    const open = rajanSocialButton('', () => showGroup(doc.id));
    open.className = 'person';
    const text = element('span', null, 'person-text');
    const title = element('strong', name);
    title.dir = 'auto';
    text.append(title, element('small', rajanGroupMembersText(members) + ' · ' + (city ? city + ' · ' : '') + rajanGroupLabel(RAJAN_GROUP_TOPICS, topic) + ' · ' + rajanGroupLabel(RAJAN_GROUP_LANGUAGES, language)));
    open.append(rajanGroupPicture(name), text);
    row.append(open);
    if (!mine) {
        const join = rajanSocialButton('Join', async () => { await joinRajanGroup(doc.id); await showGroup(doc.id); });
        join.setAttribute('aria-label', 'Join ' + name);
        row.append(join);
    } else if (rajanTimeValue(lastPostAt) > (rajanGroupSeen()[doc.id] || 0)) {
        const dot = element('i', null, 'unread-dot');
        dot.setAttribute('role', 'img');
        dot.setAttribute('aria-label', 'New posts');
        open.append(dot);
    }
    return row;
}

async function myRajanGroups() {
    const ids = [...rajanGroups.mine], parts = [];
    while (ids.length) parts.push(ids.splice(0, 30));
    const found = (await Promise.all(parts.map(part => db.collection('groups')
        .where(firebase.firestore.FieldPath.documentId(), 'in', part).limit(30).get({source: 'server'})))).flatMap(snapshot => snapshot.docs);
    return found.sort((a, b) => rajanTimeValue(b.data().lastPostAt) - rajanTimeValue(a.data().lastPostAt));
}

// Firestore can only search the beginning of a name, so what was found before is searched for the words as well.
async function findRajanGroups(words, topic, language, known, city) {
    const all = db.collection('groups');
    const fits = ({name, about, ...data}) => (!city || data.cityKey === city) && (!topic || data.topic === topic) && (!language || data.language === language)
        && (name + ' ' + about).toLowerCase().includes(words);
    let queries;
    if (city) queries = [all.where('cityKey', '==', city).limit(100)];
    else if (words) queries = [all.orderBy('nameKey').startAt(words).endAt(words + '\uf8ff').limit(50)];
    else if (topic || language) {
        let query = all;
        if (topic) query = query.where('topic', '==', topic);
        if (language) query = query.where('language', '==', language);
        queries = [query.limit(100)];
    } else queries = [all.orderBy('members', 'desc').limit(50), all.orderBy('createdAt', 'desc').limit(20)];
    const snapshots = await Promise.all(queries.map(query => query.get({source: 'server'})));
    for (const doc of snapshots.flatMap(snapshot => snapshot.docs)) known.set(doc.id, doc);
    return [...known.values()].filter(doc => fits(doc.data()) && !rajanGroupHidden(doc))
        .sort((a, b) => b.data().members - a.data().members || rajanTimeValue(b.data().createdAt) - rajanTimeValue(a.data().createdAt));
}

async function showGroups() {
    stopRajanReelsListener();
    stopRajanChatListeners();
    if (!auth.currentUser) return;
    rajanAt('groups', showMessages);
    document.body.className = 'home-page';
    document.body.innerHTML = `
      <header class="top-bar chat-top">
        <button type="button" aria-label="Back" onclick="showMessages()">${rajanIcon('back')}</button>
        <h1>Groups</h1>
        <button type="button" aria-label="New group" onclick="rajanGroupForm()">${rajanIcon('plus')}</button>
      </header>
      <div class="set-tabs group-tabs" role="group" aria-label="Show">
        <button type="button" data-tab="world">World</button><button type="button" data-tab="nearby">Nearby</button>
      </div>
      <label class="search-pill">${rajanIcon('search')}
        <input id="groupSearch" type="search" aria-label="Search groups" placeholder="Search groups" autocomplete="off" maxlength="40">
      </label>
      <div id="groupFilters" class="group-filters"></div>
      <section id="myGroups" hidden></section>
      <div class="section-title"><h2 id="groupListTitle">Find groups</h2><button type="button" id="groupCity" hidden>Change city</button></div>
      <main id="groupList" aria-live="polite"><p class="empty">Loading...</p></main>
      ${rajanNav('')}
    `;
    const list = document.getElementById('groupList'), own = document.getElementById('myGroups');
    const search = document.getElementById('groupSearch');
    const topic = rajanGroupSelect('Topic', RAJAN_GROUP_TOPICS, '', 'Any topic');
    const language = rajanGroupSelect('Language', RAJAN_GROUP_LANGUAGES, '', 'Any language');
    document.getElementById('groupFilters').append(topic, language);
    const known = new Map();
    let version = 0, timer;
    const cityButton = document.getElementById('groupCity');
    const askCity = () => rajanCityPanel(() => { if (list.isConnected) return draw(); });
    cityButton.onclick = askCity;
    const tabs = [...document.querySelectorAll('.group-tabs button')];
    const paintTabs = () => tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.tab === rajanGroupsTab)));
    for (const tab of tabs) tab.onclick = () => { rajanGroupsTab = tab.dataset.tab; paintTabs(); return draw(); };
    paintTabs();
    const draw = async () => {
        const current = ++version, near = rajanGroupsTab === 'nearby';
        if (!rajanGroups.on) return;
        try {
            await Promise.all([rajanSafety.ready, loadRajanMe()]);
            if (current !== version || !list.isConnected) return;
            const city = near && rajanSettings().city || '';
            cityButton.hidden = !city;
            document.getElementById('groupListTitle').textContent = city ? 'Groups in ' + city : near ? 'Groups near you' : 'Find groups';
            if (near && !city) {
                const choose = rajanSocialButton('Choose your city', askCity);
                choose.className = 'primary group-start';
                list.replaceChildren(element('p', 'Choose your city to see its groups. Only you see what you choose.', 'empty'), choose);
                return;
            }
            const found = await findRajanGroups(search.value.trim().toLowerCase(), topic.value, language.value, known, city && rajanCityKey(city));
            if (current !== version || !list.isConnected) return;
            const others = found.filter(doc => !rajanGroups.mine.has(doc.id));
            list.replaceChildren(...others.map(doc => rajanGroupRow(doc)));
            if (others.length) return;
            const none = element('p', found.length ? 'You are in all of these groups.' : 'No group found.', 'empty');
            const start = rajanSocialButton('Start a group', () => rajanGroupForm());
            start.className = 'primary group-start';
            list.append(none, start);
        } catch (error) {
            if (current === version && list.isConnected) list.replaceChildren(element('p', rajanLoadError('Groups', error), 'empty'));
        }
    };
    topic.onchange = language.onchange = draw;
    search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { if (list.isConnected) void draw(); }, 300); };
    await loadRajanGroups(true);
    if (!list.isConnected) return;
    if (!rajanGroups.on && rajanGroups.at) {
        list.replaceChildren(element('p', 'Groups are not switched on yet. Please try again later.', 'empty'));
        return;
    }
    await Promise.all([draw(), myRajanGroups().then(docs => {
        if (!own.isConnected || !docs.length) return;
        const title = element('div', null, 'section-title');
        title.append(element('h2', 'Your groups'));
        own.replaceChildren(title, ...docs.map(doc => rajanGroupRow(doc, true)));
        own.hidden = false;
    }).catch(error => console.warn('Your groups:', error))]);
}

// A new group, or with group the details of one that exists.
function rajanGroupForm(group) {
    const user = rajanSocialUser(), before = group?.data();
    const view = panel(group ? 'Edit group' : 'New group');
    const form = element('form', null, 'group-form');
    const name = element('input');
    name.maxLength = 40;
    name.placeholder = 'Name of the group';
    name.setAttribute('aria-label', 'Name of the group');
    name.value = before?.name || '';
    const about = element('textarea');
    about.maxLength = 500;
    about.rows = 3;
    about.placeholder = 'What is it about? (optional)';
    about.setAttribute('aria-label', 'What is it about?');
    about.value = before?.about || '';
    name.dir = about.dir = 'auto';
    const topic = rajanGroupSelect('Topic', RAJAN_GROUP_TOPICS, before?.topic || 'friends');
    const language = rajanGroupSelect('Language', RAJAN_GROUP_LANGUAGES, before?.language || 'mul');
    const city = rajanCityInput('City (optional)', before ? before.city : rajanGroupsTab === 'nearby' && rajanSettings().city);
    const label = (text, field) => { const node = element('label', text); node.append(field); return node; };
    const rules = element('p', 'Everyone on Social can find this group, read its posts and see who is in it. You look after it: you can delete posts and remove people. The ', 'muted note-hint');
    rules.append(Object.assign(element('a', 'Terms'), {href: 'terms.html'}), ' apply here too.');
    const submit = element('button', group ? 'Save' : 'Create group', 'primary');
    submit.type = 'submit';
    form.append(name, about, label('Topic', topic), label('Language', language), label('City, if the group is for one place (optional)', city.box), rules, submit);
    form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        try {
            const title = name.value.trim().replace(/\s+/g, ' ');
            if (title.length < 3) throw new Error('The name needs at least 3 letters.');
            const data = {name: title, nameKey: title.toLowerCase().slice(0, 80), about: about.value.trim(), topic: topic.value, language: language.value, city: city.value(), cityKey: rajanCityKey(city.value())};
            if (group) await group.ref.update(data);
            const ref = group?.ref || db.collection('groups').doc();
            if (!group) {
                const time = firebase.firestore.FieldValue.serverTimestamp();
                await saveRajanCounted('groups', ref, {ownerId: user.uid, ...data, members: 1, createdAt: time, lastPostAt: time},
                    batch => batch.set(rajanGroupMemberRef(ref.id, user.uid), {groupId: ref.id, uid: user.uid, createdAt: time}));
                rajanGroups.mine.add(ref.id);
            }
            view.close();
            await showGroup(ref.id);
        } catch (error) { showRajanActionError(error); }
        finally { submit.disabled = false; }
    };
    view.append(form);
}

// ================= ONE GROUP =================

async function showGroup(id) {
    stopRajanReelsListener();
    stopRajanChatListeners();
    const user = auth.currentUser;
    if (!user) return;
    rajanAt('group=' + id, showGroups);
    document.body.className = 'home-page';
    document.body.innerHTML = `
      <header class="top-bar chat-top">
        <button type="button" aria-label="Back" onclick="showGroups()">${rajanIcon('back')}</button>
        <h1 dir="auto">Group</h1>
        <button type="button" id="groupMenu" aria-label="Group options" hidden>${rajanIcon('dots')}</button>
      </header>
      <section id="groupAbout" class="group-about"></section>
      <section id="groupWrite" class="group-write"></section>
      <main id="groupPosts"><p class="empty">Loading...</p></main>
      ${rajanNav('')}
    `;
    const box = document.getElementById('groupPosts');
    const here = () => box.isConnected && auth.currentUser?.uid === user.uid;
    const fail = text => { if (here()) box.replaceChildren(element('p', text, 'empty')); };
    let group, joined;
    try {
        await rajanSafety.ready;
        const [doc, member] = await Promise.all([rajanGroupRef(id).get({source: 'server'}), rajanGroupMemberRef(id, user.uid).get({source: 'server'}), loadRajanMe()]);
        group = doc;
        joined = member.exists;
    } catch (error) { return fail(error.code === 'permission-denied' ? 'Groups are not switched on yet. Please try again later.' : rajanLoadError('Group', error)); }
    if (!here()) return;
    rajanGroups.mine[joined ? 'add' : 'delete'](id);
    // A moderator has to see a group that was reported.
    if (!group.exists || (rajanGroupHidden(group) && !rajanSafety.moderator)) return fail('This group is not available.');
    const data = group.data(), owner = data.ownerId === user.uid;
    document.querySelector('.top-bar h1').textContent = data.name;

    const about = document.getElementById('groupAbout');
    const head = element('div', null, 'group-head'), facts = element('div');
    const members = rajanSocialButton(rajanGroupMembersText(data.members), () => rajanGroupMembersPanel(group));
    members.className = 'group-members';
    facts.append(members, element('small', (data.city ? data.city + ' · ' : '') + rajanGroupLabel(RAJAN_GROUP_TOPICS, data.topic) + ' · ' + rajanGroupLabel(RAJAN_GROUP_LANGUAGES, data.language), 'muted'));
    head.append(rajanGroupPicture(data.name), facts);
    const share = () => shareRajanLink('Group: ' + data.name, RAJAN_SITE + '#group=' + id);
    const main = joined ? rajanSocialButton('Invite', share) : rajanSocialButton('Join', async () => { await joinRajanGroup(id); await showGroup(id); });
    main.className = joined ? 'group-button' : 'group-button primary';
    head.append(main);
    about.append(head);
    if (data.about) {
        const text = element('p', data.about, 'group-words');
        text.dir = 'auto';
        about.append(text);
    }

    const menuButton = document.getElementById('groupMenu');
    menuButton.hidden = false;
    menuButton.onclick = () => {
        const menu = panel(data.name);
        const options = element('div', null, 'menu-list');
        const option = (label, action, danger) => {
            options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
            if (danger) options.lastChild.classList.add('danger');
        };
        option('Share link', share);
        option('Members', () => rajanGroupMembersPanel(group));
        if (owner) {
            option('Edit group', () => rajanGroupForm(group));
            option('Removed people', () => rajanGroupBansPanel(id));
        } else if (rajanSafety.on) {
            option('Report', async () => openRajanReport('groups/' + id, data.ownerId, '@' + (await handleFor(data.ownerId) || 'unknown')));
            option('Block group', () => blockRajanGroup(id, data.name));
        }
        if (joined) option('Leave group', async () => { if (await leaveRajanGroup(id)) await showGroups(); }, true);
        if (owner) option('Delete group', async () => {
            if (!confirm('Delete "' + data.name + '" with all its posts for everyone? This cannot be undone.')) return;
            box.replaceChildren(element('p', 'Deleting...', 'empty'));
            stopRajanGroup();
            await deleteRajanGroup(id);
            await showGroups();
        }, true);
        menu.append(options);
    };

    const write = document.getElementById('groupWrite');
    if (joined) {
        const live = rajanSocialButton('', () => showGroupLive(id));
        live.className = 'set-row group-live';
        const text = element('span', 'Live chat', 'set-text'), people = element('small', 'Talk with the others right now');
        text.append(people);
        live.innerHTML = rajanIcon('chats');
        live.append(text);
        live.insertAdjacentHTML('beforeend', rajanIcon('next'));
        write.append(live, rajanGroupWriter(id));
        rajanPeopleHere(id).then(count => {
            live.classList.toggle('on', count > 0);
            if (count) people.textContent = rajanCountLabel(count) + (count === 1 ? ' person is' : ' people are') + ' here now';
        }).catch(() => {});
    }
    else write.append(element('p', 'Join the group to write, answer and like.', 'muted'));

    // The newest posts are live. Older ones come a page at a time.
    const older = new Map(), cards = new Map();
    let newest = null, ended = false;
    const more = rajanSocialButton('Show older posts', async () => {
        const last = [...newest, ...older.values()].reduce((a, b) => rajanPhotoTime(b) < rajanPhotoTime(a) ? b : a);
        const {docs} = await rajanGroupRef(id).collection('posts').orderBy('createdAt', 'desc').startAfter(last).limit(RAJAN_GROUP_PAGE).get({source: 'server'});
        docs.forEach(doc => older.set(doc.id, doc));
        ended = docs.length < RAJAN_GROUP_PAGE;
        draw();
    });
    more.className = 'group-button group-more';
    const removed = postId => { older.delete(postId); cards.delete(postId); if (newest) { newest = newest.filter(doc => doc.id !== postId); draw(); } };
    const draw = () => {
        const docs = new Map([...older, ...newest.map(doc => [doc.id, doc])]);
        const shown = [...docs.values()].sort((a, b) => rajanPhotoTime(b) - rajanPhotoTime(a) || 0).map(doc => {
            if (!cards.has(doc.id)) cards.set(doc.id, rajanGroupPost(group, doc, joined, () => removed(doc.id)));
            return cards.get(doc.id);
        });
        box.replaceChildren(...shown, ...(shown.length ? [] : [element('p', joined ? 'No posts yet. Write the first one.' : 'No posts yet.', 'empty')]));
        more.hidden = ended || docs.size < RAJAN_GROUP_PAGE;
        box.append(more);
    };
    rajanGroupUnsub = rajanGroupRef(id).collection('posts').orderBy('createdAt', 'desc').limit(RAJAN_GROUP_PAGE).onSnapshot(snapshot => {
        if (!here()) return stopRajanGroup();
        // A post that new ones push out of the live part stays on the screen.
        for (const {type, doc} of snapshot.docChanges()) {
            if (type !== 'removed') continue;
            if (snapshot.size < RAJAN_GROUP_PAGE || rajanPhotoTime(doc) > rajanPhotoTime(snapshot.docs.at(-1))) { older.delete(doc.id); cards.delete(doc.id); }
            else older.set(doc.id, doc);
        }
        newest = snapshot.docs;
        // A little more than the newest post: lastPostAt is from the same moment.
        if (joined) markRajanGroupSeen(id, Math.max(rajanTimeValue(data.lastPostAt), ...newest.map(doc => rajanTimeValue(doc.data().createdAt))));
        draw();
    }, error => fail(rajanLoadError('Posts', error)));
}

function rajanGroupWriter(id) {
    const form = element('div', null, 'group-writer');
    const text = element('textarea');
    text.maxLength = 2000;
    text.rows = 2;
    text.dir = 'auto';
    text.placeholder = 'Write to the group...';
    text.setAttribute('aria-label', 'Write to the group');
    restoreRajanDraft('group:' + id, text);
    text.addEventListener('input', () => keepRajanDraft('group:' + id, text.value));
    const file = element('input');
    file.type = 'file';
    file.accept = 'image/jpeg,image/png,image/webp,image/gif';
    file.hidden = true;
    const preview = element('div', null, 'group-preview');
    let photo = null, choosing = 0;
    const setPhoto = value => {
        photo = value;
        preview.replaceChildren();
        // While a file is chosen, an update of the app waits (update.js).
        if (!photo) { file.value = ''; return; }
        const image = element('img');
        image.alt = 'Chosen photo';
        image.src = photo;
        preview.append(image, rajanSocialButton('Remove photo', () => setPhoto(null)));
    };
    const pick = rajanSocialButton('', () => file.click());
    pick.innerHTML = rajanIcon('camera');
    pick.setAttribute('aria-label', 'Add a photo');
    const post = rajanSocialButton('Post', async () => {
        const words = text.value.trim();
        if (!words && !photo) throw new Error('Write something or add a photo first.');
        const saved = startRajanSaving();
        try { await sendRajanGroupPost(id, words, photo); } finally { saved(); }
        // What was written in the meantime stays.
        if (text.value.trim() === words) { text.value = ''; keepRajanDraft('group:' + id, ''); }
        setPhoto(null);
    });
    post.className = 'primary';
    file.onchange = async () => {
        const chosen = file.files[0], current = ++choosing;
        if (!chosen) return setPhoto(null);
        post.disabled = true;
        try {
            if (!/^image\/(jpeg|png|webp|gif)$/.test(chosen.type)) throw new Error('Choose a JPG, PNG, WEBP or GIF photo.');
            if (chosen.size > 12 * 1024 * 1024) throw new Error('The photo must be smaller than 12 MB.');
            const small = await rajanCompressImage(chosen);
            if (current === choosing) setPhoto(small);
        } catch (error) { setPhoto(photo); if (!photo) file.value = ''; showRajanActionError(error); }
        finally { post.disabled = false; }
    };
    const bar = element('div', null, 'group-writer-bar');
    bar.append(pick, post);
    form.append(text, file, preview, bar);
    return form;
}

async function myRajanUsername(user) {
    const profile = await db.collection('users').doc(user.uid).get();
    if (!profile.exists || auth.currentUser?.uid !== user.uid) throw new Error('Profile not available.');
    return profile.data().username || 'User';
}

async function sendRajanGroupPost(id, text, photo) {
    const user = rajanSocialUser();
    const ref = rajanGroupRef(id).collection('posts').doc();
    const size = photo && rajanPhotoSize(photo);
    const time = firebase.firestore.FieldValue.serverTimestamp();
    await saveRajanCounted('groupPosts', ref, {
        userId: user.uid, username: await myRajanUsername(user), text, createdAt: time,
        ...(photo && {ratio: size?.width && size.height ? size.height / size.width : 1})
    }, batch => {
        if (photo) batch.set(rajanGroupRef(id).collection('photos').doc(ref.id), {userId: user.uid, mediaType: 'image/jpeg', mediaData: photo});
        batch.update(rajanGroupRef(id), {lastPostAt: time});
    });
}

// Who wrote it and when. options fills the menu behind the three dots.
function rajanGroupAuthor(data, options) {
    const head = element('header', null, 'group-post-head');
    const person = rajanSocialButton('', () => publicCard(data.userId));
    person.className = 'person';
    const text = element('span', null, 'person-text');
    // A post that is still being saved has no time yet.
    text.append(rajanName(data.userId, data.username), element('small', rajanAgo(rajanTimeValue(data.createdAt) || Date.now())));
    person.append(rajanAvatar(rajanShownName(data.userId, data.username), data.userId), text);
    const menu = rajanSocialButton('', () => {
        const view = panel(rajanShownName(data.userId, data.username));
        const list = element('div', null, 'menu-list');
        const option = (label, action, danger) => {
            list.append(rajanSocialButton(label, () => { view.close(); return action(); }));
            if (danger) list.lastChild.classList.add('danger');
        };
        option('View profile', () => publicCard(data.userId));
        options(option);
        view.append(list);
    });
    menu.innerHTML = rajanIcon('more');
    menu.className = 'more';
    menu.setAttribute('aria-label', 'More options');
    head.append(person, menu);
    return head;
}

// What the author, the owner of the group and everybody else can do with a post or an answer.
function rajanGroupOptions(group, doc, kind, remove) {
    const data = doc.data(), me = auth.currentUser?.uid, mine = data.userId === me, owner = group.data().ownerId === me;
    return option => {
        if (!mine) addRajanSafetyOptions(option, doc.ref.path, data.userId, rajanShownName(data.userId, data.username));
        if (mine || owner) option('Delete ' + kind, async () => {
            if (confirm('Delete this ' + kind + '? This cannot be undone.')) await remove();
        }, true);
        if (owner && !mine) option('Remove from group', () => removeRajanGroupMember(group, data.userId, rajanShownName(data.userId, data.username)), true);
    };
}

function rajanGroupPost(group, doc, joined, gone) {
    const data = doc.data(), ref = rajanGroupRef(group.id);
    const card = element('article', null, 'group-post');
    card.append(rajanGroupAuthor(data, rajanGroupOptions(group, doc, 'post', async () => {
        await deleteRajanGroupPost(group.id, doc.id);
        gone();
    })));
    if (data.text) {
        const words = element('p', null, 'group-words');
        words.dir = 'auto';
        appendRajanText(words, data.text);
        card.append(words);
    }
    let photo;
    if ('ratio' in data) {
        photo = element('div', null, 'group-photo');
        photo.style.aspectRatio = String(1 / Math.min(1.4, Math.max(.3, data.ratio)));
        card.append(photo);
    }
    const bar = element('div', null, 'action-bar');
    const heart = rajanSocialButton('', async () => {
        const user = rajanSocialUser();
        if (!joined) throw new Error('Join the group first.');
        const mine = ref.collection('hearts').doc(doc.id + '_' + user.uid), want = !heart.classList.contains('liked');
        // The server decides: this phone may not know yet whether the heart is there.
        if ((await mine.get({source: 'server'})).exists !== want) {
            if (want) await mine.set({postId: doc.id, uid: user.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            else await mine.delete();
        }
        paintHeart(want, await rajanCount(ref.path, 'hearts', [['postId', doc.id]]));
    });
    const paintHeart = (liked, count) => {
        heart.classList.toggle('liked', liked);
        heart.innerHTML = rajanIcon('like', liked);
        heart.setAttribute('aria-label', liked ? 'Unlike' : 'Like');
        if (count) heart.append(element('span', rajanCountLabel(count), 'count'));
    };
    const paintReplies = count => {
        replies.innerHTML = rajanIcon('comment');
        if (count) replies.append(element('span', rajanCountLabel(count)));
    };
    const replies = rajanSocialButton('', () => rajanGroupReplies(group, doc, joined, paintReplies));
    replies.setAttribute('aria-label', 'Answers');
    paintHeart(false, 0);
    paintReplies(0);
    bar.append(heart, replies);
    card.append(bar);
    // Nothing is asked from the server for a post that nobody scrolls to.
    onFirstView(card, () => {
        const uid = auth.currentUser?.uid;
        Promise.all([ref.collection('hearts').doc(doc.id + '_' + uid).get(), rajanCount(ref.path, 'hearts', [['postId', doc.id]])])
            .then(([mine, count]) => paintHeart(mine.exists, count)).catch(() => {});
        rajanCount(ref.path, 'replies', [['postId', doc.id]]).then(paintReplies).catch(() => {});
        if (photo) ref.collection('photos').doc(doc.id).get().then(found => {
            const {mediaData} = found.data() || {};
            if (!RAJAN_PHOTO.test(mediaData || '')) throw new Error('No photo');
            const image = element('img');
            image.alt = 'Photo by ' + rajanShownName(data.userId, data.username);
            image.src = mediaData;
            photo.replaceChildren(image);
        }).catch(() => photo.replaceChildren(element('p', 'Photo not loaded.', 'muted')));
    });
    return markRajanContent(card, data.userId, data.text);
}

async function rajanGroupReplies(group, post, joined, counted) {
    const view = panel('Answers');
    const list = element('div');
    list.append(element('p', 'Loading...', 'empty'));
    view.append(list);
    const replies = rajanGroupRef(group.id).collection('replies');
    const draw = async () => {
        const docs = (await everyRajanDoc(replies.where('postId', '==', post.id)))
            .sort((a, b) => rajanTimeValue(a.data().createdAt) - rajanTimeValue(b.data().createdAt));
        counted(docs.length);
        list.replaceChildren(...docs.map(doc => {
            const data = doc.data(), row = element('article', null, 'group-reply');
            const words = element('p', null, 'group-words');
            words.dir = 'auto';
            appendRajanText(words, data.text);
            row.append(rajanGroupAuthor(data, rajanGroupOptions(group, doc, 'answer', async () => { await doc.ref.delete(); await draw(); })), words);
            return markRajanContent(row, data.userId, data.text);
        }));
        if (!docs.length) list.append(element('p', 'No answers yet.', 'empty'));
    };
    if (joined && !rajanBlocked(post.data().userId)) {
        const form = element('div', null, 'comment-form'), input = element('textarea');
        input.maxLength = 500;
        input.rows = 1;
        input.dir = 'auto';
        input.placeholder = 'Write an answer...';
        input.setAttribute('aria-label', 'Write an answer');
        form.append(input, rajanSocialButton('Post', async () => {
            const user = rajanSocialUser(), text = input.value.trim();
            if (!text) throw new Error('Write something first.');
            await saveRajanCounted('groupReplies', replies.doc(), {postId: post.id, userId: user.uid, username: await myRajanUsername(user), text,
                createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            if (input.value.trim() === text) input.value = '';
            await draw();
        }));
        view.append(form);
    } else if (!joined) view.append(element('p', 'Join the group to answer.', 'muted'));
    try { await draw(); }
    catch (error) { list.replaceChildren(element('p', rajanLoadError('Answers', error), 'empty')); }
}

// ================= PEOPLE IN A GROUP =================

async function removeRajanGroupMember(group, uid, name) {
    if (!confirm('Remove ' + name + ' from the group? They cannot join again until you allow it. Their posts stay until you delete them.')) return false;
    const inside = (await rajanGroupMemberRef(group.id, uid).get({source: 'server'})).exists;
    const batch = db.batch();
    batch.set(rajanGroupRef(group.id).collection('bans').doc(uid), {createdAt: firebase.firestore.FieldValue.serverTimestamp()});
    if (inside) changeRajanGroupMember(batch, group.id, uid, -1);
    try { await batch.commit(); }
    catch (error) {
        // They left some time ago and were removed already.
        if (inside || error.code !== 'permission-denied') throw error;
    }
    return true;
}

async function rajanGroupMembersPanel(group) {
    const view = panel('Members');
    const rows = element('div');
    const owner = group.data().ownerId, me = auth.currentUser?.uid;
    let last;
    const load = async () => {
        let query = db.collection('groupMembers').where('groupId', '==', group.id).orderBy(firebase.firestore.FieldPath.documentId()).limit(30);
        if (last) query = query.startAfter(last);
        const {docs} = await query.get({source: 'server'});
        const people = docs.map(doc => doc.data().uid).filter(uid => uid !== owner && !rajanBlocked(uid));
        // The owner stands first, whatever page they are on.
        if (!last && !rajanBlocked(owner)) people.unshift(owner);
        last = docs.at(-1);
        more.hidden = docs.length < 30;
        const names = await Promise.all(people.map(uid => handleFor(uid)));
        rows.append(...people.map((uid, i) => {
            const row = element('div', null, 'rs-row'), name = names[i] || 'unknown';
            const person = rajanSocialButton('', () => publicCard(uid));
            person.className = 'person';
            const text = element('span', null, 'person-text');
            text.append(rajanName(uid, name, '@'), ...(uid === owner ? [element('small', 'Owner')] : []));
            person.append(rajanAvatar(name, uid), text);
            row.append(person);
            if (owner === me && uid !== me) row.append(rajanSocialButton('Remove', async () => { if (await removeRajanGroupMember(group, uid, '@' + name)) row.remove(); }));
            return row;
        }));
    };
    const more = rajanSocialButton('Show more', load);
    more.hidden = true;
    view.append(rows, more);
    try { await load(); }
    catch (error) { rows.replaceChildren(element('p', rajanLoadError('Members', error), 'empty')); }
}

async function rajanGroupBansPanel(id) {
    const view = panel('Removed people');
    const rows = element('div');
    view.append(element('p', 'They can read the group like everyone, but not join it.', 'muted note-hint'), rows);
    try {
        const docs = await everyRajanDoc(rajanGroupRef(id).collection('bans'));
        const names = await Promise.all(docs.map(doc => handleFor(doc.id)));
        const empty = () => { if (!rows.children.length) rows.append(element('p', 'Nobody was removed.', 'empty')); };
        rows.append(...docs.map((doc, i) => {
            const row = element('div', null, 'rs-row'), name = names[i] || 'unknown', person = element('span', null, 'person');
            person.append(rajanAvatar(name, doc.id), rajanName(doc.id, name, '@'));
            row.append(person, rajanSocialButton('Allow again', async () => { await doc.ref.delete(); row.remove(); empty(); }));
            return row;
        }));
        empty();
    } catch (error) { rows.replaceChildren(element('p', rajanLoadError('List', error), 'empty')); }
}

// ================= LIVE CHAT OF A GROUP =================
// Messages are shown for a day. People count as here for three minutes after their app last said so.

const RAJAN_HERE = 180000, RAJAN_LIVE_DAY = 86400000;

async function rajanPeopleHere(id) {
    const people = await rajanGroupRef(id).collection('here').where('at', '>', new Date(Date.now() - RAJAN_HERE)).limit(100).get({source: 'server'});
    return people.docs.filter(doc => doc.id !== auth.currentUser?.uid).length;
}

async function showGroupLive(id) {
    stopRajanReelsListener();
    stopRajanChatListeners();
    const user = auth.currentUser;
    if (!user) return;
    // A reload leads back to the group.
    rajanAt('group=' + id, () => showGroup(id));
    document.body.className = 'home-page';
    document.body.innerHTML = `
      <header class="top-bar chat-top">
        <button type="button" id="liveBack" aria-label="Back">${rajanIcon('back')}</button>
        <h1 dir="auto">Live chat</h1>
        <span id="liveHere" class="live-here" role="status"></span>
      </header>
      <main id="liveMessages"><p class="empty">Loading...</p></main>
      <div class="chat-input-area">
        <input id="liveText" maxlength="500" dir="auto" aria-label="Message to everyone here" placeholder="Message to everyone here..." autocomplete="off">
        <button type="button" id="liveSend">Send</button>
      </div>
    `;
    document.getElementById('liveBack').onclick = () => showGroup(id);
    const area = document.getElementById('liveMessages'), input = document.getElementById('liveText'), people = document.getElementById('liveHere');
    const group = rajanGroupRef(id), messages = group.collection('live'), me = group.collection('here').doc(user.uid);
    const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
    const here = () => area.isConnected && auth.currentUser?.uid === user.uid;
    const stops = [];
    rajanGroupUnsub = () => {
        stops.forEach(stop => stop());
        // After a log out the rules refuse this, and the time runs out by itself.
        me.delete().catch(() => {});
    };
    const leave = rajanGroupUnsub;
    let info;
    try {
        const [doc] = await Promise.all([group.get({source: 'server'}), rajanSafety.ready, loadRajanMe(), me.set({at: stamp()})]);
        info = doc;
    } catch (error) {
        if (here()) area.replaceChildren(element('p', error.code === 'permission-denied' ? 'Only people in the group can open its live chat.' : rajanLoadError('Live chat', error), 'empty'));
        return;
    }
    // Left while it was loading: the entry may have been written after it was deleted.
    if (!here() || rajanGroupUnsub !== leave) { me.delete().catch(() => {}); return; }
    document.querySelector('.top-bar h1').textContent = info.data().name;

    const count = async () => {
        if (!here()) return stopRajanGroup();
        // Nobody is here with the app in the background.
        if (document.hidden) return;
        await me.set({at: stamp()});
        const others = await rajanPeopleHere(id);
        if (here()) people.textContent = others ? rajanCountLabel(others + 1) + ' here' : 'Only you';
    };
    const tick = () => { count().catch(error => console.warn('Live chat:', error)); };
    const timer = setInterval(tick, RAJAN_HERE / 2);
    const back = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', back);
    stops.push(() => clearInterval(timer), () => document.removeEventListener('visibilitychange', back));
    tick();
    messages.where('createdAt', '<', new Date(Date.now() - RAJAN_LIVE_DAY)).limit(30).get({source: 'server'})
        .then(({docs}) => deleteRajanRefs(docs.map(doc => doc.ref))).catch(error => console.warn('Old live messages:', error));

    let first = true;
    stops.push(messages.orderBy('createdAt', 'desc').limit(50).onSnapshot(snapshot => {
        if (!here()) return stopRajanGroup();
        const atEnd = first || window.innerHeight + window.scrollY > document.body.scrollHeight - 120;
        first = false;
        const now = Date.now();
        const docs = snapshot.docs.filter(doc => !(now - rajanTimeValue(doc.data().createdAt) > RAJAN_LIVE_DAY) || !doc.data().createdAt).reverse();
        area.replaceChildren(...docs.map(doc => rajanLiveMessage(info, doc)));
        if (!docs.length) area.append(element('p', 'Nobody has written today. Say hello! Messages disappear after 24 hours.', 'empty'));
        if (atEnd) window.scrollTo(0, document.body.scrollHeight);
    }, error => { if (here()) area.replaceChildren(element('p', rajanLoadError('Live chat', error), 'empty')); }));

    const send = rajanSocialButton('Send', async () => {
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        try {
            await saveRajanCounted('groupLive', messages.doc(), {userId: user.uid, username: await myRajanUsername(user), text, createdAt: stamp()});
        } catch (error) {
            // A message that was refused goes back into its box.
            input.value = [text, input.value].filter(Boolean).join(' ');
            throw error;
        }
    });
    document.getElementById('liveSend').replaceWith(send);
    // See showChat: 229 is Enter that confirms a word.
    input.addEventListener('keydown', event => { if (event.key === 'Enter' && event.keyCode !== 229 && !send.disabled) send.click(); });
}

function rajanLiveMessage(group, doc) {
    const data = doc.data(), mine = data.userId === auth.currentUser?.uid, owner = group.data().ownerId === auth.currentUser?.uid;
    const name = rajanShownName(data.userId, data.username);
    const line = element('div', null, 'live-message' + (mine ? ' own' : ''));
    const open = rajanSocialButton('', () => {
        const menu = panel(name), list = element('div', null, 'menu-list');
        const option = (label, action, danger) => {
            list.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
            if (danger) list.lastChild.classList.add('danger');
        };
        option('View profile', () => publicCard(data.userId));
        if (!mine && rajanSafety.on) {
            option('Report', () => openRajanReport(doc.ref.path, data.userId, name, null, data.text));
            option('Block', () => blockRajanMember(data.userId, name));
        }
        if (mine || owner) option('Delete message', () => doc.ref.delete(), true);
        if (owner && !mine) option('Remove from group', () => removeRajanGroupMember(group, data.userId, name), true);
        menu.append(list);
    });
    open.className = 'live-author';
    open.setAttribute('aria-label', 'Options for the message by ' + name);
    open.append(rajanAvatar(name, data.userId));
    const text = element('div', null, 'live-words'), words = element('p', null, 'group-words');
    words.dir = 'auto';
    appendRajanText(words, data.text);
    if (!mine) text.append(rajanName(data.userId, data.username));
    text.append(words);
    line.append(open, text);
    return markRajanContent(line, data.userId, data.text);
}
