// Blocking, reporting and the moderators' list of reports.
// firestore.rules stops a blocked member from following, messaging, commenting, liking and opening stories.
// Posts are open to every signed-in member, so hiding those from each other is done here.

const RAJAN_REASONS = [
    ['spam', 'Spam or fraud'],
    ['abuse', 'Bullying, threats or hate'],
    ['nudity', 'Nudity or sexual content'],
    ['child', 'Harm to a child'],
    ['violence', 'Violence or dangerous acts'],
    ['selfharm', 'Self-harm or suicide'],
    ['fake', 'Pretends to be someone else'],
    ['other', 'Something else']
];

// mine: accounts this member blocked. by: accounts that blocked them.
// on stays false while the published Firestore rules are from before v34, and the options stay hidden.
let rajanSafety = {uid: null, on: false, moderator: false, reports: 0, mine: new Set(), by: new Set(), at: 0, ready: Promise.resolve()};

function loadRajanSafety(again) {
    const uid = auth.currentUser?.uid;
    if (!uid) return Promise.resolve();
    void loadRajanPremium();
    void loadRajanMarks();
    void countRajanInviteDay();
    const known = rajanSafety.uid === uid ? rajanSafety : null;
    // Until the new answer is here, the last known list and options stay.
    const next = {uid, on: !!known?.on, moderator: !!known?.moderator, reports: known?.reports || 0,
        mine: known?.mine || new Set(), by: known?.by || new Set(), at: Date.now()};
    const blocks = async (field, other) => new Set((await db.collection('blocks').where(field, '==', uid).limit(200).get({source: 'server'}))
        .docs.map(doc => doc.data()[other]));
    next.ready = (async () => {
        try {
            const [mine, by, role] = await Promise.all([blocks('ownerId', 'blockedId'), blocks('blockedId', 'ownerId'),
                db.collection('moderators').doc(uid).get()]);
            Object.assign(next, {on: true, mine, by, moderator: role.exists});
        } catch (error) {
            // Without a connection the last known list keeps working.
            if (error.code === 'permission-denied') Object.assign(next, {on: false, moderator: false});
            // The app can be opened without a connection. The list follows when the server answers.
            else rajanServerDoc(db.collection('users').doc(uid)).then(() => setTimeout(() => {
                if (rajanSafety === next && auth.currentUser?.uid === uid) loadRajanSafety(true);
            }, again ? 10000 : 0)).catch(() => {});
            console.warn('Blocked accounts:', error);
        }
        if (rajanSafety !== next || auth.currentUser?.uid !== uid) return;
        applyRajanSettings();
        // Two rows in Settings depend on this answer.
        if (next.on !== !!known?.on || next.moderator !== !!known?.moderator) redrawRajanSettings();
    })();
    rajanSafety = next;
    return next.ready;
}
// Not under an open panel or a search, because what is written there would go with the screen.
function redrawRajanSettings() {
    if (!document.getElementById('settingsList') || document.getElementById('settingsSearch').value) return;
    const open = document.querySelector('dialog[open]');
    if (open) open.addEventListener('close', redrawRajanSettings, {once: true});
    else showSettings();
}
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && auth.currentUser?.emailVerified && rajanSafety.uid && Date.now() - rajanSafety.at > 300000) loadRajanSafety();
});

function rajanBlockedByMe(uid) { return rajanSafety.uid === auth.currentUser?.uid && rajanSafety.mine.has(uid); }
function rajanBlocked(uid) { return rajanBlockedByMe(uid) || (rajanSafety.uid === auth.currentUser?.uid && rajanSafety.by.has(uid)); }

// ================= BLOCK =================

async function blockRajanMember(uid, name) {
    const me = rajanSocialUser().uid;
    if (!confirm('Block ' + name + '? You will not see each other\'s posts, stories and comments, also in groups, and neither of you can message or follow the other. They are not told.')) return false;
    if (rajanSafety.mine.size >= 200) throw new Error('You can block up to 200 accounts.');
    const batch = db.batch();
    batch.set(db.collection('blocks').doc(me + '_' + uid), {ownerId: me, blockedId: uid, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
    // The block also ends what the two already share.
    const links = [db.doc('follows/' + me + '_' + uid), db.doc('follows/' + uid + '_' + me), db.doc('closeFriends/' + me + '_' + uid)];
    const found = await Promise.all(links.map(ref => ref.get().catch(error => {
        // The rules refuse a Close Friends entry that does not exist.
        if (error.code !== 'permission-denied') throw error;
        return null;
    })));
    found.filter(link => link?.exists).forEach(link => batch.delete(link.ref));
    await batch.commit();
    // Neither stays on a Short of the other. The names are hidden between the two in any case.
    void endRajanCollabs(me, uid).catch(error => console.warn('Collabs:', error));
    rajanSafety.mine.add(uid);
    ['shorts', 'friend-shorts'].forEach(dropRajanList);
    rajanFollowing.set(me + '_' + uid, Promise.resolve(false));
    // The member's own live goes on.
    document.querySelectorAll('dialog[open]:not(.live-host)').forEach(dialog => dialog.close());
    applyRajanSettings();
    if (document.getElementById('chatList') || rajanActiveChatId === rajanMakeChatId(me, uid)) showMessages();
    return true;
}
async function unblockRajanMember(uid) {
    await db.collection('blocks').doc(rajanSocialUser().uid + '_' + uid).delete();
    rajanSafety.mine.delete(uid);
    applyRajanSettings();
}

function blockedPanel() {
    const view = panel('Blocked');
    const list = element('div');
    list.append(element('p', 'Loading...', 'empty'));
    view.append(element('p', 'To block someone, open their profile or the menu on their post. Unblocking does not bring back follows.', 'muted note-hint'), list, rajanBlockedGroupsBox());
    const draw = async () => {
        await rajanSafety.ready;
        const ids = [...rajanSafety.mine];
        const names = await Promise.all(ids.map(handleFor));
        list.replaceChildren(...ids.map((uid, i) => {
            const row = element('div', null, 'rs-row');
            const person = element('span', null, 'person');
            person.append(rajanAvatar(names[i], uid), rajanName(uid, names[i] || 'unknown', '@'));
            row.append(person, rajanSocialButton('Unblock', async () => { await unblockRajanMember(uid); await draw(); }));
            return row;
        }));
        if (!ids.length) list.append(element('p', 'No blocked accounts.', 'empty'));
    };
    return draw();
}

// What a profile shows between two members when one has blocked the other.
function blockedCard(view, uid, name) {
    view.append(element('p', 'You blocked this account.', 'empty'),
        rajanSocialButton('Unblock', async () => { await unblockRajanMember(uid); view.close(); return publicCard(uid); }),
        rajanSocialButton('Report', () => openRajanReport('users/' + uid, uid, name)));
}
function showRajanBlockedBar(chatId, uid, name) {
    const bar = document.querySelector('.chat-input-area');
    bar.classList.add('request-bar');
    bar.replaceChildren(element('p', rajanBlockedByMe(uid) ? 'You blocked this account.' : 'You can\'t message this account.'));
    if (rajanBlockedByMe(uid)) bar.append(rajanSocialButton('Unblock', async () => { await unblockRajanMember(uid); if (bar.isConnected) await showChat(chatId, name); }));
}

// ================= REPORT =================

// Report and Block for any menu. option(label, action) adds one entry.
function addRajanSafetyOptions(option, path, uid, name) {
    if (!rajanSafety.on || uid === auth.currentUser?.uid) return;
    option('Report', () => openRajanReport(path, uid, name));
    if (rajanMarks.on && path.startsWith('users/')) option('Report fake account', () => openRajanReport(path, uid, name, null, null, 'fake'));
    option('Block', () => blockRajanMember(uid, name));
}
function rajanReportButton(path, uid, name) {
    const button = rajanSocialButton('Report', () => openRajanReport(path, uid, name));
    button.hidden = !rajanSafety.on || uid === auth.currentUser?.uid;
    return button;
}
function rajanSafetyMenu(path, uid, name) {
    const menu = panel(name);
    const options = element('div', null, 'menu-list');
    addRajanSafetyOptions((label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); })), path, uid, name);
    menu.append(options);
}

const RAJAN_REPORT_KINDS = {posts: 'photo', reels: 'short', comments: 'comment', stories: 'story', closeStories: 'Close Friends story', messages: 'message', users: 'account', lives: 'live video'};
function rajanReportKind(path) {
    const parts = path.split('/');
    if (parts[0] === 'groups') return {posts: 'group post', replies: 'group answer', live: 'live message'}[parts[2]] || 'group';
    return RAJAN_REPORT_KINDS[parts[2] === 'comments' || parts[2] === 'messages' ? parts[2] : parts[0]] || 'item';
}

async function sendRajanReport(path, ownerId, reason, note, text, realId) {
    const me = rajanSocialUser().uid;
    const ref = db.collection('reports').doc(me + '~' + path.replaceAll('/', '~'));
    // Reporting the same thing twice adds nothing.
    if ((await ref.get()).exists) return;
    await addRajanCounted('reports', ref, {
        reporterId: me, ownerId, path, reason, note, ...(text != null && {text}), ...(realId && {realId}),
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
}

// messages: the member picks which chat messages to send along, because nobody else can read a chat.
// realId: the account that a fake one pretends to be, when that one is on Social.
// words: the text of something that disappears by itself, sent along with the report.
function openRajanReport(path, ownerId, name, messages, words, reason = '') {
    const view = panel('Report ' + (messages ? 'chat' : rajanReportKind(path)));
    const note = element('textarea');
    note.rows = 3;
    note.maxLength = 500;
    note.placeholder = 'Anything else we should know? (optional)';
    note.setAttribute('aria-label', 'Details');
    const who = element('div', null, 'who-fake');
    who.hidden = reason !== 'fake' || !rajanMarks.on;
    let pretends = '';
    const real = element('input');
    real.placeholder = 'Username of the real account';
    real.maxLength = 21;
    real.autocapitalize = 'none';
    real.autocomplete = 'off';
    real.setAttribute('aria-label', 'Username of the real account');
    real.hidden = true;
    who.append(element('h3', 'Who do they pretend to be?'), rajanChoices('Who do they pretend to be?',
        [['me', 'Me'], ['member', 'Someone else on Social'], ['other', 'A person or business that is not on Social']], '',
        async value => { pretends = value; real.hidden = value !== 'member'; }), real);
    const findReal = async () => {
        if (who.hidden) return '';
        if (!pretends) throw new Error('Choose who they pretend to be.');
        if (pretends === 'me') return rajanSocialUser().uid;
        if (pretends === 'other') {
            if (!note.value.trim()) throw new Error('Write in the box who they pretend to be.');
            return '';
        }
        const username = real.value.trim().toLowerCase().replace(/^@/, '');
        const found = RAJAN_USERNAME.test(username) && (await db.collection('usernames').doc(username).get({source: 'server'})).data();
        if (!found) throw new Error('There is no account with this username.');
        if (found.uid === ownerId) throw new Error('This is the account you are reporting. Write the username of the real one.');
        return found.uid;
    };
    const picked = new Set();
    const send = rajanSocialButton('Send report', async () => {
        if (!reason) throw new Error('Choose a reason first.');
        const text = note.value.trim(), realId = await findReal();
        if (picked.size) for (const doc of picked) await sendRajanReport(doc.ref.path, ownerId, reason, text, doc.data().text, realId);
        else await sendRajanReport(path, ownerId, reason, text, words, realId);
        // Enough reports stop a live at once, before a moderator sees them.
        if (path.startsWith('lives/')) void askRajanLive({action: 'reported', live: path.slice(6)}).catch(() => {});
        const thanks = element('div');
        thanks.setAttribute('role', 'status');
        thanks.append(element('p', 'Report sent. ' + name + ' is not told who reported them.'));
        view.replaceChildren(view.querySelector('header'), thanks);
        if (!rajanBlocked(ownerId)) view.append(rajanSocialButton('Block ' + name, () => blockRajanMember(ownerId, name)));
    });
    send.className = 'primary';
    view.append(element('p', 'Only the people who run Social see your report.', 'muted note-hint'),
        rajanChoices('Reason', RAJAN_REASONS, reason, async value => { reason = value; who.hidden = value !== 'fake' || !rajanMarks.on; }), who);
    if (messages) {
        const list = element('div');
        view.append(element('h3', 'Messages to send with it'),
            element('p', messages.length ? 'Choose up to 5. We can read only the messages you choose.' : 'There are no messages from them. The report will be about the account.', 'muted note-hint'), list);
        for (const doc of messages) {
            const row = element('label', null, 'set-switch');
            const input = element('input');
            input.type = 'checkbox';
            input.onchange = () => {
                if (input.checked && picked.size === 5) input.checked = false;
                else if (input.checked) picked.add(doc);
                else picked.delete(doc);
            };
            row.append(element('span', doc.data().text, 'report-words'), input);
            list.append(row);
        }
    }
    view.append(note, send);
    return view;
}

async function rajanChatMenu(chatId, uid, name) {
    const menu = panel(name);
    const options = element('div', null, 'menu-list');
    const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
    option('View profile', () => publicCard(uid));
    if (canRajanTranslate() && !rajanTranslateChoices().off) option(rajanChatTranslates(chatId) ? 'Stop translating this chat' : 'Translate this chat',
        () => translateRajanChat(chatId, !rajanChatTranslates(chatId)));
    if (rajanSafety.on) {
        option('Report', async () => {
            const latest = await db.collection('chats').doc(chatId).collection('messages').orderBy('createdAt', 'desc').limit(50).get();
            openRajanReport('users/' + uid, uid, name, latest.docs.filter(doc => doc.data().senderId === uid).slice(0, 20));
        });
        if (!rajanBlockedByMe(uid)) option('Block', () => blockRajanMember(uid, name));
    }
    menu.append(options);
}

// ================= REPORTS, FOR MODERATORS =================
// Moderators are named in the moderators collection, which only the project owner can write.

async function countRajanReports() {
    if (!rajanSafety.moderator) return;
    const safety = rajanSafety;
    safety.reports = await rajanCount('', 'reports');
    refreshRajanSettings();
}

// The reported story leaves with its sound and video. Older stories of the member stay.
async function removeReportedRajanStory(ref) {
    const parts = (await ref.get()).data()?.video?.parts || 0;
    const remove = withCopy => {
        const batch = db.batch();
        batch.delete(ref);
        batch.delete(ref.collection('media').doc('music'));
        for (let i = 0; i < parts; i++) batch.delete(ref.collection('media').doc('video' + i));
        if (withCopy) batch.delete(ref.parent.parent);
        return batch.commit();
    };
    // The rules allow removing the copy for lists only when it shows this same story.
    try { await remove(true); }
    catch (error) {
        if (error.code !== 'permission-denied') throw error;
        await remove(false);
    }
}

async function reportsPanel() {
    const view = panel('Reports');
    const help = element('details', null, 'set-help');
    const link = element('a', 'Firebase accounts');
    link.href = 'https://console.firebase.google.com/project/' + firebaseConfig.projectId + '/authentication/users';
    link.target = '_blank';
    link.rel = 'noopener';
    const steps = element('p', 'Tap Copy account ID on the report. Then open ');
    steps.append(link, ', search for the ID, tap the three dots and choose Disable account.');
    help.append(element('summary', 'How do I close an account?'), steps);
    const list = element('div');
    list.append(element('p', 'Loading...', 'empty'));
    view.append(help, list);
    let snap;
    try { snap = await db.collection('reports').orderBy('createdAt', 'desc').limit(100).get({source: 'server'}); }
    catch (error) { list.replaceChildren(element('p', 'Could not load reports. ' + error.message, 'empty')); return; }
    // Reports about the same thing are handled together.
    const groups = new Map();
    for (const doc of snap.docs) {
        const path = doc.data().path;
        groups.set(path, [...(groups.get(path) || []), doc]);
    }
    const empty = () => { if (!list.children.length) list.append(element('p', 'No open reports.', 'empty')); };
    list.replaceChildren();
    for (const [path, docs] of groups) {
        const card = element('article', null, 'report');
        list.append(card);
        drawRajanReport(card, path, docs, () => { card.remove(); empty(); countRajanReports().catch(() => {}); });
    }
    empty();
}

function drawRajanReport(card, path, docs, done) {
    const {ownerId, text} = docs[0].data();
    const kind = rajanReportKind(path);
    const ref = db.doc(path);
    const reasons = new Map();
    for (const doc of docs) {
        const label = RAJAN_REASONS.find(([key]) => key === doc.data().reason)?.[1] || 'Something else';
        reasons.set(label, (reasons.get(label) || 0) + 1);
    }
    const title = element('strong', kind[0].toUpperCase() + kind.slice(1) + ' by ...');
    card.append(title, element('small', [...reasons].map(([label, count]) => label + (count > 1 ? ' ×' + count : '')).join(', ')
        + ' · ' + rajanAgo(rajanTimeValue(docs[0].data().createdAt)), 'muted'));
    let name = 'unknown';
    handleFor(ownerId, true).then(found => { name = found || name; title.textContent = title.textContent.replace('...', '@' + name); }).catch(() => {});
    const words = element('blockquote', text);
    words.hidden = text == null;
    card.append(words);
    if (kind === 'comment' || kind.startsWith('group')) {
        words.hidden = false;
        words.textContent = 'Loading...';
        ref.get().then(doc => { const data = doc.data(); words.textContent = !data ? 'Already deleted.' : kind === 'group' ? [data.name, data.about].filter(Boolean).join('\n') : data.text || 'A photo without text.'; }).catch(() => { words.textContent = 'Could not load the ' + kind + '.'; });
        if (kind === 'group post') ref.parent.parent.collection('photos').doc(ref.id).get().then(doc => {
            if (!RAJAN_PHOTO.test(doc.data()?.mediaData || '')) return;
            const image = element('img');
            image.alt = 'Reported photo';
            image.src = doc.data().mediaData;
            words.after(image);
        }).catch(() => {});
    }
    for (const doc of docs) if (doc.data().note) card.append(element('p', 'Reporter\'s note: ' + doc.data().note));

    for (const realId of new Set(docs.map(doc => doc.data().realId).filter(Boolean))) {
        const line = element('p', 'Said to copy: '), open = rajanSocialButton('', () => publicCard(realId));
        open.append(rajanName(realId, '', '@'));
        line.append(open);
        card.append(line);
    }

    const close = async () => {
        await Promise.all(docs.map(doc => doc.ref.delete()));
        done();
    };
    const actions = element('div', null, 'report-actions');
    if (['photo', 'short', 'story', 'Close Friends story'].includes(kind)) actions.append(rajanSocialButton('View', async () => {
        const doc = await ref.get();
        if (!doc.exists) throw new Error('This ' + kind + ' is already deleted.');
        if (kind === 'photo' || kind === 'short') return openProfileMedia(kind === 'photo' ? 'posts' : 'reels', doc);
        playRajanStories([rajanStory(doc, ownerId, true)], [ownerId], {title: 'Reported story'});
    }));
    else actions.append(rajanSocialButton('View account', () => publicCard(ownerId)));
    if (rajanMarks.on && docs.some(doc => doc.data().reason === 'fake')) {
        const fake = rajanSocialButton('Mark as fake', async () => { if (await markRajanFake(ownerId, name)) await close(); });
        fake.classList.add('danger');
        actions.append(fake);
    }
    if (kind.startsWith('group') || kind === 'live message') actions.append(rajanSocialButton('Open group', () => {
        card.closest('dialog').close();
        return showGroup(path.split('/')[1]);
    }));
    if (kind === 'live video') {
        const stop = rajanSocialButton('Stop live', async () => { if (await stopRajanLive(ref.id, ownerId, name)) await close(); });
        stop.classList.add('danger');
        actions.append(rajanSocialButton('Watch', () => watchRajanLive(ref.id)), stop);
    }
    if (!['account', 'message', 'live video'].includes(kind)) {
        const remove = rajanSocialButton('Delete ' + (kind === 'Close Friends story' ? 'story' : kind), async () => {
            if (!confirm('Delete this ' + kind + ' by @' + name + ' for everyone? This cannot be undone.')) return;
            if (kind.endsWith('story')) await removeReportedRajanStory(ref);
            else if (kind === 'group') await deleteRajanGroup(ref.id);
            else if (kind === 'group post') await deleteRajanGroupPost(ref.parent.parent.id, ref.id);
            else await ref.delete();
            if (kind === 'photo') forgetRajanPhoto(ref.id);
            await close();
        });
        remove.classList.add('danger');
        actions.append(remove);
    }
    actions.append(rajanSocialButton('Copy account ID', async button => {
        try { await navigator.clipboard.writeText(ownerId); button.textContent = 'Copied'; }
        catch { alert(ownerId); }
    }), rajanSocialButton('Close report', async () => {
        if (confirm('Close this report without deleting anything?')) await close();
    }));
    card.append(actions);
}
