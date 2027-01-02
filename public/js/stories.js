// Full-screen story viewer. It plays all stories of one member, then moves to the next member.

const rajanStoryHearts = new Set();
let rajanStoryMuted = false;

// Ids of stories this device has already shown, newest last.
function rajanStorySeen() {
    try { return JSON.parse(localStorage.getItem('rajan_seen:' + auth.currentUser.uid)) || []; } catch { return []; }
}
function markRajanStorySeen(id) {
    const seen = rajanStorySeen();
    if (seen.includes(id)) return;
    try { localStorage.setItem('rajan_seen:' + auth.currentUser.uid, JSON.stringify([...seen, id].slice(-300))); } catch {}
    document.querySelectorAll('[data-newest="' + id + '"]').forEach(item => item.classList.add('seen'));
}

function rajanStory(snap, uid, item) {
    const close = (item ? snap.ref.parent.parent : snap.ref).parent.id === 'closeStories';
    return {id: snap.id, uid, item, close, ref: snap.ref, data: snap.data()};
}

// The member's stories from the last 24 hours, oldest first.
async function loadRajanStories(uid) {
    // The rules refuse stories that have expired, never existed or are for others.
    const allowed = error => { if (error.code !== 'permission-denied') throw error; return null; };
    const now = Date.now();
    const active = story => story.data.createdAt.toMillis() + storyDay > now;
    const me = rajanSocialUser().uid, kept = await keptRajanStories(me, uid, active);
    if (kept) return kept;
    const tracks = await Promise.all(['stories', 'closeStories'].map(async name => {
        const latest = db.collection(name).doc(uid);
        // A story saved under older rules exists only here. Close Friends stories are rare, so both questions go
        // out together. For the others that would download the newest photo twice.
        const older = () => latest.get({source: 'server'}).catch(allowed);
        const early = name === 'closeStories' && older();
        const items = await latest.collection('items').where('createdAt', '>', new Date(now - storyDay + rajanClockSpare))
            .orderBy('createdAt').limit(50).get({source: 'server'}).catch(allowed);
        if (items?.size) return items.docs.map(doc => rajanStory(doc, uid, true));
        const single = await (early || older());
        return single?.exists && !single.data().itemId ? [rajanStory(single, uid, false)] : [];
    }));
    const stories = tracks.flat().filter(active).sort((a, b) => a.data.createdAt.toMillis() - b.data.createdAt.toMillis());
    if (!stories.length) throw new Error('Story expired.');
    if (stories.every(story => story.item)) keepRajanCopy('story-' + uid, () => stories.map(({ref, data}) => ({path: ref.path, data})));
    return stories;
}
// The stories this phone already has, if they are still the current ones. Only their ids are asked for, because
// the photos are large. Without a connection they are shown as they are.
async function keptRajanStories(me, uid, active) {
    const saved = (await readRajanCopy(me, 'story-' + uid) || [])
        .map(({path, data}) => rajanStory({id: path.split('/').pop(), ref: db.doc(path), data: () => data}, uid, true)).filter(active);
    if (!saved.length || auth.currentUser?.uid !== me) return null;
    try {
        const since = new Date(Date.now() - storyDay + rajanClockSpare).toISOString();
        const lists = await Promise.all(['stories', 'closeStories'].map(name => askRajanServer(name + '/' + uid, 'runQuery', {structuredQuery: {
            select: {fields: [{fieldPath: 'createdAt'}]},
            from: [{collectionId: 'items'}],
            where: {fieldFilter: {field: {fieldPath: 'createdAt'}, op: 'GREATER_THAN', value: {timestampValue: since}}},
            orderBy: [{field: {fieldPath: 'createdAt'}, direction: 'ASCENDING'}],
            limit: 50
        }}).catch(error => {
            // Close Friends stories of someone who does not share them.
            if (/ 403$/.test(error.message)) return [];
            throw error;
        })));
        const now = lists.flat().filter(row => row.document).map(({document}) => document.name.split('/documents/')[1]);
        return now.length === saved.length && saved.every(story => now.includes(story.ref.path)) ? saved : null;
    } catch (error) { console.warn('Kept story:', error); return saved; }
}

let rajanStoryTap = 0;
async function viewRajanStory(ref) {
    const uid = rajanSocialUser().uid;
    const tap = ++rajanStoryTap, screen = rajanScreen;
    if (rajanBlocked(ref.id)) throw new Error('Story expired.');
    const opening = openingRajanStory(ref.id);
    let stories;
    try { stories = await loadRajanStories(ref.id); }
    catch (error) { opening?.close(); throw error; }
    // Only the last tap counts, and only on the screen it was made on. Closing the viewer ends it too.
    if (tap !== rajanStoryTap || screen !== rajanScreen || (opening && !opening.open)) { opening?.close(); return; }
    // The other members in the row that was tapped, without muted accounts.
    const ids = ref.id === uid ? [] : [...document.querySelectorAll('[data-story]')]
        .filter(item => !item.hidden && item.dataset.story !== uid).map(item => item.dataset.story);
    if (!ids.includes(ref.id)) ids.splice(0, ids.length, ref.id);
    playRajanStories(stories, ids);
    opening?.close();
}

// The viewer opens with the tap: the picture of the circle, blurred, until the stories are here.
function openingRajanStory(id) {
    const known = [...rajanStoryCache?.docs || [], ...rajanStoryCache?.close || []].find(doc => doc.id === id)?.data();
    if (!known?.photo) return null;
    const view = element('dialog', null, 'story-view');
    const frame = element('div', null, 'story-frame');
    const back = element('img', null, 'story-back');
    back.alt = '';
    back.src = known.photo;
    const head = element('header', null, 'story-head');
    const person = element('span', null, 'person');
    person.append(rajanAvatar(rajanShownName(id, known.username), id), rajanName(id, known.username));
    const close = rajanSocialButton('', () => view.close());
    close.innerHTML = rajanIcon('close');
    close.setAttribute('aria-label', 'Close story');
    head.append(person, close);
    frame.append(back, head);
    view.setAttribute('aria-label', 'Story is opening');
    view.append(frame);
    view.onclose = () => view.remove();
    document.body.append(view);
    view.showModal();
    return view;
}

// With a highlight, the stories may be older than a day and nothing counts as a view.
function playRajanStories(stories, ids, highlight) {
    const uid = rajanSocialUser().uid;
    // Start at the first story this device has not shown yet.
    const fresh = list => {
        const seen = rajanStorySeen();
        return highlight ? 0 : Math.max(0, list.findIndex(item => !seen.includes(item.id)));
    };
    let at = fresh(stories);
    // Drawing the page again removes this viewer, so changes show once it closes.
    let changed = false;
    let story = stories[at];

    const view = element('dialog', null, 'story-view');
    // Anything in this set holds the story still: a held finger, an open menu, typing.
    const holds = new Set();
    let video = null;
    let releaseVideo = null;
    let stopViews = null;
    let music = null;
    let expiry = 0;
    let turn = 0;
    let paintSound = () => {};
    // Without a tap since the page opened, browsers refuse sound. The Android app does not.
    if (navigator.userActivation?.hasBeenActive === false && !window.SocialAndroid) rajanStoryMuted = true;

    const hold = (reason, on) => {
        if (on) holds.add(reason);
        else holds.delete(reason);
        view.classList.toggle('held', holds.size > 0);
        music?.hold(holds.size > 0);
        if (!video) return;
        if (holds.size) video.pause();
        else {
            const clip = video;
            clip.play().catch(error => {
                // Some browsers refuse sound without a new tap.
                if (error.name !== 'NotAllowedError' || clip.muted) return;
                clip.muted = rajanStoryMuted = true;
                paintSound();
                clip.play().catch(() => {});
            });
        }
    };
    const overlay = dialog => {
        hold('panel', true);
        dialog.addEventListener('close', () => hold('panel', false));
        return dialog;
    };
    const move = async step => {
        if (stories[at + step]) {
            story = stories[at += step];
            return render();
        }
        const mine = ++turn;
        hold('loading', true);
        for (let i = ids.indexOf(story.uid) + step; ids[i]; i += step) {
            let next;
            try { next = await loadRajanStories(ids[i]); } catch { continue; }
            if (mine === turn && view.open) {
                stories = next;
                at = step > 0 ? fresh(next) : next.length - 1;
                story = stories[at];
                render();
            }
            return;
        }
        if (mine !== turn || !view.open) return;
        if (step > 0) view.close();
        else render();
    };
    const iconButton = (label, icon, action) => {
        const button = rajanSocialButton('', action);
        button.innerHTML = rajanIcon(icon);
        button.setAttribute('aria-label', label);
        return button;
    };

    function render() {
        const mine = ++turn;
        const {uid: id, data} = story;
        const own = id === uid;
        const shown = rajanShownName(id, data.username);
        video?.pause();
        video = null;
        releaseVideo?.();
        releaseVideo = null;
        stopViews?.();
        stopViews = null;
        music?.stop();
        music = null;
        holds.clear();
        view.classList.remove('held', 'with-music');
        if (document.hidden) hold('hidden', true);
        view.setAttribute('aria-label', 'Story by ' + shown);
        clearTimeout(expiry);
        if (!highlight) {
            expiry = setTimeout(() => view.close(), data.createdAt.toMillis() + storyDay - Date.now());
            if (story.item) markRajanStorySeen(story.id);
        }

        const frame = element('div', null, 'story-frame');
        const progress = element('div', null, 'story-progress');
        const bars = stories.map((_, i) => {
            const part = element('span');
            const fill = element('i');
            if (i < at) fill.style.width = '100%';
            part.append(fill);
            progress.append(part);
            return fill;
        });
        const bar = bars[at];
        bar.onanimationend = () => { if (mine === turn) move(1); };

        const head = element('header', null, 'story-head');
        const person = rajanSocialButton('', () => { view.close(); return publicCard(id); });
        person.className = 'person';
        const text = element('span', null, 'person-text');
        const name = element('strong');
        name.append(rajanName(id, data.username, '', 'span'), element('time', rajanAgo(data.createdAt.toMillis())));
        text.append(name);
        if (highlight) text.append(element('small', highlight.title));
        if (story.close) {
            const badge = element('span', null, 'close-badge');
            badge.innerHTML = rajanIcon('star', true);
            badge.append('Close Friends');
            text.append(badge);
        }
        person.append(rajanAvatar(shown, id), text);
        head.append(person);
        if (!own) head.append(iconButton('More options', 'more', () => {
            const menu = overlay(panel(shown));
            const options = element('div', null, 'menu-list');
            const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
            option('View profile', () => { view.close(); return publicCard(id); });
            option(rajanIsMuted(id) ? 'Unmute' : 'Mute', () => { view.close(); return toggleRajanMute(id, shown); });
            addRajanSafetyOptions((label, action) => option(label, () => { view.close(); return action(); }),
                story.item ? story.ref.path : 'users/' + id, id, shown);
            menu.append(options);
        }));
        head.append(iconButton('Close story', 'close', () => view.close()));

        // Tap the sides to move, hold to pause, swipe down to close.
        const zone = (label, step) => {
            const button = element('button', null, 'story-zone');
            button.type = 'button';
            button.setAttribute('aria-label', label);
            let start = null;
            button.onpointerdown = event => { start = {y: event.clientY, time: Date.now(), typing: holds.has('typing')}; hold('finger', true); };
            button.onpointerup = event => {
                hold('finger', false);
                if (start && event.clientY - start.y > 70) view.close();
            };
            button.onpointercancel = button.onpointerleave = () => hold('finger', false);
            button.oncontextmenu = event => event.preventDefault();
            button.onclick = () => {
                // A tap beside a reply that is being typed only closes the keyboard.
                const held = start && (start.typing || Date.now() - start.time > 350);
                if (start?.typing) document.activeElement?.blur();
                start = null;
                if (!held && view.open) move(step);
            };
            return button;
        };
        const zones = element('div', null, 'story-zones');
        zones.append(zone('Previous story', -1), zone('Next story', 1));
        frame.append(zones, progress, head);
        view.replaceChildren(frame);

        if (data.photo) {
            const back = element('img', null, 'story-back');
            back.alt = '';
            back.src = data.photo;
            const image = element('img', null, 'story-photo');
            image.alt = 'Story by ' + rajanShownName(story.uid, data.username);
            image.onload = () => {
                // Tall photos fill the screen; others sit on a blurred copy of themselves.
                frame.classList.toggle('fitted', image.naturalHeight < image.naturalWidth * 1.4);
                // Edited stories are exactly 9:16, so nothing near their edges may be cut off.
                frame.classList.toggle('whole', image.naturalHeight * 9 === image.naturalWidth * 16);
                if (!data.video) bar.className = 'run';
            };
            image.src = data.photo;
            frame.prepend(back, image);
            if (data.video) showVideo(mine, frame, bar, image);
            if (data.music) playMusic(mine, text);
            if (data.video || data.music) addSound(head);
        } else showReel(mine, frame, bar, head, text);

        if (data.caption && !globalThis.rajanStudio?.storyCard(frame,view,data,own,hold)) frame.append(element('p', data.caption, 'story-caption'));
        view.append(own ? ownBar(data) : replyBar(id, data));
    }

    // One button for the video's own sound and the music.
    function addSound(head) {
        const sound = iconButton('', 'sound', async () => {
            rajanStoryMuted = !rajanStoryMuted;
            music?.mute(rajanStoryMuted);
            // This tap also starts music that the browser held back.
            music?.hold(holds.size > 0);
            if (video) video.muted = rajanStoryMuted;
            paintSound();
        });
        paintSound = () => {
            sound.innerHTML = rajanIcon(rajanStoryMuted ? 'muted' : 'sound');
            sound.setAttribute('aria-label', rajanStoryMuted ? 'Turn sound on' : 'Turn sound off');
        };
        paintSound();
        head.querySelector('.person').after(sound);
    }

    async function playMusic(mine, text) {
        const {ref, data} = story;
        if (!data.video) view.classList.add('with-music');
        const {name, credit} = data.music;
        if (credit) {
            const button = rajanSocialButton('♫ ' + name + ' · ' + credit.artist, async () => {
                hold('credit', true);
                rajanMusicCredit(data.music).addEventListener('close', () => hold('credit', false));
            });
            button.className = 'story-credit';
            button.setAttribute('aria-label', 'Music credit: ' + name + ' by ' + credit.artist);
            text.closest('.story-head').after(button);
        } else text.append(element('small', '♫ ' + name));
        try {
            const clip = await loadRajanMusic(data.music, ref);
            if (mine !== turn || !view.open) return;
            music = playRajanClip(clip, 0, rajanStoryMuted);
            music.hold(holds.size > 0);
        } catch (error) { console.warn('Story music:', error); }
    }

    // The still stays up until the video plays, and is all there is if the video cannot.
    async function showVideo(mine, frame, bar, still) {
        const {ref, data} = story;
        const status = element('p', 'Loading video...', 'story-status');
        status.setAttribute('role', 'status');
        frame.append(status);
        hold('loading', true);
        const fail = () => {
            if (mine !== turn) return;
            status.textContent = 'Video unavailable';
            bar.className = 'run';
            hold('loading', false);
        };
        try {
            const parts = await Promise.all(Array.from({length: data.video.parts}, (_, i) =>
                ref.collection('media').doc('video' + i).get()));
            if (!parts.every(part => part.exists)) throw new Error('A part is missing');
            if (mine !== turn || !view.open) return;
            const url = URL.createObjectURL(new Blob(parts.map(part => part.data().data.toUint8Array()), {type: data.video.type}));
            const clip = element('video');
            clip.playsInline = true;
            clip.muted = rajanStoryMuted;
            clip.src = url;
            clip.addEventListener('playing', () => { status.hidden = true; still.hidden = true; }, {once: true});
            clip.addEventListener('timeupdate', () => {
                bar.style.width = Math.min(100, 100 * clip.currentTime / data.video.seconds) + '%';
            });
            clip.addEventListener('ended', () => { if (mine === turn) move(1); });
            clip.addEventListener('error', fail);
            video = clip;
            releaseVideo = () => URL.revokeObjectURL(url);
            still.after(clip);
            hold('loading', false);
        } catch (error) {
            console.warn('Story video:', error);
            fail();
        }
    }

    async function showReel(mine, frame, bar, head, text) {
        const {uid: id, data} = story;
        const status = element('p', 'Loading video...', 'story-status');
        status.setAttribute('role', 'status');
        frame.prepend(status);
        try {
            const reel = await rajanContentDoc('reels', data.reelId);
            const d = reel.data();
            if (!d || d.userId !== id) throw new Error('Short unavailable');
            const src = validRajanStoragePath(d.storagePath, d.userId) || /^https:\/\//.test(d.videoUrl) ? await rajanShortSource(reel.id, d) : '';
            if (!src) throw new Error('Short unavailable');
            if (mine !== turn || !view.open) return;
            const clip = element('video');
            video = clip;
            keepRajanVideo(clip, reel.id);
            clip.playsInline = true;
            clip.muted = rajanReelsMuted;
            clip.src = src;
            const sound = iconButton('', 'muted', async () => { rajanReelsMuted = clip.muted = !clip.muted; });
            const paintSound = () => {
                sound.innerHTML = rajanIcon(clip.muted ? 'muted' : 'sound');
                sound.setAttribute('aria-label', clip.muted ? 'Turn sound on' : 'Turn sound off');
            };
            clip.addEventListener('volumechange', paintSound);
            paintSound();
            head.querySelector('.person').after(sound);
            text.append(element('small', '♫ ' + (d.audioName || 'Original Audio')));
            clip.addEventListener('loadedmetadata', () =>
                frame.classList.toggle('fitted', clip.videoHeight < clip.videoWidth * 1.4));
            clip.addEventListener('playing', () => { status.hidden = true; });
            clip.addEventListener('timeupdate', () => {
                if (clip.duration > 0) bar.style.width = 100 * clip.currentTime / clip.duration + '%';
            });
            clip.addEventListener('ended', () => { if (mine === turn) move(1); });
            clip.addEventListener('error', () => {
                if (mine !== turn) return;
                status.hidden = false;
                status.textContent = 'Short unavailable';
                bar.className = 'run';
            });
            frame.prepend(clip);
            hold('loading', false);
        } catch {
            if (mine !== turn) return;
            status.textContent = 'Short unavailable';
            bar.className = 'run';
        }
    }

    function replyBar(id, data) {
        const form = element('form', null, 'story-bar');
        const input = element('input');
        input.maxLength = 500;
        input.placeholder = 'Send message';
        input.setAttribute('aria-label', 'Send message');
        input.autocomplete = 'off';
        input.enterKeyHint = 'send';
        input.onfocus = () => hold('typing', true);
        input.onblur = () => hold('typing', false);
        const status = element('p', null, 'story-sent');
        status.setAttribute('role', 'status');
        const deliver = async text => {
            await sendRajanMessage(id, data.username, text);
            status.textContent = 'Sent';
            setTimeout(() => { status.textContent = ''; }, 1800);
        };
        const send = rajanSocialButton('Send', async () => {
            const text = input.value.trim();
            if (!text) return;
            await deliver('Replied to your story: ' + text);
            input.value = '';
            input.blur();
        });
        send.className = 'story-send';
        form.onsubmit = event => { event.preventDefault(); if (!send.disabled) send.onclick(); };
        // One heart per story while the app is open.
        const key = id + data.createdAt.toMillis();
        const mine = turn;
        const seen = story.item && !highlight ? recordRajanView(story.ref, uid) : Promise.resolve(null);
        seen.then(view => {
            if (!view?.liked) return;
            rajanStoryHearts.add(key);
            if (mine === turn) paintHeart();
        });
        const heart = iconButton('Send a like', 'like', async () => {
            if (rajanStoryHearts.has(key)) return;
            await deliver('Reacted to your story: ❤️');
            rajanStoryHearts.add(key);
            paintHeart();
            // The author's list of viewers shows the heart too.
            if (await seen) await story.ref.collection('views').doc(uid).update({liked: true}).catch(() => {});
        });
        const paintHeart = () => {
            const sent = rajanStoryHearts.has(key);
            heart.innerHTML = rajanIcon('like', sent);
            heart.classList.toggle('liked', sent);
        };
        paintHeart();
        form.append(input, send, heart);
        // A link opens only a member's current public stories.
        if (!story.close && !highlight) form.append(iconButton('Share story', 'send', () => overlay(
            sendRajanLink('story', id, ...Array(2).fill('Story by @' + rajanShownName(id, data.username))))));
        form.append(status);
        return form;
    }

    async function remove(old) {
        if (!confirm('Remove this story?')) return false;
        await removeRajanStory(old);
        changed = true;
        if (!view.open) refreshRajanStories();
        stories = stories.filter(other => other !== old);
        at = Math.min(at, stories.length - 1);
        story = stories[at];
        return true;
    }

    // The strip on the Activity page also moves the viewer, so closing it returns to the chosen story.
    function openActivity() {
        const shown = story;
        const total = stories.length;
        const page = overlay(rajanStoryActivity(() => stories, () => story, {
            pick(next) { story = next; at = stories.indexOf(next); },
            remove,
            add: highlight ? null : () => { view.close(); pickRajanStory(); }
        }));
        page.addEventListener('close', () => {
            if (!view.open) return;
            if (!stories.length) view.close();
            else if (story !== shown || stories.length !== total) render();
        });
    }

    function ownBar(data) {
        const row = element('div', null, 'story-bar own');
        const add = (label, icon, action) => {
            const button = rajanSocialButton('', action);
            button.innerHTML = rajanIcon(icon);
            button.append(element('span', label));
            row.append(button);
        };
        const {item} = story;
        add('Activity', 'eye', openActivity);
        const button = row.lastChild;
        const number = element('b', item ? '' : '–');
        const line = element('span', null, 'story-views');
        line.append(button.firstChild, number);
        button.prepend(line);
        if (item) {
            // Stays current while the story is open, so a new viewer shows at once.
            stopViews = story.ref.collection('views').orderBy('createdAt', 'desc').limit(100).onSnapshot(seen => {
                number.textContent = rajanStoryViewCount(seen);
                button.setAttribute('aria-label', 'Activity, views: ' + number.textContent);
            }, error => console.warn('Story views:', error));
        }
        if (item && !story.close) add('Highlight', 'highlight', () => overlay(rajanHighlightPicker(story, () => { changed = true; })));
        if (story.close) add('Close Friends', 'star', () => overlay(closeFriendsPanel()));
        else if (!highlight) {
            add('Send', 'send', () => overlay(sendRajanLink('story', uid, 'Send story', 'My story')));
            add('Mention', 'mention', () => overlay(sendRajanLink('story', uid, 'Mention', 'Mentioned you in my story')));
        }
        add('More', 'dots', () => {
            const menu = overlay(panel('Your story'));
            const options = element('div', null, 'menu-list');
            const option = (label, action) => options.append(rajanSocialButton(label, action));
            option('New story', () => { menu.close(); view.close(); pickRajanStory(); });
            option('Story archive', () => { menu.close(); view.close(); return openRajanArchive(); });
            option('Remove story', async () => {
                if (!await remove(story)) return;
                menu.close();
                if (!view.open) return;
                if (stories.length) render();
                else view.close();
            });
            options.lastChild.className = 'danger';
            menu.append(options);
        });
        return row;
    }

    const onHide = () => hold('hidden', document.hidden);
    document.addEventListener('visibilitychange', onHide);
    view.onclose = () => {
        turn++;
        clearTimeout(expiry);
        video?.pause();
        releaseVideo?.();
        stopViews?.();
        music?.stop();
        document.removeEventListener('visibilitychange', onHide);
        view.remove();
        document.body.classList.remove('story-open');
        if (changed) refreshRajanStories();
    };
    document.body.append(view);
    document.body.classList.add('story-open');
    view.showModal();
    render();
}

// Counts this member once per story. Returns their view, or null when it cannot be saved.
async function recordRajanView(storyRef, uid) {
    const ref = storyRef.collection('views').doc(uid);
    try {
        const old = await ref.get();
        if (old.exists) return old.data();
        const view = {createdAt: firebase.firestore.FieldValue.serverTimestamp(), liked: false};
        await ref.set(view);
        return view;
    } catch (error) {
        console.warn('Story view:', error);
        return null;
    }
}

// The rules allow 100 views per read. Blocked members are left out, as in the list.
const rajanStoryViewCount = seen => seen.size === 100 ? '100+' : String(seen.docs.filter(doc => !rajanBlocked(doc.id)).length);

// The member's own stories in a strip, and who has seen the chosen one, newest first.
// Only the author can read the viewers.
function rajanStoryActivity(list, current, {pick, remove, add}) {
    const view = panel('Activity');
    view.classList.add('activity-page');
    const icon = (label, name, action) => {
        const button = rajanSocialButton('', action);
        button.innerHTML = rajanIcon(name);
        button.setAttribute('aria-label', label);
        return button;
    };
    const top = view.querySelector('header');
    const settings = icon('Close Friends list', 'gear', () => closeFriendsPanel());
    top.replaceChildren(settings, top.querySelector('h2'), icon('Close', 'close', () => view.close()));

    const strip = element('div', null, 'activity-strip');
    const facts = element('div', null, 'activity-facts');
    const counts = element('p');
    counts.setAttribute('role', 'status');
    const rows = element('div', null, 'activity-rows');
    facts.append(counts, icon('Remove story', 'trash', async () => {
        if (!await remove(current())) return;
        if (list().length) draw();
        else view.close();
    }));
    view.append(strip, facts, rows);

    const names = new Map();
    const nameOf = id => {
        if (!names.has(id)) names.set(id, handleFor(id).catch(() => { names.delete(id); return ''; }));
        return names.get(id);
    };
    let stop = null;
    let turn = 0;
    const count = (name, number, label) => {
        const item = element('span');
        item.innerHTML = rajanIcon(name, name === 'like');
        item.append(element('b', String(number)), ' ' + label);
        return item;
    };
    async function paint(seen, mine) {
        const people = seen.docs.filter(doc => !rajanBlocked(doc.id));
        const likes = people.filter(doc => doc.data().liked).length;
        const views = rajanStoryViewCount(seen);
        counts.replaceChildren(count('eye', views, views === '1' ? 'view' : 'views'));
        if (likes) counts.append(count('like', likes, likes === 1 ? 'like' : 'likes'));
        const handles = await Promise.all(people.map(doc => nameOf(doc.id)));
        if (mine !== turn || people.some(doc => !doc.data().createdAt)) return;
        rows.replaceChildren();
        people.forEach((doc, i) => {
            if (!handles[i]) return;
            const row = element('div', null, 'rs-row');
            const person = rajanSocialButton('', () => publicCard(doc.id));
            person.className = 'person';
            const text = element('span', null, 'person-text');
            text.append(rajanName(doc.id, handles[i], '@'), element('small', rajanAgo(doc.data().createdAt.toMillis())));
            person.append(rajanAvatar(handles[i], doc.id), text);
            row.append(person);
            if (doc.data().liked) {
                const heart = element('span', null, 'viewer-heart');
                heart.innerHTML = rajanIcon('like', true);
                heart.setAttribute('role', 'img');
                heart.setAttribute('aria-label', 'Sent a like');
                row.append(heart);
            }
            rows.append(row);
        });
        if (!rows.children.length) rows.append(element('p', 'No one has seen this story yet.', 'empty'));
    }
    function draw() {
        const mine = ++turn;
        const chosen = current();
        stop?.();
        strip.replaceChildren();
        for (const story of list()) {
            const {photo, createdAt} = story.data;
            const tile = rajanSocialButton('', () => { if (story !== current()) { pick(story); draw(); } });
            if (photo) {
                const image = element('img');
                image.alt = '';
                image.src = photo;
                tile.append(image);
            } else tile.innerHTML = rajanIcon('reels');
            tile.setAttribute('aria-label', 'Story from ' + rajanAgo(createdAt.toMillis()));
            tile.setAttribute('aria-pressed', String(story === chosen));
            strip.append(tile);
        }
        if (add) {
            const camera = icon('Add story', 'camera', () => { view.close(); add(); });
            camera.className = 'activity-add';
            strip.append(camera);
        }
        const tile = strip.querySelector('[aria-pressed=true]');
        if (tile) strip.scrollLeft = tile.offsetLeft + tile.offsetWidth / 2 - strip.clientWidth / 2;
        counts.replaceChildren();
        if (!chosen.item) {
            stop = null;
            rows.replaceChildren(element('p', 'This story was posted before Social counted views, so there is no count for it. Add a new story to see who views it.', 'empty'));
            return;
        }
        rows.replaceChildren(element('p', 'Loading...', 'empty'));
        stop = chosen.ref.collection('views').orderBy('createdAt', 'desc').limit(100).onSnapshot(seen => {
            if (mine === turn) paint(seen, mine);
        }, error => {
            if (mine === turn) rows.replaceChildren(element('p', 'Could not load viewers. ' + error.message, 'empty'));
        });
    }
    view.addEventListener('close', () => { turn++; stop?.(); });
    draw();
    return view;
}

async function removeRajanStory(story) {
    // Its highlight may have changed since the story was loaded.
    const {highlight: inside} = (story.item && (await story.ref.get({source: 'server'})).data()) || {};
    const batch = db.batch();
    batch.delete(story.ref);
    batch.delete(story.ref.collection('media').doc('music'));
    for (let i = 0; i < (story.data.video?.parts || 0); i++) batch.delete(story.ref.collection('media').doc('video' + i));
    if (story.item) {
        const latest = story.ref.parent.parent;
        const items = await story.ref.parent.orderBy('createdAt', 'desc').limit(10).get({source: 'server'});
        // The member's circle goes back to the story before this one, if it is still up.
        if (items.docs[0]?.id === story.id) {
            let before;
            for (const doc of items.docs.slice(1)) {
                const {createdAt, reelId} = doc.data();
                if (createdAt.toMillis() + storyDay <= Date.now()) break;
                // The rules refuse a story whose Short was deleted.
                if (reelId && !(await db.collection('reels').doc(reelId).get({source: 'server'})).exists) continue;
                before = doc;
                break;
            }
            if (before) {
                const {shown, highlight, ...data} = before.data();
                // The rules accept only the current username, and this story may be from before it changed.
                batch.set(latest, {...data, username: await handleFor(latest.id, true) || data.username, itemId: before.id});
            } else batch.delete(latest);
        }
    }
    await batch.commit();
    if (!story.item) return;
    const seen = await story.ref.collection('views').limit(100).get().catch(() => ({docs: []}));
    await Promise.all(seen.docs.map(doc => doc.ref.delete().catch(() => {})));
    if (inside) await renewRajanHighlight(inside);
}

// Draws the story circles again on whichever screen is open.
function refreshRajanStories() {
    if (document.getElementById('profileGrid')) return showProfile();
    renderRajanStories();
    renderRajanNotes();
}

// ================= HIGHLIGHTS =================
// A highlight is a title and a cover. Its stories carry the highlight's id and stay visible after 24 hours.

const rajanHighlightSets = uid => db.collection('highlights').doc(uid).collection('sets');

async function loadRajanHighlight(uid, setId) {
    const found = await db.collection('stories').doc(uid).collection('items')
        .where('shown', '==', true).where('highlight', '==', setId).limit(50).get({source: 'server'});
    return found.docs.map(doc => rajanStory(doc, uid, true))
        .sort((a, b) => a.data.createdAt.toMillis() - b.data.createdAt.toMillis());
}

async function rajanHighlightItems(uid) {
    const sets = await rajanHighlightSets(uid).orderBy('createdAt', 'desc').limit(30).get({source: 'server'});
    return sets.docs.map(doc => {
        const {title, cover} = doc.data();
        const item = rajanSocialButton('', async () => {
            const stories = await loadRajanHighlight(uid, doc.id);
            if (!stories.length) throw new Error('This highlight is empty.');
            playRajanStories(stories, [uid], {id: doc.id, title});
        });
        item.className = 'story';
        item.setAttribute('aria-label', 'Highlight: ' + title);
        const ring = element('span', null, 'story-ring none');
        if (cover) {
            const image = element('img');
            image.src = cover;
            image.alt = '';
            ring.append(image);
        } else ring.append(element('strong', '▶'));
        item.append(ring, element('span', title));
        return item;
    });
}

async function createRajanHighlight(title, stories) {
    title = title.trim();
    if (!title) throw new Error('Write a name first.');
    const {uid} = rajanSocialUser();
    const photo = stories.find(story => story.data.photo)?.data.photo;
    const cover = photo ? await rajanSmallPhoto(photo) : '';
    const old = new Set(stories.map(story => story.data.highlight).filter(Boolean));
    const ref = rajanHighlightSets(uid).doc();
    const batch = db.batch();
    batch.set(ref, {title, cover, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
    stories.forEach(story => batch.update(story.ref, {shown: true, highlight: ref.id}));
    await batch.commit();
    stories.forEach(story => Object.assign(story.data, {shown: true, highlight: ref.id}));
    await Promise.all([...old].map(dropEmptyRajanHighlight));
}

async function setRajanHighlight(story, setId) {
    const old = story.data.highlight;
    await story.ref.update({shown: !!setId, highlight: setId});
    Object.assign(story.data, {shown: !!setId, highlight: setId});
    if (old) await renewRajanHighlight(old);
}

// The cover may show the story that was taken out, so it is made again from the stories that are left.
async function renewRajanHighlight(setId) {
    const {uid} = rajanSocialUser();
    const set = await rajanHighlightSets(uid).doc(setId).get({source: 'server'});
    const left = await loadRajanHighlight(uid, setId);
    if (set.exists && left.length) await createRajanHighlight(set.data().title, left);
    else await dropEmptyRajanHighlight(setId);
}

async function dropEmptyRajanHighlight(setId) {
    const {uid} = rajanSocialUser();
    if (!(await loadRajanHighlight(uid, setId)).length) await rajanHighlightSets(uid).doc(setId).delete();
}

function rajanHighlightForm(onCreate) {
    const form = element('div', null, 'highlight-form');
    const input = element('input');
    input.maxLength = 20;
    input.placeholder = 'Highlight name';
    input.setAttribute('aria-label', 'Highlight name');
    const create = rajanSocialButton('Create', () => onCreate(input.value));
    create.className = 'primary';
    form.append(input, create);
    return form;
}

// Adds the open story to a highlight, or takes it out.
function rajanHighlightPicker(story, onChange) {
    const view = panel('Highlight');
    const done = async () => {
        onChange();
        view.close();
    };
    const rows = element('div', null, 'menu-list');
    view.append(element('p', 'A highlight stays on your profile after 24 hours. All verified members can see it.', 'muted note-hint'),
        rajanHighlightForm(async title => { await createRajanHighlight(title, [story]); await done(); }), rows);
    rajanHighlightSets(rajanSocialUser().uid).orderBy('createdAt', 'desc').limit(30).get({source: 'server'}).then(sets => {
        for (const doc of sets.docs) {
            const inside = story.data.highlight === doc.id;
            rows.append(rajanSocialButton((inside ? 'Remove from ' : 'Add to ') + doc.data().title, async () => {
                await setRajanHighlight(story, inside ? '' : doc.id);
                await done();
            }));
        }
    }).catch(error => rows.replaceChildren(element('p', 'Could not load highlights. ' + error.message, 'empty')));
    return view;
}

// All stories of the member, old ones too, to build a highlight or delete them.
async function openRajanArchive() {
    const {uid} = rajanSocialUser();
    const view = panel('Story archive');
    const grid = element('div', null, 'archive-grid');
    const status = element('p', 'Loading...', 'empty');
    const picked = new Set();
    const form = rajanHighlightForm(async title => {
        await createRajanHighlight(title, [...picked]);
        view.close();
        refreshRajanStories();
    });
    const remove = rajanSocialButton('Delete selected', async () => {
        if (!confirm('Delete ' + picked.size + (picked.size === 1 ? ' story?' : ' stories?'))) return;
        for (const story of picked) await removeRajanStory(story);
        view.close();
        refreshRajanStories();
    });
    const paint = () => {
        remove.hidden = !picked.size;
        // Close Friends stories cannot go into a highlight, which everyone can open.
        form.hidden = !picked.size || [...picked].some(story => story.close);
    };
    paint();
    view.append(element('p', 'Only you see old stories here. Choose some to make a highlight for your profile.', 'muted note-hint'),
        form, remove, status, grid);
    // One page of 30 from each kind, with a button for the next one.
    const load = async (kind, grid, last) => {
        let query = db.collection(kind).doc(uid).collection('items').orderBy('createdAt', 'desc');
        if (last) query = query.startAfter(last);
        const {docs} = await query.limit(30).get({source: 'server'});
        docs.forEach(doc => addTile(grid, doc));
        if (docs.length === 30) {
            const more = rajanSocialButton('Show more', async () => { await load(kind, grid, docs[29]); more.remove(); });
            grid.after(more);
        }
        return docs.length;
    };
    const closeGrid = element('div', null, 'archive-grid');
    const closeTitle = element('h3', 'Close Friends');
    closeTitle.hidden = true;
    view.append(closeTitle, closeGrid);
    let found;
    try {
        const [open, close] = await Promise.all([load('stories', grid), load('closeStories', closeGrid)]);
        closeTitle.hidden = !close;
        found = open + close;
    } catch (error) {
        status.textContent = error.code === 'permission-denied'
            ? 'Highlights need the latest Firebase rules.' : 'Could not load stories. ' + error.message;
        return;
    }
    status.textContent = 'No stories yet. Stories you add from now on are kept here.';
    status.hidden = !!found;
    function addTile(grid, doc) {
        const story = rajanStory(doc, uid, true);
        const date = story.data.createdAt.toDate().toLocaleDateString('en', {day: 'numeric', month: 'short'});
        const tile = rajanSocialButton('', async () => {
            if (!picked.delete(story)) picked.add(story);
            tile.setAttribute('aria-pressed', String(picked.has(story)));
            paint();
        });
        tile.setAttribute('aria-pressed', 'false');
        tile.setAttribute('aria-label', 'Story from ' + date);
        if (story.data.photo) {
            const image = element('img');
            image.src = story.data.photo;
            image.alt = '';
            tile.append(image);
        } else tile.append(element('strong', '▶'));
        const mark = element('i', null, 'archive-mark');
        mark.innerHTML = rajanIcon('check');
        tile.append(element('small', (story.data.video ? '▶ ' : '') + date), mark);
        grid.append(tile);
    }
}

// Sends one chat message without leaving the screen.
async function sendRajanMessage(otherUid, otherUsername, text) {
    const uid = rajanSocialUser().uid;
    const chatRef = await ensureRajanChat(otherUid, otherUsername);
    await deliverRajanMessage(chatRef, text);
    // Answering someone accepts their message request, as opening the chat does.
    const chat = (await chatRef.get()).data();
    if (!(uid in (chat.lastReadAt || {}))) {
        await chatRef.update({['lastReadAt.' + uid]: firebase.firestore.FieldValue.serverTimestamp()});
    }
}

// Sheet that sends a story link to followed members, or shares it outside the app.
function sendRajanLink(kind, id, title, message) {
    const url = RAJAN_SITE + '#' + kind + '=' + id;
    const view = panel(title);
    const outside = rajanSocialButton('Share link', () => shareRajanLink(message, url));
    const rows = element('div');
    rows.append(element('p', 'Loading...', 'empty'));
    view.append(outside, rows);
    (async () => {
        const ids = (await rajanFollowedIds()).filter(other => other !== id).slice(0, 30);
        const names = await Promise.all(ids.map(handleFor));
        rows.replaceChildren();
        ids.forEach((other, i) => {
            if (!names[i]) return;
            const row = element('div', null, 'rs-row');
            const person = element('span', null, 'person');
            person.append(rajanAvatar(names[i], other), rajanName(other, names[i], '@'));
            const send = rajanSocialButton('Send', async () => {
                await sendRajanMessage(other, names[i], message + ': ' + url);
                send.textContent = 'Sent';
                send.onclick = null;
            });
            row.append(person, send);
            rows.append(row);
        });
        if (!rows.children.length) rows.append(element('p', 'Follow someone to send them this story.', 'empty'));
    })().catch(error => rows.replaceChildren(element('p', 'Could not load people. ' + error.message, 'empty')));
    return view;
}

// The people who can open this member's Close Friends stories.
async function rajanCloseFriendIds() {
    const list = await db.collection('closeFriends').where('ownerId', '==', rajanSocialUser().uid).limit(100).get({source: 'server'});
    return list.docs.map(doc => doc.data().friendId);
}

function closeFriendsPanel() {
    const uid = rajanSocialUser().uid;
    const view = panel('Close Friends');
    const rows = element('div');
    rows.append(element('p', 'Loading...', 'empty'));
    view.append(element('p', 'Only these people can open your Close Friends stories. They are not told when you add or remove them.', 'muted note-hint'), rows);
    (async () => {
        const [listed, followed] = await Promise.all([rajanCloseFriendIds(), rajanFollowedIds()]);
        const members = new Set(listed);
        const people = [...new Set([...listed, ...followed])].filter(id => !rajanBlocked(id));
        const names = await Promise.all(people.map(handleFor));
        rows.replaceChildren();
        people.forEach((id, i) => {
            if (!names[i]) return;
            const row = element('div', null, 'rs-row');
            const person = element('span', null, 'person');
            person.append(rajanAvatar(names[i], id), rajanName(id, names[i], '@'));
            const paint = () => {
                toggle.textContent = members.has(id) ? 'Remove' : 'Add';
                toggle.setAttribute('aria-label', toggle.textContent + ' @' + names[i]);
                toggle.classList.toggle('listed', members.has(id));
            };
            const toggle = rajanSocialButton('', async () => {
                const ref = db.collection('closeFriends').doc(uid + '_' + id);
                if (members.has(id)) {
                    await ref.delete();
                    members.delete(id);
                } else {
                    if (members.size >= 100) throw new Error('You can add up to 100 people.');
                    await ref.set({ownerId: uid, friendId: id, createdAt: firebase.firestore.FieldValue.serverTimestamp()});
                    members.add(id);
                }
                paint();
            });
            paint();
            row.append(person, toggle);
            rows.append(row);
        });
        if (!rows.children.length) rows.append(element('p', 'Follow someone to add them here.', 'empty'));
    })().catch(error => rows.replaceChildren(element('p', error.code === 'permission-denied'
        ? 'Close Friends needs the latest Firebase rules.' : 'Could not load people. ' + error.message, 'empty')));
    return view;
}
