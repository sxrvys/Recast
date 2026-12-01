'use strict';
// Byte operations used by the shared PCM and Standard MIDI File writers.
class Buffer extends Uint8Array {
    static alloc(length) {
        const b = new Buffer(length);
        if (!(length % 2)) b.samples = new Int16Array(b.buffer);
        return b;
    }
    static from(value, encoding) {
        return new Buffer(encoding === 'hex' ? value.match(/../g).map(v => parseInt(v,16)) : value);
    }
    static concat(arrays) {
        const result = new Buffer(arrays.reduce((sum,v) => sum + v.length,0));
        let i=0;
        for (const a of arrays) { result.set(a,i); i+=a.length; }
        return result;
    }
    writeInt16LE(v,i) { this.samples[i/2]=v; }
    writeUInt32BE(v,i) { new DataView(this.buffer).setUint32(i,v,false); }
}
function initial(kit) {
    const s=Phrase.session(kit);
    s.followLive=true;
    Phrase.phrase(s);
    Phrase.damage(s);
    return s;
}
function importPhrase(raw, kit) {
    const s=read(raw);
    const starter=new Map(kit.map(p=>[p.split('/').pop(),p]));
    const remap=p=>typeof p==='string' && /\/Starter Kit\/[^/]+$/.test(p) && starter.has(p.split('/').pop()) ? starter.get(p.split('/').pop()) : p;
    for(const lane of s.lanes) {
        lane.sounds=lane.sounds.map(remap);
        for(const slot of lane.sampleSlots||[]) slot.path=remap(slot.path);
        if(lane.regions) lane.regions=Object.fromEntries(Object.entries(lane.regions).map(([p,r])=>[remap(p),r]));
        if(lane.auditionTray) for(const slots of Object.values(lane.auditionTray))
            if(Array.isArray(slots)) for(const slot of slots) if(slot)slot.path=remap(slot.path);
    }
    for(const h of s.hits)if(h.path)h.path=remap(h.path);
    return validate(s);
}
function sourceInputs(s) { return Phrase.inputs(s); }
function edit(s,c,profiles={}) {
    const i=c.lane|0, l=s.lanes[i], area=l?{lane:i,start:0,end:16*s.bars}:null;
    switch (c.action) {
    case 'generate': Phrase.phrase(s); Phrase.damage(s,null,profiles); break;
    case 'vary': Phrase.phrase(s,null,true); break;
    case 'damage': Phrase.damage(s,null,profiles); break;
    case 'redraw': if(l){Phrase.phrase(s,area);Phrase.damage(s,area,profiles);} break;
    case 'build': if(l)Phrase.buildAround(s,i,profiles); break;
    case 'alternative': return validate(Phrase.alternative(s,c.range||null,c.kind,c.seed>>>0,profiles));
    case 'answer': {
        const call=s.hits.filter(h=>h.lane===i&&h.step>=c.start&&h.step<c.end);
        const result=Phrase.answerThis(s,call,c.to);if(result.error)throw Error(result.error);break;
    }
    case 'name': s.title=String(c.value||Phrase.rollName());break;
    case 'style': s.style=Number(c.value);break;
    case 'tempo': s.tempo=Phrase.clamp(Number(c.value),30,300); break;
    case 'swing': case 'drift': case 'density': case 'frequency': case 'severity':
        s[c.action]=Phrase.clamp(Number(c.value),0,1);break;
    case 'bars': {
        const n=Number(c.value), old=s.bars;
        if(![1,2,4,8,12,16].includes(n))throw Error('Unsupported length');
        s.bars=n;
        s.hits=s.hits.filter(h=>h.step<16*n);
        s.locks=s.locks.filter(r=>r.start<16*n).map(r=>({...r,end:Math.min(r.end,n*16)}));
        s.interruptions=(s.interruptions||[]).filter(r=>r.start<16*n).map(r=>({...r,end:Math.min(r.end,n*16)}));
        if(n>old)Phrase.phrase(s,{lane:null,start:old*16,end:n*16});
        break;
    }
    case 'toggle': {
        if(!l||!Number.isInteger(c.step)||c.step<0||c.step>=s.bars*16)throw Error('Invalid step');
        const at=h=>h.lane===i&&Math.floor(h.step)===c.step;
        if(s.hits.some(at))s.hits=s.hits.filter(h=>!at(h));
        else {const h=Phrase.hit(i,c.step,102);h.fixed=true;s.hits.push(h);}
        break;
    }
    case 'pool': {
        if(!l || !Array.isArray(c.items) || !c.items.length || c.items.some(v=>!v || typeof v.path!=='string' || !v.path))throw Error('Choose a sound first');
        Phrase.replacePool(s,i,c.items); l.pick=c.pick==='weighted'?'weighted':'round robin';break;
    }
    case 'tray': {
        if(!l || !['sounds','cuts'].includes(c.mode) || !Array.isArray(c.pins) || c.pins.length!==4)throw Error('Invalid pad selection');
        (l.auditionTray ||= {})[c.mode]=c.pins;break;
    }
    case 'palette': if(l)l.palette=String(c.value);break;
    case 'erase': s.interruptions=(s.interruptions||[]).filter(r=>!((r.lane===i||r.lane==null)&&r.start<c.end&&r.end>c.start));break;
    case 'region': {
        const regions=s.interruptions ||= [];
        if(Number.isInteger(c.index) && c.index>=0 && c.index<regions.length){
            if(c.remove)regions.splice(c.index,1);else regions[c.index]=c.region;
        }else if(!c.remove)regions.push(c.region);
        break;
    }
    case 'job': if(l&&Phrase.jobs.includes(c.value))l.job=c.value;break;
    case 'volume': if(l)l.volume=Phrase.clamp(Number(c.value),0,2);break;
    case 'addLane': {
        if(s.lanes.length>=24)throw Error('24 lanes already in use');
        let note=36;while(s.lanes.some(row=>row.note===note))note++;
        s.lanes.push(Phrase.lane(String(c.name||'Layer '+(s.lanes.length+1)),note,c.value?[c.value]:[]));break;
    }
    case 'protect': s.locks.push({lane:i,start:c.start,end:c.end});break;
    case 'unprotect': s.locks=s.locks.filter(r=>!(r.lane===i&&r.start<c.end&&r.end>c.start));break;
    case 'redrawRange': Phrase.phrase(s,{lane:i,start:c.start,end:c.end});break;
    case 'damageRange': Phrase.damage(s,{lane:i,start:c.start,end:c.end},profiles);break;
    case 'editHit': {
        const h=s.hits.find(v=>v.lane===i&&Math.floor(v.step)===c.step);
        if(!h)throw Error('Select a hit first');
        if(c.velocity!=null)h.velocity=Phrase.clamp(Math.round(c.velocity),1,127);
        if(c.gate!=null)h.gate=Phrase.clamp(Number(c.gate),.01,256);
        if(c.pitch!=null)h.pitch=Phrase.clamp(Number(c.pitch),-60,60);
        if(c.every!=null&&[1,2,4].includes(c.every))h.every=c.every;
        if(c.ops)Phrase.editSequence(h,c.ops);break;
    }
    case 'assign': if(l)Phrase.replacePool(s,i,[{path:String(c.value),gain:1}]);break;
    case 'mute': case 'solo': case 'keep': if(l)l[c.action]=!l[c.action];break;
    case 'pitch': if(l)l.pitch=Phrase.clamp(Number(c.value),-48,48);break;
    case 'stepGesture': {
        const h=s.hits.find(h=>h.lane===i&&Math.floor(h.step)===c.step);
        if(h)Phrase.editSequence(h,c.value==='Straight'?[]:[{type:c.value}]);
        break;
    }
    default: throw Error('Unknown edit');
    }
    return validate(s);
}
// All reads, analysis and mixing take place off the AU render thread.
function renderPhrase(s, passList, stems) {
    const frames=printFrames(s), info=new Map(), cache=new Map(), missing=new Set();
    let cachedBytes=0;
    function audioInfo(path) {
        if(!info.has(path)) {const m=fileInfo(path);if(!m||!m.rate||!m.seconds)throw Error('Unreadable recording');info.set(path,m);}
        return info.get(path);
    }
    function load(path, start, count) {
        const key=JSON.stringify([path,start,count]);
        if(cache.has(key))return cache.get(key);
        const a=readAudio(path,start,count);
        if(!a||a.length<2)throw Error('Empty recording');
        cache.set(key,a);cachedBytes+=a.byteLength;
        while(cachedBytes>64*1024*1024 && cache.size) {
            const first=cache.keys().next().value;cachedBytes-=cache.get(first).byteLength;cache.delete(first);
        }
        return a;
    }
    for(const pass of passList) {
        const notes=[];
        for(const e of Phrase.resolve(s,pass)) {
            if(cancelled())return null;
            if(!e.path||missing.has(e.path))continue;
            try {
                const m=audioInfo(e.path),{a,dur,rate}=bounds(e,m);
                if(dur<=0)continue;
                const start=Math.max(0,Math.floor(a*m.rate)), count=Math.max(1,Math.min(Math.ceil(dur*m.rate)+2,m.frames-start));
                const pcm=load(e.path,start,count);
                const n=Math.max(1,Math.min(Math.floor(dur/rate*SR),Math.floor(pcm.length/2/rate/m.rate*SR)));
                const elapsed=e.elapsed?frames-Math.round((s.bars*240/s.tempo-e.elapsed)*SR):0;
                if(elapsed<n)notes.push({lane:e.lane,at:Math.round(e.at*SR)-elapsed,frames:n,pcm,increment:rate*m.rate/SR,reverse:e.reverse,gain:e.gain*e.velocity/127,pan:e.pan,event:e});
            }catch(error){missing.add(e.path);}
        }
        const regions=(s.interruptions||[]).filter(r=>(pass+1)%(r.every||1)===0);
        for(let offset=0;offset<frames;offset+=8192){
            if(cancelled())return null;
            const audio=block(notes,offset,Math.min(8192,frames-offset),s.lanes.length,null,regions,SR*15/s.tempo);
            outputBlock(-1,audio.mix);
            if(stems)audio.stems.forEach((v,i)=>outputBlock(i,v));
        }
    }
    return [...missing];
}

