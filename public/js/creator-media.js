// Camera roll only. All processing is local, and a member reviews the result before posting.
globalThis.rajanCreatorMedia = (() => {
    const {field,button,note,sheet,jpeg,fit,lines,validatePhoto}=rajanCreatorPosts;
    const looks={
        Original:'none',Sunset:'sepia(.28) saturate(1.35)',Bright:'contrast(1.06) brightness(1.15)',
        Cinema:'contrast(1.23) saturate(.65)',Mono:'grayscale(1) contrast(1.15)'
    };
    const templates=['Clean','Postcard','Spotlight','Split screen'];
    function select(host,label,options) {
        const el=field(host,label,'text');
        const menu=element('select');
        el.replaceWith(menu);
        for (const value of options) menu.append(element('option',value));
        return menu;
    }
    // Prompt responses are untrusted. Only plain text or a choice from a fixed menu can be applied.
    async function localAI(view,type,task,values,lang='en') {
        const api=window.LanguageModel;
        const inputs=[{type:'text',languages:lang==='en'?['en']:['en',lang]}];
        if (type!=='text') inputs.push({type});
        const opts={expectedInputs:inputs,expectedOutputs:[{type:'text',languages:[lang]}]};
        const unavailable='On-device AI is unavailable for this format. Use the manual controls below.';
        if (!api) throw Error(unavailable);
        const state=await api.availability(opts);
        if (!view.open || state==='unavailable') throw Error(unavailable);
        if (state!=='available' && !confirm('Your browser may download a large local AI model. Continue?')) throw Error('Download cancelled.');
        const abort=new AbortController();
        const stop=()=>abort.abort();
        view.addEventListener('close',stop,{once:true});
        let session;
        try {
            session=await api.create({...opts,signal:abort.signal});
            const result=await session.prompt([{role:'user',content:[{type:'text',value:task},...values.map(value=>({type,value}))]}],{signal:abort.signal});
            return String(result).trim();
        } finally { session?.destroy?.();view.removeEventListener('close',stop); }
    }
    function photoTools(view,picker) {
        const style=select(view,'Photo effect',Object.keys(looks));
        const light=field(view,'Brightness (%)','range');
        Object.assign(light,{min:65,max:145,value:100});
        const advice=note('AI can suggest a photo effect on supported devices. Preview before sharing.');
        view.append(advice,button('Suggest an edit with AI',async()=>{
            const file=picker.files[0];validatePhoto(file);
            const image=await loadRajanStoryPhoto(file), sample=rajanCanvas(320,320);
            fit(sample.getContext('2d'),image,0,0,320,320);
            advice.textContent='Checking colours and light…';
            try {
                const result=await localAI(view,'image','Pick a flattering photo treatment for this picture. Return exactly one of Original, Sunset, Bright, Cinema, Mono.',[sample]);
                const name=Object.keys(looks).find(k=>k.toLowerCase()===result.toLowerCase().replace(/\.$/,''));
                if (!name) throw Error('No reliable suggestion. Pick an effect.');
                if (!view.open || file!==picker.files[0]) return;
                style.value=name;style.dispatchEvent(new Event('change',{bubbles:true}));
                advice.textContent='Suggested effect · '+name+'. Tap Preview post to check it.';
            } catch(e) {advice.textContent=e.message;}
        }));
        return {render:async file=>{
            const source=await loadRajanStoryPhoto(file);
            const canvas=rajanCanvas(source.width,source.height),ctx=canvas.getContext('2d');
            if (!('filter' in ctx) && (style.value!=='Original'||Number(light.value)!==100))
                throw Error('This browser cannot apply filters. Choose Original and 100% brightness.');
            ctx.filter=(looks[style.value]==='none'?'':looks[style.value]+' ')+'brightness('+light.value+'%)';
            ctx.drawImage(source,0,0);return jpeg(canvas);
        }};
    }
    function cues(value) {
        return String(value).split('\n').flatMap(line=>{
            const m=/^(\d{1,2}):([0-5]\d)\s+(.+)$/.exec(line.trim());
            return m ? [{time:60*Number(m[1])+Number(m[2]),text:m[3].slice(0,160)}] : [];
        }).sort((a,b)=>a.time-b.time);
    }
    function subtitle(list,at) {
        let active='';
        for (const cue of list) {
            if (cue.time>at) break;
            active=at-cue.time<6 ? cue.text : '';
        }
        return active;
    }
    async function transcribe(view,file,start,duration) {
        if (file.size>25*1024*1024) throw Error('Use a clip under 25 MB for automatic subtitles.');
        const context=new AudioContext({sampleRate:16000});
        let source;
        try { source=await context.decodeAudioData(await file.arrayBuffer()); }
        finally { await context.close(); }
        const parts=[];
        for(let t=0;t<duration;t+=5) {
            const begin=Math.floor((start+t)*source.sampleRate);
            const end=Math.min(source.length,Math.floor((start+Math.min(t+5,duration))*source.sampleRate));
            if (end<=begin) break;
            const audio=new AudioBuffer({length:end-begin,numberOfChannels:1,sampleRate:source.sampleRate});
            audio.copyToChannel(source.getChannelData(0).subarray(begin,end),0);
            parts.push(audio);
        }
        if (!parts.length) throw Error('No sound to transcribe.');
        const result=await localAI(view,'audio','Transcribe spoken words only. Each audio segment is five seconds or less. Return one line per segment starting with its time relative to the first segment (00:00, 00:05, 00:10). Skip silence. No commentary.',parts);
        const list=cues(result).filter(c=>c.time<duration);
        if (!list.length) throw Error('Could not identify speech. You can type subtitles.');
        return list.map(c=>'00:'+String(c.time).padStart(2,'0')+' '+c.text).join('\n');
    }
    function write(ctx,text,x,y,width,size,background) {
        if (!text) return;
        ctx.save();
        ctx.font='bold '+size+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
        const rows=lines(ctx,text,width-30).slice(0,3);
        const h=size*1.28,top=y-h*rows.length/2;
        ctx.fillStyle=background;ctx.fillRect(x-width/2,top-10,width,rows.length*h+20);
        ctx.fillStyle='#fff';rows.forEach((row,i)=>ctx.fillText(row,x,top+(i+.5)*h,width-24));
        ctx.restore();
    }
    function paint(ctx,video,settings,seconds) {
        const {template,effect,title,subtitles,partner}=settings;
        ctx.save();
        ctx.fillStyle='#08292c';ctx.fillRect(0,0,720,1280);
        if (effect!=='Original') ctx.filter=looks[effect];
        if (template==='Split screen' && partner) {
            fit(ctx,partner,0,0,720,636,true);
            fit(ctx,video,0,644,720,636,true);
        } else if (template==='Postcard') {
            ctx.fillStyle='#ffca58';ctx.fillRect(36,146,648,886);
            fit(ctx,video,46,156,628,866,true);
        } else if(template==='Spotlight') {
            const zoom=1+Math.min(.12,seconds*.014);
            fit(ctx,video,360*(1-zoom),640*(1-zoom),720*zoom,1280*zoom,true);
        } else fit(ctx,video,0,0,720,1280);
        ctx.restore();
        write(ctx,title,360,template==='Postcard'?90:165,650,42,'#071a21c9');
        write(ctx,subtitle(subtitles,seconds),360,1085,655,36,'#000c');
    }
    function videoFile(file) {
        if (!file || !['video/mp4','video/webm'].includes(file.type) || file.size>50*1024*1024)
            throw Error('Choose an MP4 or WebM up to 50 MiB first.');
        return file;
    }
    const release=video=>{if (video) {video.pause();URL.revokeObjectURL(video.src);}};
    function editor() {
        const picker=document.getElementById('rajanReelFile');
        const file=videoFile(picker?.files?.[0]);
        const uid=auth.currentUser.uid,view=sheet('Short studio');
        const current=()=>view.open && picker.isConnected && picker.files[0]===file && auth.currentUser?.uid===uid;
        const status=note('Trim up to 15 seconds. Downloads stay on this device. Check the preview before sharing.');
        status.setAttribute('role','status');
        const canvas=rajanCanvas(360,640);
        canvas.className='studio-cover';
        view.append(canvas,status);
        const start=field(view,'Start time in seconds','number'),duration=field(view,'Clip length in seconds','number');
        Object.assign(start,{min:0,step:.1,value:0});Object.assign(duration,{min:.5,max:15,step:.1,value:12});
        const template=select(view,'Template',templates);
        const second=field(view,'Second clip for split screen (muted)','file');
        second.accept='video/mp4,video/webm';second.parentElement.hidden=true;
        template.onchange=()=>{second.parentElement.hidden=template.value!=='Split screen';};
        const effect=select(view,'Video effect',Object.keys(looks));
        const title=field(view,'Title on video & cover','text',60);
        const captions=field(view,'Subtitles · one line per time, relative to your cut','textarea',1000);
        captions.placeholder='00:00 Hello\n00:05 Welcome';
        view.append(note('Only use clips you own or have permission to remix. AI tools use the browser’s local model when supported. Correct any mistakes before posting.'));
        let busy=false,editedURL,editedFile,version=0,video,partner,ai=false;
        const output=element('video',null,'studio-preview');
        output.playsInline=true;output.controls=true;output.hidden=true;
        const clear=()=>{
            version++;editedFile=null;
            if (editedURL) {output.pause();output.removeAttribute('src');URL.revokeObjectURL(editedURL);editedURL=null;}
            output.hidden=true;apply.hidden=true;
        };
        const settings=()=>({template:template.value,effect:effect.value,title:title.value.trim(),subtitles:cues(captions.value),partner});
        async function ready() {
            if (!video) {
                video=await loadRajanStoryVideo(file);
                if (!current()) {release(video);throw Error('The selection changed.');}
                if (!Number.isFinite(video.duration) || video.duration<.5) throw Error('Use a video with a known duration of at least half a second.');
                start.max=video.duration-.5;
            }
            const from=Number(start.value), len=Math.min(Number(duration.value),video.duration-from,15);
            if (!(from>=0 && len>=.5)) throw Error('Choose a start and length within your video.');
            return {from,len};
        }
        async function draw() {
            const {from}=await ready();
            if (template.value==='Split screen') {
                const other=videoFile(second.files[0]);
                if (partner?.file!==other) {
                    release(partner);
                    partner=await loadRajanStoryVideo(other);partner.file=other;
                    if (!current()) {release(partner);return;}
                    partner.muted=true;
                }
                await rajanSeek(partner,0);
            }
            await rajanSeek(video,from);
            const ctx=canvas.getContext('2d');
            ctx.save();ctx.scale(.5,.5);paint(ctx,video,settings(),0);ctx.restore();
        }
        function action(label,fn) {
            const b=button(label,async()=>{
                if (busy || !current()) return;
                busy=true;
                try {await fn();} catch(e) {status.textContent=e.message || 'Edit failed.';}
                finally {busy=false;}
            });
            view.append(b);return b;
        }
        action('Preview frame',draw);
        action('AI highlight & cover',async()=>{
            clear();await ready();
            status.textContent='Comparing frames…';
            const samples=[],times=[];
            for (let i=0;i<5 && current();i++) {
                const time=(video.duration-.5)*(i+.2)/5;
                await rajanSeek(video,time);
                const frame=rajanCanvas(160,240);
                fit(frame.getContext('2d'),video,0,0,160,240);
                times.push(time);samples.push(frame);
            }
            if(!current())return;
            const pick=await localAI(view,'image','Which of these five frames is the clearest, most expressive opening for a short video and thumbnail? Return only a digit from 1 through 5.',samples);
            if (!/^[1-5]$/.test(pick)) throw Error('No clear choice. Choose a start time yourself.');
            if (!current()) return;
            start.value=String(Math.floor(times[Number(pick)-1]*10)/10);ai=true;
            await draw();status.textContent='Suggested starting frame. Adjust the cut or save the cover.';
        });
        action('Auto subtitles',async()=>{
            const {from,len}=await ready();
            if (captions.value && !confirm('Replace your typed subtitles?')) return;
            status.textContent='Preparing speech captions…';
            const stamp=version;
            const transcript=await transcribe(view,file,from,len);
            if (stamp!==version || !current()) return;
            captions.value=transcript;ai=true;clear();status.textContent='Review the words and timing before rendering.';
        });
        action('Save thumbnail JPG',async()=>{
            await draw();if (!current()) return;
            const link=element('a');link.download='social-cover.jpg';link.href=jpeg(canvas);link.click();
        });
        action('Render clip',async()=>{
            clear();const stamp=version;
            await draw();
            if (!current() || stamp!==version) return;
            const {from,len}=await ready(),options=settings();
            if (options.effect!=='Original' && !('filter' in canvas.getContext('2d'))) throw Error('Filters are unavailable here. Select Original.');
            const count=captions.value.split('\n').filter(s=>s.trim()).length;
            if (count!==options.subtitles.length || options.subtitles.some(c=>c.time>=len))
                throw Error('Use a time like 00:00 on each line, within the selected clip.');
            status.textContent='Keep this screen open during rendering.';
            if (options.template==='Split screen') await partner.play();
            try {
                const blob=await recordRajanStory(file,from,len,true,(ctx,source)=>{
                    if (!current() || stamp!==version) throw Error('Edit changed. Render the new cut again.');
                    if (options.template==='Split screen') {
                        const target=Math.max(0,Math.min(partner.duration,source.currentTime-from));
                        if (!partner.seeking && Math.abs(partner.currentTime-target)>.18) partner.currentTime=target;
                        if (partner.paused && !partner.ended && target<partner.duration) partner.play().catch(()=>{});
                    }
                    paint(ctx,source,options,Math.max(0,source.currentTime-from));
                },p=>{status.textContent='Rendering '+Math.round(100*p)+'%';});
                if (!current() || stamp!==version) return;
                if (!blob.size) throw Error('No video recorded. Try a different clip.');
                const mp4=blob.type.startsWith('video/mp4');
                editedFile=new File([blob],mp4?'social.mp4':'social.webm',{type:mp4?'video/mp4':'video/webm'});
                editedURL=URL.createObjectURL(editedFile);
                output.src=editedURL;output.hidden=false;apply.hidden=false;
                status.textContent='Review this clip. Use it to replace the selected video in your draft.';
            } finally {partner?.pause();}
        });
        view.append(output);
        const apply=action('Use this edit',async()=>{
            if (!editedFile || !current()) return;
            const files=new DataTransfer();files.items.add(editedFile);
            picker.files=files.files;
            if (!picker.files?.length || picker.files[0].size!==editedFile.size) throw Error('This browser cannot apply the edit.');
            if (ai) document.getElementById('rajanReelAI').checked=true;
            picker.dispatchEvent(new Event('change',{bubbles:true}));
            view.close();
        });
        apply.hidden=true;
        view.addEventListener('input',clear);
        view.addEventListener('change',clear);
        view.addEventListener('close',()=>{clear();release(video);release(partner);},{once:true});
        busy=true;
        draw().catch(e=>{status.textContent=e.message;}).finally(()=>{busy=false;});
    }
    function mount() {
        const picker=document.getElementById('rajanReelFile');
        if (!picker || picker.dataset.editor) return;
        picker.dataset.editor='1';
        globalThis.rajanWriter?.attach(document.getElementById('rajanReelCaption'),picker);
        picker.after(button('Templates, remix, effects & subtitles',editor));
    }
    return {mount,photoTools,localAI};
})();
