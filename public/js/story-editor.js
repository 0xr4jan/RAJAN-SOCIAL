// Full-screen story editor. The photo or video, drawing, text and stickers become one 9:16
// picture or video; the caption and music are saved beside it.

const RAJAN_STORY_W = 720;
const RAJAN_STORY_H = 1280;
const RAJAN_STORY_COLORS = ['#ffffff', '#0c1014', '#ff3040', '#ff8a00', '#ffd60a', '#30c759', '#1ab8ff', '#4a5df9', '#b14cf5', '#ff6fae'];
const RAJAN_STORY_FONTS = [
    ['Classic', '700', 'system-ui, Roboto, sans-serif'],
    ['Serif', '600', 'Georgia, "Noto Serif", serif'],
    ['Typewriter', '600', '"Courier New", "Droid Sans Mono", monospace'],
    ['Script', '700', '"Dancing Script", "Brush Script MT", cursive'],
    ['Round', '800', '"Baloo 2", system-ui, sans-serif'],
    ['Thin', '300', 'system-ui, Roboto, sans-serif'],
    ['Elegant', 'italic 500', 'Georgia, "Noto Serif", serif']
];
// The first of each list are for everyone. The rest come with Premium.
const RAJAN_FREE_FONTS = 4, RAJAN_FREE_EFFECTS = 9;
const RAJAN_STORY_BACKS = [['Sunset', '#ff8a00', '#b5179e'], ['Ocean', '#22d3ee', '#1e3a8a'], ['Forest', '#a3e635', '#065f46'], ['Night', '#312e81', '#000000'], ['Gold', '#fde68a', '#92400e'], ['Candy', '#fbcfe8', '#a78bfa']];
const RAJAN_STORY_FRAMES = ['No frame', 'White', 'Gold', 'Neon', 'Film', 'Corners'];
const RAJAN_STORY_EMOJI = ['😂', '😍', '🥰', '😎', '🤩', '🥳', '😭', '😡', '🙏', '👍', '👏', '💪', '❤️', '💔', '🔥', '✨', '⭐', '🎉', '🎂', '🌹', '🌈', '☀️', '🌙', '⚡', '🎵', '📍', '✅', '💯'];
// Each effect is a colour matrix: red, green and blue rows with an offset.
const RAJAN_STORY_EFFECTS = [
    ['Normal', null],
    ['Vivid', [1.4, -.2, -.1, -8, -.12, 1.32, -.1, -8, -.12, -.2, 1.42, -8]],
    ['Warm', [1.1, .06, .04, 12, .02, .97, .02, 3, 0, .04, .84, 2]],
    ['Cool', [.88, 0, .04, -4, 0, 1, .04, 2, 0, .06, 1.14, 12]],
    ['Fade', [.78, .06, .04, 34, .05, .78, .05, 34, .05, .08, .74, 40]],
    ['Sepia', [.39, .77, .19, 0, .35, .69, .17, 0, .27, .53, .13, 0]],
    ['Mono', [.3, .59, .11, 0, .3, .59, .11, 0, .3, .59, .11, 0]],
    ['Noir', [.45, .88, .17, -50, .45, .88, .17, -50, .45, .88, .17, -50]],
    ['Rose', [1.08, .08, .04, 14, .02, .9, .04, 2, .06, .04, 1, 12]],
    ['Golden', [1.2, .1, 0, 14, .06, 1.02, 0, 6, 0, .04, .7, -6]],
    ['Cinema', [1.14, -.06, .02, -6, -.04, 1.06, .04, -4, .02, .1, 1.08, 8]],
    ['Mint', [.86, .06, .02, 2, .04, 1.1, .04, 10, .04, .1, .98, 8]],
    ['Dusk', [1.04, 0, .12, 6, 0, .84, .1, 0, .1, .06, 1.16, 14]],
    ['Retro', [.96, .16, .04, 18, .08, .86, .06, 14, .06, .1, .66, 22]],
    ['Ink', [-.3, -.59, -.11, 255, -.3, -.59, -.11, 255, -.3, -.59, -.11, 255]]
];

function rajanCanvas(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    return canvas;
}

function rajanStoryEffect(source, matrix) {
    const canvas = rajanCanvas(source.width, source.height);
    const context = canvas.getContext('2d');
    context.drawImage(source, 0, 0);
    if (!matrix) return canvas;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const {data} = pixels;
    const m = matrix;
    for (let i = 0; i < data.length; i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        data[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
        data[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
        data[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
    }
    context.putImageData(pixels, 0, 0);
    return canvas;
}

async function loadRajanStoryPhoto(file) {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode().catch(() => { throw new Error('This photo cannot be opened.'); });
        const scale = Math.min(1, 1440 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = rajanCanvas(image.naturalWidth * scale, image.naturalHeight * scale);
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally { URL.revokeObjectURL(url); }
}

// Opens a video file from the phone. The first frame is ready to draw when this returns.
async function loadRajanStoryVideo(file) {
    const video = document.createElement('video');
    const event = name => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('This video took too long to open.')), 20000);
        video.addEventListener(name, () => { clearTimeout(timer); resolve(); }, {once: true});
        video.addEventListener('error', () => { clearTimeout(timer); reject(new Error('This video cannot be opened. Try an MP4 video.')); }, {once: true});
    });
    video.playsInline = true;
    video.preload = 'auto';
    const ready = event('loadeddata');
    video.src = URL.createObjectURL(file);
    try {
        await ready;
        // Recordings without a stated length show it after a jump to the end.
        if (video.duration === Infinity) {
            const known = event('durationchange');
            video.currentTime = 1e7;
            await known;
            const back = event('seeked');
            video.currentTime = 0;
            await back;
        }
        if (!video.videoWidth || !Number.isFinite(video.duration)) throw new Error('This video cannot be opened. Try an MP4 video.');
        return video;
    } catch (error) {
        URL.revokeObjectURL(video.src);
        throw error;
    }
}

// Browsers record either kind. MP4 also plays on iPhones, so it comes first.
function rajanVideoType() {
    return window.MediaRecorder && ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp8,opus', 'video/mp4']
        .find(type => window.MediaRecorder.isTypeSupported(type));
}

// Plays the chosen part once and records what paint() draws, which takes as long as the part itself.
async function recordRajanStory(file, start, seconds, withSound, paint, onProgress) {
    const type = rajanVideoType();
    const canvas = rajanCanvas(576, 1024);
    if (!type || !canvas.captureStream) throw new Error('This browser cannot make story videos. Update it or use Chrome.');
    const video = await loadRajanStoryVideo(file);
    const stream = canvas.captureStream(30);
    let source;
    let onHide;
    try {
        if (withSound) {
            const audio = openRajanAudio();
            const out = audio.createMediaStreamDestination();
            source = audio.createMediaElementSource(video);
            source.connect(out);
            stream.addTrack(out.stream.getAudioTracks()[0]);
        } else video.muted = true;
        const context = canvas.getContext('2d');
        context.scale(576 / RAJAN_STORY_W, 1024 / RAJAN_STORY_H);
        if (start) {
            const moved = new Promise(resolve => video.addEventListener('seeked', resolve, {once: true}));
            video.currentTime = start;
            await moved;
        }
        paint(context, video);
        const recorder = new window.MediaRecorder(stream, {mimeType: type, videoBitsPerSecond: 1500000, audioBitsPerSecond: 64000});
        const chunks = [];
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        const stopped = new Promise((resolve, reject) => {
            recorder.onstop = resolve;
            recorder.onerror = () => reject(new Error('The video could not be made.'));
        });
        // A hidden page stops drawing, so the recording waits for the member to come back.
        onHide = () => {
            if (document.hidden) { video.pause(); if (recorder.state === 'recording') recorder.pause(); }
            else { if (recorder.state === 'paused') recorder.resume(); video.play().catch(() => {}); }
        };
        document.addEventListener('visibilitychange', onHide);
        recorder.start(1000);
        await video.play();
        await new Promise((resolve, reject) => {
            let last = 0;
            let moved = Date.now();
            const step = () => {
                try { paint(context, video); }
                catch (error) { return reject(error); }
                const done = video.currentTime - start;
                if (done !== last || document.hidden) { last = done; moved = Date.now(); }
                onProgress(Math.min(1, done / seconds));
                if (video.ended || done >= seconds) return resolve();
                if (Date.now() - moved > 10000) return reject(new Error('The video stopped playing. Try again.'));
                window.requestAnimationFrame(step);
            };
            step();
        });
        recorder.stop();
        await stopped;
        return new Blob(chunks, {type});
    } finally {
        if (onHide) document.removeEventListener('visibilitychange', onHide);
        video.pause();
        source?.disconnect();
        stream.getTracks().forEach(track => track.stop());
        URL.revokeObjectURL(video.src);
    }
}

async function openRajanStoryEditor(file) {
    const W = RAJAN_STORY_W;
    const H = RAJAN_STORY_H;
    const uid = rajanSocialUser().uid;
    const video = file.type.startsWith('video/') ? await loadRajanStoryVideo(file) : null;
    const original = video || await loadRajanStoryPhoto(file);
    // A video element is sized by the page, so its real size is kept here.
    if (video) Object.assign(video, {width: video.videoWidth, height: video.videoHeight});
    const seconds = video ? Math.min(RAJAN_CLIP, video.duration) : 0;
    let from = 0;
    let withSound = true;
    const fitted = original.height < original.width * 1.4;
    const cover = Math.max(W / original.width, H / original.height);
    const fit = Math.min(W * (fitted ? .84 : 1) / original.width, H * .68 / original.height);
    const photo = {x: W / 2, y: H / 2, s: fitted ? fit : cover, r: 0};
    const items = [];
    const strokes = [];
    const layer = rajanCanvas(W, H);
    let look = original;
    let effect = 0;
    let background = 'blur';
    let frame = 0;
    const premium = rajanIsPremium();
    let blurred;
    let selected = null;
    let drawing = null;
    let stroke = null;
    let music = null;
    let playing = null;
    let changed = false;
    let busy = false;

    const view = element('dialog', null, 'story-editor');
    view.setAttribute('aria-label', 'New story');
    const stage = element('div', null, 'editor-stage');
    const canvas = rajanCanvas(W, H);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Story preview');
    const context = canvas.getContext('2d');
    const measure = rajanCanvas(1, 1).getContext('2d');

    const iconButton = (label, icon, action, cls) => {
        const button = rajanSocialButton('', action);
        button.innerHTML = rajanIcon(icon);
        button.setAttribute('aria-label', label);
        if (cls) button.className = cls;
        return button;
    };

    // ---------- Picture ----------
    // Shrinking and enlarging in small steps blurs in every browser. A video repeats this for each frame.
    const blurSteps = [4, 8, 16, 32, 64, 32, 16, 8, 4].map(part => rajanCanvas(W / part, H / part));
    const paintBlur = source => {
        const scale = Math.max(W / original.width, H / original.height) / 4;
        const width = original.width * scale, height = original.height * scale;
        blurred = source;
        blurSteps.forEach((step, i) => {
            const smooth = step.getContext('2d');
            smooth.imageSmoothingQuality = 'high';
            if (i) smooth.drawImage(blurred, 0, 0, step.width, step.height);
            else withEffect(smooth, () => smooth.drawImage(source, (step.width - width) / 2, (step.height - height) / 2, width, height));
            blurred = step;
        });
        const shade = blurred.getContext('2d');
        shade.fillStyle = '#0c101433';
        shade.fillRect(0, 0, blurred.width, blurred.height);
    };
    // Photos are recoloured once. Video frames go through the same matrix as a canvas filter.
    const colors = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const withEffect = (target, draw) => {
        const filter = video && RAJAN_STORY_EFFECTS[effect][1] && 'filter' in target;
        if (filter) target.filter = 'url(#rajanStoryColors)';
        draw();
        if (filter) target.filter = 'none';
    };
    const paintLook = () => {
        const matrix = RAJAN_STORY_EFFECTS[effect][1];
        if (video) {
            const rows = matrix && [0, 4, 8].map(i => [...matrix.slice(i, i + 3), 0, matrix[i + 3] / 255].join(' ')).join(' ');
            colors.innerHTML = rows ? '<filter id="rajanStoryColors" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">' +
                '<feColorMatrix values="' + rows + ' 0 0 0 1 0"/></filter>' : '';
        } else look = rajanStoryEffect(original, matrix);
        paintBlur(look);
    };

    const setFont = (target, item) => {
        const [, weight, family] = RAJAN_STORY_FONTS[item.font];
        target.font = weight + ' ' + item.size + 'px ' + family;
        target.textAlign = 'center';
        target.textBaseline = 'middle';
    };
    // Splits long text into lines that fit the picture.
    const layout = item => {
        setFont(measure, item);
        const limit = W * .82;
        item.lines = [];
        for (const paragraph of item.text.split('\n')) {
            let line = '';
            for (const word of paragraph.split(' ')) {
                let rest = word;
                if (line && measure.measureText(line + ' ' + rest).width > limit) { item.lines.push(line); line = ''; }
                else if (line) rest = line + ' ' + rest;
                line = '';
                for (const letter of Array.from(rest)) {
                    if (line && measure.measureText(line + letter).width > limit) { item.lines.push(line); line = ''; }
                    line += letter;
                }
            }
            item.lines.push(line);
        }
        item.w = Math.max(...item.lines.map(line => measure.measureText(line).width)) + item.size * .7;
        item.h = item.lines.length * item.size * 1.25 + item.size * .3;
        return item;
    };
    const readable = color => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
        return r * .3 + g * .59 + b * .11 > 150 ? '#0c1014' : '#ffffff';
    };
    const box = (target, w, h, radius) => {
        target.beginPath();
        target.moveTo(-w / 2 + radius, -h / 2);
        target.arcTo(w / 2, -h / 2, w / 2, h / 2, radius);
        target.arcTo(w / 2, h / 2, -w / 2, h / 2, radius);
        target.arcTo(-w / 2, h / 2, -w / 2, -h / 2, radius);
        target.arcTo(-w / 2, -h / 2, w / 2, -h / 2, radius);
        target.closePath();
    };
    const place = (target, thing) => {
        target.translate(thing.x, thing.y);
        target.rotate(thing.r);
        target.scale(thing.s, thing.s);
    };
    const drawItem = (target, item) => {
        target.save();
        place(target, item);
        if (item.fill) {
            target.fillStyle = item.color;
            box(target, item.w, item.h, item.size * .3);
            target.fill();
        }
        setFont(target, item);
        target.fillStyle = item.fill ? readable(item.color) : item.color;
        if (!item.fill && !item.emoji) {
            target.shadowColor = '#0008';
            target.shadowBlur = 8;
        }
        item.lines.forEach((line, i) =>
            target.fillText(line, 0, (i - (item.lines.length - 1) / 2) * item.size * 1.25 + item.size * .04));
        target.restore();
    };
    const drawStroke = (target, line) => {
        target.save();
        target.lineCap = target.lineJoin = 'round';
        target.lineWidth = line.size;
        target.strokeStyle = target.fillStyle = line.color;
        if (line.pen === 'Marker') { target.globalAlpha = .45; target.lineWidth = line.size * 2; }
        if (line.pen === 'Eraser') { target.globalCompositeOperation = 'destination-out'; target.lineWidth = line.size * 2; }
        if (line.pen === 'Neon') { target.shadowColor = line.color; target.shadowBlur = line.size * 2; }
        target.beginPath();
        target.moveTo(...line.points[0]);
        line.points.slice(1).forEach((point, i) => {
            const from = line.points[i];
            target.quadraticCurveTo(...from, (from[0] + point[0]) / 2, (from[1] + point[1]) / 2);
        });
        target.lineTo(...line.points.at(-1));
        target.stroke();
        if (line.pen === 'Neon') {
            target.shadowBlur = 0;
            target.strokeStyle = '#ffffff';
            target.lineWidth = line.size * .4;
            target.stroke();
        }
        target.restore();
    };
    const paintLayer = () => {
        const target = layer.getContext('2d');
        target.clearRect(0, 0, W, H);
        strokes.forEach(line => drawStroke(target, line));
    };
    const paint = (target, source = look) => {
        if (video && background === 'blur' && (original.width * photo.s < W - 2 || original.height * photo.s < H - 2)) paintBlur(source);
        if (background === 'blur') {
            target.imageSmoothingQuality = 'high';
            target.drawImage(blurred, 0, 0, W, H);
        } else {
            target.fillStyle = background;
            if (Array.isArray(background)) {
                const colours = target.createLinearGradient(0, 0, W * .4, H);
                colours.addColorStop(0, background[1]);
                colours.addColorStop(1, background[2]);
                target.fillStyle = colours;
            }
            target.fillRect(0, 0, W, H);
        }
        target.save();
        place(target, photo);
        // Rounded corners while the photo sits inside the picture.
        if (original.width * photo.s < W - 2) {
            box(target, original.width, original.height, 24 / photo.s);
            target.clip();
        }
        withEffect(target, () => target.drawImage(source, -original.width / 2, -original.height / 2, original.width, original.height));
        target.restore();
        drawFrame(target);
        target.drawImage(layer, 0, 0);
        items.forEach(item => drawItem(target, item));
    };
    // Under the drawing and the text, so a frame never covers them.
    const drawFrame = target => {
        const name = RAJAN_STORY_FRAMES[frame];
        if (!frame) return;
        target.save();
        if (name === 'Film') {
            target.fillStyle = '#000000';
            target.fillRect(0, 0, 54, H);
            target.fillRect(W - 54, 0, 54, H);
            target.fillStyle = '#ffffff';
            for (let y = 20; y < H; y += 64) { target.fillRect(14, y, 26, 34); target.fillRect(W - 40, y, 26, 34); }
        } else if (name === 'Corners') {
            target.strokeStyle = '#ffffff';
            target.lineWidth = 8;
            for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                const left = x ? W - 36 : 36, top = y ? H - 36 : 36, dx = x ? -110 : 110, dy = y ? -110 : 110;
                target.beginPath();
                target.moveTo(left + dx, top);
                target.lineTo(left, top);
                target.lineTo(left, top + dy);
                target.stroke();
            }
        } else {
            target.strokeStyle = name === 'Gold' ? '#fbbf24' : name === 'Neon' ? '#22d3ee' : '#ffffff';
            target.lineWidth = name === 'White' ? 44 : 14;
            if (name === 'Neon') { target.shadowColor = '#22d3ee'; target.shadowBlur = 40; }
            const inset = name === 'White' ? 22 : 30;
            target.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
            if (name === 'Gold') { target.lineWidth = 4; target.strokeRect(48, 48, W - 96, H - 96); }
        }
        target.restore();
    };
    let queued = false;
    const redraw = () => {
        if (queued) return;
        queued = true;
        window.requestAnimationFrame(() => {
            queued = false;
            paint(context);
            if (!selected) return;
            context.save();
            place(context, selected);
            context.strokeStyle = '#ffffff';
            context.lineWidth = 3 / selected.s;
            context.setLineDash([12 / selected.s, 9 / selected.s]);
            box(context, selected.w + 12, selected.h + 12, 12);
            context.stroke();
            context.restore();
        });
    };
    const change = () => { changed = true; redraw(); };

    // ---------- Touch ----------
    const fingers = new Map();
    let target = null;
    let tap = null;
    const spot = event => {
        const area = canvas.getBoundingClientRect();
        return [(event.clientX - area.left) * W / area.width, (event.clientY - area.top) * H / area.height];
    };
    const hit = ([x, y]) => [...items].reverse().find(item => {
        const dx = x - item.x, dy = y - item.y;
        const along = (dx * Math.cos(item.r) + dy * Math.sin(item.r)) / item.s;
        const across = (dy * Math.cos(item.r) - dx * Math.sin(item.r)) / item.s;
        // Small stickers keep a finger-sized target.
        return Math.abs(along) < Math.max(item.w / 2, 40 / item.s) && Math.abs(across) < Math.max(item.h / 2, 40 / item.s);
    });
    const overBin = event => {
        const area = bin.getBoundingClientRect();
        return Math.hypot(event.clientX - area.left - area.width / 2, event.clientY - area.top - area.height / 2) < 46;
    };
    canvas.onpointerdown = event => {
        const point = spot(event);
        canvas.setPointerCapture?.(event.pointerId);
        fingers.set(event.pointerId, point);
        if (drawing) {
            if (fingers.size > 1) return;
            stroke = {...drawing, points: [point], id: event.pointerId};
            strokes.push(stroke);
            paintLayer();
            return change();
        }
        if (fingers.size === 1) {
            const item = hit(point);
            tap = {item, again: item && item === selected, x: event.clientX, y: event.clientY, time: Date.now()};
            target = item || photo;
            select(item || null);
        } else tap = null;
    };
    canvas.onpointermove = event => {
        const before = fingers.get(event.pointerId);
        if (!before) return;
        const point = spot(event);
        if (drawing) {
            if (stroke?.id !== event.pointerId) return;
            stroke.points.push(point);
            paintLayer();
            return redraw();
        }
        if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 8) return;
        tap = null;
        const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
        fingers.set(event.pointerId, point);
        if (!target) return;
        if (other) {
            const old = [before[0] - other[0], before[1] - other[1]];
            const now = [point[0] - other[0], point[1] - other[1]];
            const grow = Math.hypot(...now) / Math.max(1, Math.hypot(...old));
            const base = target === photo ? fit : 1;
            target.s = Math.max(base * .25, Math.min(base * 8, target.s * grow));
            target.r += Math.atan2(now[1], now[0]) - Math.atan2(old[1], old[0]);
            target.x += (point[0] - before[0]) / 2;
            target.y += (point[1] - before[1]) / 2;
            if (target === selected) size.value = target.s * 100;
        } else {
            target.x += point[0] - before[0];
            target.y += point[1] - before[1];
        }
        // Keep the centre inside the picture so nothing gets lost.
        target.x = Math.max(0, Math.min(W, target.x));
        target.y = Math.max(0, Math.min(H, target.y));
        const moving = target !== photo && !other;
        view.classList.toggle('moving', moving);
        bin.classList.toggle('ready', moving && overBin(event));
        change();
    };
    canvas.onpointerup = canvas.onpointercancel = event => {
        if (!fingers.delete(event.pointerId)) return;
        if (drawing) {
            if (stroke?.id === event.pointerId) { stroke = null; paintDrawing(); }
            return;
        }
        if (fingers.size) return;
        const drop = view.classList.contains('moving') && event.type === 'pointerup' && overBin(event);
        view.classList.remove('moving');
        bin.classList.remove('ready');
        if (drop) removeItem(target);
        else if (tap?.again && Date.now() - tap.time < 400 && !tap.item.emoji) editText(tap.item);
        target = tap = null;
    };

    // ---------- Selected text or sticker ----------
    const bin = element('div', null, 'editor-bin');
    bin.innerHTML = rajanIcon('close');
    const size = element('input');
    size.type = 'range';
    size.min = 30;
    size.max = 400;
    size.setAttribute('aria-label', 'Size');
    size.oninput = () => { if (selected) { selected.s = size.value / 100; change(); } };
    const editButton = rajanSocialButton('Edit', () => editText(selected));
    const selection = element('div', null, 'editor-row');
    selection.append(size, editButton, rajanSocialButton('Delete', () => removeItem(selected)));
    const select = item => {
        selected = item;
        selection.hidden = !item;
        if (item) {
            size.value = item.s * 100;
            editButton.hidden = !!item.emoji;
        }
        redraw();
    };
    const removeItem = item => {
        items.splice(items.indexOf(item), 1);
        select(null);
        change();
    };
    const addItem = item => {
        items.push(layout({x: W / 2, y: H * .42, s: 1, r: 0, font: 0, size: 60, color: '#ffffff', ...item}));
        select(items.at(-1));
        change();
    };

    const colorRow = (current, onPick) => {
        const row = element('div', null, 'editor-colors');
        const pick = color => row.querySelectorAll('button').forEach(button =>
            button.setAttribute('aria-pressed', String(button.dataset.color === color)));
        for (const color of RAJAN_STORY_COLORS) {
            const button = rajanSocialButton('', async () => { pick(color); onPick(color); });
            button.dataset.color = color;
            button.style.background = color;
            button.setAttribute('aria-label', 'Colour ' + color);
            row.append(button);
        }
        pick(current);
        return row;
    };
    const choiceRow = (names, current, onPick) => {
        const row = element('div', null, 'editor-choices');
        names.forEach(name => {
            const button = rajanSocialButton(name, async () => {
                row.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
                onPick(name);
            });
            button.setAttribute('aria-pressed', String(name === current));
            row.append(button);
        });
        return row;
    };

    // ---------- Text ----------
    function editText(item, start = {}) {
        const draft = {text: '', font: 0, color: '#ffffff', fill: false, ...start, ...item};
        const names = RAJAN_STORY_FONTS.map(([name]) => name).slice(0, premium ? undefined : RAJAN_FREE_FONTS);
        const cover = element('div', null, 'editor-text');
        const input = element('textarea');
        input.maxLength = 200;
        input.rows = 3;
        input.value = draft.text;
        input.placeholder = start.hint || 'Type something...';
        input.setAttribute('aria-label', 'Story text');
        const paintInput = () => {
            const [, weight, family] = RAJAN_STORY_FONTS[draft.font];
            input.style.fontFamily = family;
            input.style.fontWeight = weight.replace('italic ', '');
            input.style.fontStyle = weight.startsWith('italic') ? 'italic' : 'normal';
            input.style.color = draft.fill ? readable(draft.color) : draft.color;
            input.style.background = draft.fill ? draft.color : 'none';
            fill.setAttribute('aria-pressed', String(draft.fill));
        };
        const fill = rajanSocialButton('Background', async () => { draft.fill = !draft.fill; paintInput(); });
        const done = rajanSocialButton('Done', async () => {
            const text = input.value.trim();
            cover.remove();
            if (item) {
                if (!text) return removeItem(item);
                Object.assign(item, {text, font: draft.font, color: draft.color, fill: draft.fill});
                layout(item);
                return change();
            }
            // A sticker mark such as @ alone is not text yet.
            if (text && text !== start.text?.trim()) addItem({text, font: draft.font, color: draft.color, fill: draft.fill});
        });
        done.className = 'editor-done';
        const top = element('div', null, 'editor-row');
        top.append(fill, done);
        cover.append(top, choiceRow(names, names[draft.font], name => { draft.font = names.indexOf(name); paintInput(); }),
            colorRow(draft.color, color => { draft.color = color; paintInput(); }), input);
        paintInput();
        view.append(cover);
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
    }

    // ---------- Stickers ----------
    function openStickers() {
        const sheet = panel('Stickers');
        const label = (name, start) => rajanSocialButton(name, async () => {
            sheet.close();
            if (start.ready) addItem({text: start.text, fill: true, color: '#ffffff', size: 52});
            else editText(null, {fill: true, ...start});
        });
        const now = new Date();
        const labels = element('div', null, 'sticker-labels');
        labels.append(
            label('@ Mention', {text: '@', color: '#ff8a00', hint: '@username'}),
            label('# Hashtag', {text: '#', color: '#b14cf5', hint: '#hashtag'}),
            label('📍 Location', {text: '📍 ', color: '#ffffff', hint: 'Location'}),
            label('Time', {ready: true, text: now.toLocaleTimeString('en', {hour: 'numeric', minute: '2-digit'})}),
            label('Date', {ready: true, text: now.toLocaleDateString('en', {day: 'numeric', month: 'short', year: 'numeric'})}));
        const grid = element('div', null, 'sticker-grid');
        for (const emoji of RAJAN_STORY_EMOJI) {
            grid.append(rajanSocialButton(emoji, async () => { sheet.close(); addItem({text: emoji, emoji: true, size: 150}); }));
        }
        sheet.append(labels, grid);
    }

    // ---------- Music ----------
    const pill = element('div', null, 'editor-music');
    let trial = null;
    const setMusic = next => {
        if (!view.open) return;
        playing?.stop();
        playing = null;
        music = next;
        changed = true;
        pill.hidden = !music;
        pill.replaceChildren();
        if (!music) return;
        const open = rajanSocialButton('', openMusic);
        open.innerHTML = rajanIcon('music');
        open.append(element('span', music.name));
        open.setAttribute('aria-label', 'Change music: ' + music.name);
        pill.append(open, iconButton('Remove music', 'close', async () => setMusic(null)));
        playing = playRajanClip(music.buffer, music.start);
    };
    async function openMusic() {
        playing?.hold(true);
        // Both share one audio output, so the chosen tune would sound again with the first preview.
        playing?.mute(true);
        const sheet = panel('Music');
        const close = sheet.onclose;
        let turn = 0;
        sheet.onclose = () => {
            turn++;
            trial?.stop();
            trial = null;
            close();
            playing?.mute(false);
            if (view.open) playing?.hold(false);
        };
        const listen = (buffer, start) => { trial?.stop(); trial = playRajanClip(buffer, start); };
        const use = next => { trial?.stop(); trial = null; playing?.stop(); playing = null; sheet.close(); setMusic(next); };
        const time = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
        const list = element('div');
        list.append(element('h3', 'Social tunes'));
        for (const [tune, {name}] of Object.entries(RAJAN_TUNES)) {
            const row = element('div', null, 'rs-row');
            const play = rajanSocialButton('', async () => {
                const mine = ++turn;
                const buffer = await makeRajanTune(tune);
                if (mine === turn) listen(buffer, 0);
            });
            play.className = 'person';
            play.innerHTML = '<span class="tune-icon">' + rajanIcon('play') + '</span>';
            play.append(element('strong', name));
            play.setAttribute('aria-label', 'Play ' + name);
            const pick = rajanSocialButton('Use', async () => {
                turn++;
                use({name, tune, start: 0, buffer: await makeRajanTune(tune)});
            });
            pick.setAttribute('aria-label', 'Use ' + name);
            row.append(play, pick);
            list.append(row);
        }
        const input = element('input');
        input.type = 'file';
        input.accept = 'audio/*';
        input.hidden = true;
        const own = rajanSocialButton('Choose from phone', async () => input.click());
        own.className = 'primary';
        input.onchange = async () => {
            const sound = input.files[0];
            input.value = '';
            if (!sound) return;
            const name = (sound.name.replace(/\.[^.]*$/, '').trim() || 'My sound').slice(0, 60);
            await choosePart(own, name, () => readRajanSound(sound));
        };
        // Opens a recording and lets the member pick 15 seconds of it.
        const choosePart = async (button, name, load, credit) => {
            const text = button.textContent;
            const mine = ++turn;
            trial?.stop();
            trial = null;
            button.disabled = true;
            button.textContent = 'Opening...';
            try {
                const buffer = await load();
                if (mine !== turn) return;
                const from = element('input');
                from.type = 'range';
                from.min = 0;
                from.step = .5;
                from.max = Math.max(0, buffer.duration - RAJAN_CLIP);
                from.value = 0;
                from.setAttribute('aria-label', 'Start of the clip');
                const label = element('p', null, 'muted note-hint');
                const describe = () => {
                    label.textContent = time(+from.value) + ' to ' + time(Math.min(buffer.duration, +from.value + RAJAN_CLIP));
                };
                from.oninput = describe;
                from.onchange = () => listen(buffer, +from.value);
                describe();
                const pick = rajanSocialButton('Use this part', async () => {
                    const start = +from.value;
                    use({name, tune: 'own', start, buffer, credit, audio: await cutRajanClip(buffer, start)});
                });
                pick.className = 'primary';
                const chosen = element('div');
                chosen.append(element('h3', name));
                if (credit) chosen.append(element('p', credit.artist + ' · ' + credit.license, 'muted'));
                chosen.append(from, label, pick);
                sheet.append(chosen);
                own.hidden = note.hidden = list.hidden = library.hidden = true;
                listen(buffer, 0);
            } catch (error) { if (mine === turn) alert(error.message); }
            finally { button.disabled = false; button.textContent = text; }
        };

        const library = element('div', null, 'music-library');
        const form = element('form', null, 'music-search');
        const words = element('input');
        words.type = 'search';
        words.placeholder = 'Search free music';
        words.maxLength = 80;
        words.setAttribute('aria-label', 'Search free music');
        const go = element('button', 'Search');
        go.className = 'primary';
        form.append(words, go);
        const ideas = element('div', null, 'music-ideas');
        const found = element('div');
        const state = element('p', null, 'muted note-hint');
        state.setAttribute('role', 'status');
        const more = rajanSocialButton('Show more', async () => find(false));
        more.hidden = true;
        let asked = '';
        let next = 0;
        let search = 0;
        const find = async fresh => {
            const mine = ++search;
            if (fresh) { asked = words.value.trim(); next = 0; found.replaceChildren(); }
            if (!asked) return;
            list.hidden = true;
            more.hidden = true;
            state.textContent = 'Searching...';
            try {
                const result = await searchRajanMusic(asked, next);
                if (mine !== search) return;
                next = result.next;
                for (const track of result.tracks) {
                    const row = element('div', null, 'rs-row');
                    const play = rajanSocialButton('', async () => {
                        const mine = ++turn;
                        play.classList.add('loading');
                        try {
                            const buffer = await openRajanTrack(track);
                            if (mine === turn) listen(buffer, 0);
                        } finally { play.classList.remove('loading'); }
                    });
                    play.className = 'person';
                    play.innerHTML = '<span class="tune-icon">' + rajanIcon('play') + '</span>';
                    const about = element('span', null, 'track');
                    about.append(element('strong', track.name),
                        element('small', track.credit.artist + ' · ' + time(track.seconds) + ' · ' + track.credit.license));
                    play.append(about);
                    play.setAttribute('aria-label', 'Play ' + track.name);
                    const pick = rajanSocialButton('Use', async () => choosePart(pick, track.name, () => openRajanTrack(track), track.credit));
                    pick.setAttribute('aria-label', 'Use ' + track.name);
                    row.append(play, pick);
                    found.append(row);
                }
                state.textContent = found.children.length ? '' : 'No free music found for "' + asked + '". Try another word.';
                more.hidden = next === null || !result.tracks.length;
            } catch (error) { if (mine === search) state.textContent = error.message; }
        };
        form.onsubmit = event => { event.preventDefault(); words.blur(); find(true); };
        words.oninput = () => {
            if (words.value) return;
            search++;
            found.replaceChildren();
            state.textContent = '';
            more.hidden = true;
            list.hidden = false;
        };
        for (const idea of RAJAN_MUSIC_IDEAS)
            ideas.append(rajanSocialButton(idea, async () => { words.value = idea; await find(true); }));
        library.append(form, ideas, state, found, more);
        const note = element('p', 'Up to 15 seconds plays with your story. From your phone, use a sound you made or have permission to share. Search results come from Wikimedia Commons, and your story credits the artist.', 'muted note-hint');
        sheet.append(library, list, own, input, note);
    }

    // ---------- Drawing and effects ----------
    const undo = rajanSocialButton('Undo', async () => { strokes.pop(); paintLayer(); paintDrawing(); change(); });
    const paintDrawing = () => { undo.disabled = !strokes.length; };
    const tray = element('div', null, 'editor-tray');
    const closeTray = () => {
        drawing = null;
        view.classList.remove('busy');
        tray.replaceChildren();
        tray.hidden = true;
    };
    const openTray = (...rows) => {
        select(null);
        view.classList.add('busy');
        const done = rajanSocialButton('Done', async () => closeTray());
        done.className = 'editor-done';
        const top = element('div', null, 'editor-row');
        if (drawing) top.append(undo);
        top.append(done);
        tray.replaceChildren(top, ...rows);
        tray.hidden = false;
    };
    function openDrawing() {
        drawing = {pen: 'Pen', color: '#ff3040', size: 12};
        const width = element('input');
        width.type = 'range';
        width.min = 4;
        width.max = 48;
        width.value = drawing.size;
        width.setAttribute('aria-label', 'Brush size');
        width.oninput = () => { drawing.size = +width.value; };
        openTray(width, choiceRow(['Pen', 'Marker', 'Neon', 'Eraser'], 'Pen', pen => { drawing.pen = pen; }),
            colorRow(drawing.color, color => { drawing.color = color; }));
        // Rows disable a button while it runs, so set this after they exist.
        window.setTimeout(paintDrawing);
    }
    function openEffects() {
        const scale = 120 / Math.min(original.width, original.height);
        const small = rajanCanvas(120, 120);
        small.getContext('2d').drawImage(original, 60 - original.width * scale / 2, 60 - original.height * scale / 2,
            original.width * scale, original.height * scale);
        const row = element('div', null, 'editor-effects');
        RAJAN_STORY_EFFECTS.slice(0, premium ? undefined : RAJAN_FREE_EFFECTS).forEach(([name, matrix], i) => {
            const button = rajanSocialButton('', async () => {
                effect = i;
                row.querySelectorAll('button').forEach((other, n) => other.setAttribute('aria-pressed', String(n === i)));
                paintLook();
                change();
            });
            button.append(rajanStoryEffect(small, matrix), element('span', name));
            button.setAttribute('aria-pressed', String(i === effect));
            row.append(button);
        });
        openTray(row);
    }
    function openMore() {
        const sheet = panel(video ? 'Video and background' : 'Photo and background');
        const options = element('div', null, 'menu-list');
        const option = (label, action) => options.append(rajanSocialButton(label, async () => { sheet.close(); action(); change(); }));
        option('Fill the screen', () => Object.assign(photo, {x: W / 2, y: H / 2, r: 0, s: cover}));
        option(video ? 'Show the whole video' : 'Show the whole photo', () => Object.assign(photo, {x: W / 2, y: H / 2, r: 0, s: fit}));
        option('Blurred background', () => { background = 'blur'; });
        if (video) option(withSound ? 'Turn off the video\'s sound' : 'Turn on the video\'s sound', () => {
            withSound = !withSound;
            video.muted = !withSound;
        });
        sheet.append(options, element('h3', 'Background colour'), colorRow(background, color => { background = color; sheet.close(); change(); }));
        if (!premium) { sheet.append(element('p', 'Premium members also have coloured backgrounds, frames, more effects and letters.', 'muted note-hint')); return; }
        sheet.append(element('h3', 'Premium backgrounds'), choiceRow(RAJAN_STORY_BACKS.map(([name]) => name), Array.isArray(background) ? background[0] : '', name => {
            background = RAJAN_STORY_BACKS.find(([back]) => back === name);
            // A photo over the whole picture would hide it.
            Object.assign(photo, {x: W / 2, y: H / 2, r: 0, s: Math.min(fit, W * .84 / original.width)});
            sheet.close();
            change();
        }), element('h3', 'Premium frames'), choiceRow(RAJAN_STORY_FRAMES, RAJAN_STORY_FRAMES[frame], name => { frame = RAJAN_STORY_FRAMES.indexOf(name); sheet.close(); change(); }));
    }

    // ---------- Sharing ----------
    const picture = () => {
        const out = rajanCanvas(W, H);
        paint(out.getContext('2d'));
        for (let quality = .88; quality > .2; quality -= .08) {
            const data = out.toDataURL('image/jpeg', quality);
            if (data.length <= 700 * 1024) return data;
        }
        throw new Error('This picture is too large. Remove some drawing and try again.');
    };
    const share = async close => {
        if (busy) return false;
        // Firebase would wait for the connection without an answer.
        if (!navigator.onLine) throw new Error('No internet connection. Your story is still here.');
        busy = true;
        status.textContent = 'Sharing...';
        view.classList.add('sending');
        select(null);
        try {
            let clip;
            if (video) {
                playing?.hold(true);
                status.textContent = 'Preparing video...';
                video.pause();
                video.currentTime = from;
                await new Promise(resolve => video.addEventListener('seeked', resolve, {once: true}));
            }
            const still = picture();
            if (video) {
                const blob = await recordRajanStory(file, from, seconds, withSound, paint, done => {
                    status.textContent = 'Preparing video ' + Math.round(done * 100) + '%';
                });
                clip = {blob, seconds: Math.round(seconds * 10) / 10 || .1};
            }
            const whole = await saveStory(still, null, {
                video: clip,
                onProgress: done => { status.textContent = 'Uploading ' + Math.round(done * 100) + '%'; },
                caption: caption.value.trim(),
                music: music && {name: music.name, tune: music.tune, ...(music.credit && {credit: music.credit})},
                audio: music?.audio,
                close
            });
            didRajanDaily('story');
            view.close();
            if (document.getElementById('profileGrid')) await showProfile();
            else if (document.getElementById('notesList')) await renderRajanNotes();
            else await renderRajanStories();
            alert(whole ? (close ? 'Story sirf Close Friends ko 24 ghante tak dikhegi.' : 'Story share ho gayi! 24 ghante tak dikhegi.')
                : 'Story share ho gayi, par caption aur music save nahi hue. Iske liye Firebase ke naye rules chahiye.');
            return true;
        } finally {
            busy = false;
            status.textContent = '';
            view.classList.remove('sending');
            if (view.open) resume();
        }
    };
    const shareClose = async () => {
        let people;
        try { people = await rajanCloseFriendIds(); }
        catch (error) {
            throw error.code === 'permission-denied' ? new Error('Close Friends needs the latest Firebase rules.') : error;
        }
        // The story may have been discarded while the list was loading.
        if (!view.open) return false;
        if (people.length) return share(true);
        // An empty list would share the story with nobody.
        closeFriendsPanel();
    };
    function openShare() {
        const sheet = panel('Share');
        const options = element('div', null, 'menu-list');
        const option = (label, action) => options.append(rajanSocialButton(label, async () => { sheet.close(); await action(); }));
        option('Your story', () => share(false));
        option('Your story, then send it to someone', async () => {
            if (await share(false)) sendRajanLink('story', uid, 'Send story', 'My story');
        });
        option('Close Friends', shareClose);
        option('Edit Close Friends list', closeFriendsPanel);
        sheet.append(options);
    }

    const leave = () => { if (!busy && (!changed && !caption.value || confirm('Discard this story?'))) view.close(); };
    const tools = element('div', null, 'editor-tools');
    tools.append(iconButton('Text', 'text', async () => editText()), iconButton('Stickers', 'sticker', async () => openStickers()),
        iconButton('Music', 'music', openMusic), iconButton('Draw', 'brush', async () => openDrawing()),
        ...(video && !('filter' in context) ? [] : [iconButton('Effects', 'effects', async () => openEffects())]), iconButton('Photo and background', 'down', async () => openMore()));
    const caption = element('input', null, 'editor-caption');
    caption.maxLength = 200;
    caption.placeholder = 'Add a caption...';
    caption.setAttribute('aria-label', 'Caption');
    caption.autocomplete = 'off';
    const mine = rajanSocialButton('', () => share(false));
    mine.innerHTML = rajanMyAvatar();
    mine.append('Your story');
    const friends = rajanSocialButton('', shareClose);
    friends.innerHTML = '<i class="close-mark">' + rajanIcon('star', true) + '</i>';
    friends.append('Close Friends');
    const bar = element('div', null, 'editor-share');
    bar.append(mine, friends, iconButton('Share options', 'next', async () => openShare(), 'editor-next'));
    const status = element('p', null, 'editor-status');
    status.setAttribute('role', 'status');
    // Plays the chosen part again and again behind the text and stickers.
    const resume = () => {
        if (!video) return;
        playing?.hold(false);
        video.play().catch(() => {});
        const frame = () => {
            if (!view.open || busy) return;
            if (video.ended || video.currentTime >= from + seconds || video.currentTime < from - .5) {
                video.currentTime = from;
                video.play().catch(() => {});
            }
            redraw();
            window.requestAnimationFrame(frame);
        };
        frame();
    };
    const trim = element('label', null, 'editor-trim');
    if (video && video.duration > RAJAN_CLIP + .5) {
        const time = value => Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0');
        const slider = element('input');
        const label = element('span');
        slider.type = 'range';
        slider.min = 0;
        slider.max = video.duration - RAJAN_CLIP;
        slider.step = .1;
        slider.value = 0;
        slider.setAttribute('aria-label', 'Part of the video');
        slider.oninput = () => {
            from = +slider.value;
            changed = true;
            video.currentTime = from;
            label.textContent = time(from) + ' to ' + time(from + RAJAN_CLIP);
        };
        label.textContent = '0:00 to ' + time(RAJAN_CLIP);
        trim.append(slider, label);
    } else trim.hidden = true;
    pill.hidden = selection.hidden = tray.hidden = true;
    stage.append(canvas, iconButton('Back', 'back', async () => leave(), 'editor-back'), pill, tools, bin, selection, tray, status);
    if (video) {
        // Browsers decode a video only while it is part of the page.
        video.className = 'editor-source';
        colors.setAttribute('class', 'editor-source');
        stage.prepend(video, colors);
    }
    view.append(stage, trim, caption, bar);
    globalThis.rajanStudio?.storyTools(caption);

    const onHide = () => {
        if (busy && video) return;
        (trial || playing)?.hold(document.hidden);
        if (document.hidden) video?.pause();
        else video?.play().catch(() => {});
    };
    document.addEventListener('visibilitychange', onHide);
    view.oncancel = event => {
        event.preventDefault();
        // While a text is being typed, Back only finishes the text.
        const done = view.querySelector('.editor-text .editor-done');
        if (done) done.click();
        else leave();
    };
    view.onclose = () => {
        playing?.stop();
        if (video) {
            video.pause();
            URL.revokeObjectURL(video.src);
        }
        document.removeEventListener('visibilitychange', onHide);
        document.body.classList.remove('story-editing');
        view.remove();
    };
    paintLook();
    paint(context);
    document.body.append(view);
    document.body.classList.add('story-editing');
    view.showModal();
    resume();
}
