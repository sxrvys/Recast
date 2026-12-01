'use strict';
const audio=require('./audio.js');
const {clamp}=require('./phrase.js');
const cuts=require('./cut-analysis.js');

function shuffle(items){
    for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}
    return items;
}
function describe(data){
    const bins=32,wave=Array(bins).fill(0),frames=data.pcm.length/2;
    let squares=0,peak=0;
    for(let i=0;i<frames;i++){
        const left=data.pcm[2*i],right=data.pcm[2*i+1],v=Math.max(Math.abs(left),Math.abs(right));
        const bin=Math.min(bins-1,Math.floor(i*bins/frames));wave[bin]=Math.max(wave[bin],v);
        squares+=(left*left+right*right)/2;peak=Math.max(peak,v);
    }
    const rms=Math.sqrt(squares/Math.max(1,frames));
    // Compare at modest levels. Bound compensation for quiet archival recordings.
    const gain=peak<.005?1:clamp(Math.min(.18/Math.max(.001,rms),.9/peak),.5,2);
    return {wave:wave.map(v=>Math.round(100*v/Math.max(.01,peak))/100),gain};
}
async function sound(file){
    const m=await audio.info(file),data=await audio.sample(file,0,Math.min(1.25,m.seconds));
    return {path:file,seconds:m.seconds,cut:null,...describe(data)};
}
const soundProfiles=new Map();
async function measure(file){
    const m=await audio.info(file),key=JSON.stringify([file,m.size,m.mtime]);
    if(soundProfiles.has(key))return soundProfiles.get(key);
    const span=Math.min(1.25,m.seconds);
    if(!span)return null;
    const offsets=m.seconds>4?[0,(m.seconds-span)*.5]:[0],samples=[];
    for(const start of offsets){
        const data=await audio.sample(file,start,span),vector=cuts.fingerprint(data);
        if(vector)samples.push(vector);
    }
    const vector=samples.length?samples[0].map((_,i)=>samples.reduce((n,v)=>n+v[i],0)/samples.length):null;
    soundProfiles.set(key,vector);if(soundProfiles.size>384)soundProfiles.delete(soundProfiles.keys().next().value);
    return vector;
}
async function similarSounds(o,lib,cancel){
    const reference=await measure(o.reference.path);
    if(!reference)throw Error('This reference is too quiet to match. Try another pad.');
    const locked=o.pinned||[],skip=new Set([o.reference.path,...locked.filter(Boolean).map(v=>v.path)]);
    const previous=new Set((o.previous||[]).filter(Boolean).map(v=>v.path)),pool=[],fresh=[],old=[];
    for(const f of new Set(lib.sources(o.palette)))if(!skip.has(f))(previous.has(f)?old:fresh).push(f);
    const files=shuffle(fresh).concat(shuffle(old)),items=Array(4).fill(null);
    for(const f of files.slice(0,32)){
        if(cancel())return items;
        try{const vector=await measure(f);if(vector)pool.push({path:f,vector,old:previous.has(f)});}catch(e){/* Skip disconnected or corrupt candidates. */}
        await new Promise(done=>setImmediate(done));
    }
    if(cancel())return items;
    if(!pool.length)throw Error('No other readable, audible sounds in this palette.');
    const roles=cuts.rolesFor(4-locked.filter(Boolean).length);
    for(let i=0;i<4&&!cancel();i++){
        if(locked[i])continue;
        const role=roles.shift();
        for(const c of pool)c.score=cuts.matchScore(reference,c.vector,role);
        pool.sort((a,b)=>Number(a.old)-Number(b.old)||b.score-a.score);
        while(pool.length&&!items[i]&&!cancel()){
            const c=pool.shift();
            try{items[i]={...await sound(c.path),matchRole:role};}catch(e){/* Try the next match if a file disappeared. */}
        }
    }
    return items;
}
async function draw(o,lib,cancel=()=>false){
    const items=Array(4).fill(null),locked=o.pinned||[];
    if(o.mode==='cuts'){
        if(!o.file)throw Error('Choose a recording in Files or assign one to this lane.');
        const meta=await audio.info(o.file),seconds=meta.seconds;
        if(seconds<.08)throw Error('Choose a recording at least 80 ms long for four cuts.');
        const selected=await cuts.choose(o.file,meta,o,cancel);
        for(let i=0;i<4&&!cancel();i++){
            const c=selected[i];if(!c)continue;
            const data=await audio.sample(o.file,c.a,c.b-c.a);
            items[i]={path:o.file,seconds,cut:{start:c.a*1000,end:c.b*1000},character:c.name,similar:c.similar,matchRole:c.matchRole,...describe(data)};
        }
        if(!items.some(Boolean)&&!locked.some(Boolean)&&!cancel())throw Error('No audible cuts found. Choose a different recording.');
    }else if(o.reference){
        return similarSounds(o,lib,cancel);
    }else{
        const skip=new Set(locked.filter(Boolean).map(c=>c.path)),previous=new Set((o.previous||[]).filter(Boolean).map(c=>c.path));
        const available=lib.sources(o.palette).filter(f=>!skip.has(f)),fresh=[],others=[];
        for(const f of available)(previous.has(f)?others:fresh).push(f);
        const pool=shuffle(others).concat(shuffle(fresh));let failures=0;
        for(let i=0;i<4&&!cancel();i++){
            if(locked[i])continue;
            while(pool.length&&failures<24&&!cancel()){
                try{items[i]=await sound(pool.pop());break;}catch(e){failures++;}
            }
        }
        if(!items.some(Boolean)&&!locked.some(Boolean)&&!cancel())throw Error('No readable sounds in this palette. Choose another palette or reconnect its drive.');
    }
    return items;
}
module.exports={draw};
