// Discovery uses the current member's search index. Personal signals stay on this device.
globalThis.rajanDiscover = (() => {
    const owner = () => auth.currentUser?.uid;
    const key = uid => 'rajan_discover:' + uid;
    const languages = {
        en: ['English','For you','Challenges','Events & live','Shops','Privacy dashboard','Language','Translate','Business tools','Settings','Home','Shorts','Chats','Search','You','Close'],
        hi: ['हिन्दी','आपके लिए','चुनौतियाँ','कार्यक्रम और लाइव','दुकानें','गोपनीयता','भाषा','अनुवाद','बिज़नेस टूल','सेटिंग्स','होम','शॉर्ट्स','चैट','खोजें','आप','बंद करें'],
        bn: ['বাংলা','আপনার জন্য','চ্যালেঞ্জ','ইভেন্ট ও লাইভ','দোকান','গোপনীয়তা','ভাষা','অনুবাদ','ব্যবসার সরঞ্জাম','সেটিংস','হোম','শর্টস','চ্যাট','খুঁজুন','আপনি','বন্ধ'],
        es: ['Español','Para ti','Retos','Eventos y directos','Tiendas','Privacidad','Idioma','Traducir','Negocio','Ajustes','Inicio','Cortos','Chats','Buscar','Tú','Cerrar'],
        pt: ['Português','Para você','Desafios','Eventos e lives','Lojas','Privacidade','Idioma','Traduzir','Negócios','Ajustes','Início','Vídeos','Conversas','Buscar','Você','Fechar'],
        fr: ['Français','Pour vous','Défis','Événements et directs','Boutiques','Confidentialité','Langue','Traduire','Outils pro','Réglages','Accueil','Vidéos','Messages','Recherche','Vous','Fermer'],
        ar: ['العربية','لك','تحديات','أحداث وبث مباشر','متاجر','الخصوصية','اللغة','ترجمة','أدوات الأعمال','الإعدادات','الرئيسية','مقاطع','محادثات','بحث','أنت','إغلاق']
    };
    function state(uid = owner()) {
        try {
            const data = JSON.parse(localStorage.getItem(key(uid)));
            if (data?.weights && (!Array.isArray(data.weights) || !data.weights.every(pair=>Array.isArray(pair) && typeof pair[0]==='string' && Number.isFinite(pair[1])))) delete data.weights;
            if (data?.less && !Array.isArray(data.less)) delete data.less;
            if (data?.days && (typeof data.days!=='object' || !Object.values(data.days).every(Array.isArray))) delete data.days;
            if (uid && data && typeof data === 'object' && !Array.isArray(data)) return data;
        } catch { /* Storage may be unavailable. */ }
        return {};
    }
    function change(update, uid = owner()) {
        if (!uid || owner() !== uid) return false;
        try {
            const data = state(uid);
            update(data);
            localStorage.setItem(key(uid), JSON.stringify(data));
            return true;
        } catch { return false; }
    }
    function lang() {
        const code = state().lang;
        return Object.hasOwn(languages, code) ? code : 'en';
    }
    const t = i => languages[lang()][i];
    function nav(name) {
        const index = languages.en.indexOf(name);
        return index < 0 ? name : t(index);
    }
    const btn = (label, action, style = '') => {
        const b = rajanSocialButton(label, action);
        b.className = 'discover-btn ' + style;
        b.dir = 'auto';
        return b;
    };
    const note = text => element('p', text, 'discover-note');
    function sheet(title) {
        const view = panel(title);
        view.classList.add('discover-panel');
        view.querySelector('header button').textContent = t(15);
        return view;
    }
    function field(parent, title, type = 'text', max = 80) {
        const label = element('label', title, 'discover-field');
        const input = element(type === 'select' ? 'select' : 'input');
        if (type !== 'select') { input.type = type; input.maxLength = max; }
        label.append(input);
        parent.append(label);
        return input;
    }
    const choose = (input, list, current) => {
        for (const [code, label] of Object.entries(list)) {
            const option = element('option', label);
            option.value = code;
            input.append(option);
        }
        input.value = current;
        return input;
    };
    const languageNames = Object.fromEntries(Object.entries(languages).map(([id, list]) => [id, list[0]]));
    const translationLanguages = {...languageNames, de:'Deutsch', it:'Italiano', ja:'日本語', ko:'한국어', zh:'中文', ru:'Русский',
        mr:'मराठी', ta:'தமிழ்', te:'తెలుగు', ur:'اردو', gu:'ગુજરાતી', pa:'ਪੰਜਾਬੀ', kn:'ಕನ್ನಡ', ml:'മലയാളം', id:'Bahasa Indonesia', tr:'Türkçe'};
    function languagePanel() {
        const view = sheet(t(6));
        const menu = choose(field(view,'Navigation & discovery','select'), languageNames, lang());
        const target = choose(field(view,'Translate captions to','select'), translationLanguages, state().target || lang());
        view.append(note('Applies to navigation and discovery shortcuts on this device. Other screens keep their original language.'),
            btn('Save', () => {
                if (!change(d => { d.lang = menu.value; d.target = target.value; })) throw Error('Could not save on this device.');
                view.close();
                if (document.getElementById('settingsList')) return showSettings();
                home();
            }, 'strong'));
    }
    function translate(text) {
        const view = sheet(t(7));
        const source = /[\u0900-\u097f]/.test(text) ? 'hi' : /[\u0980-\u09ff]/.test(text) ? 'bn' : /[\u0600-\u06ff]/.test(text) ? 'ar' : 'en';
        const from = choose(field(view,'From','select'), translationLanguages, source);
        const pref = Object.hasOwn(translationLanguages,state().target) ? state().target : lang();
        const to = choose(field(view,'To','select'), translationLanguages, pref === source ? (source === 'en' ? 'hi' : 'en') : pref);
        const output = element('p', '', 'discover-result');
        output.dir = 'auto';
        output.setAttribute('role','status');
        const original = element('p', text, 'discover-note');
        original.dir = 'auto';
        view.append(original, note('On-device AI may download a language pack. No caption leaves this app unless you choose Google Translate.'),
            btn(t(7), async () => {
                const options = {sourceLanguage: from.value, targetLanguage: to.value};
                if (from.value === to.value) { output.textContent = text; return; }
                let translator;
                from.disabled = to.disabled = true;
                try {
                    if (!window.Translator) throw Error();
                    output.textContent = 'Preparing translation…';
                    translator = await window.Translator.create(options);
                    output.textContent = await translator.translate(text);
                } catch { output.textContent = 'On-device translation is unavailable for this pair. Choose another language or open Google Translate.'; }
                finally { translator?.destroy?.(); from.disabled = to.disabled = false; }
            }, 'strong'), output,
            btn('Send this caption to Google Translate ↗', () => {
                if (!confirm('Open Google Translate and send this caption to Google?')) return;
                const url = new URL('https://translate.google.com/');
                url.search = new URLSearchParams({sl:from.value,tl:to.value,text,op:'translate'});
                window.open(url.href,'_blank','noopener,noreferrer');
            }));
        from.onchange = to.onchange = () => { output.textContent = ''; };
    }

    // One successful action per category and local calendar day. No payments or account privileges.
    const tasks = {posts:'Share a photo', reels:'Publish a Short', comments:'Write a comment', likes:'Like a post or Short'};
    function record(uid, kind) {
        if (!Object.hasOwn(tasks,kind) || uid !== owner() || (typeof rajanDaily==='function' && rajanDaily().off)) return;
        change(d => {
            const today = rajanDay();
            const days = d.days || {};
            days[today] = [...new Set([...(days[today] || []), kind])];
            d.days = Object.fromEntries(Object.entries(days).sort().slice(-366));
        },uid);
    }
    function streak(days, day = rajanDay) {
        const offset = days[day()]?.length ? 0 : 1;
        let count = 0;
        while (count < 366 && days[day(count + offset)]?.length) count++;
        return count;
    }
    function challenges() {
        const view = sheet(t(2)), days = state().days || {}, today = days[rajanDay()] || [];
        const n = streak(days);
        const banner = element('div',null,'discover-hero');
        banner.append(element('strong', n + (n === 1 ? ' day' : ' days')), element('span','Creator activity · ' + today.length + '/4 today'));
        const meter = element('progress');
        meter.value = today.length; meter.max = 4; meter.setAttribute('aria-label','Daily challenges');
        banner.append(meter);
        if (typeof dailyPanel==='function') view.append(btn('Daily challenges & streak',dailyPanel));
        view.append(banner, note('Creator awards use activity on this device until logout. Daily challenges are saved separately to your account.'));
        for (const [kind, label] of Object.entries(tasks)) {
            const done = today.includes(kind);
            const go = btn((done ? '✓  ' : '○  ') + label, () => {
                view.close();
                if (kind === 'reels') { showReels(); rajanCreate(); }
                else { showHome(); if (kind === 'posts') rajanCreate(); }
            });
            go.disabled = done;
            view.append(go);
        }
        view.append(element('h3','Creator awards'));
        const published = Object.values(days).filter(list => list.includes('posts') || list.includes('reels')).length;
        for (const [name, earned, goal] of [['First creation',published >= 1,'First publishing day'],['Regular creator',published >= 7,'7 publishing days'],
            ['On a roll',n >= 7,'7 active days in a row'],['Full house',Object.values(days).some(list => list.length === 4),'All four in a day']]) {
            const row = element('div',null,'discover-award');
            row.append(element('b', (earned ? '★  ' : '☆  ') + name),note(earned ? 'Earned' : goal));
            view.append(row);
        }
        view.append(note('Personal milestones only. No Premium or verification is granted.'));
    }

    // A small online linear classifier learns from More / Less on this phone.
    // Store bounded word weights, never full captions or private conversations.
    const aliases = {
        music:'song songs guitar gaana गाना संगीत', dance:'dancer nach डांस नाच', comedy:'funny jokes memes मजाक',
        movies:'film cinema मूवी',cricket:'ipl batting क्रिकेट',sports:'football soccer खेल',fitness:'yoga gym व्यायाम',
        gaming:'game games गेम',tech:'coding ai technology software तकनीक',education:'study science maths पढ़ाई',
        business:'shop store product दुकान',news:'समाचार खबर',food:'recipe cooking खाना',travel:'trip places journey यात्रा',
        fashion:'style कपड़े',beauty:'makeup',art:'drawing painting कला',photography:'photo camera फोटो',
        nature:'flowers mountain प्रकृति',pets:'dog cat',cars:'car bikes bike',spiritual:'prayer भक्ति',motivation:'inspiration',family:'परिवार'
    };
    const words = entry => rajanWordsOf(entry.caption + ' ' + entry.tags).filter(w => w.length > 1 && w.length < 32).slice(0,40);
    const score = (tokens, weights) => tokens.reduce((n,w) => n + (weights.get(w) || 0),0) / Math.sqrt(tokens.length || 1);
    function learn(entry, more, uid = owner()) {
        if (!uid || uid !== owner() || state(uid).pauseFeedback) return false;
        return change(d => {
            const weights = new Map(d.weights || []), tokens = words(entry);
            const error = Number(more) - 1 / (1 + Math.exp(-score(tokens, weights)));
            for (const word of tokens) {
                const value = Math.min(4,Math.max(-4,(weights.get(word) || 0) + error));
                weights.delete(word);
                weights.set(word,value);
            }
            d.weights = [...weights].slice(-300);
            const id = entry.kind + '/' + entry.id;
            d.less = [...new Set([...(d.less || []).filter(x=>x!==id),...(!more?[id]:[])])].slice(-120);
        });
    }
    function rank(entries, interests, data, now = Date.now()) {
        const weights = new Map(data.pauseFeedback ? [] : data.weights || []), hidden = new Set(data.less || []);
        const topics = interests.map(id => [id,rajanWordsOf(id + ' ' + (aliases[id] || ''))]);
        const seen = new Set(), ranked = [];
        for (const entry of entries) {
            if (!entry.uid || hidden.has(entry.kind+'/'+entry.id)) continue;
            const tokens = words(entry);
            const duplicate = entry.uid + '/' + tokens.join(' ');
            if (tokens.length > 2 && seen.has(duplicate)) continue;
            seen.add(duplicate);
            const matches = topics.filter(([,v]) => v.some(w => tokens.includes(w))).map(([id]) => id);
            const affinity = score(tokens,weights);
            const freshness = 1 / (1 + Math.max(0,now - (entry.time || 0))/86400000);
            ranked.push({entry,matches,affinity,total:matches.length*1.5 + affinity + freshness});
        }
        return ranked.sort((a,b)=>b.total-a.total || b.entry.time-a.entry.time);
    }

    // Public conventions deliberately fit the existing post schema, quotas and reporting controls.
    // An event includes an explicit UTC time. Links are parsed only from the original post, never the index.
    function listing(text) {
        const lines = String(text || '').trim().split(/\r?\n/);
        const name = lines[1]?.trim().slice(0,80);
        if (!name) return null;
        if (lines[0] === '#Product') return {type:'shop',name,price:lines[2]?.slice(0,45) || ''};
        if (lines[0] !== '#SocialEvent' && lines[0] !== '#Live') return null;
        if (!/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d\.000Z$/.test(lines[2])) return null;
        const at = Date.parse(lines[2]);
        if (!Number.isFinite(at) || new Date(at).toISOString() !== lines[2]) return null;
        return {type:'event',name,at,live:lines[0] === '#Live',link:streamLink(lines[3])};
    }
    function streamLink(raw) {
        try {
            const url = new URL(raw);
            if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
            const host = url.hostname.replace(/^(www\.|m\.)/, '');
            if (host === 'twitch.tv' && /^\/[a-z0-9_]{3,25}\/?$/i.test(url.pathname))
                return 'https://www.twitch.tv/' + url.pathname.split('/')[1];
            const video = host === 'youtu.be' ? url.pathname.slice(1) : host === 'youtube.com' ?
                (url.pathname === '/watch' ? url.searchParams.get('v') : /^\/live\/([\w-]{11})/.exec(url.pathname)?.[1]) : '';
            return /^[\w-]{11}$/.test(video || '') ? 'https://www.youtube.com/watch?v=' + video : '';
        } catch { return ''; }
    }
    function calendar(item,id) {
        const stamp = n => new Date(n).toISOString().replace(/[-:]/g,'').replace('.000','');
        const esc = s => s.replace(/[\\,;]/g,'\\$&').replace(/[\r\n]+/g,' ');
        return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Rajan Social//Social Events//EN','BEGIN:VEVENT',
            'UID:' + encodeURIComponent(id) + '@0xr4jan.github.io','DTSTAMP:' + stamp(Date.now()),
            'DTSTART:' + stamp(item.at),'DURATION:PT1H','SUMMARY:' + esc(item.name),
            ...(item.link ? ['URL:' + item.link] : []),'END:VEVENT','END:VCALENDAR',''].join('\r\n');
    }
    function calendarFile(item,id) {
        const a = element('a');
        a.href = URL.createObjectURL(new Blob([calendar(item,id)],{type:'text/calendar;charset=utf-8'}));
        a.download = 'social-event.ics';
        document.body.append(a);
        a.click(); a.remove();
        setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
    const when = at => new Date(at).toLocaleString(lang(), {dateStyle:'medium',timeStyle:'short'});
    function compose(type) {
        const product = type === 'shop', uid = owner();
        const view = sheet(product ? 'Show a product' : 'Plan an event');
        view.append(note('Everyone signed in can see this photo post. Choose a public photo and leave out personal contact details.'));
        const title = field(view,product ? 'Product name' : 'Event title');
        let price, date, stream;
        if (product) price = field(view,'Price including currency, e.g. ₹250','text',40);
        else {
            date = field(view,'Start in your local time · calendar reserves one hour','datetime-local');
            stream = field(view,'Optional public YouTube Live or Twitch link','url',400);
            view.append(note('Broadcast on YouTube or Twitch. Viewers can load a YouTube player here or open the stream on its site. Never paste a stream key.'));
        }
        const body = field(view,product ? 'Product details' : 'Details or public venue','text',500);
        const error = note('');error.setAttribute('role','alert');
        view.append(error,btn('Continue to photo', () => {
            if (owner() !== uid) return;
            const lines = [product ? '#Product' : stream.value.trim() ? '#Live' : '#SocialEvent',title.value.trim()];
            if (!lines[1]) { error.textContent = 'Add a name.'; return; }
            if (product) {
                if (!price.value.trim()) { error.textContent = 'Enter a price or “Contact for price”.'; return; }
                lines.push(price.value.trim());
            } else {
                const at = new Date(date.value);
                if (!Number.isFinite(at.getTime()) || at.getTime() < Date.now()-60000) {error.textContent = 'Choose a start time now or in the future.';return;}
                lines.push(at.toISOString());
                if (stream.value.trim()) {
                    const link = streamLink(stream.value.trim());
                    if (!link) { error.textContent = 'Use a YouTube video or a Twitch channel URL.';return; }
                    lines.push(link);
                }
            }
            lines.push(body.value.trim());
            let draft = document.getElementById('caption')?.value;
            try { draft ||= localStorage.getItem(rajanDraftKey('photo')); } catch { /* No saved copy. */ }
            if (draft?.trim() && !confirm('Replace your current photo caption draft?')) return;
            view.close();
            if (!document.getElementById('createSheet')) showHome();
            for (const d of document.querySelectorAll('dialog[open]')) d.close();
            const input = document.getElementById('caption');
            input.value = lines.join('\n').trim();
            input.dispatchEvent(new Event('input',{bubbles:true}));
            rajanCreate();
            document.getElementById('media').focus();
        },'strong'));
    }
    function content(container, kind, doc) {
        const data = doc.data();
        if (!data.caption) return;
        const item = kind === 'posts' && listing(data.caption);
        const row = element('div',null,'discover-actions');
        if (typeof canRajanTranslate!=='function' || !canRajanTranslate() || !container.querySelector('.translation'))
            row.append(btn(t(7),()=>translate(data.caption)));
        if (item?.type === 'event') {
            row.append(note(when(item.at)), btn('Add to calendar',()=>calendarFile(item,doc.id)));
            if (item.live && item.link) {
                const link = element('a',item.link.includes('youtube.com/')?'Watch on YouTube ↗':'Watch on Twitch ↗','discover-btn');
                link.href = item.link;link.target = '_blank';link.rel = 'noopener noreferrer';
                if (item.link.startsWith('https://www.youtube.com/watch?v=')) {
                    row.append(btn('Watch here',()=>{
                        const view = sheet(item.name);
                        view.append(note('Load the YouTube player to watch this event. YouTube will receive a connection from your device.'),
                            btn('Load YouTube player',button=>{
                                const player = element('iframe');
                                player.title = item.name;
                                player.className = 'discover-player';
                                player.allowFullscreen = true;
                                player.referrerPolicy = 'strict-origin-when-cross-origin';
                                player.src = 'https://www.youtube-nocookie.com/embed/' + new URL(item.link).searchParams.get('v');
                                button.replaceWith(player);
                            },'strong'));
                    }));
                }
                row.append(link);
            }
        } else if (item?.type === 'shop') {
            row.append(btn('Products',()=>show('shop',data.userId)),btn('Member reviews',()=>reviews(doc)));
        }
        container.append(row);
    }
    async function reviews(doc) {
        const uid = owner(), data = doc.data();
        const view = sheet('Member reviews'), list = element('div');
        view.append(note('Ratings are public comments. One latest rating per member in the last 30 comments. Purchases are not verified.'));
        async function refresh() {
            const comments = await doc.ref.collection('comments').orderBy('createdAt','desc').limit(30).get();
            if (!view.open || uid !== owner()) return;
            const seen = new Set(), entries = [];
            for (const comment of comments.docs) {
                const c = comment.data(), match = /^★([1-5])\/5 (.+)$/s.exec(c.text);
                if (!match || !c.userId || seen.has(c.userId) || c.userId === data.userId || rajanBlocked(c.userId)) continue;
                const row = element('div',null,'discover-item');
                row.append(rajanName(c.userId,c.username,'@'),element('p',c.text));
                markRajanContent(row,c.userId,c.text);
                if (row.hidden) continue;
                seen.add(c.userId);
                if (c.userId !== uid && rajanSafety.on) row.append(rajanReportButton(comment.ref.path,c.userId,c.username));
                if (c.userId === uid || data.userId === uid) row.append(btn('Delete',async()=>{
                    if (!confirm('Delete this review comment?')) return;
                    await comment.ref.delete();await refresh();
                }));
                entries.push({row,stars:Number(match[1])});
            }
            list.replaceChildren(note(entries.length ? (entries.reduce((s,e)=>s+e.stars,0)/entries.length).toFixed(1) + '/5 · '+entries.length+' ratings' : 'No visible ratings yet.'),...entries.map(e=>e.row));
        }
        if (uid !== data.userId) {
            const rating = choose(field(view,'Rating','select'),{'':'Choose','1':'★','2':'★★','3':'★★★','4':'★★★★','5':'★★★★★'},'');
            const body = field(view,'Your experience','text',490);
            const status = note('');
            view.append(btn('Post review',async()=>{
                if (!rating.value || !body.value.trim()) { status.textContent='Choose stars and add your experience.';return; }
                const profile = await db.collection('users').doc(uid).get();
                if (!view.open || owner() !== uid || !profile.exists || rajanBlocked(data.userId)) return;
                const text = '★'+rating.value+'/5 '+body.value.trim();
                await addRajanCounted('comments',doc.ref.collection('comments').doc(),{
                    userId:uid,username:profile.data().username || 'User',text,createdAt:firebase.firestore.FieldValue.serverTimestamp()
                });
                status.textContent='Posted.'; body.value='';rating.value='';
                await refresh();
            },'strong'),status);
        }
        view.append(list);
        await refresh();
    }
    function shopLink(host, uid, data) {
        const verified = rajanVerified(uid)?.kind === 'business';
        if (!verified && !/(^|\s)#Business(\s|$)/i.test(data.bio || '')) return;
        host.append(btn(verified?'Verified business · Products':'Shop · Products',()=>show('shop',uid)));
    }
    function setupShop() {
        return showProfile(()=>{
            openRajanProfileEditor('rajanEditBio');
            const bio = document.getElementById('rajanEditBio');
            if (!bio || /(^|\s)#Business(\s|$)/i.test(bio.value)) return;
            const next = (bio.value.trim()+'\n#Business').trim();
            if (next.length > bio.maxLength) { alert('Make space for #Business in your bio.'); return; }
            bio.value = next;
            bio.dispatchEvent(new Event('input',{bubbles:true}));
        });
    }

    // Fetch just the owner's public metadata for the catalogue. A card is rechecked when opened.
    async function products(uid) {
        const fields = ['userId','username','displayName','caption','createdAt'];
        const rows = await rajanFields('posts',100,fields,
            {fieldFilter:{field:{fieldPath:'userId'},op:'EQUAL',value:{stringValue:uid}}},
            {orderBy:[{field:{fieldPath:'__name__'}}]});
        return rows.map(({id,fields})=>rajanWordEntry('posts',id,rajanFieldValues(fields),Date.parse(fields.createdAt?.timestampValue)||0))
            .filter(e=>e.uid===uid && listing(e.caption)?.type==='shop' && rajanMayFind(e)).sort((a,b)=>b.time-a.time);
    }
    async function businessStats() {
        const view = sheet('Business analytics'), uid = owner(), status = note('Loading…');
        view.append(status);
        try {
            const entries = (await products(uid)).slice(0,10);
            if (!view.open || uid !== owner()) return;
            status.textContent = entries.length ? 'Up to ten products in this catalogue. Views, likes and comments measure interest, not sales.' : 'No product posts yet.';
            const stats = await Promise.all(entries.map(async e=>{
                const path = 'posts/'+e.id;
                const [v,l,c] = await Promise.all([db.doc(path+'/stats/views').get(),rajanCount(path,'likes'),rajanCount(path,'comments',[],30)]);
                return {e,views:v.data()?.count || 0,likes:l,comments:c};
            }));
            if (!view.open || uid !== owner()) return;
            for (const {e,views,likes,comments} of stats) {
                const card = element('div',null,'discover-item');
                card.append(element('strong',listing(e.caption).name),note(views+' views · '+likes+' likes · '+comments+(comments===30?'+':'')+' comments'));
                if (rajanPromos.on) card.append(btn('Promote',()=>promoteRajanPanel('posts',e.id)));
                view.append(card);
            }
        } catch { status.textContent = 'Could not load analytics. Check your connection and try again.'; }
    }
    function business() {
        const view = sheet(t(8));
        view.append(note('Add #Business to your public bio and save your profile to display your shop. Remove it to hide the shortcut. A verification badge needs moderator approval.'),
            btn('Edit business profile',setupShop),btn('Show a product',()=>compose('shop'),'strong'),
            btn('My product showcase',()=>show('shop',owner())),btn('Business analytics',businessStats));
        if (rajanPromos.on) view.append(btn('Ad manager · my promotions',promotionsPanel));
        if (rajanMarks.on) view.append(btn('Request business verification',verificationPanel));
        if (rajanIsPlus()) view.append(btn('Profile themes',profileLookPanel));
        else if (rajanPremium.on) view.append(btn('Premium · badges and themes',premiumPanel));
        if (rajanSafety.moderator && rajanPromos.on) view.append(btn('Review promotion requests',promoRequestsPanel));
    }

    function spam(entry) {
        const text = (entry.caption+' '+entry.tags).toLowerCase();
        const tags = text.match(/#[\p{L}\p{M}0-9_]+/gu) || [];
        return tags.length > 18 || /(?:^|\s)(\S{4,})(?:\s+\1){4,}(?=\s|$)/u.test(text);
    }
    async function show(mode, seller = '') {
        const uid = owner(), isShop = mode==='shop', events = mode==='event';
        const view = sheet(isShop?t(4):events?t(3):t(1));
        const list = element('div'), status = note('Loading…');
        const help = element('div',null,'discover-actions');
        if (isShop) {
            help.append(btn(t(8),business));
            if (!seller || seller===uid) help.append(btn('Show a product',()=>compose('shop'),'strong'));
        } else if (events) help.append(btn('Add an event or stream',()=>compose('event'),'strong'));
        else help.append(btn('Choose interests',()=>showProfile(()=>openRajanProfileEditor('rajanEditInterests'))),
            btn('Trending now',()=>showSearch()),btn(t(5),privacy));
        view.append(help,status,list);
        const active = () => view.open && uid === owner();
        let entries = [], interests = [], filter = false, limit = 12;
        const load = async (older=false) => {
            let partial = false;
            try {
                await loadRajanSafety();
                if (!active()) return;
                if (seller) {
                    if (rajanBlocked(seller)) { status.textContent='This shop is unavailable.'; return; }
                    entries = await products(seller);
                } else {
                    try { await loadRajanWords(older); } catch { partial = true; }
                    if (!active()) return;
                    entries = rajanSearchable().entries;
                    if (!events && !isShop) interests = rajanInterests((await loadRajanMe()).interests);
                }
                if (!active()) return;
                draw(partial);
            } catch { if (active()) status.textContent='Could not load. Check your connection and reopen this page.'; }
        };
        function draw(partial) {
            const prefs = state(uid);
            let items = entries.filter(e => rajanMayFind(e) && !rajanFake(e.uid) && (!spam(e) || prefs.allowRepetition));
            if (events || isShop) {
                items = items.filter(e=>e.kind==='posts').map(entry=>({entry,item:listing(entry.caption)}))
                    .filter(({item})=>item?.type===mode && (!events || item.at>Date.now()-3600000));
                items.sort((a,b)=>events ? a.item.at-b.item.at : b.entry.time-a.entry.time);
            } else {
                items = rank(items.filter(e=>e.uid!==uid),interests,prefs).filter(row=>!filter || row.matches.length);
            }
            const message = events ? 'Upcoming and recently started events. Times shown in your time zone.' :
                isShop ? (seller?'Products from a sample of up to 100 public posts.':'Recently indexed product posts.') :
                'Ranked on this device using your interests, feedback and recent posts.';
            status.textContent = (partial ? 'Showing saved results. ' : '') + message;
            list.replaceChildren();
            if (!isShop && !events && interests.length) {
                const toggle = btn(filter?'Show all topics':'Only my interests',()=>{filter=!filter;limit=12;draw(partial);});
                toggle.setAttribute('aria-pressed',String(filter));
                list.append(toggle, note(interests.map(id=>RAJAN_INTERESTS[id]).join(' · ')));
            }
            if (!items.length) list.append(note('No matches yet. Check back later or try older posts.'));
            for (const {entry:e,item,matches,affinity} of items.slice(0,limit)) {
                const card = element('article',null,'discover-item');
                const label = item?.name || e.caption.slice(0,125) || e.tags || (e.kind==='reels'?'Short':'Photo');
                const open = btn(label,async()=>{
                    const doc = await rajanContentDoc(e.kind,e.id);
                    if (!active()) return;
                    if (!doc?.exists) { card.remove();forgetRajanWords(e.kind,e.id);return; }
                    const latest = rajanWordEntry(e.kind,e.id,doc.data(),e.time);
                    if (latest.uid!==e.uid || !rajanMayFind(latest) || rajanFake(e.uid) || (spam(latest) && !state().allowRepetition)) {
                        card.remove();return;
                    }
                    await openProfileMedia(e.kind,doc);
                },'discover-title');
                const author = btn('@'+(e.user || e.name || 'Member'),()=>publicCard(e.uid),'discover-by');
                card.append(author,open);
                if (item) {
                    card.append(note(isShop?item.price:(item.live?'Live stream · ':'')+when(item.at)));
                    if (isShop && !seller) card.append(btn('Visit shop',()=>show('shop',e.uid)));
                } else {
                    card.append(note(matches.length ? matches.map(id=>RAJAN_INTERESTS[id]).join(' · ') :
                        affinity>0?'Based on your feedback':(e.kind==='posts'?'Photo':'Short')));
                    if (!prefs.pauseFeedback && words(e).length) {
                        const actions = element('div',null,'discover-actions');
                        const feedback = more => {
                            if (!active()) return;
                            if (!learn(e,more,uid)) throw Error('Could not save feedback on this device.');
                            draw(partial);
                            status.textContent = more?'More like this. Your ranking has been updated.':'Hidden from For you. Reset in Privacy dashboard.';
                        };
                        actions.append(btn('More like this',()=>feedback(true)),btn('Less like this',()=>feedback(false)));
                        card.append(actions);
                    }
                }
                list.append(markRajanContent(card,e.uid,e.caption+' '+e.tags));
            }
            if (items.length>limit) list.append(btn('Show more',()=>{limit+=12;draw(partial);}));
            else if (!seller && Object.values(rajanWords?.lists || {}).some(group=>!group.ended))
                list.append(btn('Check older posts',()=>load(true)));
        }
        await load();
    }
    function privacy() {
        const uid=owner(), view = sheet(t(5)), data = state(uid), prefs = rajanSettings();
        view.append(note('Signed-in members can see public posts, products, reviews and events. Close Friends limits a story to the people you select.'),
            btn('Account privacy',privacyPanel),btn('Close Friends',closeFriendsPanel),
            btn('Hidden words · '+(prefs.hiddenWords?.length || 0),hiddenWordsPanel),
            btn('Muted · '+Object.keys(prefs.muted || {}).length,mutedPanel));
        if (rajanSafety.on) view.append(btn('Blocked · '+rajanSafety.mine.size,blockedPanel));
        if (rajanSafety.moderator) view.append(btn('Moderation · reports',reportsPanel));
        view.append(element('h3','Discovery on this device'),
            note('Repeated phrases, excessive hashtags and accounts marked fake are filtered from discovery. Use Report in the post menu for moderator review.'),
            rajanSwitch('Filter repetitive posts','For you, shops and events',!data.allowRepetition,on=>{
                if (!change(d=>{d.allowRepetition=!on;},uid)) throw Error('Storage unavailable.');
            }),
            rajanSwitch('Learn from my activity','Turning this off clears feedback, activity signals and hidden recommendations.',!data.pauseFeedback,on=>{
                if (!change(d=>{
                    d.pauseFeedback=!on;
                    if (!on) { delete d.weights; delete d.less; }
                },uid)) throw Error('Storage unavailable.');
                if (!on && typeof forgetRajanTaste==='function') { forgetRajanTaste(uid); refreshRajanOrder(); }
            }),
            btn('Reset suggestions and hidden recommendations',()=>{
                if (!confirm('Clear recommendation feedback on this device?')) return;
                if (!change(d=>{delete d.weights;delete d.less;},uid)) throw Error('Storage unavailable.');
                if (typeof forgetRajanTaste==='function') { forgetRajanTaste(uid); refreshRajanOrder(); }
                view.close();
            }),btn('Clear challenge history',()=>{
                if (!confirm('Clear this device’s streak and creator awards?')) return;
                if (!change(d=>{delete d.days;},uid)) throw Error('Storage unavailable.');
                view.close();
            }),element('h3','Account access'),btn('Logged-in devices',devicesPanel),
            btn('Two-factor authentication',twoFactor),btn('Recovery · send password reset link',sendRajanPasswordLink));
    }

    // Firebase controls enrollment, reauthentication and challenges. Never store secrets or recovery codes.
    // Load only the modular TOTP assertion generator. The signed-in Firebase app and session stay unchanged.
    const generator = async () => (await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js')).TotpMultiFactorGenerator;
    function resolveSignIn(error) {
        if (error?.code !== 'auth/multi-factor-auth-required' || !error.resolver) throw error;
        const factors = error.resolver.hints.filter(f=>f.factorId==='totp');
        if (!factors.length) throw Error('This account needs another second factor.');
        return new Promise((resolve,reject)=>{
            const view=sheet('Two-factor authentication');
            const options=field(view,'Authenticator','select');
            factors.forEach((f,i)=>{
                const o=element('option',f.displayName || 'Authenticator '+(i+1));o.value=String(i);options.append(o);
            });
            const code=field(view,'Six-digit code','text',6), message=note('');
            code.inputMode='numeric';code.autocomplete='one-time-code';
            message.setAttribute('role','alert');
            let busy=false,done=false;
            const submit=btn('Verify',async()=>{
                const otp=code.value.trim();
                if (!/^\d{6}$/.test(otp)) { message.textContent='Enter all six digits.';return; }
                busy=true;code.value='';code.disabled=options.disabled=true;
                try {
                    const totp=await generator();
                    const proof=totp.assertionForSignIn(factors[Number(options.value)].uid,otp);
                    const result=await error.resolver.resolveSignIn(proof);
                    done=true;resolve(result);view.close();
                } catch { message.textContent='Verification failed. Check your connection or use the next code.'; }
                finally {busy=false;code.disabled=options.disabled=false;}
            },'strong');
            view.addEventListener('cancel',e=>{if (busy) e.preventDefault();});
            view.querySelector('header button').onclick=()=>{if (!busy) view.close();};
            view.addEventListener('close',()=>{ code.value='';if (!done) reject(Error('Sign-in cancelled.')); },{once:true});
            view.append(submit,message);
        });
    }
    async function reauthenticate(user,password) {
        const credential=firebase.auth.EmailAuthProvider.credential(user.email,password);
        return user.reauthenticateWithCredential(credential).catch(resolveSignIn);
    }
    function twoFactor() {
        const user=rajanSocialUser(), view=sheet('Two-factor authentication');
        const mfa=user.multiFactor;
        if (!user.emailVerified) { view.append(note('Verify your email to use two-factor authentication.'));return; }
        if (!mfa) { view.append(note('Two-factor authentication is unavailable in this version.'));return; }
        const enrolled=mfa.enrolledFactors.find(f=>f.factorId==='totp');
        const status=note(enrolled?'Authenticator enabled.':'Optional authenticator app. Setup requires TOTP to be enabled on this Firebase project.');
        status.setAttribute('role','status');view.append(status);
        const password=field(view,'Current password','password',4096);
        password.autocomplete='current-password';
        view.addEventListener('close',()=>{password.value='';},{once:true});
        const proceed=btn(enrolled?'Remove authenticator':'Set up authenticator',async()=>{
            if (!password.value || user.uid!==owner()) return;
            const check=reauthenticate(user,password.value);password.value='';
            try {
                await check;
                if (!view.open || user.uid!==owner()) return;
                if (enrolled) {
                    if (!confirm('Remove this authenticator from your account?')) return;
                    await mfa.unenroll(enrolled);view.close();alert('Authenticator removed.');return;
                }
                const totp=await generator();
                const secret=await totp.generateSecret(await mfa.getSession());
                if (!view.open || owner()!==user.uid) return;
                proceed.remove();password.parentNode.remove();
                status.textContent='Enter this setup key in your authenticator app. Keep it private. You will need that app for future sign-ins.';
                const setup=element('code',secret.secretKey,'discover-result');view.append(setup);
                const code=field(view,'Six-digit authenticator code','text',6);
                code.autocomplete='one-time-code';code.inputMode='numeric';
                view.addEventListener('close',()=>{ setup.textContent=code.value=''; },{once:true});
                view.append(btn('Verify and enable',async()=>{
                    if (owner()!==user.uid || !/^\d{6}$/.test(code.value)) {status.textContent='Enter all six digits.';return;}
                    const assertion=totp.assertionForEnrollment(secret,code.value);code.value='';
                    try { await mfa.enroll(assertion,'Social authenticator');view.close();alert('Authenticator enabled.'); }
                    catch { status.textContent='Could not verify. Check your code or restart setup.'; }
                },'strong'));
            } catch {status.textContent='Could not continue. Check your password and connection. The project must also support authenticator codes.';}
        });
        view.append(proceed);
    }
    function home() {
        const feed=document.getElementById('feed');
        if (!feed || !owner()) return;
        document.getElementById('discoverBar')?.remove();
        const bar=element('div',null,'discover-bar');
        bar.id='discoverBar';
        bar.setAttribute('role','group');bar.setAttribute('aria-label','Discover');
        bar.lang=lang();bar.dir=bar.lang==='ar'?'rtl':'ltr';
        bar.append(btn(t(1),()=>show('feed'),'strong'),btn(t(2),challenges),btn(t(3),()=>show('event')),btn(t(4),()=>show('shop')));
        feed.before(bar);
        globalThis.rajanStudio?.home(bar);
    }
    function settings() {
        return [['Discover',[
            ['activity',t(1),()=>show('feed'),null,'recommendations interests AI'],
            ['star',t(2),challenges,null,'daily streaks creator awards'],
            ['clock',t(3),()=>show('event'),null,'live streaming events calendar'],
            ['account',t(8),business,null,'shop products reviews promotions business analytics'],
            ['words',t(6),languagePanel,()=>languageNames[lang()],'language translation Hindi English'],
            ['lock',t(5),privacy,null,'security moderation spam privacy recovery'],
            ['phone','Two-factor authentication',twoFactor,null,'authenticator TOTP 2FA']
        ]]];
    }
    return {home,settings,nav,shopLink,content,record,resolveSignIn,reauthenticate,rank,state,change,challenges,spam};
})();
