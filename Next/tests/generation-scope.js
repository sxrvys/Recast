'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const A=require('../src/audio');
const root=path.resolve(__dirname,'..');
const device=process.argv[2]||path.join(root,'dist','Recast Next');
const scriptRoot=process.argv[2]?device:path.join(root,'src');
const prefix=process.argv[2]?'rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-':'';
const io=[],painted=new Set(),noOp=()=>{};
const ui=vm.createContext({
    mgraphics:new Proxy({show_text:text=>painted.add(text)},{get:(o,k)=>k in o?o[k]:noOp}),
    patcher:{getnamed:()=>({message:noOp}),bringtofront:noOp}, Dict:class{parse(){}},
    outlet:(_out,k,cmd,json)=>{if(k==='cmd'&&cmd==='render')io.push(JSON.parse(json));}
});
function load(file){vm.runInContext(fs.readFileSync(path.join(scriptRoot,file),'utf8'),ui,{filename:file});}
ui.include=load;load(prefix+'editor.js');
const kit=['Kick','Snare','Hat','Metal','Relay','Bass'].map(n=>path.join(device,'Starter Kit',n+'.wav'));
ui.engine('hello',JSON.stringify({kit}));
function layout(){painted.clear();ui.paint();}
function zone(id,filter=()=>true){layout();const z=ui.controls.find(t=>t.id===id&&filter(t));assert(z,'Missing control '+id);return z;}
function press(id,filter,shift=0){const z=zone(id,filter);ui.onclick(z.x+3,z.y+3,1,0,shift);return z;}
function cell(r,k){return z=>z.data.lane===r&&z.data.step===k;}
function up(z){ui.ondrag(z.x+3,z.y+3,0);}
function snapshot(s,fn=()=>true){return JSON.stringify(s.hits.filter(fn));}
function pattern(s){return s.hits.map(h=>h.lane+'/'+h.step).sort().join(',');}
async function run(){
    ui.s.style=5;press('select');const z=press('cell',cell(1,4));ui.ondrag(z.x+4,z.y+4,1);up(z);
    assert.equal(ui.currentArea(),null,'A plain inspection must keep generation global');
    assert.equal(ui.fieldSteps().length,1);layout();assert(painted.has('New phrase'));
    press('protect');assert.equal(ui.s.locks.length,1);assert.equal(ui.s.locks[0].lane,1);assert.equal(ui.s.locks[0].start,4);
    ui.bar=1; // Playback followed the next bar after the user inspected the snare.
    const initial=io.at(-1).s,anchor=snapshot(ui.s,h=>h.lane===1&&h.step===4);
    const patterns=new Set();
    for(let i=0;i<24;i++){
        const before=pattern(ui.s);press('generate');const after=pattern(io.at(-1).s);
        assert.notEqual(before,after);patterns.add(after);
        assert.equal(snapshot(ui.s,h=>h.lane===1&&h.step===4),anchor);
    }
    assert.equal(patterns.size,24);assert.match(ui.message,/steps added/);
    const generated=io.at(-1).s;
    assert.notEqual(pattern(initial),pattern(generated));
    assert.notEqual(snapshot(initial,h=>h.step>=16),snapshot(generated,h=>h.step>=16));
    const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'recast-scope-'));
    try{
        const original=await A.render(initial,path.join(temporary,'original'),{passes:[0]});
        const next=await A.render(generated,path.join(temporary,'new'),{passes:[0]});
        assert.equal(next.missing.length,0);const audio=fs.readFileSync(next.files[0]);assert(audio.subarray(44).some(v=>v));
        assert.notEqual(Buffer.compare(fs.readFileSync(original.files[0]),audio),0);
    }finally{fs.rmSync(temporary,{recursive:true,force:true});}
    const beforeBar=snapshot(ui.s,h=>h.step<16);press('allbar');assert.equal(ui.follow,false);layout();assert(painted.has('Redraw bar'));
    press('generate');assert.equal(snapshot(ui.s,h=>h.step<16),beforeBar);
    press('clear');const start=press('cell',cell(3,19)),end=zone('cell',cell(3,26));up(end);
    assert.equal(ui.currentArea().start,19);assert.equal(ui.currentArea().end,27);
    const outside=h=>h.lane!==3||h.step<19||h.step>=27,kept=snapshot(ui.s,outside);press('generate');assert.equal(snapshot(ui.s,outside),kept);
    press('clear');up(press('cell',cell(4,28),1));assert.equal(ui.currentArea().start,28);assert.equal(ui.redrawLabel(),'Redraw range');
    press('target');press('pick',z=>z.data===0);assert.equal(ui.currentArea(),null);
    press('target');press('pick',z=>z.data===1);assert.equal(ui.currentArea().lane,4);
    up(press('cell',cell(4,28)));assert.equal(ui.redrawLabel(),'Redraw lane');
    press('target');press('pick',z=>z.data===3);assert.equal(ui.currentArea().end,29);
    ui.s.lanes[4].keep=true;const count=io.length;press('generate');assert.equal(io.length,count);assert.match(ui.message,/held or protected/);
    console.log('PASS: inspect → follow → New phrase produced 24 distinct whole patterns, changed playback WAV, retained locks, and respected drag, bar and explicit single-step scopes.');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
