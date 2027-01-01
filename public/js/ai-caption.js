// Caption ideas from AI for a photo or a Short, and the AI Assistant that helps to write a post.
// Both work only when the member asks.
// The Edge Function in supabase/functions/ai-caption keeps the AI account and the daily limits.
// Loaded before app.js, because the post forms are drawn with rajanAiCaption().

const RAJAN_AI_ERRORS = {
    login: 'Dobara Login karein.',
    verify: 'Pehle apna email verify karein.',
    limit: 'Aaj ke 15 AI jawab poore ho gaye. Kal phir try karein.',
    full: 'Aaj sabke AI jawab poore ho gaye. Kal phir try karein.',
    busy: 'Thodi der baad try karein.',
    none: 'AI is par caption nahi de paya. Apna caption likhein.'
};
let rajanAiReady = null;

function rajanAiCaption(kind) {
    return `<button type="button" class="ai-open" hidden onclick="openRajanAssistant('${kind}')">${rajanIcon('star')}AI Assistant se idea ya text banwayein</button>
      <div class="ai-caption" data-kind="${kind}" hidden>
        <div class="ai-ask"><span>AI caption</span>
          <button type="button" lang="hi" onclick="askRajanAi(this,'hi')">हिंदी</button>
          <button type="button" lang="en" onclick="askRajanAi(this,'en')">English</button></div>
        <p class="reel-note" role="status"></p>
        <div class="ai-ideas"></div>
      </div>`;
}

// The buttons stay hidden until the function is set up. A failed check is tried again next time.
function rajanAiIsReady() {
    rajanAiReady ||= fetch(RAJAN_STORAGE_ORIGIN + '/functions/v1/ai-caption', {redirect: 'error', signal: AbortSignal.timeout(10000)})
        .then(response => response.json()).then(({ready}) => ready === true)
        .catch(() => false).then(ready => { if (!ready) rajanAiReady = null; return ready; });
    return rajanAiReady;
}

// Called when a post form opens.
async function offerRajanAssistant() {
    if (await rajanAiIsReady()) document.querySelectorAll('.ai-open').forEach(button => { button.hidden = false; });
}

const rajanAiFile = kind => document.getElementById(kind === 'short' ? 'rajanReelFile' : 'media')?.files?.[0];

document.addEventListener('change', async ({target}) => {
    const kind = {media: 'photo', rajanReelFile: 'short'}[target.id];
    const box = kind && document.querySelector(`.ai-caption[data-kind="${kind}"]`);
    if (!box) return;
    // Ideas for the picture before do not fit this one.
    box.querySelector('.ai-ideas').replaceChildren();
    box.querySelector('p').textContent = '';
    const ready = target.files?.length > 0 && await rajanAiIsReady();
    box.hidden = !ready || !rajanAiFile(kind);
});

function rajanAiPicture(source, width, height, side) {
    const scale = Math.min(1, side / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    // A new picture has none of the file's hidden details, such as the place where it was taken.
    return canvas.toDataURL('image/jpeg', .7).split(',')[1];
}

function rajanAiEvent(target, name, start) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 15000);
        const end = done => () => { clearTimeout(timer); done(); };
        target.addEventListener(name, end(resolve), {once: true});
        target.addEventListener('error', end(() => reject(new Error('unreadable'))), {once: true});
        start();
    });
}

// Three small frames show a video well enough, and the video itself stays on the phone.
async function rajanAiFrames(url) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    try {
        await rajanAiEvent(video, 'loadeddata', () => { video.src = url; video.load(); });
        const frames = [];
        // Some recorded videos do not say how long they are.
        for (const part of Number.isFinite(video.duration) ? [.1, .5, .85] : [0]) {
            if (part) await rajanAiEvent(video, 'seeked', () => { video.currentTime = video.duration * part; });
            frames.push(rajanAiPicture(video, video.videoWidth, video.videoHeight, 512));
        }
        return frames;
    } finally {
        video.removeAttribute('src');
        video.load();
    }
}

async function rajanAiPictures(kind, file) {
    const url = URL.createObjectURL(file);
    try {
        if (kind === 'short') return await rajanAiFrames(url);
        const image = new Image();
        await rajanAiEvent(image, 'load', () => { image.src = url; });
        return [rajanAiPicture(image, image.naturalWidth, image.naturalHeight, 768)];
    } finally {
        URL.revokeObjectURL(url);
    }
}

function rajanAiAllowed(user) {
    const key = 'rajan_ai_ok:' + user.uid;
    if (localStorage.getItem(key)) return true;
    if (!confirm('AI caption ke liye aapki photo (ya Short ki 3 tasveerein) aur caption mein likhe shabd Cloudflare company ke AI ko bheje jayenge. ' +
        'Yeh tabhi hota hai jab aap yeh button dabate hain.\n\nKya aap bhejna chahte hain?')) return false;
    localStorage.setItem(key, '1');
    return true;
}

async function askRajanAi(button, language) {
    const box = button.closest('.ai-caption'), {kind} = box.dataset;
    const status = box.querySelector('p'), buttons = box.querySelectorAll('.ai-ask button');
    const input = document.getElementById(kind === 'short' ? 'rajanReelCaption' : 'caption');
    const user = auth.currentUser, file = rajanAiFile(kind);
    if (!user || !input) return;
    if (!file) { status.textContent = 'Pehle photo ya video chunein.'; return; }
    if (!rajanAiAllowed(user)) return;
    // Typed words are the topic. An idea that was tapped before is not.
    const ideas = box.querySelector('.ai-ideas');
    const own = [...ideas.children].some(idea => idea.dataset.text === input.value) ? ideas.dataset.own || '' : input.value.trim();

    buttons.forEach(item => { item.disabled = true; });
    status.textContent = 'AI caption soch raha hai...';
    try {
        let pictures;
        try { pictures = await rajanAiPictures(kind, file); }
        catch (error) { console.warn('AI caption picture:', error); status.textContent = 'Yeh file AI ke liye khul nahi payi.'; return; }
        const response = await fetch(RAJAN_STORAGE_ORIGIN + '/functions/v1/ai-caption', {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
            headers: {Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json'},
            body: JSON.stringify({kind, language, pictures, hint: own.slice(0, 300)})
        });
        const result = await response.json();
        // Another picture was chosen while the AI was looking at this one.
        if (rajanAiFile(kind) !== file) { status.textContent = ''; return; }
        if (!Array.isArray(result.captions)) {
            status.textContent = RAJAN_AI_ERRORS[result.error] || 'AI abhi nahi chal raha. Apna caption likhein.';
            return;
        }
        showRajanAiIdeas(ideas, input, result.captions, own, language);
        status.textContent = 'AI ke sujhaav. Pasand wala dabayein aur Share se pehle padh lein. Aaj ' + result.left + ' baar aur.';
    } catch (error) {
        console.warn('AI caption:', error);
        status.textContent = 'AI se jawab nahi aaya. Internet dekhkar dobara try karein.';
    } finally {
        buttons.forEach(item => { item.disabled = false; });
    }
}

function showRajanAiIdeas(ideas, input, captions, own, language) {
    ideas.dataset.own = own;
    const add = (text, label) => {
        const idea = document.createElement('button');
        idea.type = 'button';
        idea.dataset.text = text;
        idea.textContent = label || text;
        idea.onclick = () => {
            input.value = text;
            // The draft is saved as if the member had typed it.
            input.dispatchEvent(new Event('input', {bubbles: true}));
            for (const other of ideas.children) other.setAttribute('aria-pressed', other === idea);
        };
        ideas.append(idea);
        return idea;
    };
    ideas.replaceChildren();
    captions.forEach(text => { add(text).lang = language; });
    // What the member wrote is never lost.
    if (own) add(own, 'Mera likha: ' + own);
}

// ================= AI ASSISTANT =================

const RAJAN_AI_TASKS = {
    ideas: ['Post ke idea', 'Kis baare mein post karna hai? Jaise: chai, cricket, meri dukaan'],
    write: ['Text likho', 'Post kis baare mein hai? Jaise: aaj dost ke saath pahadon par gaye'],
    better: ['Mera text sudharo', 'Apna likha hua yahan dalein'],
    tags: ['Hashtag', 'Post kis baare mein hai?']
};

const rajanAiInput = kind => document.getElementById(kind === 'short' ? 'rajanReelCaption' : 'caption');

function openRajanAssistant(kind) {
    const view = panel('AI Assistant'), caption = rajanAiInput(kind);
    const tasks = element('div', null, 'ai-tasks'), input = element('textarea'), ask = element('div', null, 'ai-ask');
    const status = element('p', null, 'reel-note'), answers = element('div', null, 'ai-answers');
    let task, asking = false;
    input.maxLength = 500;
    input.id = 'aiTopic';
    // Keeps a half-typed topic from counting as a change that would be lost.
    input.defaultValue = input.value = (caption?.value || '').trim().slice(0, 500);
    status.setAttribute('role', 'status');
    const choose = name => {
        task = name;
        input.placeholder = RAJAN_AI_TASKS[name][1];
        input.setAttribute('aria-label', RAJAN_AI_TASKS[name][1]);
        for (const button of tasks.children) button.setAttribute('aria-pressed', button.dataset.task === name);
    };
    for (const [name, [label]] of Object.entries(RAJAN_AI_TASKS)) {
        const button = element('button', label);
        button.type = 'button';
        button.dataset.task = name;
        button.onclick = () => choose(name);
        tasks.append(button);
    }
    ask.append(element('span', 'AI se pucho'));
    for (const [language, label] of [['hi', 'हिंदी'], ['en', 'English']]) {
        const button = element('button', label);
        button.type = 'button';
        button.lang = language;
        button.onclick = () => send(language);
        ask.append(button);
    }
    async function send(language) {
        const user = auth.currentUser, text = input.value.trim(), asked = task;
        if (!user || asking) return;
        if (!text) { status.textContent = 'Pehle upar kuch likhein.'; input.focus(); return; }
        if (!rajanAssistantAllowed(user)) return;
        asking = true;
        ask.querySelectorAll('button').forEach(button => { button.disabled = true; });
        status.textContent = 'AI soch raha hai...';
        try {
            const response = await fetch(RAJAN_STORAGE_ORIGIN + '/functions/v1/ai-caption', {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60000),
                headers: {Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json'},
                body: JSON.stringify({task: asked, text, language})
            });
            const result = await response.json();
            if (!Array.isArray(result.answers)) {
                status.textContent = result.error === 'none' ? 'AI is par madad nahi kar paya. Post ka topic likhkar dekhein.'
                    : RAJAN_AI_ERRORS[result.error] || 'AI abhi nahi chal raha. Thodi der baad try karein.';
                return;
            }
            answers.replaceChildren(...result.answers.map(answer => card(answer, asked, language)));
            status.textContent = 'AI ke jawab galat ho sakte hain, post se pehle padh lein. Aaj ' + result.left + ' baar aur.';
        } catch (error) {
            console.warn('AI Assistant:', error);
            status.textContent = 'AI se jawab nahi aaya. Internet dekhkar dobara try karein.';
        } finally {
            asking = false;
            ask.querySelectorAll('button').forEach(button => { button.disabled = false; });
        }
    }
    function card(answer, from, language) {
        const box = element('div', null, 'ai-answer'), row = element('div'), text = element('p', answer);
        text.lang = from === 'tags' ? 'en' : language;
        if (from === 'ideas') row.append(rajanSocialButton('Is par text likho', () => {
            input.value = answer.slice(0, 500);
            choose('write');
            return send(language);
        }));
        else row.append(rajanSocialButton(from === 'tags' ? 'Caption mein jodein' : 'Caption mein lagayein', () => useRajanAnswer(kind, answer, from) && view.close()));
        row.append(rajanSocialButton('Copy', async button => {
            await navigator.clipboard.writeText(answer);
            button.textContent = 'Copy ho gaya';
        }));
        box.append(text, row);
        return box;
    }
    view.append(tasks, input, ask, status, answers);
    choose(input.value ? 'better' : 'ideas');
}

// Hashtags go after what is there. Other text takes its place, after a question.
function useRajanAnswer(kind, answer, from) {
    const caption = rajanAiInput(kind);
    if (!caption) return false;
    const old = caption.value.trim(), next = from === 'tags' && old ? old + '\n' + answer : answer;
    if (next.length > caption.maxLength) { alert('Caption bahut lamba ho jayega. Pehle use chhota karein.'); return false; }
    if (from !== 'tags' && old && !confirm('Caption mein jo likha hai uski jagah yeh text lagayein?')) return false;
    caption.value = next;
    // The draft is saved as if the member had typed it.
    caption.dispatchEvent(new Event('input', {bubbles: true}));
    return true;
}

function rajanAssistantAllowed(user) {
    const key = 'rajan_ai_text_ok:' + user.uid;
    if (localStorage.getItem(key)) return true;
    if (!confirm('AI Assistant mein aap jo likhte hain woh Cloudflare company ke AI ko bheja jayega, aapke naam ya email ke bina. ' +
        'Password, phone number ya niji baatein na likhein.\n\nKya aap bhejna chahte hain?')) return false;
    localStorage.setItem(key, '1');
    return true;
}
