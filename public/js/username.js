// Usernames can change, and photos, Shorts, comments, stories and chats keep the one from when they were made.
// So a name on screen always belongs to an account id: it starts with what is known and follows the directory.

const rajanHandles = new Map();
// A name is asked for again after ten minutes, because the app can stay open for days. Names asked for at the same moment share one request.
const rajanNameChecks = new Map();
let rajanNameQueue = null;
function askRajanName(uid) {
    if (!rajanNameQueue || (rajanNameQueue.ids.size >= 20 && !rajanNameQueue.ids.has(uid))) {
        const queue = rajanNameQueue = {ids: new Set()};
        queue.answer = new Promise(resolve => setTimeout(resolve, 20)).then(async () => {
            if (rajanNameQueue === queue) rajanNameQueue = null;
            const found = await db.collection('usernames').where('uid', 'in', [...queue.ids]).limit(20).get({source: 'server'});
            return new Map(found.docs.map(doc => [doc.data().uid, doc.id]));
        });
    }
    rajanNameQueue.ids.add(uid);
    return rajanNameQueue.answer.then(names => {
        const name = names.get(uid) || '';
        keepRajanName(uid, name);
        return name;
    });
}
function checkRajanName(uid) {
    let check = rajanNameChecks.get(uid);
    if (!check || Date.now() - check.at > 600000) {
        check = {at: Date.now(), answer: askRajanName(uid)};
        rajanNameChecks.set(uid, check);
        const again = () => { if (rajanNameChecks.get(uid) === check) rajanNameChecks.delete(uid); };
        check.answer.then(name => { if (!name) again(); }, again);
    }
    return check.answer;
}
function keepRajanName(uid, name) {
    if ((rajanHandles.get(uid) || '') === name) return;
    if (!name) { rajanHandles.delete(uid); return; }
    rajanHandles.set(uid, name);
    keepRajanKnown();
    document.querySelectorAll('[data-name-of]').forEach(node => { if (node.dataset.nameOf === uid) node.textContent = (node.dataset.nameBefore || '') + name; });
}

// The current username. One that is known is used at once and checked in the background; fresh waits for the server.
async function handleFor(uid, fresh) {
    const known = rajanHandles.get(uid);
    const check = fresh === true ? askRajanName(uid) : checkRajanName(uid);
    if (known && fresh !== true) { check.catch(() => {}); return known; }
    return check.catch(error => { if (error.code === 'unavailable') return known || ''; throw error; });
}
function rajanShownName(uid, saved) {
    return (saved !== RAJAN_LEFT && rajanHandles.get(uid)) || saved || 'User';
}
// A name on screen. saved is the one kept in the document, for accounts that the directory does not have.
function rajanName(uid, saved, before = '', tag = 'strong') {
    const node = element(tag, before + rajanShownName(uid, saved));
    if (!uid || saved === RAJAN_LEFT) return node;
    node.dataset.nameOf = uid;
    markRajanPremium(node, uid);
    node.dataset.nameBefore = before;
    // A newer answer may have come from elsewhere in the meantime.
    checkRajanName(uid).then(() => { node.textContent = before + rajanShownName(uid, saved); }).catch(() => {});
    return node;
}

// ================= CHANGE USERNAME =================

const RAJAN_USERNAME = /^[a-z0-9_]{3,20}$/;
async function changeRajanUsername(name) {
    const user = rajanSocialUser();
    if (!RAJAN_USERNAME.test(name)) throw new Error('Use 3 to 20 characters: a-z, 0-9 and _ only.');
    // A photo or Short on its way carries the old name, and the rules would refuse it after the change.
    await Promise.all(rajanSaving);
    const userRef = db.collection('users').doc(user.uid);
    const names = db.collection('usernames');
    if (rajanMarks.on && await rajanNameTooClose(name, user.uid)) throw new Error(RAJAN_TOO_CLOSE);
    const change = await db.runTransaction(async tx => {
        const profile = (await tx.get(userRef)).data();
        if (!profile) throw new Error('Profile not available.');
        const taken = await tx.get(names.doc(name));
        const old = profile.username || '';
        const markRef = db.collection('accountMarks').doc(user.uid);
        const mark = rajanMarks.on ? (await tx.get(markRef)).data() : null;
        if (old === name) return {username: name};
        if (taken.exists && taken.data().uid !== user.uid) throw new Error('@' + name + ' is taken. Choose another one.');
        const now = Date.now();
        // Shorts tag people by username. The earlier names, with their dates, keep old tags with the right member.
        const change = {
            username: name, usernameAt: now,
            pastUsernames: [...(profile.pastUsernames || []), ...(old ? [{name: old, from: profile.usernameAt || 0, until: now}] : [])].slice(-50)
        };
        // The badge was given to the old name.
        if (RAJAN_VERIFIED[mark?.kind]) {
            tx.delete(markRef);
            tx.delete(db.collection('verifiedNames').doc(rajanNameShape(mark.username)));
        }
        if (!taken.exists) tx.set(names.doc(name), {uid: user.uid, username: name});
        if (old) tx.delete(names.doc(old));
        tx.update(userRef, change);
        return change;
    });
    if (auth.currentUser?.uid !== user.uid) return;
    localStorage.setItem('rajan_username', name);
    if (rajanMe?.uid === user.uid) Object.assign(rajanMe.data, change);
    keepRajanName(user.uid, name);
    if (rajanVerified(user.uid)) { keepRajanMark(user.uid); paintRajanPremium(); }
    await loadRajanMe(true);
    if (rajanFeed) keepRajanStart(rajanFeed, 0);
}

async function changeUsernamePanel() {
    rajanSocialUser();
    const view = panel('Change username');
    const wait = element('p', 'Loading...', 'empty');
    view.append(wait);
    // The published Firestore rules may still be from before v57.
    try { await db.collection('release').doc('v57').get({source: 'server'}); }
    catch (error) {
        wait.textContent = error.code === 'permission-denied'
            ? 'This is not switched on yet. Please try again later.' : 'Could not load. Check your connection.';
        return;
    }
    const current = (await loadRajanMe()).username || '';
    if (!view.isConnected) return;
    const form = element('form', null, 'username-form');
    const input = element('input');
    input.value = current;
    input.maxLength = 20;
    input.autocapitalize = 'none';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', 'New username');
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');
    const save = element('button', 'Save', 'primary');
    save.type = 'submit';
    save.disabled = true;
    const typed = () => input.value.trim().toLowerCase().replace(/^@/, '');
    let timer, saving = false;
    input.oninput = () => {
        clearTimeout(timer);
        const name = typed();
        save.disabled = true;
        status.textContent = '';
        if (!name || name === current) return;
        if (!RAJAN_USERNAME.test(name)) { status.textContent = 'Use 3 to 20 characters: a-z, 0-9 and _ only.'; return; }
        status.textContent = 'Checking...';
        timer = setTimeout(async () => {
            let text, free = true;
            try {
                free = !(await db.collection('usernames').doc(name).get({source: 'server'})).exists;
                text = '@' + name + (free ? ' is available.' : ' is taken. Choose another one.');
                if (free && rajanMarks.on && await rajanNameTooClose(name, auth.currentUser.uid)) { free = false; text = RAJAN_TOO_CLOSE; }
            } catch { text = 'Could not check. Look at your connection, or tap Save to try.'; }
            if (typed() !== name || saving) return;
            status.textContent = text;
            save.disabled = !free;
        }, 350);
    };
    form.onsubmit = async event => {
        event.preventDefault();
        if (save.disabled || saving) return;
        saving = true;
        save.disabled = input.disabled = true;
        status.textContent = 'Saving...';
        try {
            await changeRajanUsername(typed());
            view.close();
            alert('Aapka username ab @' + typed() + ' hai.');
        } catch (error) {
            console.warn('Username:', error);
            status.textContent = error.code === 'unavailable' ? RAJAN_NOT_LOADED : error.message;
            save.disabled = input.disabled = false;
        } finally { saving = false; }
    };
    form.append(input, status, save);
    if (rajanVerified(auth.currentUser.uid)) form.prepend(element('p', 'You lose your verified badge with a new username. You can ask for it again afterwards.', 'trust-note'));
    wait.replaceWith(form, element('p', 'Your photos, chats and followers stay, and everyone sees the new name. You still log in with your email. '
        + 'Your old username becomes free for others, and old links to your profile stop working.', 'muted note-hint'));
    input.focus();
}

// Whether a Short tags this member, under the name they had when it was shared.
function rajanTagsMe(short, me) {
    const time = rajanTimeValue(short.createdAt) || Date.now();
    return [...(me.pastUsernames || []), {name: me.username, from: me.usernameAt || 0, until: Infinity}]
        .some(({name, from, until}) => name && time >= from && time < until && rajanTagsMember(short.taggedPeople, name));
}
