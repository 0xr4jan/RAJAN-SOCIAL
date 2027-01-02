// Another member's profile: a full page that opens with the tap and fills in as the answers arrive.

// What a member shares on their profile. They publish it themselves with Save in Edit profile.
async function shareRajanProfileText(uid, {displayName, bio, website, interests, links}) {
    const text = {
        name: displayName || '', bio: bio || '', website: website || '',
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    const more = {interests: rajanInterests(interests), links: rajanLinks(links)};
    const smart = more.interests.length || more.links.length;
    const ref = db.collection('profiles').doc(uid);
    try {
        await ref.set(smart ? {...text, ...more} : text).catch(async error => {
            if (error.code !== 'permission-denied' || !smart) throw error;
            localStorage.setItem(rajanShareLater(uid), '1');
            await ref.set(text);
            throw error;
        });
        localStorage.removeItem(rajanShareLater(uid));
    } catch (error) {
        // The public copy needs the newest Firestore rules; the private profile does not.
        if (error.code !== 'permission-denied') throw error;
        console.warn('Public profile:', error);
    }
}

// Everyone this member follows, kept for a few minutes because every profile asks.
let rajanMyFollows = null;
function myRajanFollows() {
    const {uid} = auth.currentUser;
    if (rajanMyFollows?.uid !== uid || Date.now() - rajanMyFollows.at > 300000) {
        const entry = rajanMyFollows = {uid, at: Date.now(), ids: rajanFollowedIds()};
        entry.ids.catch(() => { if (rajanMyFollows === entry) rajanMyFollows = null; });
    }
    return rajanMyFollows.ids;
}

// The accounts this member follows that also follow uid.
async function rajanSharedFollowers(uid) {
    const ids = (await myRajanFollows()).filter(id => id !== uid && !rajanBlocked(id)).slice(0, 90);
    const groups = [];
    while (ids.length) groups.push(ids.splice(0, 30));
    const found = await Promise.all(groups.map(group => db.collection('follows')
        .where('followingId', '==', uid).where('followerId', 'in', group).limit(30).get()));
    return found.flatMap(page => page.docs.map(doc => doc.data().followerId));
}

function rajanBellOn(uid) {
    return uid in (rajanSettings().bells || {});
}

function rajanBellPanel(uid, name, paint) {
    const on = rajanBellOn(uid);
    const view = panel('New posts');
    const button = rajanSocialButton(on ? 'Turn off' : 'Turn on', async () => {
        await loadRajanMe(true);
        // Without the current list a save would drop the other members.
        if (!rajanMe || rajanMe.failed) throw new Error('Check your connection and try again.');
        await saveRajanSettings(settings => {
            const bells = {...settings.bells};
            if (on) delete bells[uid];
            else bells[uid] = Date.now();
            return {bells};
        });
        paint();
        view.close();
    });
    button.className = 'primary';
    view.append(element('p', on ? 'New photos and shorts by @' + name + ' show in your Notifications.'
        : 'Show new photos and shorts by @' + name + ' in your Notifications? Your phone does not ring.', 'bell-text'), button);
}

async function publicCard(uid) {
    const known = rajanHandles.get(uid);
    const view = panel(known ? '@' + known : 'Loading...');
    view.classList.add('member-page');
    const icon = (label, name, action) => {
        const button = rajanSocialButton('', action);
        button.innerHTML = rajanIcon(name);
        button.setAttribute('aria-label', label);
        return button;
    };
    const top = view.querySelector('header');
    const title = top.querySelector('h2');
    top.replaceChildren(icon('Back', 'back', () => view.close()), title);
    let name;
    try {
        name = known || await handleFor(uid);
        if (!name) throw Error('Profile is unavailable.');
        await rajanSafety.ready;
        if (rajanBlocked(uid) && !rajanBlockedByMe(uid)) throw Error('Profile is unavailable.');
    } catch (error) { view.close(); throw error; }
    const here = () => view.open && view.isConnected;
    // Closed, or the member is on another screen by now.
    if (!here()) return;
    title.replaceChildren(rajanName(uid, name, '@', 'span'));
    // The account may have been deleted since its name was saved.
    if (known) handleFor(uid, true).then(now => {
        if (now) name = now;
        else if (here()) { view.close(); alert('Profile is unavailable.'); }
    }).catch(() => {});
    const own = uid === auth.currentUser.uid;

    void countRajanVisit(uid);
    const look = loadRajanLook(uid);
    look.then(found => paintRajanLook(view, found));
    const main = element('div', null, 'profile-main');
    const photo = element('div', null, 'profile-avatar-wrap');
    const ring = rajanSocialButton('', () => viewRajanStory(ring.story));
    ring.className = 'story-ring none';
    ring.disabled = true;
    ring.setAttribute('aria-label', 'Story by @' + name);
    ring.append(rajanAvatar(name, uid));
    photo.append(ring);
    main.append(photo);
    view.append(main);
    if (rajanBlockedByMe(uid)) return blockedCard(view, uid, '@' + name);

    if (!own) {
        const bell = icon('New posts', 'bell', () => rajanBellPanel(uid, name, paintBell));
        const paintBell = () => {
            bell.innerHTML = rajanIcon('bell', rajanBellOn(uid));
            bell.classList.toggle('on', rajanBellOn(uid));
            bell.setAttribute('aria-label', rajanBellOn(uid) ? 'New posts: on' : 'New posts: off');
        };
        paintBell();
        top.append(bell);
    }
    top.append(icon('More', 'dots', () => {
        const menu = panel('@' + name);
        const options = element('div', null, 'menu-list');
        const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
        option('Share profile', () => shareRajanLink('@' + name + ' on Social', RAJAN_SITE + '#profile=' + name));
        if (!own) option(rajanIsMuted(uid) ? 'Unmute' : 'Mute', () => toggleRajanMute(uid, name));
        addRajanSafetyOptions((label, action) => { option(label, action); options.lastChild.classList.add('danger'); }, 'users/' + uid, uid, '@' + name);
        menu.append(options);
    }));

    const summary = element('div', null, 'profile-summary');
    const fullName = element('strong', name);
    const stats = element('div', null, 'profile-stats');
    const stat = (label, action) => {
        const number = element('strong', '—');
        const box = action ? rajanSocialButton('', action) : element('div');
        box.append(number, label);
        stats.append(box);
        return number;
    };
    const posts = stat('posts');
    const followers = stat('followers', () => peopleList(uid, 'followingId'));
    const following = stat('following', () => peopleList(uid, 'followerId'));
    summary.append(fullName, rajanGoldBadge(uid), stats);
    main.append(summary);
    const trust = element('div');
    const paintTrust = () => paintRajanTrust(trust, uid, name, facts.text?.name);
    // What this phone saw at the last visit is shown until the server answers.
    const facts = {}, copy = 'member-' + uid;
    const before = readRajanCopy(auth.currentUser.uid, copy).then(saved => saved || {});
    const learn = part => {
        Object.assign(facts, part);
        void before.then(saved => keepRajanCopy(copy, () => ({...saved, ...facts})));
    };
    paintTrust();
    // The list of marks can be an hour old, and a warning should not wait for that.
    if (rajanMarks.on) db.collection('accountMarks').doc(uid).get({source: 'server'})
        .then(doc => { keepRajanMark(uid, doc.data()); paintRajanPremium(); paintTrust(); }).catch(() => {});
    const count = (node, field) => rajanCount('', 'follows', [[field, uid]])
        .then(total => { learn({[field]: total}); node.textContent = rajanCountLabel(total); }).catch(() => {});
    count(followers, 'followingId');
    count(following, 'followerId');

    const bio = element('div', null, 'profile-bio');
    const shared = rajanSocialButton('', () => peopleList(uid, 'followingId'));
    shared.className = 'followed-by';
    shared.hidden = true;
    view.append(trust, bio, shared);
    let named = false;
    const paintText = data => {
        bio.replaceChildren();
        if (data.name) { named = true; fullName.textContent = rajanPlainName(data.name) || name; }
        if (data.bio) bio.append(element('p', data.bio));
        const website = rajanWebsite(data.website);
        const smart = rajanSmartBio(data, own ? [] : rajanInterests(rajanMe?.data.interests));
        globalThis.rajanDiscover?.shopLink(bio, uid, data);
        globalThis.rajanStudio?.profile(bio,uid);
        if (!website) return bio.append(...smart);
        const link = element('a');
        link.href = website;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.innerHTML = rajanIcon('link');
        link.append(website.replace(/^https:\/\//, ''));
        bio.append(link, ...smart);
    };
    before.then(saved => {
        if (saved.text && !facts.text) paintText(saved.text);
        for (const [node, field] of [[followers, 'followingId'], [following, 'followerId']])
            if (saved[field] >= 0 && !(field in facts)) node.textContent = rajanCountLabel(saved[field]);
    });
    db.collection('profiles').doc(uid).get({source: 'server'}).then(doc => {
        const {name: shown = '', bio: about = '', website = '', interests = [], links = []} = doc.data() || {};
        learn({text: {name: shown, bio: about, website, interests, links}});
        paintText(facts.text);
        paintTrust();
    }).catch(() => { /* Before the newest rules are published there is no public name, bio or link. */ });

    if (!own) {
        const row = element('div', null, 'profile-action-row');
        addRajanFollow(row, uid);
        const follow = row.lastChild;
        const toggle = follow.onclick;
        const change = async () => {
            await toggle();
            count(followers, 'followingId');
        };
        follow.onclick = () => {
            if (!follow.classList.contains('following')) return change();
            const menu = panel('@' + name);
            const options = element('div', null, 'menu-list');
            options.append(rajanSocialButton(rajanIsMuted(uid) ? 'Unmute' : 'Mute', async () => { await toggleRajanMute(uid, name); menu.close(); }),
                rajanSocialButton('Unfollow', () => { menu.close(); return change(); }));
            options.lastChild.className = 'danger';
            menu.append(options);
        };
        row.append(rajanSocialButton('Message', () => {
            document.querySelectorAll('dialog').forEach(other => other.close());
            return openChatWithUser(uid, name);
        }));
        view.append(row);
        rajanSharedFollowers(uid).then(async ids => {
            if (!ids.length) return;
            const names = await Promise.all(ids.slice(0, 2).map(id => handleFor(id).catch(() => '')));
            const faces = element('span', null, 'faces');
            ids.slice(0, 3).forEach((id, i) => faces.append(rajanAvatar(names[i] || 'U', id)));
            const text = element('span', 'Followed by ');
            names.forEach((other, i) => {
                if (i) text.append(ids.length > 2 ? ', ' : ' and ');
                text.append(rajanName(ids[i], other || 'unknown'));
            });
            if (ids.length > 2) text.append(' and ', element('strong', ids.length === 3 ? '1 other' : ids.length - 2 + ' others'));
            shared.append(faces, text);
            shared.hidden = false;
        }).catch(error => console.warn('Shared followers:', error));
    }

    // The note and the story. The rules refuse both once they have expired.
    const story = ['stories', ...(own ? ['closeStories'] : [])].map(kind => db.collection(kind).doc(uid).get().catch(() => null));
    Promise.all(story).then(docs => {
        const doc = docs.find(found => found?.exists && found.data().createdAt?.toMillis() + storyDay > Date.now());
        if (!doc) return;
        ring.story = doc.ref;
        ring.disabled = false;
        ring.classList.remove('none');
        ring.dataset.newest = doc.data().itemId || '';
        ring.classList.toggle('seen', rajanStorySeen().includes(doc.data().itemId));
    });
    db.collection('notes').doc(uid).get().then(doc => {
        const data = doc.data();
        if (!data || rajanTimeValue(data.createdAt) + storyDay <= Date.now()) return;
        const bubble = rajanSocialButton('', () => viewRajanNote(doc, ring.story && {ref: ring.story}));
        bubble.className = 'bubble filled';
        bubble.append(element('span', data.text));
        photo.prepend(bubble);
    }).catch(() => {});

    const highlights = element('div', null, 'stories highlights');
    highlights.hidden = true;
    view.append(highlights);
    rajanHighlightItems(uid).then(sets => { highlights.append(...sets); highlights.hidden = !sets.length; }).catch(() => {});

    // Four tabs over one grid.
    const tabs = element('div', null, 'profile-tabs');
    const grid = element('div', null, 'profile-grid');
    grid.setAttribute('aria-live', 'polite');
    view.append(tabs, grid);
    const lists = {};
    const find = kind => kind === 'reels' ? rajanProfileShorts(uid) : rajanOwnItems(kind, uid);
    const ask = kind => lists[kind] = find(kind).catch(error => { delete lists[kind]; throw error; });
    // The list of the last visit is used at once. When something was added or deleted since, the tab is drawn again.
    const listOf = async (kind, again) => {
        if (lists[kind]) return lists[kind];
        const saved = await readRajanCopy(auth.currentUser.uid, 'items-' + (kind === 'reels' ? 'shorts' : kind) + '-' + uid);
        if (lists[kind] || !saved) return lists[kind] || ask(kind);
        lists[kind] = Promise.resolve(saved);
        const ids = list => list.map(({id}) => id).join();
        find(kind).then(list => {
            lists[kind] = Promise.resolve(list);
            if (ids(list) !== ids(saved)) again();
        }).catch(error => { delete lists[kind]; console.warn('Profile list:', error); });
        return saved;
    };
    let turn = 0;
    function open(kind, emptyIcon, emptyText) {
        const mine = ++turn;
        const more = rajanSocialButton('Show more', load);
        more.className = 'profile-more';
        grid.replaceChildren(more);
        let shown = 0, cursor;
        async function load() {
            more.disabled = true;
            more.hidden = false;
            more.textContent = 'Loading…';
            let spaces = [];
            try {
                let tiles, left;
                if (kind === 'tagged') {
                    // Tags are saved as text and cannot be queried, so the newest shorts are searched page by page.
                    let query = db.collection('reels').orderBy('createdAt', 'desc').limit(51);
                    if (cursor) query = query.startAfter(cursor);
                    const page = (await query.get({source: 'server'})).docs;
                    left = page.length > 50;
                    cursor = page[49];
                    tiles = page.slice(0, 50).filter(doc => rajanTagsMember(doc.data().taggedPeople, name.toLowerCase()))
                        .map(doc => rajanMediaTile('reels', doc));
                } else {
                    const list = await listOf(kind, () => { if (mine === turn && here()) void open(kind, emptyIcon, emptyText); });
                    const items = kind === 'posts' ? rajanPinsFirst(list, await look) : list;
                    if (kind === 'posts') posts.textContent = String(items.length);
                    if (mine !== turn) return;
                    const page = items.slice(shown, shown + 12);
                    left = items.length > shown + 12;
                    if (kind === 'posts') {
                        // Each photo appears as soon as it is here. An empty tile keeps its place.
                        spaces = page.map(() => element('div', null, 'profile-grid-item'));
                        more.before(...spaces);
                        await Promise.all(page.map(async ({id, doc}, i) => {
                            const draw = found => {
                                const tile = found?.exists && rajanMediaTile('posts', found);
                                if (tile) { spaces[i].replaceWith(tile); spaces[i] = tile; }
                                else spaces[i].remove();
                                if (!i && !shown && !named && found?.exists && found.data().displayName) fullName.textContent = rajanPlainName(found.data().displayName) || name;
                            };
                            if (doc) draw(doc); else await rajanGridPhoto(id, draw);
                        }));
                        tiles = [];
                    } else {
                        const docs = await rajanItemDocs(kind, page);
                        tiles = kind === 'reposts' ? await rajanRepostTiles(docs) : docs.map(doc => rajanMediaTile('reels', doc));
                    }
                }
                if (mine !== turn) return;
                more.before(...tiles.filter(Boolean));
                shown += 12;
                more.hidden = !left;
                more.textContent = kind === 'tagged' ? 'Check older shorts' : 'Show more';
                if (left || grid.children.length > 1) return;
                const empty = element('div', null, 'profile-none');
                empty.innerHTML = '<span>' + rajanIcon(emptyIcon) + '</span>';
                empty.append(element('strong', emptyText));
                grid.prepend(empty);
            } catch (error) {
                console.warn('Profile tab:', error);
                spaces.forEach(tile => tile.remove());
                more.textContent = 'Could not load. Retry';
            } finally { more.disabled = false; }
        }
        return load();
    }
    const tab = (label, name, ...rest) => {
        const button = element('button');
        button.type = 'button';
        button.innerHTML = rajanIcon(name);
        button.setAttribute('aria-label', label);
        button.onclick = () => {
            for (const other of tabs.children) {
                other.classList.toggle('active', other === button);
                other.setAttribute('aria-pressed', String(other === button));
            }
            return open(...rest);
        };
        tabs.append(button);
        return button;
    };
    const first = tab('Photos', 'grid', 'posts', 'camera', 'No posts yet');
    tab('Shorts', 'reels', 'reels', 'reels', 'No shorts yet');
    tab('Reposts', 'repost', 'reposts', 'repost', 'No reposts yet');
    tab('Tagged shorts', 'tagged', 'tagged', 'tagged', 'No tagged shorts yet');
    await first.onclick();
}
