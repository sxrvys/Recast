'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const P=require('../src/phrase'), A=require('../src/audio'), S=require('../src/session');
function spread(){
    const s=P.session();s.style=5;
    const shapes=new Set();let pickup=0;
    for(let i=0;i<128;i++){
        P.phrase(s);const row=s.hits.filter(h=>h.lane===1&&h.step<16).map(h=>h.step);
        shapes.add(row.join(','));if(row.includes(4)&&row.includes(15))pickup++;
    }
    assert(shapes.size>35);assert(pickup>0&&pickup<80);
    s.lanes[1].keep=true;s.hits=s.hits.filter(h=>h.lane!==1);
    s.hits.push(P.hit(1,5,117),P.hit(1,21,117));s.lanes[4].job='Answer';
    P.phrase(s,{lane:4,start:0,end:32});
    const reply=s.hits.filter(h=>h.lane===4&&h.step<16);assert(reply.length);assert([6,7,8,10].includes(reply[0].step));
    assert.deepEqual(s.hits.filter(h=>h.lane===1).map(h=>h.step),[5,21]);
    s.interruptions=[{lane:3,start:6,end:8,depth:.8,every:1,shape:'Fade in'}];const authored=JSON.stringify(s.interruptions[0]);
    s.frequency=1;P.damage(s,{lane:4,start:16,end:32});assert.equal(JSON.stringify(s.interruptions[0]),authored);
    assert(s.interruptions.slice(1).every(r=>r.lane===4&&r.start>=16&&r.end<=32));
    console.log('Chopped break, 128 draws:',shapes.size,'first-bar snare patterns;',pickup,'with both beat two and the final sixteenth.');
}
async function signal(){
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'recast-region-'));try{
        const file=path.join(temp,'sustain.wav'),frames=A.SR*2,data=Buffer.alloc(frames*4);
        for(let i=0;i<frames;i++){const v=Math.round(11000+6000*Math.sin(i*.00025));data.writeInt16LE(v,4*i);data.writeInt16LE(v,4*i+2);}
        fs.writeFileSync(file,Buffer.concat([A.header(frames),data]));const s=P.session([file,file]);s.bars=1;s.tempo=120;s.drift=0;
        const h=P.hit(0,0,110),h2=P.hit(1,0,76);h.gate=h2.gate=16;s.hits=[h,h2];
        const gainAt=(buf,t)=>buf.readInt16LE(44+Math.round(A.SR*t)*4);
        const base=await A.render(s,path.join(temp,'base'),{passes:[0],stems:true}),reference=base.files.map(f=>fs.readFileSync(f));
        for(const shape of P.shapes){
            s.interruptions=[{lane:0,start:4,end:8,shape,depth:1,every:2}];
            const out=await A.render(s,path.join(temp,shape),{passes:[0,1],stems:true});
            const [mix,first,second]=out.files.map(f=>fs.readFileSync(f));
            assert.deepEqual(first.subarray(44,44+frames*4),reference[1].subarray(44));
            assert.deepEqual(second.subarray(44+frames*4),reference[2].subarray(44));
            assert.equal(gainAt(first,2.3),gainAt(reference[1],.3));assert.equal(gainAt(first,3.2),gainAt(reference[1],1.2));
            const ratios=[.55,.625,.72,.83,.94].map(t=>gainAt(first,2+t)/gainAt(reference[1],t));
            if(shape==='Mute')assert(ratios.every(n=>n===0));
            if(shape==='Fade in')assert(ratios[4]>ratios[0]+.6);
            if(shape==='Fade out')assert(ratios[0]>ratios[4]+.6);
            if(shape==='Stutter')assert(Math.max(...ratios)-Math.min(...ratios)>.8);
            for(let i=44;i<mix.length;i+=2)assert.equal(mix.readInt16LE(i),first.readInt16LE(i)+second.readInt16LE(i));
        }
        s.interruptions=[{lane:null,start:4,end:8,shape:'Mute',depth:1,every:1}];const all=await A.render(s,path.join(temp,'all'),{passes:[0]});
        assert.equal(gainAt(fs.readFileSync(all.files[0]),.8),0);assert(gainAt(fs.readFileSync(all.files[0]),1.15)>500);
        P.editSequence(h,[{type:'Triplet'},{type:'Choke',length:.4}]);
        const after=P.resolve(s,0).filter(e=>e.lane===0);
        P.editSequence(h,[{type:'Choke',length:.4},{type:'Triplet'}]);const before=P.resolve(s,0).filter(e=>e.lane===0);
        assert.equal(after.length,2);assert.equal(before.length,3);
        P.editSequence(h,[{type:'Triplet'},{type:'Reverse'}]);assert(P.resolve(s,0).filter(e=>!e.lane)[0].velocity<h.velocity);
        P.editSequence(h,[{type:'Reverse'},{type:'Triplet'}]);assert.equal(P.resolve(s,0).filter(e=>!e.lane)[0].velocity,h.velocity);
        s.lanes[0].regions={[file]:{start:500,end:800}};const event=P.resolve(s,0)[0];assert.equal(event.start,500);assert.equal(event.end,800);
        assert.deepEqual(S.read(JSON.parse(JSON.stringify(s))),s);
        const bad=P.clone(s);bad.hits[0].ops=[{type:'Rush'},{type:'Triplet'}];assert.throws(()=>S.validate(bad));
        assert.equal((await A.overview(file,.4,.6)).length,128);console.log('PASS: protected answer cues, tails, four gain shapes, master mute, order-sensitive actions, source windows, recall and exact stereo stem sum.');
    }finally{fs.rmSync(temp,{force:true,recursive:true});}
}
spread();signal().catch(e=>{console.error(e);process.exitCode=1;});
