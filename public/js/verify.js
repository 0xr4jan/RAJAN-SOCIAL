// Who is who: verified creators and businesses, and accounts that pretend to be someone else.
// accountMarks/{uid} holds one mark: creator, business or fake. firestore.rules lets only moderators give one.
// Nobody sends identity papers. A member names a public page of theirs that shows their Social username,
// and a moderator looks at it (verifyRequests/{uid}).
// A badge belongs to one username: changing the username gives the badge back.

Object.assign(RAJAN_ICONS, {
    verified: '<path d="m12 2 2.600 2 3.300-.2.900 3.200 2.700 1.900L20.400 12l1.100 3.100-2.700 1.900-.9 3.200-3.300-.2L12 22l-2.600-2-3.300.2-.9-3.200-2.700-1.900L3.600 12 2.500 8.900l2.700-1.900.9-3.200 3.300.2Z"/><path d="m8 12.200 2.800 2.800L16 9.500"/>'
});

const RAJAN_VERIFIED = {creator: 'Verified creator', business: 'Verified business'};
// on stays false while the published rules do not know the marks, and the options stay hidden.
// The saved copy is there before the server answers, like the one for Premium.
let rajanMarks = {on: false, by: {}, at: 0};
try {
    const saved = JSON.parse(localStorage.getItem('rajan_marks'));
    if (saved?.by) rajanMarks = saved;
} catch {}

function rajanVerified(uid) {
    return RAJAN_VERIFIED[rajanMarks.by[uid]?.kind] ? rajanMarks.by[uid] : null;
}
function rajanFake(uid) { return rajanMarks.by[uid]?.kind === 'fake'; }
function rajanMarkClass(uid) {
    return rajanFake(uid) ? 'fake-name' : rajanVerified(uid) ? 'verified-name ' + rajanVerified(uid).kind + '-name' : '';
}
function markRajanVerified(node, uid) {
    node.classList.remove('fake-name', 'verified-name', 'creator-name', 'business-name');
    node.classList.add(...rajanMarkClass(uid).split(' ').filter(Boolean));
}
function keepRajanMark(uid, data) {
    if (data) rajanMarks.by[uid] = {kind: data.kind, name: data.name, username: data.username};
    else delete rajanMarks.by[uid];
    try { localStorage.setItem('rajan_marks', JSON.stringify(rajanMarks)); } catch {}
}

// One's own mark is read each time, the list for the badges at most once an hour.
async function loadRajanMarks(fresh) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const marks = db.collection('accountMarks'), was = rajanMarks.on;
    try {
        const own = (await marks.doc(uid).get({source: 'server'})).data();
        if (fresh || !was || Date.now() - rajanMarks.at > 3600000) {
            const all = await marks.limit(300).get({source: 'server'});
            rajanMarks = {on: true, at: Date.now(), by: {}};
            all.docs.forEach(doc => keepRajanMark(doc.id, doc.data()));
        }
        keepRajanMark(uid, own);
    } catch (error) {
        // Without a connection the last known marks stay.
        if (error.code !== 'permission-denied') { console.warn('Verified accounts:', error); return; }
        rajanMarks = {on: false, by: {}, at: 0};
        localStorage.removeItem('rajan_marks');
    }
    if (auth.currentUser?.uid !== uid) return;
    paintRajanPremium();
    if (rajanMarks.on !== was) redrawRajanSettings();
}

// ================= NAMES THAT LOOK ALIKE =================

// What is left of a username when the usual tricks are taken out: real_rajan_0fficial and rajan have the same shape.
// nameShape() in firestore.rules does exactly this, and refuses a new username with the shape of a verified one.
function rajanNameShape(name) {
    return 's' + name.replace(/_/g, '').replace(/0/g, 'o').replace(/[1i]/g, 'l').replace(/3/g, 'e').replace(/4/g, 'a')
        .replace(/5/g, 's').replace(/7/g, 't').replace(/offlclal|^real|real$/g, '');
}
async function rajanNameTooClose(name, uid) {
    const holder = (await db.collection('verifiedNames').doc(rajanNameShape(name)).get({source: 'server'})).data();
    return !!holder && holder.uid !== uid;
}
const RAJAN_TOO_CLOSE = 'This username is too close to the one of a verified account. Choose another one.';

// At most one letter added, left out or changed.
function rajanOneLetterApart(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let start = 0, end = 0;
    while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++;
    while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
    return Math.max(a.length, b.length) - start - end <= 1;
}
// A tick inside a name is no badge, so it is not shown.
function rajanPlainName(name) {
    return String(name || '').replace(/[\u2705\u2611\u2713\u2714\u{1F5F8}\u{1F535}\u{1F539}\u{1F537}]\uFE0F?/gu, '').replace(/\s+/g, ' ').trim();
}
// The verified account that this one could be mistaken for. People may share a name, so this only informs.
function rajanLookalike(uid, username, name) {
    if (rajanVerified(uid)) return '';
    const plain = text => rajanPlainName(text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
    const shape = rajanNameShape(username || ''), shown = plain(name);
    return Object.keys(rajanMarks.by).find(other => {
        const real = rajanVerified(other);
        if (!real || other === uid) return false;
        const realShape = rajanNameShape(real.username);
        if (shape.length > 3 && shape === realShape) return true;
        if (shape.length > 7 && realShape.length > 7 && rajanOneLetterApart(shape, realShape)) return true;
        // A single first name is shared by too many people.
        return !!shown && (shown === real.username.replaceAll('_', '')
            || ((real.kind === 'business' || real.name.trim().includes(' ')) && shown === plain(real.name)));
    }) || '';
}

// What stands on a profile and above a chat: the badge in words, or a warning.
function paintRajanTrust(box, uid, username, name) {
    box.className = 'trust';
    box.replaceChildren();
    const verified = rajanVerified(uid);
    if (verified) {
        const line = rajanSocialButton(RAJAN_VERIFIED[verified.kind] + ' · ' + verified.name, () => aboutRajanBadge(verified));
        line.className = 'trust-line ' + verified.kind;
        box.append(line);
    } else if (rajanFake(uid)) {
        const warning = element('p', 'Fake account. Social has checked it: it pretends to be someone else. Do not send money, codes or private details.', 'trust-warning');
        warning.setAttribute('role', 'alert');
        box.append(warning);
    } else {
        const real = uid !== auth.currentUser?.uid && rajanLookalike(uid, username, name);
        if (!real) return;
        const note = element('p', 'Not verified. This name is like the one of a verified account: ', 'trust-note');
        const open = rajanSocialButton('', () => publicCard(real));
        open.append(rajanName(real, rajanMarks.by[real].username, '@'));
        note.append(open);
        box.append(note);
    }
}
function aboutRajanBadge({kind, name}) {
    const view = panel(RAJAN_VERIFIED[kind]);
    view.append(element('p', 'Social looked at a public page of ' + name + ' and found this username on it. The badge says who runs the account. It does not say that everything they post or sell is right.', 'bell-text'),
        element('p', 'The badge cannot be bought and is not part of Premium. Only the badge next to a username counts, not a tick inside a photo or bio.', 'muted note-hint'));
}

// ================= FOR MEMBERS =================

async function verificationPanel() {
    const {uid} = rajanSocialUser();
    const view = panel('Verification');
    const box = element('div');
    box.append(element('p', 'Loading...', 'empty'));
    view.append(box);
    await loadRajanMarks();
    await paintRajanVerification(box, uid);
}
async function paintRajanVerification(box, uid) {
    const request = db.collection('verifyRequests').doc(uid);
    const say = (...lines) => box.replaceChildren(...lines.map(text => element('p', text, 'premium-soon')));
    if (rajanFake(uid)) return say('A moderator marked this account as fake. If that is wrong, write to the address in the Privacy Policy.');
    const mine = rajanVerified(uid);
    if (mine) return say('You have the badge: ' + RAJAN_VERIFIED[mine.kind] + ', ' + mine.name + '. It ends if you change your username.');
    let sent, username;
    try { [sent, username] = [(await request.get({source: 'server'})).data(), await handleFor(uid, true)]; }
    catch (error) { console.warn('Verification:', error); return say('Could not load. Check your connection.'); }
    if (!username) return say('Choose a username first, under Settings > Account.');
    if (sent?.status === 'new') {
        say('We got your request for "' + RAJAN_VERIFIED[sent.kind] + '" as ' + sent.name + '. A person looks at ' + sent.link + ', so it can take some days. Keep @' + username + ' on that page until then.');
        box.append(rajanSocialButton('Take the request back', async () => { await request.delete(); await paintRajanVerification(box, uid); }));
        box.lastChild.className = 'trust-button';
        return;
    }
    box.replaceChildren();
    if (sent) box.append(element('p', 'The last request was not approved. We could not see on the page that this account is yours, or the name did not match. You can send a new one.', 'premium-soon'));
    const field = (tag, label, placeholder, most) => {
        const input = element(tag), row = element('label', label);
        input.placeholder = placeholder;
        input.maxLength = most;
        row.append(input);
        return [input, row];
    };
    let kind = 'creator';
    const form = element('form', null, 'username-form');
    const [name, nameRow] = field('input', 'Name of the person or business, as everyone will see it', 'For example: Chai Corner', 60);
    const [link, linkRow] = field('input', 'Link to your public page', 'https://', 200);
    link.type = 'url';
    link.autocapitalize = 'none';
    const [note, noteRow] = field('textarea', 'Anything else we should know? (optional)', '', 500);
    note.rows = 3;
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');
    const send = element('button', 'Send request', 'primary');
    send.type = 'submit';
    form.onsubmit = async event => {
        event.preventDefault();
        if (send.disabled) return;
        const typed = link.value.trim();
        const page = rajanWebsite(/^[a-z]+:/i.test(typed) ? typed : 'https://' + typed);
        if (name.value.trim().length < 2) { status.textContent = 'Write the name.'; return; }
        if (!typed || !page || page.length > 200) { status.textContent = 'Write the link to a page that everyone can open.'; return; }
        send.disabled = true;
        status.textContent = 'Sending...';
        try {
            await request.set({kind, name: rajanPlainName(name.value), link: page, note: note.value.trim(), status: 'new',
                createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            await paintRajanVerification(box, uid);
        } catch (error) {
            console.warn('Verification request:', error);
            status.textContent = 'Not sent: ' + (error.message || error);
            send.disabled = false;
        }
    };
    form.append(nameRow, linkRow, noteRow, status, send);
    const steps = element('ol', null, 'premium-steps');
    steps.append(element('li', 'Write @' + username + ' on a public page that is clearly yours: your website, or your channel or profile on another service.'),
        element('li', 'Send us the link to that page. We look for @' + username + ' there.'));
    box.append(element('p', 'The badge shows members that this account is really yours. It is free.', 'note-hint'),
        rajanChoices('Kind of account', [['creator', 'Creator: a person or a channel'], ['business', 'Business: a shop, company or organisation']], kind, async value => { kind = value; }),
        steps, form,
        element('p', 'Do not send an ID card, Aadhaar, PAN or any other document. We never ask for one.', 'muted note-hint'));
}

// ================= FOR MODERATORS =================

let rajanVerifyWaiting = 0;
async function loadRajanVerifyRequests() {
    const waiting = await db.collection('verifyRequests').where('status', '==', 'new').limit(100).get({source: 'server'});
    rajanVerifyWaiting = waiting.size;
    refreshRajanSettings();
    return waiting.docs.sort((a, b) => rajanTimeValue(a.data().createdAt) - rajanTimeValue(b.data().createdAt));
}

// kind: creator, business, fake, or nothing to take the mark away.
// A verified username also holds its shape, so that nobody else can take one that looks the same.
async function setRajanMark(uid, kind, name = '') {
    const by = rajanSocialUser().uid;
    const mark = db.collection('accountMarks').doc(uid), names = db.collection('verifiedNames');
    const username = RAJAN_VERIFIED[kind] ? await handleFor(uid, true) : '';
    if (RAJAN_VERIFIED[kind] && !username) throw new Error('This account has no username yet.');
    const data = {kind, name: username && name, username};
    await db.runTransaction(async tx => {
        const before = (await tx.get(mark)).data();
        const old = before?.username && rajanNameShape(before.username), shape = username && rajanNameShape(username);
        const holder = shape && (await tx.get(names.doc(shape))).data();
        if (holder && holder.uid !== uid) throw new Error('Another verified account has almost the same username.');
        if (old && old !== shape) tx.delete(names.doc(old));
        if (!kind) return tx.delete(mark);
        if (shape) tx.set(names.doc(shape), {uid});
        tx.set(mark, {...data, by, updatedAt: firebase.firestore.FieldValue.serverTimestamp()});
        if (shape) tx.delete(db.collection('verifyRequests').doc(uid));
    });
    keepRajanMark(uid, kind && data);
    paintRajanPremium();
}
async function markRajanFake(uid, name) {
    if (!confirm('Mark @' + name + ' as a fake account? Everyone sees a warning on the profile and in chats with it. You can take this back under Verification requests.')) return false;
    await setRajanMark(uid, 'fake');
    return true;
}

async function verifyRequestsPanel() {
    rajanSocialUser();
    const view = panel('Verification requests');
    const waiting = element('div'), list = element('div');
    const person = (uid, small) => {
        const button = rajanSocialButton('', () => publicCard(uid));
        button.className = 'person';
        const text = element('span');
        text.append(rajanName(uid, '', '@'), element('small', small));
        button.append(rajanAvatar(rajanShownName(uid, ''), uid), text);
        return button;
    };
    const draw = () => {
        const marked = Object.entries(rajanMarks.by);
        list.replaceChildren(...marked.map(([uid, {kind, name}]) => {
            const row = element('div', null, 'rs-row');
            row.append(person(uid, kind === 'fake' ? 'Marked as fake' : RAJAN_VERIFIED[kind] + ', ' + name), rajanSocialButton('Remove', async () => {
                if (!confirm((kind === 'fake' ? 'Take the fake mark off @' : 'Take the badge from @') + rajanShownName(uid, '') + '?')) return;
                await setRajanMark(uid, '');
                draw();
            }));
            return row;
        }));
        if (!marked.length) list.append(element('p', 'Nobody yet.', 'empty'));
    };
    const drawWaiting = async () => {
        const docs = await loadRajanVerifyRequests();
        waiting.replaceChildren(...docs.map(doc => {
            const {kind, name, link, note, createdAt} = doc.data();
            const card = element('article', null, 'report');
            const page = element('a', link);
            // Only https pages, whatever the document says.
            page.href = rajanWebsite(link) || '#';
            page.target = '_blank';
            page.rel = 'noopener noreferrer';
            card.append(person(doc.id, RAJAN_VERIFIED[kind].replace('Verified', 'Wants to be a verified') + ', ' + rajanAgo(rajanTimeValue(createdAt))),
                element('strong', name), page);
            if (note) card.append(element('blockquote', note));
            const trust = element('div');
            paintRajanTrust(trust, doc.id, rajanShownName(doc.id, ''), name);
            const actions = element('div', null, 'report-actions');
            actions.append(rajanSocialButton('Approve', async () => {
                const username = await handleFor(doc.id, true);
                if (!confirm('Does the page clearly belong to ' + name + ', and did you see @' + username + ' on it?')) return;
                await setRajanMark(doc.id, kind, name);
                draw();
                await drawWaiting();
            }), rajanSocialButton('Refuse', async () => {
                if (!confirm('Refuse this request? They can send a new one.')) return;
                await doc.ref.update({status: 'refused'});
                await drawWaiting();
            }));
            card.append(trust, actions);
            return card;
        }));
        if (!docs.length) waiting.append(element('p', 'No requests.', 'empty'));
    };
    const form = element('form', null, 'username-form');
    const input = (placeholder, most) => {
        const node = element('input');
        node.placeholder = placeholder;
        node.maxLength = most;
        node.autocomplete = 'off';
        node.setAttribute('aria-label', placeholder);
        return node;
    };
    let kind = 'creator';
    const handle = input('Username', 21), name = input('Name that everyone will see', 60);
    handle.autocapitalize = 'none';
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');
    const give = element('button', 'Give the badge', 'primary');
    give.type = 'submit';
    form.onsubmit = async event => {
        event.preventDefault();
        if (give.disabled) return;
        const username = handle.value.trim().toLowerCase().replace(/^@/, ''), shown = rajanPlainName(name.value);
        if (!RAJAN_USERNAME.test(username) || shown.length < 2) { status.textContent = 'Write the username and the name.'; return; }
        give.disabled = true;
        status.textContent = '';
        try {
            const found = (await db.collection('usernames').doc(username).get({source: 'server'})).data();
            if (!found) status.textContent = 'There is no @' + username + '.';
            else if (confirm('Give @' + username + ' the badge "' + RAJAN_VERIFIED[kind] + '" as ' + shown + '?')) {
                await setRajanMark(found.uid, kind, shown);
                handle.value = name.value = '';
                status.textContent = '@' + username + ' has the badge.';
                draw();
                await drawWaiting();
            }
        } catch (error) {
            console.warn('Give badge:', error);
            status.textContent = 'Not saved: ' + (error.message || error);
        } finally { give.disabled = false; }
    };
    form.append(handle, name, status, give);
    view.append(element('p', 'Only moderators see this. Open the page yourself and look for the username on it. A screenshot is no proof.', 'muted note-hint'),
        waiting, element('h3', 'Give a badge yourself'),
        rajanChoices('Badge', [['creator', 'Creator'], ['business', 'Business']], kind, async value => { kind = value; }), form, element('h3', 'Badges and marks now'), list);
    draw();
    await Promise.all([drawWaiting(), loadRajanMarks(true)]);
    if (view.isConnected) draw();
}
