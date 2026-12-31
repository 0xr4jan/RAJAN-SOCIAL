// Full-screen story viewer. Each account has one story, so the viewer moves from member to member.

const rajanStoryHearts = new Set();

async function loadRajanStory(id) {
    let snap;
    try { snap = await db.collection('stories').doc(id).get({source: 'server'}); }
    catch (error) {
        // The rules refuse a story that is older than 24 hours or was removed.
        throw error.code === 'permission-denied' ? new Error('Story expired.') : error;
    }
    const data = snap.data();
    if (!data || Date.now() >= data.createdAt.toMillis() + storyDay) throw new Error('Story expired.');
    return {id, ref: snap.ref, data};
}

async function viewRajanStory(ref) {
    const uid = rajanSocialUser().uid;
    let story = await loadRajanStory(ref.id);
    // The other stories in the row that was tapped, without muted accounts.
    const ids = ref.id === uid ? [] : [...document.querySelectorAll('[data-story]')]
        .filter(item => !item.hidden && item.dataset.story !== uid).map(item => item.dataset.story);
    if (!ids.includes(ref.id)) ids.splice(0, ids.length, ref.id);

    const view = element('dialog', null, 'story-view');
    // Anything in this set holds the story still: a held finger, an open menu, typing.
    const holds = new Set();
    let video = null;
    let expiry = 0;
    let turn = 0;

    const hold = (reason, on) => {
        if (on) holds.add(reason);
        else holds.delete(reason);
        view.classList.toggle('held', holds.size > 0);
        if (!video) return;
        if (holds.size) video.pause();
        else video.play().catch(() => {});
    };
    const overlay = dialog => {
        hold('panel', true);
        dialog.addEventListener('close', () => hold('panel', false));
        return dialog;
    };
    const move = async step => {
        const mine = ++turn;
        hold('loading', true);
        for (let i = ids.indexOf(story.id) + step; ids[i]; i += step) {
            let next;
            try { next = await loadRajanStory(ids[i]); } catch { continue; }
            if (mine === turn && view.open) { story = next; render(); }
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
        const {id, data} = story;
        const own = id === uid;
        video?.pause();
        video = null;
        holds.clear();
        view.classList.remove('held');
        view.setAttribute('aria-label', 'Story by ' + data.username);
        clearTimeout(expiry);
        expiry = setTimeout(() => view.close(), data.createdAt.toMillis() + storyDay - Date.now());

        const frame = element('div', null, 'story-frame');
        const progress = element('div', null, 'story-progress');
        const bar = element('i');
        bar.onanimationend = () => { if (mine === turn) move(1); };
        progress.append(bar);

        const head = element('header', null, 'story-head');
        const person = rajanSocialButton('', () => { view.close(); return publicCard(id); });
        person.className = 'person';
        const text = element('span', null, 'person-text');
        const name = element('strong', data.username);
        name.append(element('time', rajanAgo(data.createdAt.toMillis())));
        text.append(name);
        person.append(rajanAvatar(data.username, id), text);
        head.append(person);
        if (!own) head.append(iconButton('More options', 'more', () => {
            const menu = overlay(panel(data.username));
            const options = element('div', null, 'menu-list');
            const option = (label, action) => options.append(rajanSocialButton(label, () => { menu.close(); return action(); }));
            option('View profile', () => { view.close(); return publicCard(id); });
            option(rajanIsMuted(id) ? 'Unmute' : 'Mute', () => { view.close(); return toggleRajanMute(id, data.username); });
            menu.append(options);
        }));
        head.append(iconButton('Close story', 'close', () => view.close()));

        // Tap the sides to move, hold to pause, swipe down to close.
        const zone = (label, step) => {
            const button = element('button', null, 'story-zone');
            button.type = 'button';
            button.setAttribute('aria-label', label);
            let start = null;
            button.onpointerdown = event => { start = {y: event.clientY, time: Date.now()}; hold('finger', true); };
            button.onpointerup = event => {
                hold('finger', false);
                if (start && event.clientY - start.y > 70) view.close();
            };
            button.onpointercancel = button.onpointerleave = () => hold('finger', false);
            button.oncontextmenu = event => event.preventDefault();
            button.onclick = () => {
                const held = start && Date.now() - start.time > 350;
                start = null;
                if (!held && view.open) move(step);
            };
            return button;
        };
        const zones = element('div', null, 'story-zones');
        zones.append(zone('Previous story', -1), zone('Next story', 1));
        frame.append(zones, progress, head);

        if (data.photo) {
            const back = element('img', null, 'story-back');
            back.alt = '';
            back.src = data.photo;
            const image = element('img', null, 'story-photo');
            image.alt = 'Story by ' + data.username;
            image.onload = () => {
                // Tall photos fill the screen; others sit on a blurred copy of themselves.
                frame.classList.toggle('fitted', image.naturalHeight < image.naturalWidth * 1.4);
                bar.className = 'run';
            };
            image.src = data.photo;
            frame.prepend(back, image);
        } else showReel(mine, frame, bar, head, text);

        view.replaceChildren(frame, own ? ownBar(data) : replyBar(id, data));
    }

    async function showReel(mine, frame, bar, head, text) {
        const {id, data} = story;
        const status = element('p', 'Loading video...', 'story-status');
        status.setAttribute('role', 'status');
        frame.prepend(status);
        try {
            const reel = await db.collection('reels').doc(data.reelId).get();
            const d = reel.data();
            if (!d || d.userId !== id) throw new Error('Reel unavailable');
            const src = validRajanStoragePath(d.storagePath, d.userId)
                ? await rajanReelViewUrl(auth.currentUser, reel.id, d.storagePath) : d.videoUrl;
            if (!/^https:\/\//.test(src)) throw new Error('Reel unavailable');
            if (mine !== turn || !view.open) return;
            const clip = element('video');
            video = clip;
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
                status.textContent = 'Reel unavailable';
                bar.className = 'run';
            });
            frame.prepend(clip);
            hold('loading', false);
        } catch {
            if (mine !== turn) return;
            status.textContent = 'Reel unavailable';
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
        const heart = iconButton('Send a heart', 'heart', async () => {
            if (rajanStoryHearts.has(key)) return;
            await deliver('Reacted to your story: ❤️');
            rajanStoryHearts.add(key);
            paintHeart();
        });
        const paintHeart = () => {
            const sent = rajanStoryHearts.has(key);
            heart.innerHTML = rajanIcon('heart', sent);
            heart.classList.toggle('liked', sent);
        };
        paintHeart();
        form.append(input, send, heart, iconButton('Share story', 'send', () => overlay(
            sendRajanLink('story', id, 'Story by @' + data.username, 'Story by @' + data.username))), status);
        return form;
    }

    function ownBar(data) {
        const row = element('div', null, 'story-bar own');
        const add = (label, icon, action) => {
            const button = rajanSocialButton('', action);
            button.innerHTML = rajanIcon(icon);
            button.append(element('span', label));
            row.append(button);
        };
        add('New story', 'plus', () => { view.close(); pickRajanStory(); });
        add('Send', 'send', () => overlay(sendRajanLink('story', uid, 'Send story', 'My story')));
        add('Mention', 'mention', () => overlay(sendRajanLink('story', uid, 'Mention', 'Mentioned you in my story')));
        add('More', 'dots', () => {
            const menu = overlay(panel('Your story'));
            const options = element('div', null, 'menu-list');
            const remove = rajanSocialButton('Remove story', async () => {
                if (!confirm('Remove your story?')) return;
                await db.runTransaction(async tx => {
                    const latest = await tx.get(story.ref);
                    if (!latest.data()?.createdAt.isEqual(data.createdAt)) throw new Error('Story changed. Refresh first.');
                    tx.delete(story.ref);
                });
                menu.close();
                view.close();
                document.querySelectorAll('[data-story="' + uid + '"]').forEach(item => item.remove());
            });
            remove.className = 'danger';
            options.append(remove);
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
        document.removeEventListener('visibilitychange', onHide);
        view.remove();
        document.body.classList.remove('story-open');
    };
    document.body.append(view);
    document.body.classList.add('story-open');
    view.showModal();
    render();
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
            person.append(rajanAvatar(names[i], other), element('strong', '@' + names[i]));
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
