// All formats use one ordinary post, one activity thread and one set of permissions.
globalThis.rajanCreatorPosts = (() => {
    const member = () => auth.currentUser?.uid;
    const note = s => element('p', s, 'studio-note');
    const button = (label, action) => {
        const b = rajanSocialButton(label, action);
        b.className = 'studio-btn';
        return b;
    };
    function field(parent, title, type, max) {
        const box = element('label', title, 'studio-input');
        const input = element(type==='textarea' ? type : 'input');
        if (type !== 'textarea') input.type = type;
        if (max) input.maxLength = max;
        box.append(input);
        parent.append(box);
        return input;
    }
    function sheet(title) {
        const view = panel(title);
        view.classList.add('studio-sheet');
        return view;
    }

    // A single JPEG strip keeps album visibility and removal atomic, even on older clients.
    function jpeg(canvas) {
        for (const quality of [.86,.73,.6,.45,.3]) {
            const data = canvas.toDataURL('image/jpeg', quality);
            if (data.startsWith('data:image/jpeg;base64,') && data.length <= 710000) return data;
        }
        throw Error('These pictures are too large. Use fewer or smaller ones.');
    }
    function fit(ctx, source, x, y, w, h, cover = false) {
        const width = source.videoWidth || source.width, height = source.videoHeight || source.height;
        const scale = (cover ? Math.max : Math.min)(w / width, h / height);
        ctx.save();
        ctx.beginPath(); ctx.rect(x,y,w,h); ctx.clip();
        ctx.drawImage(source,x+(w-width*scale)/2,y+(h-height*scale)/2,width*scale,height*scale);
        ctx.restore();
    }
    function lines(ctx, text, width) {
        const result = [];
        for (const paragraph of text.split('\n')) {
            let line = '';
            for (const word of paragraph.split(/(\s+)/u)) {
                if (line && ctx.measureText(line+word).width > width) {
                    result.push(line.trim());line='';
                }
                for (const char of word) {
                    if (ctx.measureText(line+char).width > width) {result.push(line);line='';}
                    line+=char;
                }
            }
            result.push(line.trim());
        }
        return result;
    }
    const themes = [['#092e33','#0c6765','#ffcc54'],['#2f1648','#633482','#fbe7ff'],['#152232','#314967','#a1e4ff']];
    function poster(text, theme, badge) {
        const canvas=rajanCanvas(900,900), ctx=canvas.getContext('2d');
        const [a,b,accent]=themes[theme];
        const gradient=ctx.createLinearGradient(40,0,900,800);
        gradient.addColorStop(0,a);gradient.addColorStop(1,b);
        ctx.fillStyle=gradient;ctx.fillRect(0,0,900,900);
        ctx.fillStyle=accent;ctx.font='bold 30px sans-serif';ctx.fillText(badge,70,96);
        ctx.fillRect(70,133,90,7);
        for (let size=76;size>=24;size-=4) {
            ctx.font='bold '+size+'px sans-serif';
            const rows=lines(ctx,text,760),height=size*1.32;
            if (rows.length*height > 590) continue;
            ctx.fillStyle='#fff';
            rows.forEach((line,i)=>ctx.fillText(line,70,490+(i-(rows.length-1)/2)*height,760));
            ctx.fillStyle=accent;ctx.font='bold 25px sans-serif';ctx.fillText('RAJAN SOCIAL',70,836);
            return jpeg(canvas);
        }
        throw Error('Shorten the text or use fewer line breaks.');
    }
    function validatePhoto(file) {
        if (!file || !/^image\/(jpeg|png|webp|gif)$/.test(file.type) || file.size > 12*1024*1024)
            throw Error('Choose a JPG, PNG, WebP or GIF up to 12 MB.');
    }
    async function strip(files) {
        if (files.length<2 || files.length>5) throw Error('Choose 2 to 5 photos.');
        const side=files.length<=3 ? 680 : 540;
        const canvas=rajanCanvas(side*files.length,side),ctx=canvas.getContext('2d');
        ctx.fillStyle='#10171a';ctx.fillRect(0,0,canvas.width,side);
        for (const [i,file] of files.entries()) {
            validatePhoto(file);
            fit(ctx,await loadRajanStoryPhoto(file),side*i,0,side,side);
        }
        return jpeg(canvas);
    }
    function album(img,count) {
        const parent = element('div',null,'studio-album');
        const slides = element('div',null,'studio-slides');
        const controls = element('div',null,'studio-controls');
        const status=element('span','1 / '+count);
        status.setAttribute('aria-live','polite');
        const move = delta => slides.scrollBy({left:delta*slides.clientWidth,behavior:'smooth'});
        const prev=button('‹',()=>move(-1)),next=button('›',()=>move(1));
        prev.setAttribute('aria-label','Previous photo');next.setAttribute('aria-label','Next photo');
        slides.setAttribute('aria-label','Photo carousel'); slides.tabIndex=0;
        const update = () => {
            const n = Math.min(count,Math.max(1,Math.round(slides.scrollLeft/(slides.clientWidth||1))+1));
            status.textContent=n+' / '+count;prev.disabled=n===1;next.disabled=n===count;
        };
        controls.append(prev,status,next);slides.onscroll=update;
        img.replaceWith(parent);parent.append(slides,controls);
        for (let i=0;i<count;i++) {
            const box=element('div'), photo=i ? img.cloneNode(false) : img;
            photo.onclick=img.onclick;
            photo.alt='Photo '+(i+1)+' of '+count;
            photo.className='studio-slide';
            photo.style.width=(count*100)+'%';
            photo.style.transform='translateX(-'+(100*i/count)+'%)';
            box.append(photo);slides.append(box);
        }
        update();
    }
    function parsePoll(text) {
        const [tag,q,a,b]=String(text).split('\n');
        if (tag!=='#Vote' || !q || q.length>140 || !a?.startsWith('A. ') || !b?.startsWith('B. ')) return;
        const options=[a.slice(3).trim(),b.slice(3).trim()];
        if (options.every(s=>s && s.length<=60) && options[0]!==options[1]) return {q,options};
    }
    function tally(docs) {
        const votes=new Map();
        for (const doc of docs) {
            const c=doc.data(), m=/^Vote ([AB])$/.exec(c.text);
            if (m && c.userId && !votes.has(c.userId) && !rajanBlocked(c.userId)) votes.set(c.userId,m[1]);
        }
        const a=[...votes.values()].filter(x=>x==='A').length;
        return {votes,a,b:votes.size-a};
    }
    async function poll(doc, details) {
        const uid=member(), view=sheet('Community poll'), results=element('div'), notice=note('');
        const current=()=>view.open && member()===uid;
        view.append(element('h3',details.q),note('Voting posts a public comment. The latest visible A or B vote per person in the last 30 comments counts. Remove a vote in Comments.'),results,notice);
        const ref=db.collection('posts').doc(doc.id);
        const comments=ref.collection('comments');
        async function load() {
            const snap=await comments.orderBy('createdAt','desc').limit(30).get({source:'server'});
            if (!current()) return;
            const {votes,a,b}=tally(snap.docs);
            results.replaceChildren();
            for (const [i,label] of details.options.entries()) {
                const choice=i?'B':'A';
                const pick=button(choice+'. '+label+' · '+(i?b:a),async()=>{
                    if (!current() || !confirm('Post “Vote '+choice+'” as a public comment?')) return;
                    const me=await loadRajanMe();
                    const fresh=await ref.get({source:'server'});
                    if (!current() || !fresh.exists || fresh.data().caption!==doc.data().caption ||
                        rajanBlocked(fresh.data().userId)) throw Error('This poll has changed or is unavailable.');
                    await addRajanCounted('comments',comments.doc(),{
                        userId:uid,username:me.username || 'User',text:'Vote '+choice,
                        createdAt:firebase.firestore.FieldValue.serverTimestamp()
                    });
                    notice.textContent='Your vote was posted.';await load();
                });
                pick.disabled=votes.get(uid)===choice;
                pick.setAttribute('aria-pressed',String(pick.disabled));results.append(pick);
            }
            results.append(note(votes.size+' visible voters'));
        }
        await load();
    }
    function decorate(host, doc, img) {
        const text=doc.data().caption||'', match=/^#Album([2-5])(?:\n|$)/.exec(text);
        if (match && img) album(img,Number(match[1]));
        const ask=parsePoll(text);
        if (ask) host.append(button('Vote & see results',()=>poll(doc,ask)));
    }

    // No scheduler credentials in the browser. This device attempts one send while the owner is present.
    const prefix='rajan_schedule:';
    const queueKey=uid=>prefix+uid;
    function queue(uid) {
        const data=JSON.parse(localStorage.getItem(queueKey(uid)) || '[]');
        if (!Array.isArray(data)) throw Error('Scheduled posts are unavailable.');
        return data;
    }
    function save(uid, list) {
        if (!uid || uid!==member()) throw Error('The active account changed.');
        if (list.length>3) throw Error('Up to three scheduled posts per device. Remove one first.');
        try {
            if(list.length) localStorage.setItem(queueKey(uid),JSON.stringify(list));
            else localStorage.removeItem(queueKey(uid));
        } catch { throw Error('The phone has no room for this draft. Free storage or share directly.'); }
    }
    async function publish(uid,item) {
        if (!uid || uid!==member() || !rajanSocialUser().emailVerified) throw Error('Verify your email before posting.');
        const ref=db.collection('posts').doc(item.id);
        if (item.at && (await ref.get({source:'server'})).exists) return;
        if (uid!==member()) throw Error('The active account changed.');
        const profile=(await db.collection('users').doc(uid).get({source:'server'})).data() || {};
        if (uid!==member()) throw Error('The active account changed.');
        if (item.at && (document.hidden || !navigator.onLine || !queue(uid).some(j=>j.id===item.id && j.state==='sending')))
            throw Error('This scheduled post was interrupted. Check your queue.');
        const {caption,mediaData}=item;
        if (caption.length>2000 || !mediaData.startsWith('data:image/jpeg;base64,') || mediaData.length>716800)
            throw Error('Post exceeds the upload limit.');
        await addRajanCounted('posts',ref,{
            userId:uid, displayName:String(profile.displayName||auth.currentUser.displayName||'User').slice(0,80),
            username:String(profile.username||'').slice(0,40),caption,mediaData,mediaType:'image/jpeg',
            createdAt:firebase.firestore.FieldValue.serverTimestamp()
        });
    }
    function locked(uid, action, wait=true) {
        if (!navigator.locks?.request) throw Error('This browser does not support scheduling. Use Share now.');
        return navigator.locks.request('rajan-schedule-'+uid,{ifAvailable:!wait},lock=>{
            if (lock && uid===member()) return action();
        });
    }
    async function run(uid, id) {
        if (!uid || !auth.currentUser?.emailVerified || !navigator.onLine || document.hidden || !navigator.locks?.request) return;
        await locked(uid, async()=>{
            if (document.hidden || !navigator.onLine || member()!==uid) return;
            const now=Date.now(),list=queue(uid);
            const job=list.find(j=>id?j.id===id:j.at<=now && j.state==='waiting');
            if (!job) return;
            // Never post an old draft silently after a lengthy absence or retry an uncertain write.
            if (!id && now-job.at>3600000) {job.state='missed';save(uid,list);return;}
            job.state='sending';save(uid,list);
            try {
                await publish(uid,job);
                if (uid===member()) save(uid,queue(uid).filter(j=>j.id!==job.id));
            } catch (error) {
                if (uid===member()) save(uid,queue(uid).map(j=>j.id===job.id?{...j,state:'check'}:j));
                if (id) throw error;
            }
        },!!id);
    }
    function tick() {
        const uid=member();
        try {if (uid && localStorage.getItem(queueKey(uid))) void run(uid).catch(()=>{});} catch {}
    }
    function scheduled() {
        const view=sheet('Scheduled posts'),uid=member(),list=element('div');
        view.append(note('On this device only. Keep the app open and online with this account. More than an hour late, failed or interrupted posts wait for you. Signing out clears them.'),list);
        const draw=()=>{
            if (!view.open || member()!==uid) return;
            list.replaceChildren();
            const jobs=queue(uid);
            if (!jobs.length) list.append(note('No scheduled posts on this device.'));
            for (const job of jobs) {
                const item=element('article',null,'studio-card');
                item.append(element('strong',job.caption.slice(0,80)||'Photo'),note(new Date(job.at).toLocaleString()+' · '+job.state));
                item.append(button('Share now',async()=>{
                    if (!navigator.onLine) throw Error('Connect to the internet first.');
                    if (confirm('Publish this post now?')) {await run(uid,job.id);draw();}
                }),button('Remove',async()=>{
                    if (!confirm('Remove this scheduled post from this phone?')) return;
                    await locked(uid,()=>save(uid,queue(uid).filter(j=>j.id!==job.id)));draw();
                }));
                list.append(item);
            }
        };
        view.append(button('Refresh',draw));draw();
    }
    function compose(kind,initial='',hint='') {
        const uid=member(), view=sheet(({text:'Text post',album:'Photo carousel',poll:'Poll post',photo:'Photo studio'})[kind]);
        const status=note(''),preview=element('img',null,'studio-preview');
        preview.alt='Post preview';preview.hidden=true;
        let picker,a,b,style;
        if (kind==='album' || kind==='photo') {
            picker=field(view,kind==='album'?'Choose 2–5 photos in order':'Choose a photo','file');
            picker.multiple=kind==='album';picker.accept='image/jpeg,image/png,image/webp,image/gif';
        }
        const text=field(view,kind==='poll'?'Question':kind==='text'?'Your text':'Caption','textarea',kind==='poll'?140:kind==='text'?360:1960);
        text.value=initial;text.placeholder=hint;
        if (kind!=='poll') globalThis.rajanWriter?.attach(text,picker);
        if (kind==='poll') {
            a=field(view,'Choice A','text',60);b=field(view,'Choice B','text',60);
        }
        if (!picker) {
            style=element('select');style.setAttribute('aria-label','Card colour');
            for(const title of ['Ocean','Plum','Slate']) style.append(element('option',title));
            view.append(style);
        }
        const effects=kind==='photo' ? globalThis.rajanCreatorMedia.photoTools(view,picker) : null;
        const date=field(view,'Schedule on this phone (optional)','datetime-local');
        date.disabled=!navigator.locks?.request;
        view.append(note('Visible to signed-in members. Scheduling needs this phone online with the app open. Signing out clears the queue. Up to 3 scheduled posts.'),status,preview);
        let prepared=null,version=0;
        function reset() {version++;prepared=null;preview.hidden=true;send.disabled=true;}
        const send=button('Share now',async()=>{
            if (!prepared || member()!==uid || !view.open) return;
            const item=prepared;
            const at=date.value ? new Date(date.value).getTime():0;
            if (date.value && !(at>Date.now())) throw Error('Choose a future date and time.');
            if (at) {
                if (!confirm('Schedule this public post for '+new Date(at).toLocaleString()+' on this phone?')) return;
                await locked(uid,()=>save(uid,[...queue(uid).filter(j=>j.id!==item.id),{...item,at,state:'waiting'}]));
            } else {
                if (!confirm('Share this post with all signed-in members?')) return;
                await publish(uid,item);
            }
            if (member()!==uid) return;
            prepared=null;view.close();
            document.getElementById('createSheet')?.close();
            if (at) scheduled();else alert('Post shared.');
        });
        send.classList.add('primary');send.disabled=true;
        const prepare=button('Preview post',async()=>{
            reset();
            const stamp=version;
            let caption=text.value.trim(),mediaData;
            if (kind==='album') {
                mediaData=await strip([...picker.files]);
                caption=('#Album'+picker.files.length+'\n'+caption).trim();
            } else if (picker) {
                validatePhoto(picker.files[0]);
                mediaData=await effects.render(picker.files[0]);
            } else {
                if (!caption) throw Error('Write something first.');
                if (kind==='poll') {
                    const q=caption.replace(/\s+/g,' '),choices=[a.value.trim(),b.value.trim()];
                    if (!choices.every(Boolean) || choices[0]===choices[1]) throw Error('Give two different options.');
                    caption=['#Vote',q,'A. '+choices[0],'B. '+choices[1]].join('\n');
                    mediaData=poster(caption.slice(6),style.selectedIndex,'POLL');
                } else mediaData=poster(caption,style.selectedIndex,'TEXT');
            }
            if (stamp!==version || !view.open || member()!==uid) return;
            prepared={caption,mediaData,id:db.collection('posts').doc().id};
            preview.src=mediaData;preview.hidden=false;
            status.textContent=kind==='album'?'Swipe between photos after sharing.':'Preview ready. Check your post before sharing.';
            send.disabled=false;
        });
        view.addEventListener('input',e=>{if(e.target!==date)reset();});
        view.addEventListener('change',e=>{if(e.target!==date)reset();});
        date.oninput=()=>{send.textContent=date.value?'Schedule post':'Share now';};
        view.append(prepare,send);
    }
    function mount() {
        const grid=document.querySelector('#createSheet .create-kinds');
        if (!grid || grid.dataset.studio) return;
        grid.dataset.studio='1';
        globalThis.rajanWriter?.attach(document.getElementById('caption'),document.getElementById('media'));
        for (const [id,label] of [['text','Text'],['album','Carousel'],['poll','Poll'],['photo','Photo studio']])
            grid.append(button(label,()=>compose(id)));
        tick();
    }
    window.addEventListener('online',tick);
    document.addEventListener('visibilitychange',tick);
    window.setInterval(tick,30000);
    return {sheet,button,field,note,compose,decorate,mount,scheduled,jpeg,fit,lines,validatePhoto};
})();
