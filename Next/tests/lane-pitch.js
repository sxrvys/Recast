'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const device=path.resolve(process.argv[2]||path.join(__dirname,'../dist/Recast Next'));
const prefix='rcn-'+JSON.parse(fs.readFileSync(path.join(device,'build-info.json'))).build+'-';
const load=name=>require(path.join(device,prefix+name+'.js'));
const P=load('phrase'),A=load('audio'),session=load('session'),worker=load('worker');
const messages=[],noop=()=>{},ui=vm.createContext({mgraphics:new Proxy({},{get:()=>noop}),Dict:class{parse(){}},
    patcher:{getnamed:()=>({message:noop}),bringtofront:noop},outlet:(_,route,...args)=>messages.push([route,...args])});
ui.include=f=>vm.runInContext(fs.readFileSync(path.join(device,f),'utf8'),ui);ui.include(prefix+'editor.js');
function click(id,data){ui.paint();const z=ui.controls.find(c=>c.id===id&&(data===undefined||c.data===data));assert(z,id);ui.onclick(z.x+3,z.y+3,1,0,0);}
function choose(id,label){click(id);const i=ui.menu.items.indexOf(label);assert(i>=0,label);click('pick',i);}
function hz(file,t){
    const pcm=fs.readFileSync(file),first=Math.round(t*A.SR),n=Math.round(.25*A.SR),rises=[];
    for(let i=first+1;i<first+n;i++){
        const a=pcm.readInt16LE(40+4*i),b=pcm.readInt16LE(44+4*i);
        if(a<=0&&b>0)rises.push(i-1-a/(b-a));
    }
    return Math.round((rises.length-1)*A.SR/(rises.at(-1)-rises[0]));
}
async function run(dir){
    const file=path.join(dir,'A tone.wav'),frames=A.SR,pcm=Buffer.alloc(frames*4);
    for(let i=0;i<frames;i++){const v=Math.round(5000*Math.sin(i*2*Math.PI*220/A.SR));pcm.writeInt16LE(v,i*4);pcm.writeInt16LE(v,i*4+2);}
    fs.writeFileSync(file,Buffer.concat([A.header(frames),pcm]));
    const s=P.session([file,file]);s.bars=1;s.tempo=120;s.swing=s.drift=0;s.lanes[1].keep=true;
    s.hits=[P.hit(0,0,100),P.hit(1,0,100),P.hit(1,8,100)];s.hits.forEach(h=>h.gate=4);s.hits[2].pitch=12;
    delete s.lanes[1].pitch;session.validate(s);ui.engine('hello',JSON.stringify({kit:[file,file]}));ui.replaceSession(s);
    const rhythm=JSON.stringify(s.hits),midi=worker.midi(s,0);
    click('lane',1);click('pitchUp');assert.equal(ui.s.lanes[1].pitch,1);click('pitchDown');assert.equal(ui.s.lanes[1].pitch,0);
    choose('lanePitch','Type value…');ui.exactval(-11.75);assert.equal(ui.s.lanes[1].pitch,-11.75);
    click('undo');assert.equal(ui.s.lanes[1].pitch,0);click('redo');assert.equal(ui.s.lanes[1].pitch,-11.75);
    choose('lanePitch','-12 st');assert(ui.fastRender);assert.equal(ui.s.lanes[1].pitch,-12);assert.equal(ui.s.lanes[0].pitch,0);
    assert.equal(JSON.stringify(ui.s.hits),rhythm);const scene=session.read(JSON.parse(JSON.stringify(ui.s)));
    assert.equal(scene.lanes[1].pitch,-12);assert.deepEqual(worker.midi(scene,0),midi);
    ui.pads=[null,{ms:1000,gain:1}];ui.incoming(38,100);
    const dispatch=messages.filter(([k])=>k==='midivoice').at(-1);assert.equal(dispatch[5],2000);
    const out=await A.render(scene,path.join(dir,'print'),{passes:[0],stems:true});
    const frequencies=[hz(out.files[1],.05),hz(out.files[2],.05),hz(out.files[2],1.05)];
    [220,110,220].forEach((v,i)=>assert(Math.abs(frequencies[i]-v)<=1));
    choose('lanePitch','Type value…');ui.activeLane(0);ui.exactval(-4);assert.equal(ui.s.lanes[0].pitch,0);
    console.log('PASS: held-lane pitch, cents, undo/redo, session recall, MIDI pad rate and fixed MIDI assignments. Stem frequencies (reference, lane -12, step +12):',frequencies.join(', '),'Hz.');
}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recast-tuning-'));run(dir).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
