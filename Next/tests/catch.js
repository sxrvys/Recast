'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const P=require('../src/phrase'),A=require('../src/audio'),S=require('../src/session'),worker=require('../src/worker');
function checkLinks(){
    const s=P.session();s.bars=4;s.lanes[1].keep=true;s.lanes[4].job='Answer';
    s.hits=[0,1,2,3].map((b)=>Object.assign(P.hit(1,b*16+15,111),{seed:200+b}));
    let crossings=0;
    for(let draw=0;draw<20;draw++){
        P.phrase(s,{lane:4,start:0,end:64});const answers=s.hits.filter(h=>h.lane===4);assert(answers.length>=4);
        for(const h of answers){
            const cue=P.cueFor(s,h);assert(cue&&cue.lane===1);
            const lag=(h.step-cue.step+64)%64;assert(lag>=1&&lag<=10);
            if(h.step<cue.step)crossings++;
        }
    }
    assert(crossings>0);
    const saved=S.read(JSON.parse(JSON.stringify(s))),h=saved.hits.find(h=>h.answerTo),cue=P.cueFor(saved,h);
    assert(cue);saved.hits.splice(saved.hits.indexOf(cue),1);assert.equal(P.cueFor(saved,h),null);
    saved.hits.push(Object.assign(P.hit(1,cue.step,110),{seed:782}));assert.equal(P.cueFor(saved,h),null);
    assert.equal(P.cueFor(saved,P.hit(4,3,100)),null);
    console.log('PASS: answer identity across bar and loop boundaries, reload and deleted/replaced sources.');
}
async function checkTake(){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recast-catch-'));try{
        const audioPath=path.join(dir,'click.wav'),pcm=Buffer.alloc(A.SR*4);
        for(let i=0;i<A.SR;i++){const v=Math.round(2200*Math.cos(i*.2));pcm.writeInt16LE(v,i*4);pcm.writeInt16LE(v,i*4+2);}
        fs.writeFileSync(audioPath,Buffer.concat([A.header(A.SR),pcm]));
        const s=P.session([audioPath,audioPath]);s.tempo=180;s.bars=1;
        s.hits=[P.hit(0,0,110),P.hit(1,4,100),P.hit(0,8,83)];
        P.editSequence(s.hits[1],[{type:'Triplet'}]);s.hits[1].every=2;
        const events=[];let handle;
        worker.start({addHandler(k,fn){handle=fn;},outlet(_,k,v){events.push({tag:k,...JSON.parse(v)});}},dir);
        const send=(k,data)=>handle(k,JSON.stringify(data)),last=k=>events.filter(e=>e.tag===k).at(-1);
        await send('render',{id:1,s});const deck=last('ready');assert.equal(deck.id,1);
        const altered=P.clone(s);altered.hits=[];await send('retain',{ids:[1,2]});
        const saving=send('capture',{id:1,pass:1,mode:'keep',epoch:0});await send('render',{id:2,s:altered});await saving;
        const caught=last('capture');assert(caught&&caught.id===1);assert.equal(caught.pass,1);
        const bytes=fs.readFileSync(deck.file),mix=fs.readFileSync(caught.files[0]),stride=mix.length-44;
        assert.equal(Buffer.compare(mix.subarray(44),bytes.subarray(44+stride,44+stride*2)),0);
        assert.notEqual(Buffer.compare(mix.subarray(44),bytes.subarray(44,44+stride)),0);
        const midi=fs.readFileSync(path.join(caught.folder,'Phrase.mid'));assert.equal(Buffer.compare(midi,worker.midi(s,1)),0);
        await send('retain',{ids:[2]});await send('takeAudio',{folder:caught.folder,token:3,epoch:0});
        assert.equal(last('takeAudio').path,caught.files[0]);assert.equal(last('takeAudio').token,3);
        await send('capture',{archive:caught.folder,pass:1,mode:'stems',epoch:0});
        for(const [i,f] of last('capture').files.entries())assert.equal(Buffer.compare(fs.readFileSync(f),fs.readFileSync(caught.files[i])),0);
        assert(!last('error'));console.log('PASS: active pass stays byte-exact during regeneration, includes MIDI and stems and auditions after the render is retired.');
    }finally{fs.rmSync(dir,{force:true,recursive:true});}
}
checkLinks();checkTake().catch(e=>{console.error(e);process.exitCode=1;});
