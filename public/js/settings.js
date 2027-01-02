// The settings screen behind the sliders button on the profile.
// Choices live in the member's private users/{uid}.settings map, so they follow the account.
// They only change what this member sees. Anything that must stop other members needs Firestore rules.

Object.assign(RAJAN_ICONS, {
    account: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="9.5" r="3.3"/><path d="M5.5 19c.8-3 3-4.3 6.5-4.300s5.7 1.3 6.5 4.3"/>',
    activity: '<rect x="2.5" y="2.5" width="19" height="19" rx="5"/><path d="M2.5 13H6l3-5 4 8 3-7 1.5 4h4"/>',
    bellOff: '<path d="M8 4a6.5 6.5 0 0 1 10.5 5c0 2 .6 3.3 1.3 4.500M5.5 8.500c0 4.5-2.5 6-2.5 8.5 0 .8.6 1.2 1.3 1.200H18M9 18.500a3 3 0 0 0 6 0M2.5 2.500l19 19"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l-2.5 3.5"/>',
    lock: '<rect x="4" y="9.5" width="16" height="12" rx="3"/><path d="M8 9.500V6.500a4 4 0 0 1 8 0v3"/>',
    words: '<path d="m2 18 4.5-12L11 18M3.5 14h6M21.5 10.500V18"/><circle cx="17.5" cy="14.3" r="3.7"/>',
    access: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="7" r=".8"/><path d="M7 10.3 12 11l5-.7M12 11v3.200L9.8 18.500M12 14.200l2.2 4.3"/>',
    signal: '<path d="M3 20.500v.01M7.5 20.500v-3M12 20.500V13M16.5 20.500v-12M21 20.500v-17"/>',
    help: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4.2"/><path d="m5 5 4 4M15 15l4 4M19 5l-4 4M9 15l-4 4"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18.500h2"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7.200v.01"/>',
    block: '<circle cx="12" cy="12" r="9.5"/><path d="m5.500 5.500 13 13"/>',
    flag: '<path d="M5 21.500V4c4-2.500 8 2 14 0v10.500c-6 2-10-2.500-14 0"/>',
    promote: '<path d="M3 10v4.500h4L17 20V4.500L7 10H3ZM7 14.500 8.500 21H11l-1-5M20.500 10v4.500"/>',
    next: '<path d="m9 5 7 7-7 7"/>'
});

const RAJAN_VERSION = 'v86';

function rajanSettings() {
    return (rajanMe?.uid === auth.currentUser?.uid && rajanMe?.data.settings) || {};
}

let refreshRajanSettings = () => {};
let rajanSettingsSaving = Promise.resolve();
// Writes only the given keys, one change after the other. A change that adds to a list or takes something out of it
// is a function of the settings, so that two quick ones both count.
function saveRajanSettings(change) {
    const user = rajanSocialUser();
    const saving = rajanSettingsSaving.then(() => writeRajanSettings(user, change));
    rajanSettingsSaving = saving.catch(() => {});
    return saving;
}
async function writeRajanSettings(user, change) {
    if (auth.currentUser?.uid !== user.uid) return;
    if (typeof change === 'function') change = change(rajanSettings());
    await db.collection('users').doc(user.uid).set({settings: change},
        {mergeFields: Object.keys(change).map(key => 'settings.' + key)});
    await loadRajanMe();
    if (rajanMe?.uid === user.uid) rajanMe.data.settings = {...rajanMe.data.settings, ...change};
    applyRajanSettings();
}

// ================= WHAT THE MEMBER SEES =================

// Content is marked once with its author and text, then shown or hidden whenever a choice changes.
function markRajanContent(node, uid, text) {
    node.dataset.owner = uid || '';
    node.dataset.words = text || '';
    hideRajanContent(node);
    return node;
}
function hideRajanContent(node) {
    const {muted = {}, hiddenWords = []} = rajanSettings();
    const {owner, words} = node.dataset;
    const text = words.toLowerCase();
    node.hidden = 'unwanted' in node.dataset || owner !== auth.currentUser?.uid &&
        (owner in muted || rajanBlocked(owner) || hiddenWords.some(word => text.includes(word)));
}
function applyRajanSettings() {
    const settings = rajanSettings();
    document.documentElement.dataset.text = settings.textSize || '';
    document.documentElement.classList.toggle('hide-counts', !!settings.hideCounts);
    document.querySelectorAll('[data-owner]').forEach(hideRajanContent);
    paintRajanPremium();
    paintRajanDaily();
    refreshRajanSettings();
    // Not after a failed read: saving asks for the profile again, so without a connection this would never end.
    if (rajanFeed?.ready && !rajanMe?.failed) keepRajanStart(rajanFeed, 1000);
}
function rajanNotifies(label) {
    return !(rajanSettings().notifyOff || []).includes(label.split(' ')[0]);
}

function rajanIsMuted(uid) {
    return uid in (rajanSettings().muted || {});
}
async function toggleRajanMute(uid, name) {
    await loadRajanMe(true);
    // Without the current list a save would drop the other muted members.
    if (!rajanMe || rajanMe.failed) throw new Error('Check your connection and try again.');
    const mute = !rajanIsMuted(uid);
    await saveRajanSettings(settings => {
        const muted = {...settings.muted};
        if (mute) muted[uid] = name;
        else delete muted[uid];
        return {muted};
    });
}

// ================= TIME SPENT =================
// Counted on this device only, while the app is on screen.

const rajanDay = (daysAgo = 0) => {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    // Written out by hand: the first toLocaleDateString() stops a slow phone for a moment.
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
};
function rajanTime() {
    try { return JSON.parse(localStorage.getItem('rajan_time:' + auth.currentUser.uid)) || {}; }
    catch { return {}; }
}
function saveRajanTime(change) {
    const time = {...rajanTime(), ...change};
    try { localStorage.setItem('rajan_time:' + auth.currentUser.uid, JSON.stringify(time)); } catch {}
}
function rajanMinutes(seconds) {
    const minutes = Math.floor((seconds || 0) / 60);
    return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min';
}
function countRajanTime(seconds) {
    if (!auth.currentUser || document.hidden) return;
    const today = rajanDay();
    const {days = {}, limit, reminded} = rajanTime();
    const week = Array.from({length: 7}, (_, i) => rajanDay(i));
    const kept = Object.fromEntries(Object.entries(days).filter(([day]) => week.includes(day)));
    kept[today] = (kept[today] || 0) + seconds;
    const due = limit && kept[today] >= limit * 60 && reminded !== today;
    saveRajanTime({days: kept, ...(due && {reminded: today})});
    if (due) panel('Time for a break').append(
        element('p', 'You have spent ' + rajanMinutes(kept[today]) + ' on Social today.'));
}
setInterval(() => countRajanTime(10), 10000);

// ================= PANELS =================

function rajanSwitch(label, hint, on, change) {
    const row = element('label', null, 'set-switch');
    const text = element('span');
    text.append(element('strong', label));
    if (hint) text.append(element('small', hint));
    const input = element('input');
    input.type = 'checkbox';
    input.setAttribute('role', 'switch');
    input.checked = on;
    input.onchange = async () => {
        input.disabled = true;
        try { await change(input.checked); }
        catch (error) { input.checked = !input.checked; alert('Not saved: ' + (error.message || error)); }
        finally { input.disabled = false; }
    };
    row.append(text, input);
    return row;
}

function rajanChoices(name, choices, current, change) {
    const group = element('div');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', name);
    for (const [value, label] of choices) {
        const row = element('label', null, 'set-switch');
        const input = element('input');
        input.type = 'radio';
        input.name = name;
        input.checked = value === current;
        input.onchange = async () => {
            try { await change(value); current = value; }
            catch (error) {
                group.querySelectorAll('input').forEach((node, i) => { node.checked = choices[i][0] === current; });
                alert('Not saved: ' + (error.message || error));
            }
        };
        row.append(element('strong', label), input);
        group.append(row);
    }
    return group;
}

function rajanFacts(rows) {
    const list = element('dl', null, 'set-facts');
    for (const [name, value] of rows) list.append(element('dt', name), element('dd', value));
    return list;
}

function accountPanel() {
    const user = auth.currentUser;
    const data = rajanMe?.data || {};
    const view = panel('Account');
    view.append(rajanFacts([
        ['Name', data.displayName || '—'],
        ['Username', data.username ? '@' + data.username : 'Not set'],
        ['Email', user.email + (user.emailVerified ? ' (verified)' : ' (not verified)')],
        ['Joined', new Date(user.metadata.creationTime).toLocaleDateString()]
    ]));
    view.append(rajanSocialButton('Edit profile', async () => {
        view.close();
        await showProfile(() => openRajanProfileEditor('rajanEditDisplayName'));
    }), rajanSocialButton(data.username ? 'Change username' : 'Choose a username', () => { view.close(); return changeUsernamePanel(); }),
        rajanSocialButton('Logged-in devices', () => { view.close(); return devicesPanel(); }),
        rajanSocialButton('Change password', sendRajanPasswordLink));
    const leave = rajanSocialButton('Delete account', () => { view.close(); return deleteAccountPanel(); });
    leave.classList.add('danger');
    view.append(leave);
}

async function sendRajanPasswordLink() {
    const {email} = auth.currentUser;
    if (!confirm('Send a password reset link to ' + email + '?')) return;
    await auth.sendPasswordResetEmail(email);
    alert('Reset link sent. Check your inbox and spam folder.');
}

async function yourActivityPanel() {
    const uid = rajanSocialUser().uid;
    const view = panel('Your activity');
    const note = element('p', null, 'muted note-hint');
    const tabs = element('div', null, 'set-tabs');
    const grid = element('div', null, 'profile-grid');
    // Tiles that can be picked and deleted together, with how to delete each one.
    let removers = new Map();
    const picked = new Set();
    const mine = kind => async () => {
        const docs = await rajanItemDocs(kind, (await rajanOwnItems(kind, uid)).slice(0, 48));
        if (kind === 'reposts') return rajanRepostTiles(docs);
        const found = new Map();
        const tiles = docs.map(doc => {
            const tile = rajanMediaTile(kind, doc);
            if (tile) found.set(tile, () => kind === 'posts' ? doc.ref.delete().then(() => forgetRajanPhoto(doc.id)) : removeRajanReel(rajanSocialUser(), doc.id));
            return tile;
        });
        tiles.removers = found;
        return tiles;
    };
    let selecting = false;
    const select = rajanSocialButton('Select', () => setSelecting(!selecting));
    const remove = rajanSocialButton('Delete', async () => {
        if (!confirm('Delete ' + picked.size + (picked.size === 1 ? ' item?' : ' items?') + ' This cannot be undone.')) return;
        const tiles = [...picked];
        const done = await Promise.allSettled(tiles.map(tile => removers.get(tile)()));
        done.forEach((result, i) => { if (result.status === 'fulfilled') { removers.delete(tiles[i]); tiles[i].remove(); } });
        const failed = done.filter(result => result.status === 'rejected').length;
        setSelecting(false);
        if (!grid.children.length) grid.append(element('p', 'Nothing here yet.', 'empty'));
        if (failed) alert(failed + ' could not be deleted. Check your connection and try again.');
    });
    remove.classList.add('danger');
    const paintPicked = () => {
        for (const tile of removers.keys()) {
            tile.classList.toggle('picked', picked.has(tile));
            if (selecting) tile.setAttribute('aria-pressed', String(picked.has(tile)));
            else tile.removeAttribute('aria-pressed');
        }
        select.hidden = !removers.size;
        select.textContent = selecting ? 'Cancel' : 'Select';
        remove.hidden = !picked.size;
        remove.textContent = 'Delete ' + picked.size;
    };
    function setSelecting(on) { selecting = on; picked.clear(); paintPicked(); }
    grid.addEventListener('click', event => {
        const tile = event.target.closest('.profile-grid-item');
        if (!selecting || !removers.has(tile)) return;
        // Picking replaces opening while the member selects.
        event.stopPropagation();
        event.preventDefault();
        if (!picked.delete(tile)) picked.add(tile);
        paintPicked();
    }, true);
    const pickBar = element('div', null, 'pick-bar');
    pickBar.append(select, remove);
    // Likes are stored under each post, so only the newest posts can be checked.
    const liked = async () => {
        const lists = await Promise.all(['posts', 'reels'].map(async kind => {
            const newest = kind === 'posts' ? await rajanDocs(kind, {order: 'createdAt', limit: 30})
                : (await db.collection(kind).orderBy('createdAt', 'desc').limit(30).get()).docs;
            return Promise.all(newest.map(async doc =>
                (await doc.ref.collection('likes').doc(uid).get()).exists && rajanMediaTile(kind, doc)));
        }));
        return lists.flat();
    };
    let version = 0;
    const kinds = [
        ['Likes', liked, 'Your likes on the newest 30 photos and 30 shorts.'],
        ['Photos', mine('posts'), 'Photos you shared.'],
        ['Shorts', mine('reels'), 'Shorts you shared.'],
        ['Reposts', mine('reposts'), 'Posts you reposted.']
    ];
    for (const [label, load, hint] of kinds) {
        const tab = element('button', label);
        tab.type = 'button';
        tab.onclick = async () => {
            const current = ++version;
            tabs.querySelectorAll('button').forEach(node => node.setAttribute('aria-pressed', String(node === tab)));
            note.textContent = hint;
            grid.replaceChildren(element('p', 'Loading...', 'empty'));
            removers = new Map();
            setSelecting(false);
            let tiles, found;
            try { const loaded = await load(); found = loaded.removers; tiles = loaded.filter(Boolean); }
            catch { tiles = [element('p', 'Could not load. Tap ' + label + ' to try again.', 'empty')]; }
            if (current !== version) return;
            removers = found || new Map();
            paintPicked();
            grid.replaceChildren(...(tiles.length ? tiles : [element('p', 'Nothing here yet.', 'empty')]));
        };
        tabs.append(tab);
    }
    view.append(tabs, note, pickBar, grid);
    await tabs.firstChild.onclick();
}

function notificationsPanel() {
    const view = panel('Notifications');
    view.append(element('p', 'Choose what appears in your notifications list in the app.', 'muted note-hint'));
    for (const [key, label] of [['liked', 'Likes'], ['commented', 'Comments'], ['followed', 'New followers'], ['reposted', 'Reposts']]) {
        view.append(rajanSwitch(label, '', !(rajanSettings().notifyOff || []).includes(key), on => {
            return saveRajanSettings(({notifyOff = []}) => {
                const off = notifyOff.filter(item => item !== key);
                return {notifyOff: on ? off : [...off, key]};
            });
        }));
    }
    view.append(rajanSocialButton('Open notifications', () => { view.close(); return activityInbox(); }));
}

function timePanel() {
    const view = panel('Time management');
    const {days = {}, limit = 0} = rajanTime();
    view.append(element('p', 'Time on this device while the app was open on screen.', 'muted note-hint'),
        rajanFacts(Array.from({length: 7}, (_, i) => {
            const date = new Date();
            date.setDate(date.getDate() - i);
            return [i ? date.toLocaleDateString('en', {weekday: 'long'}) : 'Today', rajanMinutes(days[rajanDay(i)])];
        })),
        element('h3', 'Daily reminder'),
        rajanChoices('Daily reminder', [[0, 'Off'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours']], limit,
            value => { saveRajanTime({limit: value, reminded: ''}); refreshRajanSettings(); }));
}

function privacyPanel() {
    const view = panel('Account privacy');
    view.append(rajanPrivacyChoices());
    view.append(element('p', 'All accounts on Social are public to signed-in members. A private account is not available yet.', 'note-hint'),
        rajanFacts([
            ['Photos and shorts', 'All signed-in members'],
            ['Likes, comments, follows, reposts', 'All verified members'],
            ['Story and note', 'All verified members, for 24 hours'],
            ['Close Friends story', 'Only the people on your list, for 24 hours'],
            ['Story viewers', 'Only the person who posted the story'],
            ['Old stories', 'Only you, unless you add them to a highlight'],
            ['Messages', 'Only you and the other person'],
            ['A block', 'You, and the app of the account you blocked'],
            ['A report you send', 'Only the people who run Social'],
            ['A request for the verified badge', 'Only the people who run Social'],
            ['A verified badge and its name', 'All verified members'],
            ['Story music search', 'Your search words go to Wikimedia Commons'],
            ['Your last searches', 'Only you, on this phone'],
            ['Name, bio, links and interests', 'All verified members, after you tap Save in Edit profile'],
            ['Email', 'Only you'],
            ['Daily challenges and streak', 'Only you'],
            ['Messaging, comment and Seen choices', 'Verified members you have not blocked'],
            ['Saved items and these settings', 'Only you']
        ]));
    if (rajanPremium.on) view.append(rajanVisitSwitch());
}

function hiddenWordsPanel() {
    const view = panel('Hidden Words');
    const input = element('textarea');
    input.rows = 4;
    input.maxLength = 1000;
    input.placeholder = 'spoiler, cricket score';
    input.setAttribute('aria-label', 'Hidden words, separated by commas');
    input.value = (rajanSettings().hiddenWords || []).join(', ');
    const save = rajanSocialButton('Save', async () => {
        const words = input.value.toLowerCase().split(/[,\n]/).map(word => word.trim()).filter(Boolean);
        await saveRajanSettings({hiddenWords: [...new Set(words)].slice(0, 100)});
        view.close();
    });
    save.className = 'primary';
    view.append(element('p', 'Posts, shorts and comments with these words are hidden from you. Other members still see them. Separate words with commas.', 'muted note-hint'), input, save);
}

function invitePanel() {
    const view = panel('Follow and invite friends');
    view.append(rajanSocialButton('Find people', () => {
        view.close();
        showSearch();
        document.getElementById('searchInput').focus();
    }), rajanSocialButton('Invite friends', shareRajanInvite));
}

function mutedPanel() {
    const view = panel('Muted');
    const list = element('div');
    const draw = () => {
        const muted = Object.entries(rajanSettings().muted || {});
        list.replaceChildren(...muted.map(([uid, name]) => {
            const row = element('div', null, 'rs-row');
            const person = rajanSocialButton('', () => publicCard(uid));
            person.className = 'person';
            person.append(rajanAvatar(name, uid), rajanName(uid, name, '@'));
            row.append(person, rajanSocialButton('Unmute', async () => { await toggleRajanMute(uid, name); draw(); }));
            return row;
        }));
        if (!muted.length) list.append(element('p', 'No muted accounts.', 'empty'));
    };
    draw();
    view.append(element('p', "You don't see posts, shorts, stories or notes from muted accounts. They are not told. To mute someone, open their profile or the menu on their post.", 'muted note-hint'), list);
}

function countsPanel() {
    panel('Like and share counts').append(rajanSwitch('Hide like and repost counts',
        'You will not see totals on photos and shorts. Other members still do.',
        !!rajanSettings().hideCounts, hideCounts => saveRajanSettings({hideCounts})));
}

function accessibilityPanel() {
    panel('Accessibility').append(element('h3', 'Text size'), rajanChoices('Text size',
        [['', 'Normal'], ['large', 'Large'], ['larger', 'Larger']], rajanSettings().textSize || '',
        textSize => saveRajanSettings({textSize})));
}

function dataPanel() {
    panel('Data usage and media quality').append(rajanSwitch('Data saver',
        'Shorts do not load or play until you tap them.',
        !!rajanSettings().dataSaver, dataSaver => saveRajanSettings({dataSaver})), rajanKeptBox());
}

function helpPanel() {
    const view = panel('Help');
    for (const [question, answer] of [
        ['How do I change my username?', 'Open Account and tap Change username. Your photos, chats and followers stay. Your old username becomes free for others.'],
        ['I forgot my password', 'Open Account and tap Change password. If you are logged out, type your email on the login page and tap Forgot password.'],
        ['My short does not upload', 'Use an MP4 or WebM video of up to 50 MiB, and a verified email address.'],
        ['How do I delete a photo or short?', 'Tap the three dots on your own photo or short, then Delete.'],
        ['How do I delete my account?', 'Open Account and tap Delete account. You need your password.'],
        ['How do I stop seeing someone?', 'Open their profile and tap Mute. You can undo this under Muted.'],
        ['How do I stop someone from reaching me?', 'Open their profile and tap Block. They cannot follow you, message you, comment on your posts or open your stories. You can undo this under Blocked.'],
        ['How do I delete a message I sent?', 'Open the chat and tap your message, then Delete for everyone.'],
        ['Who can message me or comment?', 'You decide in Account privacy. There you can also turn off Seen.'],
        ['How do I get a copy of my data?', 'Open Your data in Settings and tap Make my copy.'],
        ['How do I report something?', 'Tap the three dots on the post, story, comment or chat, or open the profile, then tap Report.'],
        ['Someone pretends to be me. What can I do?', 'Open their profile, tap the three dots and choose Report fake account. A moderator compares the two accounts and can put a warning on the fake one.'],
        ['How do I get the verified badge?', 'Open Settings > Verification. You need a public page of yours that shows your Social username. It is free, and we never ask for an ID card.'],
        ['How do I promote a post?', 'Tap the three dots on your own photo or Short and choose Promote. A moderator looks at the request first. Promoted posts carry the label Promoted, and ads for a company the label Sponsored.'],
        ['How do I translate something?', 'Tap Translate under a caption, comment or message in another language. To translate a whole chat by itself, open the menu at the top of the chat. Your language is under Settings > Translation. Your phone translates by itself and sends the text to nobody. Hindi in English letters cannot be translated.'],
        ['What is a streak?', 'It counts the days on which you finished at least one daily challenge. You can miss one day a week and keep it. Nobody else sees it. Turn it off under Settings > Daily challenges.'],
        ['How does Social choose what I see first?', 'Home and Shorts put posts you may like, popular posts and posts by new creators first. Settings > Your feed shows what was learned and lets you switch to Latest first.'],
        ['How do I get the newest version?', 'It opens by itself when you come back to Social. Settings > App update shows your version and lets you turn this off.'],
        ['Can I use more than one account?', 'Yes. Tap your username at the top of your profile, then Add account. Tap another account there to switch to it. Log out ends only the account you are in.'],
        ['Where are messages from people I do not follow?', 'They wait under Requests in Chats until you accept or delete them.']
    ]) {
        const item = element('details', null, 'set-help');
        item.append(element('summary', question), element('p', answer));
        view.append(item);
    }
    view.append(rajanSocialButton('Show the tour', () => { view.close(); showHome(); startRajanTour(true); }));
}

function aboutPanel() {
    panel('About').append(rajanFacts([['App', 'Social'], ['Version', RAJAN_VERSION], ['Website', RAJAN_SITE]]));
}

// ================= SCREEN =================

async function showSettings() {
    stopRajanReelsListener();
    stopRajanChatListeners();
    if (!auth.currentUser) return;
    rajanAt('settings', showProfile);
    document.body.className = 'home-page settings-page';
    document.body.innerHTML = `
      <header class="top-bar chat-top">
        <button type="button" aria-label="Back" onclick="showProfile()">${rajanIcon('back')}</button>
        <h1>${globalThis.rajanDiscover?.nav('Settings') || 'Settings'}</h1>
      </header>
      <label class="search-pill">${rajanIcon('search')}
        <input id="settingsSearch" type="search" aria-label="Search settings" placeholder="Search" autocomplete="off">
      </label>
      <main id="settingsList"></main>
    `;
    window.scrollTo(0, 0);
    const list = document.getElementById('settingsList');
    const count = value => String(value || 0);
    // [icon, label, action, value, extra search words, second line]
    const sections = [
        ...(globalThis.rajanDiscover?.settings() || []),
        ...(globalThis.rajanStudio?.settings() || []),
        ['Your account', [
            ['account', 'Account', accountPanel, null, 'email change username joined delete account remove close', 'Password, security, personal details'],
            ...(rajanPremium.on ? [['premium', 'Premium', premiumPanel, () => rajanIsPremium() ? 'On' : '', 'membership subscription paid crown badge colour ads']] : []),
            ['info', 'Your data', yourDataPanel, null, 'download copy export delete privacy'],
            ...(rajanMarks.on ? [['verified', 'Verification', verificationPanel, () => rajanVerified(auth.currentUser?.uid) ? 'Verified' : '', 'verified creator business badge tick']] : []),
            ...(rajanPremium.on && rajanInvites.on ? [['addPerson', 'Invite & Earn', inviteEarnPanel, null, 'friends refer referral reward free premium', 'Free Premium days for friends who join']] : []),
            ['phone', 'Logged-in devices', devicesPanel, null, 'security login sessions log out phone']
        ]],
        ['How you use Social', [
            ['bookmark', 'Saved', savedPanel],
            ...(rajanPromos.on ? [['promote', 'Promotions', promotionsPanel, null, 'sponsored promoted creator boost ad company']] : []),
            ['flame', 'Daily challenges', dailyPanel, () => rajanDaily().off ? 'Off' : rajanDaily().streak ? rajanStreakText(rajanDaily().streak) : '', 'streak challenge streaks'],
            ['activity', 'Your activity', yourActivityPanel, null, 'likes photos shorts clips reels reposts'],
            ['bell', 'Notifications', notificationsPanel, null, 'likes comments followers'],
            ['clock', 'Time management', timePanel, () => rajanMinutes((rajanTime().days || {})[rajanDay()]), 'reminder daily limit']
        ]],
        ['Who can see your content', [
            ['lock', 'Account privacy', privacyPanel, () => 'Public', 'private who can message comment seen read receipts'],
            ['star', 'Close Friends', closeFriendsPanel, null, 'story list'],
            ...(rajanSafety.on ? [['block', 'Blocked', blockedPanel, () => count(rajanSafety.mine.size), 'unblock']] : [])
        ]],
        ['How others can interact with you', [
            ['send', 'Message requests', () => { showMessages(); document.getElementById('requestsButton').click(); }],
            ['tagged', 'Tags and mentions', () => showProfile(() =>
                switchRajanProfileTab('tagged', document.querySelector('[aria-label="Tagged shorts"]')))],
            ...(rajanGroups.on ? [['groups', 'Groups', showGroups, () => String(rajanGroups.mine.size), 'community communities join people world']] : []),
            ['words', 'Hidden Words', hiddenWordsPanel, () => count(rajanSettings().hiddenWords?.length), 'comments filter'],
            ['addPerson', 'Follow and invite friends', invitePanel, null, 'share']
        ]],
        ['What you see', [
            ['grid', 'Your feed', feedPanel, () => rajanFeedIsLatest() ? 'Latest first' : 'For you', 'order algorithm interests popular viral trending new creator recommended'],
            ['bellOff', 'Muted', mutedPanel, () => count(Object.keys(rajanSettings().muted || {}).length)],
            ...(canRajanTranslate() ? [['words', 'Translation', translationPanel, () => rajanTranslateChoices().off ? 'Off' : rajanLanguageName(rajanMyLanguage()), 'language translate hindi english']] : []),
            ['like', 'Like and share counts', countsPanel, () => rajanSettings().hideCounts ? 'Hidden' : 'Shown', 'repost hide']
        ]],
        ['Your app and media', [
            ...(rajanUpdates || rajanUpdateReady ? [['update', 'App update', rajanUpdatePanel, () => rajanUpdateReady ? 'New version' : RAJAN_VERSION, 'version new refresh auto automatic']] : []),
            ...(canInstallRajan() ? [['install', 'Install app', installRajanApp, null, 'download phone home screen']] : []),
            ['access', 'Accessibility', accessibilityPanel, null, 'text size font'],
            ['signal', 'Data usage and media quality', dataPanel, null, 'data saver autoplay']
        ]],
        ['More info and support', [
            ...(rajanSafety.moderator ? [['flag', 'Reports', reportsPanel, () => rajanCountLabel(rajanSafety.reports), 'moderator', 'Only moderators see this']] : []),
            ...(rajanSafety.moderator && rajanMarks.on ? [['verified', 'Verification requests', verifyRequestsPanel, () => rajanVerifyWaiting ? String(rajanVerifyWaiting) : '', 'moderator verified badge fake', 'Only moderators see this']] : []),
            ...(rajanSafety.moderator && rajanPromos.on ? [['promote', 'Promotion requests', promoRequestsPanel, () => rajanCountLabel(rajanPromos.waiting || 0), 'moderator sponsored promoted ads', 'Only moderators see this']] : []),
            ...(rajanSafety.moderator && rajanPremium.on ? [['premium', 'Premium members', premiumMembersPanel, () => rajanPayments ? String(rajanPayments) : '', 'moderator give', 'Only moderators see this']] : []),
            ...(rajanSafety.moderator && rajanPremium.on && rajanInvites.on ? [['addPerson', 'Invite rewards', inviteRewardsPanel, () => rajanCountLabel(rajanInvites.waiting), 'moderator friends give premium', 'Only moderators see this']] : []),
            ...(rajanSafety.moderator && rajanPremium.on ? [['help', 'Support questions', ticketsPanel, () => rajanTickets ? String(rajanTickets) : '', 'moderator premium tickets', 'Only moderators see this']] : []),
            ['help', 'Help', helpPanel],
            ...(window.SocialAndroid?.adChoices?.() ? [['lock', 'Ad privacy choices', () => window.SocialAndroid.openAdChoices(), null, 'ads consent google']] : []),
            ['lock', 'Privacy Policy', () => { window.location.href = 'privacy.html'; }, null, 'data contact complaint delete account'],
            ['info', 'Terms of Use', () => { window.location.href = 'terms.html'; }, null, 'rules not allowed age'],
            ['flag', 'Child safety', () => { window.location.href = 'child-safety.html'; }, null, 'abuse report children'],
            ['info', 'About', aboutPanel, null, 'version']
        ]],
        ['Login', [
            ['addPerson', 'Add or switch account', () => panel('Accounts').append(rajanAccountList()), () => String(rajanAccounts().length), 'multiple accounts login change'],
            [null, 'Log out', logoutRajan]
        ]]
    ];
    const values = [];
    for (const [title, rows] of sections) {
        const section = element('section', null, 'set-section');
        section.append(element('h2', title));
        for (const [icon, label, action, value, words, hint] of rows) {
            const row = rajanSocialButton('', action);
            row.className = 'set-row' + (icon ? '' : ' danger');
            row.dataset.find = [title, label, words, hint].join(' ').toLowerCase();
            if (icon) row.innerHTML = rajanIcon(icon);
            const text = element('span', label, 'set-text');
            if (hint) text.append(element('small', hint));
            row.append(text);
            if (value) {
                const node = element('span', null, 'set-value');
                values.push(() => { node.textContent = value(); });
                row.append(node);
            }
            if (icon) row.insertAdjacentHTML('beforeend', rajanIcon('next'));
            section.append(row);
        }
        list.append(section);
    }
    const none = element('p', 'No settings found.', 'empty');
    none.hidden = true;
    list.append(none);
    document.getElementById('settingsSearch').oninput = event => {
        const q = event.target.value.trim().toLowerCase();
        list.querySelectorAll('.set-row').forEach(row => { row.hidden = !row.dataset.find.includes(q); });
        const shown = [...list.querySelectorAll('.set-section')].filter(section => {
            section.hidden = !section.querySelector('.set-row:not([hidden])');
            return !section.hidden;
        });
        none.hidden = !!shown.length;
    };
    refreshRajanSettings = () => { if (list.isConnected) values.forEach(update => update()); };
    refreshRajanSettings();
    if (rajanSafety.moderator && rajanPremium.on) {
        loadRajanPayments().catch(error => console.warn('Payments:', error));
        loadRajanTickets().catch(error => console.warn('Support:', error));
        if (rajanInvites.on) loadRajanInvites().catch(error => console.warn('Invite rewards:', error));
    }
    if (rajanSafety.moderator && rajanMarks.on) loadRajanVerifyRequests().catch(error => console.warn('Verification requests:', error));
    countRajanReports().catch(error => console.warn('Reports:', error));
    countRajanPromos().catch(error => console.warn('Promotions:', error));
    await loadRajanMe(true);
}
