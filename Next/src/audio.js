'use strict';
const fs=require('fs'), path=require('path'), {execFile,spawn}=require('child_process'), {promisify}=require('util');
const run=promisify(execFile), Phrase=require('./phrase.js');
const SR=44100, BLOCK=8192;
const decoder=['/opt/homebrew/bin/ffmpeg','/usr/local/bin/ffmpeg','/usr/bin/ffmpeg'].find(f=>fs.existsSync(f));
function header(frames,rate=SR){
    const b=Buffer.alloc(44); b.write('RIFF');b.writeUInt32LE(36+frames*4,4);b.write('WAVEfmt ',8);
    b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(rate,24);
    b.writeUInt32LE(rate*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(frames*4,40);return b;
}
const meta=new Map(),cache=new Map();let cached=0;
async function info(file){
    const st=await fs.promises.stat(file),old=meta.get(file);
    if(old && old.mtime===st.mtimeMs && old.size===st.size)return old;
    let result;
    const h=await fs.promises.open(file,'r');
    try{
        const buf=Buffer.alloc(40);await h.read(buf,0,12,0);
        if(buf.toString('ascii',0,4)==='RIFF' && buf.toString('ascii',8,12)==='WAVE'){
            let pos=12,fmt=null;
            while(pos+8<=st.size){
                await h.read(buf,0,8,pos);const id=buf.toString('ascii',0,4),len=buf.readUInt32LE(4);pos+=8;
                if(id==='fmt ' && len>=16){const n=Math.min(len,40);await h.read(buf,0,n,pos);let format=buf.readUInt16LE();if(format===65534&&n>=40)format=buf.readUInt16LE(24);
                    fmt={format,channels:buf.readUInt16LE(2),rate:buf.readUInt32LE(4),align:buf.readUInt16LE(12),bits:buf.readUInt16LE(14)};}
                if(id==='data'&&fmt&&[1,3].includes(fmt.format)&&[8,16,24,32].includes(fmt.bits)&&fmt.rate>0&&fmt.align>=fmt.channels*fmt.bits/8){
                    result={...fmt,offset:pos,seconds:Math.min(len,st.size-pos)/fmt.align/fmt.rate};break;}
                pos+=len+(len%2);
            }
        }
    }finally{await h.close();}
    if(!result){
        if(!decoder)throw Error('Install FFmpeg to open this audio format, or use a PCM WAV.');
        const probe=path.join(path.dirname(decoder),'ffprobe');
        const {stdout}=await run(probe,['-v','error','-show_entries','format=duration','-of','default=nk=1:nw=1',file]);
        result={rate:SR,seconds:Number(stdout)};
    }
    if(!Number.isFinite(result.seconds)||result.seconds<=0)throw Error('Cannot read audio duration for '+path.basename(file));
    result.mtime=st.mtimeMs;result.size=st.size;meta.set(file,result);return result;
}
async function sample(file,begin,seconds){
    const m=await info(file),start=Math.max(0,Math.floor(begin*m.rate)),count=Math.max(1,Math.min(Math.ceil(seconds*m.rate)+2,Math.ceil(m.seconds*m.rate)-start));
    const key=JSON.stringify([file,m.mtime,m.size,start,count]);if(cache.has(key)){const v=cache.get(key);cache.delete(key);cache.set(key,v);return v;}
    let pcm;
    if(m.offset!=null){
        const b=Buffer.alloc(count*m.align),h=await fs.promises.open(file,'r');try{await h.read(b,0,b.length,m.offset+start*m.align);}finally{await h.close();}
        pcm=new Float32Array(count*2);const bytes=m.bits/8;
        for(let i=0;i<count;i++)for(let ch=0;ch<2;ch++){
            const p=i*m.align+Math.min(ch,m.channels-1)*bytes;
            const v=m.format===3?b.readFloatLE(p):bytes===1?(b[p]-128)/128:b.readIntLE(p,bytes)/Math.pow(2,m.bits-1);
            pcm[i*2+ch]=Number.isFinite(v)?v:0;
        }
    }else{
        const {stdout}=await run(decoder,['-v','error','-ss',String(start/m.rate),'-i',file,'-t',String(count/m.rate),'-vn','-ac','2','-ar',String(SR),'-f','f32le','pipe:1'],{encoding:'buffer',maxBuffer:Math.ceil(count*8)+1048576});
        pcm=new Float32Array(stdout.buffer.slice(stdout.byteOffset,stdout.byteOffset+stdout.length-stdout.length%8));
    }
    const entry={pcm,rate:m.rate};cache.set(key,entry);cached+=pcm.byteLength;
    while(cached>64*1024*1024 && cache.size){const k=cache.keys().next().value;cached-=cache.get(k).pcm.byteLength;cache.delete(k);}
    return entry;
}
const overviews=new Map();
async function overview(file,start,end){
    const m=await info(file),a=Phrase.clamp(start||0,0,m.seconds),z=Phrase.clamp(end||m.seconds,a,m.seconds),n=128;
    const key=JSON.stringify([file,m.mtime,a,z]);if(overviews.has(key))return overviews.get(key);
    const result=Array(n).fill(0),duration=z-a;
    if(duration<=0)return result;
    if(m.offset!=null){
        for(let k=0;k<n;k++){
            const width=duration/n,read=Math.min(width,4096/m.rate);
            const v=await sample(file,a+k*width,read);
            for(let j=0;j<v.pcm.length;j++)result[k]=Math.max(result[k],Math.abs(v.pcm[j]));
        }
    }else{
        await new Promise((ok,fail)=>{
            const proc=spawn(decoder,['-v','error','-ss',String(a),'-i',file,'-t',String(duration),'-vn','-ac','1','-ar','2000','-f','s16le','pipe:1'],{stdio:['ignore','pipe','ignore']});
            let frame=0,left=Buffer.alloc(0);
            proc.stdout.on('data',chunk=>{const b=left.length?Buffer.concat([left,chunk]):chunk;
                for(let i=0;i+1<b.length;i+=2){const bin=Math.min(n-1,Math.floor(frame++*n/(duration*2000)));result[bin]=Math.max(result[bin],Math.abs(b.readInt16LE(i))/32768);}
                left=b.length%2?b.subarray(-1):Buffer.alloc(0);
            });
            proc.on('error',fail);proc.on('close',code=>code===0?ok():fail(Error('Cannot read waveform.')));
        });
    }
    overviews.set(key,result);if(overviews.size>72)overviews.delete(overviews.keys().next().value);
    return result;
}
function bounds(e,m){
    const rate=Math.pow(2,e.pitch/12),duration=Math.min((e.sourceGate||e.gate)*rate,m.seconds);
    let a=Phrase.clamp(e.start/1000,0,m.seconds),z=e.end>0?Math.min(m.seconds,e.end/1000):m.seconds;
    if(!e.end && e.offsetFraction && z-a>duration)a+=(z-a-duration)*e.offsetFraction;
    const dur=Math.min(duration,z-a);
    if(e.reverse&&e.end)a=z-dur;
    return {a,dur,rate};
}
async function prepare(s,pass,missing,cancel,range){
    const events=Phrase.resolve(s,pass),sounds=[];
    for(const e of events){
        if(range&&(e.at*SR>=range[1]||(e.at+Math.max(e.gate,.18))*SR<range[0]))continue;
        if(cancel())throw Error('Superseded');
        try{
            if(missing.has(e.path))continue;
            const m=await info(e.path),{a,dur,rate}=bounds(e,m);if(dur<=0)continue;
            const {pcm,rate:native}=await sample(e.path,a,dur),frames=Math.max(1,Math.min(Math.floor(dur/rate*SR),Math.floor(pcm.length/2/rate/native*SR)));
            const elapsed=e.elapsed?printFrames(s)-Math.round((s.bars*240/s.tempo-e.elapsed)*SR):0;
            if(elapsed>=frames)continue;
            sounds.push({lane:e.lane,at:Math.round(e.at*SR)-elapsed,frames,pcm,increment:rate*native/SR,reverse:e.reverse,
                gain:e.gain*e.velocity/127,pan:e.pan, event:e});
        }catch(err){missing.set(e.path,err.message);}
    }
    return sounds;
}
function interruptionGain(shape,t,length,edge,step){
    const feather=Math.min(edge,length/4),wet=Math.min(1,t/feather,(length-t)/feather);
    let open=0;
    if(shape==='Fade in')open=t/length;
    if(shape==='Fade out')open=1-t/length;
    if(shape==='Stutter'){
        const period=Math.max(4,Math.min(step*.5,length/3)),phase=t%period;
        open=1-Math.min(1,Math.max(0,(phase-period*.44)/feather),Math.max(0,(period-phase)/feather));
    }
    return wet*(1-open);
}
function block(sounds,start,frames,lanes,select,regions=[],step=1){

    const buses=Array.from({length:lanes},()=>new Float32Array(frames*2));
    for(const e of sounds){
        const a=Math.max(start,e.at),z=Math.min(start+frames,e.at+e.frames);if(a>=z)continue;
        const bus=buses[e.lane],pan=Math.max(-1,Math.min(1,e.pan)),gl=Math.cos((pan+1)*Math.PI/4)*Math.SQRT2,gr=Math.sin((pan+1)*Math.PI/4)*Math.SQRT2;
        const fade=Math.max(1,Math.min(88,e.frames/2));
        for(let f=a;f<z;f++){
            const t=f-e.at,pos=(e.reverse?e.frames-1-t:t)*e.increment,ix=Math.min(e.pcm.length/2-1,Math.floor(pos))*2,
                next=Math.min(ix+2,e.pcm.length-2),frac=pos-Math.floor(pos),env=Math.min(1,t/fade,(e.frames-1-t)/fade)*e.gain;
            const d=(f-start)*2;bus[d]+=(e.pcm[ix]+frac*(e.pcm[next]-e.pcm[ix]))*env*gl;
            bus[d+1]+=(e.pcm[ix+1]+frac*(e.pcm[next+1]-e.pcm[ix+1]))*env*gr;
        }
    }
    // Trigger lane ducks are applied to the target bus before summing, so a
    // solo export reconstructs the same ducking heard in the complete pass.
    for(const e of sounds){const target=e.event.duckTo;if(!Number.isInteger(target)||!buses[target])continue;
        const release=Math.min(Math.round(SR*.18),Math.max(2205,e.frames)),a=Math.max(e.at,start),z=Math.min(e.at+release,start+frames);
        for(let j=a;j<z;j++){const t=j-e.at,gain=1-.72*Math.min(1,t/65)*(1-t/release);const off=(j-start)*2;buses[target][off]*=gain;buses[target][off+1]*=gain;}}
    for(const r of regions){
        const onset=Math.round(r.start*step),end=Math.round(r.end*step);
        const a=Math.max(start,onset),z=Math.min(start+frames,end);
        if(z<=a)continue;
        const targets=r.lane==null?buses:[buses[r.lane]];
        for(let f=a;f<z;f++){
            const gain=1-r.depth*interruptionGain(r.shape,f-onset,end-onset,Math.max(1,SR*.002),step);
            const j=(f-start)*2;
            for(const bus of targets){bus[j]*=gain;bus[j+1]*=gain;}
        }
    }
    const mix=Buffer.alloc(frames*4),stems=buses.map(()=>Buffer.alloc(frames*4));
    for(let i=0;i<frames*2;i++){
        let total=0,peak=0;for(const b of buses){total+=b[i];peak=Math.max(peak,Math.abs(b[i]));}
        const gain=31000/Math.max(1,Math.abs(total),peak);let sum=0;
        for(let j=0;j<lanes;j++){const val=Math.round(buses[j][i]*gain);stems[j].writeInt16LE(val,i*2);if(select==null||select===j)sum+=val;}
        mix.writeInt16LE(Math.max(-32768,Math.min(32767,sum)),i*2);
    }
    return {mix,stems};
}
function printFrames(s){return Math.round(s.bars*240/s.tempo*SR);}
async function render(s,folder,{passes=[0,1,2,3],stems=false,range=null,selected=null,meters=false,cancel=()=>false}={}){
    const frames=printFrames(s),len=range?Math.max(1,range[1]-range[0]):frames,missing=new Map(),handles=[];
    const levels=[],meterHop=Math.round(SR/40);
    const files=['Phrase.wav'];if(stems)s.lanes.forEach((l,i)=>files.push(String(i+1).padStart(2,'0')+' '+l.name.replace(/[^\w -]/g,'_').slice(0,45)+'.wav'));
    await fs.promises.mkdir(folder,{recursive:true});
    try{
        for(const name of files){const h=await fs.promises.open(path.join(folder,name),'wx');handles.push(h);await h.write(header(len*passes.length));}
        for(const pass of passes){
            const regions=(s.interruptions||[]).filter(r=>(pass+1)%(r.every||1)===0);
            const peaks=meters?s.lanes.map(()=>new Uint8Array(Math.ceil(len/meterHop))):null;
            const events=await prepare(s,pass,missing,cancel,range);for(let off=0;off<len;off+=BLOCK){
                if(cancel())throw Error('Superseded');
                const n=Math.min(BLOCK,len-off),audio=block(events,(range?range[0]:0)+off,n,s.lanes.length,selected,regions,SR*15/s.tempo);
                if(peaks)for(let lane=0;lane<peaks.length;lane++){
                    const bus=audio.stems[lane],row=peaks[lane];
                    for(let j=0;j<n;){
                        const bin=Math.floor((off+j)/meterHop),end=Math.min(n,(bin+1)*meterHop-off);
                        let loud=0;for(let k=j;k<end;k+=4)loud=Math.max(loud,Math.abs(bus.readInt16LE(k*4)),Math.abs(bus.readInt16LE(k*4+2)));
                        row[bin]=Math.max(row[bin],Math.round(15*Math.sqrt(loud/32768)));j=end;
                    }
                }
                await Promise.all(handles.map((h,i)=>h.write(i===0?audio.mix:audio.stems[i-1])));
            }
            if(peaks)levels.push(peaks.map(row=>Array.from(row,n=>n.toString(16)).join('')));
        }
    }finally{await Promise.all(handles.map(h=>h.close()));}
    return {files:files.map(f=>path.join(folder,f)),frames:len,levels,missing:[...missing.keys()]};
}
module.exports={SR,header,info,sample,overview,bounds,block,render,printFrames};
