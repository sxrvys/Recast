'use strict';
const fs=require('fs'),p=fs.promises,path=require('path'),os=require('os');
const audition=require('./audition.js'),analysis=require('./cut-analysis.js');
const P=require('./phrase.js'),audio=require('./audio.js'),session=require('./session.js'),{Library}=require('./library.js');
const kit=path.join(__dirname,'Starter Kit'),local=path.join(os.homedir(),'Music','Recast');
const former=path.join(os.homedir(),'Music','Ableton','User Library','Presets','Instruments','Max Instrument','Recast');
const read=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'));}catch(e){return d;}};
function native(f){return String(f).replace(/^Macintosh HD:(?=\/)/,'').replace(/^([^/:]+):\//,'/Volumes/$1/');}
function writeJSON(file,obj){const tmp=file+'.'+process.pid+'.part';fs.writeFileSync(tmp,JSON.stringify(obj,null,2));fs.renameSync(tmp,file);}
async function extract(source,target,from,count){
    const input=await p.open(source,'r'),out=await p.open(target,'wx');try{
        await out.write(audio.header(count));const b=Buffer.alloc(65536);let left=count*4,pos=44+from*4;
        while(left){const {bytesRead}=await input.read(b,0,Math.min(left,b.length),pos);if(!bytesRead)throw Error('Incomplete pass audio.');await out.write(b,0,bytesRead);left-=bytesRead;pos+=bytesRead;}
    }finally{await Promise.all([input.close(),out.close()]);}
}
function midi(s,pass){
    const ev=P.resolve(s,pass),ppq=960,scale=s.tempo/60*ppq,events=[];
    for(const e of ev){const start=Math.round(e.at*scale),end=Math.max(start+1,Math.min(s.bars*4*ppq,Math.round((e.at+e.gate)*scale)));events.push([start,0x99,e.note,e.velocity],[end,0x89,e.note,0]);}
    events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const mpq=Math.round(60000000/s.tempo),body=[0,255,81,3,mpq>>16,(mpq>>8)&255,mpq&255,0,255,88,4,4,2,24,8];let last=0;
    function vlq(n){const bytes=[n&127];while((n=Math.floor(n/128)))bytes.unshift(128|(n&127));return bytes;}
    for(const [at,...msg] of events){body.push(...vlq(at-last),...msg);last=at;}body.push(...vlq(s.bars*4*ppq-last),255,47,0);
    const h=Buffer.from('4d546864000000060000000103c04d54726b00000000','hex');h.writeUInt32BE(body.length,18);return Buffer.concat([h,Buffer.from(body)]);
}
function start(api,storageRoot=local){
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'recast-phrase-')),renders=new Map(),configFile=path.join(storageRoot,'Library.json');
    const prefs=read(path.join(former,'LibraryPreferences.json'),{}),config=read(configFile,{roots:[],favorites:[]});
    const custom=config.palettes||[];
    for(const pal of custom){const found=(prefs.palettes||[]).find(p=>p.name===pal.name);if(found)found.roots=[...new Set(found.roots.concat(pal.roots))];else(prefs.palettes||(prefs.palettes=[])).push(pal);}
    const lib=new Library(kit,prefs,read(path.join(former,'LibraryCache.json'),{}),config.roots);
    lib.favorites=new Set(config.favorites||[]);const emit=(key,v)=>api.outlet('engine',key,JSON.stringify(v));
    let request=0,rendering=false,latest=null,retain=new Set(),refreshing=null,previewRev=0,trayRevision=0,gestureRevision=0,materialRevision=0;
    const folderFor=r=>path.join(tmp,'r'+r);
    async function sweep(){for(const [id,item] of renders){if(id!==request&&!retain.has(id)&&!item.busy){renders.delete(id);await p.rm(folderFor(id),{recursive:true,force:true});}}}
    async function pump(){
        if(rendering)return;rendering=true;
        try{while(latest){const job=latest;latest=null;const id=job.id;
            try{
                const s=session.validate(job.s),a=await audio.render(s,folderFor(id),{stems:true,meters:true,cancel:()=>id!==request});
                if(id!==request){await p.rm(folderFor(id),{recursive:true,force:true});continue;}
                const pads=job.preview?null:[];
                for(let i=0;pads&&i<s.lanes.length&&id===request;i++){
                    const first=s.lanes[i].sounds[0];if(!first||a.missing.includes(first)){pads.push(null);continue;}
                    try{
                        const m=await audio.info(first),slot=P.poolSlot(s.lanes[i],0),cut=slot.cut,begin=cut?P.clamp(cut.start/1000,0,m.seconds):0,d=Math.min(4,m.seconds-begin,cut?(cut.end-cut.start)/1000:Infinity),v=await audio.sample(first,begin,d),n=Math.floor(d*audio.SR),b=Buffer.alloc(n*4);
                        for(let j=0;j<n;j++){const t=Math.min(Math.floor(j*m.rate/audio.SR),v.pcm.length/2-1)*2;
                            for(let ch=0;ch<2;ch++)b.writeInt16LE(Math.round(P.clamp(v.pcm[t+ch],-1,1)*32767),j*4+ch*2);}
                        const f=path.join(folderFor(id),'pad'+i+'.wav');await p.writeFile(f,Buffer.concat([audio.header(n),b]));pads.push({file:f,ms:d*1000,gain:slot.gain});
                    }catch(e){pads.push(null);}
                }
                if(id!==request){await p.rm(folderFor(id),{recursive:true,force:true});continue;}
                renders.set(id,{s,...a,busy:0});emit('ready',{id,file:a.files[0],ms:a.frames/audio.SR*1000,missing:a.missing,levels:a.levels,pads});
            }catch(e){await p.rm(folderFor(id),{recursive:true,force:true});if(id===request)emit('failed',{id,message:e.message});}
        }}finally{rendering=false;}
    }
    function cfg(){fs.mkdirSync(storageRoot,{recursive:true});writeJSON(configFile,{roots:config.roots||[],favorites:[...lib.favorites],palettes:custom,recentPhrases:read(configFile,{}).recentPhrases||[]});}
    function refresh(){if(!refreshing)refreshing=lib.refresh().then(()=>emit('indexed',{count:lib.files.size})).finally(()=>{refreshing=null;});return refreshing;}
    async function refreshIfNeeded(palette){
        if(!lib.online.size||!lib.files.size){await refresh();return;}
        // A populated cache can precede discovery of a newly installed kit or palette.
        if(refreshing&&palette&&palette!=='All'&&!lib.sources(palette).length)await refreshing;
    }
    async function run(cmd,o){
        if(cmd==='hello'){
            const files=['Kick','Snare','Hat','Metal','Relay','Bass'].map(n=>path.join(kit,n+'.wav'));const shelf=path.join(storageRoot,'Phrases');let phrases=[];try{phrases=(await p.readdir(shelf)).filter(f=>/\.json$/i.test(f)).slice(0,12).map(f=>path.join(shelf,f));}catch(e){}phrases=[...new Set([...(config.recentPhrases||[]),...phrases])].slice(0,12);emit('hello',{kit:files,phrases,profiles:await analysis.listen(files.map(path=>({path,cut:null})))});await refresh();return;
        }
        if(cmd==='materials'){const n=++materialRevision,profiles=await analysis.listen(o.items,()=>n!==materialRevision);if(n===materialRevision)emit('materials',{token:o.token,profiles});return;}
        if(cmd==='render'){request=o.id;latest=o;await pump();return;}
        if(cmd==='gestureStop'){gestureRevision++;return;}
        if(cmd==='gestureRead'){
            if(Number.isSafeInteger(o.token))await p.rm(path.join(tmp,'gesture'+o.token),{recursive:true,force:true});
            return;
        }
        if(cmd==='gesturePreview'){
            const revision=++gestureRevision,dir=path.join(tmp,'gesture'+o.token);
            try{
                const s=session.validate(o.s),frames=audio.printFrames(s),step=frames/(s.bars*16);
                const range=[Math.round(step*o.start),Math.min(frames,Math.round(step*o.end))];
                const a=await audio.render(s,dir,{passes:[o.pass],range,meters:true,cancel:()=>gestureRevision!==revision});
                if(gestureRevision===revision){emit('gestureReady',{token:o.token,file:a.files[0],ms:a.frames*1000/audio.SR,levels:a.levels[0]});return;}
            }catch(e){if(gestureRevision===revision)throw e;}
            finally{if(gestureRevision!==revision)await p.rm(dir,{recursive:true,force:true});}
            return;
        }
        if(cmd==='retain'){retain=new Set(o.ids);await sweep();return;}
        if(cmd==='browse'){emit('results',{...lib.list(o),token:o.token});return;}
        if(cmd==='refresh'){await refresh();return;}
        if(cmd==='root'){const dir=native(o.path);if(!(await p.stat(dir)).isDirectory())throw Error('Choose a folder.');config.roots=[...new Set([...(config.roots||[]),dir])];lib.roots=[...new Set([...lib.roots,dir])];cfg();await refresh();return;}
        if(cmd==='makepalette'){const f=native(o.folder),name=String(o.name||'').trim();
            if(!name||['All','Starter kit'].includes(name)||!(await p.stat(f)).isDirectory())throw Error('Choose a named palette and an online folder');
            let pal=lib.palettes.find(v=>v.name===name);if(pal&&pal.match)throw Error('Snares finds matching files automatically. Save this folder under a new palette name.');if(!pal){pal={name,roots:[]};lib.palettes.push(pal);}if(!pal.roots.includes(f))pal.roots.push(f);
            const saved=custom.find(v=>v.name===name);if(saved)saved.roots=pal.roots.slice();else custom.push({name,roots:pal.roots.slice()});
            if(!lib.roots.includes(f))lib.roots.push(f);cfg();await refresh();emit('newpalette',{name});return;}
        if(cmd==='favorite'){if(lib.favorites.has(o.path))lib.favorites.delete(o.path);else lib.favorites.add(o.path);cfg();emit('favorites',{});return;}
        if(cmd==='kitdraw'){const rows=[],taken=[];for(const l of o.lanes){if(l.skip)continue;const f=lib.draw(l.palette,l.avoid.concat(taken));if(f){taken.push(f);rows.push([l.index,f,JSON.stringify(l.avoid)]);}}if(!rows.length)throw Error('No new sounds found in the selected palettes');emit('kitdraw',{epoch:o.epoch,rows});return;}
        if(cmd==='tray'){
            const revision=++trayRevision;
            if(o.mode==='sounds')await refreshIfNeeded(o.palette);
            const candidates=await audition.draw(o,lib,()=>revision!==trayRevision);
            if(revision===trayRevision)emit('tray',{token:o.token,items:candidates});return;
        }
        if(cmd==='draw'){const selected=lib.draw(o.palette,o.avoid);if(!selected)throw Error('No other online sounds in '+o.palette+'. Choose another palette or connect its drive.');emit('draw',{...o,path:selected});return;}
        if(cmd==='waveform'){
            const m=await audio.info(o.path),full=m.seconds;
            const a=P.clamp(o.viewStart||0,0,Math.max(0,full-.001)),z=P.clamp(o.viewEnd||full,a+.001,full);
            const cut=o.event?audio.bounds(o.event,m):null;
            const wave=await audio.overview(o.path,a,z);
            emit('waveform',{path:o.path,token:o.token,usage:o.usage,seconds:full,a,z,wave,
                start:o.event&&o.event.end>o.event.start?P.clamp(o.event.start/1000,0,full):cut?cut.a:0,
                end:o.event&&o.event.end>o.event.start?P.clamp(o.event.end/1000,0,full):cut?cut.a+cut.dur:full});return;
        }
        if(cmd==='preview'){
            const rev=++previewRev,meta=await audio.info(o.path),begin=P.clamp(o.begin||0,0,Math.max(0,meta.seconds-.001)),source=await audio.sample(o.path,begin,Math.min(o.length||3,10,meta.seconds-begin));
            if(rev!==previewRev)return;
            const frames=Math.max(1,Math.floor(source.pcm.length/2*audio.SR/source.rate)),data=Buffer.alloc(frames*4),wave=[];
            let peak=0;for(const v of source.pcm)peak=Math.max(peak,Math.abs(v));const gain=Math.min(3,.67/Math.max(.01,peak));
            for(let i=0;i<frames;i++){const ix=Math.min(source.pcm.length/2-1,Math.floor(i*source.rate/audio.SR))*2,env=Math.min(1,i/88,(frames-1-i)/220);
                for(let ch=0;ch<2;ch++)data.writeInt16LE(Math.round(P.clamp(source.pcm[ix+ch]*gain*env,-1,1)*32767),i*4+ch*2);}
            for(let k=0;k<48;k++){let v=0;const a=Math.floor(k*source.pcm.length/48),z=Math.floor((k+1)*source.pcm.length/48);for(let i=a;i<z;i+=2)v=Math.max(v,Math.abs(source.pcm[i]));wave.push(v);}
            const f=path.join(tmp,'preview'+(rev%3)+'.wav');await p.writeFile(f,Buffer.concat([audio.header(frames),data]));if(rev===previewRev)emit('preview',{file:f,path:o.path,seconds:meta.seconds,token:o.token,wave});return;
        }
        if(cmd==='load'){const data=session.read(JSON.parse(await p.readFile(native(o.path),'utf8')));emit('loaded',{s:data});return;}
        if(cmd==='takeAudio'){
            const meta=JSON.parse(await p.readFile(path.join(o.folder,'Take.json'),'utf8'));
            const file=path.join(o.folder,path.basename(meta.files[0]));await p.access(file);
            emit('takeAudio',{...o,path:file,pass:meta.pass});return;
        }
        if(cmd==='reveal'){
            const file=native(o.path);await p.access(file);const {execFile}=require('child_process');
            if(process.platform==='darwin')await require('util').promisify(execFile)('/usr/bin/open',['-R',file]);
            else emit('status',{message:file});return;
        }
        if(cmd==='save'){
            const chosen=native(o.path),file=/\.json$/i.test(chosen)?chosen:chosen+'.json',s={...session.validate(o.s),title:path.basename(file).slice(0,-5)};
            if(file===chosen)writeJSON(file,s);
            else{
                // Finder only confirmed the typed name. Refuse to overwrite an unseen .json sibling.
                const handle=await p.open(file,'wx');try{await handle.writeFile(JSON.stringify(s,null,2));}
                catch(e){await handle.close();await p.unlink(file);throw e;}await handle.close();
            }
            emit('saved',{path:file,title:s.title,epoch:o.epoch});
            try{fs.mkdirSync(storageRoot,{recursive:true});const latest=read(configFile,{});
                latest.recentPhrases=[...new Set([file,...(latest.recentPhrases||[])])].slice(0,12);writeJSON(configFile,latest);config.recentPhrases=latest.recentPhrases;
            }catch(e){/* Saving the phrase succeeded even if the recent list is unavailable. */}return;
        }
        if(cmd==='capture'){
            let item=renders.get(o.id);
            if(o.archive){
                const meta=JSON.parse(await p.readFile(path.join(o.archive,'Take.json'),'utf8'));
                if(meta.pass!==o.pass)throw Error('The selected pass differs from this take on disk. Choose the take again.');
                const s=session.read(JSON.parse(await p.readFile(path.join(o.archive,'Phrase.json'),'utf8')));
                item={s,frames:meta.frames,files:meta.files.map(f=>path.join(o.archive,path.basename(f))),busy:0,archived:true};
            }
            if(!item)throw Error('Play a complete pass before capturing it.');
            item.busy++;
            let folder;const created=[];
            try{
                if(o.destination){
                    const dest=native(o.destination);if(!path.isAbsolute(dest)||!path.basename(dest))throw Error('Choose a name and location for the export.');
                    try{await p.mkdir(dest);}catch(e){if(e.code==='EEXIST')throw Error('That name already exists. Choose a new export name.');throw e;}
                    folder=dest;
                }else{
                    const root=path.join(storageRoot,o.mode==='resample'?'Resamples':o.mode==='keep'?'Takes':'Exports');await p.mkdir(root,{recursive:true});
                    folder=await p.mkdtemp(path.join(root,'Recast '+new Date().toISOString().replace(/[:.]/g,'-')+' '));
                }
                const s=item.s,pass=o.pass,frames=item.frames,range=o.range||[0,s.bars*16];
                const a=P.clamp(Math.round(range[0]/(s.bars*16)*frames),0,frames-1),z=P.clamp(Math.round(range[1]/(s.bars*16)*frames),a+1,frames);
                const ids=o.mode==='resample'?[o.lane==null?0:o.lane+1]:o.mode==='stems'||o.mode==='liveStems'||o.mode==='keep'||o.mode==='namedTake' ? item.files.map((_,i)=>i) : [0];
                const files=[],title=o.destination?path.basename(folder):'Phrase';
                for(const i of ids){
                    const original=i>0&&o.destination?String(i).padStart(2,'0')+' '+s.lanes[i-1].name.replace(/[^\w -]/g,'_').slice(0,45)+'.wav':path.basename(item.files[i]),name=i===0?title+'.wav':o.destination?title+' - '+original:original;
                    const target=path.join(folder,name);created.push(target);
                    await extract(item.files[i],target,(item.archived?0:pass*frames)+a,z-a);files.push(target);
                }
                if(o.mode!=='resample'){
                    const mid=path.join(folder,title+'.mid');created.push(mid);await p.writeFile(mid,midi(s,pass),{flag:'wx'});
                    const snapshot={...s};delete snapshot.takes;delete snapshot.outputTake;
                    const json=path.join(folder,'Phrase.json');created.push(json);await p.writeFile(json,JSON.stringify(snapshot,null,2),{flag:'wx'});
                    if(o.mode==='keep'||o.mode==='namedTake'){
                        const index=path.join(folder,'Take.json');created.push(index);
                        await p.writeFile(index,JSON.stringify({pass,frames,files:files.map(f=>path.basename(f))},null,2),{flag:'wx'});
                    }
                }
                emit('capture',{...o,files,folder,tempo:s.tempo,bars:s.bars,events:P.resolve(s,pass).map(e=>[e.note,e.at*s.tempo/60,e.gate*s.tempo/60,e.velocity]),start:range[0],steps:range[1]-range[0]});
            }catch(e){if(folder){for(const f of created)await p.unlink(f).catch(()=>{});await p.rmdir(folder).catch(()=>{});}throw e;}finally{item.busy--;await sweep();}return;
        }
    }
    api.addHandler('cmd',async (cmd,json)=>{let o;try{o=JSON.parse(json||'{}');await run(cmd,o);}catch(e){emit('error',{command:cmd,epoch:o&&o.epoch,token:o&&o.token,message:e.message});}});
    process.on('exit',()=>{try{fs.rmSync(tmp,{recursive:true,force:true});}catch(e){}});
    emit('boot',{});
}
module.exports={midi,extract,start,native};
