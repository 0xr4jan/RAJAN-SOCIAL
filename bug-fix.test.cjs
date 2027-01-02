const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const {JSDOM}=require('jsdom');
const src=fs.readFileSync(__dirname+'/public/js/app.js','utf8');
const snippet=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
const run=(code,env,ret)=>Function(...Object.keys(env),code+'\nreturn '+ret)(...Object.values(env));
const firebase={firestore:{FieldValue:{serverTimestamp:()=>123}}};
// A snapshot in which something changed.
const heard=cb=>snapshot=>cb({docChanges:()=>[{}],metadata:{fromCache:false},...snapshot});
const quiet={error(){},warn(){}};
function chat(failFirst=false){
 const document=new JSDOM('<input id="chatText" value="Hello"><button id="sendChatBtn">send</button>').window.document;
 const messages=[], alerts=[], previews=[]; let failed=false;
 const ref={get:async()=>({exists:true,data:()=>({members:['a','b']})}),collection:()=>({doc:()=>({})})};
 const db={collection:()=>({doc:()=>ref}),batch:()=>{let message,preview;return {set:(r,d)=>message=d,update:(r,d)=>preview=d,commit:async()=>{if(failFirst&&!failed){failed=true;throw Error('atomic write failure')}messages.push(message);previews.push(preview)}}}};
 const send=run(snippet('async function deliverRajanMessage(','// Phase 3. Public views'),{document,auth:{currentUser:{uid:'a'}},db,rajanSocialUser:()=>({uid:'a'}),firebase,alert:m=>alerts.push(m),console:quiet},'sendChatMessage');
 return {send,messages,alerts,previews,document};
}
test('rapid send creates one message and one preview',async()=>{
 const c=chat();await Promise.all([c.send('a_b'),c.send('a_b')]);assert.equal(c.messages.length,1);assert.equal(c.previews.length,1);
});
test('atomic failure writes neither message nor preview; retry sends just one',async()=>{
 const c=chat(true);await c.send('a_b');assert.equal(c.messages.length,0);assert.equal(c.previews.length,0);assert.equal(c.alerts.length,1);
 await c.send('a_b');assert.equal(c.messages.length,1);assert.equal(c.previews.length,1);
});
test('cross-tab sign-out removes previous chat and reloads',async()=>{
 const {window}=new JSDOM('<main id="chatMessages">Private test conversation</main>',{url:'https://example.test/'});
 window.localStorage.setItem('rajan_user','A'); let handler, reloads=0, stops=0;
 const init=run(snippet('async function initializeRajanAuth()','\ninitializeRajanAuth();'),{rajanPersistenceReady:Promise.resolve(),releaseRajanLogin(){},checkRajanLogin(){},auth:{currentUser:null,onAuthStateChanged:cb=>handler=cb},localStorage:window.localStorage,document:window.document,location:{reload:()=>reloads++},rajanAdding:'',leaveRajanAccount:()=>window.localStorage.removeItem('rajan_user'),stopRajanChatListeners:()=>stops++,stopRajanPostsListener:()=>stops++,stopRajanReelsListener:()=>stops++,clearRajanStart:()=>{},forgetOtherRajanTastes:()=>{},rajanAuthActionInProgress:false,console:quiet,alert:()=>{}},'initializeRajanAuth');
 await init();await handler(null);
 assert.equal(window.localStorage.getItem('rajan_user'),null);assert.equal(window.document.querySelector('main'),null);assert.equal(reloads,1);assert.equal(stops,3);
});
const path='a/12345678-1234-1234-1234-123456789abc.mp4';
function reel({writeFails=false,ambiguous=false,deleteFails=false,storageFails=false,initial=false}={}){
 const ids=['Url','Caption','Tags','People','Location','Audio','PollQuestion','PollA','PollB','AI','Story'];
 const {window}=new JSDOM(ids.map(x=>'<input id="rajanReel'+x+'">').join('')+'<input type="file" id="rajanReelFile"><button id="rajanReelShareBtn">share</button>',{url:'https://example.test/'});
 Object.defineProperty(window.document.querySelector('input[type=file]'),'files',{value:[{type:'video/mp4',size:1000}]});
 const stored=new Set(initial?[path]:[]),alerts=[];let metadata=initial,failStorage=storageFails;
 const ref={id:'r1',get:async()=>({exists:metadata,data:()=>({userId:'a',storagePath:path})}),set:async()=>{if(ambiguous)metadata=true;if(writeFails)throw Error('write failed');metadata=true},delete:async()=>{if(deleteFails)throw Error('delete failure');metadata=false}};
 const api=run(snippet('function rajanReelCleanupKey(','// Sound choice'),{document:window.document,localStorage:window.localStorage,auth:{currentUser:{uid:'a'}},confirm:()=>true,db:{collection:c=>c==='users'?{doc:()=>({get:async()=>({exists:true,data:()=>({})})})}:{doc:()=>ref}},firebase,addRajanCounted:(kind,ref,data)=>ref.set(data),uploadGalleryVideo:async()=>{stored.add(path);return path},validRajanStoragePath:p=>p===path,rajanReelRequest:async(u,req)=>{if(failStorage)throw Error('storage down');stored.delete(req.path)},startRajanSaving:()=>()=>{},forgetRajanShort:()=>{},dropRajanPromo:()=>{},dropRajanCollab:()=>{},myRajanCollabs:()=>({on:false}),alert:m=>alerts.push(m),console:quiet,showReels:()=>{}},'{uploadRajanReel,deleteRajanReel,retryRajanReelCleanup}');
 return {api,stored,alerts,metadata:()=>metadata,restore:()=>failStorage=false,localStorage:window.localStorage};
}
test('failed metadata publication cleans orphan video',async()=>{
 const r=reel({writeFails:true});await r.api.uploadRajanReel();assert.equal(r.stored.size,0);assert.equal(r.metadata(),false);
});
test('ambiguous publication preserves video if metadata was committed',async()=>{
 const r=reel({writeFails:true,ambiguous:true});await r.api.uploadRajanReel();assert.equal(r.stored.size,1);assert.equal(r.metadata(),true);
});
test('failed metadata deletion leaves existing video playable',async()=>{
 const r=reel({initial:true,deleteFails:true});await r.api.deleteRajanReel('r1',{});assert.equal(r.stored.size,1);assert.equal(r.metadata(),true);
});
test('failed storage deletion hides reel and persists retry until cleanup succeeds',async()=>{
 const r=reel({initial:true,storageFails:true});await r.api.deleteRajanReel('r1',{});assert.equal(r.metadata(),false);assert.equal(r.stored.size,1);assert.equal(JSON.parse(r.localStorage.getItem('rajan_reel_cleanup:a')).length,1);
 r.restore();await r.api.retryRajanReelCleanup({uid:'a'});assert.equal(r.stored.size,0);assert.equal(JSON.parse(r.localStorage.getItem('rajan_reel_cleanup:a')).length,0);
});
test('friend reel found beyond first 100, with older-page navigation',async()=>{
 const document=new JSDOM('<main id="reelsList"></main>').window.document;
 const docs=[...Array.from({length:100},(_,i)=>({id:'u'+i,data:()=>({userId:'other'})})),{id:'friend-reel',data:()=>({userId:'friend'})}];
 const query={limit:n=>({onSnapshot:cb=>{cb({docs:docs.slice(0,n),docChanges:()=>[],metadata:{fromCache:false}});return ()=>{}}}),startAfter:cursor=>({limit:n=>({get:async()=>({docs:docs.slice(docs.indexOf(cursor)+1,docs.indexOf(cursor)+1+n)})})})};
 const fn=run(snippet('function loadRajanFriendsPages(','const RAJAN_SITE'),{document,rajanReelsTab:'friends',rajanReelsUnsub:null,db:{collection:()=>({orderBy:()=>query})},rajanPhotoTime:()=>1,rajanCollabPartner:id=>id==='u5'?'friend':'',learnRajanCollab:async()=>{},watchRajanList:(q,draw)=>q.onSnapshot(draw),keepRajanShort:(list,change)=>change(),RAJAN_NOT_LOADED:'',rajanLoadError:()=>'',stopCinema:()=>{},element:(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e},rajanReelCard:doc=>{const e=document.createElement('article');e.dataset.id=doc.id;return e},alert:assert.fail},'loadRajanFriendsPages');
 fn(document.querySelector('main'),new Set(['friend']));await new Promise(resolve=>setImmediate(resolve));assert.deepEqual([...document.querySelectorAll('article')].map(card=>card.dataset.id).sort(),['friend-reel','u5'],'also the Short of somebody else that a friend made with them');
});

const privacyStub={rajanTranslation:()=>null,rajanChatTranslates:()=>false,rajanShowsSeen:()=>({then:cb=>cb(true)}),rajanPrivacyOn:()=>({then:cb=>cb(false)}),addRajanMessageMenu(){}};
test('Seen updates when only the parent receipt changes; older history is accessible',async()=>{
 const {window}=new JSDOM('<main id="chatMessages"></main>');
 let parentCallback,msgCallback,unsubs=0,scrolls=0,reads=0;
 const stamp=n=>({toMillis:()=>n});
 const messages=Array.from({length:101},(_,i)=>({id:String(i).padStart(3,'0'),data:()=>({senderId:'a',text:'M'+i,createdAt:stamp(i+1)})}));
 const query={limitToLast:()=>({onSnapshot:(_,cb)=>{msgCallback=heard(cb);return ()=>unsubs++}}),endBefore:cursor=>({limitToLast:()=>({get:async()=>({docs:messages.slice(0,messages.indexOf(cursor))})})})};
 const ref={onSnapshot:cb=>{parentCallback=cb;return ()=>unsubs++},collection:()=>({orderBy:()=>query}),update:async()=>reads++};
 const env={auth:{currentUser:{uid:'a'}},document:window.document,window:{scrollTo:()=>scrolls++,scrollY:0},db:{collection:()=>({doc:()=>ref})},rajanMessagesUnsub:null,rajanActiveChatId:'a_b',rajanTimeValue:v=>v?.toMillis?.()||0,firebase,console:quiet,alert:assert.fail,element:(tag,text,cls)=>{const node=window.document.createElement(tag);node.textContent=text;node.className=cls||'';return node},appendRajanText:(line,text)=>line.textContent=text};
 const api=run(snippet('function loadChatMessages(','async function deliverRajanMessage'),{...env,...privacyStub,savedRajanList:async()=>[],keepRajanList(){}},'{loadChatMessages,stop:()=>rajanMessagesUnsub()}');
 api.loadChatMessages('a_b',false);
 parentCallback({exists:true,data:()=>({members:['a','b'],lastReadAt:{}})});
 msgCallback({docs:messages.slice(-100)});
 const last=window.document.querySelector('p:last-of-type');
 const before=scrolls;
 assert.equal(window.document.querySelector('small'),null);
 parentCallback({exists:true,data:()=>({members:['a','b'],lastReadAt:{b:stamp(101)}})});
 assert.equal(window.document.querySelector('small').textContent,'Seen');
 assert.equal(last,window.document.querySelector('p:last-of-type'));
 assert.equal(scrolls,before);
 await window.document.querySelector('.chat-older').onclick();
 assert.equal(window.document.querySelectorAll('p').length,101);
 assert.equal(window.document.querySelector('p').textContent,'M0');
 assert.equal(window.document.querySelector('.chat-older').hidden,true);
 assert.equal(reads,0);
 api.stop(); assert.equal(unsubs,2);
});
test('simultaneous save actions preserve both items and retain other profile fields',async()=>{
 const profile={username:'member',saved:[]}; let reads=0;
 const db={collection:()=>({doc:()=>({})}),runTransaction:async cb=>{let written;const result=await cb({get:async()=>{reads++;return {data:()=>({...profile,saved:[...profile.saved]})}},set:(ref,data,opt)=>{assert.equal(opt.merge,true);written=data}});Object.assign(profile,written);return result}};
 const fn=run(snippet('let rajanMe = null;','async function loadRajanMe'),{auth:{currentUser:{uid:'a'}},db},'toggleRajanSaved');
 await Promise.all([fn({uid:'a'},'posts/one'),fn({uid:'a'},'reels/two')]);
 assert.deepEqual(profile.saved,['posts/one','reels/two']);assert.equal(profile.username,'member');assert.equal(reads,2);
 await fn({uid:'a'},'posts/one');assert.deepEqual(profile.saved,['reels/two']);
});
test('posts and reels with matching IDs receive independent view counts',async()=>{
 const counts=new Map(), markers=new Set();
 const db={collection:kind=>({doc:id=>({collection:sub=>({doc:uid=>({path:[kind,id,sub,uid].join('/'),get:async()=>({data:()=>({count:counts.get([kind,id,sub,uid].join('/'))||0})})})})})}),runTransaction:async cb=>cb({get:async r=>({exists:markers.has(r.path)}),set:(r,data)=>{if('count' in data)counts.set(r.path,(counts.get(r.path)||0)+1);else markers.add(r.path)}})};
 const fn=run(snippet('const rajanViewed = new Set();','async function paintRajanViews'),{auth:{currentUser:{uid:'a'}},db,firebase:{firestore:{FieldValue:{serverTimestamp:()=>1,increment:()=>1}}}},'rajanViewCount');
 assert.equal(await fn('posts','same','b'),1);assert.equal(await fn('reels','same','b'),1);
 assert.equal(await fn('posts','same','b'),1);assert.equal(markers.size,2);
});

test('Creator Earnings says Eligible at 1,000 views, never promises money, and keeps the last total when counting fails',async()=>{
 const {document}=new JSDOM('<section id="creatorEarnings"></section>').window;
 const auth={currentUser:{uid:'a'}}, sizes=[]; let items=250, each=4, fail=false;
 const env={document,auth,console:quiet,firebaseConfig:{projectId:'p'},readRajanCopy:async()=>null,keepRajanCopy(){},
  rajanOwnItems:async(kind,uid)=>{assert.deepEqual([kind,uid],['reels','a']);return Array.from({length:items},(_,i)=>({id:'s'+i}))},
  askRajanServer:async(parent,action,{documents})=>{if(fail)throw Error('offline');sizes.push(documents.length);return documents.map((name,i)=>i===0?{missing:name}:{found:{name,fields:{count:{integerValue:String(each)}}}})}};
 env.element=(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node};
 env.rajanSocialButton=(label,action)=>{const button=env.element('button',label);button.onclick=action;return button};
 const render=run(snippet('const RAJAN_EARNING_VIEWS','function rajanRepostButton('),env,'renderRajanEarnings');
 const text=cls=>document.querySelector('.earning-'+cls).textContent;
 await render();
 assert.deepEqual(sizes,[100,100,50]);assert.equal(text('total'),'988 / 1,000 Shorts views');assert.equal(text('status'),'12 more views to become eligible');
 each=5;await render();assert.equal(sizes.length,3,'a second visit within ten minutes asks nothing');
 await render(true);assert.equal(text('total'),'1,235 / 1,000 Shorts views');assert.equal(text('status'),'Eligible');
 const all=document.getElementById('creatorEarnings').textContent;
 assert.match(all,/Payments have not started yet/);assert.match(all,/does not mean a payment is guaranteed/);assert.doesNotMatch(all,/₹|Rs|\$/);
 fail=true;await render(true);assert.match(text('total'),/^1,235/);assert.match(text('status'),/Could not count/);
 auth.currentUser={uid:'b'};await render();assert.match(text('total'),/^—/,'another account never sees this total');
});

function signupFixture({existingAuth=false, existingProfile=null, taken=false, wrongPassword=false, failWrite=false, verified=false}={}) {
 const {window}=new JSDOM('<input id="username" value="member@example.test"><input id="password" value="test-pass"><input id="displayName" value="Member"><input id="newUsername" value="member">',{url:'https://example.test/'});
 const alerts=[], otp=[], home=[], writes=[];
 const records=new Map();
 if(existingProfile)records.set('users/a',existingProfile);
 if(taken)records.set('usernames/member',{uid:'b',username:'member'});
 let registered=existingAuth, deletes=0, complete=0, failed=failWrite;
 const user={uid:'a',email:'member@example.test',emailVerified:verified,delete:async()=>deletes++};
 const error=code=>Object.assign(Error(code),{code});
 const auth={currentUser:null,createUserWithEmailAndPassword:async()=>{if(registered)throw error('auth/email-already-in-use');registered=true;auth.currentUser=user;return {user}},
 signInWithEmailAndPassword:async()=>{if(wrongPassword)throw error('auth/invalid-credential');auth.currentUser=user;return {user}},
 signOut:async()=>{auth.currentUser=null}};
 const doc=path=>({path,get:async()=>({exists:records.has(path),data:()=>records.get(path)})});
 const db={collection:c=>({doc:id=>doc(c+'/'+id)}),runTransaction:async cb=>{
  const pending=[]; const result=await cb({get:r=>r.get(),set:(r,d)=>pending.push([r.path,d])});
  if(failed&&pending.length){failed=false;throw Error('Simulated Firestore unavailable');}
  for(const [path,data]of pending){records.set(path,data);writes.push(path)}return result;
 }};
 const code=snippet('function rajanAuthError(','// ================= EMAIL CODE');
 // Replace the screen renderer in this focused test; UI behavior is covered separately.
 const api=run(code,{auth,db,rajanNameTooClose:async()=>false,RAJAN_TOO_CLOSE:"",document:window.document,localStorage:window.localStorage,rajanPersistenceReady:Promise.resolve(),rajanAuthActionInProgress:false,rajanInvitedBy:()=>'',firebase,console:quiet,alert:m=>alerts.push(m),keepRajanAccount(){},startRajanOtp:async(u,intro)=>otp.push([u.uid,intro]),openRajanStart:()=>home.push(1),checkRajanDevice:async()=>false,element:(tag,title,cls)=>{const el=window.document.createElement(tag);el.textContent=title||'';el.className=cls||'';return el},location:{reload(){}}},'{signup,login,ensureRajanSignupProfile}');
 return {api,window,alerts,otp,home,writes,records,auth,deletes:()=>deletes};
}
test('existing authentication with missing profile safely completes signup using original credentials',async()=>{
 const f=signupFixture({existingAuth:true});await f.api.signup();
 assert.equal(f.records.get('users/a').username,'member');assert.equal(f.records.get('usernames/member').uid,'a');assert.equal(f.otp.length,1);assert.equal(f.deletes(),0);
});
test('repeat signup for existing account preserves username and profile, resumes verification',async()=>{
 const original={uid:'a',username:'original',displayName:'Original'};
 const f=signupFixture({existingAuth:true,existingProfile:original});await f.api.signup();
 assert.deepEqual(f.records.get('users/a'),original);assert.equal(f.writes.length,0);assert.equal(f.otp.length,1);assert.equal(f.deletes(),0);
});
test('duplicate email with incorrect password never changes the existing account',async()=>{
 const f=signupFixture({existingAuth:true,wrongPassword:true});await f.api.signup();
 assert.match(f.alerts[0],/Forgot Password/);assert.equal(f.records.size,0);assert.equal(f.deletes(),0);assert.equal(f.otp.length,0);
});
test('failed profile write is resumable without deleting the Firebase account',async()=>{
 const f=signupFixture({failWrite:true});await f.api.signup();assert.equal(f.records.size,0);assert.equal(f.auth.currentUser,null);assert.equal(f.deletes(),0);
 await f.api.signup();assert.equal(f.records.get('users/a').username,'member');assert.equal(f.otp.length,1);
});
test('username collision preserves another user and allows retry with a distinct handle',async()=>{
 const f=signupFixture({taken:true});await f.api.signup();assert.equal(f.records.get('usernames/member').uid,'b');assert.equal(f.records.has('users/a'),false);assert.equal(f.deletes(),0);
 f.window.document.getElementById('newUsername').value='member2';await f.api.signup();assert.equal(f.records.get('users/a').username,'member2');
});
test('logging in to an orphan account presents completion form before entering app',async()=>{
 const f=signupFixture({existingAuth:true,verified:true});await f.api.login();
 const form=f.window.document.querySelector('form');assert.match(form.textContent,/Complete your account/);assert.equal(f.home.length,0);
 const inputs=form.querySelectorAll('input');inputs[0].value='Member';inputs[1].value='member';
 await form.onsubmit({preventDefault(){}});
 assert.equal(f.records.get('users/a').username,'member');assert.equal(f.home.length,1);
});

function otpFixture(answers,linkError){
 const {window}=new JSDOM('<div class="login-form"><input id="username"><input id="password"><button>Log in</button></div>',{url:'https://example.test/'});
 const alerts=[];let links=0,reloads=0,signOuts=0;
 const user={uid:'a',email:'member@example.test',getIdToken:async()=>'t',sendEmailVerification:async()=>{links++;if(linkError)throw Object.assign(Error(linkError),{code:linkError})}};
 const code=snippet('function rajanAuthError(','async function forgotPassword(');
 const api=run(code,{auth:{currentUser:user,signOut:async()=>signOuts++},document:window.document,localStorage:window.localStorage,leaveRajanAccount(){},rajanAuthActionInProgress:false,RAJAN_STORAGE_ORIGIN:'https://mock.test',fetch:async()=>({json:async()=>answers.shift()}),console:quiet,alert:m=>alerts.push(m),element:(tag,title,cls)=>{const el=window.document.createElement(tag);if(title!=null)el.textContent=title;if(cls)el.className=cls;return el},location:{reload:()=>reloads++}},'{startRajanOtp,rajanAuthBusy}');
 return {api,user,alerts,document:window.document,count:()=>({links,reloads,signOuts})};
}
test('a used up code limit falls back to the verification link instead of a dead code screen',async()=>{
 for(const error of ['limit','mail']){
  const f=otpFixture([{error}]);await f.api.startRajanOtp(f.user,'');
  assert.equal(f.document.querySelector('.otp'),null);assert.equal(f.count().links,1);assert.match(f.alerts[0],/link bheja gaya/);
 }
});
test('a link that was sent a moment ago is explained, not reported as a failure',async()=>{
 const f=otpFixture([{error:'limit'}],'auth/too-many-requests');await f.api.startRajanOtp(f.user,'');
 assert.match(f.alerts[0],/pehle hi bheja/);
});
test('the code screen offers the link when no code arrives',async()=>{
 const f=otpFixture([{sent:true,wait:0}]);await f.api.startRajanOtp(f.user,'');
 const link=[...f.document.querySelectorAll('.otp button')].find(b=>/Link se/.test(b.textContent));
 await link.onclick();assert.deepEqual(f.count(),{links:1,reloads:1,signOuts:1});assert.match(f.alerts[0],/link bheja gaya/);
});
test('the login screen shows progress and becomes usable again',()=>{
 const f=otpFixture([]),button=f.document.querySelector('button');
 f.api.rajanAuthBusy('Login ho raha hai...');assert.equal(button.disabled,true);assert.match(f.document.querySelector('[role=status]').textContent,/Login/);
 f.api.rajanAuthBusy('');assert.equal(button.disabled,false);assert.equal(f.document.querySelectorAll('[role=status]').length,1);
});

test('the privacy policy names a real contact address in both languages',()=>{
 const page=fs.readFileSync(__dirname+'/public/privacy.html','utf8');
 const contacts=[...page.matchAll(/href="mailto:([^"]+)">([^<]+)</g)];
 assert.equal(contacts.length,2);
 for(const [,link,shown] of contacts){assert.match(link,/^[^@\s]+@[^@\s]+\.[a-z]+$/);assert.equal(shown,link);}
});

function adsFixture(bridge){
 const dom=new JSDOM('<main id="feed"></main>',{runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;w.ResizeObserver=class{observe(){}};w.SocialAndroid=bridge;
 w.rajanIsPremium=()=>!!w.premium;w.eval("function element(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}\n"+
  fs.readFileSync(__dirname+'/public/js/ads.js','utf8')+'\nObject.assign(window,{rajanFeedAds,rajanAdFailed,placeRajanAds,rajanAdSpace});');
 const cards=n=>Array.from({length:n},(_,i)=>{const card=w.document.createElement('article');card.id='p'+i;return card});
 return {w,cards,order:list=>list.map(node=>node.id||'ad').join(' ')};
}
test('the website and an app without ad ids show no ads',()=>{
 for(const bridge of [undefined,{},{adHeight:()=>0,placeAds(){}}]){
  const f=adsFixture(bridge),list=f.cards(20);
  assert.deepEqual([...f.w.rajanFeedAds()(list)],list);assert.equal(f.w.rajanAdSpace('banner'),null);
 }
});
test('feed ads keep their place behind the same photo and leave when Google has none',()=>{
 const f=adsFixture({adHeight:()=>300,placeAds(){}}),place=f.w.rajanFeedAds(),list=f.cards(12);
 assert.equal(f.order(place(list.slice(0,2))),'p0 p1');
 const first=place(list.slice(0,4));assert.equal(f.order(first),'p0 p1 p2 ad p3');
 const newer=f.w.document.createElement('article');newer.id='new';
 const second=place([newer,...list]);assert.equal(f.order(second),'new p0 p1 p2 ad p3 p4 p5 p6 p7 p8 p9 ad p10 p11');
 assert.equal(second[4],first[3]);
 f.w.document.getElementById('feed').append(...second);f.w.rajanAdFailed(first[3].dataset.adId);
 assert.equal(first[3].isConnected,false);assert.equal(place(list).filter(node=>node.dataset.ad).length,1);
});
test('the Android app can read the version and the files of an update from sw.js',()=>{
 // The same patterns as in android-build/src/com/rajan/social/SitePages.java.
 const read=name=>fs.readFileSync(__dirname+'/public/'+name,'utf8'),worker=read('sw.js');
 const version=/CACHE_NAME = "[a-z-]*v(\d{1,6})"/.exec(worker)[1],list=/APP_FILES = \[(.*?)\]/s.exec(worker)[1];
 const files=[...list.matchAll(/"\.\/([A-Za-z0-9_.\/-]+)(\?[A-Za-z0-9=._-]*)?"/g)].map(found=>found[1]);
 assert.equal(files.length,list.match(/"/g).length/2-1);
 for(const file of files)assert(fs.existsSync(__dirname+'/public/'+file),file);
 const index=read('index.html');for(const [,script] of index.matchAll(/src="(js\/[^"?]+)/g))assert(files.includes(script),script);
 assert(files.includes('js/settings.js'));assert(index.includes('js/app.js?v=social-v'+version+'"'));
 assert(index.includes('js/ads.js'));assert(read('js/settings.js').includes("RAJAN_VERSION = 'v"+version+"'"));
});
test('a Premium member sees no ads',()=>{
 const f=adsFixture({adHeight:()=>300,placeAds(){}}),list=f.cards(12);f.w.premium=true;
 assert.deepEqual([...f.w.rajanFeedAds()(list)],list);assert.equal(f.w.rajanAdSpace('banner'),null);
});
test('ads count photos only and leave the Shorts between them in place',()=>{
 const f=adsFixture({adHeight:()=>300,placeAds(){}}),photos=f.cards(5),short=f.w.document.createElement('article');short.id='short';
 const all=[photos[0],photos[1],short,photos[2],photos[3],photos[4]];
 assert.equal(f.order(f.w.rajanFeedAds()(photos,all)),'p0 p1 short p2 ad p3 p4');
});
test('the app hides an ad that a panel covers and asks for one only when it is near',()=>{
 const sent=[],f=adsFixture({adHeight:()=>300,placeAds:json=>sent.push(JSON.parse(json))}),{document}=f.w;
 const space=f.w.rajanAdSpace('native');document.getElementById('feed').append(space);
 let top=9000,over=space;
 space.getBoundingClientRect=()=>({left:12,top,width:300,height:300,bottom:top+300});document.elementFromPoint=()=>over;
 f.w.placeRajanAds();assert.deepEqual(sent,[]);
 top=100;f.w.placeRajanAds();assert.equal(sent.at(-1)[0].covered,false);assert.equal(sent.at(-1)[0].y,100);
 over=document.body;f.w.placeRajanAds();assert.equal(sent.at(-1)[0].covered,true);
 space.remove();f.w.placeRajanAds();assert.deepEqual(sent.at(-1),[]);
});
test('a message that is still saving stays last, and new messages do not move a member who reads old ones',()=>{
 const {window}=new JSDOM('<main id="chatMessages"></main>');
 Object.defineProperty(window.document.body,'scrollHeight',{value:5000});
 const page={innerHeight:800,scrollY:0,scrollTo:(x,y)=>{page.scrollY=y}};let show;
 const message=(id,senderId,at)=>({id,data:()=>({senderId,text:id,createdAt:at&&{toMillis:()=>at}})});
 const query={limitToLast:()=>({onSnapshot:(_,cb)=>{show=heard(cb);return ()=>{}}})};
 const ref={onSnapshot:()=>()=>{},collection:()=>({orderBy:()=>query}),update:async()=>{}};
 const env={auth:{currentUser:{uid:'a'}},document:window.document,window:page,db:{collection:()=>({doc:()=>ref})},rajanMessagesUnsub:null,rajanActiveChatId:'a_b',rajanTimeValue:v=>v?.toMillis?.()||0,firebase,console:quiet,alert:assert.fail,element:(tag,text,cls)=>{const node=window.document.createElement(tag);node.textContent=text;node.className=cls||'';return node},appendRajanText:(line,text)=>line.textContent=text};
 run(snippet('function loadChatMessages(','async function deliverRajanMessage'),{...env,...privacyStub,savedRajanList:async()=>[],keepRajanList(){}},'loadChatMessages')('a_b',false);
 const texts=()=>[...window.document.querySelectorAll('p')].map(p=>p.textContent);
 const old=[message('m1','b',1),message('m2','a',2)];
 show({docs:old});assert.equal(page.scrollY,5000);
 page.scrollY=100;
 show({docs:[...old,message('z','a',null),message('c','a',null)]});
 assert.deepEqual(texts(),['m1','m2','z','c']);assert.equal(page.scrollY,5000);
 page.scrollY=100;
 show({docs:[...old,message('z','a',3),message('c','a',4),message('m5','b',5)]});
 assert.deepEqual(texts(),['m1','m2','z','c','m5']);assert.equal(page.scrollY,100);
});
test('a chat that looks missing for a moment keeps its messages',()=>{
 const {window}=new JSDOM('<main id="chatMessages"></main>');let chat,show;
 const stamp=n=>({toMillis:()=>n}),message=(id,at)=>({id,data:()=>({senderId:'a',text:id,createdAt:stamp(at)})});
 const ref={onSnapshot:cb=>{chat=cb;return ()=>{}},collection:()=>({orderBy:()=>({limitToLast:()=>({onSnapshot:(_,cb)=>{show=heard(cb);return ()=>{}}})})}),update:async()=>{}};
 const env={auth:{currentUser:{uid:'a'}},document:window.document,window:{innerHeight:800,scrollY:0,scrollTo(){}},db:{collection:()=>({doc:()=>ref})},rajanMessagesUnsub:null,rajanActiveChatId:'a_b',rajanTimeValue:v=>v?.toMillis?.()||0,firebase,console:quiet,alert:assert.fail,element:(tag,text,cls)=>{const node=window.document.createElement(tag);node.textContent=text;node.className=cls||'';return node},appendRajanText:(line,text)=>line.textContent=text};
 run(snippet('function loadChatMessages(','async function deliverRajanMessage'),{...env,...privacyStub,savedRajanList:async()=>[],keepRajanList(){}},'loadChatMessages')('a_b',false);
 const texts=()=>[...window.document.querySelectorAll('p,small')].map(node=>node.textContent);
 // Firestore reports this when the read receipt is saved before the chat itself has arrived.
 show({docs:[message('m1',1)]});chat({exists:false,metadata:{fromCache:false},data:()=>undefined});
 assert.deepEqual(texts(),['m1']);
 chat({exists:true,data:()=>({members:['a','b'],lastReadAt:{b:stamp(5)}})});show({docs:[message('m1',1),message('m2',2)]});
 assert.deepEqual(texts(),['m1','m2','Seen']);
 chat({exists:true,data:()=>({members:['b','c']})});assert.deepEqual(texts(),[]);
});
test('log out removes chat and Shorts drafts but keeps pending video cleanup',()=>{
 const {window}=new JSDOM('',{url:'https://example.test/'}),{localStorage}=window;
 for(const key of ['rajan_draft:a:photo','rajan_reel_draft:a','rajan_reel_cleanup:a','rajan_draft:b:photo'])localStorage.setItem(key,'x');
 const essentials=fs.readFileSync(__dirname+'/public/js/essentials.js','utf8');
 const at=essentials.indexOf('function clearRajanDrafts(');
 // Object.keys of jsdom storage lists the stored keys, as in a browser.
 run(essentials.slice(at,essentials.indexOf("document.addEventListener('input'",at)),{localStorage,auth:{currentUser:{uid:'a'}}},'clearRajanDrafts')();
 // The other account of this phone keeps its draft.
 assert.deepEqual(Object.keys(localStorage).sort(),['rajan_draft:b:photo','rajan_reel_cleanup:a']);
});
test('a start without a connection keeps the member logged in and offers a retry',async()=>{
 for(const [code,signOuts] of [['unavailable',0],['permission-denied',1]]){
  const {window}=new JSDOM('<div class="login-form"></div>',{url:'https://example.test/'}),{document}=window,user={uid:'a',emailVerified:true};
  let start,left=0,reloads=0;
  const env={rajanPersistenceReady:Promise.resolve(),releaseRajanLogin(){},checkRajanLogin(){},auth:{currentUser:user,onAuthStateChanged:cb=>start=cb,signOut:async()=>{left++}},document,window,localStorage:window.localStorage,location:{reload:()=>reloads++},rajanAuthActionInProgress:false,rajanStart:null,readRajanStart:async()=>null,clearRajanStart(){},loadRajanSafety(){},openRajanFeed(){},rajanAuthBusy(){},continueRajanAccount:async()=>{throw Object.assign(Error('no answer'),{code})},rajanAuthError:error=>error.code,element:(tag,text,cls)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node},alert(){},console:quiet};
  await run(snippet('function showRajanRetry(','\ninitializeRajanAuth();'),env,'initializeRajanAuth')();await start(user);
  const retry=[...document.querySelectorAll('button')].find(button=>button.textContent==='Dobara try karein');
  assert.equal(left,signOuts);assert.equal(!!retry,!signOuts);
  if(retry){retry.click();assert.equal(reloads,1);window.dispatchEvent(new window.Event('online'));assert.equal(reloads,2)}
 }
});
test('followers that come after a page of blocked accounts are found',async()=>{
 const {document}=new JSDOM('').window,node=(tag,text)=>{const made=document.createElement(tag);made.textContent=text??'';return made};
 const follows=[...Array.from({length:15},(_,i)=>'blocked'+i),'friend'].map(followerId=>({data:()=>({followerId})}));
 const from=start=>({limit:n=>({get:async()=>{const docs=follows.slice(start,start+n);return {docs,size:docs.length}},startAfter:last=>from(follows.indexOf(last)+1).limit(n)})});
 const env={db:{collection:()=>({where:()=>from(0)})},panel:()=>document.body,element:node,rajanSocialButton:text=>node('button',text),rajanAvatar:()=>node('span'),handleFor:async id=>id,rajanName:(uid,name,before)=>node('strong',before+name),rajanBlocked:id=>id.startsWith('blocked'),publicCard(){},addRajanFollow(){}};
 await run(snippet('async function peopleList(','// Read existing activity'),{auth:{currentUser:{uid:'b'}},...env},'peopleList')('a','followingId');
 assert.match(document.body.textContent,/@friend/);assert.doesNotMatch(document.body.textContent,/No accounts yet/);
});
test('Follow and Like do what the button says, also when the stored state differs',async()=>{
 const {document}=new JSDOM('<div id="box"></div>').window,box=document.getElementById('box');
 let stored=true;
 const ref={id:'a_b',get:()=>new Promise(()=>{})};
 const db={collection:()=>({doc:()=>ref}),runTransaction:run=>run({get:async()=>({exists:stored}),set:()=>stored=true,delete:()=>stored=false})};
 let saved=null;
 const env={learnRajanFollow(){},readRajanCopy:async()=>saved,keepRajanCopy:(name,value)=>saved=value(),auth:{currentUser:{uid:'a'}},db,firebase,rajanFollowing:new Map(),document,rajanSocialUser:()=>({uid:'a'}),rajanSocialButton:(text,action)=>{const made=document.createElement('button');made.textContent=text;made.press=()=>action(made);return made}};
 const add=run(snippet('function addRajanFollow(','\n}\n')+'\n}',env,'addRajanFollow');
 add(box,'b');add(box,'b');const [first,second]=box.children;
 await first.press();assert.equal(stored,true);
 assert.equal(second.textContent,'Following');
 await second.press();assert.equal(stored,false);assert.equal(first.textContent,'Follow');
 // The phone remembers it for the next visit, before the server answers.
 saved=['b','c'];add(box,'b');await new Promise(setImmediate);assert.equal(box.children[2].textContent,'Following');
 await box.children[2].press();await new Promise(setImmediate);assert.deepEqual(saved,['c']);
});
test('the account check waits for the server, not for the copy in memory',async()=>{
 let send,stopped=0;
 const read=run(snippet('function rajanServerDoc(','\n}\n')+'\n}',{},'rajanServerDoc');
 const answer=read({onSnapshot:(options,next)=>{send=next;return ()=>stopped++}});
 send({metadata:{fromCache:true},exists:false});assert.equal(stopped,0);
 send({metadata:{fromCache:false},exists:true});assert.equal((await answer).exists,true);assert.equal(stopped,1);
});
test('a chat that is ready late does not open over another screen',async()=>{
 for(const moved of [false,true]){
  const {document}=new JSDOM('<main id="search"></main>').window;let ready,opened=0;
  const env={auth:{currentUser:{uid:'a'}},document,console:quiet,alert:assert.fail,ensureRajanChat:()=>new Promise(resolve=>ready=resolve),showChat:async()=>{opened++}};
  const asked=run(snippet('async function openChatWithUser(','// A first message from someone'),env,'openChatWithUser')('b','bravo');
  if(moved)document.body.innerHTML='<main id="home"></main>';
  ready({id:'a_b'});await asked;assert.equal(opened,moved?0:1);
 }
});
test('all followers are read, and the newest is in the notifications',async()=>{
 const follows=Array.from({length:250},(_,i)=>({data:()=>({followerId:'m'+i})})),sizes=[];
 const from=start=>({limit:n=>({get:async()=>{sizes.push(n);const docs=follows.slice(start,start+n);return {docs,size:docs.length}},startAfter:last=>from(follows.indexOf(last)+1).limit(n)})});
 const all=await run(snippet('async function rajanAllFollows(','async function rajanFollowedIds('),{db:{collection:()=>({where:()=>from(0)})}},'rajanAllFollows')('followingId','a');
 assert.equal(all.at(-1).data().followerId,'m249');assert.equal(all.length,250);assert.ok(sizes.every(n=>n<=101));
});
test('reposts by blocked members are left out once the block list is here',async()=>{
 const blocked=new Set();let ready;
 const entry=(userId,contentId)=>({data:()=>({userId,username:userId,kind:'posts',contentId,createdAt:null})});
 const db={collection:()=>({orderBy:()=>({limit:()=>({get:async()=>[entry('carol','p1'),entry('dave','p2')]})})})};
 const asked=run(snippet('async function rajanRepostGroups(','function labelRajanRepost('),{auth:{currentUser:{uid:'a'}},db,rajanSafety:{ready:new Promise(resolve=>ready=resolve)},rajanBlocked:uid=>blocked.has(uid),handleFor:async id=>id==='dave'?'dave2':'',rajanTimeValue:()=>0},'rajanRepostGroups')('posts');
 blocked.add('carol');ready();assert.deepEqual((await asked).map(group=>[group.id,group.names]),[['p2',['dave2']]]);
});
test('the device list keeps a newer request to log out',async()=>{
 const essentials=fs.readFileSync(__dirname+'/public/js/essentials.js','utf8'),at=essentials.indexOf('let rajanDeviceChecked');
 const source=essentials.slice(at,essentials.indexOf('async function forgetRajanDevice(',at));
 const user={uid:'a',getIdTokenResult:async()=>({authTime:new Date(5000).toISOString()})};
 for(const [devices,cleared] of [[{},false],[{d1:{out:{toMillis:()=>1000}}},true]]){
  let change;const env={db:{collection:()=>({doc:()=>({update:async value=>{change=value}})})},firebase:{firestore:{FieldValue:{serverTimestamp:()=>123,delete:()=>null}}},rajanDeviceId:()=>'d1',rajanDeviceName:()=>'Phone',rajanTimeValue:v=>v?.toMillis?.()||0,console:quiet};
  assert.equal(await run(source,env,'checkRajanDevice')(user,devices),false);
  assert.equal('devices.d1' in change,false);assert.equal(change['devices.d1.name'],'Phone');assert.equal('devices.d1.out' in change,cleared);
 }
});
function galleryWorker() {
 const store=new Map(), handlers={}, site='https://example.test/RAJAN-SOCIAL/';
 const url=key=>new URL(key.url || key,site).href;
 const cache={
  put:async(key,response)=>store.set(url(key),response),
  match:async key=>store.get(url(key))?.clone(),
  keys:async()=>[...store.keys()].map(key=>new Request(key)),
  delete:async key=>store.delete(url(key))
 };
 const caches={
  delete:async()=>store.clear(), open:async()=>cache,
  match:async(key,opts)=>opts?.cacheName?.startsWith('rajan-social-') ? undefined : cache.match(key)
 };
 const Answer=Object.assign(function(...args){return new Response(...args)},{redirect:(to,status)=>({to,status})});
 const self={location:new URL(site+'sw.js'),crypto,addEventListener:(name,fn)=>handlers[name]=fn};
 const network=async()=>new Response('network',{status:404});
 Function('self','caches','Response','fetch',fs.readFileSync(__dirname+'/public/sw.js','utf8'))(self,caches,Answer,network);
 const send=request=>{
  let answer;
  handlers.fetch({request,respondWith:value=>answer=value});
  return answer;
 };
 const share=async(...files)=>{
  const body=new FormData();files.forEach(file=>body.append('video',file));
  const {to,status}=await send(new Request(site+'share-video',{method:'POST',body}));
  assert.equal(status,303);return new URL(to,site).hash;
 };
 return {site,store,cache,caches,send,share};
}
const clip=name=>new File([name],name,{type:'video/mp4'});
function galleryPage(worker,hash='',supported=true) {
 const {window}=new JSDOM('<div class="login-form"></div>',{url:worker.site+hash});
 const {document,localStorage}=window,alerts=[],posts=[],auth={currentUser:{uid:'a'}};
 window.caches=worker.caches;
 const noop=()=>{};
 class Transfer {
  files=[];
  items={add:f=>this.files.push(f)};
 }
 const env={window,document,auth,localStorage,firebase,alert:m=>alerts.push(m),console:quiet,
  element:tag=>document.createElement(tag),DataTransfer:supported?Transfer:undefined,
  rajanIsPlus:()=>false,rajanAiCaption:()=>'',myRajanCollabs:()=>({on:false}),
  paintRajanInvites:noop,loadRajanCollabs:noop,rajanAt:noop,stopRajanReelsListener:noop,rajanReelsTab:'',showHome:noop,rajanNav:noop,rajanIcon:noop,
  loadRajanMe:noop,paintRajanFriends:noop,loadRajanReels:noop,previewRajanLocalReel:noop,
  rajanCreate:()=>Object.defineProperty(document.querySelector('#rajanReelFile'),'files',{writable:true,value:[]}),
  startRajanSaving:()=>noop,uploadGalleryVideo:async()=>path,
  db:{collection:()=>({doc:()=>({id:'r1',get:async()=>({exists:false})})})},
  addRajanCounted:async(kind,ref,data)=>posts.push(data)
 };
 const code=snippet('function saveRajanReelDraft(', 'const RAJAN_STORAGE_ORIGIN')+
  snippet('function rajanReelCleanupKey(','// Sound choice')+
  snippet('function showReels(', 'function rajanEscapeProfileText(')+
  fs.readFileSync(__dirname+'/public/js/share-video.js','utf8');
 const api=run(code,env,'{openRajanSharedVideo,showReels,saveRajanReelDraft,uploadRajanReel}');
 return {api,alerts,posts,auth,window,localStorage,el:id=>document.getElementById('rajanReel'+id)};
}
test('gallery accepts MP4 and WebM, rejects bad types and oversized or missing files',async()=>{
 const w=galleryWorker();
 const hash=await w.share(clip('मेरा.mp4'));
 assert.match(hash,/^#shared-video=[0-9a-f-]{36}$/);
 const kept=[...w.store.values()][0];
 assert.equal(decodeURIComponent(kept.headers.get('X-Name')),'मेरा.mp4');
 assert.equal(await kept.clone().text(),'मेरा.mp4');
 const second=await w.share(new File(['a'],'a.WEBM'));
 assert.notEqual(hash,second);
 assert.equal([...w.store.values()].at(-1).headers.get('Content-Type'),'video/webm');
 for(const type of ['video/quicktime','video/mp4-extra'])
  assert.equal(await w.share(new File(['a'],'a.mp4',{type})),'#shared-video=type');
 assert.equal(await w.share(new File([new Uint8Array(50*1024*1024+1)],'a.mp4',{type:'video/mp4'})),'#shared-video=big');
 assert.equal(await w.share(),'#shared-video=failed');
 assert.equal(w.store.size,2);
 assert.equal(w.send(new Request(w.site+'elsewhere',{method:'POST'})),undefined);
});
test('ordinary launches and rejected shares never take another tab’s video',async()=>{
 const w=galleryWorker();
 await w.share(clip('first.mp4'));
 for(const hash of ['', '#shared-video=failed', '#shared-video=type', '#shared-video=unknown']) {
  assert.equal(await galleryPage(w,hash).api.openRajanSharedVideo(),false);
 }
 assert.equal(w.store.size,1);
});
test('two shares opened in reverse order stay separate and are consumed once',async()=>{
 const w=galleryWorker();
 const first=await w.share(clip('one.mp4')), second=await w.share(clip('two.mp4'));
 for(const [hash,name] of [[second,'two.mp4'],[first,'one.mp4']]){
  const p=galleryPage(w,hash);
  assert.equal(await p.api.openRajanSharedVideo(),true);
  assert.equal(p.el('File').files[0].name,name);
  assert.equal(await p.api.openRajanSharedVideo(),false);
 }
 assert.equal(w.store.size,0);
});
test('an app GET cannot serve a private cached gallery response',async()=>{
 const w=galleryWorker();
 await w.share(clip('private.mp4'));
 const result=await w.send(new Request([...w.store.keys()][0]));
 assert.notEqual(result?.status,200);
});
test('gallery form and publish are isolated from a regular Short draft',async()=>{
 const w=galleryWorker(),p=galleryPage(w,await w.share(clip('new.mp4')));
 const key='rajan_reel_draft:a';
 const draft=JSON.stringify({rajanReelCaption:'old',rajanReelLocation:'private',rajanReelStory:true,
  rajanReelAI:true,rajanReelPollQuestion:'poll',rajanReelUrl:'https://example.test/old.mp4',rajanReelPeople:'@friend'});
 p.localStorage.setItem(key,draft);
 assert.equal(await p.api.openRajanSharedVideo(),true);
 for(const id of ['Caption','Location','PollQuestion','Url','People'])assert.equal(p.el(id).value,'',id);
 for(const id of ['AI','Story'])assert.equal(p.el(id).checked,false,id);
 p.el('Caption').value='new';p.api.saveRajanReelDraft();
 assert.equal(p.localStorage.getItem(key),draft);
 await p.api.uploadRajanReel();
 assert.equal(p.posts[0].caption,'new');
 assert.equal(p.posts[0].storyRequested,false);
 assert.equal(p.posts[0].location,'');
 assert.equal(p.localStorage.getItem(key),draft);
 p.api.showReels();assert.equal(p.el('Caption').value,'old');
});
test('publishing a regular Short only clears its own unmodified draft',async()=>{
 for(const edited of [true,false]){
  const p=galleryPage(galleryWorker());
  p.api.showReels();
  p.el('Caption').value='sending';p.el('Url').value='https://example.test/clip.mp4';p.api.saveRajanReelDraft();
  const pending=p.api.uploadRajanReel();
  if(edited){p.el('Caption').value='next';p.api.saveRajanReelDraft();}
  await pending;
  assert.equal(p.posts[0].caption,'sending');
  assert.equal(p.el('Caption').value,edited?'next':'');
 }
});
test('unsupported transfer gives the member a manual file picker',async()=>{
 const w=galleryWorker(), p=galleryPage(w,await w.share(clip('one.mp4')),false);
 assert.equal(await p.api.openRajanSharedVideo(),true);
 assert.ok(p.el('File'));assert.match(p.alerts.at(-1),/Gallery/i);
});
test('an expired legacy share is discarded without opening the composer',async()=>{
 const w=galleryWorker();
 await w.cache.put('./share-video',new Response('old',{headers:{'X-Time':String(Date.now()-3601000),'Content-Type':'video/mp4','X-Name':'old.mp4'}}));
 const p=galleryPage(w,'#shared-video');
 assert.equal(await p.api.openRajanSharedVideo(),false);
 assert.equal(w.store.size,0);assert.equal(p.el('File'),null);
});
test('OTP verification prevents a competing resend or link request', async () => {
 const replies=[{wait:0},{error:'wrong',left:4},{wait:0}];
 const f=otpFixture(replies);
 await f.api.startRajanOtp(f.user,'');
 const [verify,resend,link]=f.document.querySelectorAll('.otp button');
 const input=f.document.querySelector('#otpCode');
 input.value='123456';
 const pending=input.oninput();
 const locked=[verify,resend,link,input].every(el=>el.disabled);
 await Promise.all([pending,resend.onclick()]);
 assert.equal(locked,true);
 assert.equal(replies.length,1);
 assert.match(f.document.querySelector('.otp-status').textContent,/4 mauke/);
 assert.equal(resend.disabled,false);
});
test('OTP resend recovers when refreshing a verified session fails', async () => {
 const f=otpFixture([{wait:0},{verified:true},{wait:0}]);
 f.user.reload=async()=>{throw Object.assign(Error('offline'),{code:'auth/network-request-failed'})};
 await f.api.startRajanOtp(f.user,'');
 const resend=f.document.querySelectorAll('.otp button')[1];
 await resend.onclick();
 assert.equal(resend.disabled,false);
 assert.match(f.document.querySelector('.otp-status').textContent,/Internet/);
 await resend.onclick();
 assert.match(f.document.querySelector('.otp-status').textContent,/Naya code bhej diya/);
});
test('pasting six Hindi digits with spaces verifies once without truncation', async () => {
 const replies=[{wait:0},{error:'wrong',left:4}];
 const f=otpFixture(replies);
 await f.api.startRajanOtp(f.user,'');
 const input=f.document.querySelector('#otpCode');
 input.value='१२३ ४५६'.slice(0,input.maxLength);
 await input.oninput();
 assert.equal(replies.length,0);
});

test('every file names the same version, or members would not be offered the update',()=>{
 const read=file=>fs.readFileSync(__dirname+'/public/'+file,'utf8');
 const version=/RAJAN_VERSION = 'v(\d+)'/.exec(read('js/settings.js'))[1];
 assert.ok(read('sw.js').startsWith('const CACHE_NAME = "rajan-social-social-v'+version+'";'));
 for(const file of ['index.html','sw.js','privacy.html','terms.html','child-safety.html','delete-account.html','js/essentials.js','js/translate.js'])
  for(const [link,found] of read(file).matchAll(/\?v=(?:social-v)?(\d+)/g))assert.equal(found,version,file+': '+link);
 const scripts=[...read('index.html').matchAll(/src="(js\/[^"]+)"/g)].map(match=>match[1]);
 for(const script of scripts)assert.ok(read('sw.js').includes('"./'+script+'"'),script+' is missing in sw.js');
});
test('a saved list is drawn first, also after an empty answer without a connection, and the server decides',async()=>{
 const doc=(id,at,text='saved')=>({id,data:()=>({createdAt:at,text})}),drawn=[],kept=[];let next;
 const env={savedRajanList:async()=>[doc('new',3),doc('gone',2),doc('old',1)],keepRajanList:(name,snap)=>kept.push(snap.metadata.fromCache),rajanPhotoTime:item=>item.data().createdAt};
 const stop=run(snippet('function watchRajanList(',"// The server's copy of a document."),env,'watchRajanList')({onSnapshot:(options,cb)=>{next=cb;return ()=>{}}},
  snap=>drawn.push([snap.docs.map(item=>item.id+':'+item.data().text).join(),snap.docChanges().filter(change=>change.type==='removed').map(change=>change.doc.id).join()]),assert.fail,'shorts');
 const answer=(docs,fromCache)=>next({docs,size:docs.length,empty:!docs.length,metadata:{fromCache},docChanges:()=>docs});
 answer([],true);await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(drawn.at(-1),['new:saved,gone:saved,old:saved','']);
 answer([doc('old',1,'live')],true);assert.equal(drawn.at(-1)[0],'new:saved,gone:saved,old:live');
 answer([doc('new',3,'live'),doc('old',1,'live')],false);assert.deepEqual(drawn.at(-1),['new:live,old:live','gone']);
 stop();
});
test('a failed profile read does not start another save of the first screen',()=>{
 const settings=fs.readFileSync(__dirname+'/public/js/settings.js','utf8'),at=settings.indexOf('function applyRajanSettings(');
 const source=settings.slice(at,settings.indexOf('\n}',at)+2);
 for(const [failed,saves] of [[true,0],[false,1]]){
  const {document}=new JSDOM('').window;let saved=0;
  run(source,{document,rajanSettings:()=>({}),hideRajanContent:()=>{},paintRajanPremium:()=>{},paintRajanDaily:()=>{},refreshRajanSettings:()=>{},rajanFeed:{ready:true},rajanMe:{failed},keepRajanStart:()=>{saved++}},'applyRajanSettings')();
  assert.equal(saved,saves);
 }
});

// One page of the app on a phone. Storage stays, as it does when the page is loaded again.
function phone(){
 const {window}=new JSDOM('',{url:'https://example.test/app/'}),{localStorage,sessionStorage}=window;
 const code=fs.readFileSync(__dirname+'/public/js/accounts.js','utf8'),closed=[];
 return {window,localStorage,sessionStorage,closed,open(uid){
  let reloads=0;
  const app=name=>({auth:()=>({onAuthStateChanged:cb=>{setTimeout(cb);return()=>{}},signOut:async()=>closed.push(name)})});
  const page={history:window.history,location:{pathname:'/app/',reload:()=>reloads++},addEventListener(){}};
  const env={localStorage,sessionStorage,window:page,auth:{currentUser:uid?{uid}:null},db:{waitForPendingWrites:async()=>{}},rajanSaving:new Set(),rajanUnsaved:()=>false,confirm:()=>true,alert(){},console:quiet,RAJAN_PHOTO:/^data:image/,rajanSmallPhoto:async()=>'data:image/small',clearRajanPrivate:async()=>{},firebaseConfig:{},firebase:{app:()=>app(''),initializeApp:(config,name)=>app(name)}};
  const api=run(code,env,'{slot:rajanSlot,adding:()=>rajanAdding,rajanAccounts,keepRajanAccount,leaveRajanAccount,switchRajanAccount,addRajanAccount}');
  return {...api,reloads:()=>reloads};
 }};
}
test('accounts on one phone each get their own login, and switching or logging out opens the right one',async()=>{
 const p=phone();
 p.localStorage.setItem('rajan_username','alpha');
 let page=p.open('a');assert.equal(page.slot,'');page.keepRajanAccount('a',{username:'alpha',displayName:'Alpha'});
 await page.addRajanAccount();assert.equal(page.reloads(),1);
 // Closing the app now leads back to the first account.
 assert.equal(p.localStorage.getItem('rajan_username'),'alpha');assert.equal(p.localStorage.getItem('rajan_slot'),null);
 page=p.open(null);assert.equal(page.slot,'account-1');
 // The login page of the new account must not touch the one in use.
 page.leaveRajanAccount(false);assert.equal(p.localStorage.getItem('rajan_username'),'alpha');assert.equal(page.rajanAccounts().length,1);
 page.keepRajanAccount('b',{username:'bravo',displayName:'Bravo'});assert.equal(page.adding(),'');
 page=p.open('b');assert.equal(page.slot,'account-1');assert.deepEqual(page.rajanAccounts().map(x=>x.name),['alpha','bravo']);
 await page.switchRajanAccount(page.rajanAccounts()[0]);assert.equal(p.localStorage.getItem('rajan_username'),'alpha');
 page=p.open('a');assert.equal(page.slot,'');
 page.leaveRajanAccount();assert.equal(p.localStorage.getItem('rajan_username'),'bravo');
 page=p.open('b');assert.equal(page.slot,'account-1');assert.deepEqual(page.rajanAccounts().map(x=>x.uid),['b']);
 page.leaveRajanAccount();
 assert.equal(p.localStorage.getItem('rajan_user'),null);assert.equal(p.open(null).slot,'');assert.deepEqual(p.open(null).rajanAccounts(),[]);
});
test('adding an account that is already on the phone replaces its old login',async()=>{
 const p=phone();p.open('a').keepRajanAccount('a',{username:'alpha'});
 await p.open('a').addRajanAccount();
 const page=p.open(null);page.keepRajanAccount('a',{username:'alpha'});
 await new Promise(resolve=>setTimeout(resolve,20));
 assert.deepEqual(page.rajanAccounts().map(x=>[x.slot,x.uid]),[['account-1','a']]);assert.deepEqual(p.closed,['']);
});
test('an ended login leaves the list but does not silently open another account',()=>{
 const p=phone();p.open('a').keepRajanAccount('a',{username:'alpha'});
 p.sessionStorage.setItem('rajan_adding','account-1');p.open(null).keepRajanAccount('b',{username:'bravo'});
 p.open(null).leaveRajanAccount(false);
 assert.equal(p.localStorage.getItem('rajan_user'),null);assert.equal(p.localStorage.getItem('rajan_slot'),'account-1');
 assert.deepEqual(p.open(null).rajanAccounts().map(x=>x.name),['alpha']);
});
test('a tag belongs to the member who had that username when the Short was shared',()=>{
 const names=fs.readFileSync(__dirname+'/public/js/username.js','utf8');
 const tags=run(names.slice(names.indexOf('function rajanTagsMe('))+snippet('function rajanTagsMember('),{rajanTimeValue:v=>v},'rajanTagsMe');
 const me={username:'newname',usernameAt:200,pastUsernames:[{name:'oldname',from:100,until:200}]};
 assert.deepEqual([['@oldname',150],['@oldname',250],['@oldname',50],['@newname',250],['@newname',150]].map(([taggedPeople,createdAt])=>tags({taggedPeople,createdAt},me)),[true,false,false,true,false]);
 assert.equal(tags({taggedPeople:'@first',createdAt:5},{username:'first'}),true);
});
test('a Short linked from Wikimedia shows its picture there, and a tile shows only the title',()=>{
 const document=new JSDOM('').window.document;
 const element=(tag,text,name)=>{const made=document.createElement(tag);if(text!=null)made.textContent=text;if(name)made.className=name;return made};
 const tile=run(snippet('function rajanShortPicture(','async function loadRajanExplore('),{document,element,rajanBlocked:()=>false,rajanIcon:()=>'',onFirstView(){},rajanSocialButton:()=>element('button'),validRajanStoragePath:()=>true},'rajanMediaTile');
 const made=data=>tile('reels',{id:'x',data:()=>({userId:'a',...data})});
 const site='https://upload.wikimedia.org/wikipedia/commons/',caption='Title\n\nVideo: Someone / Wikimedia Commons, CC0\nhttps://x.test';
 const commons=made({videoUrl:site+'transcoded/a/a1/It%27s_(1).webm/It%27s_(1).webm.480p.vp9.webm',caption});
 assert.equal(commons.querySelector('img').src,site+'thumb/a/a1/It%27s_(1).webm/330px--It%27s_(1).webm.jpg');
 assert.equal(commons.querySelector('small').textContent,'Title');
 commons.querySelector('img').onerror();assert.equal(commons.querySelector('img'),null);
 for(const data of [{videoUrl:'https://example.test/a/a1/x.webm'},{videoUrl:'',storagePath:'a/x.mp4'}])assert.equal(made(data).querySelector('img'),null);
 assert.match(fs.readFileSync(__dirname+'/public/index.html','utf8'),/img-src [^;]*https:\/\/upload\.wikimedia\.org/);
});

// The phone's store for watched Shorts, with a server that counts downloads.
function videoPhone(){
 const {window}=new JSDOM('',{url:'https://example.test/app/'}),stores=new Map(),asked=[];
 const open=async name=>{if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {match:async at=>store.get(at),put:async(at,answer)=>void store.set(at,answer),delete:async at=>store.delete(at),keys:async()=>[...store.keys()].map(url=>({url}))}};
 const page={location:window.location,caches:{open,delete:async name=>stores.delete(name)}},auth={currentUser:{uid:'a'}},gone=new Set();
 const answer=(size,type='video/mp4')=>({ok:true,headers:{get:name=>name==='Content-Type'?type:String(size)},body:{cancel:async()=>{}},blob:async()=>({size})});
 let size=10*1024*1024,type;
 class Kept{constructor(file){this.file=file}async blob(){return this.file}}
 let clock=1000;
 const env={window:page,localStorage:window.localStorage,auth,rajanGoneShorts:gone,RAJAN_STORAGE_ORIGIN:'https://store.test',Response:Kept,navigator:{},AbortSignal,setTimeout:fn=>fn(),Date:{now:()=>++clock},
  URL:Object.assign(function(...a){return new URL(...a)},{createObjectURL:file=>'blob:'+file.size}),console:quiet,clearRajanStart(){},
  fetch:async url=>{asked.push(url);return answer(size,type)},rajanReelViewUrl:async(user,id)=>'https://store.test/'+id};
 const code=fs.readFileSync(__dirname+'/public/js/kept.js','utf8');
 const api=run(code,env,'{saveRajanVideo,keptRajanVideo,rajanShortSource,dropRajanVideo,clearRajanVideos,keepRajanVideo,list:rajanVideoList,wait:()=>rajanVideoSaving}');
 return {...api,asked,gone,auth,stores,answers:(a,b)=>{size=a;type=b}};
}
test('a watched Short plays from the phone, and the ones not played for longest make room',async()=>{
 const p=videoPhone(),src=id=>'https://store.test/'+id,data={storagePath:'x'};
 assert.equal(await p.rajanShortSource('s0',data),src('s0'));
 for(let i=0;i<15;i++)await p.saveRajanVideo('s'+i,src('s'+i));
 assert.equal(Object.keys(p.list()).length,15);
 assert.match(await p.rajanShortSource('s0',data),/^blob:/);
 await p.saveRajanVideo('s0',src('s0'));assert.equal(p.asked.length,15);
 await p.saveRajanVideo('s15',src('s15'));
 assert.equal(Object.keys(p.list()).length,15);assert.equal(p.list().s1,undefined);assert.ok(p.list().s0);assert.equal(p.stores.get('social-videos').size,15);
 await p.dropRajanVideo('s0');assert.equal(await p.rajanShortSource('s0',data),src('s0'));
 await p.clearRajanVideos();assert.deepEqual(p.list(),{});assert.equal(p.stores.size,0);
});
test('the phone does not keep videos that are too large, deleted, from other sites or of someone who logged out',async()=>{
 const p=videoPhone();
 p.answers(31*1024*1024);await p.saveRajanVideo('big','https://store.test/big');
 p.answers(1000,'text/html');await p.saveRajanVideo('page','https://store.test/page');
 p.answers(1000);await p.saveRajanVideo('other','https://example.test/x.mp4');
 p.gone.add('gone');await p.saveRajanVideo('gone','https://store.test/gone');
 p.auth.currentUser=null;await p.saveRajanVideo('out','https://store.test/out');
 assert.deepEqual(p.list(),{});assert.deepEqual(p.asked,['https://store.test/big','https://store.test/page']);
});
test('a Short is kept only after the player has all of it',async()=>{
 const p=videoPhone();let run;
 const video={duration:10,currentTime:5,buffered:{length:1,start:()=>0,end:()=>6},getAttribute:()=>'https://store.test/v',addEventListener:(name,fn)=>{if(name==='timeupdate')run=fn}};
 p.keepRajanVideo(video,'v');run();await p.wait();assert.equal(p.asked.length,0);
 video.buffered.end=()=>10;run();run();await p.wait();assert.equal(p.asked.length,1);assert.ok(p.list().v);
});
test('QR codes stay as they were when a scanner read them (versions 1, 7 and 20)',()=>{
 const rajanQr=new Function(require('node:fs').readFileSync('public/js/qr.js','utf8')+';return rajanQr')();
 const print=text=>require('node:crypto').createHash('sha256').update(rajanQr(text).map(row=>row.map(Number).join('')).join()).digest('hex').slice(0,16);
 assert.equal(['A','upi://pay?pa=test@bank&am=99.00&cu=INR'.padEnd(120,'x'),'y'.repeat(660)].map(print).join(),'080dfd8bc82e899a,28ca043f66603110,ba23c68ab1fc1b78');
 assert.throws(()=>rajanQr('y'.repeat(700)),/too long/);
});
test('interests and links wait for the newest Firestore rules and do not hold back the bio',async()=>{
 const code=['smart-profile','member'].map(name=>fs.readFileSync(__dirname+'/public/js/'+name+'.js','utf8')).join('\n');
 const {window}=new JSDOM('',{url:'https://example.test/'});let old=true,saved;
 const db={collection:()=>({doc:()=>({set:async data=>{if(old&&data.interests)throw Object.assign(Error('rules'),{code:'permission-denied'});saved=data}})})};
 const api=run(code,{db,firebase,localStorage:window.localStorage,console:quiet,rajanWebsite:url=>/^https:/.test(url)?url:''},'{shareRajanProfileText,shareRajanSmartLater}');
 const data={username:'a',displayName:'A',bio:'Hi',website:'',interests:['music','unknown'],links:[{title:'x',url:'javascript:1'}]};
 await api.shareRajanProfileText('a',data);assert.equal(saved.bio,'Hi');assert.equal(saved.interests,undefined);
 old=false;await api.shareRajanSmartLater('a',data);assert.deepEqual(saved.interests,['music']);assert.deepEqual(saved.links,[]);
 saved=null;await api.shareRajanSmartLater('a',data);assert.equal(saved,null);
});

// Exercise the actual discovery panels with the app's DOM helpers and isolated storage.
function discovery(){
 const {window:w}=new JSDOM('<main id="feed"></main><dialog id="createSheet"><input id="media"><textarea id="caption"></textarea></dialog>',{url:'https://example.org/',runScripts:'outside-only'});
 const read=name=>fs.readFileSync(__dirname+'/public/js/'+name+'.js','utf8');
 const d=w.document, auth={currentUser:{uid:'a'}}, errors=[], opened=[], writes=[];
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 Object.assign(w,{
  auth, firebase,showRajanActionError:e=>errors.push(e),confirm:()=>true,
  rajanDay:n=>'d'+(n||0),rajanBlocked:uid=>uid==='blocked',rajanFake:uid=>uid==='fake',
  rajanMayFind:e=>e.uid!=='blocked',rajanVerified:()=>null,rajanSafety:{on:false,mine:new Set()},
  rajanSettings:()=>({}),rajanSwitch:()=>d.createElement('label'),
  rajanIsPlus:()=>false,rajanPremium:{on:false},rajanMarks:{on:false},rajanPromos:{on:false},
  rajanName:(id,name)=>Object.assign(d.createElement('b'),{textContent:name}),
  markRajanContent:node=>node,rajanDraftKey:()=> 'photo',rajanCreate:()=>d.querySelector('#createSheet').showModal(),
  loadRajanSafety:async()=>{},loadRajanWords:async()=>{},loadRajanMe:async()=>({interests:['music']}),
  rajanWords:null,rajanSearchable:()=>({entries:[]}),open:(...args)=>opened.push(args),
  addRajanCounted:async(kind,ref,data)=>writes.push(data),
  db:{collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>({username:'alice'})})})})}
 });
 const search=read('search'),smart=read('smart-profile');
 w.eval(snippet('function element(','async function peopleList(')+
  snippet('function rajanSocialButton(', '\n}')+'\n}\n'+
  search.slice(search.indexOf('function rajanPlain('),search.indexOf('function rajanLatin('))+
  smart.slice(0,smart.indexOf('function rajanLinks('))+
  read('discover').replace(/const generator = async [^;]+;/,'const generator = async () => window.testTotp;')
   .replace('return {home,settings,nav,','return {show,change,state,streak,learn,rank,listing,streamLink,calendar,translate,languagePanel,compose,reviews,privacy,home,settings,nav,'));
 const press=async text=>{
  const b=[...d.querySelectorAll('button')].find(b=>b.textContent===text);
  assert.ok(b,'Button '+text);
  await b.onclick();
  if(errors.length)throw errors[0];
 };
 return {w,d,auth,opened,writes,press,api:w.rajanDiscover};
}
const entryFor=(id,caption,uid='other')=>({kind:'posts',id,uid,user:uid,caption,tags:'',time:12345});
test('For you learns from feedback and resets for the right account',()=>{
 const {api,auth}=discovery(),track=entryFor('m','song guitar'),other=entryFor('p','garden flower');
 assert.equal(api.rank([other,track],['music'],{})[0].entry.id,'m');
 api.learn(track,true);
 assert.equal(api.rank([other,track],[],api.state())[0].entry.id,'m');
 api.learn(track,false);
 assert.equal(api.rank([track],[],api.state()).length,0);
 auth.currentUser.uid='b';
 assert.equal(api.rank([track],[],api.state()).length,1);
});
test('discovery respects block, moderation, repetitive content filter and plain text',async()=>{
 const {api,d,w,press}=discovery();
 w.rajanSearchable=()=>({entries:[entryFor('1','blocked post','blocked'),entryFor('2','fake post','fake'),
   entryFor('3','offer offer offer offer offer'),entryFor('4','<svg onload=bad> Music')]});
 api.home();api.home();
 assert.equal(d.querySelectorAll('#discoverBar').length,1);
 await press('For you');
 assert.equal(d.querySelectorAll('.discover-item').length,1);
 assert.equal(d.querySelector('svg'),null);
 await press('Less like this');assert.equal(d.querySelectorAll('.discover-item').length,0);
});
test('challenge streaks count consecutive local dates and stop on a gap or account change',()=>{
 const {api,auth}=discovery();
 const days={d1:['reels'],d2:['likes'],d4:['posts']};
 assert.equal(api.streak(days),2);
 api.record('a','posts');api.record('a','posts');api.record('a','reports');
 assert.equal(api.state().days.d0.length,1);
 auth.currentUser.uid='b';api.record('a','comments');assert.equal(api.state().days,undefined);
 assert.equal(api.streak({d2:['likes']}),0);
});
test('language preferences and calendar invitation stay local and correctly escaped',async()=>{
 const {api,d,press}=discovery();api.languagePanel();
 d.querySelector('select').value='hi';await press('Save');
 assert.equal(d.querySelector('.discover-bar button').textContent,'आपके लिए');
 assert.equal(api.nav('Home'),'होम');
 const item=api.listing('#SocialEvent\nMusic, dance; club\n2030-10-02T10:00:00.000Z\nPark');
 const calendar=api.calendar(item,'abc');
 assert.match(calendar,/DTSTART:20301002T100000Z/);assert.ok(calendar.includes('Music\\, dance\\; club'));
 assert.equal(api.listing('#Live\nTitle\n2029-02-29T00:00:00.000Z'),null);
});
test('live links only point to the chosen public video or channel',()=>{
 const {api}=discovery();
 for(const url of ['https://youtube.com.example.test/watch?v=aaaaaaaaaaa','http://twitch.tv/channel','javascript:alert(1)','https://name@twitch.tv/channel','https://youtu.be/secret'])assert.equal(api.streamLink(url),'');
 assert.equal(api.streamLink('https://youtu.be/abcdefghijk?unused=x'),'https://www.youtube.com/watch?v=abcdefghijk');
 assert.equal(api.streamLink('https://twitch.tv/channel?key=unused'),'https://www.twitch.tv/channel');
});
test('caption translation uses the device and never sends to Google without confirmation',async()=>{
 const {api,w,d,opened,press}=discovery();
 let cleaned=0;
 w.Translator={create:async()=>({translate:async()=> 'नमस्ते',destroy:()=>cleaned++})};
 api.translate('Hello');
 await press('Translate');assert.equal(d.querySelector('.discover-result').textContent,'नमस्ते');
 assert.equal(cleaned,1);
 w.confirm=()=>false;await press('Send this caption to Google Translate ↗');assert.equal(opened.length,0);
});
test('product creation protects an existing photo draft and requires a separate share',async()=>{
 const {api,w,d,press,writes}=discovery();api.compose('shop');
 const [name,price]=d.querySelectorAll('.discover-field input');name.value='Chai';price.value='₹25';
 const caption=d.querySelector('#caption');caption.value='existing';w.confirm=()=>false;
 await press('Continue to photo');assert.equal(caption.value,'existing');
 w.confirm=()=>true;await press('Continue to photo');
 assert.equal(api.listing(caption.value).name,'Chai');assert.equal(d.querySelector('#createSheet').open,true);
 assert.equal(writes.length,0);
});
test('reviews count only the latest rating per visible non-owner and use standard comments',async()=>{
 const {api,d,press,writes}=discovery();
 const docs=[['b',4],['b',1],['blocked',2],['shop',5],['c',2]].map(([userId,n])=>({data:()=>({userId,username:userId,text:'★'+n+'/5 review'})}));
 const collection={orderBy:()=>({limit:()=>({get:async()=>({docs})})}),doc:()=>({})};
 const post={data:()=>({userId:'shop'}),ref:{collection:()=>collection}};
 await api.reviews(post);
 assert.match(d.body.textContent,/3.0\/5 · 2 ratings/);
 d.querySelector('select').value='5';d.querySelector('.discover-field input').value='Useful';
 await press('Post review');assert.equal(writes[0].text,'★5/5 Useful');assert.equal(writes[0].userId,'a');
});
test('authenticator cancellation rejects sign-in instead of continuing without a challenge',async()=>{
 const {api,d}=discovery();
 const pending=api.resolveSignIn({code:'auth/multi-factor-auth-required',resolver:{hints:[{factorId:'totp',uid:'auth1'}]}});
 d.querySelector('dialog[open]').close();
 await assert.rejects(pending,/cancelled/);
});
test('a switched account cannot finish a gallery handoff',async()=>{
 const worker=galleryWorker(), page=galleryPage(worker,await worker.share(clip('hi.mp4')));
 const pending=page.api.openRajanSharedVideo();
 page.auth.currentUser.uid='other';
 assert.equal(await pending,false);assert.equal(page.el('File'),null);
});

test('a live event waits for explicit consent before loading its YouTube player',async()=>{
 const {api,d,press}=discovery();
 api.content(d.body,'posts',{id:'show1',data:()=>({caption:'#Live\nMusic\n2030-10-02T10:00:00.000Z\nhttps://youtu.be/abcdefghijk?extra=x'})});
 await press('Watch here');
 assert.equal(d.querySelector('iframe'),null);
 await press('Load YouTube player');
 const player=d.querySelector('iframe');
 assert.equal(player.src,'https://www.youtube-nocookie.com/embed/abcdefghijk');
 d.querySelector('dialog[open]').close();
 assert.equal(d.querySelector('iframe'),null);
});
test('authenticator sign-in finishes only after Firebase accepts a complete code',async()=>{
 const {api,d,w,press}=discovery(), attempts=[];
 w.testTotp={assertionForSignIn:(uid,code)=>({uid,code})};
 const pending=api.resolveSignIn({code:'auth/multi-factor-auth-required',resolver:{
  hints:[{factorId:'totp',uid:'chosen'}],
  resolveSignIn:async proof=>{
   attempts.push(proof);
   if(proof.code!=='102938')throw Error('Rejected');
   return {user:{uid:'demo'}};
  }
 }});
 const code=d.querySelector('dialog[open] input');
 code.value='1';await press('Verify');assert.equal(attempts.length,0);
 code.value='123456';await press('Verify');assert.equal(attempts.length,1);
 assert.equal(code.value,'');assert.ok(d.querySelector('dialog[open]'));
 code.value='102938';await press('Verify');assert.equal(attempts[1].uid,'chosen');
 assert.equal((await pending).user.uid,'demo');assert.equal(d.querySelector('dialog[open]'),null);
});

test('pausing feedback prevents new learning and a stale panel cannot update another member',async()=>{
 const {api,auth,w,d,press}=discovery(), photo=entryFor('p','tea garden');
 api.change(data=>{data.pauseFeedback=true;});
 assert.equal(api.learn(photo,true),false);
 w.rajanSearchable=()=>({entries:[photo]});
 api.home();await press('For you');
 assert.match(d.body.textContent,/tea garden/);
 assert.doesNotMatch(d.body.textContent,/More like this/);
 auth.currentUser.uid='b';assert.equal(api.learn(photo,true,'a'),false);
 assert.equal(api.state().weights,undefined);
});

// Load the same JS modules as the app. No emulator credentials, messages or real publications here.
function creatorFixture() {
 const f=discovery(), {w,auth,d}=f;
 auth.currentUser.emailVerified=true;
 Object.defineProperty(d,'hidden',{value:false,configurable:true});
 Object.assign(w,{
   rajanMe:{uid:'a',data:{interests:['music']}},rajanTrend:null,rajanIsPremium:()=>false,
   rajanSocialUser:()=>auth.currentUser,rajanPhotoTime:()=>100,rajanWordEntry:(kind,id,data,time)=>({...entryFor(id,data.caption,data.userId),kind,time}),
   setInterval:()=>0,alert:()=>{},rajanCanvas:()=>({
     getContext:()=>({fillRect(){},fillText(){},createLinearGradient:()=>({addColorStop(){}}),measureText:s=>({width:s.length*8})}),
     toDataURL:()=>'data:image/jpeg;base64,AAAA'
   })
 });
 w.navigator.locks={request:async(key,opts,fn)=>fn({name:key})};
 const read=name=>fs.readFileSync(__dirname+'/public/js/'+name+'.js','utf8');
 w.eval(read('creator-posts').replace('return {sheet,button,field,','return {queue,save,run,parsePoll,tally,strip,sheet,button,field,'));
 w.eval(read('creator-media').replace('return {mount,photoTools,localAI}', 'return {cues,subtitle,videoFile,mount,photoTools,localAI}'));
 w.eval(read('creator-writer').replace('return {attach};','return {attach,tags,drafts,answers};'));
 w.eval(read('creator').replace('return {home,settings,profile,','return {order,sounds,subscribe,subscriptions,storyData,home,settings,profile,'));
 return {...f,p:w.rajanCreatorPosts,studio:w.rajanStudio,media:w.rajanCreatorMedia};
}
test('Studio controls mount once in the existing Home and Short composers',async()=>{
 const {w,d,api,press}=creatorFixture();
 d.querySelector('#createSheet').innerHTML='<div class="create-kinds"></div><input type="file" id="rajanReelFile">';
 api.home();api.home();
 w.rajanCreatorMedia.mount();w.rajanCreatorMedia.mount();
 assert.equal(d.querySelectorAll('.create-kinds button').length,4);
 assert.equal(d.querySelectorAll('#createSheet > button').length,1);
 await press('Studio');
 assert.match(d.body.textContent,/Brand briefs/);
 assert.match(d.body.textContent,/Audience & Shorts/);
 await press('Poll');
 assert.equal(d.querySelectorAll('.studio-sheet input[type=text]').length,2);
});
test('new posts require preview and confirmation and invalidate stale previews',async()=>{
 const {p,d,w,press,writes}=creatorFixture();
 p.compose('text');
 const text=d.querySelector('dialog[open] textarea');
 const send=[...d.querySelectorAll('button')].find(b=>b.textContent==='Share now');
 text.value='Sample';assert.equal(send.disabled,true);
 await press('Preview post');assert.equal(send.disabled,false);
 text.value='Latest';text.dispatchEvent(new w.Event('input',{bubbles:true}));assert.equal(send.disabled,true);
 await press('Preview post');w.confirm=()=>false;await press('Share now');assert.equal(writes.length,0);
 w.confirm=()=>true;await press('Share now');
 assert.equal(writes.length,1);assert.equal(writes[0].caption,'Latest');assert.equal(writes[0].userId,'a');
 assert.equal(writes[0].mediaType,'image/jpeg');
});
test('carousel limits and slide transforms use one underlying post',async()=>{
 const {d,p}=creatorFixture();
 await assert.rejects(p.strip([{}]),/2 to 5/);
 await assert.rejects(p.strip(Array(6).fill({})),/2 to 5/);
 const host=d.createElement('article'),img=d.createElement('img');host.append(img);
 p.decorate(host,{data:()=>({caption:'#Album3\nA day out'})},img);
 assert.equal(host.querySelectorAll('.studio-slide').length,3);
 assert.equal(host.querySelector('.studio-slide').style.width,'300%');
 assert.equal(host.querySelectorAll('button')[0].disabled,true);
 assert.throws(()=>p.validatePhoto({type:'text/plain',size:1}),/JPG/);
});
test('poll counts the newest visible choice per voter and ignores malformed choices',()=>{
 const {p}=creatorFixture();
 assert.equal(p.parsePoll('#Vote\nChoose\nA. ok\nB. ok'),undefined);
 assert.equal(p.parsePoll('#Vote\nChoose\nA. ok\nB. no').options[0],'ok');
 const vote=(userId,text)=>({data:()=>({userId,text})});
 const result=p.tally([vote('x','Vote A'),vote('x','Vote B'),vote('y','Vote B'),vote('blocked','Vote B'),vote('z','Vote C')]);
 assert.equal(result.votes.size,2);assert.equal(result.a,1);assert.equal(result.b,1);
});
test('scheduled posts stay per-account, skip a hidden tab and require review when stale',async()=>{
 const {p,d,auth,writes}=creatorFixture(),old={id:'one',at:Date.now()-3605000,state:'waiting'};
 p.save('a',[old]);auth.currentUser.uid='b';await p.run('a');
 assert.equal(p.queue('a')[0].state,'waiting');assert.equal(p.queue('b').length,0);
 assert.throws(()=>p.save('a',[]),/changed/);
 auth.currentUser.uid='a';Object.defineProperty(d,'hidden',{value:true,configurable:true});await p.run('a');
 assert.equal(p.queue('a')[0].state,'waiting');
 Object.defineProperty(d,'hidden',{value:false});await p.run('a');
 assert.equal(p.queue('a')[0].state,'missed');assert.equal(writes.length,0);
 assert.throws(()=>p.save('a',[old,old,old,old]),/three/);
});
test('scheduler uses the chosen ID once and never repeats a previously saved item',async()=>{
 const {w,p,writes}=creatorFixture();
 const job={id:'fixed',caption:'one',mediaData:'data:image/jpeg;base64,AAAA',state:'waiting',at:Date.now()-10};
 let exists=false;
 w.db.collection=kind=>({doc:id=>({id,get:async()=>({exists:kind==='posts'?exists:true,data:()=>({displayName:'Test'})})})});
 p.save('a',[job]);await p.run('a');await p.run('a');assert.equal(writes.length,1);assert.equal(p.queue('a').length,0);
 exists=true;p.save('a',[job]);await p.run('a');assert.equal(writes.length,1);assert.equal(p.queue('a').length,0);
});
test('Smart ordering is opt-in, honors hidden items and keeps the chronological cursor intact',()=>{
 const {studio,api}=creatorFixture();
 const rows=['blocked','fake','other','composer','a'].map((id,i)=>({id,data:()=>({userId:id,caption:i===3?'song guitar':'walk'})}));
 const feed={docs:new Map(rows.map(e=>[e.id,e])),reposted:new Map()};
 const items=rows.map(({id})=>({id}));studio.sortFeed(items,feed);
 assert.equal(items.length,5);assert.equal(studio.reelOrder(rows),null);
 api.change(o=>{o.smart=true;o.less=['reels/other'];});
 studio.sortFeed(items,feed);assert.equal(items[0].id,'composer');
 assert.equal(items.length,3);assert.equal(feed.docs.size,5);
 const order=studio.reelOrder(rows);assert.equal(order.size,2);
 assert.ok(order.has('a')&&order.has('composer'));
});
test('rank boosts new voices and counts distinct creators for audio',()=>{
 const {studio}=creatorFixture();
 const x=entryFor('1','song','alice'), y=entryFor('2','music','alice'), z=entryFor('3','travel','bob');
 assert.equal(studio.order([x,y,z],{},[],[],12345)[0].id,'3');
 const audio=studio.sounds([['Tune',x],['  tune ',z],['Other',x],['Other',y],['Original Audio',x]]);
 assert.equal(audio.length,2);assert.equal(audio[0].label,'Tune');assert.equal(audio[0].users.size,2);
});
test('Story links exclude unsafe schemes and credentials, and polls only draft replies',async()=>{
 const {studio,d,press,writes}=creatorFixture();
 for (const url of ['javascript:alert(1)','http://example.com','https://a:b@example.com','https://example.com\\test'])
  assert.equal(studio.storyData('Link · Follow | '+url),undefined);
 assert.equal(studio.storyData('Link · Watch | https://example.org/').url.host,'example.org');
 const frame=d.createElement('div');d.body.append(frame);
 const reply=d.createElement('form');reply.className='story-bar';reply.innerHTML='<input>';d.body.append(reply);
 assert.equal(studio.storyCard(frame,d,{caption:'Poll · Choose | Red | Blue'},false,()=>{}),true);
 await press('Blue');assert.equal(reply.querySelector('input').value,'Choose — Blue');assert.equal(writes.length,0);
});
test('creator subscriptions change only one private field, never subscribe to self or blocked accounts',async()=>{
 const {studio,w,auth}=creatorFixture();let stored={creatorSubscriptions:['z']};
 w.db.runTransaction=async fn=>fn({get:async()=>({exists:true,data:()=>stored}),update:(ref,patch)=>{assert.deepEqual(Object.keys(patch),['creatorSubscriptions']);stored=patch;}});
 await studio.subscribe('a','b',true);await studio.subscribe('a','b',true);
 assert.deepEqual([...stored.creatorSubscriptions],['z','b']);
 await studio.subscribe('a','b',false);assert.deepEqual([...stored.creatorSubscriptions],['z']);
 for(const who of ['a','blocked','fake'])await assert.rejects(studio.subscribe('a',who,true),/unavailable/);
 auth.currentUser.uid='other';await assert.rejects(studio.subscribe('a','b',true),/unavailable/);
});
test('timed subtitles expire and unsupported on-device AI does not send a file elsewhere',async()=>{
 const {media,w}=creatorFixture(),lines=media.cues('00:03 next\n00:00 start\n00:67 invalid');
 assert.equal(lines.length,2);assert.equal(media.subtitle(lines,0),'start');
 assert.equal(media.subtitle(lines,3.2),'next');assert.equal(media.subtitle(lines,12),'');
 let sent=false;w.fetch=()=>{sent=true;};
 await assert.rejects(media.localAI({},'audio','transcribe',[]),/unavailable/);
 assert.equal(sent,false);
});

test('Short studio renders a chosen cut locally, invalidates a stale edit and waits for Use this edit',async()=>{
 const {w,d,media,press,writes}=creatorFixture();
 const picker=d.createElement('input');picker.type='file';picker.id='rajanReelFile';d.body.append(picker);
 const original=new w.File(['x'],'demo.mp4',{type:'video/mp4'});
 Object.defineProperty(picker,'files',{value:[original],writable:true});
 const calls=[];
 w.HTMLMediaElement.prototype.pause=()=>{};
 w.URL.createObjectURL=()=> 'blob:sample';w.URL.revokeObjectURL=()=>{};
 w.rajanCanvas=()=>{
  const c=d.createElement('canvas'),ctx={save(){},restore(){},scale(){},beginPath(){},clip(){},rect(){},drawImage(){},fillRect(){}};
  c.getContext=()=>ctx;return c;
 };
 w.loadRajanStoryVideo=async()=>({duration:18,videoWidth:720,videoHeight:1280,pause(){},currentTime:0});
 w.rajanSeek=async(v,t)=>{v.currentTime=t;};
 w.recordRajanStory=async(file,start,len,sound,paint)=>{
  calls.push([file.name,start,len,sound]);paint(w.rajanCanvas().getContext(),await w.loadRajanStoryVideo());
  return new w.Blob(['cut'],{type:'video/webm'});
 };
 w.DataTransfer=class {files=[];items={add:f=>this.files.push(f)};};
 media.mount();await press('Templates, remix, effects & subtitles');
 await new Promise(r=>setTimeout(r,0));
 const time=d.querySelector('input[type=number]');time.value='2';
 await press('Render clip');
 assert.deepEqual(calls,[['demo.mp4',2,12,true]]);assert.equal(picker.files[0],original);
 time.value='7';time.dispatchEvent(new w.Event('input',{bubbles:true}));
 await press('Use this edit');assert.equal(picker.files[0],original);
 await press('Render clip');await press('Use this edit');
 assert.equal(picker.files[0].type,'video/webm');assert.equal(calls[1][2],11);
 assert.equal(writes.length,0);w.close();
});

test('local keyword ranking keeps Hindi words together and avoids handles, emails and links',()=>{
 const {w}=creatorFixture();
 const words=w.rajanWriter.tags('आज बारिश और चाय के साथ बारिश #Monsoon monsoon @rajan test@example.org https://example.org/hidden');
 assert.deepEqual([...words].sort(),['#बारिश','#चाय','#Monsoon'].sort());
 assert.equal(w.rajanWriter.tags('123456789 @person')[0],undefined);
 assert.equal(w.rajanWriter.answers('1. Sunrise\n2. https://example.org\n3. @someone','captions').length,1);
 w.close();
});
test('caption studio drafts work in both languages without a server, preserve typed text and reset preview',async()=>{
 const {p,d,w,press,writes}=creatorFixture();let calls=0;
 w.fetch=async()=>{calls++;throw Error('not expected');};
 p.compose('text','पहाड़ और सूरज');
 const original=d.querySelector('dialog[open] textarea');
 await press('Preview post');
 await press('Caption ideas & #tags · सुझाव');
 const writer=d.querySelectorAll('dialog[open]')[1];
 assert.equal(writer.querySelector('select').value,'hi');
 await press('Device suggestions · फ़ोन के सुझाव');
 assert.match(writer.querySelector('article').textContent,/आपकी नज़र/);
 const lang=writer.querySelector('select');lang.value='en';lang.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal(writer.querySelector('article'),null);
 await press('Device suggestions · फ़ोन के सुझाव');
 w.confirm=()=>false;
 await press('Use caption · लगाएँ');assert.equal(original.value,'पहाड़ और सूरज');
 w.confirm=()=>true;await press('Use caption · लगाएँ');assert.match(original.value,/caught your eye/);
 assert.equal(d.querySelector('dialog[open] .primary').disabled,true);
 assert.equal(calls,0);assert.equal(writes.length,0);w.close();
});
test('Short tags append to the separate field and preserve prior tags and the caption',async()=>{
 const {d,w,press}=creatorFixture();
 const host=d.createElement('div');host.innerHTML='<textarea id="rajanReelCaption" maxlength="1500">Sunrise by the beach</textarea><details><input id="rajanReelTags" value="#BEACH" maxlength="300"></details>';
 d.body.append(host);
 const caption=host.querySelector('textarea');w.rajanWriter.attach(caption);w.rajanWriter.attach(caption);
 assert.equal(host.querySelectorAll('button').length,1);
 await press('Caption ideas & #tags · सुझाव');
 d.querySelector('select[aria-label="Writing task"]').value='tags';
 await press('Device suggestions · फ़ोन के सुझाव');await press('Add hashtags · जोड़ें');
 assert.equal(caption.value,'Sunrise by the beach');assert.equal(host.querySelector('input').value,'#BEACH #Sunrise');assert.ok(host.querySelector('details').open);
 w.close();
});
test('on-device text assistance uses no media without a choice and rejects stale responses',async()=>{
 const {d,w,p,press}=creatorFixture();let finish,disposed=false,sent,network=false;
 w.fetch=()=>{network=true;};
 w.LanguageModel={availability:async()=> 'available',create:async()=>({
   prompt:async input=>{sent=input;return new Promise(r=>{finish=r;});},destroy:()=>{disposed=true;}
 })};
 p.compose('text','Sunset');
 await press('Caption ideas & #tags · सुझाव');
 const view=d.querySelectorAll('dialog[open]')[1];
 const pending=press('AI · use text only');await new Promise(r=>setTimeout(r,0));
 assert.equal(sent[0].content.length,1);
 assert.equal(sent[0].content[0].type,'text');
 view.querySelector('textarea').dispatchEvent(new w.Event('input',{bubbles:true}));
 finish('This is a stale response.');await pending;
 assert.equal(view.querySelector('article'),null);
 assert.equal(disposed,true);assert.equal(network,false);w.close();
});


function translation({languages=['hi-IN'],kept=[],accept=true,answer=null}={}){
 const {window}=new JSDOM('<main></main>',{url:'https://example.test/',pretendToBeVisual:true}),asked=[],questions=[];
 Object.defineProperty(window.navigator,'languages',{value:languages});
 class Worker{
  postMessage(job){asked.push(job);setTimeout(()=>{this.onmessage({data:{id:job.id,bytes:5}});
   this.onmessage({data:{id:job.id,...(answer||{texts:job.texts.map(text=>'<'+text+'>')})}})})}
  terminate(){this.ended=true}
 }
 Object.assign(window,{Worker,DecompressionStream:class{},WebAssembly:{},caches:{open:async()=>({match:async url=>kept.some(part=>url.includes(part))?{}:undefined})},confirm:text=>{questions.push(text);return accept}});
 const code=fs.readFileSync(__dirname+'/public/js/translate-models.js','utf8')+fs.readFileSync(__dirname+'/public/js/translate.js','utf8');
 const api=run(code,{window,document:window.document,navigator:window.navigator,localStorage:window.localStorage,Worker,confirm:window.confirm,console:quiet,RAJAN_SITE:'https://site.test/',
  auth:{currentUser:{uid:'me'}},element:(tag,text,cls)=>{const node=window.document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node}},
  '{auth,rajanTranslateChoices,rajanTextLanguage,rajanTranslation,translateRajan,saveRajanTranslateChoices,rajanMyLanguage,endRajanTranslator,RAJAN_MODELS,RAJAN_LANGUAGES,RAJAN_ENGINE_BYTES}');
 return {...api,window,asked,questions};
}
const settled=()=>new Promise(resolve=>setTimeout(resolve,30));
test('the language of a text is known, and Hindi in English letters is not taken for English',()=>{
 const {rajanTextLanguage:of}=translation();
 for(const [text,code] of [['Good morning everyone','en'],['Beautiful 😍','en'],['आप कैसे हैं?','hi'],['तू कसा आहेस? मला सांग','mr'],['¿Dónde estás mi amor?','es'],['Je suis très content','fr'],
  ['Ich bin heute nicht da','de'],['Você está muito bem','pt'],['كيف حالك','ar'],['آپ کیسے ہیں','ur'],['今日はいい天気','ja'],['你好吗','zh'],['Привет','ru'],['নমস্কার','bn'],
  ['kya haal hai bhai',''],['Kal movie dekhne chaloge yaar',''],['😍❤️',''],['#sunset @priya https://example.com/a',''],['123',''],['','']]) assert.equal(of(text),code,text);
});
test('Translate is offered only for what others wrote in another language',()=>{
 const f=translation();
 assert.ok(f.rajanTranslation('How are you?','other'));
 assert.equal(f.rajanTranslation('How are you?','me'),null);
 assert.equal(f.rajanTranslation('आप कैसे हैं?','other'),null);
 assert.equal(f.rajanTranslation(undefined,'other'),null);
 f.saveRajanTranslateChoices({to:'en'});
 assert.equal(f.rajanTranslation('How are you?','other'),null);assert.ok(f.rajanTranslation('आप कैसे हैं?','other'));
 f.saveRajanTranslateChoices({off:true});assert.equal(f.rajanTranslation('आप कैसे हैं?','other'),null);
});
test('a download is asked about first, and refusing it sends nothing',async()=>{
 const no=translation({accept:false}),box=no.rajanTranslation('How are you?','other');
 box.querySelector('button').click();await settled();
 assert.match(no.questions[0],/about 15 MB/);assert.equal(no.asked.length,0);
 const yes=translation({kept:['translate-engine.bin','en-hi']}),line=yes.rajanTranslation('How are you?','other');
 line.querySelector('button').click();await settled();yes.endRajanTranslator();
 assert.equal(yes.questions.length,0);assert.equal(line.querySelector('span').textContent,'<How are you?>');
 assert.match(line.querySelector('small').textContent,/Translated from English/);
});
test('tags, names, links, emoji and line breaks stay as they were',async()=>{
 const f=translation();
 assert.equal(await f.translateRajan('Nice place 😍\n#goa  with @priya_r https://example.com/x','en','hi'),'<Nice place> 😍\n#goa  <with> @priya_r https://example.com/x');
 f.endRajanTranslator();assert.deepEqual(f.asked[0].texts,['Nice place','with']);
});
test('two languages without files of their own go through English',async()=>{
 const f=translation();await f.translateRajan('Hola amigo','es','hi');f.endRajanTranslator();
 assert.deepEqual(f.asked[0].steps.map(step=>step.pair),['es-en','en-hi']);
});
test('a failed translation says so and can be tried again',async()=>{
 const f=translation({kept:['translate'],answer:{error:'download'}}),box=f.rajanTranslation('How are you?','other');
 box.querySelector('button').click();await settled();f.endRajanTranslator();
 assert.match(box.querySelector('span').textContent,/Check your connection/);assert.equal(box.querySelector('button').hidden,false);assert.equal(box.querySelector('button').disabled,false);
});
test('every language has its files, and the size of the engine is right',()=>{
 const f=translation();
 for(const code of Object.keys(f.RAJAN_LANGUAGES))if(code!=='en')for(const pair of [code+'-en','en-'+code])assert.ok(f.RAJAN_MODELS[pair]?.files.length>=2,pair);
 assert.equal(fs.statSync(__dirname+'/public/translate-engine.bin').size,f.RAJAN_ENGINE_BYTES);
});
test('Hindi and Bengali sentences are translated without their marks, which come back',()=>{
 const code=fs.readFileSync(__dirname+'/public/js/translate-worker.js','utf8'),from=code.indexOf('const WITHOUT_MARKS'),asked=[];
 const go=run(code.slice(from,code.indexOf('// {id, program',from)),{translate:texts=>{asked.push(...texts);return texts.map(text=>'<'+text+'>')}},'translateWithoutMarks');
 assert.deepEqual(go(['Hello! How are you? I am fine.','ok','It costs 3.50 now','Wow!!']),['<Hello>! <How are you>? <I am fine>।','<ok>','<It costs 3.50 now>','<Wow>!!']);
 assert.deepEqual(asked,['Hello','How are you','I am fine','ok','It costs 3.50 now','Wow']);
});


function dailyFixture(saved={},over={}){
 const source=fs.readFileSync(__dirname+'/public/js/daily.js','utf8');
 const store=new Map(),state={daily:saved,day:100,writes:0};
 const env={RAJAN_ICONS:{},auth:{currentUser:{uid:'u'}},rajanMe:{uid:'u',data:{}},rajanDay:()=>new Date(state.day*86400000).toISOString().slice(0,10),
  rajanSettings:()=>({daily:state.daily}),loadRajanMe:async()=>{},saveRajanSettings:async change=>{state.writes++;state.daily=change({daily:state.daily}).daily},
  localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)},
  document:{getElementById:()=>null,querySelectorAll:()=>[],querySelector:()=>null},console,...over};
 const api=new Function(...Object.keys(env),source+'\nshowRajanDailyDone=()=>{};return {rajanDaily,finishRajanChallenge,rajanChallenges,countRajanDaily,rajanDailySteps};')(...Object.values(env));
 return {state,api};
}
test('a streak grows once a day, survives one missed day a week, and ends after that',()=>{
 const {finishRajanChallenge:finish,rajanDaily}=dailyFixture().api;
 let saved=finish({},'like',100);assert.equal(saved.streak,1);
 saved=finish(saved,'create',100);assert.equal(saved.streak,1);assert.deepEqual(saved.done,['like','create']);
 assert.equal(finish(saved,'like',100),saved);
 saved=finish(saved,'save',101);assert.equal(saved.streak,2);assert.deepEqual(saved.done,['save']);
 assert.equal(rajanDaily(saved,102).streak,2);assert.equal(rajanDaily(saved,103).resting,true);
 saved=finish(saved,'like',103);assert.equal(saved.streak,3);assert.equal(saved.rest,102);
 assert.equal(rajanDaily(saved,105).streak,0);
 const again=finish(saved,'like',105);assert.equal(again.streak,1);assert.equal(again.best,3);
 for(let day=104;day<109;day++)saved=finish(saved,'like',day);
 assert.equal(rajanDaily(saved,110).streak,8,'the free day is back after a week');
 assert.equal(saved.days.length,7);assert.equal(rajanDaily(saved,111).streak,0);
});
test('another time zone neither ends a streak nor counts a day twice',()=>{
 const {finishRajanChallenge:finish,rajanDaily}=dailyFixture().api;
 const saved=finish(finish({},'like',100),'like',101);
 assert.equal(rajanDaily(saved,100).streak,2);assert.equal(finish(saved,'save',100).streak,2);assert.equal(finish(saved,'save',100).last,101);
});
test('every day has three different challenges, one of them easy, and every kind takes its turn',()=>{
 const {rajanChallenges}=dailyFixture().api,seen=new Set();
 for(let day=20000;day<20060;day++){
  const ids=rajanChallenges(day).map(([id])=>id);ids.forEach(id=>seen.add(id));
  assert.equal(new Set(ids).size,3);assert.equal(ids[0],'create');assert(['like','save','repost'].includes(ids[1]));
 }
 assert.deepEqual([...seen].sort(),['comment','create','like','note','repost','save','story']);
});
test('a challenge counts different posts, only when it is today\'s and switched on, and never over an unread streak',async()=>{
 const {state,api}=dailyFixture();state.day=20000;while(api.rajanChallenges(state.day)[1][0]!=='like')state.day++;
 for(const post of ['a','a','b'])await api.countRajanDaily('like',post);
 assert.equal(state.writes,0);assert.deepEqual(api.rajanDailySteps('like',state.day),['a','b']);
 await api.countRajanDaily('save','');assert.equal(state.writes,0);
 await api.countRajanDaily('like','c');assert.deepEqual(state.daily.done,['like']);assert.equal(state.daily.streak,1);
 await api.countRajanDaily('like','d');assert.equal(state.writes,1);
 state.daily={...state.daily,off:true};await api.countRajanDaily('create','');assert.equal(state.writes,1);
 const offline=dailyFixture({},{rajanMe:{uid:'u',data:{},failed:true}});
 await offline.api.countRajanDaily('create','');assert.equal(offline.state.writes,0);
});

// The order of Home and Shorts (for-you.js), for member "me".
function feedPhone({settings={},interests=[],heat={},creators={},seen={},follows=[]}={}){
 const {window}=new JSDOM('',{url:'https://example.test/'}),asked=[];
 const today=Math.floor(Date.now()/86400000),env={
  auth:{currentUser:{uid:'me'}},rajanMe:{uid:'me',data:{interests}},rajanSettings:()=>settings,localStorage:window.localStorage,document:window.document,
  rajanPhotoTime:doc=>doc.time,element:()=>window.document.createElement('span'),navigator:{onLine:true},console:quiet,readRajanCopy:async()=>follows,
  rajanFollowedIds:async()=>follows,firebaseConfig:{projectId:'p'},rajanBlocked:()=>false,rajanIsMuted:()=>false,rajanAccounts:()=>[],RAJAN_FIRST_PHOTOS:3,
  rajanCount:async(path,name)=>{asked.push(path||name);return path?9:2},
  askRajanServer:async(a,b,{documents})=>{asked.push('views '+documents.length);return [{found:{name:documents[0],fields:{count:{integerValue:'40'}}}},{missing:documents[1]}]}};
 window.localStorage.setItem('rajan_taste:me',JSON.stringify({heat,follows,seen:Object.fromEntries(Object.entries(seen).map(([key,ago])=>[key,today-ago])),
  creators:Object.fromEntries(Object.entries(creators).map(([uid,fresh])=>[uid,[fresh,today]]))}));
 const api=run(fs.readFileSync(__dirname+'/public/js/for-you.js','utf8'),env,
  '{rankRajanPosts,rajanRankTimes,rajanRankedDocs,learnRajanTaste,loadRajanHeat,rajanTasteKeys,saveRajanTaste,forgetRajanTaste,rajanBoosted,rajanTaste}');
 return {...api,asked,window};
}
const posted=(id,userId,hours,caption='')=>({id,time:Date.now()-hours*3600000,data:{userId,caption}});
test('the feed puts first what this member likes, and learns it from likes',()=>{
 const items=[posted('new','a',1,'Hello'),posted('dog','b',5,'My dog #dogs'),posted('song','c',6,'गाना')];
 const p=feedPhone();assert.deepEqual(p.rankRajanPosts('reels',items),['new','dog','song']);
 p.learnRajanTaste({userId:'z',caption:'Puppy',hashtags:'#dogs'},3);p.learnRajanTaste({userId:'z',caption:'Puppy',hashtags:'#dogs'},3);
 assert.equal(p.rankRajanPosts('reels',items)[0],'dog');
 p.learnRajanTaste({userId:'y',caption:'#dogs'},-12);p.learnRajanTaste({userId:'y',caption:'#dogs'},-12);
 assert.equal(p.rankRajanPosts('reels',items).at(-1),'dog');
 p.forgetRajanTaste();assert.equal(p.window.localStorage.getItem('rajan_taste:me'),null);
 assert.equal(feedPhone({interests:['music']}).rankRajanPosts('reels',items)[0],'song');
 assert.equal(feedPhone({follows:['b']}).rankRajanPosts('reels',items)[0],'dog');
});
test('topics come from whole words, and the source of a free video says nothing',()=>{
 const {rajanTasteKeys}=feedPhone(),topics=caption=>rajanTasteKeys({userId:'a',caption}).topics;
 assert.deepEqual(topics('Party at the start'),[]);assert.deepEqual(topics('दौड़ता कुत्ता 😂'),['comedy','pets']);
 assert.deepEqual(topics('गिलहरी\n\nVideo: Music Films / Wikimedia Commons'),[]);
});
test('a Short that many watch for its age rises, a seen one sinks, and one view is not popular',()=>{
 const items=[posted('new','a',1),posted('hit','b',40),posted('old','c',41)],minute=Math.floor(Date.now()/60000);
 assert.equal(feedPhone({heat:{'reels/hit':[200,30,minute]}}).rankRajanPosts('reels',items)[0],'hit');
 assert.equal(feedPhone({heat:{'reels/hit':[1,0,minute]}}).rankRajanPosts('reels',items)[0],'new');
 assert.equal(feedPhone({seen:{'reels/new':0}}).rankRajanPosts('reels',items).at(-1),'new');
});
test('a new creator gets the second place and one in five, with a label only where it changed the order',()=>{
 const items=[...Array.from({length:12},(_,i)=>posted('big'+i,'b'+i,i)),posted('n1','n',200),posted('n2','m',210)];
 const p=feedPhone({creators:{n:1,m:1}}),order=p.rankRajanPosts('reels',items);
 assert.equal(order[1],'n1');assert.equal(order[6],'n2');assert.deepEqual([...p.rajanBoosted],['reels/n1','reels/n2']);
 assert.equal(new Set(order).size,14);
});
test('the watched Short and those before it keep their place, and an own new post comes first',()=>{
 const items=[posted('a','a',1),posted('b','b',2),posted('c','c',3),posted('mine','me',.1)];
 const p=feedPhone();assert.deepEqual(p.rankRajanPosts('reels',items,['c','b']),['mine','c','b','a']);
 const times=[...p.rajanRankTimes(['c','a','b'],items.slice(0,3)).values()];
 assert.ok(times[0]===items[0].time&&times[0]>times[1]&&times[1]>times[2]);
 const same=[...p.rajanRankTimes(['x','y'],[{time:5},{time:5}]).values()];assert.ok(same[0]>same[1]);
});
test('Latest first is the plain order by time and asks for no numbers',async()=>{
 const p=feedPhone({settings:{feedOrder:'latest'},seen:{'reels/a':0}});
 const docs=['b','a','c'].map((id,i)=>({id,time:[2,3,1][i],data:()=>({userId:id})}));
 assert.deepEqual(p.rajanRankedDocs('reels',docs).map(doc=>doc.id),['a','b','c']);
 assert.equal(await p.loadRajanHeat('reels',[posted('a','a',1)]),false);assert.deepEqual(p.asked,[]);
});
test('views are asked for in one request, likes only for watched ones, and not again within half an hour',async()=>{
 const p=feedPhone(),items=[posted('a','a',1),posted('b','b',2)];
 assert.equal(await p.loadRajanHeat('reels',items),true);
 assert.equal(p.asked.filter(name=>name==='views 2').length,1);assert.equal(p.asked.filter(name=>name==='reels/a').length,1);assert.ok(!p.asked.includes('reels/b'));
 assert.deepEqual(p.rajanTaste().heat['reels/a'].slice(0,2),[40,9]);assert.equal(p.rajanTaste().creators.a[0],1);
 const before=p.asked.length;assert.equal(await p.loadRajanHeat('reels',items),false);assert.equal(p.asked.length,before);
});

test('all shipped browser scripts can run in one global scope',()=>{
 const vm=require('node:vm');
 const read=name=>fs.readFileSync(__dirname+'/public/'+name,'utf8');
 const scripts=Array.from(read('index.html').matchAll(/src="(js\/[^"?]+)\?/g),m=>m[1]);
 for(const name of ['daily','privacy','translate','translate-models','live','for-you','creator','discover','search'])
   assert(scripts.includes('js/'+name+'.js'),name+' is missing');
 new vm.Script(scripts.map(read).join('\n;\n'));
});

test('translation choices and automatic chat translation stay with one account', () => {
 const f = translation();
 f.saveRajanTranslateChoices({to:'en', chats:['my-thread']});
 f.auth.currentUser = {uid:'another'};
 assert.deepEqual(f.rajanTranslateChoices(),{});
 f.auth.currentUser = null;
 f.saveRajanTranslateChoices({to:'fr'});
 assert.deepEqual(f.rajanTranslateChoices(),{});
 f.auth.currentUser = {uid:'me'};
 assert.deepEqual(f.rajanTranslateChoices(),{to:'en',chats:['my-thread']});
 f.window.close();
});

test('Live requires a verified account, a configured service and readable Firestore rules', async () => {
 const src=fs.readFileSync(__dirname+'/public/js/live.js','utf8');
 for (const enabled of [false,true]) {
  const {window}=new JSDOM('<div id="storiesList"></div><button id="goLiveButton" hidden></button>');
  const document=window.document, button=document.querySelector('button'), auth={currentUser:null};
  let allowed=false, reads=0, probes=0;
  const q={where:()=>q,orderBy:()=>q,limit:()=>q,get:async()=>{
   reads++;
   if(!allowed)throw Object.assign(Error('unavailable'),{code:'permission-denied'});
   return {docs:[]};
  }};
  const render=run(src,{auth,window,document,RAJAN_ICONS:{},RAJAN_STORAGE_ORIGIN:'https://example.test',rajanSafety:{ready:Promise.resolve()},
   db:{collection:()=>q},setInterval:()=>{},fetch:async()=>{probes++;return {ok:true,json:async()=>({ready:enabled})}}},'renderRajanLives');
  await render(true);
  auth.currentUser={uid:'a',emailVerified:false};
  await render(true);
  assert.equal(probes,0);
  auth.currentUser.emailVerified=true;
  await render(true);
  assert.equal(button.hidden,true);
  allowed=true;
  await render(true);
  assert.equal(probes,1);
  assert.equal(reads,enabled?2:0);
  assert.equal(button.hidden,!enabled);
  auth.currentUser=null;
  await render();
  assert.equal(button.hidden,true);
  window.close();
 }
});

test('Home and the feed settings respect the same opt-in and pause controls', () => {
 const {window}=new JSDOM('',{url:'https://example.test/'});
 const {document,localStorage}=window;
 const state={},rajanDiscover={state:()=>state};
 const gate = run(fs.readFileSync(__dirname+'/public/js/for-you.js','utf8'),
  {document,window,auth:{currentUser:{uid:'demo'}},localStorage,rajanDiscover,globalThis:{rajanDiscover},readRajanCopy:async()=>[],console:quiet},
  '{rajanFeedIsLatest,learnRajanTaste,seenRajanPost,rajanTaste,forgetRajanTaste}');
 assert.equal(gate.rajanFeedIsLatest(),true);
 const react=()=>gate.learnRajanTaste({userId:'other',caption:'music'},2);
 react();
 assert.deepEqual(gate.rajanTaste().likes,{});
 state.smart=true;
 assert.equal(gate.rajanFeedIsLatest(),false);
 react();
 const learned=JSON.stringify(gate.rajanTaste().likes);
 assert.notEqual(learned,'{}');
 state.pauseFeedback=true;
 react();
 gate.seenRajanPost('posts','p1');
 assert.equal(JSON.stringify(gate.rajanTaste().likes),learned);
 assert.deepEqual(gate.rajanTaste().seen,{});
 gate.forgetRajanTaste();
 window.close();
});
