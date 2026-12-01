'use strict';
const assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os');
const P=require('../src/phrase'),A=require('../src/audio'),S=require('../src/session'),{Library}=require('../src/library'),{extract,midi}=require('../src/worker');
const root=path.resolve(__dirname,'..'),kit=path.join(root,'dist','Recast Next','Starter Kit');
async function main(){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recast-check-'));
    try{
        const sounds=['Kick','Snare','Hat','Metal','Relay','Bass'].map(n=>path.join(kit,n+'.wav'));
        const s=P.session(sounds),seq=new Set();
        for(let i=0;i<90;i++){s.style=i%P.styles.length;P.phrase(s);S.validate(s);seq.add(s.hits.map(h=>h.lane+'-'+h.step).join(','));}
        assert(seq.size>80);s.locks=[{lane:0,start:0,end:32}];const original=P.clone(s.hits.filter(h=>h.lane===0));
        const keepEvents=P.resolve(s,3).filter(h=>h.lane===0);P.phrase(s,{lane:3,start:16,end:32},true);assert.deepEqual(original,s.hits.filter(h=>h.lane===0));assert.deepEqual(keepEvents,P.resolve(s,3).filter(h=>h.lane===0));
        for(let i=0;i<60;i++)P.damage(s);assert(P.resolve(s,3).length<=s.hits.length*4);
        const t=P.session(sounds);t.bars=1;t.tempo=120;t.drift=0;const h=P.hit(0,0,92);h.gesture='Triplet';h.every=4;t.hits=[h,P.hit(1,4,119)];
        assert.deepEqual([0,1,2,3].map(p=>P.resolve(t,p).length),[2,2,2,4]);assert.deepEqual(P.resolve(t,3),P.resolve(t,3));
        const result=await A.render(t,dir,{stems:true});assert.deepEqual(result.missing,[]);const [mix,...stems]=result.files.map(f=>fs.readFileSync(f));
        let peak=0;for(let i=44;i<mix.length;i+=2){const v=mix.readInt16LE(i);peak=Math.max(peak,Math.abs(v));assert.equal(v,stems.reduce((sum,b)=>sum+b.readInt16LE(i),0));}assert(peak>500);
        const clip=path.join(dir,'clip.wav');await extract(result.files[0],clip,result.frames*3,result.frames);assert.deepEqual(fs.readFileSync(clip).subarray(44),mix.subarray(44+result.frames*3*4));
        const mf=midi(t,3);assert.equal(mf.toString('ascii',0,4),'MThd');assert(mf.includes(Buffer.from([0x99,36,92])));
        const lib=new Library(kit,{palettes:[{name:'Test',roots:[kit]}]}, {},[]);await lib.refresh();assert.equal(lib.sources('Test').length,6);assert.equal(lib.list({palette:'Test',query:'snare'}).rows[0].n,'Snare.wav');
        assert.notEqual(lib.draw('Test',[sounds[0]]),sounds[0]);const bad=P.clone(t);bad.lanes[1].note=36;assert.throws(()=>S.validate(bad));
        console.log('PASS: 90 generations, scoped/frozen anchor timing, bounded damage, fourth-pass triplet, MIDI pitches, library scope, byte-exact capture and stereo stem sum.');
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
