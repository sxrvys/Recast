'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),vm=require('node:vm'),path=require('node:path');
const device=path.resolve(process.argv[2]||path.join(__dirname,'../dist/Recast Next'));
const prefix='rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-';
const at=name=>require(path.join(device,prefix+name+'.js'));
const work=fs.mkdtempSync(path.join(os.tmpdir(),'recast-gesture-test-'));
const packets=[],wire=[],native=new Map(),noop=()=>{};
const ui=vm.createContext({mgraphics:new Proxy({},{get:()=>noop}),Dict:class{parse(){}},
    patcher:{getnamed:name=>{if(!native.has(name))native.set(name,{message:noop});return native.get(name);},bringtofront:noop},
    outlet:(_,route,...args)=>{wire.push([route,...args]);if(route==='cmd')packets.push([args[0],JSON.parse(args[1])]);}});
ui.include=f=>vm.runInContext(fs.readFileSync(path.join(device,f),'utf8'),ui,{filename:f});
ui.include(prefix+'editor.js');
const read=v=>JSON.parse(JSON.stringify(v));
const last=cmd=>packets.filter(([k])=>k===cmd).at(-1)[1];
function click(id,data){
    ui.paint();const z=ui.controls.find(c=>c.id===id&&(typeof data==='function'?data(c.data):data===undefined||data===c.data));assert(z,id);
    ui.onclick(z.x+4,z.y+4,1,0,0);
}
const P=at('phrase'),A=at('audio'),worker=at('worker'),kit=['Kick','Snare','Hat','Metal','Relay','Bass'].map(x=>path.join(device,'Starter Kit',x+'.wav'));
async function run(){
    let handler;const replies=[];
    worker.start({addHandler:(_,fn)=>handler=fn,outlet:(_,key,json)=>replies.push({key,...JSON.parse(json)})},work);
    const send=(c,o)=>handler(c,JSON.stringify(o)),reply=key=>replies.filter(r=>r.key===key).at(-1);
    const s=P.session(kit);s.bars=2;s.tempo=120;s.hits=[P.hit(0,0,110),P.hit(1,4,100),P.hit(2,6,92),P.hit(1,20,100)];
    ui.engine('hello',JSON.stringify({kit}));ui.replaceSession(read(s));click('select');click('cell',d=>d.lane===1&&d.step===4);ui.ondrag(0,0,0);
    click('gesture');const original=JSON.stringify(ui.s),history=ui.history.length;
    click('gestureTry','Triplet');const wet=last('gesturePreview');
    assert.equal(JSON.stringify(ui.s),original);assert.equal(ui.history.length,history);
    await send('gesturePreview',wet);const rendered=reply('gestureReady');assert(rendered,JSON.stringify(reply('error')));
    const pass0=await A.render(s,path.join(work,'dry'),{passes:[0],range:[0,Math.round(wet.end*15/s.tempo*A.SR)],meters:true});
    const dry=fs.readFileSync(pass0.files[0]),preview=fs.readFileSync(rendered.file);
    assert(dry.subarray(44,44+4*18000).equals(preview.subarray(44,44+4*18000)));assert(!dry.equals(preview));
    assert(rendered.levels[1].match(/[1-9a-f]/));assert(!rendered.levels[5].match(/[1-9a-f]/));
    ui.engine('gestureReady',JSON.stringify(rendered));ui.gesturebuffered();assert(ui.gestureHold.heard);
    assert(wire.some(([r,k,v])=>r==='dsp'&&k==='gestureOn'&&v===1));
    ui.ondrag(-8,-8,0);assert.equal(ui.gestureHold,null);assert.equal(wire.filter(e=>e[1]==='gestureOn').at(-1)[2],0);
    assert.equal(ui.history.length,history);assert.equal(JSON.stringify(ui.s),original);
    click('gestureApply');assert.equal(ui.history.length,history+1);assert.equal(ui.menu,null);
    const confirmed=await A.render(read(ui.s),path.join(work,'confirmed'),{passes:[wet.pass],range:[0,Math.round(wet.end*15/s.tempo*A.SR)]});
    assert(preview.equals(fs.readFileSync(confirmed.files[0])));
    assert.equal(ui.s.hits.find(h=>h.step===20).gesture,'Straight');
    click('gesture');click('gestureTry','Original');const late=last('gesturePreview');
    ui.ondrag(0,0,0);ui.engine('gestureReady',JSON.stringify({token:late.token,file:'stale'}));
    assert(!wire.some(([r,f])=>r==='gesturefile'&&f==='stale'));
    click('gestureTry','Choke');ui.onblur();assert.equal(ui.gestureHold,null);
    click('gestureClose');click('cell',d=>d.lane===4&&d.step===3);ui.ondrag(0,0,0);
    click('gesture');click('gestureTry','Stutter gate');const gate=last('gesturePreview');assert.equal(gate.s.interruptions.at(-1).start,3);
    assert(!ui.s.interruptions?.length);ui.ondrag(0,0,0);click('gestureApply');assert.equal(ui.s.interruptions.at(-1).lane,4);
    await send('gestureRead',{token:wet.token});assert(!fs.existsSync(rendered.file));
    console.log('PASS: real stereo preview/commit sample equality, unchanged dry lead-in, post-gate lane levels, cancel/release and stale callbacks, rest targeting and one undo.');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(work,{recursive:true,force:true}));
