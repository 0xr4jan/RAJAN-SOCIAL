// Run only against a local emulator: firebase emulators:exec --only firestore --project demo-rajan-social 'node --test firestore-rules.test.cjs'
const {test,before,after}=require('node:test');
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
 await assertFails(deleteDoc(msg(alice)));
 await assertSucceeds(updateDoc(chat(bob),{'lastReadAt.bob':serverTimestamp()}));
 await assertFails(updateDoc(chat(bob),{'lastReadAt.alice':serverTimestamp()}));
 await assertSucceeds(updateDoc(chat(alice),{lastMessage:'Hello',lastSenderId:'alice',lastMessageAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 await assertFails(updateDoc(chat(bob),{lastMessage:'Fake',lastSenderId:'alice',lastMessageAt:serverTimestamp(),updatedAt:serverTimestamp()}));
});
test('private reels accept own storage path, preserve HTTPS links, deny wrong owners',async()=>{
 const ref=(db,id)=>doc(db,'reels',id);
 await assertSucceeds(setDoc(ref(alice,'private'),reel('alice')));
 const direct=reel('alice',{videoUrl:'https://example.test/video.mp4'});delete direct.storagePath;
 await assertSucceeds(setDoc(ref(alice,'direct'),direct));
 await assertFails(setDoc(ref(alice,'invalid-path'),reel('alice',{storagePath:'bob/12345678-1234-1234-1234-123456789abc.mp4'})));
 await assertFails(setDoc(ref(alice,'both'),reel('alice',{videoUrl:'https://example.test/video.mp4'})));
 await assertFails(setDoc(ref(alice,'spoof'),reel('bob')));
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
 await assertSucceeds(setDoc(post(legacy),photoPost('legacy',{username:''})));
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
  await assertFails(setDoc(ref,reel('alice',{storagePath:bad})));
 }
 const invalid=reel('alice',{videoUrl:''});delete invalid.storagePath;
 await assertFails(setDoc(ref,invalid));
 await assertFails(setDoc(ref,{...invalid,videoUrl:'http://example.test/clip.mp4'}));
 await assertSucceeds(setDoc(ref,reel('alice',{storagePath:'alice/12345678-1234-1234-1234-123456789abc.webm'})));
 await assertFails(updateDoc(ref,{userId:'bob'}));
 await assertFails(setDoc(doc(anon,'reels','bad'),reel('alice')));
});

test('poll votes are one per verified member and only on reels with a poll',async()=>{
 const vote=(db,reelId,uid)=>doc(db,'reels',reelId,'votes',uid), data={option:'A',createdAt:serverTimestamp()};
 await assertSucceeds(setDoc(doc(alice,'reels','poll'),reel('alice',{poll:{question:'Q?',optionA:'Yes',optionB:'No'}})));
 await assertSucceeds(setDoc(doc(alice,'reels','no-poll'),reel('alice')));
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
 await assertSucceeds(setDoc(post(alice),photoPost('alice')));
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
 await assertSucceeds(setDoc(comment(bob),data));
 await assertFails(setDoc(comment(carol,'forged'),data));
 await assertFails(setDoc(comment(bob,'forged-name'),{...data,username:'alice'}));
 await assertFails(setDoc(comment(bob,'too-long'),{...data,text:'x'.repeat(501)}));
 await assertFails(updateDoc(comment(bob),{text:'edited'}));
 await assertFails(deleteDoc(comment(carol)));
 await assertFails(getDoc(comment(anon)));
 await assertSucceeds(getDocs(query(collection(post(alice),'comments'),orderBy('createdAt','desc'),limit(30))));
 await assertSucceeds(deleteDoc(comment(alice)));
 await assertSucceeds(setDoc(ref(bob,'reels','storage-checks','likes','bob'),stamp));
 await assertSucceeds(setDoc(ref(bob,'reels','storage-checks','comments','comment1'),data));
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
 await assertFails(deleteDoc(f(bob)));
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
test('views: one per member, never the owner, and the total moves only with a new view',async()=>{
 await assertSucceeds(setDoc(doc(alice,'posts','seen'),photoPost('alice')));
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
 await assertSucceeds(setDoc(newPost(alice,'normal'),photoPost('alice')));
 await assertSucceeds(setDoc(newPost(alice,'no-caption'),photoPost('alice',{caption:''})));
 await assertSucceeds(setDoc(newPost(alice,'no-handle'),photoPost('alice',{username:''})));
 const body=716800-jpeg.length;
 await assertSucceeds(setDoc(newPost(alice,'largest'),photoPost('alice',{displayName:'n'.repeat(80),caption:'\u0939'.repeat(2000),mediaData:jpeg+'A'.repeat(body)})));
 await assertFails(setDoc(newPost(alice,'too-large'),photoPost('alice',{mediaData:jpeg+'A'.repeat(body+1)})));
});
test('photo posts: login, verified email and own identity are required',async()=>{
 const unverified=env.authenticatedContext('alice',{email_verified:false}).firestore();
 const noClaim=env.authenticatedContext('alice').firestore();
 await assertFails(setDoc(newPost(anon,'anon'),photoPost('alice')));
 await assertFails(setDoc(newPost(unverified,'unverified'),photoPost('alice')));
 await assertFails(setDoc(newPost(noClaim,'no-claim'),photoPost('alice')));
 await assertFails(setDoc(newPost(bob,'other-owner'),photoPost('alice')));
 await assertFails(setDoc(newPost(bob,'other-handle'),photoPost('bob',{username:'alice'})));
 const nameless=env.authenticatedContext('nameless',{email_verified:true}).firestore();
 await assertSucceeds(setDoc(newPost(nameless,'no-profile'),photoPost('nameless',{username:''})));
 await assertFails(setDoc(newPost(nameless,'no-profile-handle'),photoPost('nameless',{username:'alice'})));
});
test('photo posts: missing, extra, mistyped and oversized fields are refused',async()=>{
 for(const key of Object.keys(photoPost('alice'))){
  const data=photoPost('alice');delete data[key];
  await assertFails(setDoc(newPost(alice,'missing-'+key),data));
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
  await assertFails(setDoc(newPost(alice,`bad-${name}-${i}`),photoPost('alice',extra)));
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
