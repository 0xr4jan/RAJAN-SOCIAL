// Shorts with two authors. The one who posted a Short invites a member, and only that member can accept (collabs in
// firestore.rules). Then both names stand on it and it shows on both profiles. The Short itself never changes:
// its video, comments and views stay with the member who posted it.

// on stays false while the published Firestore rules are from before collabs, and the options stay hidden.
// known: Short id -> {at, partner}, where partner is '' without an accepted collab. invites: waiting for this member.
let rajanCollabs = {uid: null, on: false, at: 0, known: new Map(), invites: [], ready: Promise.resolve()};

function rajanCollabRef(id) { return db.collection('collabs').doc(id); }
function myRajanCollabs() {
    const uid = auth.currentUser?.uid;
    if (rajanCollabs.uid !== uid) rajanCollabs = {uid, on: false, at: 0, known: new Map(), invites: [], ready: Promise.resolve()};
    return rajanCollabs;
}

// Learns whether collabs are switched on, and which invitations wait.
function loadRajanCollabs(again) {
    const mine = myRajanCollabs();
    if (!mine.uid || (!again && Date.now() - mine.at < 600000)) return mine.ready;
    mine.at = Date.now();
    return mine.ready = db.collection('collabs').where('partnerId', '==', mine.uid).where('status', '==', 'invited').limit(50)
        .get({source: 'server'}).then(({docs}) => {
            mine.on = true;
            mine.invites = docs.sort((a, b) => rajanTimeValue(b.data().createdAt) - rajanTimeValue(a.data().createdAt));
        }, error => {
            console.warn('Collabs:', error);
            if (error.code === 'permission-denied') mine.on = false;
            else mine.at = 0;
        }).then(() => { if (rajanCollabs === mine) paintRajanInvites(); });
}
function openRajanInvites() { return myRajanCollabs().invites.filter(doc => !rajanBlocked(doc.data().ownerId)); }
// A dot on the heart of Home while an invitation waits, and the field for a new Short once collabs are on.
function paintRajanInvites() {
    const waiting = openRajanInvites().length > 0;
    document.querySelectorAll('.inbox-button').forEach(button => {
        button.classList.toggle('waiting', waiting);
        button.setAttribute('aria-label', waiting ? 'Notifications, an invitation is waiting' : 'Notifications');
    });
    const field = document.getElementById('reelCollabField');
    if (field) field.hidden = !rajanCollabs.on;
}

// ================= BOTH NAMES =================

// The accepted partner of a Short, as far as this phone knows. Blocked accounts are not named.
function rajanCollabPartner(id) {
    const partner = myRajanCollabs().known.get(id)?.partner || '';
    return partner && !rajanBlocked(partner) ? partner : '';
}
let rajanCollabQueue = null;
// Shorts asked for at the same moment share one request, which can hold 30 ids.
function learnRajanCollab(id) {
    const mine = myRajanCollabs(), known = mine.known.get(id);
    if (known && Date.now() - known.at < 600000) return known.answer;
    if (!rajanCollabQueue || rajanCollabQueue.mine !== mine || rajanCollabQueue.ids.length >= 30) {
        const queue = rajanCollabQueue = {mine, ids: []};
        queue.answer = new Promise(resolve => setTimeout(resolve, 20)).then(async () => {
            if (rajanCollabQueue === queue) rajanCollabQueue = null;
            const {docs} = await db.collection('collabs').where('status', '==', 'accepted')
                .where('reelId', 'in', queue.ids).limit(30).get({source: 'server'});
            return new Map(docs.map(doc => [doc.id, doc.data().partnerId]));
        });
    }
    rajanCollabQueue.ids.push(id);
    const entry = {at: Date.now(), partner: known?.partner || ''};
    entry.answer = rajanCollabQueue.answer.then(found => { entry.partner = found.get(id) || ''; }, error => {
        // Rules from before collabs refuse this, and asking again would not help. A failed connection may pass.
        if (error.code !== 'permission-denied') entry.at = 0;
    }).then(() => { if (rajanCollabs === mine && mine.known.get(id) === entry) paintRajanCollabs(id); });
    mine.known.set(id, entry);
    return entry.answer;
}
function keepRajanCollab(id, partner) {
    myRajanCollabs().known.set(id, {at: Date.now(), partner, answer: Promise.resolve()});
    paintRajanCollabs(id);
}
function paintRajanCollab(node) {
    const partner = rajanCollabPartner(node.dataset.collab);
    if (node.dataset.partner === partner) return;
    node.dataset.partner = partner;
    node.replaceChildren(...(partner ? [' and ', rajanName(partner, '', '', 'span')] : []));
}
function paintRajanCollabs(id) {
    document.querySelectorAll('[data-collab]').forEach(node => { if (!id || node.dataset.collab === id) paintRajanCollab(node); });
}
// " and name", placed behind the name of the member who posted the Short. Empty without a partner.
function rajanCollabName(id) {
    const node = element('span', null, 'collab-name');
    node.dataset.collab = id;
    paintRajanCollab(node);
    void learnRajanCollab(id).then(() => paintRajanCollab(node));
    return node;
}
// A tap on two names asks whose profile to open.
function openRajanAuthors(id, ownerId, saved) {
    const partner = rajanCollabPartner(id);
    if (!partner) return publicCard(ownerId);
    const view = panel('Collab');
    for (const [uid, name] of [[ownerId, saved], [partner, '']]) {
        const row = element('div', null, 'rs-row');
        const person = rajanSocialButton('', () => { view.close(); return publicCard(uid); });
        person.className = 'person';
        person.append(rajanAvatar(rajanShownName(uid, name), uid), rajanName(uid, name, '@'));
        row.append(person);
        addRajanFollow(row, uid);
        view.append(row);
    }
}

// ================= PROFILES =================

// A member's own Shorts and the ones they accepted, newest first. Totals of views use rajanOwnItems() alone.
async function rajanProfileShorts(uid) {
    const copy = 'items-shorts-' + uid;
    const shared = db.collection('collabs').where('partnerId', '==', uid).where('status', '==', 'accepted').limit(101)
        .get({source: 'server'}).then(({docs}) => docs, error => error);
    const own = await rajanOwnItems('reels', uid), found = await shared;
    if (!Array.isArray(found)) {
        console.warn('Shared Shorts:', found);
        return found.code !== 'permission-denied' && await readRajanCopy(auth.currentUser?.uid, copy) || own;
    }
    const ids = new Set(own.map(({id}) => id));
    const list = [...own, ...found.filter(doc => !ids.has(doc.id) && !rajanBlocked(doc.data().ownerId))
        .map(doc => ({id: doc.id, time: rajanTimeValue(doc.data().postedAt), collab: true}))].sort((a, b) => b.time - a.time);
    keepRajanCopy(copy, () => list.map(({id, time, collab}) => ({id, time, ...(collab && {collab})})));
    return list;
}

// ================= INVITING =================

function rajanCollabHandle(text) { return String(text || '').trim().replace(/^@/, '').toLowerCase(); }
// The account behind a username, or an error that says why it cannot be invited.
async function findRajanPartner(text) {
    const name = rajanCollabHandle(text);
    if (!RAJAN_USERNAME.test(name)) throw new Error('Write one username, for example @priya_01.');
    const uid = (await db.collection('usernames').doc(name).get({source: 'server'})).data()?.uid;
    if (!uid || rajanBlocked(uid)) throw new Error('No account with the name @' + name + '.');
    if (uid === rajanSocialUser().uid) throw new Error('You cannot invite yourself.');
    return uid;
}
async function inviteRajanPartner(reelId, partnerId) {
    // Its time sorts the Short on the partner's profile. The rules compare it with the Short.
    const short = await rajanServerDoc(db.collection('reels').doc(reelId));
    if (!short.exists) throw new Error('This Short is already deleted.');
    await rajanCollabRef(reelId).set({reelId, ownerId: rajanSocialUser().uid, partnerId, status: 'invited',
        postedAt: short.data().createdAt, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
}
// Called when a Short is deleted. The rules refuse this when there was no invitation.
function dropRajanCollab(id) {
    if (myRajanCollabs().on) rajanCollabRef(id).delete().catch(() => {});
    rajanCollabs.known.delete(id);
}

// For the member who posted the Short: invite, take back or end.
async function collabPanel(reelId) {
    const view = panel('Collab');
    const body = element('div', null, 'collab-body');
    body.append(element('p', 'Loading...', 'empty'));
    view.append(element('p', 'Invite one member. If they accept, both names stand on this Short and it shows on both profiles. Its comments and views stay with you.', 'muted note-hint'), body);
    const form = () => {
        const name = element('input');
        name.maxLength = 21;
        name.placeholder = '@username';
        name.autocapitalize = 'none';
        name.setAttribute('aria-label', 'Username to invite');
        const send = rajanSocialButton('Invite', async () => {
            await inviteRajanPartner(reelId, await findRajanPartner(name.value)).catch(error => {
                throw error.code === 'permission-denied' ? new Error('This member cannot be invited to this Short.') : error;
            });
            await draw();
        });
        send.className = 'primary';
        return [name, send];
    };
    const draw = async () => {
        let doc;
        try { doc = await rajanCollabRef(reelId).get({source: 'server'}); }
        catch (error) {
            body.replaceChildren(element('p', error.code === 'permission-denied'
                ? 'This is not switched on yet. Please try again later.' : 'Could not load. Check your connection.', 'empty'));
            return;
        }
        const {partnerId, status} = doc.data() || {};
        keepRajanCollab(reelId, status === 'accepted' ? partnerId : '');
        if (!doc.exists) return body.replaceChildren(...form());
        const row = element('div', null, 'rs-row');
        const person = rajanSocialButton('', () => publicCard(partnerId));
        person.className = 'person';
        const text = element('span', null, 'person-text');
        text.append(rajanName(partnerId, '', '@'), element('small', {invited: 'Invited, no answer yet', accepted: 'Collaborator', declined: 'Said no, or left'}[status]));
        person.append(rajanAvatar(rajanShownName(partnerId, ''), partnerId), text);
        row.append(person);
        if (status === 'declined') return body.replaceChildren(row, element('p', 'You can invite someone else.', 'muted note-hint'), ...form());
        row.append(rajanSocialButton(status === 'invited' ? 'Cancel' : 'Remove', async () => {
            if (status === 'accepted' && !confirm('Remove this member from your Short?')) return;
            await rajanCollabRef(reelId).delete();
            await draw();
        }));
        body.replaceChildren(row);
    };
    await draw();
}

// ================= ANSWERING =================

async function answerRajanCollab(id, status) {
    await rajanCollabRef(id).update({status, answeredAt: firebase.firestore.FieldValue.serverTimestamp()});
    const mine = myRajanCollabs();
    mine.invites = mine.invites.filter(doc => doc.id !== id);
    keepRajanCollab(id, status === 'accepted' ? mine.uid : '');
    paintRajanInvites();
}
async function leaveRajanCollab(id) {
    if (!confirm('Remove yourself from this Short? It leaves your profile and your name is taken off.')) return;
    await answerRajanCollab(id, 'declined');
    if (document.querySelector('.profile-tabs .active[aria-label="My shorts"]')) void renderRajanProfileGrid('reels');
}
// After a block.
async function endRajanCollabs(me, other) {
    if (!myRajanCollabs().on) return;
    const find = (ownerId, partnerId) => db.collection('collabs').where('ownerId', '==', ownerId).where('partnerId', '==', partnerId).limit(50).get({source: 'server'});
    const [mine, theirs] = await Promise.all([find(me, other), find(other, me)]);
    await Promise.all([...mine.docs.filter(doc => doc.data().status !== 'declined').map(doc => doc.ref.delete()),
        ...theirs.docs.filter(doc => doc.data().status !== 'declined').map(doc => answerRajanCollab(doc.id, 'declined'))]);
}
// The entry for the menu of a Short, or null for members who have no part in it.
function rajanCollabOption(id, ownerId) {
    const {uid, on} = myRajanCollabs();
    if (on && ownerId === uid) return ['Collab', () => collabPanel(id)];
    if (uid && rajanCollabPartner(id) === uid) return ['Remove me from this Short', () => leaveRajanCollab(id)];
    return null;
}

// Invitations stand above the other notifications.
async function addRajanInvites(view) {
    const box = element('div', null, 'invites');
    view.append(box);
    await loadRajanCollabs(true);
    for (const invite of openRajanInvites()) {
        const {ownerId} = invite.data();
        const short = await rajanContentDoc('reels', invite.id).catch(() => null);
        if (!view.open) return;
        // Deleted since. Saying no clears the invitation.
        if (short && !short.exists) { answerRajanCollab(invite.id, 'declined').catch(() => {}); continue; }
        const card = element('article', null, 'report');
        const title = element('strong');
        title.append(rajanName(ownerId, '', '@', 'span'), ' invites you to a collab Short');
        const caption = String(short?.data().caption || '').trim().split('\n')[0];
        const actions = element('div', null, 'report-actions');
        const answer = status => async () => { await answerRajanCollab(invite.id, status); card.remove(); };
        actions.append(rajanSocialButton('Accept', answer('accepted')), rajanSocialButton('Decline', answer('declined')),
            rajanSocialButton('Watch', async () => openProfileMedia('reels', short || await rajanContentDoc('reels', invite.id))));
        actions.firstChild.className = 'primary';
        card.append(title, ...(caption ? [element('p', caption)] : []),
            element('small', 'If you accept, your name stands on it and it shows on your profile. You can leave later.', 'muted'), actions);
        box.append(card);
    }
}
