'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const device=path.resolve(process.argv[2]||path.join(__dirname,'../dist/Recast Next'));
const prefix='rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-';
const moduleAt=name=>require(path.join(device,prefix+name+'.js'));
const draw=moduleAt('audition').draw,P=moduleAt('phrase'),A=moduleAt('audio'),session=moduleAt('session');
const kit=['Kick','Snare','Hat','Metal','Relay','Bass'].map(n=>path.join(device,'Starter Kit',n+'.wav'));
const noop=()=>{},requests=[],objects=new Map(),ui=vm.createContext({
    mgraphics:new Proxy({},{get:()=>noop}),patcher:{getnamed:name=>{if(!objects.has(name))objects.set(name,{message:noop});return objects.get(name);},bringtofront:noop},
    Dict:class{parse(){}},outlet:(_out,key,cmd,json)=>{if(key==='cmd')requests.push({cmd,...JSON.parse(json)});}
});
ui.include=f=>vm.runInContext(fs.readFileSync(path.join(device,f),'utf8'),ui,{filename:f});
ui.include(prefix+'editor.js');
const plain=v=>JSON.parse(JSON.stringify(v));
function click(id,data){
    ui.paint();const z=ui.controls.find(c=>c.id===id&&(data===undefined||c.data===data));assert(z,id+' absent');
    ui.onclick(z.x+2,z.y+2,1,0,0);
}
function last(cmd){return requests.filter(v=>v.cmd===cmd).at(-1);}
const lib={sources:name=>name==='Empty'?[]:kit.slice(0,name==='Small'?2:6)};
async function deal(){const r=last('tray'),items=await draw(r,lib);ui.engine('tray',JSON.stringify({token:r.token,items}));}
function makeRecording(f){
    const rate=8000,frames=rate*12,b=Buffer.alloc(frames*4);
    for(let i=0;i<frames;i++){const band=Math.floor(i/(rate*3)),freq=[97,233,491,877][band],amp=[.04,.14,.3,.5][band];
        const n=Math.round(32767*amp*Math.sin(i/rate*2*Math.PI*freq));b.writeInt16LE(n,i*4);b.writeInt16LE(n,i*4+2);}
    fs.writeFileSync(f,Buffer.concat([A.header(frames,rate),b]));
}
async function clusteredCuts(work){
    // Three brief, distinct tones in the first quarter, one sustained tone over the rest.
    const rate=12000,frames=rate*16,pcm=Buffer.alloc(frames*4),f=path.join(work,'cluster.wav');
    const tones=[90,660,3500,230];
    for(let i=0;i<frames;i++){
        const t=i/rate,freq=tones[Math.min(3,Math.floor(t/.7))],v=Math.round(7000*Math.sin(t*freq*2*Math.PI));
        pcm.writeInt16LE(v,i*4);pcm.writeInt16LE(v,i*4+2);
    }
    fs.writeFileSync(f,Buffer.concat([A.header(frames,rate),pcm]));
    for(let n=0;n<4;n++){
        const cuts=await draw({file:f,mode:'cuts'},lib);
        const groups=cuts.map(c=>Math.min(3,Math.floor((c.cut.start+c.cut.end)/1400)));
        assert.equal(new Set(groups).size,4,'missed one of the four distinct sounds');
    }
    const silent=path.join(work,'silence.wav');
    fs.writeFileSync(silent,Buffer.concat([A.header(12000,rate),Buffer.alloc(48000)]));
    await assert.rejects(draw({file:silent,mode:'cuts'},lib),/No audible cuts/);
}
async function run(){
    const work=fs.mkdtempSync(path.join(os.tmpdir(),'recast-four-pads-'));
    try{
        await clusteredCuts(work);
        const f=path.join(work,'Machine reel.wav');makeRecording(f);
        ui.engine('hello',JSON.stringify({kit}));ui.s.bars=2;ui.s.style=5;P.phrase(ui.s);
        ui.activeLane(4);click('library');await deal();
        const t=ui.trayState(),initial=plain(ui.s),timing=s=>P.resolve(s,0).map(e=>[e.lane,e.step,e.at,e.gate,e.velocity]);
        assert.equal(new Set(t.sounds.pads.map(c=>c.path)).size,4);assert.equal(objects.get('search').hidden,1);
        const heard=[];
        for(let i=0;i<4;i++){
            assert.equal(ui.onkeydown(0,49+i,1,0,0,0,0,0),1);
            const preview=last('render').s;assert.deepEqual(timing(preview),timing(initial));
            assert.deepEqual(plain(ui.s),initial);assert.equal(preview.lanes[4].sounds[0],t.sounds.pads[i].path);
            const result=await A.render(preview,path.join(work,'pad'+i),{passes:[0],stems:true});
            heard.push(fs.readFileSync(result.files[5]));assert.equal(result.missing.length,0);
        }
        assert.equal(new Set(heard.map(b=>require('node:crypto').createHash('sha256').update(b).digest('hex'))).size,4);
        assert.equal(ui.onkeydown(0,49,1,1,0,0,0,0),0);
        click('trayOriginal');assert.deepEqual(last('render').s,initial);
        click('trayPin',0);click('trayPin',2);const pinned0=t.sounds.pads[0].path,pinned2=t.sounds.pads[2].path;
        click('trayDeal');await deal();assert.equal(t.sounds.pads[0].path,pinned0);assert.equal(t.sounds.pads[2].path,pinned2);
        click('trayPool');assert.deepEqual(plain(ui.s.lanes[4].sounds),[pinned0,pinned2]);assert.equal(ui.s.lanes[4].pick,'round robin');
        click('filesTab');assert.equal(objects.get('search').hidden,0);assert.equal(ui.onkeydown(0,49),0);
        ui.file=f;click('cutFile');await deal();assert.equal(objects.get('search').hidden,1);
        const cuts=plain(t.cuts.pads);for(let i=0;i<4;i++){assert.equal(cuts[i].path,f);assert(cuts[i].cut.end>cuts[i].cut.start);assert(cuts[i].cut.start>=0&&cuts[i].cut.end<=12000);assert(cuts[i].character);}
        assert.equal(new Set(cuts.map(c=>Math.floor((c.cut.start+c.cut.end)/6000))).size,4);
        click('trayPad',1);const auditioned=last('render').s;click('trayAssign');assert.deepEqual(P.resolve(last('render').s,0),P.resolve(auditioned,0));
        click('trayPin',0);click('trayPin',3);click('trayPool');
        const saved=session.read(plain(ui.s)),l=saved.lanes[4];
        assert.deepEqual(l.sounds,[f,f]);assert.deepEqual(l.sampleSlots.map(v=>v.cut),[cuts[0].cut,cuts[3].cut]);
        assert(l.auditionTray.cuts[0]&&l.auditionTray.cuts[3]);assert.equal(l.sampleSlots[1].gain,cuts[3].gain);
        saved.hits=[0,4,8,12].map(k=>P.hit(4,k,110));const ev=P.resolve(saved,0);assert.deepEqual(ev.map(h=>h.start),[0,3,0,3].map(i=>cuts[i].cut.start));
        const out=await A.render(saved,path.join(work,'pool'),{passes:[0],stems:true});assert.equal(out.missing.length,0);
        click('trayDeal');const stale=last('tray');ui.activeLane(1);const active=last('tray');
        ui.engine('tray',JSON.stringify({token:stale.token,items:cuts}));assert(ui.trayState().busy);assert.notEqual(stale.token,active.token);
        ui.activeLane(4);assert(!t.busy);click('trayDeal');await deal();assert.deepEqual(plain(t.cuts.pads[0]),cuts[0]);
        ui.palette='Empty';ui.trayMode('sounds');ui.dealTray();const errorRequest=last('tray');
        ui.engine('error',JSON.stringify({command:'tray',token:errorRequest.token,message:'Offline test'}));assert.equal(t.busy,false);
        assert.equal((await draw({mode:'sounds',palette:'Small'},lib)).filter(Boolean).length,2);
        await assert.rejects(draw({mode:'sounds',palette:'Empty'},lib),/No readable/);
        click('closeLib');ui.activeLane(4);const old=plain(ui.s),other=s=>s.hits.filter(h=>h.lane!==4);
        ui.s.locks.push({lane:4,start:0,end:4});click('lanePhrase');
        assert.deepEqual(plain(other(ui.s)),other(old));assert.deepEqual(plain(ui.s.lanes),old.lanes);
        assert.deepEqual(plain(ui.s.hits.filter(h=>h.lane===4&&h.step<4)),old.hits.filter(h=>h.lane===4&&h.step<4));
        assert.equal(ui.target,'All lanes');
        console.log('PASS: four distinct audible stems on identical timing, original A/B, pinned redraw, single assignment, same-file round robin, reload, keyboard scope, late replies and lane redraw.');
    }finally{fs.rmSync(work,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
