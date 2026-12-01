'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const device=path.resolve(process.argv[2]||path.join(__dirname,'../dist/Recast Next'));
const prefix='rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-';
const load=name=>require(path.join(device,prefix+name+'.js'));
const P=load('phrase'),A=load('audio'),analysis=load('cut-analysis'),W=load('worker'),{Library}=load('library');
const kit=['Kick','Snare','Hat','Metal','Relay','Bass'].map(s=>path.join(device,'Starter Kit',s+'.wav'));
function generation(){
    const sparse=[],tape=[];let audibleChanges=0;
    for(let i=0;i<128;i++){
        const s=P.session(kit);s.seed=i*541;s.style=5;s.bars=4;
        P.phrase(s);const count=s.hits.length,first=JSON.stringify(s.hits.filter(h=>h.step<16));
        for(let j=0;j<5;j++){
            const before=JSON.stringify(P.resolve(s,0));P.phrase(s,null,true);assert.equal(s.hits.length,count);
            assert.equal(JSON.stringify(s.hits.filter(h=>h.step<16)),first);if(before!==JSON.stringify(P.resolve(s,0)))audibleChanges++;
        }
        const styles=[4,6].map(style=>{const v=P.session(kit);v.bars=4;v.style=style;v.seed=i*541;P.phrase(v);return v;});
        sparse.push(styles[0].hits.length);tape.push(styles[1].hits.length);
        assert.notDeepEqual(styles[0].hits,styles[1].hits);
        const metal=styles[1].hits.filter(h=>h.lane===3);assert(metal.length>=8);
        assert.equal(new Set(metal.map(h=>h.region)).size,1);assert.equal(new Set(metal.map(h=>h.slot)).size,1);
    }
    assert(audibleChanges>625);assert(Math.max(...sparse)<Math.min(...tape));
    const s=P.session(kit);s.bars=1;s.hits=[Object.assign(P.hit(0,0,120),{fixed:true,seed:9})];s.locks=[{lane:4,start:1,end:4}];
    P.phrase(s,{lane:4,start:0,end:8},true);assert.equal(s.hits.length,2);assert(s.hits[1].step>=4);
    for(let j=0;j<20;j++)P.phrase(s,{lane:4,start:0,end:8},true);assert.equal(s.hits.length,2);assert.equal(s.hits[0].step,0);
    console.log('Phrase test:',audibleChanges,'of 640 variations changed playback events. Sparse and Tape differed across all 128 seeds.');
}
function chooser(){
    const nop=()=>{},wire=[],ui=vm.createContext({mgraphics:new Proxy({},{get:()=>nop}),patcher:{getnamed:()=>({message:nop}),bringtofront:nop},
        outlet:(_,route,...args)=>wire.push([route,...args]),Dict:class{parse(){}},arrayfromargs:a=>Array.from(a)});
    ui.include=f=>vm.runInContext(fs.readFileSync(path.join(device,f),'utf8'),ui);ui.include(prefix+'editor.js');
    ui.deferred=f=>f();ui.engine('hello',JSON.stringify({kit}));const cmds=name=>wire.filter(([r,c])=>r==='cmd'&&c===name).map(x=>JSON.parse(x[2]));
    // Use the public "pick" action, including the same menu callback as a click.
    const fileOption=index=>{ui.doAction({id:'file',x:1,y:1,w:20,h:20},0,0);ui.doAction({id:'pick',data:index},0,0);};
    const initial=JSON.stringify(ui.s.hits),revision=ui.rev,seed=ui.s.seed;
    fileOption(2);const name=ui.s.title;assert.match(name,/^[A-Z][a-z]+ [A-Z][a-z]+$/);fileOption(2);assert.notEqual(ui.s.title,name);
    assert.equal(JSON.stringify(ui.s.hits),initial);assert.equal(ui.rev,revision);assert.equal(ui.s.seed,seed);
    fileOption(0);assert.deepEqual(wire.at(-1),['save',ui.s.title+'.json']);
    ui.lastPass={id:9,epoch:0,bars:2,pass:1};ui.capture('stems');assert.equal(wire.filter(v=>v[0]==='savebundle').length,1);
    ui.exportcancel();assert.equal(cmds('capture').length,0);
    ui.capture('loop');ui.lastPass.id=10;ui.exportpath('Macintosh HD:/tmp/Saved title');const sent=cmds('capture').at(-1);
    assert.equal(sent.id,9);assert.equal(sent.destination,'Macintosh HD:/tmp/Saved title');
    ui.drawer=true;ui.drawerTab='Pads';ui.trayState();ui.dealTray();const stale=cmds('tray').at(-1).token;
    ui.selectPalette('Snares');const newest=cmds('tray').at(-1);assert.equal(newest.palette,'Snares');
    ui.engine('tray',JSON.stringify({token:stale,items:[{path:'old'}]}));assert(!ui.trayState().sounds.pads.some(Boolean));
    ui.engine('tray',JSON.stringify({token:newest.token,items:[{path:'new'},{path:'two'}]}));assert.equal(ui.trayState().sounds.pads[0].path,'new');
    ui.togglePin(0);ui.selectPalette('Drums');assert.equal(ui.trayState().sounds.pads[0].path,'new');assert.equal(ui.trayState().sounds.pads[1],null);
}
async function sources(tmp){
    const rate=12000,b=Buffer.alloc(rate*4*2),recording=path.join(tmp,'Two sections.wav');
    for(let i=0;i<rate*2;i++){const t=i/rate,v=Math.round(8000*Math.sin(t*3200)*(t>.98?1:Math.exp(-t*60)));b.writeInt16LE(v,4*i);b.writeInt16LE(v,4*i+2);}
    fs.writeFileSync(recording,Buffer.concat([A.header(rate*2,rate),b]));
    const cuts=[{start:0,end:750},{start:1100,end:1900}],items=cuts.map(cut=>({path:recording,cut})),profiles=await analysis.listen(items);
    assert.deepEqual(Object.values(profiles),['attack','tail']);const tally=[0,0];
    for(let n=0;n<48;n++)for(let i=0;i<2;i++){
        const s=P.session(kit);s.seed=n*811;s.bars=1;s.frequency=1;s.severity=.42;
        P.replacePool(s,3,[items[i]]);s.hits=Array.from({length:16},(_,k)=>P.hit(3,k,88));
        P.damage(s,null,profiles);tally[i]+=s.hits.filter(h=>h.generatedGesture&&['Reverse','Choke'].includes(h.gesture)).length;
        assert(s.interruptions.every(r=>s.hits.some(h=>h.lane===r.lane&&h.step===r.start)));
    }
    assert(tally[1]>3*tally[0]);console.log('Reverse/choke as the first gesture on identical patterns, click vs. ringing cut:',tally);
    const lib=new Library(kit,{palettes:[{name:'Samples',roots:[tmp]}]}, {},[]);
    const folder=path.join(tmp,'Snares');fs.mkdirSync(folder);for(const n of ['Metal.wav','Snare Fill 90bpm.wav'])fs.copyFileSync(recording,path.join(folder,n));
    fs.copyFileSync(recording,path.join(tmp,'808_SD01.wav'));await lib.refresh();
    assert.deepEqual(lib.sources('Snares').map(p=>path.basename(p)).sort(),['808_SD01.wav','Metal.wav']);assert.equal(lib.sources('offline name').length,0);
}
async function output(tmp){
    const records=[];let handle;W.start({addHandler(_,fn){handle=fn;},outlet(_,tag,v){records.push({tag,...JSON.parse(v)});}},tmp);
    const last=k=>records.filter(r=>r.tag===k).at(-1),send=(k,d)=>handle(k,JSON.stringify(d));
    const s=P.session(kit);s.bars=1;s.tempo=180;P.phrase(s);await send('render',{id:1,s});
    assert(last('ready'));const raw=fs.readFileSync(last('ready').file);
    const parent=path.join(tmp,'My exports');fs.mkdirSync(parent);const dest=path.join(parent,'Noise picnic');
    await send('capture',{mode:'stems',id:1,pass:2,destination:dest});const cap=last('capture');
    assert.equal(cap.folder,dest);assert.equal(cap.files.length,7);assert.equal(path.basename(cap.files[0]),'Noise picnic.wav');
    const wav=fs.readFileSync(cap.files[0]);assert.deepEqual(wav.subarray(44),raw.subarray(44+(wav.length-44)*2,44+(wav.length-44)*3));
    assert.deepEqual(fs.readFileSync(path.join(dest,'Noise picnic.mid')),W.midi(s,2));
    await send('capture',{mode:'loop',id:1,pass:1,destination:dest});assert.match(last('error').message,/already exists/);assert.deepEqual(fs.readFileSync(cap.files[0]),wav);
    await send('capture',{mode:'keep',id:1,pass:2});const archive=last('capture').folder,named=path.join(parent,'Lovely accident');
    await send('capture',{mode:'namedTake',archive,pass:2,destination:named});await send('takeAudio',{folder:named});assert.equal(path.dirname(last('takeAudio').path),named);
    assert.deepEqual(fs.readFileSync(last('takeAudio').path),wav);
    await send('save',{s,path:path.join(parent,'Peach Wire'),epoch:2});const saved=last('saved');assert.equal(saved.title,'Peach Wire');await send('load',{path:saved.path});assert.deepEqual(last('loaded').s.hits,s.hits);
}
(async()=>{generation();chooser();const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'recast-musicality-'));try{await sources(tmp);await output(tmp);}finally{fs.rmSync(tmp,{recursive:true,force:true});}console.log('PASS: material, palette redraw, gesture bias, scene naming, named exports, collision safety, cancel and exact pass recall.');})().catch(e=>{console.error(e);process.exitCode=1;});
