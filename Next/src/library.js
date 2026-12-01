'use strict';
const fs=require('fs'),path=require('path');
const supported=f=>/\.(wav|aif|aiff|flac|mp3|m4a|ogg|caf)$/i.test(f);
const inside=(p,root)=>p===root||p.startsWith(root+path.sep);
function snareFile(file){
    const signature=piece=>/(?:^|[^a-z])(?:snares?|snr|sd)(?:[^a-z]|$)/i.test(piece);
    const parts=file.split(path.sep),name=path.parse(parts.pop()).name;
    if(/(?:^|[^a-z])(?:loops?|fills?|breakbeats?|bpm)(?:[^a-z]|$)/i.test(name))return false;
    if(signature(name))return true;
    return parts.some(part=>/^(?:[0-9 ._-]+)?(?:snares?|snr|sd)(?:[ ._-]+(?:hits?|drums?|one[ -]?shots?))?$/i.test(part));
}
class Library{
    constructor(kit,prefs,cache,extra){
        this.palettes=[{name:'Starter kit',roots:[kit]}];
        for(const p of prefs.palettes||[]){if(p.name && Array.isArray(p.roots))this.palettes.push({name:p.name,roots:p.roots,include:p.include||'',exclude:p.exclude||''});}
        this.roots=[...new Set([kit,...(prefs.libraryRoots||[]),...(extra||[]),...this.palettes.flatMap(p=>p.roots)])];
        if(!this.palettes.some(p=>p.name==='Snares')){
            this.palettes.push({name:'Snares',roots:[],match:snareFile});
        }
        this.files=new Set((cache.files||[]).filter(supported));this.recent=[];this.favorites=new Set();this.online=new Set();
    }
    async refresh(){
        this.online=new Set((await Promise.all(this.roots.map(async r=>await fs.promises.access(r).then(()=>r,()=>null)))).filter(Boolean));
        const roots=[...this.online].sort((a,b)=>a.length-b.length),unique=roots.filter((r,i)=>!roots.slice(0,i).some(parent=>inside(r,parent)));
        // Preserve indexed entries for disconnected volumes. Replace an online subtree only after a successful traversal.
        for(const root of unique){
            const found=new Set(),queue=[root];let complete=true;
            while(queue.length){const folder=queue.pop();let rows;try{rows=await fs.promises.readdir(folder,{withFileTypes:true});}catch(e){complete=false;continue;}
                for(const d of rows){if(d.name.startsWith('.'))continue;const p=path.join(folder,d.name);
                    if(d.isDirectory())queue.push(p);else if(d.isFile()&&supported(p))found.add(p);}
            }
            if(complete)for(const f of this.files)if(inside(f,root)&&!found.has(f))this.files.delete(f);
            for(const f of found)this.files.add(f);
        }
    }
    rootsFor(p){
        if(!p)return this.roots;
        if(!p.match)return p.roots;
        const libraries=this.palettes.filter(row=>['Drums','Samples'].includes(row.name));
        if(libraries.length)return [...new Set(libraries.flatMap(row=>row.roots))];
        const music=this.palettes.find(row=>row.name==='Music');
        return this.roots.filter(r=>!music||!music.roots.some(m=>inside(r,m)));
    }
    sources(palette){
        const p=this.palettes.find(p=>p.name===palette);
        if(!p&&palette&&palette!=='All')return [];
        const roots=this.rootsFor(p).filter(r=>this.online.has(r));
        const words=s=>String(s||'').toLowerCase().split(/[,;\n]+/).map(t=>t.trim()).filter(Boolean);
        const inc=p?words(p.include):[],exc=p?words(p.exclude):[];
        return [...this.files].filter(f=>(!p||!p.match||p.match(f))&&roots.some(r=>inside(f,r))&&(!inc.length||inc.some(v=>f.toLowerCase().includes(v)))&&!exc.some(v=>f.toLowerCase().includes(v)));
    }
    list({palette='All',folder='',query='',page=0,mode='Folders'}){
        const needle=query.trim().toLowerCase().split(/\s+/).filter(Boolean),rows=[],dirs=new Set();
        const p=this.palettes.find(p=>p.name===palette),all=this.sources(palette);
        const roots=this.rootsFor(p).filter(r=>this.online.has(r)).sort((a,b)=>a.length-b.length);
        const visible=roots.filter((r,i)=>!roots.slice(0,i).some(parent=>inside(r,parent)));
        if(!folder && !needle.length && mode==='Folders' && visible.length===1)folder=visible[0];
        if(!folder && !needle.length && mode==='Folders')visible.filter(r=>!p||!p.match||all.some(f=>inside(f,r))).forEach(r=>dirs.add(r));
        else for(const f of all){
            if(folder&&!inside(f,folder))continue;
            if(mode==='Favorites'&&!this.favorites.has(f))continue;
            if(needle.length&&!needle.every(n=>f.toLowerCase().includes(n)))continue;
            if(mode==='Folders'&&!needle.length&&path.dirname(f)!==folder){
                const first=path.relative(folder,f).split(path.sep)[0];dirs.add(path.join(folder,first));continue;
            }
            rows.push({p:f,n:path.basename(f),dir:false,star:this.favorites.has(f)});
        }
        rows.sort((a,b)=>a.n.localeCompare(b.n,undefined,{numeric:true})||a.p.localeCompare(b.p));
        const out=[...[...dirs].sort().map(p=>({p,n:path.basename(p),dir:true})),...rows];
        const pages=Math.max(1,Math.ceil(out.length/8)),at=Math.min(pages-1,Math.max(0,page));
        return {rows:out.slice(at*8,at*8+8),total:out.length,page:at,pages,folder,root:visible.includes(folder),
            offline:this.rootsFor(p).filter(r=>!this.online.has(r)).length,palettes:['All',...this.palettes.map(p=>p.name)],mode};
    }
    draw(palette,avoid){
        const files=this.sources(palette).filter(f=>!avoid.includes(f));if(!files.length)return null;
        const fresh=files.filter(f=>!this.recent.includes(f)),pool=fresh.length?fresh:files;
        const choice=pool[Math.floor(Math.random()*pool.length)];this.recent.push(choice);this.recent=this.recent.slice(-32);return choice;
    }
}
module.exports={Library,supported,inside};
