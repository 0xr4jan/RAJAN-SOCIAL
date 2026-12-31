const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const {JSDOM}=require('jsdom');
const src=fs.readFileSync(__dirname+'/public/js/app.js','utf8');
const snippet=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+a.length));
const run=(code,env,ret)=>Function(...Object.keys(env),code+'\nreturn '+ret)(...Object.values(env));
const firebase={firestore:{FieldValue:{serverTimestamp:()=>123}}};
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
 const init=run(snippet('async function initializeRajanAuth()','\ninitializeRajanAuth();'),{rajanPersistenceReady:Promise.resolve(),auth:{currentUser:null,onAuthStateChanged:cb=>handler=cb},localStorage:window.localStorage,document:window.document,location:{reload:()=>reloads++},stopRajanChatListeners:()=>stops++,stopRajanPostsListener:()=>stops++,stopRajanReelsListener:()=>stops++,rajanAuthActionInProgress:false,console:quiet,alert:()=>{}},'initializeRajanAuth');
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
 const api=run(snippet('function rajanReelCleanupKey(','// Sound choice'),{document:window.document,localStorage:window.localStorage,auth:{currentUser:{uid:'a'}},confirm:()=>true,db:{collection:c=>c==='users'?{doc:()=>({get:async()=>({exists:true,data:()=>({})})})}:{doc:()=>ref}},firebase,uploadGalleryVideo:async()=>{stored.add(path);return path},validRajanStoragePath:p=>p===path,rajanReelRequest:async(u,req)=>{if(failStorage)throw Error('storage down');stored.delete(req.path)},alert:m=>alerts.push(m),console:quiet,showReels:()=>{}},'{uploadRajanReel,deleteRajanReel,retryRajanReelCleanup}');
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
 const query={limit:n=>({onSnapshot:cb=>{cb({docs:docs.slice(0,n)});return ()=>{}}}),startAfter:cursor=>({limit:n=>({get:async()=>({docs:docs.slice(docs.indexOf(cursor)+1,docs.indexOf(cursor)+1+n)})})})};
 const fn=run(snippet('function loadRajanFriendsPages(','const RAJAN_SITE'),{document,rajanReelsTab:'friends',rajanReelsUnsub:null,db:{collection:()=>({orderBy:()=>query})},cinemaActive:null,stopCinema:()=>{},element:(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;e.className=cls;return e},rajanReelCard:doc=>{const e=document.createElement('article');e.dataset.id=doc.id;return e},alert:assert.fail},'loadRajanFriendsPages');
 fn(document.querySelector('main'),new Set(['friend']));await new Promise(resolve=>setImmediate(resolve));assert.equal(document.querySelector('article')?.dataset.id,'friend-reel');
});
