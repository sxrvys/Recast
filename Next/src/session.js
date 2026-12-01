'use strict';
const P=require('./phrase.js');
function validate(s){
    if(!s||s.format!=='Recast Phrase'||s.version!==1||!Array.isArray(s.lanes)||s.lanes.length<1||s.lanes.length>24||!Array.isArray(s.hits)||s.hits.length>20000)throw Error('Unsupported Recast phrase file.');
    const finite=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
    if(!Number.isInteger(s.bars)||!finite(s.bars,1,16)||!finite(s.tempo,30,300)||!Number.isInteger(s.style)||!finite(s.style,0,P.styles.length-1))throw Error('Invalid phrase timing or style.');
    for(const k of ['density','swing','drift','frequency','severity'])if(!finite(s[k],0,1))throw Error('Invalid '+k);
    if(!Array.isArray(s.locks)||s.locks.some(l=>!l||!finite(l.start,0,s.bars*16)||!finite(l.end,l.start,s.bars*16)||(l.lane!=null&&(!Number.isInteger(l.lane)||!s.lanes[l.lane]))))throw Error('Invalid protected passage.');
    const pitches=new Set();
    for(const l of s.lanes){if(!l||typeof l.name!=='string'||!Array.isArray(l.sounds)||l.sounds.some(f=>typeof f!=='string')||!Number.isInteger(l.note)||!finite(l.note,0,127)||pitches.has(l.note)||!finite(l.volume,0,2)||!finite(l.pan,-1,1))throw Error('Invalid lane or duplicate MIDI note.');pitches.add(l.note);}
    for(const h of s.hits){if(!Number.isInteger(h.lane)||!s.lanes[h.lane]||!finite(h.step,0,s.bars*16-Number.EPSILON)||h.step>=s.bars*16||!finite(h.velocity,1,127)||!finite(h.gate,.001,256)||!finite(h.pitch,-60,60)||!P.gestures.includes(h.gesture))throw Error('Invalid step in phrase.');}
    for(const h of s.hits)if(h.loopTo&&(!Number.isInteger(h.loopTo.lane)||!s.lanes[h.loopTo.lane]||
        !finite(h.loopTo.step,0,255.99999)))throw Error('Invalid loop landing.');
    if(s.interruptions!=null&&(!Array.isArray(s.interruptions)||s.interruptions.length>8192||s.interruptions.some(r=>!r||!P.shapes.includes(r.shape)||
        !finite(r.start,0,s.bars*16)||!finite(r.end,r.start,s.bars*16)||r.end===r.start||!finite(r.depth,0,1)||
        ![1,2,4].includes(r.every||1)||!(r.lane===null||Number.isInteger(r.lane)&&s.lanes[r.lane]))))throw Error('Invalid drawn interruption.');
    for(const l of s.lanes){
        const tray=l.auditionTray;
        if(tray!=null&&(typeof tray!=='object'||['sounds','cuts'].some(mode=>tray[mode]!=null&&
            (!Array.isArray(tray[mode])||tray[mode].length!==4||tray[mode].some(v=>v!=null&&
            (typeof v.path!=='string'||!finite(v.seconds,0,1e9)||!finite(v.gain,0,4)||!Array.isArray(v.wave)||v.wave.length!==32||
            v.wave.some(n=>!finite(n,0,1))||v.cut&&(!finite(v.cut.start,0,1e12)||!finite(v.cut.end,v.cut.start+.001,1e12))))))))throw Error('Invalid pinned audition pad.');
        if(l.sampleSlots!=null&&(!Array.isArray(l.sampleSlots)||l.sampleSlots.length!==l.sounds.length||l.sampleSlots.some((v,i)=>
            !v||v.path!==l.sounds[i]||!finite(v.gain,0,4)||v.cut&&(!finite(v.cut.start,0,1e12)||!finite(v.cut.end,v.cut.start+.001,1e12)))))throw Error('Invalid sample pool entry.');
        if(l.job!=null&&!P.jobs.includes(l.job))throw Error('Unknown lane job.');
        if(l.regions!=null&&(typeof l.regions!=='object'||Object.values(l.regions).some(r=>!r||!finite(r.start,0,1e12)||!finite(r.end,r.start+.001,1e12))))throw Error('Invalid source cut.');
    }
    for(const h of s.hits)if(h.ops!=null&&(!Array.isArray(h.ops)||h.ops.length>4||
        h.ops.filter(o=>o&&['Double','Triplet','Rush','Stumble'].includes(o.type)).length>1||
        h.ops.some(o=>!o||!P.operations.includes(o.type)||o.length!=null&&!finite(o.length,.01,16)||o.chance!=null&&!finite(o.chance,0,1))))throw Error('Invalid gesture chain.');
    return s;
}
function read(data){
    if(data.format)return validate(data);
    if(!Array.isArray(data.events)||!Array.isArray(data.paths)||!data.collage)throw Error('Choose a Recast phrase or collage session.');
    const s=P.session(),dl=data.collage.lanes||[];
    s.bars=data.bars;s.tempo=data.tempo;
    const count=Math.max(6,dl.length,...data.events.map(h=>h.role+1));
    for(let i=0;i<count;i++){
        const old=dl[i]||{},extra=(data.extraInstruments||[])[i-6]||{};
        const l=P.lane(i<6?P.roles[i]:extra.name||'Layer '+(i+1),i<6?P.notes[i]:extra.note||127-(i-6),old.sources&&old.sources.length?old.sources:[data.paths[i+1]||extra.path].filter(Boolean));
        l.mute=!!old.mute;l.solo=!!old.solo;l.keep=!!(old.locked||(data.roleLocks||[])[i]);l.volume=P.clamp(old.gain==null?.85:old.gain,0,2);s.lanes[i]=l;
    }
    for(const e of data.events){
        const h=P.hit(e.role,e.beat*4,e.velocity),src=e.source||e.frozen||{};
        if(h.step>=s.bars*16||h.step<0)continue;
        h.path=e.collagePath||(data.archivePaths||[])[src.index-7];h.fixed=true;h.pitch=e.pitch||0;h.reverse=!!e.reverse;
        h.start=Math.min(src.a||0,src.z||0);h.end=Math.max(src.a||0,src.z||0);h.gate=P.clamp((e.durationBeats||((src.dur||100)*s.tempo/60000))*4,.01,256);
        if(!s.lanes[h.lane].sounds.length&&h.path)s.lanes[h.lane].sounds=[h.path];
        s.hits.push(h);
    }
    s.locks=(data.ranges||[]).map(r=>({lane:null,start:r[0]*4,end:r[1]*4}));
    return validate(s);
}
module.exports={read,validate};
