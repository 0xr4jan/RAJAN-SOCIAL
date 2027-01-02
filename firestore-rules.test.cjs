// Run only against a local emulator: firebase emulators:exec --only firestore --project demo-rajan-social 'node --test firestore-rules.test.cjs'
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,collection,query,where,orderBy,startAt,endAt,limit,getDoc,getDocs,setDoc,updateDoc,deleteDoc,deleteField,writeBatch,runTransaction,serverTimestamp,increment}=require('firebase/firestore');
let env, alice,bob,carol,anon;
const chatId='alice_bob';
const chat=(db)=>doc(db,'chats',chatId);
const messages=(db)=>collection(chat(db),'messages');
const msg=(db,id='message1')=>doc(messages(db),id);
const username=(db,name)=>doc(db,'usernames',name);
const profile=(db,uid)=>doc(db,'users',uid);
function signup(db,uid,name){const batch=writeBatch(db);batch.set(username(db,name),{uid,username:name});batch.set(profile(db,uid),{uid,username:name,email:`${uid}@example.test`,displayName:uid,createdAt:serverTimestamp()});return batch.commit();}
function chatData(){return {members:['alice','bob'],usernames:{alice:'alice',bob:'bobby'},updatedAt:serverTimestamp()};}
function reel(uid, extra={}){return {userId:uid,displayName:'Alice',username:'alice',videoUrl:'',storagePath:`${uid}/12345678-1234-1234-1234-123456789abc.mp4`,caption:'test',hashtags:'',taggedPeople:'',location:'',audioName:'',aiLabel:false,audience:'everyone',storyRequested:false,poll:null,createdAt:serverTimestamp(),...extra};}
// The exact document written by uploadPost() in public/js/app.js.
const jpeg='data:image/jpeg;base64,';
function photoPost(uid, extra={}){return {userId:uid,displayName:'Alice',username:uid,caption:'photo',mediaData:jpeg+'/9j/2Q==',mediaType:'image/jpeg',createdAt:serverTimestamp(),...extra};}
// Photos, shorts and comments are saved together with the member's count, like addRajanCounted() does.
// The count starts fresh each time, so that only the document under test can be refused.
async function share(ref,data,count,member){
 const [uid,kind]=[member||data.userId||'alice',ref.path.includes('/comments/')?'comments':ref.path.split('/')[0]];
 if(!count)await env.withSecurityRulesDisabled(async c=>deleteDoc(doc(c.firestore(),'limits',uid)));
 const batch=writeBatch(ref.firestore);
 batch.set(ref,data);
 batch.set(doc(ref.firestore,'limits',uid),{[kind]:count||{start:serverTimestamp(),count:1,last:ref.path}},{merge:true});
 return batch.commit();
}
before(async()=>{
 if(!process.env.FIRESTORE_EMULATOR_HOST)throw Error('Emulator required; refusing production.');
 env=await initializeTestEnvironment({projectId:'demo-rajan-social',firestore:{rules:readFileSync(resolve(__dirname,'firestore.rules'),'utf8')}});
 await env.clearFirestore();
 alice=env.authenticatedContext('alice',{email_verified:true}).firestore();bob=env.authenticatedContext('bob',{email_verified:true}).firestore();carol=env.authenticatedContext('carol',{email_verified:true}).firestore();anon=env.unauthenticatedContext().firestore();
});
after(async()=>{if(env)await env.cleanup();});
test('username and private profile signup, search, immutable handles',async()=>{
 await assertSucceeds(signup(alice,'alice','alice'));
 await assertSucceeds(signup(bob,'bob','bobby'));
 await assertSucceeds(signup(carol,'carol','carol'));
 await assertFails(signup(carol,'carol','alice'));
 await assertSucceeds(getDoc(username(alice,'bobby')));
 await assertSucceeds(getDocs(query(collection(alice,'usernames'),orderBy('username'),startAt('bo'),endAt('bo\uf8ff'),limit(20))));
 await assertFails(getDocs(collection(alice,'usernames')));
 await assertFails(getDoc(username(anon,'alice')));
 await assertFails(getDoc(profile(bob,'alice')));
 await assertFails(updateDoc(username(carol,'alice'),{uid:'carol'}));
 await assertFails(setDoc(username(alice,'forged'),{uid:'bob',username:'forged'}));
 await assertFails(updateDoc(profile(alice,'alice'),{username:'forged'}));
 await assertSucceeds(updateDoc(profile(alice,'alice'),{displayName:'New name',bio:'hello',updatedAt:serverTimestamp()}));
});
test('chat membership is private and immutable',async()=>{
 await assertFails(setDoc(chat(carol),chatData()));
 await assertFails(setDoc(doc(alice,'chats','bob_alice'),{members:['bob','alice'],usernames:{alice:'alice',bob:'bobby'},updatedAt:serverTimestamp()}));
 await assertFails(setDoc(chat(alice),{...chatData(),usernames:{alice:'alice',bob:'imposter'}}));
 await assertSucceeds(setDoc(chat(alice),chatData(),{merge:true}));
 await assertSucceeds(setDoc(chat(bob),chatData(),{merge:true}));
 await assertSucceeds(getDoc(chat(bob)));
 await assertSucceeds(getDocs(query(collection(alice,'chats'),where('members','array-contains','alice'),limit(50))));
 await assertFails(getDocs(collection(alice,'chats')));
 await assertFails(getDoc(chat(carol)));
 await assertFails(updateDoc(chat(alice),{members:['alice','carol']}));
 await assertFails(updateDoc(chat(carol),{updatedAt:serverTimestamp()}));
 await assertFails(deleteDoc(chat(alice)));
});
test('messages, read receipts, and previews stay within chat',async()=>{
 await assertSucceeds(setDoc(msg(alice),{senderId:'alice',text:'Hello',createdAt:serverTimestamp()}));
 await assertSucceeds(getDocs(query(messages(bob),orderBy('createdAt'),limit(100))));
 await assertFails(getDoc(msg(carol)));
 await assertFails(getDoc(msg(anon)));
 await assertFails(setDoc(msg(bob,'spoof'),{senderId:'alice',text:'fake',createdAt:serverTimestamp()}));
 await assertFails(setDoc(msg(carol,'outsider'),{senderId:'carol',text:'fake',createdAt:serverTimestamp()}));
 await assertFails(updateDoc(msg(alice),{text:'changed'}));
 await assertFails(deleteDoc(msg(bob)));
 await assertSucceeds(updateDoc(chat(bob),{'lastReadAt.bob':serverTimestamp()}));
 await assertFails(updateDoc(chat(bob),{'lastReadAt.alice':serverTimestamp()}));
 await assertSucceeds(updateDoc(chat(alice),{lastMessage:'Hello',lastSenderId:'alice',lastMessageAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(chat(bob),{lastMessage:'Fake',lastSenderId:'alice',lastMessageAt:serverTimestamp(),updatedAt:serverTimestamp()}));
});
test('private reels accept own storage path, preserve HTTPS links, deny wrong owners',async()=>{
 const ref=(db,id)=>doc(db,'reels',id);
 await assertSucceeds(share(ref(alice,'private'),reel('alice')));
 const direct=reel('alice',{videoUrl:'https://example.test/video.mp4'});delete direct.storagePath;
 await assertSucceeds(share(ref(alice,'direct'),direct));
 await assertFails(share(ref(alice,'invalid-path'),reel('alice',{storagePath:'bob/12345678-1234-1234-1234-123456789abc.mp4'})));
 await assertFails(share(ref(alice,'both'),reel('alice',{videoUrl:'https://example.test/video.mp4'})));
 await assertFails(share(ref(alice,'spoof'),reel('bob')));
 await assertFails(getDoc(ref(anon,'private')));
 await assertSucceeds(getDoc(ref(bob,'private')));
 await assertFails(deleteDoc(ref(bob,'private')));
 await assertSucceeds(deleteDoc(ref(alice,'private')));
});
test('legacy login, profile edits, photos and posts still work',async()=>{
 const legacy=env.authenticatedContext('legacy',{email_verified:true}).firestore();
 await assertSucceeds(setDoc(profile(legacy,'legacy'),{uid:'legacy',email:'legacy@example.test',createdAt:serverTimestamp()}));
 await assertSucceeds(setDoc(profile(legacy,'legacy'),{photoData:'data:image/jpeg;base64,test',updatedAt:serverTimestamp()},{merge:true}));
 await assertFails(getDoc(profile(alice,'legacy')));
 const post=(db)=>doc(db,'posts','legacy-post');
 await assertSucceeds(share(post(legacy),photoPost('legacy',{username:''})));
 await assertSucceeds(getDoc(post(alice)));
 await assertFails(getDoc(post(anon)));
 await assertFails(updateDoc(post(alice),{caption:'forged'}));
 await assertSucceeds(updateDoc(post(legacy),{caption:'edited'}));
 await assertFails(updateDoc(post(legacy),{userId:'alice'}));
 await assertSucceeds(deleteDoc(post(legacy)));
 await assertFails(getDocs(collection(legacy,'other')));
});

test('unverified signup uses the app transaction, then requires verification to search and chat',async()=>{
 const db=env.authenticatedContext('newuser',{email_verified:false}).firestore();
 await assertSucceeds(runTransaction(db, async tx=>{
   const nameRef=username(db,'newuser');
   const snap=await tx.get(nameRef);
   if(snap.exists()) throw Error('Username should be available');
   tx.set(nameRef,{uid:'newuser',username:'newuser'});
   tx.set(profile(db,'newuser'),{uid:'newuser',username:'newuser',email:'newuser@example.test',displayName:'Test',createdAt:serverTimestamp()});
 }));
 await assertFails(getDocs(query(collection(db,'usernames'),limit(20))));
 const data={members:['alice','newuser'],usernames:{alice:'alice',newuser:'newuser'},updatedAt:serverTimestamp()};
 await assertFails(setDoc(doc(db,'chats','alice_newuser'),data));
 const verified=env.authenticatedContext('newuser',{email_verified:true}).firestore();
 await assertSucceeds(setDoc(doc(verified,'chats','alice_newuser'),data));
 await assertFails(getDoc(doc(db,'chats','alice_newuser')));
 await assertFails(setDoc(doc(db,'chats','alice_newuser','messages','unverified'),{senderId:'newuser',text:'hello',createdAt:serverTimestamp()}));
});
test('reject invalid handles, unrelated usernames, and forged chat metadata',async()=>{
 const db=env.authenticatedContext('dave',{email_verified:true}).firestore();
 await assertFails(signup(db,'dave','Bad Name'));
 await assertFails(setDoc(username(db,'dave'),{uid:'dave',username:'dave'}));
 await assertFails(setDoc(profile(db,'dave'),{uid:'dave',username:'alice'}));
 await assertFails(updateDoc(chat(alice),{'usernames.bob':'fake',updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(chat(alice),{'lastReadAt.bob':serverTimestamp(),'lastReadAt.alice':serverTimestamp()}));
 await assertFails(setDoc(msg(alice,'oversize'),{senderId:'alice',text:'x'.repeat(2001),createdAt:serverTimestamp()}));
});
test('path types, extensions and owner checks survive malformed input',async()=>{
 const ref=doc(alice,'reels','storage-checks');
 for(const bad of [null,42,'alice/../video.mp4','alice/12345678-1234-1234-1234-123456789abc.html','alice/12345678-1234-1234-1234-123456789abc.mp4/other']){
  await assertFails(share(ref,reel('alice',{storagePath:bad})));
 }
 const invalid=reel('alice',{videoUrl:''});delete invalid.storagePath;
 await assertFails(setDoc(ref,invalid));
 await assertFails(setDoc(ref,{...invalid,videoUrl:'http://example.test/clip.mp4'}));
 await assertSucceeds(share(ref,reel('alice',{storagePath:'alice/12345678-1234-1234-1234-123456789abc.webm'})));
 await assertFails(updateDoc(ref,{userId:'bob'}));
 await assertFails(share(doc(anon,'reels','bad'),reel('alice')));
});

test('poll votes are one per verified member and only on reels with a poll',async()=>{
 const vote=(db,reelId,uid)=>doc(db,'reels',reelId,'votes',uid), data={option:'A',createdAt:serverTimestamp()};
 await assertSucceeds(share(doc(alice,'reels','poll'),reel('alice',{poll:{question:'Q?',optionA:'Yes',optionB:'No'}})));
 await assertSucceeds(share(doc(alice,'reels','no-poll'),reel('alice')));
 await assertSucceeds(setDoc(vote(bob,'poll','bob'),data));
 await assertSucceeds(setDoc(vote(bob,'poll','bob'),{...data,option:'B'}));
 await assertFails(setDoc(vote(bob,'poll','carol'),data));
 await assertFails(setDoc(vote(bob,'poll','bob'),{...data,option:'C'}));
 await assertFails(setDoc(vote(bob,'poll','bob'),{...data,extra:1}));
 await assertFails(setDoc(vote(bob,'no-poll','bob'),data));
 await assertFails(setDoc(vote(bob,'missing','bob'),data));
 await assertFails(setDoc(vote(anon,'poll','bob'),data));
 const votes=(db)=>collection(db,'reels','poll','votes');
 await assertSucceeds(getDocs(query(votes(alice),where('option','==','B'),limit(101))));
 await assertFails(getDocs(votes(alice)));
 await assertFails(getDocs(query(votes(anon),limit(101))));
});
test('social activity is scoped to existing posts/reels and verified users', async()=>{
 const postId='social-post';
 const post=db=>doc(db,'posts',postId);
 await assertSucceeds(share(post(alice),photoPost('alice')));
 const ref=(db,kind,id,sub,key)=>doc(db,kind,id,sub,key);
 const like=(db,uid='bob')=>ref(db,'posts',postId,'likes',uid);
 const stamp={createdAt:serverTimestamp()};
 await assertSucceeds(setDoc(like(bob),stamp));
 await assertFails(setDoc(like(alice),stamp));
 await assertFails(deleteDoc(like(carol)));
 await assertFails(getDoc(like(anon)));
 await assertFails(setDoc(ref(bob,'posts','missing','likes','bob'),stamp));
 await assertFails(setDoc(ref(bob,'users','alice','likes','bob'),stamp));
 await assertSucceeds(getDocs(query(collection(post(alice),'likes'),limit(101))));
 await assertFails(getDocs(collection(post(alice),'likes')));
 await assertSucceeds(deleteDoc(like(bob)));
 const comment=(db,id='comment1')=>ref(db,'posts',postId,'comments',id);
 const data={userId:'bob',username:'bobby',text:'Hello',createdAt:serverTimestamp()};
 await assertSucceeds(share(comment(bob),data));
 await assertFails(share(comment(carol,'forged'),data));
 await assertFails(share(comment(bob,'forged-name'),{...data,username:'alice'}));
 await assertFails(share(comment(bob,'too-long'),{...data,text:'x'.repeat(501)}));
 await assertFails(updateDoc(comment(bob),{text:'edited'}));
 await assertFails(deleteDoc(comment(carol)));
 await assertFails(getDoc(comment(anon)));
 await assertSucceeds(getDocs(query(collection(post(alice),'comments'),orderBy('createdAt','desc'),limit(30))));
 await assertSucceeds(deleteDoc(comment(alice)));
 await assertSucceeds(setDoc(ref(bob,'reels','storage-checks','likes','bob'),stamp));
 await assertSucceeds(share(ref(bob,'reels','storage-checks','comments','comment1'),data));
 await assertSucceeds(deleteDoc(post(alice)));
 await assertFails(getDocs(query(collection(post(alice),'comments'),limit(30))));
});

test('follow relationship is unique, verified, and controlled by follower',async()=>{
 const f=(db,id='alice_bob')=>doc(db,'follows',id);
 const payload={followerId:'alice',followingId:'bob',createdAt:serverTimestamp()};
 await assertSucceeds(setDoc(f(alice),payload));
 await assertFails(setDoc(f(bob),payload));
 await assertFails(setDoc(f(alice,'wrong-id'),payload));
 await assertFails(setDoc(f(alice,'alice_alice'),{...payload,followingId:'alice'}));
 await assertFails(setDoc(f(alice,'alice_missing'),{...payload,followingId:'missing'}));
 await assertFails(updateDoc(f(alice),{followingId:'carol'}));
 await assertFails(deleteDoc(f(carol)));
 await assertFails(getDoc(f(anon)));
 await assertSucceeds(getDocs(query(collection(bob,'follows'),where('followingId','==','bob'),limit(101))));
 await assertFails(getDocs(collection(alice,'follows')));
 await assertSucceeds(deleteDoc(f(alice)));
});
test('stories: verified readers, correct author, server time, bounded active query and expiry',async()=>{
 const story=doc(alice,'stories','alice'), data={username:'alice',createdAt:serverTimestamp(),photo:'data:image/jpeg;base64,abcd',reelId:null};
 await assertSucceeds(setDoc(story,data));
 await assertFails(setDoc(doc(bob,'stories','alice'),data));
 await assertFails(setDoc(story,{...data,username:'bobby'}));
 await assertFails(setDoc(story,{...data,createdAt:new Date(0)}));
 await assertFails(setDoc(story,{...data,photo:null,reelId:'missing'}));
 await assertFails(getDoc(doc(anon,'stories','alice')));
 await assertSucceeds(getDoc(doc(bob,'stories','alice')));
 await assertFails(getDocs(collection(bob,'stories')));
 await assertFails(getDocs(query(collection(bob,"stories"),limit(20))));
 await assertSucceeds(getDocs(query(collection(bob,'stories'),where('createdAt','>',new Date(Date.now()-86340000)),orderBy('createdAt','desc'),limit(20))));
 const expired=(await getDoc(profile(alice,'alice'))).data().createdAt.toMillis()-86401000;
 await env.withSecurityRulesDisabled(async c=>setDoc(doc(c.firestore(),'stories','alice'),{...data,createdAt:new Date(expired)}));
 await assertFails(require('firebase/firestore').getDocFromServer(doc(carol,'stories','alice')));
 await assertSucceeds(deleteDoc(story));
});
test('story caption, music and clip: exact shapes, written together, gone with the story',async()=>{
 const story=doc(alice,'stories','alice'), clip=(db,kind='stories')=>doc(db,kind,'alice','media','music');
 const data=(extra)=>({username:'alice',createdAt:serverTimestamp(),photo:'data:image/jpeg;base64,abcd',reelId:null,...extra});
 const own={name:'Meri dhun',tune:'own'};
 await assertSucceeds(setDoc(story,data({caption:'Hi',music:{name:'Chill evening',tune:'chill'}})));
 for(const bad of [{caption:''},{caption:'x'.repeat(201)},{caption:5},{music:{name:'x',tune:'song'}},{music:{name:'',tune:'chill'}},{music:{...own,url:'https://x'}},{music:'chill'},{audience:'x'}])
  await assertFails(setDoc(story,data(bad)));
 const credit={artist:'A. Artist',license:'CC BY 4.0',page:'https://commons.wikimedia.org/wiki/File:Sitar%20song.ogg'};
 await assertSucceeds(setDoc(story,data({music:{...own,credit}})));
 for(const license of ['CC0','Public domain']) await assertSucceeds(setDoc(story,data({music:{...own,credit:{...credit,license}}})));
 for(const bad of [{license:'CC BY-SA 4.0'},{license:'CC BY-NC 4.0'},{artist:''},{artist:'x'.repeat(121)},{page:'https://evil.example/wiki/File:x'},{page:'javascript:alert(1)'},{extra:'x'}])
  await assertFails(setDoc(story,data({music:{...own,credit:{...credit,...bad}}})));
 await assertFails(setDoc(story,data({music:{name:'x',tune:'chill',credit}})));
 await assertFails(setDoc(story,data({music:{...own,credit:{artist:'x'}}})));
 const post=(sound,extra)=>{const batch=writeBatch(alice);batch.set(story,data({music:own}));batch.set(clip(alice),{audio:sound,createdAt:serverTimestamp(),...extra});return batch.commit();};
 await assertSucceeds(post('AAAA'));
 await assertFails(post('A'.repeat(330004)));
 await assertFails(post('<script>'));
 await assertFails(post('AAAA',{name:'x'}));
 await assertFails(setDoc(clip(alice),{audio:'AAAA',createdAt:serverTimestamp()}));
 await assertFails(setDoc(clip(bob),{audio:'AAAA',createdAt:serverTimestamp()}));
 await assertSucceeds(getDoc(clip(bob)));
 await assertFails(getDoc(clip(anon)));
 await assertSucceeds(deleteDoc(story));
 await assertFails(require('firebase/firestore').getDocFromServer(clip(bob)));
 await assertFails(deleteDoc(clip(bob)));
 await assertSucceeds(deleteDoc(clip(alice)));
});
test('Close Friends: only the owner edits the list, and only listed members open the story and its sound',async()=>{
 const fresh=require('firebase/firestore').getDocFromServer;
 const link=(db,owner,friend)=>doc(db,'closeFriends',owner+'_'+friend);
 const member=(owner,friend,extra={})=>({ownerId:owner,friendId:friend,createdAt:serverTimestamp(),...extra});
 const story=(db)=>doc(db,'closeStories','alice'), clip=(db)=>doc(db,'closeStories','alice','media','music');
 const data=(extra)=>({username:'alice',createdAt:serverTimestamp(),photo:'data:image/jpeg;base64,abcd',reelId:null,...extra});
 await assertFails(setDoc(link(bob,'alice','bob'),member('alice','bob')));
 await assertFails(setDoc(link(alice,'alice','alice'),member('alice','alice')));
 await assertFails(setDoc(link(alice,'alice','ghost'),member('alice','ghost')));
 await assertFails(setDoc(link(alice,'alice','bob'),member('alice','carol')));
 await assertFails(setDoc(link(alice,'alice','bob'),member('alice','bob',{note:'x'})));
 await assertSucceeds(setDoc(link(alice,'alice','bob'),member('alice','bob')));
 const batch=writeBatch(alice);batch.set(story(alice),data({music:{name:'x',tune:'own'}}));batch.set(clip(alice),{audio:'AAAA',createdAt:serverTimestamp()});
 await assertSucceeds(batch.commit());
 for(const db of [alice,bob]){await assertSucceeds(fresh(story(db)));await assertSucceeds(fresh(clip(db)));}
 for(const db of [carol,anon]){await assertFails(fresh(story(db)));await assertFails(fresh(clip(db)));}
 await assertFails(getDocs(query(collection(carol,'closeStories'),limit(5))));
 await assertFails(getDocs(query(collection(bob,'closeStories'),limit(5))));
 const list=(db,field,uid,n=100)=>getDocs(query(collection(db,'closeFriends'),where(field,'==',uid),limit(n)));
 await assertSucceeds(list(alice,'ownerId','alice'));
 await assertSucceeds(list(bob,'friendId','bob'));
 await assertFails(list(carol,'ownerId','alice'));
 await assertFails(list(alice,'ownerId','alice',101));
 await assertFails(fresh(link(carol,'alice','bob')));
 await assertFails(deleteDoc(link(bob,'alice','bob')));
 await assertFails(setDoc(story(bob),data()));
 await assertFails(setDoc(story(alice),data({photo:null,reelId:'x'})));
 await assertSucceeds(deleteDoc(link(alice,'alice','bob')));
 await assertFails(fresh(story(bob)));
 await assertFails(fresh(clip(bob)));
 await env.withSecurityRulesDisabled(async c=>{await setDoc(link(c.firestore(),'alice','bob'),{ownerId:'alice',friendId:'bob'});await setDoc(story(c.firestore()),data({createdAt:new Date(Date.now()-90000000)}));});
 await assertFails(fresh(story(bob)));
 await assertSucceeds(deleteDoc(story(alice)));
 await assertSucceeds(deleteDoc(link(alice,'alice','bob')));
});
test('story items: many per account, private after 24 hours unless shown in a highlight',async()=>{
 const {getDocsFromServer:list,getDocFromServer:fresh}=require('firebase/firestore');
 const id=(n)=>'story'.padEnd(19,'0')+n, items=(db,kind='stories')=>collection(db,kind,'alice','items'), item=(db,n,kind)=>doc(items(db,kind),id(n));
 const data=(extra)=>({username:'alice',createdAt:serverTimestamp(),photo:'data:image/jpeg;base64,abcd',reelId:null,...extra});
 const day=(q)=>query(q,where('createdAt','>',new Date(Date.now()-86340000)),orderBy('createdAt'),limit(50));
 const post=(n,kind='stories')=>{const b=writeBatch(alice);b.set(doc(alice,kind,'alice'),{...data(),itemId:id(n)});b.set(item(alice,n,kind),data({caption:'n'+n}));b.set(doc(item(alice,n,kind),'media','music'),{audio:'AAAA',createdAt:serverTimestamp()});return b.commit();};
 await assertSucceeds(post(1));await assertSucceeds(post(2));
 await assertFails(setDoc(item(bob,3),data()));
 await assertFails(setDoc(doc(items(alice),'short'),data()));
 for(const bad of [{shown:true},{itemId:id(1)},{createdAt:new Date()},{photo:null},{username:'bobby'}])await assertFails(setDoc(item(alice,3),data(bad)));
 await assertFails(setDoc(doc(alice,'posts','alice','items',id(3)),data()));
 require('node:assert').equal((await assertSucceeds(list(day(items(bob))))).size,2);
 await assertFails(list(query(items(bob),limit(50))));
 await assertFails(list(day(items(anon))));
 await assertSucceeds(fresh(doc(item(bob,1),'media','music')));
 // Close Friends items need the list.
 await assertSucceeds(post(5,'closeStories'));
 await assertFails(list(day(items(bob,'closeStories'))));await assertFails(fresh(item(bob,5,'closeStories')));
 await assertFails(updateDoc(item(alice,5,'closeStories'),{shown:true,highlight:'x'}));
 await assertSucceeds(setDoc(doc(alice,'closeFriends','alice_bob'),{ownerId:'alice',friendId:'bob',createdAt:serverTimestamp()}));
 await assertSucceeds(list(day(items(bob,'closeStories'))));await assertSucceeds(fresh(doc(item(bob,5,'closeStories'),'media','music')));
 await assertFails(list(day(items(carol,'closeStories'))));
 await assertSucceeds(deleteDoc(doc(alice,'closeFriends','alice_bob')));
 // Views: one per viewer, read by the author.
 const seen=(db,uid,n=1,kind)=>doc(item(db,n,kind),'views',uid), view=(liked=false)=>({createdAt:serverTimestamp(),liked});
 await assertFails(setDoc(seen(alice,'alice'),view()));await assertFails(setDoc(seen(bob,'carol'),view()));await assertFails(setDoc(seen(bob,'bob',5,'closeStories'),view()));
 await assertFails(setDoc(seen(bob,'bob'),{...view(),note:'x'}));
 await assertSucceeds(setDoc(seen(bob,'bob'),view()));
 await assertSucceeds(updateDoc(seen(bob,'bob'),{liked:true}));
 await assertFails(updateDoc(seen(bob,'bob'),{createdAt:serverTimestamp()}));await assertFails(deleteDoc(seen(bob,'bob')));
 await assertFails(fresh(seen(carol,'bob')));await assertSucceeds(fresh(seen(bob,'bob')));
 const viewers=(db)=>list(query(collection(item(db,1),'views'),orderBy('createdAt','desc'),limit(100)));
 await assertSucceeds(viewers(alice));await assertFails(viewers(bob));
 // The newest copy may go back to an older story only with that story's own time.
 const old=(await fresh(item(alice,1))).data();
 await assertFails(setDoc(doc(alice,'stories','alice'),{...old,createdAt:new Date(Date.now()+9e6),itemId:id(1)}));
 const back=writeBatch(alice);back.delete(item(alice,2));back.set(doc(alice,'stories','alice'),{...old,itemId:id(1)});await assertSucceeds(back.commit());
 // Expired: only the author, until it is shown.
 await env.withSecurityRulesDisabled(async c=>setDoc(item(c.firestore(),1),{...old,createdAt:new Date(Date.now()-90000000)}));
 await assertFails(fresh(item(bob,1)));await assertFails(fresh(doc(item(bob,1),'media','music')));await assertFails(setDoc(seen(carol,'carol'),view()));
 await assertSucceeds(list(query(items(alice),orderBy('createdAt','desc'),limit(30))));
 await assertFails(updateDoc(item(bob,1),{shown:true,highlight:'x'}));await assertFails(updateDoc(item(alice,1),{shown:true,highlight:'x',caption:'new'}));
 await assertSucceeds(updateDoc(item(alice,1),{shown:true,highlight:id(9)}));
 await assertSucceeds(fresh(item(bob,1)));await assertSucceeds(fresh(doc(item(bob,1),'media','music')));
 await assertSucceeds(list(query(items(bob),where('shown','==',true),where('highlight','==',id(9)),limit(50))));
 await assertFails(list(query(items(bob),where('highlight','==',id(9)),limit(51))));
 await assertSucceeds(updateDoc(item(alice,1),{shown:false,highlight:''}));await assertFails(fresh(item(bob,1)));
 const set=(db)=>doc(db,'highlights','alice','sets',id(9)), made=(extra)=>({title:'Safar',cover:'',createdAt:serverTimestamp(),...extra});
 await assertFails(setDoc(set(bob),made()));for(const bad of [{title:''},{title:'x'.repeat(21)},{cover:'https://x'},{note:1}])await assertFails(setDoc(set(alice),made(bad)));
 await assertSucceeds(setDoc(set(alice),made()));await assertSucceeds(list(query(collection(bob,'highlights','alice','sets'),orderBy('createdAt','desc'),limit(30))));
 await assertFails(list(query(collection(anon,'highlights','alice','sets'),limit(30))));await assertFails(deleteDoc(set(bob)));await assertSucceeds(deleteDoc(set(alice)));
 for(const kind of ['stories','closeStories'])await assertSucceeds(deleteDoc(doc(alice,kind,'alice')));
});
test('views: one per member, never the owner, and the total moves only with a new view',async()=>{
 await assertSucceeds(share(doc(alice,'posts','seen'),photoPost('alice')));
 const mine=(db,uid,id='seen')=>doc(db,'posts',id,'views',uid), total=(db,id='seen')=>doc(db,'posts',id,'stats','views');
 const view=(db,uid,{id='seen',by=1}={})=>{const b=writeBatch(db);b.set(mine(db,uid,id),{createdAt:serverTimestamp()});b.set(total(db,id),{count:increment(by)},{merge:true});return b.commit();};
 await assertSucceeds(getDoc(total(bob)));
 await assertFails(setDoc(total(bob),{count:1}));
 await assertFails(view(alice,'alice'));
 await assertFails(view(bob,'bob',{by:50}));
 await assertFails(view(bob,'carol'));
 await assertFails(view(bob,'bob',{id:'missing'}));
 await assertSucceeds(view(bob,'bob'));
 await assertFails(view(bob,'bob'));
 await assertFails(setDoc(total(bob),{count:increment(1)},{merge:true}));
 await assertFails(deleteDoc(mine(bob,'bob')));
 await assertFails(view(carol,'carol',{by:2}));
 await assertSucceeds(view(carol,'carol'));
 if((await getDoc(total(alice))).data().count!==2)throw Error('expected two views');
 await assertFails(updateDoc(total(alice),{count:0}));
 await assertFails(deleteDoc(total(alice)));
 await assertFails(getDoc(mine(alice,'bob')));
 await assertFails(getDoc(total(anon)));
 await assertFails(setDoc(doc(bob,'users','alice','stats','views'),{count:1}));
});
test('reposts: own name, existing content, fixed id, owner removal',async()=>{
 const ref=(db,id='bob_posts_seen')=>doc(db,'reposts',id);
 const data={userId:'bob',username:'bobby',kind:'posts',contentId:'seen',createdAt:serverTimestamp()};
 await assertSucceeds(getDoc(ref(bob)));
 await assertFails(setDoc(ref(carol),data));
 await assertFails(setDoc(ref(bob,'second'),data));
 await assertFails(setDoc(ref(bob),{...data,username:'alice'}));
 await assertFails(setDoc(ref(bob),{...data,extra:1}));
 await assertFails(setDoc(ref(bob,'bob_posts_missing'),{...data,contentId:'missing'}));
 await assertFails(setDoc(ref(bob,'bob_users_alice'),{...data,kind:'users',contentId:'alice'}));
 await assertSucceeds(setDoc(ref(bob),data));
 await assertFails(updateDoc(ref(bob),{createdAt:serverTimestamp()}));
 const all=db=>collection(db,'reposts');
 await assertSucceeds(getDocs(query(all(alice),where('contentId','==','seen'),limit(101))));
 await assertSucceeds(getDocs(query(all(alice),orderBy('createdAt','desc'),limit(20))));
 await assertFails(getDocs(all(alice)));
 await assertFails(getDocs(query(all(anon),limit(20))));
 await assertFails(deleteDoc(ref(alice)));
 await assertSucceeds(deleteDoc(ref(bob)));
});
test('public profile: only the owner writes name, bio and link, verified members read one',async()=>{
 const ref=db=>doc(db,'profiles','alice'), data={name:'Alice',bio:'Hi',website:'https://example.com/',updatedAt:serverTimestamp()};
 await assertSucceeds(setDoc(ref(alice),data));
 await assertSucceeds(setDoc(ref(alice),{...data,website:''}));
 await assertSucceeds(getDoc(ref(bob)));
 await assertFails(getDoc(ref(anon)));
 await assertFails(setDoc(ref(bob),data));
 for(const bad of [{email:'x'},{name:'a'.repeat(31)},{bio:'a'.repeat(151)},{website:'javascript:alert(1)'},{website:'http://example.com'},{updatedAt:new Date(0)}])await assertFails(setDoc(ref(alice),{...data,...bad}));
 const link={title:'Shop',url:'https://example.com/shop'};
 await assertSucceeds(setDoc(ref(alice),{...data,interests:[],links:[]}));
 await assertSucceeds(setDoc(ref(alice),{...data,interests:['music','food','art','pets','cars'],links:[link,{...link,title:''},link]}));
 for(const bad of [{interests:['a','b','c','d','e','f'].map(x=>x+'aa')},{interests:['Music']},{interests:['x'.repeat(16)]},{interests:[{a:1}]},{interests:['music,food','art','pets','cars','tech']},{interests:'music'},{links:[link,link,link,link]},{links:[link,{title:'x',url:'http://example.com'}]},{links:[link,link,{title:'x'.repeat(31),url:link.url}]},{links:[{...link,more:1}]},{links:[{url:link.url}]},{links:['https://example.com']},{links:link}])await assertFails(setDoc(ref(alice),{...data,...bad}));
 await assertFails(getDocs(query(collection(bob,'profiles'),limit(5))));
 await assertFails(deleteDoc(ref(bob)));
 await assertSucceeds(deleteDoc(ref(alice)));
});
test('avatars: only the owner writes a small JPEG, verified members read it',async()=>{
 const ref=db=>doc(db,'avatars','alice'), data={photo:jpeg+'/9j/2Q==',updatedAt:serverTimestamp()};
 await assertSucceeds(getDoc(ref(bob)));
 await assertSucceeds(setDoc(ref(alice),data));
 await assertFails(setDoc(ref(bob),data));
 await assertFails(setDoc(ref(alice),{...data,email:'alice@example.test'}));
 await assertFails(setDoc(ref(alice),{...data,photo:'https://example.test/a.jpg'}));
 await assertFails(setDoc(ref(alice),{...data,photo:jpeg+'A'.repeat(102400)}));
 await assertSucceeds(getDoc(ref(bob)));
 await assertFails(getDoc(ref(anon)));
 await assertFails(getDocs(query(collection(bob,'avatars'),limit(5))));
 await assertFails(getDoc(profile(bob,'alice')));
});
test('notes: own handle, 60 characters, readable by members for 24 hours',async()=>{
 const ref=(db,uid='alice')=>doc(db,'notes',uid), data={username:'alice',text:'Hello',createdAt:serverTimestamp()};
 await assertSucceeds(getDoc(ref(alice)));
 await assertSucceeds(setDoc(ref(alice),{...data,text:'\u0939'.repeat(60)}));
 await assertFails(setDoc(ref(alice),{...data,text:'x'.repeat(61)}));
 await assertFails(setDoc(ref(alice),{...data,text:''}));
 await assertFails(setDoc(ref(alice),{...data,username:'bobby'}));
 await assertFails(setDoc(ref(alice),{...data,createdAt:new Date(Date.now()+864e5)}));
 await assertFails(setDoc(ref(bob),data));
 await assertSucceeds(getDoc(ref(bob)));
 await assertFails(getDoc(ref(anon)));
 await assertSucceeds(getDocs(query(collection(bob,'notes'),where('createdAt','>',new Date(Date.now()-86340000)),orderBy('createdAt','desc'),limit(50))));
 await assertFails(getDocs(query(collection(bob,'notes'),limit(50))));
 await env.withSecurityRulesDisabled(async c=>setDoc(ref(c.firestore()),{...data,createdAt:new Date(Date.now()-90000000)}));
 await assertFails(require('firebase/firestore').getDocFromServer(ref(carol)));
 await assertSucceeds(require('firebase/firestore').getDocFromServer(ref(alice)));
 await assertFails(deleteDoc(ref(bob)));
 await assertSucceeds(deleteDoc(ref(alice)));
});
test('email code records are closed to every app',async()=>{
 const ref=db=>doc(db,'emailOtps','x');
 for(const db of [alice,anon]){await assertFails(getDoc(ref(db)));await assertFails(setDoc(ref(db),{attempts:0}));await assertFails(deleteDoc(ref(db)));}
});
const newPost=(db,id)=>doc(db,'posts',id);
test('photo posts: the app payload is accepted up to its limits',async()=>{
 await assertSucceeds(share(newPost(alice,'normal'),photoPost('alice')));
 await assertSucceeds(share(newPost(alice,'no-caption'),photoPost('alice',{caption:''})));
 // An empty handle would let the card show any display name in its place.
 await assertFails(share(newPost(alice,'no-handle'),photoPost('alice',{username:''})));
 const body=716800-jpeg.length;
 await assertSucceeds(share(newPost(alice,'largest'),photoPost('alice',{displayName:'n'.repeat(80),caption:'\u0939'.repeat(2000),mediaData:jpeg+'A'.repeat(body)})));
 await assertFails(share(newPost(alice,'too-large'),photoPost('alice',{mediaData:jpeg+'A'.repeat(body+1)})));
});
test('photo posts: login, verified email and own identity are required',async()=>{
 const unverified=env.authenticatedContext('alice',{email_verified:false}).firestore();
 const noClaim=env.authenticatedContext('alice').firestore();
 await assertFails(share(newPost(anon,'anon'),photoPost('alice')));
 await assertFails(share(newPost(unverified,'unverified'),photoPost('alice')));
 await assertFails(share(newPost(noClaim,'no-claim'),photoPost('alice')));
 await assertFails(share(newPost(bob,'other-owner'),photoPost('alice')));
 await assertFails(share(newPost(bob,'other-handle'),photoPost('bob',{username:'alice'})));
 const nameless=env.authenticatedContext('nameless',{email_verified:true}).firestore();
 await assertSucceeds(share(newPost(nameless,'no-profile'),photoPost('nameless',{username:''})));
 await assertFails(share(newPost(nameless,'no-profile-handle'),photoPost('nameless',{username:'alice'})));
});
test('photo posts: missing, extra, mistyped and oversized fields are refused',async()=>{
 for(const key of Object.keys(photoPost('alice'))){
  const data=photoPost('alice');delete data[key];
  await assertFails(share(newPost(alice,'missing-'+key),data));
 }
 const bad={
  extra:[{likes:9999},{verified:true}],
  displayName:[{displayName:''},{displayName:'n'.repeat(81)},{displayName:7}],
  username:[{username:null},{username:7}],
  caption:[{caption:null},{caption:['x']},{caption:'x'.repeat(2001)}],
  mediaType:[{mediaType:'image/svg+xml'},{mediaType:null}],
  mediaData:[{mediaData:null},{mediaData:''},{mediaData:jpeg},{mediaData:'https://example.test/a.jpg'},{mediaData:'data:image/svg+xml;base64,AAAA'},{mediaData:jpeg+'AA"><script>'}],
  createdAt:[{createdAt:new Date(0)},{createdAt:new Date(Date.now()+864e5)},{createdAt:'now'}],
 };
 for(const [name,cases] of Object.entries(bad))for(const [i,extra] of cases.entries()){
  await assertFails(share(newPost(alice,`bad-${name}-${i}`),photoPost('alice',extra)));
 }
});
test('photo posts: edits are limited to a valid caption and only owners delete',async()=>{
 const ref=newPost(alice,'normal');
 await assertSucceeds(updateDoc(ref,{caption:'edited'}));
 await assertFails(updateDoc(ref,{caption:'x'.repeat(2001)}));
 await assertFails(updateDoc(ref,{caption:deleteField()}));
 await assertFails(updateDoc(ref,{mediaData:'https://example.test/a.jpg'}));
 await assertFails(updateDoc(ref,{username:'bobby'}));
 await assertFails(updateDoc(ref,{createdAt:serverTimestamp()}));
 await assertFails(updateDoc(ref,{likes:9999}));
 await assertFails(updateDoc(newPost(env.authenticatedContext('alice',{email_verified:false}).firestore(),'normal'),{caption:'x'}));
 await assertFails(deleteDoc(newPost(bob,'normal')));
 await assertSucceeds(deleteDoc(ref));
 // Posts saved before these rules can still be edited and removed by their owner.
 await env.withSecurityRulesDisabled(async c=>setDoc(newPost(c.firestore(),'old'),{userId:'alice',mediaData:jpeg+'AAAA',createdAt:new Date()}));
 await assertSucceeds(getDoc(newPost(bob,'old')));
 await assertSucceeds(updateDoc(newPost(alice,'old'),{caption:'added later'}));
 await assertSucceeds(deleteDoc(newPost(alice,'old')));
});
test('video stories: parts stay private until the story exists and follow its audience',async()=>{
 const {getDocFromServer:fresh,Bytes}=require('firebase/firestore');
 const id='video000000000000001', item=(db,kind)=>doc(db,kind,'alice','items',id), part=(db,kind,n=0)=>doc(item(db,kind),'media','video'+n);
 const bytes=(size)=>({data:Bytes.fromUint8Array(new Uint8Array(size))}), video={seconds:12.4,parts:2,type:'video/mp4'};
 const data=(extra)=>({username:'alice',createdAt:serverTimestamp(),photo:'data:image/jpeg;base64,abcd',reelId:null,video,...extra});
 for(const kind of ['stories','closeStories']){
  await assertSucceeds(setDoc(part(alice,kind),bytes(900000)));
  await assertSucceeds(setDoc(part(alice,kind,1),bytes(10)));
  await assertFails(fresh(part(bob,kind)));
  await assertFails(setDoc(part(alice,kind,2),bytes(900001)));
  await assertFails(setDoc(part(alice,kind,8),bytes(10)));
  await assertFails(setDoc(part(alice,kind,2),{data:'text'}));
  await assertFails(setDoc(part(alice,kind,2),{...bytes(10),x:1}));
  await assertFails(setDoc(part(bob,kind,2),bytes(10)));
  await assertFails(setDoc(part(alice,kind),bytes(10)));
  for(const bad of [{seconds:17},{seconds:0},{parts:9},{parts:0},{type:'text/html'},{url:'https://x'}])await assertFails(setDoc(item(alice,kind),data({video:{...video,...bad}})));
  await assertFails(setDoc(item(alice,kind),data({photo:null})));
  const batch=writeBatch(alice);batch.set(doc(alice,kind,'alice'),{...data(),itemId:id});batch.set(item(alice,kind),data());await assertSucceeds(batch.commit());
 }
 await assertSucceeds(fresh(part(bob,'stories')));await assertFails(fresh(part(anon,'stories')));
 await assertFails(fresh(part(bob,'closeStories')));
 const link=doc(alice,'closeFriends','alice_bob');
 await assertSucceeds(setDoc(link,{ownerId:'alice',friendId:'bob',createdAt:serverTimestamp()}));
 await assertSucceeds(fresh(part(bob,'closeStories')));await assertFails(fresh(part(carol,'closeStories')));
 await assertSucceeds(deleteDoc(link));
 await assertFails(fresh(part(bob,'closeStories')));
 await env.withSecurityRulesDisabled(async c=>updateDoc(item(c.firestore(),'stories'),{createdAt:new Date(Date.now()-90000000)}));
 await assertFails(fresh(part(bob,'stories')));await assertSucceeds(fresh(part(alice,'stories')));
 await assertFails(deleteDoc(part(bob,'stories')));
 for(const kind of ['stories','closeStories']){await assertSucceeds(deleteDoc(part(alice,kind)));await assertSucceeds(deleteDoc(part(alice,kind,1)));await assertSucceeds(deleteDoc(item(alice,kind)));}
});
test('each member has a daily count for photos, shorts and comments',async()=>{
 const limits=(db,uid='bob')=>doc(db,'limits',uid);
 const post=(id)=>newPost(bob,id), data=()=>photoPost('bob',{username:'bobby'});
 const stored=(count,hoursAgo)=>env.withSecurityRulesDisabled(async c=>setDoc(limits(c.firestore()),{posts:{start:new Date(Date.now()-hoursAgo*36e5),count,last:'posts/x'}}));
 const next=id=>({count:increment(1),last:'posts/'+id}), fresh=id=>({start:serverTimestamp(),count:1,last:'posts/'+id});
 await assertFails(setDoc(post('uncounted'),data()));
 await assertSucceeds(share(post('q1'),data()));
 await assertSucceeds(share(post('q2'),data(),next('q2')));
 assert.equal((await getDoc(limits(bob))).data().posts.count,2);
 // A count must grow by one, name this document, and cannot be reset early or removed.
 await assertFails(share(post('q3'),data(),next('other')));
 await assertFails(share(post('q3'),data(),{count:2,last:'posts/q3'}));
 await assertFails(share(post('q3'),data(),fresh('q3')));
 await assertFails(setDoc(limits(bob),{},{}));
 await assertFails(deleteDoc(limits(bob)));
 await assertFails(getDoc(limits(alice)));
 // One count for two photos.
 const two=writeBatch(bob);two.set(post('q4'),data());two.set(post('q5'),data());two.set(limits(bob),{posts:next('q5')},{merge:true});
 await assertFails(two.commit());
 await stored(29,1);
 await assertSucceeds(share(post('q6'),data(),next('q6')));
 await assertFails(share(post('q7'),data(),next('q7')));
 await assertFails(share(post('q7'),data(),fresh('q7')));
 await stored(30,25);
 await assertSucceeds(share(post('q7'),data(),fresh('q7')));
});
test('shorts need a verified email and the own handle',async()=>{
 const unverified=env.authenticatedContext('alice',{email_verified:false}).firestore();
 await assertFails(share(doc(unverified,'reels','unverified'),reel('alice')));
 await assertFails(share(doc(alice,'reels','other-handle'),reel('alice',{username:'bobby'})));
 await assertSucceeds(share(doc(alice,'reels','own-handle'),reel('alice')));
});
test('the device list stays in the private profile',async()=>{
 await assertSucceeds(updateDoc(profile(alice,'alice'),{'devices.d1':{name:'Chrome on Android',seen:serverTimestamp()}}));
 await assertSucceeds(updateDoc(profile(alice,'alice'),{'devices.d1.out':serverTimestamp()}));
 await assertFails(updateDoc(profile(bob,'alice'),{'devices.d1':deleteField()}));
});

// ---- Blocks, reports and moderators. dana blocks erin; mod looks after reports.
const people={};
const asMember=(uid)=>people[uid]||=env.authenticatedContext(uid,{email_verified:true}).firestore();
const admin=(work)=>env.withSecurityRulesDisabled(c=>work(c.firestore()));
const blockData=(ownerId,blockedId)=>({ownerId,blockedId,createdAt:serverTimestamp()});
const followData=(followerId,followingId)=>({followerId,followingId,createdAt:serverTimestamp()});
const talk={members:['dana','erin'],usernames:{dana:'dana',erin:'erin'}};
const line=(senderId,text)=>({senderId,text,createdAt:serverTimestamp()});
const say=(uid,text)=>{const db=asMember(uid),batch=writeBatch(db);batch.set(doc(collection(db,'chats/dana_erin/messages')),line(uid,text));batch.update(doc(db,'chats/dana_erin'),{lastMessage:text,lastSenderId:uid,lastMessageAt:serverTimestamp(),updatedAt:serverTimestamp()});return batch.commit();};
const storyId='S'.repeat(20);
async function reportScene(){
 for(const uid of ['dana','erin','mod','fred'])await signup(asMember(uid),uid,uid);
 await admin(async db=>{
  await setDoc(doc(db,'moderators/mod'),{username:'mod'});
  for(const uid of ['dana','erin']){
   await setDoc(doc(db,'posts/'+uid+'-photo'),{...photoPost(uid),createdAt:new Date()});
   await setDoc(doc(db,'posts/'+uid+'-photo/comments/first'),{userId:uid,username:uid,text:'hi',createdAt:new Date()});
   await setDoc(doc(db,'reels/'+uid+'-short'),{...reel(uid,{poll:{question:'q',optionA:'a',optionB:'b'}}),createdAt:new Date()});
   for(const kind of ['stories','closeStories']){
    const story={username:uid,photo:jpeg+'/9j/2Q==',reelId:null,createdAt:new Date()};
    await setDoc(doc(db,kind,uid),{...story,itemId:storyId});
    await setDoc(doc(db,kind,uid,'items',storyId),story);
   }
   await setDoc(doc(db,'highlights/'+uid+'/sets/one'),{title:'x',cover:'',createdAt:new Date()});
  }
  await setDoc(doc(db,'closeFriends/dana_erin'),{ownerId:'dana',friendId:'erin',createdAt:new Date()});
 });
 await setDoc(doc(asMember('dana'),'chats/dana_erin'),{...talk,updatedAt:serverTimestamp()});
}
test('blocks: only for oneself, seen by the two members, and never forged',async()=>{
 await reportScene();
 const dana=asMember('dana'),erin=asMember('erin'),fred=asMember('fred');
 await assertFails(setDoc(doc(erin,'blocks/dana_erin'),blockData('dana','erin')));
 await assertFails(setDoc(doc(dana,'blocks/dana_dana'),blockData('dana','dana')));
 await assertFails(setDoc(doc(dana,'blocks/dana_missing'),blockData('dana','missing')));
 await assertFails(setDoc(doc(dana,'blocks/other'),blockData('dana','erin')));
 // Before the block everything between the two is open.
 await assertSucceeds(say('dana','hello'));
 await assertSucceeds(say('erin','rude words'));
 await assertSucceeds(setDoc(doc(erin,'follows/erin_dana'),followData('erin','dana')));
 const batch=writeBatch(dana);
 batch.set(doc(dana,'blocks/dana_erin'),blockData('dana','erin'));
 batch.delete(doc(dana,'follows/erin_dana'));
 batch.delete(doc(dana,'closeFriends/dana_erin'));
 await assertSucceeds(batch.commit());
 const list=(db,field,uid)=>getDocs(query(collection(db,'blocks'),where(field,'==',uid),limit(200)));
 assert.equal((await assertSucceeds(list(dana,'ownerId','dana'))).size,1);
 assert.equal((await assertSucceeds(list(erin,'blockedId','erin'))).size,1);
 await assertFails(list(fred,'ownerId','dana'));
 await assertFails(getDocs(query(collection(fred,'blocks'),limit(10))));
 await assertFails(deleteDoc(doc(erin,'blocks/dana_erin')));
});
test('a blocked member cannot reach the other one, whatever their app does',async()=>{
 const dana=asMember('dana'),erin=asMember('erin'),fred=asMember('fred');
 // Close Friends would open the story again if only the list were checked.
 await admin(db=>setDoc(doc(db,'closeFriends/dana_erin'),{ownerId:'dana',friendId:'erin',createdAt:new Date()}));
 const reach=(db,uid)=>[
  ()=>setDoc(doc(db,'follows/'+uid+'_dana'),followData(uid,'dana')),
  ()=>setDoc(doc(db,'posts/dana-photo/likes/'+uid),{createdAt:serverTimestamp()}),
  ()=>setDoc(doc(db,'reels/dana-short/votes/'+uid),{option:'A',createdAt:serverTimestamp()}),
  ()=>setDoc(doc(db,'reposts/'+uid+'_posts_dana-photo'),{userId:uid,username:uid,kind:'posts',contentId:'dana-photo',createdAt:serverTimestamp()}),
  ()=>share(doc(db,'posts/dana-photo/comments/by-'+uid),{userId:uid,username:uid,text:'hey',createdAt:serverTimestamp()}),
  ()=>getDoc(doc(db,'stories/dana')),
  ()=>getDoc(doc(db,'stories/dana/items/'+storyId)),
  ()=>getDocs(query(collection(db,'stories/dana/items'),where('createdAt','>',new Date(Date.now()-864e5+6e4)),orderBy('createdAt'),limit(50))),
  ()=>setDoc(doc(db,'stories/dana/items/'+storyId+'/views/'+uid),{liked:false,createdAt:serverTimestamp()}),
  ()=>getDocs(query(collection(db,'highlights/dana/sets'),limit(30)))];
 for(const attempt of reach(erin,'erin'))await assertFails(attempt());
 for(const attempt of reach(fred,'fred'))await assertSucceeds(attempt());
 for(const kind of ['closeStories/dana','closeStories/dana/items/'+storyId])await assertFails(getDoc(doc(erin,kind)));
 // Chats and follows end both ways, and the old messages stay readable.
 for(const uid of ['dana','erin'])await assertFails(say(uid,'again'));
 await assertFails(setDoc(doc(erin,'chats/dana_erin'),{...talk,updatedAt:serverTimestamp()},{merge:true}));
 await assertFails(setDoc(doc(dana,'follows/dana_erin'),followData('dana','erin')));
 await assertSucceeds(getDocs(query(collection(erin,'chats/dana_erin/messages'),limit(10))));
 // The one who blocked keeps full use of their own things.
 await assertSucceeds(getDoc(doc(dana,'stories/dana')));
 await assertSucceeds(setDoc(doc(dana,'posts/dana-photo/likes/dana'),{createdAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(doc(dana,'blocks/dana_erin')));
 await assertSucceeds(say('erin','sorry'));
 await assertSucceeds(setDoc(doc(erin,'follows/erin_dana'),followData('erin','dana')));
});
const reportId=(uid,path)=>uid+'~'+path.replaceAll('/','~');
const report=(uid,path,ownerId,extra={})=>share(doc(asMember(uid),'reports',reportId(uid,path)),{reporterId:uid,ownerId,path,reason:'abuse',note:'',createdAt:serverTimestamp(),...extra},undefined,uid);
test('reports: real content, real owner, exact words, one per member, private to moderators',async()=>{
 const erinSaid=(await admin(async db=>{people.found=(await getDocs(query(collection(db,'chats/dana_erin/messages'),where('text','==','rude words')))).docs[0].id;}),people.found);
 delete people.found;
 const message='chats/dana_erin/messages/'+erinSaid;
 for(const path of ['users/erin','posts/erin-photo','reels/erin-short','posts/erin-photo/comments/first','stories/erin/items/'+storyId])
  await assertSucceeds(report('dana',path,'erin'));
 await assertSucceeds(report('dana',message,'erin',{text:'rude words',note:'please check'}));
 // A story for Close Friends can be reported only by someone who can open it.
 await assertFails(report('dana','closeStories/erin/items/'+storyId,'erin'));
 await assertSucceeds(report('erin','closeStories/dana/items/'+storyId,'dana'));
 await assertFails(report('dana','posts/erin-photo','erin'));
 await assertFails(report('fred','posts/erin-photo','dana'));
 await assertFails(report('fred','posts/missing','erin'));
 await assertFails(report('fred','users/missing','missing'));
 await assertFails(report('fred','limits/erin','erin'));
 await assertFails(report('fred',message,'erin',{text:'rude words'}));
 await assertFails(report('erin','posts/erin-photo','erin'));
 await assertFails(report('fred','posts/erin-photo','erin',{reason:'boring'}));
 await assertFails(report('fred','posts/erin-photo','erin',{text:'made up'}));
 await assertFails(report('fred','posts/erin-photo','erin',{note:'x'.repeat(501)}));
 await assertFails(report('fred','posts/erin-photo','erin',{reporterId:'dana'}));
 const second='chats/dana_erin/messages/second';
 await admin(db=>setDoc(doc(db,second),{senderId:'erin',text:'fine',createdAt:new Date()}));
 await assertFails(report('dana',second,'erin',{text:'something worse'}));
 await assertFails(report('dana',second,'erin'));
 const list=(db)=>getDocs(query(collection(db,'reports'),orderBy('createdAt','desc'),limit(100)));
 assert.equal((await assertSucceeds(list(asMember('mod')))).size,7);
 for(const uid of ['dana','erin','fred'])await assertFails(list(asMember(uid)));
 await assertSucceeds(getDoc(doc(asMember('dana'),'reports',reportId('dana','users/erin'))));
 await assertFails(getDoc(doc(asMember('erin'),'reports',reportId('dana','users/erin'))));
 await assertFails(deleteDoc(doc(asMember('dana'),'reports',reportId('dana','users/erin'))));
 await assertSucceeds(deleteDoc(doc(asMember('mod'),'reports',reportId('dana','users/erin'))));
});
test('moderators remove reported content but cannot become one, read chats or edit',async()=>{
 const mod=asMember('mod'),fred=asMember('fred');
 await assertFails(setDoc(doc(fred,'moderators/fred'),{username:'fred'}));
 await assertFails(setDoc(doc(mod,'moderators/fred'),{username:'fred'}));
 await assertFails(getDoc(doc(fred,'moderators/mod')));
 await assertSucceeds(getDoc(doc(mod,'moderators/mod')));
 await assertFails(getDoc(doc(mod,'chats/dana_erin')));
 await assertFails(getDocs(query(collection(mod,'chats/dana_erin/messages'),limit(5))));
 await assertFails(getDoc(doc(mod,'users/erin')));
 await assertFails(updateDoc(doc(mod,'posts/erin-photo'),{caption:'edited'}));
 const close=doc(mod,'closeStories/dana/items/'+storyId);
 await assertSucceeds(getDoc(close));
 await assertFails(getDoc(doc(mod,'closeStories/dana')));
 await assertFails(getDocs(query(collection(mod,'closeStories/dana/items'),limit(5))));
 await assertFails(deleteDoc(doc(mod,'closeStories/dana')));
 await assertFails(deleteDoc(doc(fred,'posts/erin-photo/comments/first')));
 await assertFails(deleteDoc(doc(fred,'reels/erin-short')));
 await assertSucceeds(deleteDoc(doc(mod,'posts/erin-photo/comments/first')));
 await assertSucceeds(deleteDoc(doc(mod,'posts/erin-photo')));
 await assertSucceeds(deleteDoc(doc(mod,'reels/erin-short')));
 const batch=writeBatch(mod);
 batch.delete(close);batch.delete(doc(mod,'closeStories/dana'));
 for(const part of ['music','video0','video7'])batch.delete(doc(close,'media',part));
 await assertSucceeds(batch.commit());
});
test('premium: only moderators give it, members see it, and it opens the longer bio until it ends',async()=>{
 const [mod,ivy,fred]=['mod','ivy','fred'].map(asMember),at=(db,path='premium/ivy')=>doc(db,path),days=n=>new Date(Date.now()+n*86400000);
 await assertSucceeds(signup(ivy,'ivy','ivy'));
 const give=(uid,until=days(30),more)=>({until,by:uid,updatedAt:serverTimestamp(),...more});
 const bio=n=>setDoc(doc(ivy,'profiles/ivy'),{name:'Ivy',bio:'a'.repeat(n),website:'',updatedAt:serverTimestamp()});
 await assertFails(setDoc(at(ivy),give('ivy')));
 await assertFails(setDoc(at(ivy),give('mod')));
 await assertSucceeds(bio(150));await assertFails(bio(151));
 for(const bad of [give('fred'),give('mod',days(-1)),give('mod',days(1600)),give('mod',days(30),{plusUntil:days(31)}),give('mod','x'),give('mod',days(3),{extra:1})])await assertFails(setDoc(at(mod),bad));
 await assertFails(setDoc(at(mod,'premium/nobody'),give('mod')));
 await assertSucceeds(setDoc(at(mod),give('mod')));
 await assertSucceeds(bio(300));await assertFails(bio(301));
 const look=(more)=>setDoc(at(ivy,'premiumLooks/ivy'),{theme:'gold',pins:['a1','b2','c3'],updatedAt:serverTimestamp(),...more});
 await assertFails(look());
 await assertSucceeds(setDoc(at(mod),give('mod',days(40),{plusUntil:days(35)})));
 await assertSucceeds(bio(500));await assertFails(bio(501));
 await assertSucceeds(look());await assertSucceeds(look({pins:[]}));
 for(const bad of [{theme:'x'},{pins:['a','b','c','d']},{pins:['a/b']},{pins:'a'},{extra:1}])await assertFails(look(bad));
 await assertSucceeds(getDoc(at(fred,'premiumLooks/ivy')));await assertFails(setDoc(at(fred,'premiumLooks/ivy'),{theme:'',pins:[],updatedAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(at(ivy,'premiumLooks/ivy')));
 await assertFails(updateDoc(at(ivy),{until:days(90)}));await assertFails(deleteDoc(at(ivy)));
 await assertSucceeds(getDoc(at(fred)));await assertFails(getDoc(at(anon)));
 await assertSucceeds(getDocs(query(collection(fred,'premium'),where('until','>',new Date()),limit(300))));
 await assertFails(getDocs(collection(fred,'premium')));
 await admin(db=>setDoc(at(db),{until:days(-1),by:'mod',updatedAt:new Date()}));
 await assertFails(bio(300));await assertSucceeds(bio(150));
 await assertSucceeds(updateDoc(profile(ivy,'ivy'),{leavingAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(at(ivy)));
});
test('invites: only a new account can be invited, counts one day at a time, and only a moderator rewards it',async()=>{
 const [mod,host,guest,late]=['mod','host','guest','late'].map(asMember),at=(db,uid='guest')=>doc(db,'invites/'+uid);
 const today=Math.floor((Date.now()+19800000)/86400000);
 const invite=(more)=>({by:'host',status:'new',days:0,last:0,createdAt:serverTimestamp(),...more});
 const join=(db,uid,more)=>{const batch=writeBatch(db);batch.set(username(db,uid),{uid,username:uid});batch.set(profile(db,uid),{uid,username:uid,email:uid+'@example.test',displayName:uid,createdAt:serverTimestamp()});batch.set(at(db,uid),invite(more));return batch.commit();};
 await assertSucceeds(getDoc(doc(guest,'release/invites')));
 await assertFails(join(guest,'guest'));
 await assertSucceeds(signup(host,'host','host'));await assertSucceeds(signup(late,'late','late'));
 await assertFails(setDoc(at(late,'late'),invite()));
 await assertFails(setDoc(at(guest),invite()));
 for(const bad of [{by:'guest'},{by:'nobody'},{days:3},{last:1},{status:'paid'},{extra:1}])await assertFails(join(guest,'guest',bad));
 // At signup the email is not verified yet.
 await assertSucceeds(join(env.authenticatedContext('guest',{email_verified:false}).firestore(),'guest'));
 await assertFails(updateDoc(at(env.authenticatedContext('guest',{email_verified:false}).firestore()),{days:1,last:today}));
 for(const bad of [{days:2,last:today},{days:1,last:today+1},{days:1,last:today-1},{days:1},{days:1,last:today,status:'paid'},{by:'late'}])await assertFails(updateDoc(at(guest),bad));
 await assertFails(updateDoc(at(host),{days:1,last:today}));
 await assertFails(updateDoc(at(mod),{status:'paid'}));
 await assertSucceeds(updateDoc(at(guest),{days:1,last:today}));
 await assertFails(updateDoc(at(guest),{days:2,last:today}));
 await admin(db=>updateDoc(at(db),{days:2,last:today-1}));
 await assertSucceeds(updateDoc(at(guest),{days:3,last:today}));
 await admin(db=>updateDoc(at(db),{last:today-1}));
 await assertFails(updateDoc(at(guest),{days:4,last:today}));
 await assertSucceeds(getDoc(at(guest)));await assertSucceeds(getDoc(at(host)));await assertFails(getDoc(at(late)));
 const mine=(db,by)=>getDocs(query(collection(db,'invites'),where('by','==',by),limit(100)));
 assert.equal((await assertSucceeds(mine(host,'host'))).size,1);await assertFails(mine(late,'host'));
 const ready=db=>getDocs(query(collection(db,'invites'),where('status','==','new'),where('days','==',3),limit(100)));
 assert.equal((await assertSucceeds(ready(mod))).size,1);await assertFails(ready(host));
 for(const db of [host,guest])await assertFails(updateDoc(at(db),{status:'paid'}));
 await assertSucceeds(updateDoc(at(mod),{status:'paid'}));
 await assertFails(updateDoc(at(mod),{status:'new'}));await assertFails(updateDoc(at(mod),{status:'refused'}));
 for(const db of [host,guest])await assertFails(deleteDoc(at(db)));
 await assertSucceeds(updateDoc(profile(host,'host'),{leavingAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(at(host)));
});
test('premium payments: the number is private, gives nothing by itself and counts once',async()=>{
 const [mod,fred,erin]=['mod','fred','erin'].map(asMember),ref='123456789012';
 const sent=(more)=>({ref,status:'new',plan:'month',price:99,createdAt:serverTimestamp(),...more}),mine=db=>doc(db,'premiumRequests/fred');
 const upi=db=>doc(db,'premiumInfo/upi'),info={upi:'some.one@bank',name:'Some One',month:99,year:0,plus:1999,updatedAt:serverTimestamp()};
 await assertFails(setDoc(upi(fred),info));for(const bad of ['no id','12345','70000000001'])await assertFails(setDoc(upi(mod),{...info,upi:bad}));
 await assertSucceeds(setDoc(upi(mod),{...info,upi:'7000000000'}));
 await assertSucceeds(setDoc(upi(mod),info));await assertSucceeds(getDoc(upi(fred)));await assertFails(getDoc(upi(anon)));
 await assertFails(deleteDoc(upi(fred)));
 for(const bad of [{ref:'123'},{ref:'12345678901a'},{status:'ok'},{price:1},{plan:'week'},{plan:'year',price:0},{createdAt:new Date(0)},{extra:1}])await assertFails(setDoc(mine(fred),sent(bad)));
 await assertFails(setDoc(mine(erin),sent()));
 await assertSucceeds(setDoc(mine(fred),sent()));
 await assertSucceeds(getDoc(mine(fred)));await assertFails(getDoc(mine(erin)));
 const open=db=>getDocs(query(collection(db,'premiumRequests'),where('status','==','new'),limit(100)));
 await assertSucceeds(open(mod));await assertFails(open(fred));
 await assertFails(updateDoc(mine(mod),{ref:'999999999999'}));await assertSucceeds(updateDoc(mine(mod),{status:'refused'}));
 await assertFails(updateDoc(mine(fred),{status:'new'}));await assertSucceeds(setDoc(mine(fred),sent()));
 const paid=db=>doc(db,'premiumPaid/'+ref),used=by=>({uid:'fred',by,createdAt:serverTimestamp()});
 await assertFails(setDoc(paid(fred),used('fred')));
 await assertSucceeds(setDoc(paid(mod),used('mod')));
 await assertFails(setDoc(paid(mod),used('mod')));await assertFails(deleteDoc(paid(mod)));
 await assertFails(getDoc(paid(fred)));await assertSucceeds(deleteDoc(mine(fred)));
});
test('support: only Premium members ask, only moderators answer, nobody else reads',async()=>{
 const [mod,erin,fred]=['mod','erin','fred'].map(asMember),at=db=>doc(db,'supportTickets/erin');
 const ask=more=>({topic:'problem',text:'Help',status:'open',createdAt:serverTimestamp(),...more});
 await assertFails(setDoc(at(erin),ask()));
 await admin(db=>setDoc(doc(db,'premium/erin'),{until:new Date(Date.now()+864e5),by:'mod',updatedAt:new Date()}));
 for(const bad of [{text:''},{text:'a'.repeat(1001)},{topic:'x'},{status:'answered'},{reply:'me'}])await assertFails(setDoc(at(erin),ask(bad)));
 await assertSucceeds(setDoc(at(erin),ask()));await assertFails(setDoc(doc(fred,'supportTickets/erin'),ask()));
 await assertFails(getDoc(at(fred)));await assertSucceeds(getDoc(at(mod)));
 const open=db=>getDocs(query(collection(db,'supportTickets'),where('status','==','open'),limit(100)));
 await assertSucceeds(open(mod));await assertFails(open(erin));
 const answer={status:'answered',reply:'Done',repliedAt:serverTimestamp()};
 await assertFails(updateDoc(at(erin),answer));await assertFails(updateDoc(at(mod),{...answer,text:'changed'}));
 await assertSucceeds(updateDoc(at(mod),answer));await assertSucceeds(setDoc(at(erin),ask()));await assertSucceeds(deleteDoc(at(erin)));
});
test('profile visits: one count a day, totals for the owner, names only of those who give them',async()=>{
 const [erin,fred,dana]=['erin','fred','dana'].map(asMember),day=Math.floor((Date.now()+19800000)/86400000);
 const root='profileVisits/erin',seen=(db,uid,d=day)=>doc(db,root+'/seen/'+uid+'_'+d),total=(db,d=day)=>doc(db,root+'/days/'+d);
 const visit=(db,uid,count=increment(1),d=day)=>{const batch=writeBatch(db);batch.set(seen(db,uid,d),{createdAt:serverTimestamp()});batch.set(total(db,d),{day:d,count},{merge:true});return batch.commit()};
 await admin(db=>setDoc(doc(db,'premium/erin'),{until:new Date(Date.now()+864e5),by:'mod',updatedAt:new Date()}));
 await assertFails(visit(fred,'fred'));
 await admin(db=>setDoc(doc(db,'premium/erin'),{until:new Date(Date.now()+864e5),plusUntil:new Date(Date.now()+864e5),by:'mod',updatedAt:new Date()}));
 await assertFails(setDoc(total(fred),{day,count:1}));await assertFails(visit(fred,'dana'));await assertFails(visit(erin,'erin'));
 await assertFails(visit(fred,'fred',5));await assertFails(visit(fred,'fred',increment(1),day-1));
 await assertSucceeds(visit(fred,'fred'));await assertFails(visit(fred,'fred'));
 const days=db=>getDocs(query(collection(db,root+'/days'),where('day','>',day-30),limit(31)));
 assert.equal((await assertSucceeds(days(erin))).docs[0].data().count,1);await assertFails(days(fred));
 // Who was counted stays closed, also for the owner.
 await assertSucceeds(getDoc(seen(fred,'fred')));await assertFails(getDoc(seen(erin,'fred')));await assertFails(getDocs(query(collection(erin,root+'/seen'),limit(5))));
 const named=(db,uid='fred')=>doc(db,root+'/named/'+uid),names=(db,since)=>getDocs(query(collection(db,root+'/named'),where('at','>',new Date(Date.now()-since)),orderBy('at','desc'),limit(50)));
 await assertFails(setDoc(named(erin),{at:serverTimestamp()}));await assertSucceeds(setDoc(named(fred),{at:serverTimestamp()}));
 assert.equal((await assertSucceeds(names(erin,6*864e5))).size,1);await assertFails(names(erin,8*864e5));await assertFails(names(fred,6*864e5));
 await assertSucceeds(deleteDoc(named(fred)));
});
test('leaving: wider deletes only after leavingAt, which cannot be forged, moved or taken back',async()=>{
 const [gina,hari]=['gina','hari'].map(asMember);
 await assertSucceeds(signup(gina,'gina','gina'));await assertSucceeds(signup(hari,'hari','hari'));
 const pair='chats/gina_hari';
 await admin(async db=>{
  await setDoc(doc(db,pair),{members:['gina','hari'],usernames:{gina:'gina',hari:'hari'},lastMessage:'bye',lastSenderId:'gina',lastMessageAt:new Date(),updatedAt:new Date()});
  await setDoc(doc(db,pair+'/messages/mine'),{senderId:'gina',text:'bye',createdAt:new Date()});
  await setDoc(doc(db,pair+'/messages/theirs'),{senderId:'hari',text:'hi',createdAt:new Date()});
  await setDoc(doc(db,'follows/hari_gina'),{followerId:'hari',followingId:'gina',createdAt:new Date()});
  await setDoc(doc(db,'closeFriends/hari_gina'),{ownerId:'hari',friendId:'gina',createdAt:new Date()});
  await setDoc(doc(db,'reels/hari-short'),reel('hari',{createdAt:new Date()}));
  for(const uid of ['gina','hari'])for(const name of ['votes','views'])await setDoc(doc(db,'reels/hari-short',name,uid),{createdAt:new Date()});
  await setDoc(doc(db,'limits/gina'),{posts:{count:1}});
 });
 const own=['closeFriends/hari_gina','reels/hari-short/votes/gina','reels/hari-short/views/gina'];
 const leave={'usernames.gina':'Deleted account',lastMessage:''};
 for(const path of [...own,'limits/gina','usernames/gina',pair])await assertFails(deleteDoc(doc(gina,path)));
 await assertFails(updateDoc(doc(gina,pair),leave));
 await assertFails(updateDoc(profile(gina,'gina'),{leavingAt:new Date(0)}));
 await assertFails(updateDoc(profile(hari,'gina'),{leavingAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(profile(gina,'gina'),{leavingAt:serverTimestamp()}));
 await assertFails(updateDoc(profile(gina,'gina'),{leavingAt:deleteField()}));
 await assertFails(updateDoc(profile(gina,'gina'),{leavingAt:serverTimestamp()}));
 // Leaving opens nothing that belongs to someone else.
 for(const path of [pair,pair+'/messages/theirs','reels/hari-short','reels/hari-short/votes/hari','reels/hari-short/views/hari','usernames/gina','limits/gina','usernames/hari'])await assertFails(deleteDoc(doc(gina,path)));
 await assertFails(updateDoc(doc(gina,pair),{'usernames.hari':'Deleted account'}));
 await assertFails(updateDoc(doc(gina,pair),{'usernames.gina':'gina2'}));
 await assertFails(updateDoc(doc(gina,pair),{...leave,lastMessage:'made up'}));
 await assertFails(updateDoc(doc(gina,pair),{...leave,lastSenderId:'hari'}));
 for(const path of own)await assertSucceeds(deleteDoc(doc(gina,path)));
 await assertSucceeds(updateDoc(doc(gina,pair),leave));
 // The profile goes only together with its public name: without it nobody could block or report the member.
 await assertFails(deleteDoc(profile(gina,'gina')));
 const batch=writeBatch(gina);
 for(const path of ['usernames/gina','limits/gina','users/gina'])batch.delete(doc(gina,path));
 await assertSucceeds(batch.commit());
 // The last one to leave can remove the chat.
 await assertFails(deleteDoc(doc(hari,pair)));
 await assertSucceeds(updateDoc(profile(hari,'hari'),{leavingAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(doc(hari,pair)));
 await assertSucceeds(getDoc(doc(hari,'release/v35')));
 await assertFails(getDoc(doc(hari,'release/v36')));
 await assertFails(setDoc(doc(hari,'release/v35'),{on:true}));
});
test('a member changes their username only together with the public name',async()=>{
 const ivan=env.authenticatedContext('ivan',{email_verified:true}).firestore(),judy=env.authenticatedContext('judy',{email_verified:true}).firestore();
 await assertSucceeds(signup(ivan,'ivan','ivan'));await assertSucceeds(signup(judy,'judy','judy'));
 const change=(db,uid,old,name,{keep,claim=true,extra={}}={})=>{const batch=writeBatch(db);if(claim)batch.set(username(db,name),{uid,username:name});if(old&&!keep)batch.delete(username(db,old));batch.update(profile(db,uid),{username:name,...extra});return batch.commit();};
 await assertFails(change(ivan,'ivan','ivan','ivan_2',{keep:true}));
 await assertFails(change(ivan,'ivan','ivan','ivan_2',{claim:false}));
 await assertFails(change(ivan,'ivan','ivan','judy'));
 await assertFails(change(ivan,'ivan','ivan','judy',{claim:false}));
 await assertFails(change(ivan,'ivan','ivan','Ivan 2'));
 await assertFails(change(ivan,'ivan','ivan','ivan_2',{extra:{uid:'judy'}}));
 await assertFails(change(judy,'ivan','ivan','ivan_2'));
 await assertFails(deleteDoc(username(ivan,'ivan')));
 await assertFails(updateDoc(profile(ivan,'ivan'),{username:deleteField()}));
 await assertFails(change(env.authenticatedContext('ivan',{email_verified:false}).firestore(),'ivan','ivan','ivan_2'));
 await assertSucceeds(change(ivan,'ivan','ivan','ivan_2',{extra:{usernameAt:1,pastUsernames:[{name:'ivan',from:0,until:1}]}}));
 // The old name is free now, and new comments and posts need the new one.
 await assertSucceeds(change(judy,'judy','judy','ivan'));
 await assertFails(share(doc(ivan,'posts','named'),photoPost('ivan')));
 await assertSucceeds(share(doc(ivan,'posts','named'),photoPost('ivan',{username:'ivan_2'})));
 // A member without a username can choose one.
 const kim=env.authenticatedContext('kim',{email_verified:true}).firestore();
 await assertSucceeds(setDoc(profile(kim,'kim'),{uid:'kim',displayName:'Kim'}));
 await assertSucceeds(change(kim,'kim','','kim'));
 await assertSucceeds(getDoc(doc(kim,'release/v57')));
 await assertSucceeds(updateDoc(profile(kim,'kim'),{leavingAt:serverTimestamp()}));
 await assertFails(change(kim,'kim','kim','kim_2'));
});

test('promotions: the owner asks, only a moderator starts and stops, and the post stays as it was',async()=>{
 const nora=asMember('nora'),omar=asMember('omar'),mod=asMember('promomod');
 await signup(nora,'nora','nora');await signup(omar,'omar','omar');
 await admin(async db=>{
  await setDoc(doc(db,'moderators/promomod'),{username:'promomod'});
  for(const id of ['one','two'])await setDoc(doc(db,'posts/nora-'+id),{...photoPost('nora'),createdAt:new Date()});
  await setDoc(doc(db,'reels/nora-short'),{...reel('nora'),createdAt:new Date()});
 });
 const ask=(extra={})=>({ownerId:'nora',kind:'posts',contentId:'nora-one',type:'promoted',brand:'',days:3,status:'waiting',createdAt:serverTimestamp(),...extra});
 const at=(db,id='posts_nora-one')=>doc(db,'promotions',id);
 const later=days=>new Date(Date.now()+days*86400000);
 // Nobody starts one alone, asks for a post of somebody else, or hides that it is an ad.
 for(const bad of [{status:'active'},{endsAt:later(3)},{days:365},{days:'3'},{type:'free'},{brand:'Acme'},{type:'sponsored'},{type:'sponsored',brand:'   '},{type:'sponsored',brand:'x'.repeat(41)},{createdAt:later(1)},{kind:'users'},{contentId:'missing'}])
  await assertFails(setDoc(at(nora),ask(bad)));
 await assertFails(setDoc(at(omar),ask({ownerId:'omar'})));
 await assertFails(setDoc(at(omar),ask()));
 await assertFails(setDoc(at(nora,'other'),ask()));
 await assertFails(setDoc(at(env.authenticatedContext('nora',{email_verified:false}).firestore()),ask()));
 await assertSucceeds(getDoc(at(nora)));
 await assertSucceeds(setDoc(at(nora),ask()));
 await assertSucceeds(setDoc(at(nora,'reels_nora-short'),ask({kind:'reels',contentId:'nora-short',type:'sponsored',brand:'Acme Tea',days:14})));
 // While it waits, only the owner and moderators read it, and the caption is fixed.
 const list=(db,...by)=>getDocs(query(collection(db,'promotions'),...by,limit(20)));
 await assertFails(getDoc(at(omar)));await assertSucceeds(getDoc(at(mod)));
 await assertSucceeds(list(nora,where('ownerId','==','nora')));await assertFails(list(omar,where('ownerId','==','nora')));
 await assertSucceeds(list(mod,where('status','==','waiting')));await assertFails(list(omar,where('status','==','waiting')));
 await assertFails(list(omar));
 await assertFails(updateDoc(doc(nora,'posts/nora-one'),{caption:'buy this'}));
 await assertSucceeds(updateDoc(doc(nora,'posts/nora-two'),{caption:'free to change'}));
 const start=(days,extra={})=>({status:'active',startsAt:serverTimestamp(),endsAt:later(days),...extra});
 await assertFails(updateDoc(at(nora),start(3)));
 await assertFails(updateDoc(at(omar),start(3)));
 await assertFails(updateDoc(at(mod),start(4)));
 await assertFails(updateDoc(at(mod),start(-1)));
 await assertFails(updateDoc(at(mod),start(3,{type:'sponsored'})));
 await assertSucceeds(updateDoc(at(mod),start(3)));
 // Everyone sees it now. The owner cannot make it longer.
 await assertSucceeds(getDoc(at(omar)));
 const running=await assertSucceeds(list(omar,where('endsAt','>',new Date()),orderBy('endsAt','desc')));
 assert.deepEqual(running.docs.map(item=>item.id),['posts_nora-one']);
 await assertFails(list(anon,where('endsAt','>',new Date())));
 await assertFails(updateDoc(at(nora),{endsAt:later(30)}));
 await assertFails(updateDoc(at(mod),{endsAt:later(30)}));
 await assertFails(updateDoc(doc(nora,'posts/nora-one'),{caption:'buy this'}));
 await assertFails(updateDoc(at(nora),{status:'stopped',endsAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(at(mod),{status:'stopped',endsAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(nora,'posts/nora-one'),{caption:'free again'}));
 await assertSucceeds(updateDoc(at(mod,'reels_nora-short'),{status:'refused'}));
 await assertFails(updateDoc(at(mod,'reels_nora-short'),start(14)));
 await assertFails(deleteDoc(at(omar)));
 await assertSucceeds(deleteDoc(at(nora)));
 await assertSucceeds(setDoc(at(nora),ask()));
 // A deleted post cannot be started.
 await admin(db=>deleteDoc(doc(db,'posts/nora-one')));
 await assertFails(updateDoc(at(mod),start(3)));
 await assertSucceeds(deleteDoc(at(mod)));
});
test('groups: everyone finds them, only people who joined write, and the total follows the members',async()=>{
 const people=['gita','hugo','ivan','jana'];
 const [gita,hugo,ivan,jana]=people.map(uid=>env.authenticatedContext(uid,{email_verified:true}).firestore());
 const unverified=env.authenticatedContext('kim',{email_verified:false}).firestore();
 const boss=env.authenticatedContext('groupmod',{email_verified:true}).firestore();
 const admin=work=>env.withSecurityRulesDisabled(context=>work(context.firestore()));
 await admin(async db=>{
  for(const uid of people){await setDoc(doc(db,'users',uid),{uid,username:uid});await setDoc(doc(db,'usernames',uid),{uid,username:uid});}
  await setDoc(doc(db,'moderators/groupmod'),{});
 });
 const G='G'.repeat(20),P='P'.repeat(20),Q='Q'.repeat(20);
 const now=serverTimestamp;
 const info=(extra={})=>({ownerId:'gita',name:'Chai lovers',nameKey:'chai lovers',about:'For everyone',topic:'food',language:'en',members:1,createdAt:now(),lastPostAt:now(),...extra});
 const at=(db,id=G)=>doc(db,'groups',id), member=(db,uid,id=G)=>doc(db,'groupMembers',id+'_'+uid);
 const entry=(uid,id=G)=>({groupId:id,uid,createdAt:now()});
 // Writes several documents at once, with the count that addRajanCounted() keeps.
 const commit=async(db,uid,writes,kind,path)=>{
  if(kind)await admin(all=>deleteDoc(doc(all,'limits',uid)));
  const batch=writeBatch(db);
  for(const [how,...rest] of writes)batch[how](...rest);
  if(kind)batch.set(doc(db,'limits',uid),{[kind]:{start:now(),count:1,last:path}},{merge:true});
  return batch.commit();
 };
 const create=(db,uid,extra,id=G)=>commit(db,uid,[['set',at(db,id),info({ownerId:uid,...extra})],['set',member(db,uid,id),entry(uid,id)]],'groups','groups/'+id);
 const join=(db,uid,extra={})=>commit(db,uid,[['set',member(db,uid),entry(uid)],['update',at(db),{members:increment(1),changed:uid,...extra}]]);
 const leave=(db,uid,extra={})=>commit(db,uid,[['delete',member(db,uid)],['update',at(db),{members:increment(-1),changed:uid,...extra}]]);

 for(const wrong of [{name:'ab'},{name:' spaces '},{name:'x'.repeat(41)},{topic:'betting'},{about:'x'.repeat(501)},{members:50},{language:'<b>'},{city:'x'.repeat(61)},{city:5},{ownerId:'hugo'},{extra:1}])await assertFails(create(gita,'gita',wrong));
 await assertFails(setDoc(at(gita),info()));
 await assertFails(create(unverified,'kim'));
 await assertSucceeds(create(gita,'gita',{city:'Jaipur',cityKey:'jaipur'}));
 await assertSucceeds(getDocs(query(collection(hugo,'groups'),where('cityKey','==','jaipur'),limit(100))));
 await assertFails(getDoc(at(anon)));
 await assertSucceeds(getDocs(query(collection(hugo,'groups'),orderBy('members','desc'),limit(50))));
 await assertSucceeds(getDocs(query(collection(hugo,'groups'),where('topic','==','food'),where('language','==','en'),limit(100))));
 await assertFails(getDocs(collection(hugo,'groups')));

 // Joining and leaving: only oneself, and always together with the total.
 await assertFails(setDoc(member(hugo,'hugo'),entry('hugo')));
 await assertFails(updateDoc(at(hugo),{members:increment(1),changed:'hugo'}));
 await assertFails(join(hugo,'ivan'));
 await assertFails(join(hugo,'hugo',{members:increment(5)}));
 await assertFails(join(hugo,'hugo',{ownerId:'hugo'}));
 await assertSucceeds(join(hugo,'hugo'));
 await assertFails(join(hugo,'hugo'));
 await assertSucceeds(join(ivan,'ivan'));
 assert.equal((await getDoc(at(gita))).data().members,3);
 await assertSucceeds(getDocs(query(collection(jana,'groupMembers'),where('groupId','==',G),limit(100))));
 await assertFails(leave(ivan,'hugo'));
 await assertFails(leave(gita,'gita'));

 // Posts, with and without a photo.
 const post=(db,uid,id=P,extra={})=>[['set',doc(db,'groups',G,'posts',id),{userId:uid,username:uid,text:'Namaste',createdAt:now(),...extra}],['update',at(db),{lastPostAt:now()}]];
 const send=(db,uid,id,extra)=>commit(db,uid,post(db,uid,id,extra),'groupPosts','groups/'+G+'/posts/'+id);
 const photo=(db,uid,id,extra={})=>['set',doc(db,'groups',G,'photos',id),{userId:uid,mediaType:'image/jpeg',mediaData:jpeg+'/9j/2Q==',...extra}];
 await assertFails(send(jana,'jana',P));
 await assertFails(commit(hugo,'hugo',post(hugo,'hugo')));
 for(const wrong of [{text:''},{text:'x'.repeat(2001)},{userId:'gita'},{username:'gita'},{ratio:1},{extra:1}])await assertFails(send(hugo,'hugo',P,wrong));
 await assertSucceeds(send(hugo,'hugo',P));
 await assertFails(commit(hugo,'hugo',[photo(hugo,'hugo',P)]));
 await assertFails(commit(hugo,'hugo',[...post(hugo,'hugo',Q,{text:'',ratio:.75}),photo(hugo,'hugo',Q,{mediaType:'image/png'})],'groupPosts','groups/'+G+'/posts/'+Q));
 await assertSucceeds(commit(hugo,'hugo',[...post(hugo,'hugo',Q,{text:'',ratio:.75}),photo(hugo,'hugo',Q)],'groupPosts','groups/'+G+'/posts/'+Q));
 await assertFails(updateDoc(doc(hugo,'groups',G,'posts',P),{text:'changed'}));
 await assertSucceeds(getDocs(query(collection(jana,'groups',G,'posts'),orderBy('createdAt','desc'),limit(20))));
 await assertSucceeds(getDoc(doc(jana,'groups',G,'photos',Q)));
 await assertFails(getDoc(doc(anon,'groups',G,'photos',Q)));
 await assertFails(deleteDoc(doc(ivan,'groups',G,'posts',P)));

 // Answers and hearts.
 const reply=(db,uid,id,extra={})=>commit(db,uid,[['set',doc(db,'groups',G,'replies',id),{postId:P,userId:uid,username:uid,text:'Hi',createdAt:now(),...extra}]],'groupReplies','groups/'+G+'/replies/'+id);
 const heart=(db,uid,extra={})=>setDoc(doc(db,'groups',G,'hearts',P+'_'+uid),{postId:P,uid,createdAt:now(),...extra});
 await assertFails(reply(jana,'jana','r1'));
 await assertFails(reply(ivan,'ivan','r1',{postId:'N'.repeat(20)}));
 await assertFails(reply(ivan,'ivan','r1',{text:'x'.repeat(501)}));
 await assertSucceeds(reply(ivan,'ivan','r1'));
 await assertSucceeds(reply(gita,'gita','r2'));
 await assertFails(heart(jana,'jana'));
 await assertFails(heart(ivan,'ivan',{uid:'gita'}));
 await assertSucceeds(heart(ivan,'ivan'));
 await assertSucceeds(getDocs(query(collection(jana,'groups',G,'replies'),where('postId','==',P),limit(100))));
 await assertFails(deleteDoc(doc(ivan,'groups',G,'replies','r2')));
 await assertSucceeds(deleteDoc(doc(hugo,'groups',G,'replies','r2')));
 // Someone who was blocked can no longer answer the one who blocked them.
 await admin(db=>setDoc(doc(db,'blocks/hugo_ivan'),{ownerId:'hugo',blockedId:'ivan'}));
 await assertFails(reply(ivan,'ivan','r3'));
 await assertSucceeds(deleteDoc(doc(ivan,'groups',G,'hearts',P+'_ivan')));
 await assertFails(heart(ivan,'ivan'));

 // The live chat: only for people in the group. What is older than a day can be cleared away by any of them.
 const say=(db,uid,id,extra={})=>commit(db,uid,[['set',doc(db,'groups',G,'live',id),{userId:uid,username:uid,text:'Live!',createdAt:now(),...extra}]],'groupLive','groups/'+G+'/live/'+id);
 const live=db=>getDocs(query(collection(db,'groups',G,'live'),orderBy('createdAt','desc'),limit(50)));
 await assertFails(say(jana,'jana','m1'));
 for(const wrong of [{text:''},{text:'x'.repeat(501)},{username:'gita'},{userId:'gita'}])await assertFails(say(hugo,'hugo','m1',wrong));
 await assertSucceeds(say(hugo,'hugo','m1'));
 await assertSucceeds(live(ivan));
 await assertFails(live(jana));
 await assertSucceeds(getDocs(query(collection(jana,'groups',G,'live'),where('userId','==','jana'),limit(100))));
 await assertFails(deleteDoc(doc(ivan,'groups',G,'live','m1')));
 await admin(db=>setDoc(doc(db,'groups',G,'live','old'),{userId:'hugo',username:'hugo',text:'Yesterday',createdAt:new Date(Date.now()-25*36e5)}));
 await assertFails(deleteDoc(doc(jana,'groups',G,'live','old')));
 await assertSucceeds(deleteDoc(doc(ivan,'groups',G,'live','old')));
 const here=(db,uid,at=now())=>setDoc(doc(db,'groups',G,'here',uid),{at});
 await assertFails(here(jana,'jana'));
 await assertFails(here(hugo,'ivan'));
 await assertFails(here(hugo,'hugo',new Date(Date.now()+36e5)));
 await assertSucceeds(here(hugo,'hugo'));
 await assertSucceeds(getDocs(query(collection(ivan,'groups',G,'here'),where('at','>',new Date(0)),limit(100))));
 await assertSucceeds(deleteDoc(doc(hugo,'groups',G,'here','hugo')));

 // Reports name the group, a post or an answer, and its real author.
 const report=(db,uid,path,ownerId)=>commit(db,uid,[['set',doc(db,'reports',uid+'~'+path.replaceAll('/','~')),{reporterId:uid,ownerId,path,reason:'spam',note:'',createdAt:now()}]],'reports','reports/'+uid+'~'+path.replaceAll('/','~'));
 await assertFails(report(jana,'jana','groups/'+G,'hugo'));
 await assertSucceeds(report(jana,'jana','groups/'+G,'gita'));
 await assertFails(report(jana,'jana','groups/'+G+'/posts/'+P,'gita'));
 await assertSucceeds(report(jana,'jana','groups/'+G+'/posts/'+P,'hugo'));
 await assertSucceeds(report(jana,'jana','groups/'+G+'/replies/r1','ivan'));
 await assertFails(report(jana,'jana','groups/'+G+'/photos/'+Q,'hugo'));
 const liveReport=(text)=>commit(ivan,'ivan',[['set',doc(ivan,'reports','ivan~groups~'+G+'~live~m1'),{reporterId:'ivan',ownerId:'hugo',path:'groups/'+G+'/live/m1',reason:'abuse',note:'',createdAt:now(),...(text&&{text})}]],'reports','reports/ivan~groups~'+G+'~live~m1');
 await assertFails(liveReport());
 await assertFails(liveReport('Made up'));
 await assertSucceeds(liveReport('Live!'));

 // The owner edits, removes people and hands the group over.
 await assertFails(updateDoc(at(hugo),{about:'mine now'}));
 await assertSucceeds(updateDoc(at(gita),{about:'New text',topic:'other'}));
 await assertFails(updateDoc(at(gita),{members:99}));
 const ban=(db,uid)=>commit(db,'x',[['set',doc(db,'groups',G,'bans',uid),{createdAt:now()}],['delete',member(db,uid)],['update',at(db),{members:increment(-1),changed:uid}]]);
 await assertFails(ban(hugo,'ivan'));
 await assertFails(ban(gita,'gita'));
 await assertSucceeds(ban(gita,'ivan'));
 await assertFails(join(ivan,'ivan'));
 await assertSucceeds(getDoc(doc(ivan,'groups',G,'bans','ivan')));
 await assertFails(deleteDoc(doc(ivan,'groups',G,'bans','ivan')));
 await assertFails(getDocs(query(collection(hugo,'groups',G,'bans'),limit(100))));
 await assertSucceeds(getDocs(query(collection(gita,'groups',G,'bans'),limit(100))));
 await assertSucceeds(deleteDoc(doc(gita,'groups',G,'bans','ivan')));
 await assertSucceeds(join(ivan,'ivan'));
 await assertSucceeds(leave(ivan,'ivan'));
 await assertFails(leave(gita,'gita',{ownerId:'jana'}));
 await assertSucceeds(leave(gita,'gita',{ownerId:'hugo'}));
 await assertFails(updateDoc(at(hugo),{changed:deleteField()}));
 await assertSucceeds(updateDoc(at(gita),{changed:deleteField()}));
 assert.equal((await getDoc(at(hugo))).data().ownerId,'hugo');
 // A group is closed to those whom its owner blocked.
 await assertFails(join(ivan,'ivan'));
 await assertSucceeds(join(jana,'jana'));

 // Moderators remove a post or the whole group. What is left of a group can then be cleared away.
 await assertFails(deleteDoc(doc(jana,'groups',G,'photos',Q)));
 await assertSucceeds(deleteDoc(doc(boss,'groups',G,'photos',Q)));
 await assertSucceeds(deleteDoc(doc(boss,'groups',G,'posts',Q)));
 await assertFails(deleteDoc(at(jana)));
 await assertSucceeds(deleteDoc(at(boss)));
 await assertSucceeds(deleteDoc(member(jana,'hugo')));
 await assertSucceeds(deleteDoc(member(jana,'jana')));
 await assertSucceeds(deleteDoc(doc(jana,'groups',G,'posts',P)));
});

test('collabs: the owner of a Short invites, only the invited member accepts, and both can end it',async()=>{
 const pia=asMember('pia'),quin=asMember('quin'),rosa=asMember('rosa');
 for(const [db,uid] of [[pia,'pia'],[quin,'quin'],[rosa,'rosa']])await signup(db,uid,uid);
 const postedAt=new Date('2027-01-01T10:00:00.123Z');
 await admin(async db=>{for(const id of ['pia-one','pia-two','pia-three'])await setDoc(doc(db,'reels',id),{...reel('pia'),createdAt:postedAt});});
 const at=(db,id='pia-one')=>doc(db,'collabs',id);
 const ask=(extra={})=>({reelId:'pia-one',ownerId:'pia',partnerId:'quin',status:'invited',postedAt,createdAt:serverTimestamp(),...extra});
 const answer=(status,extra={})=>({status,answeredAt:serverTimestamp(),...extra});
 for(const bad of [{status:'accepted'},{partnerId:'pia'},{partnerId:'nobody'},{postedAt:new Date()},{createdAt:new Date(0)},{answeredAt:serverTimestamp()},{ownerId:'quin'},{reelId:'pia-two'}])
  await assertFails(setDoc(at(pia),ask(bad)));
 await assertFails(setDoc(at(quin),ask({ownerId:'quin',partnerId:'rosa'})));
 await assertFails(setDoc(at(pia,'missing'),ask({reelId:'missing'})));
 await assertFails(setDoc(at(env.authenticatedContext('pia',{email_verified:false}).firestore()),ask()));
 await assertSucceeds(getDoc(at(rosa)));
 await assertSucceeds(setDoc(at(pia),ask()));
 // While it waits only the two know of it, and nobody but the partner can accept.
 const list=(db,...by)=>getDocs(query(collection(db,'collabs'),...by,limit(50)));
 await assertFails(getDoc(at(rosa)));await assertSucceeds(getDoc(at(quin)));
 await assertSucceeds(list(quin,where('partnerId','==','quin'),where('status','==','invited')));
 await assertFails(list(rosa,where('partnerId','==','quin'),where('status','==','invited')));
 await assertFails(updateDoc(at(pia),answer('accepted')));
 await assertFails(updateDoc(at(rosa),answer('accepted')));
 await assertFails(updateDoc(at(quin),answer('accepted',{ownerId:'rosa'})));
 await assertFails(setDoc(at(pia),ask({partnerId:'rosa'})));
 await assertSucceeds(updateDoc(at(quin),answer('accepted')));
 // Everyone sees it now, by member and by the Shorts on screen.
 assert.equal((await assertSucceeds(list(rosa,where('partnerId','==','quin'),where('status','==','accepted')))).size,1);
 assert.equal((await assertSucceeds(list(rosa,where('status','==','accepted'),where('reelId','in',['pia-one','pia-two'])))).size,1);
 await assertFails(list(rosa));await assertFails(list(anon,where('status','==','accepted')));
 await assertFails(deleteDoc(at(rosa)));await assertFails(deleteDoc(at(quin)));
 // The partner leaves and cannot be asked again for this Short. Another member can.
 await assertSucceeds(updateDoc(at(quin),answer('declined')));
 await assertFails(updateDoc(at(quin),answer('accepted')));
 await assertFails(deleteDoc(at(pia)));
 await assertFails(setDoc(at(pia),ask()));
 await assertSucceeds(setDoc(at(pia),ask({partnerId:'rosa'})));
 await assertSucceeds(updateDoc(at(rosa),answer('accepted')));
 await assertSucceeds(deleteDoc(at(pia)));
 // A block stops invitations and answers.
 await assertSucceeds(setDoc(at(pia,'pia-two'),ask({reelId:'pia-two'})));
 await assertSucceeds(setDoc(doc(quin,'blocks/quin_pia'),{ownerId:'quin',blockedId:'pia',createdAt:serverTimestamp()}));
 await assertFails(updateDoc(at(quin,'pia-two'),answer('accepted')));
 await assertSucceeds(updateDoc(at(quin,'pia-two'),answer('declined')));
 await assertFails(setDoc(at(pia,'pia-three'),ask({reelId:'pia-three'})));
 // It goes with the Short, and with an account that is being deleted.
 await assertSucceeds(deleteDoc(doc(pia,'reels/pia-two')));await assertSucceeds(deleteDoc(at(pia,'pia-two')));
 await assertSucceeds(setDoc(at(pia,'pia-three'),ask({reelId:'pia-three',partnerId:'rosa'})));
 await admin(db=>deleteDoc(doc(db,'reels/pia-three')));
 await assertFails(updateDoc(at(rosa,'pia-three'),answer('accepted')));
 await assertSucceeds(updateDoc(profile(rosa,'rosa'),{leavingAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(at(rosa,'pia-three')));
});

test('deleting something that is already gone is not refused, but nothing of others can be deleted',async()=>{
 const sara=asMember('sara'),tom=asMember('tom');
 const paths=['posts/sara-gone','reels/sara-gone','promotions/reels_sara-gone','collabs/sara-gone'];
 for(const path of paths){await assertSucceeds(deleteDoc(doc(sara,path)));await assertFails(deleteDoc(doc(anon,path)));}
 await admin(async db=>{for(const path of paths)await setDoc(doc(db,path),{userId:'sara',ownerId:'sara',partnerId:'rosa',status:'accepted'});});
 for(const path of paths){await assertFails(deleteDoc(doc(tom,path)));await assertSucceeds(deleteDoc(doc(sara,path)));}
});
test('badges: only moderators give them, they protect the username, and they end with it',async()=>{
 const [vera,wes,mod]=['vera','wes','markmod'].map(asMember),at=(db,path)=>doc(db,path);
 await signup(vera,'vera','vera_7');await signup(wes,'wes','wes');
 await admin(db=>setDoc(at(db,'moderators/markmod'),{username:'markmod'}));
 const shape='sverat',data=(extra={})=>({kind:'creator',name:'Vera Seven',username:'vera_7',by:'markmod',updatedAt:serverTimestamp(),...extra});
 const give=(db,extra,{uid='vera',held=shape,holder=uid}={})=>{const batch=writeBatch(db);if(held)batch.set(at(db,'verifiedNames/'+held),{uid:holder});batch.set(at(db,'accountMarks/'+uid),data(extra));return batch.commit();};
 // Requests name a public https page and are private.
 const ask=(extra={})=>({kind:'creator',name:'Vera Seven',link:'https://example.test/vera',note:'',status:'new',createdAt:serverTimestamp(),...extra});
 for(const bad of [{status:'approved'},{kind:'fake'},{name:'V'},{link:'http://example.test'},{link:'javascript:alert(1)'},{note:'x'.repeat(501)},{idCard:'x'}])await assertFails(setDoc(at(vera,'verifyRequests/vera'),ask(bad)));
 await assertSucceeds(setDoc(at(vera,'verifyRequests/vera'),ask()));
 await assertFails(setDoc(at(wes,'verifyRequests/vera'),ask()));await assertFails(getDoc(at(wes,'verifyRequests/vera')));
 await assertSucceeds(getDocs(query(collection(mod,'verifyRequests'),where('status','==','new'),limit(100))));
 await assertFails(getDocs(query(collection(vera,'verifyRequests'),where('status','==','new'),limit(100))));
 await assertSucceeds(updateDoc(at(mod,'verifyRequests/vera'),{status:'refused'}));
 await assertFails(updateDoc(at(vera,'verifyRequests/vera'),{status:'new'}));
 // Nobody gives themselves one, and the username must be real and protected with it.
 await assertFails(give(vera,{by:'vera'}));
 for(const [extra,how] of [[{by:'vera'}],[{kind:'king'}],[{name:''}],[{username:'wes'}],[{}, {held:''}],[{}, {held:'swrong'}],[{}, {holder:'wes'}],[{extra:1}]])await assertFails(give(mod,extra,how));
 await assertSucceeds(give(mod));
 await assertSucceeds(getDoc(at(wes,'accountMarks/vera')));await assertFails(getDoc(at(anon,'accountMarks/vera')));
 await assertSucceeds(getDocs(query(collection(wes,'accountMarks'),limit(300))));await assertFails(getDocs(collection(wes,'accountMarks')));
 // Names that look the same are refused, at signup and later.
 const newbie=asMember('newbie');
 for(const name of ['vera7','v3ra_7','verat','real_vera7','vera7_official','vera_7_0ff1c1al'])await assertFails(signup(newbie,'newbie',name));
 await assertSucceeds(signup(newbie,'newbie','veranda'));
 const rename=(db,uid,old,name,drop)=>{const batch=writeBatch(db);batch.set(username(db,name),{uid,username:name});batch.delete(username(db,old));batch.update(profile(db,uid),{username:name});for(const path of drop||[])batch.delete(at(db,path));return batch.commit();};
 await assertFails(rename(wes,'wes','wes','vera7'));
 await assertSucceeds(rename(wes,'wes','wes','wes_2'));
 // The badge stays with the name. Its owner can only give both back.
 await assertFails(updateDoc(at(vera,'accountMarks/vera'),{name:'Someone Else'}));
 await assertFails(rename(vera,'vera','vera_7','famous'));
 await assertFails(rename(vera,'vera','vera_7','famous',['accountMarks/vera']));
 await assertFails(deleteDoc(at(wes,'verifiedNames/'+shape)));
 await assertSucceeds(rename(vera,'vera','vera_7','famous',['accountMarks/vera','verifiedNames/'+shape]));
 await assertSucceeds(rename(wes,'wes','wes_2','vera7'));
 // A fake mark cannot be taken off by the account itself, and does not stop it from changing its name.
 const fake={kind:'fake',name:'',username:''};
 await assertFails(give(newbie,{...fake,by:'newbie'},{held:''}));
 await assertSucceeds(give(mod,fake,{held:'',uid:'wes'}));
 await assertFails(deleteDoc(at(wes,'accountMarks/wes')));
 await assertSucceeds(rename(wes,'wes','vera7','wes_3'));
 await assertSucceeds(deleteDoc(at(mod,'accountMarks/wes')));
 // A member who leaves takes the mark along.
 await assertSucceeds(give(mod,fake,{held:'',uid:'wes'}));
 await assertSucceeds(updateDoc(profile(wes,'wes'),{leavingAt:serverTimestamp()}));
 await assertSucceeds(deleteDoc(at(wes,'accountMarks/wes')));
});
test('a report of a fake account can name the real one',async()=>{
 const [vic,imp]=['vic','imp'].map(asMember);
 await signup(vic,'vic','vic');await signup(imp,'imp','imp');
 const report=(extra)=>share(doc(vic,'reports/vic~users~imp'),{reporterId:'vic',ownerId:'imp',path:'users/imp',reason:'fake',note:'',createdAt:serverTimestamp(),...extra},null,'vic');
 for(const bad of [{realId:'imp'},{realId:'nobody-here'},{realId:5},{realId:'vic',reason:'spam'}])await assertFails(report(bad));
 await assertSucceeds(report({realId:'vic'}));
});

test('Studio private subscriptions do not expose profiles or allow identity changes',async()=>{
 const uid='studiomember',db=env.authenticatedContext(uid,{email_verified:true}).firestore();
 await assertSucceeds(signup(db,uid,uid));
 await assertSucceeds(runTransaction(db,async tx=>{
  const ref=profile(db,uid),snapshot=await tx.get(ref);
  assert.equal(snapshot.data().uid,uid);
  tx.update(ref,{creatorSubscriptions:['alice']});
 }));
 assert.deepEqual((await getDoc(profile(db,uid))).data().creatorSubscriptions,['alice']);
 await assertFails(getDoc(profile(bob,uid)));
 await assertFails(updateDoc(profile(bob,uid),{creatorSubscriptions:[]}));
 await assertFails(updateDoc(profile(db,uid),{creatorSubscriptions:[],uid:'alice'}));
 await assertSucceeds(updateDoc(profile(db,uid),{creatorSubscriptions:[]}));
});
test('Studio posts and poll comments use the existing quota, viewer and author rules',async()=>{
 const uid='studioauthor',db=env.authenticatedContext(uid,{email_verified:true}).firestore();
 const voter='studiovoter',reader=env.authenticatedContext(voter,{email_verified:true}).firestore();
 await assertSucceeds(signup(db,uid,uid));await assertSucceeds(signup(reader,voter,voter));
 const poll=doc(db,'posts','studio-poll');
 await assertSucceeds(share(poll,photoPost(uid,{caption:'#Vote\nWhat next?\nA. Photo\nB. Short'})));
 await assertSucceeds(share(doc(db,'posts','studio-album'),photoPost(uid,{caption:'#Album3\nTest'})));
 await assertFails(setDoc(doc(db,'posts','studio-skip-limit'),photoPost(uid)));
 await assertFails(getDoc(doc(anon,poll.path)));
 await assertSucceeds(getDoc(doc(reader,poll.path)));
 await assertFails(updateDoc(doc(reader,poll.path),{caption:'Replace this poll'}));
 const comment=doc(reader,poll.path,'comments','vote');
 await assertSucceeds(share(comment,{userId:voter,username:voter,text:'Vote A',createdAt:serverTimestamp()}));
 const tally=await assertSucceeds(getDocs(query(collection(poll,'comments'),orderBy('createdAt','desc'),limit(30))));
 assert.equal(tally.size,1);assert.equal(tally.docs[0].data().text,'Vote A');
 await assertFails(updateDoc(comment,{text:'Vote B'}));
 await assertSucceeds(deleteDoc(comment));
});

test('privacy: the owner chooses who may message and comment, and the rules hold them to it',async()=>{
 const [kavi,leo,mia]=['kavi','leo','mia'].map(asMember);
 for(const [db,uid] of [[kavi,'kavi'],[leo,'leo'],[mia,'mia']])await assertSucceeds(signup(db,uid,uid));
 const choose=(db,uid,data)=>setDoc(doc(db,'privacy',uid),{...data,updatedAt:serverTimestamp()},{merge:true});
 await assertFails(choose(leo,'kavi',{messages:'nobody'}));
 for(const bad of [{messages:'some'},{comments:true},{seen:'no'},{other:1}])await assertFails(choose(kavi,'kavi',bad));
 await assertFails(getDocs(query(collection(leo,'privacy'),limit(5))));
 const write=(db,uid,other,text='hi')=>{const pair=[uid,other].sort(),ref=doc(db,'chats',pair.join('_')),batch=writeBatch(db);
  batch.set(doc(collection(ref,'messages')),{senderId:uid,text,createdAt:serverTimestamp()});
  batch.update(ref,{lastMessage:text,lastSenderId:uid,lastMessageAt:serverTimestamp(),updatedAt:serverTimestamp()});return batch.commit();};
 const open=(db,uid,other)=>{const pair=[uid,other].sort();return setDoc(doc(db,'chats',pair.join('_')),{members:pair,usernames:Object.fromEntries(pair.map(id=>[id,id])),updatedAt:serverTimestamp()});};
 await assertSucceeds(open(leo,'leo','kavi'));await assertSucceeds(open(mia,'mia','kavi'));
 await assertSucceeds(write(leo,'leo','kavi'));
 await assertSucceeds(choose(kavi,'kavi',{messages:'following',comments:'following',seen:false}));
 await assertSucceeds(getDoc(doc(leo,'privacy/kavi')));
 await assertFails(write(leo,'leo','kavi'));
 await assertFails(setDoc(doc(collection(leo,'chats/kavi_leo/messages')),{senderId:'leo',text:'x',createdAt:serverTimestamp()}));
 await admin(db=>setDoc(doc(db,'posts/kavi-photo'),{userId:'kavi'}));
 const comment=(db,uid,id)=>share(doc(db,'posts/kavi-photo/comments',id),{userId:uid,username:uid,text:'hey',createdAt:serverTimestamp()});
 await assertFails(comment(leo,'leo','c1'));await assertSucceeds(comment(kavi,'kavi','c2'));
 // The ones kavi follows can do both. leo following kavi changes nothing.
 await assertSucceeds(setDoc(doc(leo,'follows/leo_kavi'),followData('leo','kavi')));await assertFails(write(leo,'leo','kavi'));
 await assertSucceeds(setDoc(doc(kavi,'follows/kavi_leo'),followData('kavi','leo')));
 await assertSucceeds(write(leo,'leo','kavi'));await assertSucceeds(comment(leo,'leo','c3'));
 await assertSucceeds(choose(kavi,'kavi',{messages:'nobody',comments:'nobody'}));
 await assertFails(write(leo,'leo','kavi'));await assertFails(comment(leo,'leo','c4'));await assertFails(write(mia,'mia','kavi'));
 // Only kavi can accept a chat, and an accepted one goes on.
 await assertFails(updateDoc(doc(mia,'chats/kavi_mia'),{'lastReadAt.kavi':serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(kavi,'chats/kavi_mia'),{'lastReadAt.kavi':serverTimestamp()}));
 await assertSucceeds(write(mia,'mia','kavi'));
 await assertSucceeds(write(kavi,'kavi','leo'));
 // Blocked members cannot read the choices.
 await assertSucceeds(setDoc(doc(kavi,'blocks/kavi_leo'),blockData('kavi','leo')));await assertFails(getDoc(doc(leo,'privacy/kavi')));
});
test('members take back their own messages and remove their own followers, nobody else\'s',async()=>{
 const [kavi,mia]=['kavi','mia'].map(asMember),pair='chats/kavi_mia';
 await admin(async db=>{
  await setDoc(doc(db,pair+'/messages/hers'),{senderId:'mia',text:'hello',createdAt:new Date()});
  await updateDoc(doc(db,pair),{lastMessage:'hello',lastSenderId:'mia'});
  await setDoc(doc(db,'follows/mia_kavi'),{followerId:'mia',followingId:'kavi',createdAt:new Date()});
  await setDoc(doc(db,'follows/mia_leo'),{followerId:'mia',followingId:'leo',createdAt:new Date()});
 });
 await assertFails(deleteDoc(doc(kavi,pair+'/messages/hers')));
 await assertFails(updateDoc(doc(kavi,pair),{lastMessage:''}));
 await assertFails(updateDoc(doc(mia,pair),{lastMessage:'changed'}));
 const batch=writeBatch(mia);batch.delete(doc(mia,pair+'/messages/hers'));batch.update(doc(mia,pair),{lastMessage:''});
 await assertSucceeds(batch.commit());
 await assertSucceeds(deleteDoc(doc(kavi,'follows/mia_kavi')));
 await assertFails(deleteDoc(doc(kavi,'follows/mia_leo')));
});

test('live videos: members read them and report the real host, nobody writes them',async()=>{
 const id='0123456789abcdef0123456789abcdef',path='lives/'+id;
 await env.withSecurityRulesDisabled(async c=>{
  await setDoc(doc(c.firestore(),path),{userId:'erin',username:'erin',title:'',startedAt:new Date(),endsAt:new Date(Date.now()+60000)});
  await setDoc(doc(c.firestore(),'liveMembers/erin'),{count:1});
 });
 const dana=asMember('dana');
 await assertSucceeds(getDoc(doc(dana,path)));
 await assertSucceeds(getDocs(query(collection(dana,'lives'),where('endsAt','>',new Date()),orderBy('endsAt'),limit(20))));
 await assertFails(getDocs(collection(dana,'lives')));
 await assertFails(getDoc(doc(anon,path)));
 await assertFails(updateDoc(doc(asMember('erin'),path),{title:'longer'}));
 await assertFails(deleteDoc(doc(asMember('erin'),path)));
 await assertFails(setDoc(doc(dana,'lives/mine'),{userId:'dana'}));
 await assertFails(getDoc(doc(asMember('erin'),'liveMembers/erin')));
 await assertSucceeds(report('dana',path,'erin',{reason:'child'}));
 await assertFails(report('fred',path,'dana'));
 await assertFails(report('fred','lives/missing','erin'));
});
