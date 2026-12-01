'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const device=path.resolve(process.argv[2]||path.join(__dirname,'../dist/Recast Next'));
const prefix='rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-';
const load=n=>require(path.join(device,prefix+n+'.js')),P=load('phrase'),A=load('audio'),draw=load('audition').draw;
const kit=['Kick','Snare','Hat','Metal','Relay','Bass'].map(n=>path.join(device,'Starter Kit',n+'.wav'));
function leadTests(){
    for(const lane of [3,4]){
        for(let seed=0;seed<32;seed++){
            function backing(shift){
                const s=P.session(kit);s.seed=seed*817;s.style=5;s.lanes[lane].keep=seed%2===0;
                s.lanes[2].chokes=lane;s.lanes[0].keep=true;s.locks=[{lane:1,start:6,end:8}];
                s.hits=[P.hit(2,7,70),P.hit(0,0,110),P.hit(1,7,65),...[4,12,20,28].map(k=>
                    ({...P.hit(lane,k+shift,101),offset:.13,gate:3,reverse:true,seed:273+k}))];
                s.interruptions=[{start:3,end:7,lane,depth:.8,every:2,shape:'Fade in',generated:true}];
                const before=P.clone(s),unchanged=h=>h.lane===lane||h.lane===2||h.lane===0||h.lane===1&&h.step===7;
                assert(P.buildAround(s,lane));assert.deepEqual(s.lanes,before.lanes);
                const kept=v=>v.hits.filter(unchanged).sort((a,b)=>a.step-b.step||a.lane-b.lane);
                assert.deepEqual(kept(s),kept(before));
                for(let p=0;p<4;p++)assert.deepEqual(P.resolve(s,p).filter(e=>e.lane===lane),P.resolve(before,p).filter(e=>e.lane===lane));
                assert(s.interruptions.some(v=>JSON.stringify(v)===JSON.stringify(before.interruptions[0])));
                assert(s.hits.filter(h=>h.answerTo).every(h=>P.cueFor(s,h)));
                return s.hits.filter(h=>!unchanged(h)).map(h=>[h.lane,h.step]);
            }
            assert.notDeepEqual(backing(0),backing(2));
        }
    }
    const empty=P.session(kit),snapshot=P.clone(empty);assert.equal(P.buildAround(empty,4),false);assert.deepEqual(empty,snapshot);
}
function episodeTests(){
    const s=P.session(kit);s.frequency=.65;s.severity=.8;
    s.hits=[0,4,8,12,16,20,24,28].map(k=>P.hit(k%8?1:0,k,111));
    for(let i=0;i<32;i++){s.hits.push(P.hit(2,i,71));if(i%2)s.hits.push(P.hit(3,i,74));}
    const manual=s.hits.find(h=>h.lane===2&&h.step===19);P.editSequence(manual,[{type:'Reverse'}]);
    s.locks=[{lane:null,start:28,end:32}];const area={lane:null,start:16,end:32};
    const count=s.hits.length;let checked=0;
    for(let i=0;i<120;i++){
        const episodes=P.damage(s,area);assert.equal(s.hits.length,count);
        for(const {setup,burst,landing,end,start} of episodes){
            assert(setup.step<burst.step&&burst.step<landing.step);assert.equal(setup.every,burst.every);
            assert.equal(setup.gesture,'Drop');assert(!landing.generatedGesture);
            assert(!s.interruptions.some(v=>v.start<end&&v.end>start));
            assert(!s.hits.some(h=>h!==burst&&h!==setup&&h.step>=start&&h.step<end&&h.generatedGesture));
            const heard=P.resolve(s,burst.every-1);
            assert(!heard.some(e=>e.lane===setup.lane&&e.step===setup.step));
            assert(heard.filter(e=>e.lane===burst.lane&&e.step===burst.step).length>=2);
            assert(heard.some(e=>e.lane===landing.lane&&e.step===landing.step));checked++;
        }
        assert(s.hits.filter(h=>h.step<16||h.step>=28).every(h=>!h.generatedGesture));
        assert.deepEqual(manual.ops,[{type:'Reverse'}]);
    }
    assert(checked>30);s.frequency=0;assert.deepEqual(P.damage(s,area),[]);
    assert(!s.hits.some(h=>h.generatedGesture));console.log('Checked '+checked+' setup/burst/landing episodes in resolved playback.');
}
async function matchTests(tmp){
    const rate=16000;
    function tone(name,freq,decay){
        const f=path.join(tmp,name+'.wav'),pcm=Buffer.alloc(rate*4);
        for(let i=0;i<rate;i++){const t=i/rate,v=Math.round(18000*Math.exp(-decay*t)*Math.sin(2*Math.PI*t*freq));
            pcm.writeInt16LE(v,i*4);pcm.writeInt16LE(v,i*4+2);}
        fs.writeFileSync(f,Buffer.concat([A.header(rate,rate),pcm]));return f;
    }
    const ref=tone('reference',190,22),near=tone('close',192,22),tail=tone('long',191,1),wild=tone('other',3300,3);
    const pad={path:ref},pool={sources:name=>{assert.equal(name,'My palette');return [near,tail,wild,ref];}};
    const items=await draw({mode:'sounds',palette:'My palette',reference:pad,pinned:[null,pad,null,null]},pool);
    assert.deepEqual(items.map(c=>c&&c.path),[near,null,tail,wild]);
    assert.deepEqual(items.map(c=>c&&c.matchRole),['Near',null,'Different tail','Wildcard']);
    const reel=path.join(tmp,'reel.wav'),parts=[ref,near,tail,wild,near,ref,tail,wild].map(f=>fs.readFileSync(f).subarray(44));
    fs.writeFileSync(reel,Buffer.concat([A.header(rate*parts.length,rate),...parts]));
    const originals=await draw({mode:'cuts',file:reel},pool),pin=originals[0];
    const cuts=await draw({mode:'cuts',file:reel,reference:pin,pinned:[pin]},pool);
    assert.equal(cuts[0],null);assert(cuts.slice(1).every(c=>c.path===reel&&c.cut.end>c.cut.start));
    assert.deepEqual(cuts.slice(1).map(c=>c.matchRole),['Near','Different tail','Wildcard']);
    await assert.rejects(draw({mode:'sounds',palette:'My palette',reference:pad,pinned:[pad]}, {sources:()=>[ref]}),/No other readable/);
}
function editor(){
    const noop=()=>{},requests=[],ui=vm.createContext({mgraphics:new Proxy({},{get:()=>noop}),patcher:{getnamed:()=>({message:noop}),bringtofront:noop},
        Dict:class{parse(){}},outlet:(_,r,c,v)=>{if(r==='cmd')requests.push([c,JSON.parse(v)]);},arrayfromargs:a=>Array.from(a)});
    ui.include=f=>vm.runInContext(fs.readFileSync(path.join(device,f),'utf8'),ui);ui.include(prefix+'editor.js');ui.deferred=fn=>fn();
    const click=(id,data)=>ui.doAction({id,data,x:10,y:10,w:20,h:20},0,0);
    const last=c=>requests.filter(a=>a[0]===c).at(-1)[1];
    ui.engine('hello',JSON.stringify({kit}));click('output');assert.match(ui.menu.heading,/Play one full/);assert.equal(ui.menu.items.length,0);click('dismiss');
    ui.lastPass={id:73,pass:1,bars:2,epoch:ui.sessionEpoch};click('output');assert.match(ui.menu.heading,/Last complete pass · pass 2/);
    ui.lastPass={id:102,pass:3,bars:2,epoch:ui.sessionEpoch};ui.maintain();assert(last('retain').ids.includes(73));
    click('pick',1);assert(last('retain').ids.includes(73));ui.exportpath('Macintosh HD:/tmp/Chosen');
    assert.equal(last('capture').id,73);assert.equal(last('capture').pass,1);assert(!last('retain').ids.includes(73));
    ui.s.takes=[{name:'Held voice',pass:2,bars:2,folder:'/takes/held'}];ui.chooseTake(ui.s.takes[0]);click('output');
    assert.match(ui.menu.heading,/Take 1 · Held voice · pass 3/);click('pick',4);assert.equal(last('capture').archive,'/takes/held');assert.equal(last('capture').pass,2);
    const before=JSON.stringify(ui.s);ui.activeLane(0);click('buildAround');assert.notEqual(JSON.stringify(ui.s),before);click('undo');assert.equal(JSON.stringify(ui.s),before);
}
(async()=>{leadTests();episodeTests();editor();const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'recast-related-'));
    try{await matchTests(tmp);}finally{fs.rmSync(tmp,{recursive:true,force:true});}
    console.log('PASS: 64 matched lead pairs, holds and choke routing, episode playback, sound and cut matching, and frozen export selection.');
})().catch(e=>{console.error(e);process.exitCode=1;});
