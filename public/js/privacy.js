// What members decide about their own data: who may message them and comment, whether "Seen" shows,
// taking back a sent message, and a copy of everything they have on Social.
// firestore.rules enforces who may message and comment. "Seen" is only hidden by the app.

const RAJAN_AUDIENCES = [['everyone', 'Everyone'], ['following', 'People I follow'], ['nobody', 'Nobody']];

// The choices of some members, kept for a few minutes. null means that the published Firestore rules do not
// know this collection yet, or that the other member blocked this one.
const rajanPrivacies = new Map();
function loadRajanPrivacy(uid) {
    const me = auth.currentUser?.uid, key = me + ' ' + uid;
    const known = rajanPrivacies.get(key);
    if (known && Date.now() - known.at < 300000) return known.choices;
    const entry = {at: Date.now()};
    entry.choices = db.collection('privacy').doc(uid).get({source: 'server'}).then(doc => doc.data() || {}, error => {
        if (error.code === 'permission-denied') return null;
        rajanPrivacies.delete(key);
        throw error;
    });
    // Whoever asks handles the error. Without this an answer nobody waits for would be reported as unhandled.
    entry.choices.catch(() => {});
    rajanPrivacies.set(key, entry);
    return entry.choices;
}
async function rajanPrivacyOn() {
    const uid = auth.currentUser?.uid;
    return !!uid && !!await loadRajanPrivacy(uid).catch(() => null);
}

let rajanPrivacySaving = Promise.resolve();
// One after the other. merge keeps the other choices.
function saveRajanPrivacy(change) {
    const {uid} = rajanSocialUser();
    const saving = rajanPrivacySaving.then(async () => {
        await db.collection('privacy').doc(uid).set({...change, updatedAt: firebase.firestore.FieldValue.serverTimestamp()}, {merge: true});
        rajanPrivacies.delete(uid + ' ' + uid);
    });
    rajanPrivacySaving = saving.catch(() => {});
    return saving;
}

// Whether uid lets this member message them or comment. kind is 'messages' or 'comments'.
// When the answer is not known it is yes, and the rules decide.
async function rajanLets(uid, kind) {
    const me = auth.currentUser?.uid;
    if (!me || uid === me) return true;
    try {
        const choice = (await loadRajanPrivacy(uid))?.[kind] || 'everyone';
        if (choice !== 'following') return choice === 'everyone';
        return (await db.collection('follows').doc(uid + '_' + me).get()).exists;
    } catch { return true; }
}
// A chat that the other member has opened or accepted goes on, whatever they choose later.
async function rajanMayWrite(chat) {
    const other = chat.members.find(id => id !== auth.currentUser?.uid);
    return other in (chat.lastReadAt || {}) || rajanLets(other, 'messages');
}

// Who hides "Seen" does not see it from others either.
async function rajanShowsSeen(uid) {
    try {
        const both = await Promise.all([uid, auth.currentUser.uid].map(loadRajanPrivacy));
        return both.every(choices => choices?.seen !== false);
    } catch { return false; }
}

// ================= TAKING BACK A MESSAGE =================

async function deleteRajanMessage(chatId, id) {
    const uid = rajanSocialUser().uid, chatRef = db.collection('chats').doc(chatId), ref = chatRef.collection('messages').doc(id);
    await db.runTransaction(async tx => {
        const chat = (await tx.get(chatRef)).data();
        const sent = (await tx.get(ref)).data();
        if (!sent) return;
        tx.delete(ref);
        // The chat list keeps a copy of the newest message. Both were saved in the same moment.
        if (chat.lastSenderId === uid && rajanTimeValue(chat.lastMessageAt) === rajanTimeValue(sent.createdAt))
            tx.update(chatRef, {lastMessage: ''});
    });
}

// Makes an own message open a small menu. deleted is called once it is gone.
function addRajanMessageMenu(line, chatId, id, deleted) {
    const open = () => {
        const menu = panel('Your message');
        const options = element('div', null, 'menu-list');
        const remove = rajanSocialButton('Delete for everyone', async () => {
            await deleteRajanMessage(chatId, id);
            menu.close();
            deleted();
        });
        remove.className = 'danger';
        options.append(remove);
        menu.append(element('p', 'It disappears from the chat for both of you. The other person may have read it already.', 'muted note-hint'), options);
    };
    line.tabIndex = 0;
    line.setAttribute('role', 'button');
    line.setAttribute('aria-haspopup', 'dialog');
    line.onclick = event => {
        // Links in the text keep working, and marking words to copy them is not a tap.
        if (event.target.closest('button') || String(window.getSelection?.() || '')) return;
        open();
    };
    line.onkeydown = event => {
        if (event.target !== line || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        open();
    };
}

// ================= CHOICES, FOR ACCOUNT PRIVACY =================

function rajanPrivacyChoices() {
    const box = element('div');
    const {uid} = rajanSocialUser();
    const draw = async () => {
        box.replaceChildren(element('p', 'Loading...', 'empty'));
        let mine;
        try { mine = await loadRajanPrivacy(uid); }
        catch { box.replaceChildren(element('p', 'Could not load your choices. Check your connection.', 'empty'), rajanSocialButton('Try again', draw)); return; }
        box.replaceChildren();
        // The published Firestore rules may still be from before this.
        if (!mine) return;
        box.append(element('h3', 'Who can message you'),
            rajanChoices('Who can message you', RAJAN_AUDIENCES, mine.messages || 'everyone', messages => saveRajanPrivacy({messages})),
            element('p', 'Chats you have already opened or accepted go on. To stop one, block the person.', 'muted note-hint'),
            element('h3', 'Who can comment on your photos and shorts'),
            rajanChoices('Who can comment on your photos and shorts', RAJAN_AUDIENCES, mine.comments || 'everyone', comments => saveRajanPrivacy({comments})),
            element('p', 'Comments that are already there stay. You can delete them one by one.', 'muted note-hint'),
            rajanSwitch('Show when I have read messages', 'When this is off, Social shows "Seen" neither to others nor to you.',
                mine.seen !== false, seen => saveRajanPrivacy({seen})),
            element('h3', 'Who can see what'));
    };
    void draw();
    return box;
}

// ================= A COPY OF THE MEMBER'S DATA =================
// Collected and put together on this phone. It goes to no other server.

const rajanEscape = text => String(text ?? '').replace(/[&<>"']/g, sign => '&#' + sign.charCodeAt(0) + ';');
const rajanCopyDate = time => {
    const at = rajanTimeValue(time);
    return at ? new Date(at).toLocaleString('en-IN') : '';
};
const rajanCopyPhoto = photo => /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(photo || '') ? '<img alt="" src="' + photo + '">' : '';

// Any saved value as text: times as dates, pictures as pictures, and lists inside lists.
function rajanCopyValue(value) {
    if (value == null || value === '') return '—';
    if (typeof value.toMillis === 'function') return rajanEscape(rajanCopyDate(value));
    if (typeof value === 'string' && value.startsWith('data:')) return rajanCopyPhoto(value) || '—';
    if (typeof value !== 'object') return rajanEscape(value);
    const entries = Object.entries(value);
    if (!entries.length) return '—';
    if (Array.isArray(value)) return '<ul>' + value.map(item => '<li>' + rajanCopyValue(item) + '</li>').join('') + '</ul>';
    return '<dl>' + entries.map(([key, item]) => '<dt>' + rajanEscape(key) + '</dt><dd>' + rajanCopyValue(item) + '</dd>').join('') + '</dl>';
}

// Everything a query finds, page after page, because the rules allow no long lists.
async function allRajanDocs(query, size = 100) {
    const found = [];
    for (let last; ;) {
        const {docs} = await (last ? query.startAfter(last) : query).limit(size).get({source: 'server'});
        found.push(...docs);
        if (docs.length < size) return found;
        last = docs.at(-1);
    }
}

// Returns the parts of an HTML page. tell(text) says what is being collected.
async function collectRajanCopy(tell) {
    const {uid, email} = rajanSocialUser();
    const parts = [], missing = [];
    const own = (name, field) => db.collection(name).where(field, '==', uid);
    const names = new Map();
    const nameAll = ids => inRajanGroups([...new Set(ids)].filter(id => !names.has(id)), 10, async id => {
        names.set(id, await handleFor(id).catch(() => '') || '');
    });
    const at = id => names.get(id) ? '@' + names.get(id) : 'a member who is no longer here';
    const line = (time, html) => '<article>' + (time ? '<time>' + rajanEscape(rajanCopyDate(time)) + '</time>' : '') + html + '</article>';
    const text = value => value ? '<p>' + rajanEscape(value) + '</p>' : '';
    const link = (kind, id) => '<a href="' + RAJAN_SITE + '#' + kind + '=' + rajanEscape(id) + '">' + (kind === 'reel' ? 'Short' : 'Photo') + '</a>';
    // A part that the published rules do not know yet, or that is broken, must not cost the member all the others.
    const section = async (title, collect) => {
        tell('Collecting: ' + title + '...');
        let items;
        try { items = await collect(); }
        catch (error) {
            if (error.code !== 'permission-denied') throw error;
            missing.push(title);
            return;
        }
        parts.push('<section><h2>' + rajanEscape(title) + ' <small>' + items.length + '</small></h2>', ...(items.length ? items : ['<p>Nothing here.</p>']), '</section>');
    };
    const single = (title, name) => section(title, async () => {
        const doc = await db.collection(name).doc(uid).get({source: 'server'});
        return doc.exists ? [line(null, rajanCopyValue(doc.data()))] : [];
    });

    await section('Account, settings, saved items and devices', async () => {
        const doc = await db.collection('users').doc(uid).get({source: 'server'});
        return [line(null, rajanCopyValue({email, ...doc.data()}))];
    });
    await single('Public profile', 'profiles');
    await single('Privacy choices', 'privacy');
    await single('Note', 'notes');
    // Few at a time: every photo is inside its document.
    for (const [title, kind, show] of [
        ['Photos', 'posts', (doc, data) => rajanCopyPhoto(data.mediaData) + text(data.caption) + link('post', doc.id)],
        ['Shorts', 'reels', (doc, data) => text(data.caption) + text([data.hashtags, data.taggedPeople, data.location].filter(Boolean).join(' · ')) + link('reel', doc.id)]
    ]) await section(title, async () => {
        const found = await rajanOwnItems(kind, uid), lines = [];
        for (let i = 0; i < found.length; i += 5)
            for (const doc of await rajanItemDocs(kind, found.slice(i, i + 5))) lines.push(line(doc.data().createdAt, show(doc, doc.data())));
        return lines;
    });
    for (const [title, kind] of [['Stories', 'stories'], ['Close Friends stories', 'closeStories']]) await section(title, async () =>
        (await allRajanDocs(db.collection(kind).doc(uid).collection('items').orderBy('createdAt'), 20)).map(doc => {
            const data = doc.data();
            return line(data.createdAt, rajanCopyPhoto(data.photo) + text(data.caption) + text(data.music?.name) + (data.reelId ? link('reel', data.reelId) : ''));
        }));
    await section('Highlights', async () => (await allRajanDocs(rajanHighlightSets(uid).orderBy('createdAt'), 30))
        .map(doc => line(doc.data().createdAt, text(doc.data().title))));

    // Likes and comments are stored under each photo or short, so all of them are asked.
    const likes = [], comments = [];
    await section('Comments you wrote', async () => {
        for (const kind of ['posts', 'reels']) await inRajanGroups(await allRajanContent(kind), 10, async ({id}) => {
            const ref = db.collection(kind).doc(id), show = link(kind === 'posts' ? 'post' : 'reel', id);
            try {
                const [like, written] = await Promise.all([ref.collection('likes').doc(uid).get({source: 'server'}),
                    allRajanDocs(ref.collection('comments').where('userId', '==', uid))]);
                if (like.exists) likes.push({time: like.data().createdAt, html: show});
                written.forEach(doc => comments.push({time: doc.data().createdAt, html: text(doc.data().text) + show}));
            } catch (error) {
                // It was deleted in the meantime.
                if (error.code !== 'permission-denied') throw error;
            }
        });
        return sorted(comments);
    });
    await section('Your likes', async () => sorted(likes));
    function sorted(list) {
        return list.sort((a, b) => rajanTimeValue(b.time) - rajanTimeValue(a.time)).map(({time, html}) => line(time, html));
    }
    await section('Your reposts', async () => (await allRajanDocs(own('reposts', 'userId')))
        .map(doc => line(doc.data().createdAt, link(doc.data().kind === 'reels' ? 'reel' : 'post', doc.data().contentId))));
    for (const [title, name, field, other] of [['Followers', 'follows', 'followingId', 'followerId'], ['Following', 'follows', 'followerId', 'followingId'],
        ['Your Close Friends list', 'closeFriends', 'ownerId', 'friendId'], ['Accounts you blocked', 'blocks', 'ownerId', 'blockedId']]) await section(title, async () => {
        const docs = await allRajanDocs(own(name, field));
        await nameAll(docs.map(doc => doc.data()[other]));
        return docs.map(doc => line(doc.data().createdAt, text(at(doc.data()[other]))));
    });
    await section('Chats', async () => {
        const chats = (await db.collection('chats').where('members', 'array-contains', uid).get({source: 'server'})).docs, found = [];
        for (const chat of chats) {
            const {members, usernames = {}} = chat.data();
            const messages = await allRajanDocs(chat.ref.collection('messages').orderBy('createdAt'), 300);
            if (!messages.length) continue;
            const other = usernames[members.find(id => id !== uid)] || 'User';
            found.push('<article><details><summary>' + rajanEscape(other) + ' (' + messages.length + ')</summary>' + messages.map(doc => {
                const data = doc.data();
                return '<p><time>' + rajanEscape(rajanCopyDate(data.createdAt)) + '</time> <b>' + (data.senderId === uid ? 'You' : rajanEscape(other)) + ':</b> ' + rajanEscape(data.text) + '</p>';
            }).join('') + '</details></article>');
        }
        return found;
    });
    await section('Groups you are in', async () => {
        const joined = await allRajanDocs(own('groupMembers', 'uid')), lines = [];
        await inRajanGroups(joined, 10, async doc => {
            const group = await db.collection('groups').doc(doc.data().groupId).get({source: 'server'});
            lines.push(line(doc.data().createdAt, text(group.data()?.name || 'A group that was deleted')));
        });
        return lines;
    });
    // A member may have left a group and still have posts there, so all groups are asked.
    await section('What you wrote in groups', async () => {
        const found = [];
        await inRajanGroups(await everyRajanDoc(db.collection('groups'), Infinity), 5, async group => {
            const name = '<p>In ' + rajanEscape(group.data().name) + '</p>';
            const [posts, replies, live] = await Promise.all(['posts', 'replies', 'live'].map(kind =>
                allRajanDocs(group.ref.collection(kind).where('userId', '==', uid))));
            for (const doc of posts) {
                const photo = doc.data().ratio && await group.ref.collection('photos').doc(doc.id).get({source: 'server'});
                found.push({time: doc.data().createdAt, html: rajanCopyPhoto(photo?.data?.()?.mediaData) + text(doc.data().text) + name});
            }
            for (const doc of [...replies, ...live]) found.push({time: doc.data().createdAt, html: text(doc.data().text) + name});
        });
        return sorted(found);
    });
    await section('Shorts with two authors', async () => {
        const docs = [...await allRajanDocs(own('collabs', 'ownerId'), 50), ...await allRajanDocs(own('collabs', 'partnerId'), 50)];
        await nameAll(docs.flatMap(doc => [doc.data().ownerId, doc.data().partnerId]));
        return docs.map(doc => line(doc.data().createdAt, text(at(doc.data().ownerId) + ' with ' + at(doc.data().partnerId) + ', ' + doc.data().status) + link('reel', doc.id)));
    });
    await section('Who invited you and whom you invited', async () => {
        const mine = await db.collection('invites').doc(uid).get({source: 'server'}), sent = await allRajanDocs(own('invites', 'by'));
        await nameAll([...(mine.exists ? [mine.data().by] : []), ...sent.map(doc => doc.id)]);
        return [...(mine.exists ? [line(mine.data().createdAt, text('Invited by ' + at(mine.data().by)))] : []),
            ...sent.map(doc => line(doc.data().createdAt, text('You invited ' + at(doc.id))))];
    });
    await single('Premium membership', 'premium');
    await single('Premium look', 'premiumLooks');
    await single('Premium payment', 'premiumRequests');
    await single('Question to support', 'supportTickets');
    await section('Promotions', async () => (await allRajanDocs(own('promotions', 'ownerId'), 50)).map(doc => line(doc.data().createdAt, rajanCopyValue(doc.data()))));
    return ['<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
        // Nothing in the file may run or load anything.
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">' +
        '<title>My Social data</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:720px;margin:auto;padding:16px;overflow-wrap:anywhere}' +
        'img{display:block;max-width:100%;max-height:420px;border-radius:12px}article{padding:10px 0;border-bottom:1px solid #ddd}time,small{color:#666;font-size:13px}' +
        'p{margin:4px 0;white-space:pre-wrap}dt{font-weight:600}dd{margin:0 0 8px 12px}</style></head><body><h1>My Social data</h1>' +
        '<p>' + rajanEscape(email) + ', ' + rajanEscape(new Date().toLocaleString('en-IN')) + '</p>' +
        '<p>This file has private things in it, such as your messages. Keep it where only you can open it.</p>' +
        '<p>Not in this file: the video and sound files themselves, your poll votes, your hearts in groups, which posts and stories you viewed, profile visits, and reports you sent. For those, write to the address in the Privacy Policy.</p>' +
        (missing.length ? '<p>Could not be read: ' + rajanEscape(missing.join(', ')) + '.</p>' : ''), ...parts, '</body></html>'];
}

function yourDataPanel() {
    const view = panel('Your data');
    const go = (label, action) => rajanSocialButton(label, () => { view.close(); return action(); });
    const status = element('p', null, 'otp-status');
    status.setAttribute('role', 'status');
    view.append(element('h3', 'Get a copy'), element('p', 'One file with your profile, photos, stories, captions, comments, likes, lists, groups and chats. It is made on this phone and sent to nobody.', 'muted note-hint'));
    // The app from the APK cannot save files that a page makes.
    if (window.SocialAndroid) view.append(element('p', 'This works on the website. Open ' + RAJAN_SITE + ' in your phone\'s browser, log in and come back to this page.'));
    else {
        const make = rajanSocialButton('Make my copy', async () => {
            const done = startRajanSaving();
            try {
                const {uid} = rajanSocialUser();
                const parts = await collectRajanCopy(line => { status.textContent = line; });
                // Another account may have logged in while this was running.
                if (!view.isConnected || auth.currentUser?.uid !== uid) return;
                const file = new Blob(parts, {type: 'text/html'});
                const link = element('a', 'Save the file (' + Math.max(0.1, file.size / 1048576).toFixed(1) + ' MB)', 'data-file');
                link.href = URL.createObjectURL(file);
                link.download = 'my-social-data.html';
                view.addEventListener('close', () => URL.revokeObjectURL(link.href), {once: true});
                status.textContent = 'Ready. The file has your private messages in it, so keep it safe.';
                make.replaceWith(link);
            } catch (error) {
                console.warn('Data copy:', error);
                status.textContent = 'Not finished. Check your connection and try again.';
            } finally { done(); }
        });
        make.className = 'primary';
        view.append(make, status);
    }
    view.append(element('h3', 'Delete'),
        go('Photos and shorts', yourActivityPanel),
        go('Copies on this phone', dataPanel),
        go('Delete account', deleteAccountPanel),
        element('h3', 'Control'),
        go('Who can message you and comment', privacyPanel),
        go('Logged-in devices', devicesPanel),
        rajanSocialButton('Privacy Policy', () => { window.location.href = 'privacy.html'; }));
}
