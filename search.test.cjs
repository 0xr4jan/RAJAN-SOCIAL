// The words that the search finds, without a browser or Firebase.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync(__dirname+'/public/js/search.js','utf8');
const api=Function(src.slice(0,src.indexOf('// ================= THE WORD LIST'))+'\nreturn {readRajanSearch,findRajanContent,findRajanPeople,rajanWordEntry,rajanSound,rajanTagsOf}')();
const entry=(id,caption,more={},kind='reels')=>api.rajanWordEntry(kind,id,{caption,userId:'u',...more},Number(id.slice(1)));
const find=(entries,text,kind)=>api.findRajanContent(entries,api.readRajanSearch(text),kind).map(({id})=>id).join(' ');
test('Hindi and English spellings of a word sound the same',()=>{
 for(const same of [['नाच','nach','naach'],['डांस','dance'],['राजन','rajan'],['मुंबई','mumbai'],['घर','ghar'],['शादी','shaadi','shadi'],['खाना','khana','khaana']])
  assert.equal(new Set(same.map(api.rajanSound)).size,1,same.map(api.rajanSound).join());
 assert.notEqual(api.rajanSound('dance'),api.rajanSound('dog'));
});
test('captions are found by word, in Hindi or English, and with a spelling mistake',()=>{
 const list=[entry('e1','Morning in Mumbai'),entry('e2','शादी का डांस'),entry('e3','लड़की की साइकिल'),entry('e4','Beautiful sunset')];
 assert.equal(find(list,'mumbai'),'e1');assert.equal(find(list,'मुंबई'),'e1');assert.equal(find(list,'dance'),'e2');assert.equal(find(list,'ladki'),'e3');
 assert.equal(find(list,'beutiful'),'e4');assert.equal(find(list,'sun'),'e4');assert.equal(find(list,'shadi dance'),'e2');
 assert.equal(find(list,'mumbai dance'),'');assert.equal(find(list,'zzz'),'');
});
test('an exact word comes before a part of one, and newer comes first among equals',()=>{
 const list=[entry('e1','party time'),entry('e2','my art'),entry('e3','art class'),entry('e4','artist')];
 assert.equal(find(list,'art'),'e3 e2 e4 e1');
});
test('a word for video or photo chooses the kind, unless it is all there is',()=>{
 const list=[entry('e1','dance'),entry('e2','dance',{},'posts'),entry('e3','my first video',{},'posts')];
 assert.equal(find(list,'dance video'),'e1');assert.equal(find(list,'डांस का वीडियो'),'e1');assert.equal(find(list,'dance photo'),'e2');
 assert.equal(find(list,'video'),'e3');assert.equal(find(list,'dance','posts'),'e2');
});
test('hashtags match hashtags only, in the caption too',()=>{
 const list=[entry('e1','demo'),entry('e2','x',{hashtags:'#demo #नाच'}),entry('e3','look #DemoDay')];
 assert.equal(find(list,'#DEMO'),'e2 e3');assert.equal(find(list,'#नाच'),'e2');assert.deepEqual(api.rajanTagsOf(list[2]),['demoday']);
});
test('the credit line and links of a video are not searched',()=>{
 const list=[entry('e1','River\n\nVideo: Somebody / Wikimedia Commons, CC BY 4.0\nhttps://commons.wikimedia.org/x')];
 assert.equal(find(list,'wikimedia'),'');assert.equal(find(list,'somebody'),'');assert.equal(find(list,'river'),'e1');
});
test('people are found by username, by real name and in Hindi',()=>{
 const people=[{uid:'1',user:'rajanraj851',name:'Rajan Raj'},{uid:'2',user:'coolboy',name:'Amit Rajan'},{uid:'3',user:'rajan',name:''},{uid:'4',user:'big_rajan',name:''},{uid:'5',user:'priya',name:'प्रिया'}];
 const who=(text,follows)=>api.findRajanPeople(people,api.readRajanSearch(text),follows).map(({uid})=>uid).join('');
 assert.equal(who('rajan')[0],'3');assert.equal([...who('rajan')].sort().join(''),'1234');
 assert.equal(who('Rajan Raj')[0],'1');assert.equal([...who('राजन')].sort().join(''),'1234');assert.equal(who('priya'),'5');assert.equal(who('प्रिया'),'5');
 assert(!who('@rajan').includes('2'));assert.equal(who('#rajan'),'');assert.equal(who('big'),'4');
});
test('a long list is searched quickly',()=>{
 const words='dance music mumbai delhi sunset river food school friends happy naach shaadi'.split(' ');
 const list=Array.from({length:2000},(_,i)=>entry('e'+i,Array.from({length:40},(_,j)=>words[(i*7+j*3)%12]+(i*j%97)).join(' ')));
 find(list,'dance');const start=performance.now();find(list,'shaadi mumbai');assert(performance.now()-start<400);
});
test('trending prefers likes over views, and new over old',()=>{
 const points=Function(src.slice(src.indexOf('function rajanTrendPoints('),src.indexOf('async function savedRajanTrend('))+'\nreturn rajanTrendPoints')();
 const day=86400000,now=100*day;
 assert(points({views:10,likes:5},now,now)>points({views:25,likes:0},now,now));assert(points({views:10,likes:0},now,now)>points({views:20,likes:0},now-7*day,now));
 assert.equal(points({views:0,likes:0},now,now),0);
});

test('Search opens safely without a Firebase session and does not display an old account',()=>{
 const {JSDOM}=require('jsdom');
 const dom=new JSDOM('<body></body>');
 const d=dom.window.document,noop=()=>'',auth={currentUser:null};
 try{
  const api=Function('auth','document','rajanIcon','rajanNav','rajanAt','showHome','rajanAdSpace',src+
   '\nreturn {showSearch,rajanSearchable,rajanTrendRow,restore:()=>{rajanWords={uid:"old",lists:{}};rajanTrend={uid:"old",list:[]};}}')(auth,d,noop,noop,noop,noop,noop);
  for(const restore of [noop,api.restore]) {
   restore();
   api.showSearch();
   assert(d.querySelector('.search-bar'));
   assert(d.querySelector('#searchInput').disabled);
   assert.deepEqual(api.rajanSearchable().entries,[]);
   assert.deepEqual(api.rajanTrendRow(new Map()),[]);
  }
 } finally {dom.window.close();}
});
