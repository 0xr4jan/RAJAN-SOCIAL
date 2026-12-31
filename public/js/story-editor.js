// Full-screen story editor. The photo, drawing, text and stickers become one 9:16 picture;
// the caption and music are saved beside it.

const RAJAN_STORY_W = 720;
const RAJAN_STORY_H = 1280;
const RAJAN_STORY_COLORS = ['#ffffff', '#0c1014', '#ff3040', '#ff8a00', '#ffd60a', '#30c759', '#1ab8ff', '#4a5df9', '#b14cf5', '#ff6fae'];
const RAJAN_STORY_FONTS = [
    ['Classic', '700', 'system-ui, Roboto, sans-serif'],
    ['Serif', '600', 'Georgia, "Noto Serif", serif'],
    ['Typewriter', '600', '"Courier New", "Droid Sans Mono", monospace'],
    ['Script', '700', '"Dancing Script", "Brush Script MT", cursive']
];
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
    ['Rose', [1.08, .08, .04, 14, .02, .9, .04, 2, .06, .04, 1, 12]]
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

async function openRajanStoryEditor(file) {
    const W = RAJAN_STORY_W;
    const H = RAJAN_STORY_H;
    const uid = rajanSocialUser().uid;
    const original = await loadRajanStoryPhoto(file);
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
    const paintLook = () => {
        look = rajanStoryEffect(original, RAJAN_STORY_EFFECTS[effect][1]);
        // Shrinking and enlarging in small steps blurs in every browser.
        const scale = Math.max(W / look.width, H / look.height);
        blurred = rajanCanvas(W, H);
        blurred.getContext('2d').drawImage(look, (W - look.width * scale) / 2, (H - look.height * scale) / 2, look.width * scale, look.height * scale);
        for (const part of [2, 4, 8, 16, 32, 64, 32, 16, 8, 4]) {
            const step = rajanCanvas(W / part, H / part);
            const smooth = step.getContext('2d');
            smooth.imageSmoothingQuality = 'high';
            smooth.drawImage(blurred, 0, 0, step.width, step.height);
            blurred = step;
        }
        const shade = blurred.getContext('2d');
        shade.fillStyle = '#0c101433';
        shade.fillRect(0, 0, blurred.width, blurred.height);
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
    const paint = target => {
        if (background === 'blur') {
            target.imageSmoothingQuality = 'high';
            target.drawImage(blurred, 0, 0, W, H);
        } else {
            target.fillStyle = background;
            target.fillRect(0, 0, W, H);
        }
        target.save();
        place(target, photo);
        // Rounded corners while the photo sits inside the picture.
        if (look.width * photo.s < W - 2) {
            box(target, look.width, look.height, 24 / photo.s);
            target.clip();
        }
        target.drawImage(look, -look.width / 2, -look.height / 2);
        target.restore();
        target.drawImage(layer, 0, 0);
        items.forEach(item => drawItem(target, item));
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
        const names = RAJAN_STORY_FONTS.map(([name]) => name);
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
            input.style.fontWeight = weight;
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
    const setMusic = next => {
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
        const sheet = panel('Music');
        const close = sheet.onclose;
        let trial = null;
        let turn = 0;
        sheet.onclose = () => {
            turn++;
            trial?.stop();
            close();
            if (view.open) playing?.hold(false);
        };
        const listen = (buffer, start) => { trial?.stop(); trial = playRajanClip(buffer, start); };
        const use = next => { trial?.stop(); trial = null; playing?.stop(); playing = null; sheet.close(); setMusic(next); };
        const list = element('div');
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
            own.disabled = true;
            own.textContent = 'Opening...';
            const mine = ++turn;
            try {
                const buffer = await readRajanSound(sound);
                if (mine !== turn) return;
                const name = (sound.name.replace(/\.[^.]*$/, '').trim() || 'My sound').slice(0, 60);
                const from = element('input');
                from.type = 'range';
                from.min = 0;
                from.step = .5;
                from.max = Math.max(0, buffer.duration - RAJAN_CLIP);
                from.value = 0;
                from.setAttribute('aria-label', 'Start of the clip');
                const time = seconds => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
                const label = element('p', null, 'muted note-hint');
                const describe = () => {
                    label.textContent = time(+from.value) + ' to ' + time(Math.min(buffer.duration, +from.value + RAJAN_CLIP));
                };
                from.oninput = describe;
                from.onchange = () => listen(buffer, +from.value);
                describe();
                const pick = rajanSocialButton('Use this part', async () => {
                    const start = +from.value;
                    use({name, tune: 'own', start, buffer, audio: await cutRajanClip(buffer, start)});
                });
                pick.className = 'primary';
                list.replaceChildren(element('h3', name), from, label, pick);
                own.hidden = note.hidden = true;
                listen(buffer, 0);
            } catch (error) { alert(error.message); }
            finally { own.disabled = false; own.textContent = 'Choose from phone'; }
        };
        const note = element('p', 'Up to 15 seconds plays with your story. Use a sound you made or have permission to share.', 'muted note-hint');
        sheet.append(own, input, note, list);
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
        RAJAN_STORY_EFFECTS.forEach(([name, matrix], i) => {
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
        const sheet = panel('Photo and background');
        const options = element('div', null, 'menu-list');
        const option = (label, action) => options.append(rajanSocialButton(label, async () => { sheet.close(); action(); change(); }));
        option('Fill the screen', () => Object.assign(photo, {x: W / 2, y: H / 2, r: 0, s: cover}));
        option('Show the whole photo', () => Object.assign(photo, {x: W / 2, y: H / 2, r: 0, s: fit}));
        option('Blurred background', () => { background = 'blur'; });
        sheet.append(options, element('h3', 'Background colour'), colorRow(background, color => { background = color; sheet.close(); change(); }));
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
        busy = true;
        view.classList.add('sending');
        try {
            const whole = await saveStory(picture(), null, {
                caption: caption.value.trim(),
                music: music && {name: music.name, tune: music.tune},
                audio: music?.audio,
                close
            });
            view.close();
            if (document.getElementById('profileGrid')) await showProfile();
            else if (document.getElementById('notesList')) await renderRajanNotes();
            else await renderRajanStories();
            alert(whole ? (close ? 'Story sirf Close Friends ko 24 ghante tak dikhegi.' : 'Story share ho gayi! 24 ghante tak dikhegi.')
                : 'Story share ho gayi, par caption aur music save nahi hue. Iske liye Firebase ke naye rules chahiye.');
            return true;
        } finally {
            busy = false;
            view.classList.remove('sending');
        }
    };
    const shareClose = async () => {
        let people;
        try { people = await rajanCloseFriendIds(); }
        catch (error) {
            throw error.code === 'permission-denied' ? new Error('Close Friends needs the latest Firebase rules.') : error;
        }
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
        iconButton('Effects', 'effects', async () => openEffects()), iconButton('Photo and background', 'down', async () => openMore()));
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
    pill.hidden = selection.hidden = tray.hidden = true;
    stage.append(canvas, iconButton('Back', 'back', async () => leave(), 'editor-back'), pill, tools, bin, selection, tray);
    view.append(stage, caption, bar);

    const onHide = () => playing?.hold(document.hidden);
    document.addEventListener('visibilitychange', onHide);
    view.oncancel = event => { event.preventDefault(); leave(); };
    view.onclose = () => {
        playing?.stop();
        document.removeEventListener('visibilitychange', onHide);
        document.body.classList.remove('story-editing');
        view.remove();
    };
    paintLook();
    paint(context);
    document.body.append(view);
    document.body.classList.add('story-editing');
    view.showModal();
}
