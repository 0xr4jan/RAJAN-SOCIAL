// Premium membership: who has it, what it changes, and the list that moderators keep.
// A membership is premium/{uid} with the time it ends. Premium Plus, the higher level, has its own end in plusUntil. firestore.rules lets only moderators write one,
// so nobody can make themselves premium from their own phone.
// Members pay by UPI, outside the app, and send the number of the payment (premiumRequests/{uid}).
// A moderator looks for it in their bank app and then gives the days. The app itself never sees any money.

Object.assign(RAJAN_ICONS, {
    premium: '<path d="m3 7.500 4.500 3.500L12 4l4.500 7L21 7.500 19 19H5Z"/>',
    diamond: '<path d="M6.500 3h11L23 9.500 12 22 1 9.500Z"/>'
});

const RAJAN_PREMIUM = {bio: 300, plusBio: 500, pins: 3};
// The prices are kept with the UPI number, so a moderator can change them in the app. A plan without a price is not sold.
const RAJAN_PLANS = {
    month: {name: 'Premium, 1 month', days: 30},
    year: {name: 'Premium, 1 year', days: 365},
    plus: {name: 'Premium Plus, 1 year', days: 365, plus: true}
};
const rajanRupees = price => '₹' + price.toLocaleString('en-IN');
const RAJAN_FREE_BIO = 150;
// Six colours with dark text on them, like the aqua that everyone has (css/style.css).
const RAJAN_ACCENTS = [['', 'Aqua'], ['gold', 'Gold'], ['violet', 'Violet'], ['green', 'Green'], ['orange', 'Orange'], ['pink', 'Pink']];

// until: when each membership ends, in milliseconds. on stays false while the published rules do not know Premium.
// The saved copy is there before the server answers, so a member sees no ad for a moment at every start.
let rajanPremium = {on: false, until: {}, plus: {}, at: 0};
try {
    const saved = JSON.parse(localStorage.getItem('rajan_premium'));
    if (saved?.until && saved.plus) rajanPremium = saved;
} catch {}

function rajanIsPremium(uid = auth.currentUser?.uid) {
    return !!uid && rajanPremium.until[uid] > Date.now();
}
function rajanIsPlus(uid = auth.currentUser?.uid) {
    return !!uid && rajanPremium.plus[uid] > Date.now();
}
function rajanBioMost() {
    return rajanIsPlus() ? RAJAN_PREMIUM.plusBio : rajanIsPremium() ? RAJAN_PREMIUM.bio : RAJAN_FREE_BIO;
}

// The crown or the diamond after a name.
function markRajanPremium(node, uid) {
    node.classList.toggle('premium-name', rajanIsPremium(uid));
    node.classList.toggle('plus-name', rajanIsPlus(uid));
    markRajanVerified(node, uid);
}

// The gold ring around the photo of a member.
function goldRajanAvatar(node, uid) {
    node.classList.toggle('gold-avatar', rajanIsPremium(uid));
}
// The gold badge under the name on a profile. It tells every visitor what Premium is.
function paintRajanBadge(badge) {
    const uid = badge.dataset.badgeOf, plus = rajanIsPlus(uid);
    badge.hidden = !rajanIsPremium(uid);
    badge.innerHTML = rajanIcon(plus ? 'diamond' : 'premium');
    badge.append(plus ? 'Premium Plus' : 'Premium member');
}
function rajanGoldBadge(uid) {
    const badge = rajanSocialButton('', () => premiumPanel());
    badge.className = 'gold-badge';
    badge.dataset.badgeOf = uid;
    paintRajanBadge(badge);
    return badge;
}

// Everything on screen that depends on a membership.
function paintRajanPremium() {
    document.querySelectorAll('[data-avatar-of]').forEach(node => goldRajanAvatar(node, node.dataset.avatarOf));
    document.querySelectorAll('[data-my-avatar]').forEach(node => goldRajanAvatar(node));
    document.querySelectorAll('[data-badge-of]').forEach(paintRajanBadge);
    document.querySelectorAll('[data-name-of]').forEach(node => markRajanPremium(node, node.dataset.nameOf));
    document.documentElement.dataset.accent = (rajanIsPremium() && rajanSettings().accent) || '';
    paintRajanChatTheme();
    if (rajanIsPremium()) document.querySelectorAll('.ad-space').forEach(space => rajanAdFailed(space.dataset.adId));
}

// One's own membership is read each time. The list of all members, for the badge, at most once an hour.
async function loadRajanPremium(fresh) {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const all = db.collection('premium');
    const was = rajanPremium.on;
    try {
        const own = (await all.doc(uid).get({source: 'server'})).data();
        let {until, plus, at} = rajanPremium;
        if (fresh || Date.now() - at > 3600000) {
            const active = await all.where('until', '>', new Date()).limit(300).get({source: 'server'});
            until = Object.fromEntries(active.docs.map(doc => [doc.id, doc.data().until.toMillis()]));
            plus = Object.fromEntries(active.docs.filter(doc => doc.data().plusUntil).map(doc => [doc.id, doc.data().plusUntil.toMillis()]));
            at = Date.now();
        } else [until, plus] = [{...until}, {...plus}];
        delete until[uid];
        delete plus[uid];
        if (own) until[uid] = own.until.toMillis();
        if (own?.plusUntil) plus[uid] = own.plusUntil.toMillis();
        rajanPremium = {on: true, until, plus, at};
    } catch (error) {
        // Without a connection the last known memberships keep working until they end.
        if (error.code !== 'permission-denied') { console.warn('Premium:', error); return; }
        rajanPremium = {on: false, until: {}, plus: {}, at: 0};
    }
    try { localStorage.setItem('rajan_premium', JSON.stringify(rajanPremium)); } catch {}
    if (auth.currentUser?.uid !== uid) return;
    paintRajanPremium();
    if (rajanIsPlus(uid)) void loadRajanLook(uid);
    if (rajanPremium.on !== was) redrawRajanSettings();
}

// ================= PROFILE OF A PREMIUM PLUS MEMBER =================
// premiumLooks/{uid} has a colour, a frame and a background for the profile and up to three pinned photos. Everyone who opens the profile sees them.

const rajanLooks = new Map();
async function loadRajanLook(uid) {
    if (!rajanIsPlus(uid)) return null;
    try {
        const {theme = '', frame = '', back = '', pins = []} = (await db.collection('premiumLooks').doc(uid).get({source: 'server'})).data() || {};
        rajanLooks.set(uid, {theme, frame, back, pins});
    } catch (error) { console.warn('Profile look:', error); }
    return rajanLooks.get(uid) || null;
}
async function saveRajanLook(change) {
    const {uid} = rajanSocialUser();
    const ref = db.collection('premiumLooks').doc(uid);
    const {theme = '', frame = '', back = '', pins = []} = (await ref.get({source: 'server'})).data() || {};
    const look = {theme, frame, back, pins, ...(typeof change === 'function' ? change(pins) : change)};
    // Rules from before v68 refuse the two newer fields, so they are left out while they are not used.
    const {frame: ring, back: pattern, ...rest} = look;
    await ref.set({...rest, ...(ring && {frame: ring}), ...(pattern && {back: pattern}), updatedAt: firebase.firestore.FieldValue.serverTimestamp()});
    rajanLooks.set(uid, look);
}
function paintRajanLook(node, look) {
    node.dataset.look = look?.theme || '';
    node.dataset.frame = look?.frame || '';
    node.dataset.back = look?.back || '';
}
function rajanPinsFirst(items, look) {
    if (!look?.pins.length) return items;
    const pinned = look.pins.map(id => items.find(item => item.id === id)).filter(Boolean);
    return [...pinned, ...items.filter(item => !pinned.includes(item))];
}
function rajanPinned(uid, id) {
    return rajanIsPlus(uid) && !!rajanLooks.get(uid)?.pins.includes(id);
}
async function toggleRajanPin(id) {
    const {uid} = rajanSocialUser();
    // Photos that were deleted must not use up the three places.
    const own = new Set((await rajanOwnItems('posts', uid)).map(item => item.id));
    await saveRajanLook(saved => {
        const pins = saved.filter(pin => pin !== id && own.has(pin));
        if (saved.includes(id)) return {pins};
        if (pins.length >= RAJAN_PREMIUM.pins) throw new Error('You can pin ' + RAJAN_PREMIUM.pins + ' photos. Unpin another one first.');
        return {pins: [id, ...pins]};
    });
    rajanOwnPhotos = null;
    alert(rajanPinned(uid, id) ? 'Pinned to the top of your profile.' : 'Unpinned.');
}

// ================= FOR MEMBERS =================

function rajanPremiumDate(uid, plus) {
    return new Date((plus ? rajanPremium.plus : rajanPremium.until)[uid]).toLocaleDateString('en-IN', {day: 'numeric', month: 'long', year: 'numeric'});
}

async function premiumPanel() {
    const {uid} = rajanSocialUser();
    const view = panel('Premium');
    const top = element('div', null, 'premium-top');
    top.innerHTML = rajanIcon(rajanIsPlus(uid) ? 'diamond' : 'premium');
    const active = rajanIsPremium(uid);
    const plus = rajanIsPlus(uid);
    top.classList.toggle('plus', plus);
    top.append(element('strong', active ? 'You are a ' + (plus ? 'Premium Plus' : 'Premium') + ' member' : 'Social Premium'));
    if (active) {
        // A membership card in gold, with the name that members see.
        top.classList.add('gold-card');
        top.append(rajanName(uid, '', '@'), element('p', 'Until ' + rajanPremiumDate(uid, plus)));
    }
    const lists = [];
    for (const [title, items] of [['Premium', [
        ['Gold crown', 'Next to your name, wherever members see it'],
        ['Golden look', 'A gold ring around your photo and a gold badge on your profile'],
        ['Your own colour', 'Choose from six colours for your app'],
        ['Chat themes', 'Seven looks for your chats'],
        ['Creator analytics', 'Views, reach and engagement of your posts'],
        ['Advanced stories', 'More effects, letters, backgrounds and frames'],
        ['Priority support', 'Ask in the app and get an answer first'],
        ['Longer bio', RAJAN_PREMIUM.bio + ' letters instead of ' + RAJAN_FREE_BIO],
        ['No ads', 'No Google ads in the Android app, and no Sponsored or Promoted posts placed on your Home']
    ]], ['Premium Plus: all of this, and', [
        ['Diamond', 'Next to your name instead of the crown'],
        ['Profile themes', 'Colours, frames and backgrounds that everyone sees on your profile'],
        ['Pinned photos', 'Keep up to ' + RAJAN_PREMIUM.pins + ' photos at the top of your profile'],
        ['Shorts editor', 'Join clips with transitions, filters, text, speed and trimming'],
        ['Profile visits', 'How many members opened your profile, day by day'],
        ['Even longer bio', RAJAN_PREMIUM.plusBio + ' letters']
    ]]]) {
        const list = element('ul', null, 'premium-list');
        for (const [name, text] of items) {
            const item = element('li');
            item.append(element('strong', name), element('small', text));
            list.append(item);
        }
        lists.push(element('h3', title), list);
    }
    view.append(top);
    if (active) view.append(rajanPremiumTools(plus));
    view.append(...lists);
    if (active) view.append(element('h3', 'Colour of your app'), rajanChoices('Colour of your app', RAJAN_ACCENTS, rajanSettings().accent || '',
        accent => saveRajanSettings({accent})));
    const pay = element('div');
    view.append(pay);
    // Google Play has its own rules for prices and payments inside an app.
    if (window.SocialAndroid) {
        if (!active) pay.append(element('p', 'Premium cannot be bought in this app.', 'premium-soon'));
        return;
    }
    await paintRajanPayment(pay, uid, active);
}

// The apps that open from the payment step. They get no payee and no amount: NPCI tells UPI apps to refuse payment
// links to a personal UPI ID (UPI consolidated circular of September 2026, 7.9). The ID is copied instead, and the
// QR code carries the amount, because scanning one is allowed.
// Android shows the app in Google Play when it is not installed.
const RAJAN_UPI_APPS = [['PhonePe', 'com.phonepe.app', 'scheme=phonepe'], ['Paytm', 'net.one97.paytm', 'scheme=paytmmp'],
    ['Google Pay', 'com.google.android.apps.nbu.paisa.user', 'scheme=tez'], ['Navi', 'com.naviapp', 'action=android.intent.action.MAIN']];

function rajanUpiApps(info, copied) {
    const box = element('div', null, 'upi-apps');
    for (const [name, app, how] of RAJAN_UPI_APPS) box.append(rajanSocialButton(name, async () => {
        // A page in the background may not copy, so this comes first.
        try { await navigator.clipboard.writeText(info.upi); copied(); }
        catch { alert('Write this in ' + name + ': ' + info.upi); }
        window.location.href = 'intent://#Intent;' + how + ';package=' + app + ';end';
    }));
    return box;
}

// A QR code with the payee and the amount, as a picture that UPI apps can read from the gallery.
function rajanUpiPicture(info, price, note) {
    const query = {pa: info.upi, pn: info.name.slice(0, 40), am: price.toFixed(2), cu: 'INR', tn: note};
    const code = rajanQr('upi://pay?' + Object.entries(query).map(([key, value]) => key + '=' + encodeURIComponent(value).replaceAll('%40', '@')).join('&'));
    const dot = Math.floor(640 / (code.length + 8)), edge = dot * (code.length + 8);
    const canvas = document.createElement('canvas');
    canvas.width = edge;
    canvas.height = edge + 70;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000000';
    code.forEach((row, y) => row.forEach((dark, x) => { if (dark) context.fillRect((x + 4) * dot, (y + 4) * dot, dot, dot); }));
    context.font = '700 40px system-ui, sans-serif';
    context.textAlign = 'center';
    context.fillText('Social Premium, ' + rajanRupees(price), edge / 2, edge + 24, edge - 40);
    return canvas;
}

async function paintRajanPayment(box, uid, active) {
    const say = text => box.replaceChildren(element('p', text, 'premium-soon'));
    say('Loading...');
    const request = db.collection('premiumRequests').doc(uid);
    let info, sent;
    try {
        [info, sent] = (await Promise.all([db.collection('premiumInfo').doc('upi').get({source: 'server'}), request.get({source: 'server'})]))
            .map(doc => doc.data());
    } catch (error) { console.warn('Premium payment:', error); say('Could not load. Check your connection.'); return; }
    if (sent?.status === 'new') {
        say('We got your payment number ' + sent.ref + '. Premium starts as soon as we have found the payment. A person checks this, so it can take a day.');
        return;
    }
    if (!info) {
        say('Premium cannot be bought yet. It opens soon.');
        if (!rajanSafety.moderator) return;
        // A moderator can change that, so the missing step stands at the top instead of below the lists.
        const add = rajanSocialButton('Add UPI number and prices', () => rajanUpiPanel(() => paintRajanPayment(box, uid, active)));
        add.className = 'primary';
        box.replaceChildren(element('p', 'Nobody can buy Premium yet, because your UPI number is missing. Only moderators see this message.', 'premium-soon'), add);
        box.parentElement.querySelector('.premium-top').after(box);
        return;
    }
    box.replaceChildren();
    if (sent) box.append(element('p', 'We could not find the payment ' + sent.ref + '. Check the number and send it again. '
        + 'If it is right, write to the address in the Privacy Policy.', 'premium-soon'));
    const plans = Object.keys(RAJAN_PLANS).filter(plan => info[plan] > 0);
    let plan = plans[0];
    const amount = element('strong');
    // A bare mobile number is no UPI ID, so it gets no QR code.
    const code = info.upi.includes('@') && element('div', null, 'upi-code');
    const note = code && 'Social ' + await handleFor(uid).catch(() => '');
    const paint = () => {
        amount.textContent = rajanRupees(info[plan]);
        if (!code) return;
        const canvas = rajanUpiPicture(info, info[plan], note.trim());
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', 'QR code to pay ' + rajanRupees(info[plan]));
        // Ready before the tap, because sharing must follow a tap at once.
        let file;
        canvas.toBlob(blob => { file = new File([blob], 'social-premium.png', {type: 'image/png'}); });
        const share = rajanSocialButton('Other UPI app', async () => {
            if (file && navigator.canShare?.({files: [file]})) {
                try { await navigator.share({files: [file]}); return; }
                catch (error) { if (error.name === 'AbortError') return; }
            }
            const link = element('a');
            link.href = canvas.toDataURL('image/png');
            link.download = 'social-premium.png';
            link.click();
        });
        code.replaceChildren(share, element('small', 'Sends this QR code, with ' + rajanRupees(info[plan]) + ' filled in, to your UPI app. Or scan it with another phone.'), canvas);
    };
    paint();
    box.append(element('h3', active ? 'Add more time' : 'Get Premium'), rajanChoices('Plan',
        plans.map(key => [key, RAJAN_PLANS[key].name + ', ' + rajanRupees(info[key])]), plan, value => { plan = value; paint(); }));
    const steps = element('ol', null, 'premium-steps');
    const first = element('li', 'Pay ');
    first.append(amount, ' to');
    const copy = rajanSocialButton('', async () => {
        try { await navigator.clipboard.writeText(info.upi); copy.lastChild.textContent = 'Copied'; }
        catch { alert(info.upi); }
    });
    copy.className = 'premium-upi';
    copy.append(element('strong', info.upi), element('span', 'Copy'));
    first.append(copy);
    if (/Android/.test(navigator.userAgent)) first.append(rajanUpiApps(info, () => { copy.lastChild.textContent = 'Copied'; }),
        element('small', 'The button copies the ' + (code ? 'UPI ID' : 'number') + ' and opens the app. Choose to pay a ' + (code ? 'UPI ID' : 'mobile number') + ' there and paste it.'));
    if (code) first.append(code);
    first.append(element('small', 'The UPI app shows the name ' + info.name + '. If it shows another name, do not pay.'));
    steps.append(first, element('li', 'Write the 12 digit UTR or UPI reference number of the payment here.'));
    const form = element('form', null, 'username-form');
    const input = element('input');
    input.inputMode = 'numeric';
    input.maxLength = 20;
    input.autocomplete = 'off';
    input.placeholder = '12 digits';
    input.setAttribute('aria-label', 'UPI reference number');
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');
    const send = element('button', 'Send', 'primary');
    send.type = 'submit';
    form.onsubmit = async event => {
        event.preventDefault();
        if (send.disabled) return;
        const ref = input.value.replace(/\s/g, '');
        if (!/^[0-9]{12}$/.test(ref)) { status.textContent = 'The number has 12 digits. You find it in the details of the payment in your UPI app.'; return; }
        send.disabled = true;
        status.textContent = 'Sending...';
        try {
            await request.set({ref, status: 'new', plan, price: info[plan], createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            await paintRajanPayment(box, uid, active);
        } catch (error) {
            console.warn('Payment number:', error);
            status.textContent = 'Not sent: ' + (error.message || error);
            send.disabled = false;
        }
    };
    form.append(input, status, send);
    box.append(steps, form, element('p', '1 month is ' + RAJAN_PLANS.month.days + ' days, 1 year is ' + RAJAN_PLANS.year.days + ' days. Nothing renews by itself. Days you already have are kept.', 'muted note-hint'));
}

// ================= FOR MODERATORS =================

// The requests that wait, for the number in Settings.
let rajanPayments = 0;
async function loadRajanPayments() {
    const waiting = await db.collection('premiumRequests').where('status', '==', 'new').limit(100).get({source: 'server'});
    rajanPayments = waiting.size;
    refreshRajanSettings();
    return waiting.docs.sort((a, b) => rajanTimeValue(a.data().createdAt) - rajanTimeValue(b.data().createdAt));
}

// Adds the days of a plan. A membership that is still running gets them at its end.
// ref is the payment it is for. Each payment counts once, whoever sends its number.
async function giveRajanPremium(uid, {days, plus}, ref) {
    const me = rajanSocialUser().uid;
    const membership = db.collection('premium').doc(uid);
    const paid = ref && db.collection('premiumPaid').doc(ref);
    const request = db.collection('premiumRequests').doc(uid);
    await db.runTransaction(async tx => {
        const before = (await tx.get(membership)).data();
        const later = time => firebase.firestore.Timestamp.fromMillis(Math.max(time?.toMillis() || 0, Date.now()) + days * 86400000);
        const plusUntil = plus ? later(before?.plusUntil) : before?.plusUntil;
        if (paid) {
            if ((await tx.get(paid)).exists) throw new Error('The payment ' + ref + ' was already used.');
            const sent = (await tx.get(request)).data();
            if (sent?.ref !== ref || sent.status !== 'new') throw new Error('This request has changed. Open the list again.');
            tx.set(paid, {uid, by: me, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            tx.delete(request);
        }
        tx.set(membership, {
            until: later(before?.until), ...(plusUntil && {plusUntil}),
            by: me, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
    });
    await loadRajanPremium(true);
}

async function premiumMembersPanel() {
    rajanSocialUser();
    const view = panel('Premium members');
    const form = element('form', null, 'username-form');
    const input = element('input');
    input.placeholder = 'Username';
    input.maxLength = 21;
    input.autocapitalize = 'none';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', 'Username of the member');
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');
    const give = element('button', 'Give Premium for ' + RAJAN_PLANS.month.days + ' days', 'primary');
    give.type = 'submit';
    const list = element('div');
    const add = async (uid, name, {ref, price, plan = 'month'} = {}) => {
        const {days, plus} = RAJAN_PLANS[plan];
        if (!confirm((ref ? 'Is ' + rajanRupees(price) + ' with the number ' + ref + ' in your bank app? ' : '')
            + 'Give @' + name + (plus ? ' Premium Plus' : ' Premium') + ' for ' + days + ' days?')) return;
        await giveRajanPremium(uid, RAJAN_PLANS[plan], ref);
        status.textContent = '@' + name + ' has Premium until ' + rajanPremiumDate(uid) + '.';
        draw();
    };
    const draw = () => {
        const active = Object.keys(rajanPremium.until).filter(uid => rajanIsPremium(uid))
            .sort((a, b) => rajanPremium.until[a] - rajanPremium.until[b]);
        list.replaceChildren(...active.map(uid => {
            const row = element('div', null, 'rs-row');
            const name = rajanShownName(uid, 'unknown');
            const person = rajanSocialButton('', () => publicCard(uid));
            person.className = 'person';
            const text = element('span');
            text.append(rajanName(uid, name, '@'), element('small', rajanIsPlus(uid) ? 'Plus until ' + rajanPremiumDate(uid, true) : 'Until ' + rajanPremiumDate(uid)));
            person.append(rajanAvatar(name, uid), text);
            row.append(person, rajanSocialButton('+' + RAJAN_PLANS.month.days + ' days', () => add(uid, rajanShownName(uid, name))),
                rajanSocialButton('End', async () => {
                    if (!confirm('End Premium for @' + rajanShownName(uid, name) + ' now?')) return;
                    await db.collection('premium').doc(uid).delete();
                    await loadRajanPremium(true);
                    draw();
                }));
            return row;
        }));
        if (!active.length) list.append(element('p', 'No Premium members yet.', 'empty'));
    };
    form.onsubmit = async event => {
        event.preventDefault();
        if (give.disabled) return;
        const name = input.value.trim().toLowerCase().replace(/^@/, '');
        if (!RAJAN_USERNAME.test(name)) { status.textContent = 'Write the username of the member.'; return; }
        give.disabled = true;
        status.textContent = '';
        try {
            const found = (await db.collection('usernames').doc(name).get({source: 'server'})).data();
            if (found) { await add(found.uid, name); input.value = ''; }
            else status.textContent = 'There is no @' + name + '.';
        } catch (error) {
            console.warn('Give Premium:', error);
            status.textContent = 'Not saved: ' + (error.message || error);
        } finally { give.disabled = false; }
    };
    form.append(input, status, give);
    const waiting = element('div');
    const drawWaiting = async () => {
        const docs = await loadRajanPayments();
        const names = await Promise.all(docs.map(doc => handleFor(doc.id).catch(() => '')));
        waiting.replaceChildren(...docs.map((doc, i) => {
            const {ref, createdAt, plan, price} = doc.data(), name = names[i] || 'unknown';
            const row = element('div', null, 'premium-request');
            const text = element('p');
            text.append(rajanName(doc.id, name, '@'), element('strong', rajanRupees(price) + ' for ' + RAJAN_PLANS[plan].name), element('small', ref + ', ' + new Date(rajanTimeValue(createdAt)).toLocaleString('en-IN')));
            const buttons = element('div');
            buttons.append(rajanSocialButton('Payment is there', async () => { await add(doc.id, name, doc.data()); await drawWaiting(); }),
                rajanSocialButton('Not found', async () => {
                    if (!confirm('Tell @' + name + ' that the payment ' + ref + ' was not found?')) return;
                    await doc.ref.update({status: 'refused'});
                    await drawWaiting();
                }));
            row.append(text, buttons);
            return row;
        }));
        if (!docs.length) waiting.append(element('p', 'No payments to check.', 'empty'));
    };
    view.append(element('p', 'Only moderators see this.', 'muted note-hint'),
        rajanSocialButton('UPI number and prices', () => { view.close(); return rajanUpiPanel(); }),
        element('h3', 'Payments to check'), element('p', 'Look for the number and the price in your own UPI or bank app first. A screenshot is no proof.', 'muted note-hint'), waiting,
        element('h3', 'Give without a payment'), form, element('h3', 'Members now'), list);
    draw();
    await Promise.all([drawWaiting(), loadRajanPremium(true)]);
    if (view.isConnected) draw();
}

// Where members pay to. It lives in the database, not in the code, which is public. Without it nobody can buy.
async function rajanUpiPanel(onSaved) {
    rajanSocialUser();
    const view = panel('UPI number and prices');
    const ref = db.collection('premiumInfo').doc('upi');
    const saved = (await ref.get({source: 'server'})).data();
    const field = (label, value, placeholder) => {
        const input = element('input');
        input.value = value || '';
        input.placeholder = placeholder;
        input.maxLength = 80;
        input.autocapitalize = 'none';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.setAttribute('aria-label', label);
        return input;
    };
    const form = element('form', null, 'username-form');
    const upi = field('UPI number or UPI ID', saved?.upi, 'UPI number or UPI ID');
    const name = field('Name in the UPI app', saved?.name, 'Name that the UPI app shows');
    const month = field('Price for 1 month', String(saved ? saved.month || '' : 99), 'Empty: not sold');
    const year = field('Price for 1 year', String(saved ? saved.year || '' : 999), 'Empty: not sold');
    const plus = field('Price for Premium Plus', String(saved ? saved.plus || '' : 1999), 'Empty: not sold');
    for (const input of [month, year, plus]) { input.inputMode = 'numeric'; input.maxLength = 5; }
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');
    const save = element('button', 'Save', 'primary');
    save.type = 'submit';
    form.onsubmit = async event => {
        event.preventDefault();
        if (save.disabled) return;
        const typed = upi.value.trim(), digits = typed.replace(/^\+91/, '').replace(/[\s-]/g, '');
        const data = {upi: /^[0-9]+$/.test(digits) ? digits : typed, name: name.value.trim(), month: Number(month.value), year: Number(year.value), plus: Number(plus.value)};
        if (!/^([6-9][0-9]{9}|[A-Za-z0-9._-]{2,60}@[A-Za-z0-9.-]{2,19})$/.test(data.upi) || !data.name) { status.textContent = 'Write your UPI number (10 digits) or UPI ID, such as name@bank, and the name it shows.'; return; }
        const asked = [data.month, data.year, data.plus];
        if (!asked.every(price => Number.isInteger(price) && price >= 0) || !asked.some(Boolean)) {
            status.textContent = 'Write the prices in whole rupees, at least one of them.';
            return;
        }
        const prices = Object.keys(RAJAN_PLANS).filter(plan => data[plan]).map(plan => RAJAN_PLANS[plan].name + ' ' + rajanRupees(data[plan])).join(', ');
        if (!confirm('Members will pay to ' + data.upi + '. ' + prices + '. Is everything right?')) return;
        save.disabled = true;
        try {
            await ref.set({...data, updatedAt: firebase.firestore.FieldValue.serverTimestamp()});
            view.close();
            alert('Saved. Members can buy Premium now.');
            await onSaved?.();
        } catch (error) { status.textContent = 'Not saved: ' + (error.message || error); save.disabled = false; }
    };
    const priced = (label, input) => {
        const row = element('label', label);
        row.append(input);
        return row;
    };
    form.append(upi, name, priced('Premium for 1 month, in rupees', month), priced('Premium for 1 year, in rupees', year),
        priced('Premium Plus for 1 year, in rupees', plus), status, save);
    view.append(element('p', 'All members can see this number and name when they open Premium.', 'muted note-hint'), form);
    if (saved) view.append(rajanSocialButton('Stop selling Premium', async () => {
        if (!confirm('Remove the UPI number? Nobody can buy Premium until you add one again. Members keep the days they have.')) return;
        await ref.delete();
        view.close();
    }));
}
