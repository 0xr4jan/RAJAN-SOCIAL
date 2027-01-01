// What Premium members can open: chat colours, their numbers and support. Premium Plus adds the look of the
// profile and the visits to it. premium.js knows who is a member.

const RAJAN_CHAT_THEMES = [['', 'Normal'], ['sunset', 'Sunset'], ['ocean', 'Ocean'], ['forest', 'Forest'], ['grape', 'Grape'], ['rose', 'Rose'], ['stars', 'Starry night']];
const RAJAN_FRAMES = [['', 'None'], ['double', 'Double ring'], ['dashed', 'Dashes'], ['glow', 'Glow'], ['rainbow', 'Rainbow']];
const RAJAN_BACKS = [['', 'Plain'], ['dots', 'Dots'], ['stripes', 'Stripes'], ['waves', 'Waves'], ['stars', 'Stars']];

function paintRajanChatTheme() {
    document.documentElement.dataset.chat = (rajanIsPremium() && rajanSettings().chatTheme) || '';
}

function chatThemePanel() {
    const sample = element('div', null, 'chat-sample');
    sample.append(element('p', 'Hi! How are you?'), element('p', 'Very well, thank you.', 'own'));
    panel('Chat theme').append(element('p', 'Only you see this, in all your chats.', 'muted note-hint'), sample,
        rajanChoices('Chat theme', RAJAN_CHAT_THEMES, rajanSettings().chatTheme || '', chatTheme => saveRajanSettings({chatTheme})));
}

// ================= LOOK OF THE PROFILE =================

async function profileLookPanel() {
    const {uid} = rajanSocialUser();
    const view = panel('Look of your profile');
    const look = await loadRajanLook(uid) || {};
    const choose = (title, key, choices) => view.append(element('h3', title), rajanChoices(title, choices, look[key] || '', async value => {
        try { await saveRajanLook({[key]: value}); }
        catch (error) { throw error.code === 'permission-denied' ? new Error('This is not switched on yet.') : error; }
        document.querySelectorAll('.member-profile').forEach(node => paintRajanLook(node, rajanLooks.get(uid)));
    }));
    view.append(element('p', 'Everyone who opens your profile sees this.', 'muted note-hint'));
    choose('Colour', 'theme', [['', 'None'], ['aqua', 'Aqua'], ...RAJAN_ACCENTS.slice(1)]);
    choose('Frame around your photo', 'frame', RAJAN_FRAMES);
    choose('Background', 'back', RAJAN_BACKS);
    view.append(element('p', 'To pin a photo, open it from your profile, tap the three dots and then Pin to profile.', 'muted note-hint'));
}

// ================= CREATOR ANALYTICS =================
// Nothing is collected for this. It adds up the views, likes and comments that every post already has.

const RAJAN_NUMBERS_FROM = 12;
let rajanNumbers = null;
async function loadRajanNumbers() {
    const {uid} = rajanSocialUser();
    if (rajanNumbers?.uid === uid && Date.now() - rajanNumbers.at < 600000) return rajanNumbers;
    const lists = await Promise.all(['posts', 'reels'].map(async kind =>
        (await rajanOwnItems(kind, uid)).slice(0, RAJAN_NUMBERS_FROM).map(({id}) => ({kind, id}))));
    const posts = await Promise.all(lists.flat().map(async post => {
        const path = post.kind + '/' + post.id;
        const [views, likes, comments] = await Promise.all([
            db.doc(path + '/stats/views').get({source: 'server'}).then(doc => doc.data()?.count || 0),
            rajanCount(path, 'likes'),
            // Rules from before v66 allow only 30 comments in one answer.
            rajanCount(path, 'comments').catch(() => rajanCount(path, 'comments', [], 30))
        ]);
        return {...post, views, likes, comments};
    }));
    const followers = await rajanCount('', 'follows', [['followingId', uid]]);
    return rajanNumbers = {uid, at: Date.now(), posts, followers};
}
function rajanEngagement(posts) {
    const sum = key => posts.reduce((total, post) => total + post[key], 0);
    const views = sum('views');
    return views ? Math.min(100, Math.round((sum('likes') + sum('comments')) / views * 100)) : 0;
}

async function analyticsPanel() {
    const view = panel('Creator analytics');
    const wait = element('p', 'Loading...', 'empty');
    view.append(wait);
    let numbers;
    try { numbers = await loadRajanNumbers(); }
    catch (error) { console.warn('Analytics:', error); wait.textContent = 'Could not load. Check your connection.'; return; }
    const {posts, followers} = numbers;
    if (!posts.length) { wait.textContent = 'Share a photo or a Short first. Then your numbers show here.'; return; }
    const sum = key => posts.reduce((total, post) => total + post[key], 0);
    const cards = element('div', null, 'number-cards');
    for (const [value, label, hint] of [
        [sum('views'), 'Views', 'One per member for each post'],
        [Math.max(...posts.map(post => post.views)), 'Reach', 'At least this many different members saw your posts'],
        [rajanEngagement(posts) + '%', 'Engagement', 'Likes and comments for every 100 views'],
        [rajanCountLabel(followers), 'Followers', 'Right now']
    ]) {
        const card = element('div');
        card.append(element('strong', String(value)), element('span', label), element('small', hint));
        cards.append(card);
    }
    wait.replaceWith(cards, rajanFacts([['Likes', String(sum('likes'))], ['Comments', String(sum('comments'))]]));
    const best = [...posts].sort((a, b) => b.views - a.views || b.likes - a.likes).slice(0, 3);
    const grid = element('div', null, 'profile-grid');
    view.append(element('h3', 'Most seen'), grid, element('p', 'From your newest ' + RAJAN_NUMBERS_FROM + ' photos and ' + RAJAN_NUMBERS_FROM
        + ' Shorts. Your own views do not count. Numbers can be ten minutes old, and likes and comments are counted up to 101 for each post.', 'muted note-hint'));
    for (const post of best) {
        const [doc] = await rajanItemDocs(post.kind, [{id: post.id}]);
        const tile = doc?.exists !== false && doc && rajanMediaTile(post.kind, doc);
        if (tile) grid.append(tile);
    }
}

// ================= PRIORITY SUPPORT =================
// supportTickets/{uid}: one question at a time for each member. A new one takes the place of the last.

const RAJAN_TOPICS = [['payment', 'Payment or Premium'], ['problem', 'Something does not work'], ['account', 'My account'], ['idea', 'An idea'], ['other', 'Something else']];

async function supportPanel() {
    const {uid} = rajanSocialUser();
    const view = panel('Priority support');
    const box = element('div');
    view.append(box);
    const ref = db.collection('supportTickets').doc(uid);
    const draw = async () => {
        box.replaceChildren(element('p', 'Loading...', 'empty'));
        let ticket;
        try { ticket = (await ref.get({source: 'server'})).data(); }
        catch (error) {
            box.firstChild.textContent = error.code === 'permission-denied' ? 'This is not switched on yet.' : 'Could not load. Check your connection.';
            return;
        }
        box.replaceChildren();
        if (ticket) {
            const card = element('div', null, 'ticket');
            card.append(element('strong', RAJAN_TOPICS.find(([key]) => key === ticket.topic)?.[1] || 'Question'), element('p', ticket.text),
                element('small', rajanAgo(rajanTimeValue(ticket.createdAt))));
            if (ticket.status === 'answered') card.append(element('strong', 'Answer from Social'), element('p', ticket.reply));
            box.append(card);
            if (ticket.status === 'open') {
                box.append(element('p', 'We have your question. The answer shows here.', 'premium-soon'), rajanSocialButton('Take it back', async () => { await ref.delete(); await draw(); }));
                return;
            }
        }
        const form = element('form', null, 'username-form');
        const topic = element('select');
        topic.setAttribute('aria-label', 'Topic');
        for (const [key, label] of RAJAN_TOPICS) { const option = element('option', label); option.value = key; topic.append(option); }
        const text = element('textarea');
        text.rows = 5;
        text.maxLength = 1000;
        text.placeholder = 'What do you need help with?';
        text.setAttribute('aria-label', 'Your question');
        const status = element('p', null, 'note-hint');
        status.setAttribute('role', 'status');
        const send = element('button', ticket ? 'Send a new question' : 'Send', 'primary');
        send.type = 'submit';
        form.onsubmit = async event => {
            event.preventDefault();
            if (send.disabled) return;
            if (!text.value.trim()) { status.textContent = 'Write your question first.'; return; }
            send.disabled = true;
            try {
                await ref.set({topic: topic.value, text: text.value.trim(), status: 'open', createdAt: firebase.firestore.FieldValue.serverTimestamp()});
                await draw();
            } catch (error) { status.textContent = 'Not sent: ' + (error.message || error); send.disabled = false; }
        };
        form.append(topic, text, status, send);
        box.append(element('p', 'Premium members are answered first. Never write a password, OTP or UPI PIN here.', 'muted note-hint'), form);
    };
    await draw();
}

let rajanTickets = 0;
async function loadRajanTickets() {
    const open = await db.collection('supportTickets').where('status', '==', 'open').limit(100).get({source: 'server'});
    rajanTickets = open.size;
    refreshRajanSettings();
    // Premium Plus first, then whoever has waited longest.
    return open.docs.sort((a, b) => rajanIsPlus(b.id) - rajanIsPlus(a.id) || rajanTimeValue(a.data().createdAt) - rajanTimeValue(b.data().createdAt));
}
async function ticketsPanel() {
    const view = panel('Support questions');
    const list = element('div');
    view.append(list);
    const draw = async () => {
        let docs;
        try { docs = await loadRajanTickets(); }
        catch (error) { list.replaceChildren(element('p', 'Could not load. ' + error.message, 'empty')); return; }
        list.replaceChildren(...docs.map(doc => {
            const ticket = doc.data();
            const card = element('div', null, 'ticket');
            const reply = element('textarea');
            reply.rows = 3;
            reply.maxLength = 1000;
            reply.placeholder = 'Your answer';
            reply.setAttribute('aria-label', 'Your answer');
            card.append(rajanName(doc.id, '', '@'), element('small', (RAJAN_TOPICS.find(([key]) => key === ticket.topic)?.[1] || '') + ', ' + rajanAgo(rajanTimeValue(ticket.createdAt))),
                element('p', ticket.text), reply, rajanSocialButton('Send answer', async () => {
                    if (!reply.value.trim()) throw new Error('Write an answer first.');
                    await doc.ref.update({status: 'answered', reply: reply.value.trim(), repliedAt: firebase.firestore.FieldValue.serverTimestamp()});
                    await draw();
                }));
            return card;
        }));
        if (!docs.length) list.append(element('p', 'No open questions.', 'empty'));
    };
    await draw();
}

// ================= VISITS TO A PROFILE =================
// Counted only on profiles of Premium Plus members, once a day for each visitor.
// profileVisits/{uid}/seen says who was counted, and nobody but that visitor can read it. days holds the totals.
// named is written only for visitors who switched on "Show my name", and the owner can read it for a week.

// The number of the day in India. firestore.rules works it out in the same way.
const rajanVisitDay = () => Math.floor((Date.now() + 19800000) / 86400000);
const rajanVisited = new Set();
async function countRajanVisit(uid) {
    const me = auth.currentUser?.uid;
    const day = rajanVisitDay(), key = me + '/' + uid + '/' + day;
    if (!me || me === uid || !rajanIsPlus(uid) || rajanVisited.has(key)) return;
    rajanVisited.add(key);
    const visits = db.collection('profileVisits').doc(uid);
    const {serverTimestamp, increment} = firebase.firestore.FieldValue;
    try {
        const seen = visits.collection('seen').doc(me + '_' + day);
        if ((await seen.get({source: 'server'})).exists) return;
        const batch = db.batch();
        batch.set(seen, {createdAt: serverTimestamp()});
        batch.set(visits.collection('days').doc(String(day)), {day, count: increment(1)}, {merge: true});
        if (rajanSettings().visitName) batch.set(visits.collection('named').doc(me), {at: serverTimestamp()});
        await batch.commit();
    } catch (error) { console.warn('Visit:', error); }
}

function rajanVisitSwitch() {
    return rajanSwitch('Show my name to profiles I visit', 'Premium Plus members see how many people opened their profile. With this on they also see your name, for a week.',
        !!rajanSettings().visitName, visitName => saveRajanSettings({visitName}));
}

async function visitsPanel() {
    const {uid} = rajanSocialUser();
    const view = panel('Profile visits');
    const wait = element('p', 'Loading...', 'empty');
    view.append(wait);
    const visits = db.collection('profileVisits').doc(uid);
    const today = rajanVisitDay();
    let days, named;
    try {
        [days, named] = await Promise.all([
            visits.collection('days').where('day', '>', today - 30).limit(31).get({source: 'server'}),
            // An hour less than a week, because the clock of the phone can be a little wrong.
            visits.collection('named').where('at', '>', new Date(Date.now() - 7 * 86400000 + 3600000)).orderBy('at', 'desc').limit(50).get({source: 'server'})
        ]);
    } catch (error) {
        wait.textContent = error.code === 'permission-denied' ? 'This is not switched on yet.' : 'Could not load. Check your connection.';
        return;
    }
    const counts = new Map(days.docs.map(doc => [doc.data().day, doc.data().count]));
    const week = Array.from({length: 7}, (_, i) => today - 6 + i);
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
    const most = Math.max(1, ...week.map(day => counts.get(day) || 0));
    const chart = element('div', null, 'visit-days');
    for (const day of week) {
        const count = counts.get(day) || 0;
        const column = element('div');
        const bar = element('i');
        bar.style.height = Math.round(count / most * 90) + 'px';
        column.append(element('strong', String(count)), bar,
            element('small', day === today ? 'Today' : new Date(day * 86400000).toLocaleDateString('en', {weekday: 'short', timeZone: 'UTC'})));
        chart.append(column);
    }
    wait.replaceWith(rajanFacts([['Last 7 days', String(week.reduce((sum, day) => sum + (counts.get(day) || 0), 0))], ['Last 30 days', String(total)]]), chart,
        element('p', 'Each visitor counts once a day. Counting starts when you become a Premium Plus member.', 'muted note-hint'),
        element('h3', 'Visitors who show their name'));
    const names = await Promise.all(named.docs.map(doc => handleFor(doc.id).catch(() => '')));
    named.docs.forEach((doc, i) => {
        if (rajanBlocked(doc.id) || !names[i]) return;
        const person = rajanSocialButton('', () => publicCard(doc.id));
        person.className = 'person';
        const text = element('span');
        text.append(rajanName(doc.id, names[i], '@'), element('small', rajanAgo(doc.data().at.toMillis())));
        person.append(rajanAvatar(names[i], doc.id), text);
        view.append(person);
    });
    if (!named.size) view.append(element('p', 'Nobody in the last week. Members decide themselves whether you see their name.', 'muted note-hint'));
}

// The buttons in the Premium panel of a member.
function rajanPremiumTools(plus) {
    const list = element('div', null, 'menu-list');
    for (const [label, open] of [['Chat theme', chatThemePanel], ['Creator analytics', analyticsPanel], ['Priority support', supportPanel],
        ...(plus ? [['Look of your profile', profileLookPanel], ['Profile visits', visitsPanel]] : [])]) list.append(rajanSocialButton(label, open));
    return list;
}
