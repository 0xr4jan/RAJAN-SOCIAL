// Posts that are shown higher on Home for some days: a company's ad is labelled "Sponsored", a member's own post "Promoted".
// A member asks for it under their own photo or Short, and only a moderator can start it (promotions in firestore.rules).
// The app takes no payment for it. Ads from Google are something else, see ads.js.

const RAJAN_PROMO_DAYS = [[1, '1 day'], [3, '3 days'], [7, '7 days'], [14, '14 days']];
// One after the first photo and then after every sixth, three at most, so that none stands next to a Google ad.
const RAJAN_PROMO_EVERY = 6, RAJAN_PROMO_MOST = 3;

// on stays false while the published Firestore rules are from before promotions, and the options stay hidden.
// running: 'posts/ID' -> {type, brand}. docs: the photos and Shorts picked for Home, in a new order each time.
let rajanPromos = {uid: null, on: false, at: 0, running: new Map(), docs: [], ready: null};

function rajanPromoRef(kind, id) { return db.collection('promotions').doc(kind + '_' + id); }

function loadRajanPromos() {
    const uid = auth.currentUser?.uid;
    if (!uid) return Promise.resolve();
    if (rajanPromos.uid === uid && Date.now() - rajanPromos.at < 600000) return rajanPromos.ready;
    const known = rajanPromos.uid === uid ? rajanPromos : null;
    const next = rajanPromos = {uid, on: !!known?.on, at: Date.now(), running: known?.running || new Map(), docs: known?.docs || [], ready: null};
    return next.ready = (async () => {
        try {
            const found = await rajanDocs('promotions', {where: ['endsAt', '>', new Date()], order: 'endsAt', limit: 20});
            next.on = true;
            const all = found.map(doc => doc.data());
            next.running = new Map(all.map(data => [data.kind + '/' + data.contentId, data]));
            paintRajanPromos();
            for (let i = all.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [all[i], all[j]] = [all[j], all[i]];
            }
            // Some of them can be deleted, or come from someone this member has muted or blocked.
            const open = all.filter(({ownerId}) => !rajanBlocked(ownerId) && !rajanIsMuted(ownerId)).slice(0, RAJAN_PROMO_MOST + 2);
            next.docs = (await Promise.all(open.map(({kind, contentId}) => rajanContentDoc(kind, contentId)
                .then(doc => doc.exists ? {kind, doc} : null).catch(() => null)))).filter(Boolean);
        } catch (error) {
            // Home works without them. The next visit asks again.
            console.warn('Promotions:', error);
            if (error.code === 'permission-denied') next.on = false;
            else next.at = 0;
        }
    })();
}

// ================= THE LABEL =================

function paintRajanPromo(node) {
    const promo = rajanPromos.uid === auth.currentUser?.uid && rajanPromos.running.get(node.dataset.promo);
    node.hidden = !promo;
    node.textContent = !promo ? '' : promo.type === 'sponsored' ? 'Sponsored · ' + promo.brand : 'Promoted';
}
function paintRajanPromos() { document.querySelectorAll('[data-promo]').forEach(paintRajanPromo); }
// Stands on every card of the photo or Short, also outside its place on Home.
function rajanPromoLabel(kind, id) {
    const label = element('span', null, 'promo-label');
    label.dataset.promo = kind + '/' + id;
    paintRajanPromo(label);
    return label;
}

// ================= PLACES ON HOME =================

// Returns a function that puts the promoted cards between the others. cards are the photos [{id, card}],
// all is the feed with its Shorts. A promoted card keeps its place behind the same photo.
function rajanFeedPromos(places, cardFor) {
    return (cards, all) => {
        for (const id of [...places.keys()]) if (!cards.some(card => card.id === id)) places.delete(id);
        const used = new Set([...places.values()].map(({doc}) => doc.id));
        const shown = new Set(all.map(card => card.dataset.id));
        // Something that is in this part of the feed anyway only gets its label. Premium promises a Home without ads.
        const free = rajanPromos.uid === auth.currentUser?.uid && !rajanIsPremium() ? rajanPromos.docs.filter(({doc}) => !used.has(doc.id) && !shown.has(doc.id)) : [];
        let since = RAJAN_PROMO_EVERY - 1;
        for (const {id, card} of cards) {
            if (card.hidden) continue;
            since++;
            if (places.has(id)) { since = 0; continue; }
            if (since < RAJAN_PROMO_EVERY || places.size >= RAJAN_PROMO_MOST || !free.length) continue;
            // Nothing jumps in above what the member is looking at.
            if (window.scrollY > 0 && card.isConnected && card.getBoundingClientRect().top < window.innerHeight) continue;
            for (let item; (item = free.shift());) {
                const node = cardFor(item);
                if (!node || node.hidden) continue;
                places.set(id, item);
                since = 0;
                break;
            }
        }
        const behind = new Map(cards.filter(({id}) => places.has(id)).map(({id, card}) => [card, cardFor(places.get(id))]));
        return all.flatMap(card => behind.get(card) ? [card, behind.get(card)] : [card]);
    };
}

// ================= ASKING FOR IT =================

// 'waiting', 'active', 'ended', 'refused' or 'stopped'.
function rajanPromoState(data) {
    return data.status === 'active' && rajanTimeValue(data.endsAt) <= Date.now() ? 'ended' : data.status;
}
function rajanPromoText(data) {
    const state = rajanPromoState(data);
    return {
        waiting: 'Waiting for a moderator',
        active: 'Running until ' + new Date(rajanTimeValue(data.endsAt)).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'}),
        ended: 'Finished', refused: 'Not approved', stopped: 'Stopped by a moderator'
    }[state];
}
function rajanPromoTitle(data) {
    return (data.kind === 'posts' ? 'Photo' : 'Short') + ' · ' + (data.type === 'sponsored' ? 'Sponsored · ' + data.brand : 'Promoted');
}

async function promoteRajanPanel(kind, id) {
    const uid = rajanSocialUser().uid;
    const view = panel(kind === 'posts' ? 'Promote photo' : 'Promote Short');
    const body = element('div');
    body.append(element('p', 'Loading...', 'empty'));
    view.append(body);
    const ref = rajanPromoRef(kind, id);
    const draw = async () => {
        let before;
        try { before = await ref.get({source: 'server'}); }
        catch (error) {
            body.replaceChildren(element('p', error.code === 'permission-denied'
                ? 'This is not switched on yet. Please try again later.' : 'Could not load. Check your connection.', 'empty'));
            return;
        }
        if (before.exists && ['waiting', 'active'].includes(rajanPromoState(before.data()))) body.replaceChildren(rajanPromoRow(before, draw));
        else body.replaceChildren(...(before.exists ? [element('p', 'Last time: ' + rajanPromoText(before.data()), 'muted note-hint')] : []), form(before.exists));
    };
    const form = again => {
        const box = element('div');
        let type = 'promoted', days = 3;
        const brand = element('input');
        brand.maxLength = 40;
        brand.placeholder = 'Company or brand name';
        brand.setAttribute('aria-label', 'Company or brand name');
        brand.hidden = true;
        const agree = element('input');
        agree.type = 'checkbox';
        const agreeRow = element('label', null, 'set-switch');
        agreeRow.append(element('span', 'What I wrote above is true, I may use everything in this post, and it follows these rules.'), agree);
        const send = rajanSocialButton('Send request', async () => {
            const name = brand.value.trim();
            if (type === 'sponsored' && !name) throw new Error('Write the name of the company first.');
            if (!agree.checked) throw new Error('Tick the box to confirm first.');
            if (again) { await ref.delete(); again = false; }
            await ref.set({ownerId: uid, kind, contentId: id, type, brand: type === 'sponsored' ? name : '', days, status: 'waiting',
                createdAt: firebase.firestore.FieldValue.serverTimestamp()});
            await draw();
        });
        send.className = 'primary';
        box.append(
            element('p', 'Your post is shown near the top of Home for the days you choose. A moderator looks at every request first. The app takes no payment for this.', 'muted note-hint'),
            element('h3', 'What is it?'),
            rajanChoices('What is it?', [['promoted', 'My own post'], ['sponsored', 'An ad for a company']], type, async value => {
                type = value;
                brand.hidden = value !== 'sponsored';
            }),
            brand,
            element('p', 'If a company gave you money, a free product or anything else for it, choose "An ad for a company". Everyone then sees "Sponsored" and its name while it runs. Your caption must say that it is an ad too, because the label goes when the days are over.', 'muted note-hint'),
            element('h3', 'For how long?'), rajanChoices('For how long?', RAJAN_PROMO_DAYS, days, async value => { days = value; }),
            element('h3', 'Not allowed'),
            element('p', 'Betting and gambling, alcohol, tobacco and drugs, weapons, sexual content, loans or "get rich" offers, miracle cures, fake claims and copied photos or music. The caption cannot be changed while the request is open.', 'muted note-hint'),
            agreeRow, send);
        return box;
    };
    await draw();
}

// One request, as its owner sees it.
function rajanPromoRow(doc, changed) {
    const data = doc.data(), state = rajanPromoState(data);
    const card = element('article', null, 'report');
    card.append(element('strong', rajanPromoTitle(data)),
        element('small', rajanPromoText(data) + (state === 'waiting' ? ' · ' + rajanDaysText(data.days) : ''), 'muted'));
    const actions = element('div', null, 'report-actions');
    actions.append(rajanSocialButton('View', () => openRajanPromoted(data)),
        rajanSocialButton({waiting: 'Cancel request', active: 'Stop now'}[state] || 'Remove from list', async () => {
            if (state === 'active' && !confirm('Stop this promotion now? To start it again you need a new request.')) return;
            await doc.ref.delete();
            forgetRajanPromo(data.kind, data.contentId);
            await changed();
        }));
    card.append(actions);
    return card;
}
function rajanDaysText(days) { return days + (days === 1 ? ' day' : ' days'); }

async function openRajanPromoted({kind, contentId}) {
    const doc = await rajanContentDoc(kind, contentId);
    if (!doc.exists) throw new Error('This ' + (kind === 'posts' ? 'photo' : 'short') + ' is already deleted.');
    return openProfileMedia(kind, doc);
}

// A stopped one leaves this phone at once. Others stop seeing it within ten minutes.
function forgetRajanPromo(kind, id) {
    rajanPromos.running.delete(kind + '/' + id);
    rajanPromos.docs = rajanPromos.docs.filter(item => item.kind !== kind || item.doc.id !== id);
    paintRajanPromos();
}
// Called when a photo or Short is deleted, so that no request for it is left.
function dropRajanPromo(kind, id) {
    forgetRajanPromo(kind, id);
    // The rules refuse this when there was no request.
    if (rajanPromos.on) rajanPromoRef(kind, id).delete().catch(() => {});
}

async function promotionsPanel() {
    const uid = rajanSocialUser().uid;
    const view = panel('Promotions');
    const list = element('div');
    list.append(element('p', 'Loading...', 'empty'));
    view.append(element('p', 'To ask for one, tap the three dots on your own photo or Short and choose Promote.', 'muted note-hint'), list);
    const draw = async () => {
        const {docs} = await db.collection('promotions').where('ownerId', '==', uid).limit(50).get({source: 'server'});
        docs.sort((a, b) => rajanTimeValue(b.data().createdAt) - rajanTimeValue(a.data().createdAt));
        list.replaceChildren(...docs.map(doc => rajanPromoRow(doc, draw)));
        if (!docs.length) list.append(element('p', 'No promotions yet.', 'empty'));
    };
    try { await draw(); }
    catch (error) { list.replaceChildren(element('p', 'Could not load. ' + error.message, 'empty')); }
}

// ================= REQUESTS, FOR MODERATORS =================

async function countRajanPromos() {
    if (!rajanSafety.moderator || !rajanPromos.on) return;
    const promos = rajanPromos;
    promos.waiting = await rajanCount('', 'promotions', [['status', 'waiting']]);
    refreshRajanSettings();
}

async function promoRequestsPanel() {
    const view = panel('Promotion requests');
    const list = element('div');
    list.append(element('p', 'Loading...', 'empty'));
    view.append(element('p', 'Open the post before you approve it. It starts at once and stops by itself.', 'muted note-hint'), list);
    const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
    const draw = async () => {
        const all = db.collection('promotions');
        const [waiting, running] = await Promise.all([all.where('status', '==', 'waiting').limit(50).get({source: 'server'}),
            all.where('endsAt', '>', new Date()).orderBy('endsAt').limit(20).get({source: 'server'})]);
        const part = (title, docs, actions) => docs.length ? [element('h3', title), ...docs.map(doc => row(doc, actions))] : [];
        list.replaceChildren(
            ...part('Waiting', waiting.docs.sort((a, b) => rajanTimeValue(a.data().createdAt) - rajanTimeValue(b.data().createdAt)), (doc, data) => [
                ['Approve', async () => {
                    if (!(await rajanContentDoc(data.kind, data.contentId)).exists) throw new Error('The post is deleted. Refuse this request.');
                    if (!confirm('Show this to everyone for ' + rajanDaysText(data.days) + '?')) return;
                    await doc.ref.update({status: 'active', startsAt: stamp(), endsAt: new Date(Date.now() + data.days * 86400000)});
                }],
                ['Refuse', () => doc.ref.update({status: 'refused'})]
            ]),
            ...part('Running', running.docs, (doc, data) => [['Stop', async () => {
                if (!confirm('Stop this promotion now?')) return;
                await doc.ref.update({status: 'stopped', endsAt: stamp()});
                forgetRajanPromo(data.kind, data.contentId);
            }]]));
        if (!list.children.length) list.append(element('p', 'No requests.', 'empty'));
    };
    const row = (doc, actions) => {
        const data = doc.data();
        const card = element('article', null, 'report');
        const by = element('small', 'by ', 'muted');
        by.append(rajanName(data.ownerId, '', '@'), ' · ' + (data.status === 'waiting' ? rajanDaysText(data.days) : rajanPromoText(data)));
        const buttons = element('div', null, 'report-actions');
        buttons.append(rajanSocialButton('View', () => openRajanPromoted(data)));
        for (const [label, action] of actions(doc, data)) buttons.append(rajanSocialButton(label, async () => {
            await action();
            // The next visit to Home asks for the current list.
            rajanPromos.at = 0;
            await draw();
            countRajanPromos().catch(() => {});
        }));
        if (data.ownerId !== auth.currentUser.uid) buttons.append(rajanSocialButton('Message', async () => {
            const name = await handleFor(data.ownerId);
            view.close();
            await openChatWithUser(data.ownerId, name);
        }));
        card.append(element('strong', rajanPromoTitle(data)), by, buttons);
        return card;
    };
    try { await draw(); }
    catch (error) { list.replaceChildren(element('p', 'Could not load. ' + error.message, 'empty')); }
}
