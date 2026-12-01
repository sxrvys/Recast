// Describe short windows by sound, then choose excerpts that are far apart in that space.
'use strict';
const audio=require('./audio.js');
const {sourceKey}=require('./phrase.js');
const cached=new Map();
function framesOf(data){
    const {pcm,rate}=data,hop=Math.max(1,Math.round(rate*.012)),rows=[];
    const lp=1-Math.exp(-2*Math.PI*180/rate),hp=1-Math.exp(-2*Math.PI*1800/rate);
    const low=[0,0],mid=[0,0],prev=[0,0];
    for(let a=0;a<pcm.length/2;a+=hop){
        const z=Math.min(a+hop,pcm.length/2);let power=0,bass=0,treble=0,cross=0,peak=0;
        for(let i=a;i<z;i++)for(let ch=0;ch<2;ch++){
            const x=pcm[2*i+ch];low[ch]+=lp*(x-low[ch]);mid[ch]+=hp*(x-mid[ch]);
            power+=x*x;bass+=low[ch]*low[ch];treble+=(x-mid[ch])**2;
            cross+=(prev[ch]<0)!==(x<0);prev[ch]=x;peak=Math.max(peak,Math.abs(x));
        }
        rows.push({rms:Math.sqrt(power/(2*(z-a))),peak,bass,treble,power,cross:cross*rate/(4*(z-a))});
    }
    return {rows,hop:hop/rate};
}
function profile(rows,i,z){
    let power=0,bass=0,top=0,pitch=0,max=0,peak=0,total=0,motion=0,early=0;
    for(let j=i;j<z;j++){
        const r=rows[j];power+=r.power;bass+=r.bass;top+=r.treble;pitch+=r.cross*r.power;
        peak=Math.max(peak,r.peak);max=Math.max(max,r.rms);total+=r.rms;
        if(j>i)motion+=Math.abs(r.rms-rows[j-1].rms);
        if(j-i<Math.max(1,(z-i)*.25))early+=r.rms;
    }
    const floor=1e-12,count=z-i,body=total/(count*Math.max(floor,max));
    const vector=[Math.sqrt(bass/(power+floor)),Math.sqrt(top/(power+floor)),
        Math.log2(1+pitch/(power+floor))/13,body,early/(total+floor),Math.min(1,motion/(total+floor)*2)];
    const name=body<.44&&vector[4]>.43?'Short attack':vector[5]>.38?'Pulsing':vector[0]>.72?'Low body':
        vector[1]>.40||vector[2]>.87?'Bright edge':body>.80?'Sustained':vector[4]>.46?'Decaying':'Textured';
    return {vector,name,peak,rms:Math.sqrt(rows.slice(i,z).reduce((n,r)=>n+r.rms*r.rms,0)/count)};
}
function candidates(data,start,end,seconds){
    const {rows,hop}=framesOf(data),out=[];
    // A continuously sounding reel can change instruments without a level transient.
    const edges=new Set();
    for(let j=3;j+3<=rows.length;j++){
        const before=profile(rows,j-3,j),after=profile(rows,j,j+3);
        if(before.rms<.0001||after.rms<.0001)continue;
        const a=before.vector,b=after.vector;
        if(Math.abs(a[0]-b[0])>.25||Math.abs(a[1]-b[1])>.25)edges.add(j);
    }
    const span=Math.min(48,Math.max(1,Math.floor(seconds/hop/6)));
    const stride=Math.max(1,Math.round(span/4));
    for(let i=0;i<rows.length;i++){
        const r=rows[i],prev=i?rows[i-1].rms:0;
        const attack=r.rms>Math.max(.0003,prev*1.8)&&(i===0||r.rms-prev>.0004);
        if(i%stride&&!attack&&!edges.has(i))continue;
        let z=Math.min(rows.length,i+span),loud=r.rms;
        for(let j=i+1;j<z;j++){
            const next=rows[j].rms;
            if(j>i+2&&(edges.has(j)||next<loud*.095||next>Math.max(r.rms*.5,rows[j-1].rms*2.8))){z=j;break;}
            loud=Math.max(loud,next);
        }
        if(z-i<span/2&&z===rows.length&&start+z*hop<seconds-.02)continue;
        // A steady motor or hanging voice may ring well beyond the analysis window.
        // Stop extending the cut when its tone changes or a fresh attack arrives.
        const p=profile(rows,i,z);
        if(z===i+span&&p.vector[3]>.63){
            while(z+stride<=rows.length&&z+stride-i<=span*4){
                const tail=profile(rows,z,z+stride);
                if(tail.rms<p.rms*.14||tail.rms>p.rms*2.1||
                    Math.abs(p.vector[0]-tail.vector[0])>.23||Math.abs(p.vector[2]-tail.vector[2])>.075||
                    Math.abs(p.vector[1]-tail.vector[1])>.23||tail.vector[3]<.52)break;
                z+=stride;
            }
        }
        const a=Math.max(start,start+i*hop-(attack?.002:0)),b=Math.min(end,start+z*hop);
        if(b>a+.005&&p.rms>.00009)out.push({...p,a,b,attack});
    }
    return out;
}
function distance(a,b){
    const weights=[1.35,1.2,2.3,.92,.86,.65,.85];
    return Math.sqrt(a.reduce((sum,n,i)=>sum+((n-b[i])*weights[i])**2,0));
}
// With a pinned reference, the other three spaces hold one of each comparison.
function rolesFor(open){
    if(open>=4)return ['Near','Near','Different tail','Wildcard'];
    if(open===3)return ['Near','Different tail','Wildcard'];
    return ['Near','Different tail'].slice(0,open);
}
function matchScore(ref,p,role){
    if(role==='Near')return -distance(ref,p);
    if(role==='Different tail'){
        const tone=Math.abs(ref[0]-p[0])+Math.abs(ref[1]-p[1])+2*Math.abs(ref[2]-p[2]);
        return Math.abs(ref[3]-p[3])+.8*Math.abs(ref[4]-p[4])+Math.abs((ref[6]||0)-(p[6]||0))-.85*tone;
    }
    return Math.random();
}
function fingerprint(data){
    const {rows,hop}=framesOf(data);
    const peak=rows.reduce((n,r)=>Math.max(n,r.rms),0);
    if(peak<.0001)return null;
    const start=rows.findIndex(r=>r.rms>peak*.08);
    const body=rows.slice(start).reduce((sum,r)=>sum+r.rms/peak*hop,0);
    return profile(rows,start,rows.length).vector.concat(Math.log2(1+body*10)/4);
}
async function scan(file,m,cancel){
    const key=JSON.stringify([file,m.mtime,m.size]);
    if(cached.has(key))return cached.get(key);
    const span=3,windows=Math.min(48,Math.ceil(m.seconds/span)),all=[];
    for(let i=0;i<windows;i++){
        if(cancel())throw Error('Superseded');
        const start=windows===1?0:i*Math.max(0,m.seconds-span)/(windows-1),end=Math.min(m.seconds,start+span);
        const data=await audio.sample(file,start,end-start);
        all.push(...candidates(data,start,end,m.seconds));
    }
    if(cancel())throw Error('Superseded');
    cached.set(key,all);if(cached.size>6)cached.delete(cached.keys().next().value);
    return all;
}
function overlap(c,r){return Math.max(0,Math.min(c.b,r.b)-Math.max(c.a,r.a))/Math.max(.001,Math.min(c.b-c.a,r.b-r.a));}
async function choose(file,m,opts,cancel){
    const all=await scan(file,m,cancel),chosen=[],old=[],results=Array(4).fill(null);
    const loudest=all.reduce((n,c)=>Math.max(n,c.rms),0),usable=all.filter(c=>c.rms>loudest*.012);
    const match=p=>{if(!p||p.path!==file||!p.cut)return null;
        const a=p.cut.start/1000,b=p.cut.end/1000;
        const near=usable.reduce((best,c)=>!best||Math.abs(c.a-a)<Math.abs(best.a-a)?c:best,null);
        return near&&{...near,a,b};
    };
    for(const pin of opts.pinned||[]){const c=match(pin);if(c)chosen.push(c);}
    for(const pad of opts.previous||[]){const c=match(pad);if(c)old.push(c);}
    const ref=opts.reference&&match(opts.reference);
    if(opts.reference&&!ref)throw Error('Choose a reference cut in this recording.');
    if(ref)chosen.push(ref);
    const roles=rolesFor(4-(opts.pinned||[]).filter(Boolean).length);
    for(let i=0;i<4;i++){
        if(opts.pinned&&opts.pinned[i])continue;
        const role=roles.shift();
        let best=null,score=-Infinity;
        for(const c of usable){
            if(chosen.some(p=>overlap(c,p)>.18))continue;
            const diff=chosen.length?Math.min(...chosen.map(p=>distance(p.vector,c.vector))):0;
            const quality=.10*Math.sqrt(c.rms/loudest)+.07*Number(c.attack)+.04*Math.min(1,(c.b-c.a)/.2);
            const novelty=old.some(p=>overlap(c,p)>.35)?-.25:0;
            const rank=ref?matchScore(ref.vector,c.vector,role)+quality*.12+novelty*.4+Math.random()*.015:diff+quality+novelty+Math.random()*.07;
            if(rank>score){best=c;score=rank;}
        }
        if(best){
            const similarity=chosen.length&&Math.min(...chosen.map(p=>distance(p.vector,best.vector)))<.12;
            chosen.push(best);results[i]={...best,similar:!!similarity,matchRole:ref?role:null};
        }
    }
    return results;
}
// Inspect only short windows of assigned audio, including the exact bounds of a pinned cut.
const materials=new Map();
async function listen(items,cancel=()=>false){
    const result={};
    for(const {path,cut} of items){
        if(cancel())break;
        try{
            const m=await audio.info(path),id=sourceKey(path,cut),key=JSON.stringify([id,m.mtime,m.size]);
            if(materials.has(key)){result[id]=materials.get(key);continue;}
            const a=cut?Math.max(0,cut.start/1000):0,z=cut?Math.min(m.seconds,cut.end/1000):m.seconds;
            const span=Math.min(.72,z-a);
            if(span<=0)continue;
            const positions=z-a>2?[a,a+(z-a-span)*.5,a+(z-a-span)*.83]:[a];
            const votes={};
            for(const start of positions){
                if(cancel())break;
                const {rows}=framesOf(await audio.sample(path,start,span));
                if(!rows.length)continue;
                const peak=Math.max(...rows.map(r=>r.rms));if(peak<.0001)continue;
                const first=rows.findIndex(r=>r.rms>peak*.10),last=rows.reduce((n,r,i)=>r.rms>peak*.10?i:n,first);
                const p=profile(rows,first,rows.length),body=p.vector[3],early=p.vector[4];
                const kind=(last-first+1)*.012<.14||body<.55&&early>.49?'attack':body>.58&&p.vector[5]<.35?'tail':'pulsing';
                votes[kind]=(votes[kind]||0)+1;
            }
            if(cancel())break;
            const kind=Object.keys(votes).sort((a,b)=>votes[b]-votes[a])[0];
            if(kind){result[id]=kind;materials.set(key,kind);
                if(materials.size>512)materials.delete(materials.keys().next().value);}
        }catch(e){/* Missing or unreadable media keeps the ordinary gesture distribution. */}
    }
    return result;
}
module.exports={choose,listen,fingerprint,rolesFor,matchScore};
