// The Shorts editor of Premium Plus: several clips become one video, with cuts, transitions, a filter, text,
// speed and sound on or off. Everything happens on the phone. The result goes into the "New short" form like a
// video from the gallery, so the upload and its checks stay the same.

const RAJAN_SHORT_MOST = {clips: 6, seconds: 60};
const RAJAN_SHORT_MOVES = ['None', 'Fade', 'Slide', 'Zoom', 'Flash', 'Wipe'];
const RAJAN_SHORT_BLEND = .5;

// Draws the end of the last clip (before) and the start of the next one (after) over each other. part goes from 0 to 1.
function paintRajanMove(context, move, part, before, after, W, H) {
    context.save();
    if (move === 'Slide') {
        context.drawImage(before, -W * part, 0);
        context.translate(W * (1 - part), 0);
        after();
    } else if (move === 'Zoom') {
        after();
        context.globalAlpha = 1 - part;
        const scale = 1 + part;
        context.drawImage(before, W / 2 - W * scale / 2, H / 2 - H * scale / 2, W * scale, H * scale);
    } else if (move === 'Wipe') {
        after();
        context.beginPath();
        context.rect(W * part, 0, W, H);
        context.clip();
        context.drawImage(before, 0, 0);
    } else if (move === 'Flash') {
        if (part < .5) context.drawImage(before, 0, 0);
        else after();
        context.globalAlpha = 1 - Math.abs(part * 2 - 1);
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, W, H);
    } else {
        after();
        context.globalAlpha = 1 - part;
        context.drawImage(before, 0, 0);
    }
    context.restore();
}

function rajanSeek(video, time) {
    if (Math.abs(video.currentTime - time) < .02 && !video.seeking) return Promise.resolve();
    return new Promise(resolve => {
        const timer = setTimeout(resolve, 5000);
        video.addEventListener('seeked', () => { clearTimeout(timer); resolve(); }, {once: true});
        video.currentTime = time;
    });
}

async function openRajanShortEditor() {
    if (!rajanIsPlus()) return premiumPanel();
    const W = 720, H = 1280;
    const clips = [];
    const choice = {move: 'Fade', effect: 0, speed: 1, sound: true, text: '', color: '#ffffff', place: 'Bottom'};
    let running = null, busy = false;

    const view = panel('Edit a short');
    view.classList.add('short-editor');
    const canvas = rajanCanvas(W, H);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Preview of your short');
    const context = canvas.getContext('2d');
    const filters = 'filter' in context;
    const colors = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    // Browsers decode a video only while it is part of the page.
    const sources = element('div', null, 'short-sources');
    sources.append(colors);
    const status = element('p', null, 'note-hint');
    status.setAttribute('role', 'status');

    const length = clip => (clip.to - clip.from) / choice.speed;
    const total = () => clips.reduce((sum, clip) => sum + length(clip), 0);
    const paintClip = (target, video) => {
        const {videoWidth: w, videoHeight: h} = video;
        // Upright videos fill the picture. Wide ones are shown whole.
        const scale = h > w * 1.2 ? Math.max(W / w, H / h) : Math.min(W / w, H / h);
        target.fillStyle = '#000000';
        target.fillRect(0, 0, W, H);
        if (filters && choice.effect) target.filter = 'url(#rajanShortColors)';
        target.drawImage(video, (W - w * scale) / 2, (H - h * scale) / 2, w * scale, h * scale);
        if (filters) target.filter = 'none';
    };
    const paintText = target => {
        if (!choice.text) return;
        target.save();
        target.font = '800 60px "Baloo 2", system-ui, sans-serif';
        target.textAlign = 'center';
        target.textBaseline = 'middle';
        target.fillStyle = choice.color;
        target.shadowColor = '#000c';
        target.shadowBlur = 14;
        const lines = [''];
        for (const word of choice.text.split(/\s+/)) {
            const longer = (lines.at(-1) + ' ' + word).trim();
            if (lines.at(-1) && target.measureText(longer).width > W * .84) lines.push(word);
            else lines[lines.length - 1] = longer;
        }
        const top = {Top: 190, Middle: H / 2 - (lines.length - 1) * 36, Bottom: H - 300 - (lines.length - 1) * 72}[choice.place];
        lines.forEach((line, i) => target.fillText(line, W / 2, top + i * 72, W * .92));
        target.restore();
    };
    const paintColors = () => {
        const matrix = RAJAN_STORY_EFFECTS[choice.effect][1];
        const rows = matrix && [0, 4, 8].map(i => [...matrix.slice(i, i + 3), 0, matrix[i + 3] / 255].join(' ')).join(' ');
        colors.innerHTML = rows ? '<filter id="rajanShortColors" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">' +
            '<feColorMatrix values="' + rows + ' 0 0 0 1 0"/></filter>' : '';
    };
    const still = async () => {
        if (running || busy) return;
        if (!clips.length) { context.clearRect(0, 0, W, H); return; }
        paintClip(context, clips[0].video);
        paintText(context);
    };

    // Plays the clips one after the other and draws them. videos are the elements to play, one for each clip.
    const play = async (target, videos, run, onProgress) => {
        const last = rajanCanvas(W, H);
        const whole = total();
        let gone = 0;
        await Promise.all(videos.map((video, i) => rajanSeek(video, clips[i].from)));
        for (let i = 0; i < clips.length; i++) {
            const clip = clips[i], video = videos[i];
            if (run.stopped) return;
            video.playbackRate = choice.speed;
            video.muted = !choice.sound;
            await video.play();
            run.video = video;
            await new Promise((resolve, reject) => {
                let before = -1, moved = Date.now();
                const step = () => {
                    if (run.stopped) return resolve();
                    const time = video.currentTime;
                    if (time !== before || document.hidden) { before = time; moved = Date.now(); }
                    const done = (time - clip.from) / choice.speed;
                    const blend = Math.min(RAJAN_SHORT_BLEND, length(clip) / 2);
                    if (i && choice.move !== 'None' && done < blend)
                        paintRajanMove(target, choice.move, Math.max(0, done / blend), last, () => paintClip(target, video), W, H);
                    else paintClip(target, video);
                    if (video.ended || time >= clip.to) {
                        last.getContext('2d').drawImage(target.canvas, 0, 0);
                        paintText(target);
                        return resolve();
                    }
                    paintText(target);
                    onProgress?.(Math.min(1, (gone + Math.max(0, done)) / whole));
                    if (Date.now() - moved > 10000) return reject(new Error('The video stopped playing. Try again.'));
                    window.requestAnimationFrame(step);
                };
                step();
            });
            video.pause();
            gone += length(clip);
        }
    };
    const stop = () => {
        if (!running) return;
        running.stopped = true;
        running.video?.pause();
        running = null;
    };

    const make = async () => {
        if (!clips.length) throw new Error('Add a video first.');
        if (total() > RAJAN_SHORT_MOST.seconds + .5) throw new Error('Your short can be ' + RAJAN_SHORT_MOST.seconds + ' seconds long. Cut it a little.');
        const type = rajanVideoType();
        if (!type || !canvas.captureStream) throw new Error('This browser cannot make videos. Update it or use Chrome.');
        stop();
        busy = true;
        view.classList.add('sending');
        const run = {};
        const stream = canvas.captureStream(30);
        const videos = [], inputs = [];
        let onHide;
        try {
            status.textContent = 'Preparing...';
            for (const clip of clips) {
                const video = await loadRajanStoryVideo(clip.file);
                video.className = 'editor-source';
                sources.append(video);
                videos.push(video);
            }
            if (choice.sound) {
                const audio = openRajanAudio();
                const out = audio.createMediaStreamDestination();
                for (const video of videos) { const input = audio.createMediaElementSource(video); input.connect(out); inputs.push(input); }
                stream.addTrack(out.stream.getAudioTracks()[0]);
            }
            const recorder = new window.MediaRecorder(stream, {mimeType: type, videoBitsPerSecond: 4000000, audioBitsPerSecond: 96000});
            const chunks = [];
            recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
            const stopped = new Promise((resolve, reject) => {
                recorder.onstop = resolve;
                recorder.onerror = () => reject(new Error('The video could not be made.'));
            });
            // A hidden page stops drawing, so the recording waits for the member to come back.
            onHide = () => {
                if (document.hidden) { run.video?.pause(); if (recorder.state === 'recording') recorder.pause(); }
                else { if (recorder.state === 'paused') recorder.resume(); run.video?.play().catch(() => {}); }
            };
            document.addEventListener('visibilitychange', onHide);
            await rajanSeek(videos[0], clips[0].from);
            paintClip(context, videos[0]);
            paintText(context);
            recorder.start(1000);
            await play(context, videos, run, done => { status.textContent = 'Making your video ' + Math.round(done * 100) + '%. Keep Social open.'; });
            // The last pictures are still on their way to the recorder.
            await new Promise(resolve => setTimeout(resolve, 200));
            recorder.stop();
            await stopped;
            const kind = type.split(';')[0];
            const file = new File(chunks, 'short.' + kind.split('/')[1], {type: kind});
            if (!file.size || file.size > 50 * 1024 * 1024) throw new Error('The video became too large. Make it shorter.');
            const input = document.getElementById('rajanReelFile');
            if (!input) throw new Error('The form for a new short was closed.');
            const files = new DataTransfer();
            files.items.add(file);
            input.files = files.files;
            previewRajanLocalReel(input);
            busy = false;
            view.close();
        } finally {
            run.stopped = true;
            if (onHide) document.removeEventListener('visibilitychange', onHide);
            inputs.forEach(input => input.disconnect());
            stream.getTracks().forEach(track => track.stop());
            videos.forEach(video => { video.pause(); URL.revokeObjectURL(video.src); video.remove(); });
            busy = false;
            status.textContent = '';
            view.classList.remove('sending');
        }
    };

    // ---------- Clips ----------
    const list = element('div');
    const time = seconds => seconds.toFixed(1) + ' s';
    const sum = element('p', null, 'muted note-hint');
    const paintSum = () => { sum.textContent = clips.length ? 'Length: ' + time(total()) + ' of ' + RAJAN_SHORT_MOST.seconds + ' s' : ''; };
    const drawClips = () => {
        list.replaceChildren(...clips.map((clip, i) => {
            const row = element('div', null, 'short-clip');
            const label = element('span');
            const paint = () => { label.textContent = time(clip.from) + ' to ' + time(clip.to); paintSum(); };
            const slider = (name, key) => {
                const input = element('input');
                input.type = 'range';
                input.min = 0;
                input.max = clip.video.duration;
                input.step = .1;
                input.value = clip[key];
                input.setAttribute('aria-label', name + ' of clip ' + (i + 1));
                input.oninput = () => {
                    // A clip keeps at least half a second.
                    clip[key] = key === 'from' ? Math.min(+input.value, clip.to - .5) : Math.max(+input.value, clip.from + .5);
                    clip[key] = Math.max(0, Math.min(clip.video.duration, clip[key]));
                    input.value = clip[key];
                    paint();
                };
                input.onchange = async () => {
                    stop();
                    await rajanSeek(clip.video, clip[key]);
                    if (!busy && !running) { paintClip(context, clip.video); paintText(context); }
                };
                const line = element('label', name);
                line.append(input);
                return line;
            };
            const buttons = element('div');
            const swap = rajanSocialButton('Move up', async () => { stop(); [clips[i - 1], clips[i]] = [clip, clips[i - 1]]; drawClips(); await still(); });
            swap.hidden = !i;
            buttons.append(element('strong', 'Clip ' + (i + 1)), label, swap, rajanSocialButton('Remove', async () => {
                stop();
                clips.splice(i, 1);
                URL.revokeObjectURL(clip.video.src);
                clip.video.remove();
                drawClips();
                await still();
            }));
            row.append(buttons, slider('Start', 'from'), slider('End', 'to'));
            paint();
            return row;
        }));
        paintSum();
    };
    const input = element('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.multiple = true;
    input.hidden = true;
    const add = rajanSocialButton('Add videos', async () => input.click());
    input.onchange = async () => {
        const files = [...input.files];
        input.value = '';
        stop();
        add.disabled = true;
        try {
            for (const file of files) {
                if (clips.length >= RAJAN_SHORT_MOST.clips) throw new Error('You can join up to ' + RAJAN_SHORT_MOST.clips + ' videos.');
                status.textContent = 'Opening...';
                const video = await loadRajanStoryVideo(file);
                if (!view.isConnected) { URL.revokeObjectURL(video.src); return; }
                video.className = 'editor-source';
                sources.append(video);
                clips.push({file, video, from: 0, to: Math.min(video.duration, RAJAN_SHORT_MOST.seconds)});
            }
        } catch (error) { alert(error.message); }
        finally { status.textContent = ''; add.disabled = false; drawClips(); await still(); }
    };

    // ---------- Choices ----------
    const row = (title, names, current, pick) => {
        const box = element('div', null, 'short-choices');
        names.forEach(name => {
            const button = rajanSocialButton(name, async () => {
                box.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
                stop();
                pick(name);
                await still();
            });
            button.setAttribute('aria-pressed', String(name === current));
            box.append(button);
        });
        const part = element('div');
        part.append(element('h3', title), box);
        return part;
    };
    const effects = RAJAN_STORY_EFFECTS.map(([name]) => name);
    const words = element('input');
    words.maxLength = 80;
    words.placeholder = 'Text on the video';
    words.setAttribute('aria-label', 'Text on the video');
    words.oninput = () => { choice.text = words.value.trim(); void still(); };
    const inks = {White: '#ffffff', Aqua: '#22d3ee', Gold: '#fbbf24', Pink: '#f472b6', Black: '#000000'};
    const preview = rajanSocialButton('Play', async () => {
        if (running) { stop(); return still(); }
        if (!clips.length) throw new Error('Add a video first.');
        const run = running = {};
        // The button stays usable while it plays, so that it can stop again.
        play(context, clips.map(clip => clip.video), run).catch(error => alert(error.message)).finally(() => {
            if (running === run) running = null;
            preview.textContent = running ? 'Stop' : 'Play';
        });
        preview.textContent = 'Stop';
    });
    const done = rajanSocialButton('Make the video', make);
    done.className = 'primary';
    const screen = element('div', null, 'short-view');
    screen.append(canvas);
    view.append(screen, sources, preview, add, input, sum, list,
        row('Transition', RAJAN_SHORT_MOVES, choice.move, name => { choice.move = name; }),
        ...(filters ? [row('Filter', effects, effects[0], name => { choice.effect = effects.indexOf(name); paintColors(); })] : []),
        row('Speed', ['0.5x', '1x', '1.5x', '2x'], '1x', name => { choice.speed = parseFloat(name); paintSum(); }),
        row('Sound', ['On', 'Off'], 'On', name => { choice.sound = name === 'On'; }),
        element('h3', 'Text'), words,
        row('Colour of the text', Object.keys(inks), 'White', name => { choice.color = inks[name]; }),
        row('Place of the text', ['Top', 'Middle', 'Bottom'], choice.place, name => { choice.place = name; }),
        status, done, element('p', 'Making the video takes as long as the video itself. Use only videos and sound you may share.', 'muted note-hint'));
    const close = view.onclose;
    view.oncancel = event => { if (busy) event.preventDefault(); };
    view.onclose = () => {
        stop();
        clips.forEach(clip => URL.revokeObjectURL(clip.video.src));
        close();
    };
}
