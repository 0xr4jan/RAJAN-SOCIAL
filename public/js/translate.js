// Translates captions, comments and chat messages into the member's language, only when they ask for it.
// translate-worker.js does it on the phone: no text goes to a server. What is downloaded are the language files
// (translate-models.js), once for each language. Choices are kept on the phone, because the files are there too.

const RAJAN_LANGUAGES = {
    en: ['English', 'English'], hi: ['Hindi', 'हिन्दी'], bn: ['Bengali', 'বাংলা'], mr: ['Marathi', 'मराठी'], ta: ['Tamil', 'தமிழ்'],
    te: ['Telugu', 'తెలుగు'], gu: ['Gujarati', 'ગુજરાતી'], kn: ['Kannada', 'ಕನ್ನಡ'], ml: ['Malayalam', 'മലയാളം'], ur: ['Urdu', 'اردو'],
    ar: ['Arabic', 'العربية'], es: ['Spanish', 'Español'], fr: ['French', 'Français'], de: ['German', 'Deutsch'],
    pt: ['Portuguese', 'Português'], it: ['Italian', 'Italiano'], ru: ['Russian', 'Русский'], tr: ['Turkish', 'Türkçe'],
    id: ['Indonesian', 'Bahasa Indonesia'], vi: ['Vietnamese', 'Tiếng Việt'], th: ['Thai', 'ไทย'], ja: ['Japanese', '日本語'],
    ko: ['Korean', '한국어'], zh: ['Chinese', '中文']
};
const RAJAN_ENGINE = 'translate-engine.bin?engine=0.4.9', RAJAN_ENGINE_BYTES = 1822309;

// {to, off, chats: [ids that are translated by themselves]}
function rajanTranslateChoices() {
    const uid = auth.currentUser?.uid;
    if (!uid) return {};
    try { return JSON.parse(localStorage.getItem('rajan_translate:' + uid)) || {}; } catch { return {}; }
}
function saveRajanTranslateChoices(change) {
    const uid = auth.currentUser?.uid;
    if (uid) localStorage.setItem('rajan_translate:' + uid, JSON.stringify({...rajanTranslateChoices(), ...change}));
}
const canRajanTranslate = () => !!(window.Worker && window.caches && window.WebAssembly && window.DecompressionStream);
function rajanMyLanguage() {
    const {to} = rajanTranslateChoices();
    if (Object.hasOwn(RAJAN_LANGUAGES, to || '')) return to;
    return (navigator.languages || []).map(name => name.slice(0, 2).toLowerCase()).find(code => Object.hasOwn(RAJAN_LANGUAGES, code)) || 'en';
}

// ================= WHICH LANGUAGE =================

const RAJAN_SCRIPTS = [['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'], ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'],
    ['th', 'Thai'], ['ko', 'Hangul'], ['ru', 'Cyrillic'], ['hi', 'Devanagari'], ['ur', 'Arabic'], ['ja', 'Hiragana'], ['ja', 'Katakana'],
    ['zh', 'Han'], ['latin', 'Latin']].map(([code, name]) => [code, new RegExp('\\p{Script=' + name + '}', 'gu')]);
// Frequent words of the languages that share the Latin letters. Hinglish is known so that it is not taken for English:
// there are no language files for Hindi in Latin letters.
const RAJAN_TRANSLATE_WORDS = Object.entries({
    hinglish: 'hai hain ho hoon kya nahi nahin nhi bhai bhaiya mera meri mere tera teri tere tum tumhara aap apna apne kaise kaisa kaisi kar karo karna raha rahe rahi rha rhe kyu kyun kyon kahan kaha kab acha accha achha achhi bahut bohot bhut yaar yar haan han mai mein hum ko ki ka ke se par pe aur abhi kal aaj theek thik jao aao dekho bolo matlab sab kuch koi wala wali gaya gayi diya liya chahiye toh bhi ye yeh wo woh ji mast namaste shukriya dost pyaar pyar ghar khana milte hoga hua',
    en: 'the is are am you i my and to of in for this that was it with have has what how where who when why not so we be do did does at on your a an good love nice night morning happy thanks thank please hello hi hey very will can from all new see best great beautiful welcome me he she they',
    es: 'el la los las de que y en un una es por con para no se lo como más pero muy hola gracias estoy está eres tu te mi amor buenos buenas días noches qué dónde cuando hoy feliz todo bien yo del al',
    fr: 'le la les des de et est un une je tu vous nous que qui dans pour pas avec sur ce cette mon ma très bonjour merci oui non être suis c\'est j\'ai plus mais où comment bonne belle amour du au',
    de: 'der die das und ist ich du nicht ein eine zu mit auf für sie wir ihr es den dem von wie was wo sehr gut guten morgen danke hallo bin bist auch aber schön liebe mein dein',
    pt: 'o os as que e é um uma não com para por do da em eu você meu minha muito obrigado obrigada bom boa dia noite olá está são mas mais como onde hoje feliz tudo',
    it: 'il lo la gli che e è un una di non per con sono sei ciao grazie buongiorno molto bello bella questo questa come dove oggi mio mia amore della del anche ma più ti mi',
    tr: 've bir bu çok ne için ben sen o da de mi merhaba teşekkürler günaydın nasılsın iyi güzel var yok değil seni evet hayır bugün ama gibi',
    id: 'yang dan di ini itu saya aku kamu tidak ada untuk dengan apa dari ke sudah terima kasih selamat pagi malam sangat bagus cinta bisa akan juga hari kita',
    vi: 'và là của tôi bạn không có một cho này rất xin chào cảm ơn anh em yêu đẹp được với ở đi'
}).map(([code, words]) => [code, new Set(words.split(' '))]);
const RAJAN_TRANSLATE_LETTERS = [['es', /[ñ¿¡]/], ['de', /ß/], ['pt', /[ãõ]/], ['tr', /[ğışİ]/], ['vi', /[đơưạảấầẩậắằẵặẹẻẽếềểệỉịọỏốồổộớờởợụủứừửữựỳỵỷỹ]/], ['fr', /[œêû]/]];
// Links, tags, names and emoji are not words. They stay as they are.
const RAJAN_NOT_WORDS = /(https?:\/\/\S+|[#@][\p{L}\p{M}\p{N}_.]+|[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\u20e3]+)/gu;

// '' when it is not known, or when there is nothing to translate.
function rajanTextLanguage(text) {
    const words = text.replace(RAJAN_NOT_WORDS, ' ').toLowerCase();
    const [script, size] = RAJAN_SCRIPTS.map(([code, letters]) => [code, (words.match(letters) || []).length])
        .reduce((best, next) => next[1] > best[1] ? next : best, ['', 0]);
    if (!size) return '';
    if (script === 'hi') return /ळ|(^|\s)(आहे|आहेत|आणि|मी|तू|नाही|काय|मला|तुला|खूप|झाले|कसे|कसा|होते)(?=$|[\s.,!?।])/u.test(words) ? 'mr' : 'hi';
    if (script === 'ur') return /[ٹڈڑےںہھگچپ]/u.test(words) ? 'ur' : 'ar';
    // Japanese is written with Chinese signs too.
    if (script === 'zh') return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(words) ? 'ja' : 'zh';
    if (script !== 'latin') return script;
    if (size < 3) return '';
    const list = words.match(/[\p{L}\p{M}']+/gu);
    const [code, points] = RAJAN_TRANSLATE_WORDS.map(([name, known]) => [name, list.filter(word => known.has(word)).length
        + (RAJAN_TRANSLATE_LETTERS.some(([other, letters]) => other === name && letters.test(words)) ? 2 : 0)])
        .reduce((best, next) => next[1] > best[1] ? next : best, ['', 0]);
    if (!points) return /^[\x00-\x7f]*$/.test(words.replace(/[\u2018\u2019\u201c\u201d\u2013\u2014\u2026]/g, '')) ? 'en' : '';
    return code === 'hinglish' ? '' : code;
}

// ================= TRANSLATE =================

const rajanPairs = (from, to) => from === 'en' || to === 'en' ? [from + '-' + to] : [from + '-en', 'en-' + to];
const rajanPairFiles = pair => RAJAN_MODELS[pair].files.map(([name, size]) => [RAJAN_MODELS_SITE + RAJAN_MODELS[pair].folder + name, size]);
const rajanEngineAddress = () => new URL(RAJAN_ENGINE, window.location.href.split('#')[0]).href;
// The bytes that still have to be downloaded.
async function rajanTranslateBytes(pairs) {
    const store = await window.caches.open('social-translate');
    const files = [[rajanEngineAddress(), RAJAN_ENGINE_BYTES], ...pairs.flatMap(rajanPairFiles)];
    return (await Promise.all(files.map(async ([address, size]) => await store.match(address) ? 0 : size))).reduce((a, b) => a + b, 0);
}

let rajanTranslator = null, rajanTranslatorRest = 0, rajanTranslateId = 0;
const rajanTranslating = new Map();
function endRajanTranslator() {
    clearTimeout(rajanTranslatorRest);
    rajanTranslator?.terminate();
    rajanTranslator = null;
    for (const {reject} of rajanTranslating.values()) reject(new Error('failed'));
    rajanTranslating.clear();
}
function askRajanTranslator(pairs, texts, more) {
    clearTimeout(rajanTranslatorRest);
    if (!rajanTranslator) {
        rajanTranslator = new Worker('js/translate-worker.js?v=social-v86');
        rajanTranslator.onerror = endRajanTranslator;
        rajanTranslator.onmessage = ({data: {id, bytes, texts: done, error}}) => {
            const job = rajanTranslating.get(id);
            if (!job) return;
            if (bytes) { job.more(bytes); return; }
            rajanTranslating.delete(id);
            if (error) job.reject(new Error(error)); else job.resolve(done);
            // After a failure the engine cannot be trusted. Otherwise its memory is given back after a minute.
            if (error === 'failed') endRajanTranslator();
            else if (!rajanTranslating.size) rajanTranslatorRest = setTimeout(endRajanTranslator, 60000);
        };
    }
    return new Promise((resolve, reject) => {
        const id = ++rajanTranslateId;
        rajanTranslating.set(id, {resolve, reject, more});
        rajanTranslator.postMessage({id, texts,
            // An Android app that was built before this has no engine inside and takes it from the site.
            program: {code: new URL('js/translate-engine.js?v=social-v86', window.location.href).href, addresses: [rajanEngineAddress(), RAJAN_SITE + RAJAN_ENGINE]},
            steps: pairs.map(pair => ({pair, files: rajanPairFiles(pair).map(([address]) => address)}))});
    });
}

// What was translated since the app was opened. A chat draws its messages again with every new one.
const rajanTranslated = new Map();
const rajanTranslationKey = (text, from, to) => from + ' ' + to + ' ' + text;
async function translateRajan(text, from, to, more = () => {}) {
    const parts = text.split('\n').flatMap((line, i) => [...(i ? ['\n'] : []), ...line.split(RAJAN_NOT_WORDS)]);
    const places = parts.map((part, i) => /\p{L}/u.test(part) && !part.match(RAJAN_NOT_WORDS) ? i : -1).filter(i => i >= 0);
    const done = await askRajanTranslator(rajanPairs(from, to), places.map(i => parts[i].trim()), more);
    places.forEach((place, i) => { parts[place] = /^\s*/.exec(parts[place])[0] + done[i].trim() + /\s*$/.exec(parts[place])[0]; });
    const result = parts.join('');
    if (rajanTranslated.size > 500) rajanTranslated.clear();
    rajanTranslated.set(rajanTranslationKey(text, from, to), result);
    return result;
}

const rajanLanguageName = code => RAJAN_LANGUAGES[code][0];
// Asks before a download, because mobile data can cost money.
async function mayRajanTranslate(pairs) {
    const bytes = await rajanTranslateBytes(pairs);
    return !bytes || confirm('To translate, Social downloads language files of about ' + Math.ceil(bytes / 1e6)
        + ' MB, once. After that, this phone translates by itself. What you read is not sent to anyone.');
}

// The line under a text: a Translate button, then the translation. null when there is nothing to offer.
// open: also without a tap, when the language is already on the phone.
function rajanTranslation(text, ownerId, open) {
    const to = rajanMyLanguage();
    let from = text && ownerId !== auth.currentUser?.uid && canRajanTranslate() && !rajanTranslateChoices().off ? rajanTextLanguage(text) : '';
    if (!from || from === to) return null;
    const box = element('span', null, 'translation');
    box.onclick = event => event.stopPropagation();
    const ask = element('button', 'Translate'), words = element('span'), note = element('small');
    const source = element('button'), hide = element('button', 'Hide');
    for (const button of [ask, source, hide]) button.type = 'button';
    words.dir = 'auto';
    words.lang = to;
    words.setAttribute('role', 'status');
    note.append(source, ' · ', hide);
    box.append(ask, words, note);
    const paint = result => {
        words.textContent = result || '';
        source.textContent = 'Translated from ' + rajanLanguageName(from);
        ask.hidden = !!result;
        note.hidden = !result;
    };
    const run = async () => {
        ask.disabled = true;
        try {
            const pairs = rajanPairs(from, to), total = await rajanTranslateBytes(pairs);
            let bytes = 0;
            ask.textContent = 'Translating...';
            const result = await translateRajan(text, from, to, now => {
                bytes = now;
                ask.textContent = bytes < total ? 'Downloading ' + Math.floor(100 * bytes / total) + '%' : 'Translating...';
            });
            rajanShowMore(box, () => paint(result));
        } catch (error) {
            paint('');
            words.textContent = error.message === 'download' ? 'The language files did not arrive. Check your connection and try again.'
                : 'This phone could not translate it. Close other apps and try again.';
        } finally {
            ask.disabled = false;
            ask.textContent = 'Translate';
        }
    };
    ask.onclick = async () => { if (await mayRajanTranslate(rajanPairs(from, to))) await run(); };
    hide.onclick = () => paint('');
    source.onclick = () => {
        const view = panel('Language of this text');
        view.append(rajanChoices('Language of this text', Object.keys(RAJAN_LANGUAGES).filter(code => code !== to)
            .map(code => [code, rajanLanguageName(code)]), from, async code => {
            view.close();
            if (!await mayRajanTranslate(rajanPairs(code, to))) return;
            from = code;
            paint('');
            await run();
        }));
    };
    // The first download of a chat was agreed to for all of its messages.
    box.auto = async agreed => {
        if (!note.hidden || ask.disabled || !agreed && await rajanTranslateBytes(rajanPairs(from, to))) return;
        await run();
    };
    box.pairs = () => rajanPairs(from, to);
    paint(rajanTranslated.get(rajanTranslationKey(text, from, to)));
    if (open) void box.auto().catch(error => console.warn('Translation:', error));
    return box;
}
// A chat that stands at its end stays there when a message becomes longer.
function rajanShowMore(box, change) {
    const end = box.closest('#chatMessages') && document.body.scrollHeight - window.scrollY - window.innerHeight < 60;
    change();
    if (end) window.scrollTo(0, document.body.scrollHeight);
}

// ================= CHATS AND SETTINGS =================

const rajanChatTranslates = chatId => (rajanTranslateChoices().chats || []).includes(chatId);
async function translateRajanChat(chatId, on) {
    const boxes = [...document.querySelectorAll('#chatMessages .translation')];
    if (on && !await mayRajanTranslate([...new Set(boxes.flatMap(box => box.pairs()))])) return;
    const others = (rajanTranslateChoices().chats || []).filter(id => id !== chatId);
    saveRajanTranslateChoices({chats: on ? [...others, chatId].slice(-200) : others});
    // The newest message is the one that is being read.
    if (on) for (const box of boxes.reverse()) await box.auto(true);
}

function translationPanel() {
    const view = panel('Translation');
    const clear = rajanSocialButton('Remove language files', async button => {
        endRajanTranslator();
        await window.caches.delete('social-translate');
        button.textContent = 'Removed';
    });
    clear.className = 'primary';
    view.append(rajanSwitch('Show Translate', 'Under captions, comments and messages in another language.',
        !rajanTranslateChoices().off, async on => saveRajanTranslateChoices({off: !on})),
        element('p', 'Your phone translates by itself, so what you read is not sent to anyone. Each language is downloaded once, about 15 to 50 MB. Hindi in English letters cannot be translated. A translation can be wrong.', 'muted note-hint'),
        element('h3', 'My language'),
        rajanChoices('My language', Object.entries(RAJAN_LANGUAGES).map(([code, [name, own]]) => [code, name === own ? name : own + ' · ' + name]),
            rajanMyLanguage(), async to => { saveRajanTranslateChoices({to}); refreshRajanSettings(); }),
        clear);
}
