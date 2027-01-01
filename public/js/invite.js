// Invite & Earn: free Premium days for a member whose friends join and really use Social.
// invites/{uid of the friend} is written together with the friend's new profile, so nobody who is already
// here can become "invited". It counts the days on which the friend opened Social with a verified email.
// On the third day a moderator sees the friend, looks at the account and gives the days. Nothing is given
// by itself, because new email addresses cost nothing. firestore.rules checks each of these steps.

// days: how long a friend must use Social. Also in firestore.rules. reward: Premium days for each friend.
const RAJAN_INVITE = {days: 3, reward: 7, keep: 30 * 86400000};
// Stays false while the published rules do not know invites. Then nothing about them is shown.
let rajanInvites = {on: localStorage.getItem('rajan_invites') === 'on', waiting: 0};

// A link from a friend is kept until the account is made. Only the first account on a phone counts.
function keepRajanInvite() {
    const link = /^#invite=([A-Za-z0-9-]{1,128})$/.exec(window.location.hash);
    if (!link) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (!localStorage.getItem('rajan_device')) localStorage.setItem('rajan_invited_by', JSON.stringify({by: link[1], at: Date.now()}));
}
keepRajanInvite();
window.addEventListener('hashchange', keepRajanInvite);

function rajanInvitedBy() {
    if (localStorage.getItem('rajan_device')) return '';
    try {
        const {by, at} = JSON.parse(localStorage.getItem('rajan_invited_by'));
        return Date.now() - at < RAJAN_INVITE.keep ? by : '';
    } catch { return ''; }
}

// Days of India, numbered like in firestore.rules.
const rajanInviteDay = () => Math.floor((Date.now() + 19800000) / 86400000);

// Runs when the app opens or comes back. Counts today for a member who was invited, until the third day.
async function countRajanInviteDay() {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
        if (!rajanInvites.on) {
            await db.collection('release').doc('invites').get({source: 'server'});
            rajanInvites.on = true;
            localStorage.setItem('rajan_invites', 'on');
            redrawRajanSettings();
        }
        const key = 'rajan_invite_day:' + uid, today = rajanInviteDay(), known = localStorage.getItem(key);
        if (known === 'done' || known === String(today)) return;
        const ref = db.collection('invites').doc(uid);
        const invite = (await ref.get({source: 'server'})).data();
        if (!invite || invite.days >= RAJAN_INVITE.days) return localStorage.setItem(key, 'done');
        if (invite.last < today) await ref.update({days: invite.days + 1, last: today});
        localStorage.setItem(key, String(today));
    } catch (error) { console.warn('Invite:', error); }
}

// ================= FOR MEMBERS =================

async function shareRajanInvite() {
    const text = 'Join me on Social: ' + RAJAN_SITE + (rajanInvites.on ? '#invite=' + rajanSocialUser().uid : '');
    if (navigator.share) return navigator.share({title: 'Social', text}).catch(() => {});
    try { await navigator.clipboard.writeText(text); alert('Invite copied. Paste it in any chat.'); }
    catch { alert(text); }
}

function rajanInviteStatus({days, status}) {
    if (status === 'paid') return RAJAN_INVITE.reward + ' days of Premium added';
    if (status === 'refused') return 'Does not count';
    return days >= RAJAN_INVITE.days ? 'Being checked' : 'Used Social on ' + days + ' of ' + RAJAN_INVITE.days + ' days';
}

// name: what the directory knows. An account without a name there has not finished signing up, or was deleted.
function rajanInvitePerson(uid, name, line) {
    const person = rajanSocialButton('', () => publicCard(uid));
    person.className = 'person';
    const text = element('span');
    text.append(rajanName(uid, name || 'unknown', '@'), element('small', line));
    person.append(rajanAvatar(name || 'unknown', uid), text);
    return person;
}

async function inviteEarnPanel() {
    const {uid} = rajanSocialUser();
    const view = panel('Invite & Earn');
    const top = element('div', null, 'premium-top');
    top.innerHTML = rajanIcon('addPerson');
    top.append(element('strong', RAJAN_INVITE.reward + ' days of Premium'), element('p', 'for every friend who joins and uses Social'));
    const share = rajanSocialButton('Invite friends', shareRajanInvite);
    share.className = 'primary invite-share';
    const steps = element('ol', null, 'premium-steps');
    for (const text of ['Send your link to a friend who is not on Social yet.',
        'Your friend opens the link, creates an account and verifies the email.',
        'Your friend uses Social on ' + RAJAN_INVITE.days + ' different days.',
        'A person checks the account, then you get ' + RAJAN_INVITE.reward + ' days. This can take a day.']) steps.append(element('li', text));
    const friends = element('div');
    friends.append(element('p', 'Loading...', 'empty'));
    view.append(top, share, element('h3', 'How it works'), steps,
        element('p', 'Only the first account on a phone counts. Your own extra accounts and fake accounts do not. The reward is Premium time, not money.', 'muted note-hint'),
        element('h3', 'Your friends'), friends);
    try {
        const docs = (await db.collection('invites').where('by', '==', uid).limit(100).get({source: 'server'})).docs
            .sort((a, b) => rajanTimeValue(b.data().createdAt) - rajanTimeValue(a.data().createdAt));
        const names = await Promise.all(docs.map(doc => handleFor(doc.id).catch(() => '')));
        friends.replaceChildren(...docs.map((doc, i) => {
            const row = element('div', null, 'rs-row');
            row.append(rajanInvitePerson(doc.id, names[i], rajanInviteStatus(doc.data())));
            return row;
        }));
        if (!docs.length) friends.append(element('p', 'Nobody has joined with your link yet.', 'empty'));
    } catch (error) {
        console.warn('Invited friends:', error);
        friends.replaceChildren(element('p', 'Could not load. Check your connection.', 'empty'));
    }
}

// ================= FOR MODERATORS =================

async function loadRajanInvites() {
    const {docs} = await db.collection('invites').where('status', '==', 'new').where('days', '==', RAJAN_INVITE.days).limit(100).get({source: 'server'});
    rajanInvites.waiting = docs.length;
    refreshRajanSettings();
    return docs;
}

// Gives the days for all these friends of one member. A friend who was already paid for stops it.
async function payRajanInvites(by, refs) {
    const me = rajanSocialUser().uid;
    const membership = db.collection('premium').doc(by);
    await db.runTransaction(async tx => {
        const before = (await tx.get(membership)).data();
        for (const ref of refs) if ((await tx.get(ref)).data()?.status !== 'new') throw new Error('This list has changed. Open it again.');
        refs.forEach(ref => tx.update(ref, {status: 'paid'}));
        tx.set(membership, {
            until: firebase.firestore.Timestamp.fromMillis(Math.max(before?.until.toMillis() || 0, Date.now()) + refs.length * RAJAN_INVITE.reward * 86400000),
            ...(before?.plusUntil && {plusUntil: before.plusUntil}),
            by: me, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
    });
    await loadRajanPremium(true);
}

async function inviteRewardsPanel() {
    rajanSocialUser();
    const view = panel('Invite rewards');
    const list = element('div');
    list.append(element('p', 'Loading...', 'empty'));
    view.append(element('p', 'Only moderators see this. Open each friend before you give the days. An account without a photo, posts or followers, '
        + 'or several that joined within minutes, can be fake.', 'muted note-hint'), list);
    const draw = async () => {
        const groups = new Map();
        for (const doc of await loadRajanInvites()) {
            const {by} = doc.data();
            groups.set(by, [...(groups.get(by) || []), doc]);
        }
        const name = uid => handleFor(uid).catch(() => '');
        list.replaceChildren(...await Promise.all([...groups].map(async ([by, docs]) => {
            const box = element('div', null, 'premium-request');
            const days = docs.length * RAJAN_INVITE.reward, inviter = await name(by) || 'unknown';
            box.append(rajanInvitePerson(by, inviter, 'Invited ' + docs.length + (docs.length === 1 ? ' friend' : ' friends')));
            for (const doc of docs) {
                const friend = await name(doc.id), row = element('div', null, 'rs-row');
                row.append(rajanInvitePerson(doc.id, friend, 'Joined ' + new Date(rajanTimeValue(doc.data().createdAt)).toLocaleString('en-IN', {dateStyle: 'medium', timeStyle: 'short'})),
                    rajanSocialButton('Fake', async () => {
                        if (!confirm('Is @' + (friend || 'unknown') + ' a fake account? @' + inviter + ' gets nothing for it.')) return;
                        await doc.ref.update({status: 'refused'});
                        await draw();
                    }));
                box.append(row);
            }
            const give = rajanSocialButton('Give ' + days + ' days', async () => {
                if (!confirm('Give @' + inviter + ' Premium for ' + days + ' days?')) return;
                await payRajanInvites(by, docs.map(doc => doc.ref));
                await draw();
            });
            give.className = 'invite-give';
            box.append(give);
            return box;
        })));
        if (!groups.size) list.append(element('p', 'No friends to check.', 'empty'));
    };
    try { await draw(); }
    catch (error) {
        console.warn('Invite rewards:', error);
        list.replaceChildren(element('p', 'Could not load. Check your connection.', 'empty'));
    }
}
