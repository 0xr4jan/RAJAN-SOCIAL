// Deleting an account from the app, with what the member shared.
// firestore.rules lets a member remove their messages, votes, views and followers only after leavingAt
// is set on their profile. It cannot be taken back, so a stopped deletion can only be finished.
// The profile goes last: until then the member can log in and carry on.

// The name that a chat keeps for someone who left. Real usernames have no capitals or spaces.
const RAJAN_LEFT = 'Deleted account';

// Nothing is left to read in a chat whose only writer has gone.
function rajanEmptiedChat(chat) {
    return !chat.lastSenderId && Object.values(chat.usernames || {}).includes(RAJAN_LEFT);
}

async function deleteRajanRefs(refs) {
    for (let i = 0; i < refs.length; i += 400) {
        const batch = db.batch();
        refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
        await batch.commit();
    }
}

// Deletes everything a query finds, one page after another. before(doc) removes what belongs to it.
async function deleteRajanFound(query, size, before) {
    for (;;) {
        const {docs} = await query.limit(size).get({source: 'server'});
        for (const doc of before ? docs : []) await before(doc);
        await deleteRajanRefs(docs.map(doc => doc.ref));
        if (docs.length < size) return;
    }
}

async function inRajanGroups(items, size, work) {
    for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
}

// The id and author of every photo or short, without the pictures.
async function allRajanContent(kind) {
    const found = new Map(), size = 1000;
    for (let last; ;) {
        const page = await rajanFields(kind, size, ['userId', 'createdAt'],
            last && {fieldFilter: {field: {fieldPath: 'createdAt'}, op: 'LESS_THAN_OR_EQUAL', value: {timestampValue: last}}});
        const known = found.size;
        page.forEach(({id, fields}) => found.set(id, fields.userId?.stringValue));
        if (page.length < size || found.size === known) return [...found].map(([id, userId]) => ({id, userId}));
        last = page.at(-1).fields.createdAt.timestampValue;
    }
}

async function deleteRajanStories(uid) {
    for (const kind of ['stories', 'closeStories']) {
        const latest = db.collection(kind).doc(uid);
        await deleteRajanFound(latest.collection('items').orderBy('createdAt'), 50, async doc => {
            await deleteRajanFound(doc.ref.collection('views').orderBy('createdAt'), 100);
            const parts = doc.data().video?.parts || 0;
            await deleteRajanRefs(['music', ...Array.from({length: parts}, (_, i) => 'video' + i)].map(name => doc.ref.collection('media').doc(name)));
        });
        await deleteRajanRefs([latest.collection('media').doc('music'), latest]);
    }
    await deleteRajanFound(rajanHighlightSets(uid).orderBy('createdAt'), 30);
}

// The other member keeps their own messages, under the name "Deleted account".
async function leaveRajanChat(chat, uid) {
    const {members, usernames, lastSenderId} = chat.data();
    const messages = chat.ref.collection('messages');
    await deleteRajanFound(messages.where('senderId', '==', uid), 100);
    if (usernames?.[members.find(id => id !== uid)] === RAJAN_LEFT) return chat.ref.delete();
    const gone = firebase.firestore.FieldValue.delete();
    const theirs = !(await messages.limit(1).get({source: 'server'})).empty;
    await chat.ref.update({
        ['usernames.' + uid]: RAJAN_LEFT,
        ...(!theirs ? {lastMessage: gone, lastSenderId: gone, lastMessageAt: gone}
            : lastSenderId === uid && {lastMessage: ''})
    });
}

async function deleteRajanData(user, tell) {
    const {uid} = user;
    const own = (name, field) => db.collection(name).where(field, '==', uid);

    tell('Deleting your photos and shorts...');
    const [posts, reels] = await Promise.all(['posts', 'reels'].map(allRajanContent));
    const mine = item => item.userId === uid;
    await deleteRajanRefs(posts.filter(mine).map(({id}) => db.collection('posts').doc(id)));
    await inRajanGroups(reels.filter(mine), 5, ({id}) => removeRajanReel(user, id));
    // Only this login may delete the video files, so they cannot be left for later.
    await retryRajanReelCleanup(user);
    if (rajanReelCleanupEntries(uid).length) throw new Error('A video could not be deleted yet. Try again in a few minutes.');

    tell('Deleting your stories...');
    await deleteRajanStories(uid);

    // Likes, votes and views carry no author field to search for, so each one is removed by its address.
    tell('Deleting your likes and comments...');
    const others = [['posts', posts], ['reels', reels]].flatMap(([kind, list]) =>
        list.filter(item => !mine(item)).map(({id}) => ({kind, ref: db.collection(kind).doc(id)})));
    await deleteRajanRefs(others.flatMap(({kind, ref}) =>
        ['likes', 'views', ...(kind === 'reels' ? ['votes'] : [])].map(name => ref.collection(name).doc(uid))));
    await inRajanGroups(others, 10, async ({ref}) => {
        try { await deleteRajanFound(ref.collection('comments').where('userId', '==', uid), 30); }
        catch (error) {
            // Its author has deleted the photo or short in the meantime, so nobody can open the comments.
            if (error.code !== 'permission-denied' || (await ref.get({source: 'server'})).exists) throw error;
        }
    });

    tell('Deleting your follows and lists...');
    for (const [name, field] of [['reposts', 'userId'], ['follows', 'followerId'], ['follows', 'followingId'],
        ['closeFriends', 'ownerId'], ['closeFriends', 'friendId'], ['blocks', 'ownerId']]) await deleteRajanFound(own(name, field), 100);

    tell('Deleting what you have in groups...');
    await deleteRajanGroupData(uid);

    tell('Deleting your messages...');
    const chats = await db.collection('chats').where('members', 'array-contains', uid).get({source: 'server'});
    await inRajanGroups(chats.docs, 5, chat => leaveRajanChat(chat, uid));
    await deleteRajanRefs([db.collection('notes').doc(uid), db.collection('avatars').doc(uid)]);
    // Rules from before collabs, promotions and public profiles refuse these, and then there is nothing to delete.
    for (const field of ['ownerId', 'partnerId']) await deleteRajanFound(own('collabs', field), 50).catch(error => { if (error.code !== 'permission-denied') throw error; });
    await deleteRajanFound(own('promotions', 'ownerId'), 50).catch(error => { if (error.code !== 'permission-denied') throw error; });
    await db.collection('profiles').doc(uid).delete().catch(error => { if (error.code !== 'permission-denied') throw error; });
    // Rules from before v68 do not know these, and then there is nothing to delete.
    const visits = db.collection('profileVisits').doc(uid);
    for (const [name, field] of [['days', 'day'], ['named', 'at']]) await deleteRajanFound(visits.collection(name).orderBy(field), 31)
        .catch(error => { if (error.code !== 'permission-denied') throw error; });
    // Rules from before invites do not know these.
    await deleteRajanFound(own('invites', 'by'), 100)
        .catch(error => { if (error.code !== 'permission-denied') throw error; });
    // The same goes for the badge, from before v79. The protected name goes first, because the mark says which one it is.
    try {
        const mark = (await db.collection('accountMarks').doc(uid).get({source: 'server'})).data();
        if (mark?.username) await db.collection('verifiedNames').doc(rajanNameShape(mark.username)).delete();
    } catch (error) { if (error.code !== 'permission-denied') throw error; }
    for (const name of ['privacy', 'accountMarks', 'invites', 'verifyRequests', 'supportTickets', 'premiumRequests', 'premiumLooks', 'premium']) await db.collection(name).doc(uid).delete().catch(error => { if (error.code !== 'permission-denied') throw error; });
}

function forgetRajanAccountHere(uid) {
    clearRajanDrafts(uid);
    Object.keys(localStorage).filter(key => key.includes(uid)).forEach(key => localStorage.removeItem(key));
    leaveRajanAccount();
}

async function deleteRajanAccount(user, password, tell) {
    const confirmPassword = () => globalThis.rajanDiscover ? globalThis.rajanDiscover.reauthenticate(user, password) : user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, password));
    tell('Checking your password...');
    await confirmPassword();
    const profile = db.collection('users').doc(user.uid);
    // The password check renews the connection, and a read at that moment would fail as if there were none.
    const saved = await rajanServerDoc(profile);
    // Without a profile an earlier try got as far as the login itself.
    if (saved.exists) {
        if (!saved.data().leavingAt) await profile.update({leavingAt: firebase.firestore.FieldValue.serverTimestamp()});
        await deleteRajanData(user, tell);
        tell('Closing your account...');
        // Firebase deletes a login only within minutes of the password.
        await confirmPassword();
        const {username} = saved.data();
        const batch = db.batch();
        if (username) batch.delete(db.collection('usernames').doc(username));
        batch.delete(db.collection('limits').doc(user.uid));
        batch.delete(profile);
        // If the login cannot be deleted now, the next login on this device still leads back here.
        localStorage.setItem('rajan_leaving:' + user.uid, '1');
        await batch.commit();
    }
    for (let tries = 3; ; tries--) {
        try { await user.delete(); break; }
        catch (error) {
            if (tries === 1) throw error;
            await new Promise(resolve => setTimeout(resolve, 1500));
        }
    }
    forgetRajanAccountHere(user.uid);
}

function rajanLeaveError(error) {
    if (['auth/wrong-password', 'auth/invalid-credential'].includes(error.code)) return 'That password is not right.';
    if (error.code === 'auth/too-many-requests') return 'Too many tries. Wait a few minutes and try again.';
    if (error.code === 'auth/network-request-failed' || !navigator.onLine) return 'No connection. Connect to the internet and tap the button again.';
    return 'Not finished: ' + (error.message || error) + ' Tap the button to continue.';
}

// The password box and the button. From the first tap on, this is all the app shows.
// sure is the question before a new deletion. Without it the form finishes an earlier one.
function rajanLeaveForm(user, label, sure) {
    const form = element('form', null, 'leave-form');
    const password = element('input');
    password.type = 'password';
    password.autocomplete = 'current-password';
    password.placeholder = 'Password';
    password.setAttribute('aria-label', 'Your password');
    const status = element('p', null, 'otp-status');
    status.setAttribute('role', 'status');
    const submit = element('button', label, 'danger');
    submit.type = 'submit';
    const forgot = rajanSocialButton('Forgot password?', sendRajanPasswordLink);
    forgot.className = 'quiet';
    let started = !sure;
    const tell = text => {
        // The password was right, so the deletion has begun.
        if (!started && !text.startsWith('Checking')) {
            started = true;
            showRajanLeavingScreen(form);
        }
        status.textContent = text;
    };
    form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        if (!password.value) { status.textContent = 'Write your password first.'; return; }
        if (!started && !confirm(sure)) return;
        submit.disabled = password.disabled = forgot.disabled = true;
        // Keeps the sign-out at the end from reloading the page before its message is read.
        rajanAuthActionInProgress = true;
        try {
            await deleteRajanAccount(user, password.value, tell);
            document.body.replaceChildren();
            alert('Your account is deleted.');
            window.history.replaceState(null, '', window.location.pathname);
            location.reload();
        } catch (error) {
            console.warn('Delete account:', error);
            status.textContent = rajanLeaveError(error);
            submit.disabled = password.disabled = forgot.disabled = false;
            if (!started) rajanAuthActionInProgress = false;
        }
    };
    form.append(password, submit, status, forgot);
    return form;
}

function showRajanLeavingScreen(form) {
    // The app must not open with the saved copy while the account is being deleted.
    void clearRajanStart();
    stopRajanReelsListener();
    stopRajanChatListeners();
    stopRajanPostsListener();
    rajanAt('');
    form.classList.add('login');
    form.prepend(element('h1', 'Deleting your account'),
        element('p', 'Keep Social open until this is done. If it stops, log in again to finish.'));
    document.body.className = '';
    document.body.replaceChildren(form);
}

// Shown at login when an earlier deletion did not finish.
function showRajanLeaving(user) {
    const form = rajanLeaveForm(user, 'Finish deleting');
    showRajanLeavingScreen(form);
    form.querySelector('p').textContent = 'You started to delete this account and it did not finish. Write your password to finish.';
    form.append(rajanSocialButton('Log out', async () => { await signOutRajanHere(); location.reload(); }));
}

async function deleteAccountPanel() {
    const user = rajanSocialUser();
    const view = panel('Delete account');
    const wait = element('p', 'Loading...', 'empty');
    view.append(wait);
    let ready = true;
    // The published Firestore rules may still be from before v35.
    try { await db.collection('release').doc('v35').get({source: 'server'}); }
    catch (error) {
        if (error.code !== 'permission-denied') { wait.textContent = 'Could not load. Check your connection.'; return; }
        ready = false;
    }
    if (!ready) {
        wait.textContent = 'This is not switched on yet. Until then, write to the address in the Privacy Policy to delete your account.';
        return;
    }
    const list = (title, items) => {
        const node = element('ul', null, 'leave-list');
        items.forEach(text => node.append(element('li', text)));
        view.append(element('h3', title), node);
    };
    wait.remove();
    list('Deleted for good', [
        'Your profile, photos, shorts, stories, highlights and note',
        ...(rajanIsPremium() ? ['The rest of your Premium membership'] : []),
        'Your likes, comments, votes, reposts, follows and lists',
        'The messages you sent',
        'Your login. Your username becomes free for others'
    ]);
    list('What stays', [
        'Messages other people sent you stay in their chats, next to the name "Deleted account"',
        'Reports stay until a moderator has dealt with them',
        'A few records without your name. The Privacy Policy lists them'
    ]);
    view.append(element('p', 'You cannot undo this or stop it once it has started.', 'note-hint'),
        rajanLeaveForm(user, 'Delete my account', 'Delete @' + (rajanMe?.data.username || user.email) + ' and everything in it for good?'));
}
