// Studio is a second presentation of the existing feed, profile and story permissions.
globalThis.rajanStudio = (() => {
    const {sheet,button,field,note,compose,scheduled} = rajanCreatorPosts;
    const owner=()=>auth.currentUser?.uid;
    const active=(view,uid)=>view.open && uid && uid===owner();
    const key=e=>e.kind+'/'+e.id;
    const tag=(e,t)=>rajanTagsOf(e).includes(t.toLowerCase());
    const interests=()=>rajanInterests(rajanMe?.uid===owner()?rajanMe.data?.interests:[]);
    const visible=e=>e.uid && rajanMayFind(e) && !rajanFake(e.uid);
    const fromDoc=(kind,doc)=>rajanWordEntry(kind,doc.id,doc.data(),rajanPhotoTime(doc));
    const smart=()=>rajanDiscover.state().smart===true;
    // Keep cursors chronological. Rank only an already fetched page, with a diversity penalty.
    function order(entries,prefs,topics,trending,now=Date.now()) {
        const weights=new Map(trending.slice(0,30).map((e,i)=>[key(e),1.25/(1+i/5)]));
        const counts=new Map();
        for (const e of entries) counts.set(e.uid,(counts.get(e.uid)||0)+1);
        const pending=rajanDiscover.rank(entries,topics,prefs,now).map(({entry:e,total})=>({
            e, value:total+(weights.get(key(e))||0)+(counts.get(e.uid)===1 ? .38 : 0)
        }));
        const result=[],seen=new Map();
        const score=r=>r.value-(seen.get(r.e.uid)||0)*.6;
        while (pending.length) {
            let best=0;
            for (let i=1;i<pending.length;i++) if (score(pending[i])>score(pending[best])) best=i;
            const [{e}]=pending.splice(best,1);
            result.push(e);seen.set(e.uid,(seen.get(e.uid)||0)+1);
        }
        return result;
    }
    function ordered(entries) {
        const prefs=rajanDiscover.state();
        const hot=rajanTrend?.uid===owner() ? rajanTrend.list : [];
        return order(entries.filter(e=>visible(e) && (!rajanDiscover.spam(e)||prefs.allowRepetition||e.uid===owner())),prefs,interests(),hot);
    }
    function sortFeed(items,feed) {
        if (!smart()) return;
        const sorted=[];
        for(let i=0;i<items.length;i+=12) {
            const page=items.slice(i,i+12),known=new Map(),pinned=[];
            for (const item of page) {
                const doc=feed.docs.get(item.id)||feed.reposted.get(item.id);
                if (!doc || doc.data().userId===owner()) pinned.push(item);
                else known.set(item.id,{item,e:fromDoc('posts',doc)});
            }
            const queue=ordered([...known.values()].map(row=>row.e)).map(e=>known.get(e.id).item);
            for (const item of page) {
                if (pinned.includes(item)) sorted.push(item);
                else if (queue.length) sorted.push(queue.shift());
            }
        }
        items.splice(0,items.length,...sorted);
    }
    function reelOrder(docs) {
        if (!smart()) return null;
        const entries=docs.map(doc=>fromDoc('reels',doc));
        const ranked=ordered(entries.filter(e=>e.uid!==owner()));
        const mine=entries.filter(e=>e.uid===owner());
        for (const e of mine) ranked.splice(entries.indexOf(e),0,e);
        return new Map(ranked.map((e,i)=>[e.id,ranked.length-i]));
    }
    function home(bar) {
        rajanCreatorPosts.mount();
        const labels={
            hi:['स्टूडियो','स्मार्ट फ़ीड'],bn:['স্টুডিও','স্মার্ট ফিড'],es:['Estudio','Inicio personalizado'],
            pt:['Estúdio','Feed inteligente'],fr:['Studio','Fil personnalisé'],ar:['الاستوديو','موجز ذكي']
        };
        const [label,sort]=labels[bar.lang]||['Studio','Smart feed'];
        const toggle=button(sort,async()=>{
            const next=!smart();
            if (next && !confirm('Rank recent Home posts and Shorts by your interests, feedback and recent activity? This device can learn from likes, comments, saves, follows, reposts and watch time. New creators can get a boost. Manage it in Your feed. Turn this off to return to newest first.')) return;
            const uid=owner();
            if (!rajanDiscover.change(d=>{d.smart=next;})) throw Error('Could not save this preference.');
            if (typeof refreshRajanOrder==='function') refreshRajanOrder();
            toggle.setAttribute('aria-pressed',String(next));
            if (next) await Promise.allSettled([loadRajanMe(),loadRajanTrend()]);
            if (owner()===uid && bar.isConnected) showHome();
        });
        toggle.setAttribute('aria-pressed',String(smart()));
        bar.prepend(button(label,dashboard),toggle);
    }
    function group(view,title,actions) {
        const grid=element('div',null,'studio-grid');
        for (const [label,go] of actions) grid.append(button(label,()=>go()));
        view.append(element('h3',title),grid);
    }
    async function openEntry(e,uid) {
        if (!uid || uid!==owner() || !visible(e)) return;
        const doc=await db.collection(e.kind).doc(e.id).get({source:'server'});
        if (uid!==owner()) return;
        if (!doc.exists || doc.data().userId!==e.uid || !visible(fromDoc(e.kind,doc)))
            throw Error('This item is no longer available.');
        await openProfileMedia(e.kind,doc);
    }
    function tile(e,uid) {
        const box=element('article',null,'studio-card');
        box.append(element('strong',e.user?'@'+e.user:e.name||'Member'),note(e.caption.slice(0,135)),
            button(e.kind==='posts'?'Open post':'Play Short',()=>openEntry(e,uid)));
        return box;
    }
    const boards={
        portfolio:['Creator portfolio','Portfolio','Show what you make.'],
        brand:['Brand collaborations','BrandBrief','Describe the brief, timeline and compensation.'],
        challenge:['Creator challenges','CreatorChallenge','Describe a challenge, how to join and the deadline.']
    };
    async function board(mode,target) {
        const uid=owner(), [title,hashtag,hint]=boards[mode] || [mode==='rising'?'Rising Shorts':'My subscriptions'];
        const view=sheet(title),status=note('Loading…'),list=element('div');
        const portfolio=mode==='portfolio';
        if (hashtag) {
            view.append(note('Public posts tagged #'+hashtag+'. '+(portfolio?'Add the tag to feature your own work.':'Open a post and comment to participate. Check the details before agreeing to anything.')));
            if (!portfolio || uid===target) view.append(button(portfolio?'Add portfolio post':'New '+(mode==='brand'?'brief':'challenge'),
                ()=>compose('text','#'+hashtag+'\n',hint)));
        } else if (mode==='rising') view.append(note('Recent Shorts ranked by interests, feedback, activity and freshness. Creators with just one Short in this sample get a boost.'));
        else view.append(note('Free and private. Subscribe from a creator’s profile. This list includes recent items in your search index.'));
        view.append(status,list);
        await loadRajanSafety();
        if (!active(view,uid)) return;
        let items=[];
        if (portfolio) {
            if (!target || rajanBlocked(target)) {status.textContent='Portfolio unavailable.';return;}
            const rows=await rajanFields('posts',100,['userId','username','caption','displayName','createdAt'],
                {fieldFilter:{field:{fieldPath:'userId'},op:'EQUAL',value:{stringValue:target}}},
                {orderBy:[{field:{fieldPath:'__name__'}}]});
            items=rows.map(({id,fields})=>rajanWordEntry('posts',id,rajanFieldValues(fields),Date.parse(fields.createdAt?.timestampValue)||0)).filter(e=>e.uid===target);
        } else {
            await loadRajanWords();
            if (!active(view,uid)) return;
            items=rajanSearchable().entries;
        }
        if (!active(view,uid)) return;
        const prefs=rajanDiscover.state();
        items=items.filter(e=>visible(e) && (!rajanDiscover.spam(e)||prefs.allowRepetition || e.uid===uid));
        if (hashtag) items=items.filter(e=>e.kind==='posts' && tag(e,hashtag));
        if (mode==='subscriptions') {
            const ids=subscriptions(await loadRajanMe(true));
            if (!active(view,uid)) return;
            for (const id of ids) {
                const author=items.find(e=>e.uid===id);
                const label=author?.user?'@'+author.user:'Creator …'+id.slice(-5);
                list.append(button('Unsubscribe · '+label,async()=>{
                    if (owner()!==uid || !confirm('Remove '+label+' from your subscriptions?')) return;
                    await subscribe(uid,id,false);
                    if (active(view,uid)) {view.close();await board('subscriptions');}
                }));
            }
            items=items.filter(e=>ids.includes(e.uid));
        }
        items.sort((a,b)=>b.time-a.time);
        if (mode==='rising') {
            await Promise.allSettled([loadRajanTrend(),loadRajanMe()]);
            if (!active(view,uid)) return;
            items=ordered(items.filter(e=>e.kind==='reels').slice(0,60));
        }
        let n=0;
        const more=button('Show more',draw);
        function draw() {
            if (!active(view,uid)) return;
            for (const e of items.slice(n,n+12)) if (visible(e)) list.append(tile(e,uid));
            n+=12;more.hidden=n>=items.length;
        }
        view.append(more);draw();
        status.textContent=(items.length?items.length+' matches':'No matches yet')+(portfolio?' · sample of up to 100 posts.':' · recent content only.');
    }
    function subscriptions(data) {
        return Array.isArray(data?.creatorSubscriptions)?
            [...new Set(data.creatorSubscriptions.filter(id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)))].slice(0,100):[];
    }
    async function subscribe(uid,id,on) {
        if (!uid || uid!==owner() || uid===id || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || (on && (rajanBlocked(id)||rajanFake(id)))) throw Error('This subscription is unavailable.');
        const ref=db.collection('users').doc(uid);
        await db.runTransaction(async tx=>{
            const snap=await tx.get(ref),ids=subscriptions(snap.data());
            if (!snap.exists || owner()!==uid) throw Error('Reopen your profile.');
            if (on && !ids.includes(id) && ids.length>=100) throw Error('Remove one of your 100 subscriptions first.');
            tx.update(ref,{creatorSubscriptions:on?[...new Set([...ids,id])]:ids.filter(x=>x!==id)});
        });
        if (owner()===uid) await loadRajanMe(true);
    }
    function profile(host,id) {
        const uid=owner();
        if (!host || !id || !uid || (id!==uid && (rajanBlocked(id)||rajanFake(id)))) return;
        host.querySelector('.studio-profile')?.remove();
        const row=element('div',null,'studio-profile');
        row.append(button('Portfolio',()=>board('portfolio',id)));
        host.append(row);
        if (uid===id) {row.append(button('Studio',dashboard));return;}
        void loadRajanMe().then(data=>{
            if (!row.isConnected || owner()!==uid) return;
            let on=subscriptions(data).includes(id);
            const b=button('',async()=>{
                if (owner()!==uid) return;
                await subscribe(uid,id,!on);
                if (owner()===uid) {on=!on;paint();}
            });
            function paint(){b.textContent=on?'Subscribed ✓':'Subscribe free';b.setAttribute('aria-pressed',String(on));}
            paint();row.append(b);
        });
    }
    function sounds(entries) {
        const groups=new Map();
        for (const [name,e] of entries) {
            const label=String(name||'').trim().replace(/\s+/g,' ').slice(0,80);
            if (!label || /^original audio$/i.test(label)) continue;
            const k=label.toLowerCase();
            if (!groups.has(k)) groups.set(k,{label,users:new Set(),items:[]});
            const group=groups.get(k);
            group.items.push(e);group.users.add(e.uid);
        }
        return [...groups.values()].sort((a,b)=>b.users.size-a.users.size || b.items.length-a.items.length);
    }
    async function audio() {
        const uid=owner(),view=sheet('Trending audio'),status=note('Loading…');
        view.append(note('Titles named by members in the last 40 Shorts, ranked by different creators. Tap to watch the original post.'),status);
        await loadRajanSafety();
        const rows=await rajanFields('reels',40,['userId','username','caption','audioName','createdAt','hashtags']);
        if (!active(view,uid)) return;
        const entries=rows.map(({id,fields})=>{
            const data=rajanFieldValues(fields);
            return [data.audioName,rajanWordEntry('reels',id,data,Date.parse(fields.createdAt?.timestampValue)||0)];
        }).filter(([,e])=>visible(e) && !rajanDiscover.spam(e));
        const groups=sounds(entries);
        status.textContent=groups.length?'':'No named audio found yet.';
        for (const g of groups) {
            const card=element('details',null,'studio-card');
            card.append(element('summary',g.label+' · '+g.users.size+' creators'));
            for (const e of g.items) card.append(tile(e,uid));
            view.append(card);
        }
    }

    function metrics(view,numbers) {
        const grid=element('div',null,'studio-metrics');
        for (const [n,label] of numbers) {
            const box=element('div');
            box.append(element('strong',String(n)),element('span',label));grid.append(box);
        }
        view.append(grid);
    }
    async function audience() {
        const view=sheet('Audience insights'),uid=owner(),status=note('Counting recent activity…');
        view.append(status);
        const data=await loadRajanNumbers();
        if (data.uid!==uid || !active(view,uid)) return;
        status.textContent='Up to '+RAJAN_NUMBERS_FROM+' recent items per format. Counts can take ten minutes to refresh. Interactions per 100 views include likes and comments, capped at 100.';
        metrics(view,[[data.followers,'Followers'],[data.posts.length,'Items'],[rajanEngagement(data.posts),'Per 100 views']]);
        for(const [kind,label] of [['reels','Shorts'],['posts','Posts']]) {
            const items=data.posts.filter(e=>e.kind===kind);
            const sum=k=>items.reduce((n,e)=>n+e[k],0);
            view.append(element('h3',label));
            metrics(view,[[sum('views'),'Views'],[sum('likes'),'Likes'],[sum('comments'),'Comments']]);
            if (kind==='reels' && items.length) {
                for(const [i,e] of items.entries()) view.append(button('Short '+(i+1)+' · '+e.views+' views · '+e.likes+' likes',()=>openEntry({...e,uid,caption:'',tags:''},uid)));
            }
        }
    }
    async function stories() {
        const view=sheet('Story insights'),uid=owner(),status=note('Loading active stories…');
        view.append(status);
        let stories;
        try {stories=await loadRajanStories(uid);}
        catch(error) {
            if (error.message!=='Story expired.') throw error;
            status.textContent='You have no active stories.';return;
        }
        if (!active(view,uid)) return;
        const items=stories.filter(s=>s.item).slice(-6).reverse();
        const results=await Promise.all(items.map(s=>s.ref.collection('views').orderBy('createdAt','desc').limit(100).get({source:'server'})));
        if (!active(view,uid)) return;
        status.textContent='Last six active stories. Up to 100 recent viewers per story. Blocked accounts are excluded.';
        const people=new Set();let total=0,likes=0;
        const rows=results.map((snap,i)=>{
            const docs=snap.docs.filter(d=>!rajanBlocked(d.id));
            docs.forEach(d=>people.add(d.id));total+=docs.length;
            const hearts=docs.filter(d=>d.data().liked).length;likes+=hearts;
            const when=new Date(items[i].data.createdAt.toMillis()).toLocaleTimeString();
            return note(when+' · '+docs.length+' views · '+hearts+' likes');
        });
        metrics(view,[[people.size,'Viewers'],[total,'Views'],[likes,'Likes']]);
        view.append(...rows);
    }
    function dashboard() {
        const view=sheet('Creator Studio');
        const hero=element('section',null,'studio-hero');
        hero.append(element('strong','What will you share?'),element('p','Preview your work before you publish.'));
        view.append(hero);
        group(view,'Create',[['Text post',()=>compose('text')],['Photo studio',()=>compose('photo')],['Carousel',()=>compose('album')],['Poll',()=>compose('poll')],
            ['Video / Short',()=>{view.close();showReels();rajanCreate();}],['Scheduled posts',scheduled]]);
        group(view,'Explore',[['Rising Shorts',()=>board('rising')],['Trending audio',audio],['Subscriptions',()=>board('subscriptions')],['Brand briefs',()=>board('brand')],
            ['Creator challenges',()=>board('challenge')],['Daily goals',rajanDiscover.challenges]]);
        const actions=[['My portfolio',()=>board('portfolio',owner())],['Audience & Shorts',audience],['Story insights',stories],
            ['Earnings progress',()=>{view.close();showProfile(()=>document.getElementById('creatorEarnings')?.scrollIntoView());}]];
        if (rajanMarks.on) actions.push(['Verification',verificationPanel]);
        if (rajanIsPlus()) actions.push(['Profile themes',profileLookPanel]);
        else if (rajanPremium.on) actions.push(['Premium',premiumPanel]);
        group(view,'My creator tools',actions);
        view.append(note('Subscriptions are free. Earnings progress measures eligibility only. No automatic payments.'));
    }
    function safeURL(value) {
        if (typeof value!=='string'||!/^https:\/\/[^/\s?#]+/i.test(value)||/[\s\\|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)) return;
        try {
            const url=new URL(value);
            if (url.protocol==='https:' && !url.username && !url.password && url.hostname) return url;
        } catch {}
    }
    function storyData(text) {
        if (typeof text!=='string' || text.length>200) return;
        const parts=text.split(' | '),match=/^(Poll|Question|Link) · (.+)$/u.exec(parts[0]);
        if (!match || !match[2].trim()) return;
        const [,type,title]=match;
        if (type==='Question' && parts.length===1) return {type,title};
        if (type==='Poll' && parts.length===3 && parts[1].trim()!==parts[2].trim() && parts.slice(1).every(x=>x.trim() && x.length<=45))
            return {type,title,choices:parts.slice(1)};
        if (type==='Link' && parts.length===2) {
            const url=safeURL(parts[1]);
            if (url) return {type,title,url};
        }
    }
    function storyTools(caption) {
        const wrapper=element('div',null,'studio-story-entry');
        caption.replaceWith(wrapper);wrapper.append(caption,button('Poll / Q&A / link',()=>{
            const view=sheet('Story interaction');
            const mode=element('select');mode.setAttribute('aria-label','Type');
            for (const t of ['Poll','Question','Link']) mode.append(element('option',t));
            view.append(mode,note('This replaces your caption. Votes and answers are private chat replies. Each viewer checks the message and taps Send. Links open outside the app.'));
            const title=field(view,'Question or link label','text',150);
            const a=field(view,'Option A','text',45),b=field(view,'Option B','text',45),link=field(view,'HTTPS link','url',180);
            mode.onchange=()=>{
                a.parentNode.hidden=b.parentNode.hidden=mode.value!=='Poll';
                link.parentNode.hidden=mode.value!=='Link';
            };
            mode.onchange();
            view.append(button('Use in story',()=>{
                const parts=[title.value.trim()];
                if (mode.value==='Poll') parts.push(a.value.trim(),b.value.trim());
                if (mode.value==='Link') parts.push(link.value.trim());
                const text=mode.value+' · '+parts.join(' | ');
                if (parts.some(s=>!s||s.includes('|')) || !storyData(text))
                    throw Error('Use distinct choices or an HTTPS address. Avoid | and keep the whole caption under 200 characters.');
                if (caption.value && !confirm('Replace the current story caption?')) return;
                caption.value=text;caption.dispatchEvent(new Event('input',{bubbles:true}));view.close();
            }));
        }));
    }
    function storyCard(frame,view,data,own,hold) {
        const item=storyData(data.caption);
        if (!item) return false;
        const card=element('div',null,'studio-story');
        card.append(element('strong',item.title));
        if (item.url) {
            const a=element('a','Open '+item.url.host);
            a.href=item.url.href;a.rel='noopener noreferrer';a.target='_blank';
            a.onclick=e=>{
                hold('external-link',true);
                try {if(!confirm('Leave RAJAN SOCIAL and open '+item.url.href+'?')) e.preventDefault();}
                finally {hold('external-link',false);}
            };
            card.append(a);
        } else {
            card.append(element('small',own?'Responses arrive in chat':'Private reply · check and tap Send'));
            for (const choice of item.choices||['Answer']) {
                if (own) {card.append(element('span',choice));continue;}
                card.append(button(choice,()=>{
                    const input=view.querySelector('.story-bar input');
                    if (!input || !card.isConnected) return;
                    if (input.value && !confirm('Replace your current reply?')) return;
                    input.value=item.title+' — '+(item.choices?choice:'');
                    input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
                }));
            }
        }
        frame.append(card);
        return true;
    }
    const settings=()=>[['Creator',[['star','Creator Studio',dashboard,null,'portfolio subscriptions analytics scheduled posts poll carousel remix editing']]]];
    return {home,settings,profile,sortFeed,reelOrder,storyTools,storyCard};
})();
