// Live videos. The member's phone sends the picture and sound once, and LiveKit passes them on to everyone
// watching, so members never see each other's network address. Nothing is recorded.
// The Edge Function in supabase/functions/live decides who may go live or watch, and ends lives.
// Comments and hearts travel with the video and are not saved.

Object.assign(RAJAN_ICONS, {
    live: '<circle cx="12" cy="12" r="2.500"/><path d="M7.500 16.500a6.400 6.400 0 0 1 0-9M16.500 7.500a6.400 6.400 0 0 1 0 9M4.500 19.500a10.600 10.600 0 0 1 0-15M19.500 4.500a10.600 10.600 0 0 1 0 15"/>',
    flip: '<path d="M4 9.500A8.500 8.500 0 0 1 19.500 8M20 14.500A8.500 8.500 0 0 1 4.500 16M20 3.500V8h-4.500M4 20.500V16h4.500"/>',
    mic: '<rect x="9" y="2.500" width="6" height="11.500" rx="3"/><path d="M5 11.500a7 7 0 0 0 14 0M12 18.500v3"/>',
    micOff: '<path d="M9 9v2a3 3 0 0 0 5 2.200M15 10V5.500a3 3 0 0 0-5.800-1M5 11.500a7 7 0 0 0 11.500 5.300M19 11.500a7 7 0 0 1-.5 2.500M12 18.500v3M3.500 3.500l17 17"/>'
});

const RAJAN_LIVE_ERRORS = {
    login: 'Log in again first.',
    verify: 'Verify your email first.',
    username: 'Set up a username first.',
    paused: 'You cannot go live right now, because a live of yours was reported or stopped.',
    limit: 'You have gone live twice today. Try again tomorrow.',
    busy: 'Three members are live already. Try again in a few minutes.',
    full: 'The free live minutes of this month are used up.',
    again: 'You are going live on another phone.',
    ended: 'This live has ended.',
    closed: 'You cannot watch this live.'
};
// The player is large, so it is loaded with the first live. Its checksum is checked, because an
// older Android app takes it from the website.
const RAJAN_LIVE_PLAYER = 'js/livekit-2.26.3.js';
const RAJAN_LIVE_CHECK = 'sha384-mH7aliE3SUcGkr+xgeYZSmpHTQd9Ed9WGUcbfyViPNN9bVufFoL6xfBtuwJWgdDR';
// In the background the camera and microphone are off. After this long the live ends, or the viewer leaves.
const RAJAN_LIVE_AWAY = 60000;
const RAJAN_LIVE_EVERY = 120000;

let rajanLive = null;
let rajanLiveReady = null, rajanLivePlayer = null, rajanLiveCheckedAt = 0;
let rajanLives = {uid: null, at: 0, docs: []};

function rajanLiveIsReady() {
    if (!auth.currentUser?.uid || !auth.currentUser.emailVerified) return Promise.resolve(false);
    if (!rajanLiveReady || Date.now() - rajanLiveCheckedAt > 120000) {
        rajanLiveCheckedAt = Date.now();
        rajanLiveReady = (async () => {
            try {
                const response = await fetch(RAJAN_STORAGE_ORIGIN + '/functions/v1/live', {redirect: 'error', signal: AbortSignal.timeout(10000)});
                return response.ok && (await response.json()).ready === true;
            } catch { return false; }
        })();
    }
    return rajanLiveReady;
}

function rajanLiveRequest(body, token, keepalive) {
    return fetch(RAJAN_STORAGE_ORIGIN + '/functions/v1/live', {
        method: 'POST', redirect: 'error', keepalive: !!keepalive, signal: AbortSignal.timeout(30000),
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify(body)
    });
}
async function askRajanLive(body) {
    let answer;
    try { answer = await (await rajanLiveRequest(body, await rajanSocialUser().getIdToken())).json(); }
    catch (error) {
        console.warn('Live:', error);
        throw new Error('No answer. Check your connection and try again.');
    }
    if (answer.error) throw Object.assign(new Error(RAJAN_LIVE_ERRORS[answer.error] || 'Live video is not working right now. Try again later.'), {reason: answer.error});
    return answer;
}

function loadRajanLivePlayer() {
    const load = (src, check) => new Promise((resolve, reject) => {
        const script = element('script');
        script.src = src;
        if (check) { script.integrity = check; script.crossOrigin = 'anonymous'; }
        script.onload = () => resolve(window.LivekitClient);
        script.onerror = () => { script.remove(); reject(new Error('The video player did not load. Check your connection.')); };
        document.head.append(script);
    });
    rajanLivePlayer ||= load(RAJAN_LIVE_PLAYER)
        .catch(error => { if (!window.SocialAndroid) throw error; return load(RAJAN_SITE + RAJAN_LIVE_PLAYER, RAJAN_LIVE_CHECK); })
        .catch(error => { rajanLivePlayer = null; throw error; });
    return rajanLivePlayer;
}

// ================= WHO IS LIVE NOW =================

// Nobody hears about a live in another way, so Home asks again every two minutes while it is open.
async function renderRajanLives(fresh) {
    const list = document.getElementById('storiesList'), uid = auth.currentUser?.uid;
    if (!list) return;
    const ready = uid && await rajanLiveIsReady();
    if (!list.isConnected || uid !== auth.currentUser?.uid) return;
    if (!ready) {
        const button = document.getElementById('goLiveButton');
        if (button) button.hidden = true;
        list.querySelectorAll('.live-item').forEach(item => item.remove());
        rajanLives = {uid: null, at: Date.now(), docs: []};
        return;
    }
    if (rajanLives.uid !== uid) rajanLives = {uid, at: 0, docs: []};
    if (fresh || Date.now() - rajanLives.at > 20000) {
        const asked = rajanLives;
        asked.at = Date.now();
        try {
            asked.allowed = false;
            asked.docs = (await db.collection('lives').where('endsAt', '>', new Date()).orderBy('endsAt').limit(20).get({source: 'server'})).docs;
            await rajanSafety.ready;
            asked.allowed = true;
        } catch (error) {
            asked.docs = [];
            // Rules from before live videos refuse this.
            if (error.code !== 'permission-denied') console.warn('Lives:', error);
        }
        if (rajanLives !== asked) return;
    }
    if (!list.isConnected || uid !== auth.currentUser?.uid) return;
    const button = document.getElementById('goLiveButton');
    if (button) button.hidden = !rajanLives.allowed;
    list.querySelectorAll('.live-item').forEach(item => item.remove());
    const items = rajanLives.docs.filter(doc => doc.data().userId !== uid && doc.data().endsAt.toMillis() > Date.now() && !rajanBlocked(doc.data().userId)).map(doc => {
        const {userId, username, title} = doc.data();
        const item = rajanSocialButton('', () => watchRajanLive(doc.id));
        item.className = 'story live-item';
        item.setAttribute('aria-label', 'Live now: @' + username);
        const ring = element('span', null, 'story-ring');
        ring.append(rajanAvatar(username, userId), element('b', 'LIVE', 'live-mark'));
        item.append(ring, rajanName(userId, username, '@', 'small'));
        return markRajanContent(item, userId, title);
    });
    const first = list.querySelector('.my-story') || list.querySelector('#addStoryButton');
    first?.after(...items);
}
function forgetRajanLiveItem(id) {
    rajanLives.docs = rajanLives.docs.filter(doc => doc.id !== id);
    void renderRajanLives();
}
setInterval(() => {
    if (!document.hidden && !rajanLive && document.getElementById('storiesList') && Date.now() - rajanLives.at > RAJAN_LIVE_EVERY - 1000) void renderRajanLives(true);
}, RAJAN_LIVE_EVERY / 4);

// ================= THE LIVE SCREEN =================

const rajanLiveClock = ms => {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};

function rajanLiveIcon(label, icon, action) {
    const button = rajanSocialButton('', action);
    button.innerHTML = rajanIcon(icon);
    button.setAttribute('aria-label', label);
    return button;
}

function openRajanLiveScreen(host) {
    stopCinema();
    const view = element('dialog', null, 'live-view');
    view.classList.toggle('live-host', host);
    const video = element('video');
    video.autoplay = video.playsInline = true;
    video.muted = host;
    const live = {host, view, video, ended: false, timers: [], sent: 0, hearts: 0, talk: new Map(), shown: [],
        head: element('header'), notice: element('p', null, 'live-notice'), words: element('div', null, 'live-words'), foot: element('form', null, 'live-foot')};
    live.notice.setAttribute('role', 'status');
    live.words.setAttribute('aria-label', 'Comments');
    view.append(video, live.head, live.notice, live.words, live.foot);
    // Back asks first, so that one tap does not end the host's live.
    view.addEventListener('cancel', event => {
        if (event.target !== view) return;
        event.preventDefault();
        void leaveRajanLive(live);
    });
    view.addEventListener('close', event => { if (event.target === view) endRajanLive(live); });
    document.body.append(view);
    view.showModal();
    rajanLive = live;
    live.saved = startRajanSaving();
    live.hidden = () => hideRajanLive(live);
    document.addEventListener('visibilitychange', live.hidden);
    void keepRajanScreenOn(live);
    return live;
}

async function keepRajanScreenOn(live) {
    window.SocialAndroid?.keepScreenOn?.(true);
    try {
        const lock = await navigator.wakeLock?.request('screen');
        if (live.ended) void lock?.release();
        else live.lock = lock;
    } catch { /* The screen follows the phone's own timer. */ }
}

async function leaveRajanLive(live) {
    if (live.ended) return;
    if (live.id && live.host && !confirm('End your live video?')) return;
    endRajanLive(live);
}

// Everything that ends a live comes through here, once.
function endRajanLive(live, message) {
    if (live.ended) return;
    live.ended = true;
    live.timers.forEach(clearInterval);
    clearTimeout(live.away);
    document.removeEventListener('visibilitychange', live.hidden);
    // pagehide leaves no time to ask for a new login token.
    if (live.host && live.id && !live.stopped) rajanLiveRequest({action: 'stop', live: live.id}, live.login, true).catch(() => {});
    live.room?.disconnect().catch(() => {});
    live.stream?.getTracks().forEach(track => track.stop());
    live.video.srcObject = null;
    window.SocialAndroid?.keepScreenOn?.(false);
    void live.lock?.release().catch(() => {});
    live.saved();
    if (rajanLive === live) rajanLive = null;
    if (live.view.open) live.view.close();
    live.view.remove();
    resumeCinema();
    if (message) alert(message);
}
window.addEventListener('pagehide', () => { if (rajanLive) endRajanLive(rajanLive); });

function hideRajanLive(live) {
    clearTimeout(live.away);
    if (document.hidden) {
        live.away = setTimeout(() => endRajanLive(live, live.host && live.id ? 'Your live ended, because Social was in the background.' : ''), RAJAN_LIVE_AWAY);
        if (live.id && live.host) {
            void live.room.localParticipant.setCameraEnabled(false).catch(() => {});
            void live.room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
        }
        return;
    }
    void keepRajanScreenOn(live);
    if (live.id && live.host) {
        live.room.localParticipant.setCameraEnabled(true).catch(showRajanActionError);
        live.room.localParticipant.setMicrophoneEnabled(!live.quiet).catch(showRajanActionError);
    }
}

// What both sides see once the room is open.
function drawRajanLive(live, uid, name) {
    const person = rajanSocialButton('', () => live.host ? rajanLivePeople(live) : rajanLiveMenu(live, uid, name));
    person.className = 'live-person';
    person.append(rajanAvatar(name, uid), rajanName(uid, name, '@'));
    live.count = rajanSocialButton('', async () => { if (live.host) rajanLivePeople(live); });
    live.count.className = 'live-count';
    live.clock = element('b', 'LIVE', 'live-mark');
    live.head.replaceChildren(person, live.clock, live.count, rajanLiveIcon(live.host ? 'End live' : 'Close', 'close', () => leaveRajanLive(live)));
    if (live.title) live.head.append(element('p', live.title, 'live-title'));
    const input = element('input');
    input.maxLength = 200;
    input.placeholder = 'Comment...';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Comment');
    const send = rajanLiveIcon('Send', 'send', async () => {});
    send.type = 'submit';
    send.onclick = null;
    live.foot.onsubmit = event => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text || Date.now() - live.sent < 1000) return;
        live.sent = Date.now();
        input.value = '';
        addRajanLiveWords(live, auth.currentUser.uid, rajanMe?.data.username || 'You', text);
        sendRajanLive(live, {text}, true);
    };
    live.foot.replaceChildren(input, send);
    if (live.host) {
        const mic = rajanLiveIcon('Turn microphone off', 'mic', async () => {
            await live.room.localParticipant.setMicrophoneEnabled(live.quiet);
            live.quiet = !live.quiet;
            mic.innerHTML = rajanIcon(live.quiet ? 'micOff' : 'mic');
            mic.setAttribute('aria-label', live.quiet ? 'Turn microphone on' : 'Turn microphone off');
        });
        live.foot.append(mic, rajanLiveIcon('Turn camera around', 'flip', () => flipRajanLive(live)),
            rajanLiveIcon('Share', 'link', () => shareRajanLink('@' + name + ' is live on Social', RAJAN_SITE + '#live=' + live.id)));
    } else {
        live.foot.append(rajanLiveIcon('Send a heart', 'like', async () => {
            floatRajanHeart(live);
            live.hearts++;
        }), rajanLiveIcon('More', 'dots', () => rajanLiveMenu(live, uid, name)));
        // Many quick taps go out together.
        live.timers.push(setInterval(() => {
            if (!live.hearts) return;
            sendRajanLive(live, {hearts: Math.min(5, live.hearts)}, false);
            live.hearts = 0;
        }, 1000));
    }
    live.timers.push(setInterval(() => {
        const left = live.endsAt - Date.now();
        live.clock.textContent = left < 60000 ? 'LIVE ' + rajanLiveClock(left) : 'LIVE';
        if (left <= (live.host ? 0 : -3000)) endRajanLive(live, live.host ? 'Your live has reached its time limit and has ended.' : 'This live has ended.');
    }, 1000));
    countRajanLive(live);
}

function countRajanLive(live) {
    if (!live.count) return;
    // Everyone but the host. A viewer's own phone is not in the list, but the host is.
    const watching = live.host ? live.room.remoteParticipants.size : Math.max(1, live.room.remoteParticipants.size);
    live.count.innerHTML = rajanIcon('eye');
    live.count.append(element('b', String(watching)));
    live.count.setAttribute('aria-label', watching + ' watching');
}

function sendRajanLive(live, message, reliable) {
    live.room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(message)), {reliable})
        .catch(error => console.warn('Live comment:', error));
}
// identity and name come from the token that the server signed, not from the message.
function receiveRajanLive(live, bytes, person) {
    if (!person || bytes.length > 2000) return;
    let message;
    try { message = JSON.parse(new TextDecoder().decode(bytes)); } catch { return; }
    // One member cannot flood the others' screens.
    const now = Date.now(), recent = (live.talk.get(person.identity) || []).filter(at => now - at < 5000);
    if (recent.length >= 8) return;
    live.talk.set(person.identity, [...recent, now]);
    if (rajanBlocked(person.identity)) return;
    if (typeof message?.text === 'string') addRajanLiveWords(live, person.identity, person.name, message.text.trim().slice(0, 200));
    else if (Number.isInteger(message?.hearts)) for (let i = 0; i < Math.min(5, message.hearts); i++) setTimeout(() => floatRajanHeart(live), i * 150);
}
function addRajanLiveWords(live, uid, name, text) {
    if (!text) return;
    const line = rajanSocialButton('', async () => { if (uid !== auth.currentUser.uid) rajanLiveMenu(live, uid, name, text); });
    line.append(rajanName(uid, name, '@'), element('span', text));
    live.words.append(markRajanContent(line, uid, text));
    while (live.words.children.length > 60) live.words.firstChild.remove();
    live.words.scrollTop = live.words.scrollHeight;
}
function floatRajanHeart(live) {
    if (live.ended || live.view.querySelectorAll('.live-heart').length > 20) return;
    const heart = element('span', null, 'live-heart');
    heart.innerHTML = rajanIcon('like', true);
    heart.style.right = 14 + Math.random() * 60 + 'px';
    live.view.append(heart);
    setTimeout(() => heart.remove(), 2000);
}

// Report, block, remove and stop. text is the comment that was tapped.
function rajanLiveMenu(live, uid, name, text) {
    const menu = panel('@' + name), options = element('div', null, 'menu-list');
    const onHost = !live.host && uid === live.by;
    const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
    if (text) menu.append(element('blockquote', text));
    if (live.host) option('Remove from live', () => removeRajanViewer(live, uid, name));
    if (rajanSafety.on) {
        option('Report', () => {
            const report = openRajanReport(onHost ? 'lives/' + live.id : 'users/' + uid, uid, '@' + name);
            // Comments are not saved anywhere, so the words go along with the report.
            if (text) report.querySelector('textarea').value = 'Comment in a live video: "' + text + '"';
        });
        option('Block', async () => { if (await blockRajanMember(uid, '@' + name) && live.host) await askRajanLive({action: 'remove', live: live.id, member: uid}); });
    }
    if (onHost && rajanSafety.moderator) option('Stop this live', () => stopRajanLive(live.id, uid, name));
    menu.append(options);
}
async function removeRajanViewer(live, uid, name) {
    if (!confirm('Remove @' + name + '? They cannot come back to this live.')) return;
    await askRajanLive({action: 'remove', live: live.id, member: uid});
}
async function stopRajanLive(id, uid, name) {
    if (!confirm('Stop live videos of @' + name + '? They cannot go live again for 7 days.')) return false;
    await askRajanLive({action: 'stop', live: id, host: uid});
    return true;
}
function rajanLivePeople(live) {
    const view = panel('Watching'), people = [...live.room.remoteParticipants.values()];
    for (const {identity, name} of people) {
        const row = element('div', null, 'rs-row'), person = element('span', null, 'person');
        person.append(rajanAvatar(name, identity), rajanName(identity, name, '@'));
        row.append(person, rajanSocialButton('Remove', async button => { await removeRajanViewer(live, identity, name); button.closest('.rs-row').remove(); }));
        view.append(row);
    }
    if (!people.length) view.append(element('p', 'Nobody is watching yet. Share the link to invite people.', 'empty'));
}

// ================= CONNECTING =================

async function connectRajanLive(live, answer, kit) {
    const {RoomEvent, DisconnectReason, Room} = kit;
    Object.assign(live, {id: answer.live, endsAt: answer.endsAt, kit});
    const room = live.room = new Room({adaptiveStream: true, dynacast: true, disconnectOnPageLeave: false});
    const count = () => countRajanLive(live);
    room.on(RoomEvent.ParticipantConnected, count).on(RoomEvent.ParticipantDisconnected, person => {
        count();
        if (!live.host && person.identity === live.by) waitForRajanHost(live);
    });
    room.on(RoomEvent.DataReceived, (bytes, person) => receiveRajanLive(live, bytes, person));
    room.on(RoomEvent.Reconnecting, () => { live.notice.textContent = 'Reconnecting...'; });
    room.on(RoomEvent.Reconnected, () => { live.notice.textContent = ''; });
    room.on(RoomEvent.Disconnected, reason => {
        if (live.ended || !live.joined) return;
        live.stopped = live.host && reason === DisconnectReason.ROOM_DELETED;
        endRajanLive(live, live.stopped ? 'Your live was stopped, because it was reported or a moderator ended it.'
            : reason === DisconnectReason.PARTICIPANT_REMOVED ? 'You were removed from this live.'
            : reason === DisconnectReason.DUPLICATE_IDENTITY ? 'This live is open on another phone.'
            : live.host || reason !== DisconnectReason.ROOM_DELETED ? 'The connection was lost and the live has ended.' : 'This live has ended.');
        if (!live.host) forgetRajanLiveItem(live.id);
    });
    try { await room.connect(answer.url, answer.token); }
    catch (error) {
        console.warn('Live:', error);
        if (live.ended) return;
        throw new Error('The live did not open. It may be full, the free minutes of this month may be used up, or your connection is weak.');
    }
    live.joined = true;
    // Closed while it was still connecting.
    if (live.ended) void room.disconnect();
}

async function waitForRajanHost(live) {
    live.notice.textContent = 'Waiting for the host...';
    await new Promise(resolve => setTimeout(resolve, 15000));
    if (live.ended || live.room.getParticipantByIdentity(live.by)) return;
    endRajanLive(live, 'This live has ended.');
    forgetRajanLiveItem(live.id);
    // Takes it off everyone's Home when the host's phone could not.
    await askRajanLive({action: 'look', live: live.id}).catch(() => {});
}

// ================= WATCHING =================

async function watchRajanLive(id) {
    rajanSocialUser();
    if (rajanLive) return;
    const live = openRajanLiveScreen(false);
    live.head.append(rajanLiveIcon('Close', 'close', () => leaveRajanLive(live)));
    live.notice.textContent = 'Opening...';
    try {
        const [kit, answer] = await Promise.all([loadRajanLivePlayer(), askRajanLive({action: 'join', live: id})]);
        if (live.ended) return;
        live.by = answer.host;
        live.title = answer.title;
        const ready = connectRajanLive(live, answer, kit);
        const {RoomEvent} = kit;
        live.room.on(RoomEvent.TrackSubscribed, (track, _publication, person) => {
            if (person.identity !== live.by) return;
            track.attach(live.video);
            live.notice.textContent = '';
        });
        const quiet = publication => publication.kind === 'video';
        live.room.on(RoomEvent.TrackMuted, publication => { if (quiet(publication)) live.notice.textContent = 'The camera is paused.'; });
        live.room.on(RoomEvent.TrackUnmuted, publication => { if (quiet(publication)) live.notice.textContent = ''; });
        live.room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
            if (live.room.canPlaybackAudio) return;
            const sound = rajanSocialButton('Tap for sound', async button => { await live.room.startAudio(); button.remove(); });
            live.notice.replaceChildren(sound);
        });
        await ready;
        if (live.ended) return;
        drawRajanLive(live, answer.host, live.room.getParticipantByIdentity(live.by)?.name || await handleFor(live.by));
    } catch (error) {
        if (['ended', 'closed'].includes(error.reason)) forgetRajanLiveItem(id);
        if (!live.ended) endRajanLive(live, error.message);
    }
}

// ================= GOING LIVE =================

// An Android app from before live videos cannot give the page the camera.
const rajanLiveCamera = () => window.SocialAndroid ? !!window.SocialAndroid.keepScreenOn : !!navigator.mediaDevices?.getUserMedia;

async function openRajanGoLive() {
    rajanSocialUser();
    if (rajanLive) return;
    if (!rajanLiveCamera()) throw new Error(window.SocialAndroid ? 'This app is too old to go live. Install the newest one, or open Social in Chrome.' : 'This browser cannot use the camera.');
    const live = openRajanLiveScreen(true);
    live.facing = 'user';
    live.head.append(element('h2', 'Go live'), rajanLiveIcon('Close', 'close', () => leaveRajanLive(live)));
    live.notice.textContent = 'Starting the camera...';
    live.foot.classList.add('live-setup');
    const title = element('input');
    title.maxLength = 80;
    title.placeholder = 'What is your live about? (optional)';
    title.setAttribute('aria-label', 'Title');
    const age = element('label', null, 'live-agree'), agreed = element('input');
    agreed.type = 'checkbox';
    age.append(agreed, element('span', 'I am 16 or older, and my live follows the rules of Social.'));
    const go = element('button', 'Go live', 'primary');
    go.type = 'submit';
    go.disabled = true;
    live.foot.append(title, age, element('p', 'Any member can watch, up to 30 at once. A live lasts up to 20 minutes and is not recorded by Social. Do not show your address, school or phone number.', 'muted'),
        go, rajanSocialButton('Turn camera around', () => flipRajanLive(live)));
    // Loaded while the member writes the title.
    loadRajanLivePlayer().catch(() => {});
    live.foot.onsubmit = async event => {
        event.preventDefault();
        if (!agreed.checked) return alert('Going live is only for members who are 16 or older.');
        go.disabled = true;
        live.notice.textContent = 'Going live...';
        try { await startRajanLive(live, title.value.trim()); }
        catch (error) { if (!live.ended) endRajanLive(live, error.message); }
    };
    try {
        await openRajanCamera(live);
        if (live.ended) return;
        live.notice.textContent = '';
        go.disabled = false;
    } catch (error) {
        console.warn('Camera:', error);
        if (!live.ended) endRajanLive(live, error.name === 'NotAllowedError'
            ? 'Social may not use the camera and microphone. Allow both in the settings of your phone or browser and try again.'
            : 'The camera did not start. Close other apps that use it and try again.');
    }
}

async function openRajanCamera(live) {
    const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: live.facing, width: {ideal: 960}, height: {ideal: 540}, frameRate: {ideal: 24, max: 30}},
        audio: {echoCancellation: true, noiseSuppression: true}
    });
    if (live.ended) return stream.getTracks().forEach(track => track.stop());
    live.stream = stream;
    live.video.srcObject = stream;
    live.view.classList.toggle('live-mirror', live.facing === 'user');
}

async function flipRajanLive(live) {
    const facing = live.facing === 'user' ? 'environment' : 'user';
    if (!live.id) {
        // Phones open one camera at a time.
        live.stream?.getTracks().forEach(track => track.stop());
        live.facing = facing;
        try { await openRajanCamera(live); }
        catch { live.facing = facing === 'user' ? 'environment' : 'user'; await openRajanCamera(live); throw new Error('This phone has no other camera.'); }
        return;
    }
    const camera = live.room.localParticipant.getTrackPublication(live.kit.Track.Source.Camera).track;
    await camera.restartTrack({facingMode: facing, resolution: {width: 960, height: 540, frameRate: 24}});
    live.facing = facing;
    live.view.classList.toggle('live-mirror', facing === 'user');
}

async function startRajanLive(live, title) {
    const kit = await loadRajanLivePlayer();
    live.login = await rajanSocialUser().getIdToken(true);
    const answer = await askRajanLive({action: 'start', title});
    // Closed in the meantime.
    if (live.ended) return void rajanLiveRequest({action: 'stop', live: answer.live}, live.login).catch(() => {});
    live.by = auth.currentUser.uid;
    live.title = title;
    await connectRajanLive(live, answer, kit);
    if (live.ended) return;
    const {Track, LocalVideoTrack, LocalAudioTrack} = kit, me = live.room.localParticipant;
    const [picture] = live.stream.getVideoTracks(), [sound] = live.stream.getAudioTracks();
    // false: LiveKit may stop and restart the camera, which the background and the flip button need.
    const camera = new LocalVideoTrack(picture, {facingMode: live.facing, width: {ideal: 960}, height: {ideal: 540}}, false);
    await me.publishTrack(camera, {source: Track.Source.Camera, simulcast: true, videoEncoding: {maxBitrate: 800000, maxFramerate: 24}});
    await me.publishTrack(new LocalAudioTrack(sound, undefined, false), {source: Track.Source.Microphone});
    if (live.ended) return;
    camera.attach(live.video);
    live.video.muted = true;
    live.notice.textContent = '';
    live.foot.classList.remove('live-setup');
    drawRajanLive(live, live.by, rajanMe?.data.username || await handleFor(live.by));
}
