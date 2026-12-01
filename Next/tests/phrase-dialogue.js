'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const device=path.resolve(process.argv[2]||path.join(__dirname,'../dist/Recast Next'));
const prefix='rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-';
const load=n=>require(path.join(device,prefix+n+'.js')),P=load('phrase'),A=load('audio'),S=load('session'),W=load('worker');
const kit=['Kick','Snare','Hat','Metal','Relay','Bass'].map(n=>path.join(device,'Starter Kit',n+'.wav'));
const signature=s=>JSON.stringify([0,1,2,3].map(p=>P.resolve(s,p)));
function uiTest(){
    const noop=()=>{},u=vm.createContext({mgraphics:new Proxy({},{get:()=>noop}),patcher:{getnamed:()=>({message:noop}),bringtofront:noop},
        outlet:noop,Dict:class{parse(){}},arrayfromargs:a=>Array.from(a)});
    u.include=f=>vm.runInContext(fs.readFileSync(path.join(device,f),'utf8'),u);
    u.include(prefix+'editor.js');u.engine('hello',JSON.stringify({kit}));
    function click(id,data){
        u.paint();const c=u.controls.find(z=>z.id===id&&(data===undefined||z.data===data));assert(c,id+' unavailable');
        u.onclick(c.x+2,c.y+2,1,0,0);return c;
    }
    for(let seed=0;seed<28;seed++){
        const s=P.session(kit);s.bars=4;s.style=seed%7;s.seed=seed*137;s.lanes[0].keep=true;s.hits=[P.hit(0,0,111)];P.phrase(s);P.damage(s);
        u.replaceSession(s);const original=signature(s);click('compare');const first=u.comparison.map(signature);
        click('pick',5);assert.equal(u.chosen,0);assert.equal(u.menu.items.length,6);
        assert(u.comparison.every((v,i)=>signature(v)!==first[i]));assert.equal(signature(u.s),original);
        click('pick',2);const expected=signature(u.heardState());click('compare');click('pick',4);
        assert.equal(signature(u.s),expected);click('undo');assert.equal(signature(u.s),original);
    }
    const s=P.session(kit);s.seed=1;s.lanes[3].keep=true;s.hits=[0,3,5].map((k,i)=>({...P.hit(3,k,[115,63,88][i]),offset:.11,seed:12+i}));
    u.replaceSession(s);u.activeLane(3);click('select');u.paint();
    const cell=k=>u.controls.find(z=>z.id==='cell'&&z.data.lane===3&&z.data.step===k);
    let c=cell(0);u.onclick(c.x+4,c.y+5,1,0,0);c=cell(5);u.ondrag(c.x+4,c.y+5,1);u.ondrag(c.x+4,c.y+5,0);
    assert.equal(u.fieldSteps().length,3);click('answerThis');const choice=u.menu.items.findIndex(t=>t.startsWith('Voice'));assert(choice>=0);
    click('pick',choice);assert.equal(u.lane,4);assert.equal(u.bar,1);assert.equal(u.s.hits.length,6);
    assert.deepEqual(Array.from(u.s.hits.filter(h=>h.lane===4),h=>h.step),[16,19,21]);
    assert(u.s.hits.filter(h=>h.lane===4).every(h=>P.cueFor(u.s,h)&&h.offset===.11));
    click('undo');assert.equal(u.s.hits.length,3);console.log('28 three-way redraws changed all four-pass event sequences; preview/keep/undo and grid-drag replies passed.');
}
function constraints(){
    const s=P.session(kit);s.bars=1;s.hits=[12,14,15].map((k,i)=>({...P.hit(3,k,112-i*16),seed:k}));s.locks=[{lane:4,start:0,end:5}];
    const call=s.hits.slice();
    P.editSequence(call[0],[{type:'Triplet'}]);
    const original=JSON.stringify(call);
    const r=P.answerThis(s,call,4);assert.deepEqual(r.hits.map(h=>h.step-r.hits[0].step),[0,2]);
    assert(r.hits.every(h=>h.step>=5&&h.step<12));assert.equal(r.hits[0].ops[0].type,'Triplet');
    const saved=S.read(P.clone(s));assert(saved.hits.filter(h=>h.answerTo).every(h=>P.cueFor(saved,h)));assert.equal(JSON.stringify(call),original);
    s.locks=[{lane:4,start:0,end:16}];const locked=JSON.stringify(s);assert(P.answerThis(s,call,4).error);assert.equal(JSON.stringify(s),locked);
    s.lanes[4].keep=true;assert(P.answerThis(s,call,4).error);assert(P.answerThis(s,call,3).error);
}
async function seamAudio(tmp){
    const file=path.join(tmp,'Archival tail.wav'),rate=A.SR,b=Buffer.alloc(rate*2*4);
    for(let i=0;i<rate*2;i++){const v=Math.round((4000+3000*i/(2*rate))*Math.sin(i*.073+i*i*.0000002));
        b.writeInt16LE(v,i*4);b.writeInt16LE(-v,i*4+2);}
    fs.writeFileSync(file,Buffer.concat([A.header(rate*2,rate),b]));
    const s=P.session(kit);s.bars=1;s.tempo=120;s.drift=0;s.frequency=.92;s.severity=.76;
    s.lanes[4].sounds=[file];s.lanes[4].from='start';
    s.hits=[{...P.hit(1,4,112),seed:38},{...P.hit(4,14,102),gate:1,seed:782}];
    let carry;
    for(let i=0;i<150&&!carry;i++){const es=P.damage(s);carry=es.find(e=>e.seam==='carry'&&e.burst.every===2);}
    assert(carry);assert.equal(s.hits.length,2);
    function voice(p){return P.resolve(s,p).filter(e=>e.lane===4);}
    for(const [p,following] of [[1,2],[3,0]]){
        const tail=voice(p).find(e=>!e.elapsed),head=voice(following).find(e=>e.elapsed);assert(tail.reverse&&head.reverse);
        assert.equal(head.at,0);assert.equal(head.path,tail.path);assert.equal(head.sourceGate,tail.sourceGate);assert.equal(head.elapsed,tail.gate);
        const snare=P.resolve(s,following).find(e=>e.lane===1);assert.equal(head.gate,snare.at);
        assert(!voice(p).some(e=>e.elapsed));assert(!voice(following).find(e=>!e.elapsed).sourceGate);
    }
    const rendered=await A.render(s,path.join(tmp,'loop'),{passes:[3,0],stems:true});
    const ref=P.clone(s);ref.bars=2;ref.hits=[{...P.hit(4,14,102),seed:782,gate:6,reverse:true},{...P.hit(1,20,112),seed:38}];
    const baseline=await A.render(ref,path.join(tmp,'continuous'),{passes:[0],stems:true});
    const from=44+(rendered.frames-20)*4,to=44+(rendered.frames+Math.round(rate*.5))*4;
    const chunk=result=>fs.readFileSync(result.files[5]).subarray(from,to);
    assert.deepEqual(chunk(rendered),chunk(baseline));assert(chunk(rendered).some(Boolean));
    const solo=await A.render(s,path.join(tmp,'single'),{passes:[0],stems:true});
    assert.deepEqual(fs.readFileSync(solo.files[0]).subarray(44),fs.readFileSync(rendered.files[0]).subarray(44+rendered.frames*4));
    assert(W.midi(s,0).includes(Buffer.from([0,0x99,46,102])));assert.deepEqual(signature(S.read(P.clone(s))),signature(s));
    const g=P.clone(s);g.frequency=0;P.damage(g);assert(!g.hits.some(h=>h.loopTo));assert(!P.resolve(g,0).some(e=>e.elapsed));
    const locked=P.clone(s);locked.hits=locked.hits.map(h=>P.hit(h.lane,h.step,100));locked.locks=[{lane:4,start:0,end:4}];
    for(let i=0;i<48;i++)assert(!P.damage(locked).some(e=>e.seam==='carry'));
    const breath=P.session(kit);breath.bars=1;breath.frequency=1;breath.hits=[P.hit(0,0,115),P.hit(2,15,74)];let found=0;
    for(let i=0;i<48;i++){const e=P.damage(breath).find(e=>e.seam==='breath');if(e){found++;assert(!breath.hits[0].generatedGesture);assert(['Drop','Choke'].includes(e.setup.gesture));}}
    assert(found>8);console.log('Verified continuous reversed PCM across pass 4 → 1, individual pass export, MIDI boundary trigger, recovery beat, scope and recall.');
}
(async()=>{uiTest();constraints();const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'recast-dialogue-'));
    try{await seamAudio(tmp);}finally{fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
