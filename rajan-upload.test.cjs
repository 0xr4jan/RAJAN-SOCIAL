const {readFileSync} = require('node:fs');
const {test} = require('node:test');
const assert = require('node:assert/strict');
const source = readFileSync('public/js/app.js','utf8');
const origin = 'https://mock.supabase.co';
const code = source.slice(source.indexOf('const RAJAN_STORAGE_ORIGIN'),source.indexOf('function rajanReelCard'))
    .replace(/const RAJAN_STORAGE_ORIGIN = "[^"]*"/,'const RAJAN_STORAGE_ORIGIN = "' + origin + '"');
const file = new File(['example'],'video.mp4',{type:'video/mp4'});
const path = 'me/12345678-1234-1234-1234-123456789abc.mp4';
for (const [name, selected, link, status, expected] of [
    ['gallery',file,'',200,path],['direct',null,'https://example.com/a.mp4',200,'https://example.com/a.mp4'],
    ['wrong scheme',null,'http://example.com',200],['two sources',file,'https://example.com',200],
    ['empty',{type:'video/mp4',size:0},'',200],['oversize',{type:'video/mp4',size:53000000},'',200],
    ['unauthorized',file,'',401],['upload failed',file,'',413],['wrong owner',file,'',302],['wrong bucket',file,'',307]
]) test(name,async()=>{
    const writes=[],calls=[],alerts=[],button={disabled:false};
    const env={
        auth:{currentUser:{uid:'me',getIdToken:async()=>'test'}},
        document:{getElementById:id=>id.endsWith('Btn')?button:{files:[selected],value:id.endsWith('Url')?link:''}},
        db:{collection:()=>({doc:()=>({id:"reel",get:async()=>({exists:false}),set:async data=>writes.push(data)})})},
        firebase:{firestore:{FieldValue:{serverTimestamp:()=>1}}},
        addRajanCounted:(kind,ref,data)=>ref.set(data),startRajanSaving:()=>()=>{},myRajanCollabs:()=>({on:false}),alert:m=>alerts.push(m),console:{error(){}},
        fetch:async(url,opt)=>{
            calls.push([url,opt.headers.Authorization,JSON.parse(opt.body)]);
            return {ok:status!==401,status,json:async()=>({
                path:status===302?path.replace('me/','another/'):path,
                token:'test',bucket:status===307?'wrong-bucket':'rajan-reels'
            })};
        },
        XMLHttpRequest:class {
            upload={};
            open(method,url){calls.push([method,url])}
            setRequestHeader(){}
            send(data){this.status=status;this.onload()}
        }
    };
    await Function(...Object.keys(env),code+';return uploadRajanReel()')(...Object.values(env));
    assert.equal(writes.length,expected?1:0);
    if(expected===path) {
        assert.equal(writes[0].storagePath,path);
        assert.equal(writes[0].videoUrl,'');
        assert.equal(calls[0][2].action,'create-upload');
        assert.ok(calls[1][1].includes('/storage/v1/object/upload/sign/rajan-reels/'+path+'?token='));
    } else assert.equal(writes[0]?.videoUrl,expected);
    assert.equal(button.disabled,false);
    assert.equal(alerts.length,1);
    assert.equal(calls.length, name==='gallery'||status===413?2:status===401||status===302||status===307?1:0);
    if(calls.length) assert.equal(calls[0][1],'Bearer test');
});
for(const [name, returnOrigin, good] of [['signed playback',origin,true],['untrusted playback','https://evil.example',false]]) test(name,async()=>{
    const auth={currentUser:{uid:'me',getIdToken:async()=>'test'}};
    const fetch=async(url,opt)=>({ok:true,json:async()=>({signedUrl:returnOrigin+'/storage/v1/object/sign/rajan-reels/'+path+'?token=test'})});
    const run=Function('auth','fetch',code+';return rajanReelViewUrl(auth.currentUser,"reel",'+JSON.stringify(path)+')')(auth,fetch);
    if(good) assert.ok((await run).startsWith(origin));
    else await assert.rejects(run,/Invalid video playback URL/);
});
test('delete owned private reel and metadata',async()=>{
    const events=[];
    const auth={currentUser:{uid:'me',getIdToken:async()=>'test'}};
    let exists=true;
    const db={collection:()=>({doc:()=>({get:async()=>({exists,data:()=>({userId:'me',storagePath:path})}),delete:async()=>{events.push('doc');exists=false}})})};
    const fetch=async(url,opt)=>{assert.equal(JSON.parse(opt.body).path,path);events.push('storage');return {ok:true,json:async()=>({success:true})}};
    await Function('auth','fetch','db','confirm','alert','document','forgetRajanShort','dropRajanPromo','dropRajanCollab',code+';return deleteRajanReel("reel",{})')(auth,fetch,db,()=>true,assert.fail,{querySelectorAll:()=>[]},()=>{},()=>{},()=>{});
    assert.deepEqual(events,['doc','storage']);
});
