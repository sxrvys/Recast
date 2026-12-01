// Shared by the Max editor and the audio worker. Beats are quarter notes in 4/4.
var Phrase = (function () {
    const roles = ['Kick', 'Snare', 'Hat', 'Metal', 'Voice', 'Bass'];
    const notes = [36, 38, 42, 39, 46, 43];
    const gestures = ['Straight', 'Double', 'Triplet', 'Rush', 'Stumble', 'Reverse', 'Choke', 'Drop', 'Substitute'];
    const styles = ['Broken funk', 'Half time', 'Two step', 'Motorik', 'Sparse collage', 'Chopped break', 'Tape collage'];
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const clone = x => JSON.parse(JSON.stringify(x));
    function random(seed) {
        let n = seed >>> 0;
        return () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
    }
    function choose(rng, list) { return list[Math.floor(rng() * list.length)]; }
    const words=('acorn acre after alder amber anchor ankle apple apron arc arch arrow ash atlas attic axle '+
        'badger basin basket bay beach bead beam bell belt bench birch bird blanket bloom blue bone book boot bottle box brass bread brick bridge brim bronze brush bubble bucket button '+
        'cable cactus cage cake camera canal candle canvas canyon carbon cargo carpet case cedar cell chalk chamber charm cherry chest chime chip choir circle clay cliff clock cloth cloud clover coal coast cobalt coil collar column comet copper coral cord cork corner cotton cradle crane creek crest crow crystal cup current curtain '+
        'daisy dawn deck delta denim desert dial dice ditch dock door draft drawer drift drill drum duck dune dusk dust '+
        'eagle earth east echo edge elbow elm ember engine envelope evening eye '+
        'fabric fan farm feather fence fern ferry field fig film finch fir flame flash flask flint float floor flour flower flute foam fog fold foot forest fork fossil fountain fox frame frost fruit furnace '+
        'garden garlic garnet gate gauze gear ghost glass glove glue gold grain granite grape grass gravel green grid grind grove gulf '+
        'hail hair half hall halo hammer handle harbor harp harvest hatch haze hazel head hearth heart heath hedge heel helmet heron hinge hollow honey hood hook hoop horn horse hose hotel hour house hum '+
        'ice inch indigo ink inlet iron island ivory ivy jacket jade jar jaw jelly jewel joint journal jug juice jump juniper '+
        'keel kettle key kiln kite knee knife knot lake lamp land lantern lark latch lattice laurel lava lawn leaf leather ledge lemon lens letter lever light lilac lily lime linen link lint lion lip lizard loaf lock lodge loft log loom loop lorry lotus lurch '+
        'magnet maple marble march mark marsh mask mast match meadow melon memory mercury mesh metal mica mill mint mirror mist mitten moat model moon moss moth motor mound mouth mud mug mule museum '+
        'nail napkin neck needle nest net night north note notch oak oat ocean ochre olive onion onyx opal orbit orchard organ otter oval owl oxide '+
        'paddle page paint palace palm panel paper parcel park patch path pause peach peak pearl pebble pedal peel pepper perch petal pewter phase piano pick pier pigeon pillar pilot pine pink pipe pitch pixel plank plant plate plum pocket pod point pond pool porch port post pot powder prism probe pulse pump punch pupil purse '+
        'quail quartz quay quilt quiver rabbit rack radar radio raft rail rain rake ramp raven rayon reed reef reel relay resin rest ribbon rice ridge rift rim rind ring ripple river road robin rock rod roof rook room root rope rose rotor ruby rug rust '+
        'sable saddle sage sail salt sand satin saw scale scarlet scarf school scoop score screen screw seal seam seat seed shade shadow shaft shale shell shelf shield shift ship shoe shore shovel shutter silk silt silver sink siren skate sketch skin skirt slate sleeve slice slide sling slip slope slot slug smoke snail snake snap snow soap socket soda soil solar sole soot sound south space spade spark sparrow spear speck sphere spice spider spike spine spiral spool spoon spring spruce spur square stack staff stage stain stair stake stalk stamp stand star starch steam steel stem step stick stitch stock stone stool storm stove strand strap straw stream street string stripe studio stump sugar suit sumac sun surf surge swan sweep switch sword '+
        'table tack tail talc talon tank tape tar target tart taxi tea teak teeth temple tent term test thread thorn tide tile till timber tin tint tip tire tissue toast toe token tone tongs tooth torch tower town trace track trail train tram trap tray tread tree trench trick trim trip trolley trout truck trunk tube tulip tune tunnel turf turn twig twine twist '+
        'umber union unit urn valley valve vapor vault veil vein velvet vent verb verse vessel vine violet violin visor vista voice void volt vowel voyage '+
        'wade wafer wager wagon wake walk wall walnut wand ward warp wash wasp watch water watt wave wax web wedge weed well west whale wharf wheat wheel wick width willow wind window wing winter wire wish wisp wolf wood wool word worm wrap wren wrist yard yarn yawn year yeast yew yolk zinc zone').split(' ');
    function rollName(previous,rng=Math.random){
        const first=Math.floor(rng()*words.length);
        let second=Math.floor(rng()*(words.length-1));if(second>=first)second++;
        const title=w=>w[0].toUpperCase()+w.slice(1);
        const pair=i=>title(words[first])+' '+title(words[i]);
        if(pair(second)===previous){do{second=(second+1)%words.length;}while(second===first);}
        return pair(second);
    }
    function lane(name, note, sounds) {
        return {name, note, sounds: sounds || [], pick:'round robin', volume:0.85, pan:0, mute:false, solo:false, keep:false, palette:'All', pitch:0,fragmentMax:0,from:'auto',duckTo:null};
    }
    function session(paths) {
        return {format:'Recast Phrase',version:1,tempo:84,bars:2,style:0,seed:12577,
            density:.48,swing:0,drift:.13,frequency:.26,severity:.57,
            lanes:roles.map((name,i)=>lane(name,notes[i],paths && paths[i] ? [paths[i]] : [])),hits:[],locks:[]};
    }
    function hit(r, step, velocity) {
        return {lane:r,step,velocity:velocity || 96,gate:1,offset:0,pitch:0,reverse:false,gesture:'Straight',every:1,chance:1};
    }
    function covers(area, r, step) {
        return (!area || ((area.lane == null || area.lane === r) && step >= area.start && step < area.end));
    }
    function protectedAt(s,r,step) { return s.lanes[r].keep || s.locks.some(lock=>covers(lock,r,step)); }
    const jobs = ['Auto','Pulse','Backbeat','Subdivision','Answer','Build','Leave space','Low counter'];
    function laneJob(s,r) {
        const job=s.lanes[r].job;
        if(job && jobs.includes(job) && job!=='Auto')return job;
        return ['Pulse','Backbeat','Subdivision','Build','Answer','Low counter'][r] || (r%2?'Leave space':'Answer');
    }
    function distinctSteps(rng,choices,n) {
        const pool=choices.slice(),out=[];
        while(pool.length && out.length<n)out.push(pool.splice(Math.floor(rng()*pool.length),1)[0]);
        return out.sort((a,b)=>a-b);
    }
    function leadNotes(s,r){
        return s.hits.filter(h=>h.lane===r&&h.chance!==0&&
            !((h.every||1)===1&&actions(h).some(op=>op.type==='Drop'&&(op.chance??1)===1)));
    }
    function compose(s, rng, put, before, area, lead) {
        const style=s.style, density=s.density, breakbeat=style===5, sparse=style===4,tape=style===6;
        const counter=distinctSteps(rng,[3,5,6,7,9,10,11,13,14],1+Math.floor(rng()*(breakbeat?3:2)));
        const kicks=sparse?[0]:style===3?[0,4,8,12]:[0].concat(counter);
        const backbeat=style===1?[8]:sparse?[choose(rng,[4,8,12])]:
            breakbeat?choose(rng,[[4,12],[4,10],[4,14],[6,12],[4,11],[4,12],[8,12]]):[4,12];
        const ghosts=breakbeat?distinctSteps(rng,[2,3,6,7,9,11,13,14,15],Math.floor(rng()*(2.1+density*2))):[];
        const hats=sparse?[0,8]:style===2?[2,6,10,14]:Array.from({length:8},(_,i)=>i*2);
        const voices=s.lanes.map((_,i)=>({job:laneJob(s,i),lag:choose(rng,[1,2,3,5]),stride:choose(rng,[1,2,3]),phase:choose(rng,[0,1,2]),length:choose(rng,[2,3,4]),cycle:choose(rng,[2,4])}));
        const backLane=voices.findIndex(v=>v.job==='Backbeat');
        const kickLane=voices.findIndex(v=>v.job==='Pulse');
        const calls=lead==null?[]:leadNotes(s,lead);
        for(let b=0;b<s.bars;b++){
            const start=b*16,reply=b%2===1,turn=(b+1)%4===0 || (s.bars>1&&b===s.bars-1);
            const inBar=calls.filter(h=>h.step>=start&&h.step<start+16).sort((a,b)=>b.velocity-a.velocity||a.step-b.step);
            const call=inBar.length?inBar[reply&&inBar.length>1?1:0]:null;
            const onset=call?Math.floor(call.step-start):0;
            const occupied=k=>calls.some(h=>start+k>=Math.floor(h.step)&&start+k<h.step+h.gate);
            const gapAfter=call?Array.from({length:16},(_,k)=>k).find(k=>k>onset&&!occupied(k)):null;
            const drums=new Map();
            // Leave an open beat in Sparse. Tape replays a splice before its turnaround.
            const rest=sparse?choose(rng,[4,8,12]):-16;
            const write=(r,k,v,g)=>sparse&&k%16>=rest&&k%16<rest+4?null:put(r,k,v,g);
            for(const r of [kickLane,backLane]){
                if(r<0)continue;
                const motif=(r===kickLane?kicks:backbeat).slice(),anchor=r===kickLane?0:motif[0];
                if(turn&&motif.length>1&&rng()<.50){const j=motif.length-1;motif[j]=clamp(motif[j]+choose(rng,[-2,-1,1,2]),1,15);}
                const events=motif.map(k=>[k,r===kickLane?114:108]);
                if(call&&r===kickLane&&onset>0){
                    // Lean one kick into the lead entrance and keep the downbeat.
                    if(events.length>1)events[events.length-1]=[onset,100];
                    else if(!sparse)events.push([onset,96]);
                }
                if(r===backLane)for(const k of ghosts)events.push([k,48+rng()*18]);
                if((reply||breakbeat)&&rng()<.24+.40*density)events.push([choose(rng,[3,6,7,10,13,14,15]),62]);
                for(const [k,v] of events)write(r,start+k,Math.round(v+rng()*8-4),1);
                if(call&&r===backLane&&gapAfter!=null&&gapAfter%4!==0){
                    const answer=write(r,start+gapAfter,Math.round(call.velocity*.56),.65);
                    if(answer){answer.answerTo={lane:lead,step:Math.floor(call.step)};answer.offset=call.offset||0;}
                }
                const existing=before.filter(h=>h.lane===r&&h.step>=start&&h.step<start+16&&(protectedAt(s,r,h.step)||!covers(area,r,h.step)));
                const audible=events.filter(([k,v])=>v>=88&&!(sparse&&k>=rest&&k<rest+4)&&covers(area,r,start+k)&&!protectedAt(s,r,start+k)).map(([k])=>k);
                const actual=audible.concat(existing.filter(h=>h.velocity>=72).map(h=>Math.floor(h.step-start)));
                drums.set(r,actual.length?actual.sort((a,b)=>a-b):[anchor]);
            }
            const snares=drums.get(backLane)||backbeat,foundation=drums.get(kickLane)||kicks;
            voices.forEach((v,r)=>{
                if(r===kickLane||r===backLane)return;
                let steps=[],gate=1,sourceStep=null,sourceLane=backLane;
                switch(v.job){
                case 'Pulse':steps=foundation;break;
                case 'Backbeat':steps=snares;break;
                case 'Subdivision':
                    steps=hats.filter(k=>k%4===0||rng()<.45+density*.48);
                    if(reply&&rng()<density)steps=steps.concat([choose(rng,[7,11,15])]);break;
                case 'Answer':{
                    const cue=snares[(v.phase+(reply?1:0))%snares.length];
                    const first=cue+v.lag;steps=[first];gate=choose(rng,[2,3,5]);
                    if(backLane>=0)sourceStep=start+cue;
                    if((reply||turn)&&rng()<.30+density*.65)steps.push(first+v.stride+1);break;}
                case 'Build':{
                    const landing=turn?16:choose(rng,snares.concat([16]));
                    const size=clamp(v.length+(turn?1:0)-(density<.33?1:0),2,5);
                    for(let j=size;j>0;j--){const k=landing-j*v.stride;if(k>=0)steps.push(k);}
                    if(!steps.length)steps=[landing?landing-1:15];break;}
                case 'Leave space':{
                    const busy=new Set(foundation.concat(snares));
                    const quiet=Array.from({length:16},(_,k)=>k).filter(k=>!busy.has(k)&&!busy.has((k+1)%16)&&!busy.has((k+15)%16));
                    steps=quiet.length?[quiet[(v.phase+b)%quiet.length]]:[];
                    if(b%v.cycle===v.cycle-1)steps=[];gate=choose(rng,[3,6,9]);break;}
                default:steps=[foundation[0],(foundation[foundation.length-1]+v.lag)%16];gate=2;
                }
                if(sparse&&steps.length){
                    if(v.job==='Build'||v.job==='Answer'||v.job==='Low counter'){
                        steps=(r+b)%3===0?[]:[choose(rng,steps)];gate=choose(rng,[3,5,8]);
                    }
                }
                if(tape&&v.job==='Build'){
                    const splice=2+v.phase*2;
                    steps=[splice,splice+v.stride,splice+8];
                    if(turn)steps.push(splice+9);
                }
                if(lead!=null&&r!==lead){
                    if(v.job==='Answer'||v.job==='Build'){
                        sourceStep=null;
                        if(!call)steps=[];
                        else if(v.job==='Answer'){
                            steps=gapAfter==null?[]:[gapAfter];
                            gate=Math.min(gate,Math.max(1,16-gapAfter));
                            sourceStep=Math.floor(call.step);sourceLane=lead;
                        }else{
                            steps=[onset-v.stride*2,onset-v.stride].filter(k=>k>=0&&!occupied(k));
                        }
                    }else if(v.job==='Subdivision'||v.job==='Leave space'||v.job==='Low counter'){
                        steps=steps.filter(k=>!occupied(k));
                        if(v.job==='Low counter'&&gapAfter!=null&&!steps.includes(gapAfter))steps.push(gapAfter);
                    }
                }
                steps.forEach((k,j)=>{const accent=v.job==='Build'?48+Math.round(55*(j+1)/steps.length):v.job==='Subdivision'?(k%4?61:86):76;
                    const h=write(r,(start+k)%(s.bars*16),clamp(Math.round(accent+rng()*12-5),1,127),gate);
                    if(h&&call&&v.job==='Low counter'&&k===gapAfter){h.answerTo={lane:lead,step:Math.floor(call.step)};h.offset=call.offset||0;}
                    else if(h&&sourceStep!==null){h.answerTo={lane:sourceLane,step:sourceStep};if(sourceLane===lead)h.offset=call.offset||0;}});
            });
        }
    }
    function varyPhrase(s,area,rng){
        const lo=area?area.start:0,hi=area?area.end:s.bars*16;
        const cueKey=h=>h.lane+'/'+h.step+'/'+(h.seed??'');
        const cues=new Set(s.hits.filter(h=>h.answerTo).map(h=>cueKey(h.answerTo)));
        const editable=s.hits.filter(h=>covers(area,h.lane,h.step)&&!protectedAt(s,h.lane,h.step)
            &&!h.fixed&&!cues.has(cueKey(h))&&!(Array.isArray(h.ops)&&!h.generatedGesture));
        const free=editable.filter(h=>!(h.velocity>=88&&['Pulse','Backbeat'].includes(laneJob(s,h.lane))));
        if(!free.length){
            // A bare downbeat or an explicitly targeted rest can acquire one quiet answer.
            const lastBar=Math.floor((hi-.001)/16)*16,window=Math.max(lo,lastBar);
            const anchors=s.hits.filter(h=>h.step<hi-1&&h.velocity>=72).sort((a,b)=>b.step-a.step);
            if(!anchors.length)return 'Generate a phrase first';
            const cue=anchors.find(h=>laneJob(s,h.lane)==='Backbeat')||anchors[0];
            const lanes=area&&area.lane!=null?[area.lane]:s.lanes.map((_,i)=>i).sort((a,b)=>Number(laneJob(s,b)==='Answer')-Number(laneJob(s,a)==='Answer'));
            for(const r of lanes){
                const busy=new Set(s.hits.filter(h=>h.lane===r).map(h=>Math.floor(h.step)));
                const choices=[];
                for(let k=Math.ceil(window);k<hi;k++)if(k>cue.step&&!busy.has(k)&&!protectedAt(s,r,k))choices.push(k);
                if(!choices.length)continue;
                const n=hit(r,choose(rng,choices.slice(0,3)),Math.max(38,Math.round(cue.velocity*.61)));
                n.seed=Math.floor(rng()*4294967296);n.pickIndex=s.hits.filter(h=>h.lane===r).length;
                n.answerTo={lane:cue.lane,step:cue.step,seed:cue.seed};s.hits=s.hits.concat(n).sort((a,b)=>a.step-b.step||a.lane-b.lane);
                return s.lanes[r].name+' answer · bar '+(Math.floor(n.step/16)+1);
            }
            return 'Target held · no space for an answer';
        }
        const ending=rng()<.5;
        const bars=[...new Set(free.map(h=>Math.floor(h.step/16)))].sort((a,b)=>a-b);
        const bar=ending?bars[bars.length-1]:choose(rng,bars.length>1?bars.slice(1):bars);
        const start=Math.max(lo,bar*16),end=Math.min(hi,(bar+1)*16);
        const inBar=free.filter(h=>h.step>=start&&h.step<end);
        const r=choose(rng,inBar).lane,notes=inBar.filter(h=>h.lane===r).sort((a,b)=>a.step-b.step);
        const count=Math.min(notes.length,1+Math.round(s.density*2)),moving=notes.slice(-count);
        const anchorNotes=s.hits.filter(h=>h.step>=start&&h.step<end-1&&laneJob(s,h.lane)==='Backbeat'&&h.velocity>=72&&!moving.includes(h));
        const cue=ending?null:anchorNotes[anchorNotes.length-1];
        const earlier=s.hits.filter(h=>h.lane===r&&h.step<moving[0].step).sort((a,b)=>b.step-a.step);
        const gap=earlier.length>=2?clamp(Math.round(earlier[0].step-earlier[1].step),1,4):choose(rng,[1,2,3]);
        const occupied=new Set(s.hits.filter(h=>h.lane===r&&!moving.includes(h)).map(h=>Math.floor(h.step)));
        const places=[];
        for(let k=Math.ceil(start);k<end;k++)if(!occupied.has(k)&&!protectedAt(s,r,k))places.push(k);
        if(places.length<moving.length)return 'Phrase held in this target';
        const first=ending?end-choose(rng,[2,3,4])-(count-1)*gap:cue?cue.step+choose(rng,[1,2,3]):Math.ceil(start+(end-start)*.5);
        const targets=[];
        for(let i=0;i<count;i++){
            const want=first+i*gap,rank=k=>Math.abs(k-want)+(k===moving[i].step?.65:0);
            places.sort((a,b)=>rank(a)-rank(b));targets.push(places.shift());
        }
        targets.sort((a,b)=>a-b);
        const revised=new Map();
        moving.forEach((h,i)=>{
            const n=Object.assign({},h,{step:targets[i]});
            delete n.answerTo;
            if(cue&&n.step>cue.step)n.answerTo={lane:cue.lane,step:cue.step,seed:cue.seed};
            const accent=earlier[i%Math.max(1,earlier.length)];
            n.velocity=clamp(Math.round((accent?accent.velocity:h.velocity)*(ending?(i===count-1?.74:.94):.9)+rng()*9),30,123);
            if(ending)n.gate=Math.min(n.gate,Math.max(.25,Math.min(end-n.step-.5,i===count-1?.65:gap*.8)));
            revised.set(h,n);
        });
        if(moving.every(h=>{const n=revised.get(h);return n.step===h.step&&n.velocity===h.velocity&&n.gate===h.gate;})){
            const h=revised.get(moving[count-1]);h.velocity+=h.velocity>75?-9:9;
        }
        s.hits=s.hits.map(h=>revised.get(h)||h).sort((a,b)=>a.step-b.step||a.lane-b.lane);
        return s.lanes[r].name+(ending?' ending':' answer')+' · bar '+(bar+1);
    }
    function phrase(s, area, vary, lead) {
        s.seed=(Math.imul(s.seed, 1664525)+1013904223)>>>0;
        const rng=random(s.seed), size=s.bars*16, style=s.style;
        if(vary)return varyPhrase(s,area,rng);
        const tape=s.style===6?s.lanes.map(l=>({region:.1+rng()*.77,slot:Math.floor(rng()*l.sounds.length),interval:choose(rng,[0,0,-5,-12])})):null;
        const editable=(r,step)=>covers(area,r,step)&&!protectedAt(s,r,step);
        const before=s.hits, rows=before.filter(h=>!editable(h.lane,h.step));
        const slots=new Set(rows.map(h=>h.lane+':'+h.step));
        function put(r,step,velocity,gate) {
            if(!s.lanes[r] || step<0 || step>=size || !editable(r,step) || slots.has(r+':'+step))return;
            slots.add(r+':'+step);
            let h=hit(r,step,velocity); h.gate=gate||1;h.seed=Math.floor(rng()*4294967296);
            if(style===4&&r>=3){h.region=s.lanes[r].from==='start'?0:rng()*.94;h.pitch=choose(rng,[0,0,-5,-12]);h.gate=gate||3;}
            if(tape&&r>=2){
                const splice=tape[r],turn=step%16>=12;
                h.region=s.lanes[r].from==='start'?0:splice.region;
                if(s.lanes[r].sounds.length)h.slot=splice.slot;
                h.pitch=splice.interval;h.gate=turn?choose(rng,[.5,1,2]):2;
                h.reverse=turn&&rng()<.55;
            }
            if(s.lanes[r].fragmentMax>0)h.gate=1+Math.floor(rng()*s.lanes[r].fragmentMax);
            rows.push(h);return h;
        }
        compose(s,rng,put,before,area,lead);
        s.hits=rows;
        s.hits.sort((a,b)=>a.step-b.step||a.lane-b.lane);
        // Bind only newly composed answers to the backbeat that actually survived this edit.
        const prior=new Set(before);
        const anchors=new Map();
        for(const h of s.hits){
            const key=h.lane+':'+Math.floor(h.step),old=anchors.get(key);
            if(!old||h.velocity>old.velocity)anchors.set(key,h);
        }
        for(const h of s.hits)if(h.answerTo&&!prior.has(h)){
            const cue=anchors.get(h.answerTo.lane+':'+h.answerTo.step);
            if(cue&&(cue.velocity>=72||cue.lane===lead)){h.answerTo.step=cue.step;if(cue.seed!=null)h.answerTo.seed=cue.seed;}
            else delete h.answerTo;
        }
        const counters=s.lanes.map(()=>0);for(const h of s.hits){const i=counters[h.lane]++;if(h.pickIndex==null&&editable(h.lane,h.step))h.pickIndex=i;}
    }
    function accompaniment(s,r){
        // The timing of an incoming choke or duck is part of the lead's sound.
        const dependents=new Set([r]);
        for(const target of dependents)s.lanes.forEach((l,i)=>{
            if(l.chokes===target||l.duckTo===target)dependents.add(i);
        });
        return s.lanes.map((_,i)=>i).filter(i=>!dependents.has(i)&&!s.lanes[i].keep);
    }
    function buildAround(s,r,profiles){
        if(!s.lanes[r]||!leadNotes(s,r).length)return false;
        const backing=accompaniment(s,r);
        if(!backing.some(i=>{for(let k=0;k<s.bars*16;k++)if(!protectedAt(s,i,k))return true;return false;}))return false;
        const holds=s.lanes.map(l=>l.keep);
        s.lanes.forEach((l,i)=>{if(!backing.includes(i))l.keep=true;});
        try{
            phrase(s,null,false,r);
            damage(s,null,profiles);
        }finally{s.lanes.forEach((l,i)=>{l.keep=holds[i];});}
        return true;
    }
    function cueFor(s,h) {
        const link=h&&h.answerTo;
        return link&&s.hits.find(a=>a.lane===link.lane&&a.step===link.step&&a.seed===link.seed)||null;
    }
    function answerThis(s,selection,r){
        const call=selection.slice().sort((a,b)=>a.step-b.step);
        if(!call.length||call.some(h=>h.lane!==call[0].lane))return {error:'Select a passage on one lane'};
        const lane=s.lanes[r],source=call[0].lane;
        if(!lane||r===source||lane.keep||lane.mute||!lane.sounds.length||s.lanes.some(l=>l.solo)&&!lane.solo)
            return {error:'Choose another audible, unheld lane with a sound'};
        const size=s.bars*16,first=call[0].step,last=call[call.length-1].step;
        const busy=new Uint8Array(size);
        function reserve(start,end){busy.fill(1,clamp(Math.floor(start),0,size),clamp(Math.ceil(end),0,size));}
        for(const h of s.hits)if(h.lane===r)reserve(h.step,h.step+Math.max(.01,h.gate));
        for(const a of s.locks)if(a.lane==null||a.lane===r)reserve(a.start,a.end);
        for(const a of s.interruptions||[])if(a.lane==null||a.lane===r)reserve(a.start,a.end);
        reserve(first,last+1);
        const nextSeed=(Math.imul(s.seed,1664525)+1013904223)>>>0,rng=random(nextSeed);
        const preferred=s.bars>=8?choose(rng,[16,16,32,64]):s.bars>1?16:4,offsets=[];
        for(let d=1;d<size;d++)if(d>last-first)offsets.push(d);
        offsets.sort((a,b)=>(Math.abs(a-preferred)+a%4*1.5)-(Math.abs(b-preferred)+b%4*1.5));
        // Keep the opening recognizable; sometimes let the final stroke go unanswered.
        const versions=[call];if(call.length>=3){
            const clipped=call.slice(0,-1);
            if(rng()<.29)versions.unshift(clipped);else versions.push(clipped);
        }
        for(const notes of versions)for(const d of offsets){
            const positions=notes.map(h=>(h.step+d)%size);
            if(positions.some((k,i)=>busy[Math.floor(k)]||i>0&&k<positions[i-1]))continue;
            const scale=.70+rng()*.18;
            const answer=notes.map((cue,i)=>{
                const k=positions[i],n=hit(r,k,clamp(Math.round(cue.velocity*scale),1,127));
                let end=Math.min(size,positions[i+1]??size);
                for(let j=Math.floor(k)+1;j<end;j++)if(busy[j]){end=j;break;}
                n.offset=clamp(cue.offset||0,-.48,.48);
                if(k+n.offset<0||busy[Math.floor(k+n.offset)])n.offset=0;
                const gate=i===notes.length-1?cue.gate*(.55+.4*rng()):cue.gate;
                n.gate=clamp(Math.min(gate,end-k-Math.max(0,n.offset)),.01,256);
                n.fixed=!!cue.fixed;n.seed=Math.floor(rng()*4294967296);
                const rhythm=actions(cue).filter(op=>['Double','Triplet','Rush','Stumble','Choke'].includes(op.type));
                if(rhythm.length){editSequence(n,rhythm.map(op=>({...op,length:Math.min(op.length??(op.type==='Choke'?.22:1),n.gate)})));n.every=cue.every||1;}
                n.answerTo={lane:source,step:cue.step,seed:cue.seed};return n;
            });
            // Inserting earlier replies must preserve the existing round-robin assignments.
            let ordinal=0;
            for(const h of s.hits.filter(h=>h.lane===r).sort((a,b)=>a.step-b.step)){
                if(h.pickIndex==null&&lane.sounds.length>1&&lane.pick!=='weighted')h.pickIndex=ordinal;
                ordinal++;
            }
            answer.forEach((h,i)=>{h.pickIndex=ordinal+i;});
            s.seed=nextSeed;s.hits=s.hits.concat(answer).sort((a,b)=>a.step-b.step||a.lane-b.lane);
            return {hits:answer};
        }
        return {error:'No open space for this reply on '+lane.name+'. Try a shorter call or another lane.'};
    }
    function alternative(s,area,kind,seed,profiles){
        const v=clone(s),rng=random(seed);
        v.seed=seed>>>0;
        if(kind==='Broken'){
            const frequency=v.frequency,severity=v.severity;
            v.frequency=.52+.42*rng();v.severity=.58+.4*rng();
            damage(v,area,profiles);v.frequency=frequency;v.severity=severity;
            return v;
        }
        const editable=v.hits.filter(h=>covers(area,h.lane,h.step)&&!protectedAt(v,h.lane,h.step)&&!h.fixed&&
            (!Array.isArray(h.ops)||h.generatedGesture));
        const anchor=h=>['Pulse','Backbeat'].includes(laneJob(v,h.lane))&&h.velocity>=86&&h.step%4===0;
        if(kind==='Timing'){
            const lean=v.lanes.map(()=>rng()*.34-.15),strength=.35+rng()*.65;
            for(const h of editable){
                const a=anchor(h)?.22:1,offbeat=Math.floor(h.step)%2;
                h.offset=clamp((h.offset||0)+a*(lean[h.lane]+(offbeat?.10:-.04))*strength,-.48,.48);
                h.velocity=clamp(Math.round(h.velocity*(1+a*(offbeat?-.14:.04)*strength)+a*(rng()-.5)*9),1,127);
            }
        }else{
            const cueKey=h=>h.lane+'/'+h.step+'/'+(h.seed??'');
            const cues=new Set(v.hits.filter(h=>h.answerTo).map(h=>cueKey(h.answerTo)));
            const light=editable.filter(h=>!anchor(h)&&!cues.has(cueKey(h)));
            const ranked=light.map(h=>({h,score:rng()+.25*(1-h.velocity/127)})).sort((a,b)=>b.score-a.score);
            const count=light.length===1&&rng()<.5?0:Math.min(Math.max(0,v.hits.length-1),Math.ceil(light.length*(.22+.32*rng())));
            const removed=new Set(ranked.slice(0,count).map(x=>x.h));
            v.hits=v.hits.filter(h=>!removed.has(h));
            // Give the remaining supporting notes a little air, including on very sparse phrases.
            for(const h of light)if(!removed.has(h))h.gate=Math.max(.03,h.gate*(.58+.36*rng()));
        }
        return v;
    }
    const shapes=['Mute','Fade out','Fade in','Stutter'];
    const operations=['Double','Triplet','Rush','Stumble','Reverse','Choke','Drop','Substitute'];
    function actions(h){
        if(Array.isArray(h.ops))return h.ops;
        const list=[];
        if(h.gesture!=='Straight')list.push({type:h.gesture});
        if(h.then)list.push({type:h.then});
        return list;
    }
    function editSequence(h,list){
        h.ops=list.map(o=>Object.assign({},o));h.gesture=list.length?list[0].type:'Straight';
        delete h.then;delete h.generatedGesture;delete h.loopTo;
    }
    function articulate(h,pass,rng){
        let notes=[{start:0,gate:h.gate,reverse:!!h.reverse,accent:1}];
        if((pass+1)%(h.every||1))return notes;
        for(const op of actions(h)){
            if(op.chance!=null&&rng()>=op.chance)continue;
            if(op.type==='Drop')return [];
            if(op.type==='Substitute'){notes.forEach(n=>n.swap=true);continue;}
            if(op.type==='Reverse'){
                const end=Math.max(...notes.map(n=>n.start+n.gate));
                notes=notes.map(n=>Object.assign({},n,{start:notes.length===1?n.start:end-n.start-n.gate,reverse:!n.reverse})).reverse();
                continue;
            }
            if(op.type==='Choke'){
                const limit=op.length==null?.22:op.length;
                notes=notes.filter(n=>n.start<limit).map(n=>Object.assign({},n,{gate:Math.min(n.gate,limit-n.start)}));
                if(!notes.length)return [];
                continue;
            }
            const taps={Double:[0,.5],Triplet:[0,1/3,2/3],Rush:[0,.46,.75,.91],Stumble:[.17,.71]}[op.type];
            if(!taps)continue;
            // A choke before a roll shortens each tap. A choke after a roll cuts the group.
            const span=op.length==null?1:op.length;
            notes=notes.flatMap(n=>taps.map((t,i)=>Object.assign({},n,{start:n.start+t*span,
                gate:Math.min(n.gate,((taps[i+1]||1)-t)*span),accent:n.accent*(i?.56+.32*i/taps.length:1)})));
        }
        return notes;
    }
    function sourceKey(path,cut){return JSON.stringify([path,cut?cut.start:0,cut?cut.end:0]);}
    function inputs(s){
        const items=new Map();
        function add(path,cut){if(path)items.set(sourceKey(path,cut),{path,cut});}
        for(const l of s.lanes)l.sounds.forEach((path,i)=>add(path,poolSlot(l,i).cut));
        for(const h of s.hits)if(h.path||h.end>h.start){
            const l=s.lanes[h.lane],paths=h.path?[h.path]:Number.isInteger(h.slot)?[l.sounds[h.slot]]:l.sounds;
            for(const path of paths)add(path,h.end>h.start?{start:h.start||0,end:h.end}:(l.regions||{})[path]);
        }
        return [...items.values()];
    }
    function material(s,h,profiles){
        if(!profiles)return null;
        const l=s.lanes[h.lane],slots=l.sounds;
        function read(i){
            const slot=i>=0?poolSlot(l,i):{path:h.path,cut:(l.regions||{})[h.path]};
            const cut=h.end>h.start?{start:h.start||0,end:h.end}:slot.cut;
            return profiles[sourceKey(slot.path,cut)]||null;
        }
        if(h.path)return read(slots.indexOf(h.path));
        if(!slots.length)return null;
        if(Number.isInteger(h.slot)&&slots[h.slot])return read(h.slot);
        if(l.pick!=='weighted')return read((h.pickIndex||0)%slots.length);
        // A weighted pool can change each pass. Use its prevailing character.
        const votes={};let winner=null;
        slots.forEach((_,i)=>{const kind=read(i);if(!kind)return;
            votes[kind]=(votes[kind]||0)+((l.weights||[])[i]??1);
            if(!winner||votes[kind]>votes[winner])winner=kind;});
        return winner;
    }
    function writeInterruptions(s,area,rng,profiles,episodes){
        const all=s.interruptions||[],lo=area?area.start:0,hi=area?area.end:s.bars*16;
        // Keep authored regions and any region touching time outside this generation.
        s.interruptions=all.filter(v=>!v.generated||v.start<lo||v.end>hi||
            (area&&area.lane!=null&&v.lane!==area.lane)||v.lane==null||s.lanes[v.lane].keep||
            s.locks.some(a=>(a.lane==null||v.lane===a.lane)&&a.start<v.end&&a.end>v.start));
        if(s.frequency<.12)return;
        const lanes=s.lanes.map((_,i)=>i).filter(r=>!s.lanes[r].keep&&(!area||area.lane==null||area.lane===r));
        const textures=lanes.filter(r=>!['Pulse','Backbeat'].includes(laneJob(s,r)));
        const targets=textures.length?textures:lanes;
        const count=Math.min(6,Math.ceil((hi-lo)/32*s.frequency*1.8));
        for(let i=0;i<count&&targets.length;i++){
            const zone=lo+(hi-lo)*(i+rng())/count;
            const candidates=s.hits.filter(h=>targets.includes(h.lane)&&h.step>=lo&&h.step<hi&&!protectedAt(s,h.lane,h.step)&&!h.fixed&&!actions(h).length&&h.every===1);
            if(!candidates.length)break;
            const ranked=candidates.map(h=>({h,score:Math.abs(h.step-zone)/(hi-lo)+rng()*.19-
                (material(s,h,profiles)==='tail'?.24:0)})).sort((a,b)=>a.score-b.score);
            const h=ranked[0].h,lane=h.lane,kind=material(s,h,profiles);
            const start=h.step,end=Math.min(hi,start+Math.min(h.gate,choose(rng,s.severity>.55?[1.5,2,3,4]:[.5,1,1.5])));
            if(end<=start||s.locks.some(a=>(a.lane==null||a.lane===lane)&&a.start<end&&a.end>start))continue;
            if(episodeOverlap(episodes,start,end))continue;
            if(s.interruptions.some(v=>(v.lane==null||v.lane===lane)&&v.start<end&&v.end>start))continue;
            s.interruptions.push({lane,start,end,shape:choose(rng,kind==='tail'?['Fade in','Stutter','Fade out','Stutter']:kind==='attack'?['Mute','Fade out','Fade out']:shapes),depth:.5+s.severity*.5,every:choose(rng,[1,1,2,4]),generated:true});
        }
    }
    function episodeOverlap(episodes,start,end){
        return episodes.some(e=>start<e.end&&end>e.start||e.headEnd!=null&&start<e.headEnd&&end>0);
    }
    function loopEpisode(s,area,rng,candidates,landings,profiles){
        const size=s.bars*16;
        if(area&&(area.start>0||area.end<size)||rng()>.22+.58*s.frequency)return null;
        const opening=landings.filter(h=>h.step<=4).sort((a,b)=>a.step-b.step);
        const audible=r=>!s.lanes[r].mute&&(!s.lanes.some(l=>l.solo)||s.lanes[r].solo);
        const landing=opening.find(h=>audible(h.lane));if(!landing)return null;
        const blocked=(r,a,b)=>s.locks.some(v=>(v.lane==null||v.lane===r)&&a<v.end&&b>v.start)||
            (s.interruptions||[]).some(v=>!v.generated&&(v.lane==null||v.lane===r)&&a<v.end&&b>v.start);
        const near=candidates.filter(h=>h.step>=size-4&&audible(h.lane)&&h.chance!==0&&
            !['Pulse','Backbeat'].includes(laneJob(s,h.lane))&&!blocked(h.lane,h.step,size));
        if(!near.length||blocked(landing.lane,landing.step,landing.step+.01))return null;
        const every=choose(rng,[1,1,2,4]);
        if(landing.step===0){
            // Let the last supporting hit get out of the way of the downbeat.
            const setup=near.reduce((a,b)=>a.step>b.step?a:b);
            editSequence(setup,[s.severity>.62?{type:'Drop'}:{type:'Choke',length:.14}]);
            setup.every=every;setup.generatedGesture=true;
            return {start:setup.step,end:size,headEnd:2,setup,landing,seam:'breath',cost:1};
        }
        if(s.hits.some(h=>h.step<1&&audible(h.lane)&&h.chance!==0))return null;
        const ring=near.filter(h=>material(s,h,profiles)!=='attack'&&!blocked(h.lane,0,landing.step)&&
            !s.hits.some(n=>n!==h&&(n.lane===h.lane||s.lanes[n.lane].chokes===h.lane)&&(n.step>h.step||n.step<landing.step)));
        if(!ring.length)return null;
        const tails=ring.filter(h=>material(s,h,profiles)==='tail'),burst=choose(rng,tails.length?tails:ring);
        editSequence(burst,burst.reverse?[]:[{type:'Reverse'}]);
        burst.every=every;burst.generatedGesture=true;
        burst.loopTo={lane:landing.lane,step:landing.step,seed:landing.seed};
        return {start:burst.step,end:size,headEnd:landing.step+2,burst,landing,seam:'carry',cost:1};
    }
    function gestureEpisodes(s,area,rng,candidates,budget,profiles){
        const episodes=[];
        const landingHits=s.hits.filter(h=>(!area||h.step>=area.start&&h.step<area.end)&&
                h.velocity>=86&&(h.chance??1)===1&&h.step%4===0&&!actions(h).length&&
                ['Pulse','Backbeat'].includes(laneJob(s,h.lane))&&!s.lanes[h.lane].mute);
        const seam=budget&&loopEpisode(s,area,rng,candidates,landingHits,profiles);if(seam)episodes.push(seam);
        const limit=Math.min(Math.ceil(s.bars/2),Math.floor((budget-(seam?1:0))/2))+(seam?1:0);
        const used=h=>episodeOverlap(episodes,h.step,h.step+.001);
        while(landingHits.length&&episodes.length<limit){
            const anchor=landingHits.splice(Math.floor(rng()*landingHits.length),1)[0],end=anchor.step;
            if(episodeOverlap(episodes,end-5,end+2)||rng()>.28+.65*s.frequency)continue;
            const near=candidates.filter(h=>h.step>=end-5&&h.step<end&&!used(h)&&!['Pulse','Backbeat'].includes(laneJob(s,h.lane)));
            const bursts=near.filter(h=>end-h.step<=2&&near.some(p=>p.step<h.step));
            if(!bursts.length)continue;
            const burst=choose(rng,bursts),earlier=near.filter(h=>h.step<burst.step);
            const other=earlier.filter(h=>h.lane!==burst.lane),setup=choose(rng,other.length?other:earlier);
            const every=choose(rng,[1,1,2,4]),span=Math.min(end-burst.step,.5+s.severity*.75);
            const type=s.severity<.35?'Double':material(s,burst,profiles)==='tail'?'Stumble':choose(rng,['Triplet','Stumble','Rush']);
            editSequence(setup,[s.severity>.6?{type:'Drop'}:{type:'Choke',length:.18}]);
            editSequence(burst,[{type,length:span}]);
            for(const h of [setup,burst]){h.every=every;h.generatedGesture=true;}
            episodes.push({start:setup.step,end:end+2,setup,burst,landing:anchor});
        }
        return episodes;
    }
    function damage(s,area,profiles){
        s.seed=(s.seed+104729)>>>0;
        const rng=random(s.seed), editable=s.hits.filter(h=>covers(area,h.lane,h.step)&&!protectedAt(s,h.lane,h.step)&&
            !(h.loopTo&&(area&&(area.start>0||area.end<s.bars*16)||
                s.locks.some(a=>(a.lane==null||a.lane===h.lane)&&a.start<h.loopTo.step&&a.end>0))));
        for(const h of editable) { if(h.generatedGesture){h.gesture='Straight';h.every=1;delete h.ops;delete h.then;delete h.generatedGesture;delete h.loopTo;} }
        const candidates=editable.filter(h=>!h.fixed&&!Array.isArray(h.ops)&&!actions(h).length&&(h.every||1)===1);
        const count=Math.min(editable.length,Math.max(1,Math.round(editable.length*s.frequency*.52)));
        const episodes=s.frequency>0?gestureEpisodes(s,area,rng,candidates,count,profiles):[];
        writeInterruptions(s,area,rng,profiles,episodes);
        if(!s.frequency || !candidates.length)return episodes;
        const centers=Array.from({length:Math.max(1,Math.round(s.bars/2))},()=>Math.floor(rng()*s.bars*16));
        const ranked=candidates.filter(h=>!episodeOverlap(episodes,h.step,h.step+.001)).map(h=>({h,score:rng()*.7+(h.lane>1?.36:0)+(h.step%4!==0?.24:0)+.25/(1+Math.min(...centers.map(c=>Math.abs(c-h.step))))})).sort((a,b)=>b.score-a.score);
        const used=episodes.reduce((sum,e)=>sum+(e.cost||2),0);
        for(const {h} of ranked.slice(0,count-used)){
            const allowed=s.severity<.34?['Double','Choke','Stumble']:
                s.severity<.7?['Double','Triplet','Stumble','Reverse','Choke','Drop']:['Rush','Triplet','Reverse','Drop','Substitute','Stumble','Choke'];
            const kind=material(s,h,profiles);
            const favorites=kind==='attack'?['Double','Triplet','Rush','Stumble']:kind==='tail'?['Reverse','Choke']:kind==='pulsing'?['Stumble','Drop','Substitute']:[];
            const weighted=allowed.concat(...favorites.filter(op=>allowed.includes(op)).map(op=>[op,op,op,op]));
            h.gesture=choose(rng,weighted);
            const list=[{type:h.gesture}];
            const roll=['Rush','Double','Triplet','Stumble'].includes(h.gesture);
            if(roll&&s.severity>.45&&rng()<s.severity*.64){
                const second=rng()<.5?{type:'Reverse'}:{type:'Choke',length:choose(rng,[.375,.625,.875])};
                if(rng()<.5)list.unshift(second);else list.push(second);
            }
            editSequence(h,list);h.every=choose(rng,[1,1,2,4]);h.generatedGesture=true;
        }
        return episodes;
    }
    function poolSlot(l,i){
        const path=l.sounds[i],slot=(l.sampleSlots||[])[i];
        if(slot&&slot.path===path)return slot;
        return {path,cut:(l.regions||{})[path]||null,gain:1};
    }
    function replacePool(s,r,items){
        const l=s.lanes[r];
        for(const h of s.hits)if(h.lane===r){
            if(h.sourceDraw==null)h.sourceDraw=l.pick==='weighted'&&!h.path&&!(Number.isInteger(h.slot)&&l.sounds[h.slot]);
            delete h.path;delete h.slot;delete h.start;delete h.end;
        }
        l.sounds=items.map(item=>item.path);l.sampleSlots=items.map(item=>({path:item.path,cut:item.cut||null,gain:item.gain==null?1:item.gain}));
        l.weights=items.map(()=>1);l.regions={};
    }
    // Freeze timing, sample, region, and articulations once per pass.
    function resolvePass(s,pass){
        const anySolo=s.lanes.some(l=>l.solo),ordinal=s.lanes.map(()=>0),rows=[];
        const stepSecs=15/s.tempo,steps=s.bars*16;
        for(const h of s.hits.slice().sort((a,b)=>a.step-b.step||a.lane-b.lane)){
            const l=s.lanes[h.lane]; if(!l)continue;
            const ix=ordinal[h.lane]++,rng=random((h.seed==null?49157:h.seed) ^ Math.imul(h.lane+1,405917) ^ Math.imul(Math.round(h.step*4096),7919) ^ Math.imul(pass+1,982451653));
            if(l.mute || anySolo&&!l.solo || !l.sounds.length || rng() >= (h.chance==null?1:h.chance))continue;
            const g=(pass+1)%(h.every||1)===0?h.gesture:'Straight';
            const explicit=Number.isInteger(h.slot)&&l.sounds[h.slot];
            const weightedPick=!h.path&&!explicit&&l.pick==='weighted';
            // Preserve a previously resolved hit's timing and action draws when its pool changes.
            const consume=h.sourceDraw==null?weightedPick:h.sourceDraw;
            const sampleDraw=consume?rng():weightedPick?random((h.seed||49157)^ix^Math.imul(pass+1,227))():0;
            const sourceSlot=h.path?l.sounds.indexOf(h.path):explicit?h.slot:weightedPick?weighted(l,()=>sampleDraw):(h.pickIndex==null?ix:h.pickIndex)%l.sounds.length;
            const chosen=sourceSlot>=0?poolSlot(l,sourceSlot):{path:h.path,cut:(l.regions||{})[h.path],gain:1};
            const steady=h.lane<2 && Math.round(h.step)%4===0;
            const nudge=(h.fixed?0:(Math.floor(h.step)%2 ? s.swing*.48:0)+(steady?0:(rng()-.43)*s.drift*.50));
            const t=clamp(h.step+(h.offset||0)+nudge,0,steps-.01);
            // Earlier phrase files retain their original two-action playback semantics.
            const legacy=!Array.isArray(h.ops);
            const taps=g==='Double'?[0,.5]:g==='Triplet'?[0,1/3,2/3]:g==='Rush'?[0,.46,.75,.91]:g==='Stumble'?[.17,.71]:[0];
            const active=(pass+1)%(h.every||1)===0;
            const notes=legacy?(g==='Drop'?[]:taps.map((start,j)=>({start,
                gate:Math.min(h.then==='Choke'&&active?.19:256,h.gate,taps.length>1?(taps[j+1]||1)-start:g==='Choke'?.21:steps),
                accent:j?.62+.24*j/taps.length:1,reverse:!!h.reverse!==((g==='Reverse')!==(h.then==='Reverse'&&active)),swap:g==='Substitute'}))):articulate(h,pass,rng);
            const region=()=>h.region==null?((l.from==='fragments'||l.from!=='start'&&h.lane>=3)&&!h.fixed?rng()*.94:0):h.region;
            const fixedRegion=legacy?null:region();
            for(const n of notes){
                if(t+n.start>=steps)continue;
                const other=s.lanes[(h.lane+1)%s.lanes.length],voice=n.swap&&other.sounds.length?poolSlot(other,0):chosen,src=voice.path;
                const slice=voice.cut,start=h.end>h.start?h.start:slice?slice.start:h.start||0,end=h.end>h.start?h.end:slice?slice.end:0;
                rows.push({lane:h.lane,step:h.step,note:l.note,at:(t+n.start)*stepSecs,gate:n.gate*stepSecs,velocity:clamp(Math.round(h.velocity*n.accent),1,127),path:src,
                    start,end,offsetFraction:legacy?region():fixedRegion,reverse:n.reverse,
                    pitch:(h.pitch||0)+(l.pitch||0),gain:l.volume*(voice.gain==null?1:voice.gain)*(h.gain==null?1:h.gain),pan:l.pan||0,chokes:l.chokes,duckTo:l.duckTo});
                if(active&&h.loopTo&&h.step>=steps-4)rows[rows.length-1].loopTo=h.loopTo;
            }
        }
        rows.sort((a,b)=>a.at-b.at||a.lane-b.lane);
        const last=s.lanes.map(()=>[]);
        for(const e of rows){
            if(Number.isInteger(e.chokes)&&last[e.chokes]){
                for(const prev of last[e.chokes])prev.gate=Math.min(prev.gate,Math.max(0,e.at-prev.at));
                last[e.chokes]=[];
            }
            last[e.lane]=last[e.lane].filter(p=>p.at+p.gate>e.at);
            last[e.lane].push(e);
        }
        return rows;
    }
    function resolve(s,pass){
        const current=resolvePass(s,pass);
        if(!s.hits.some(h=>h.loopTo&&h.step>=s.bars*16-4))return current;
        const period=s.bars*240/s.tempo;
        function connect(from,to,carry){
            for(const e of from){
                if(!e.loopTo)continue;
                const cue=e.loopTo,landing=to.find(n=>n.lane===cue.lane&&n.step===cue.step);
                if(!landing||!s.hits.some(h=>h.lane===cue.lane&&h.step===cue.step&&h.seed===cue.seed))continue;
                if(from.some(n=>n!==e&&n.at>=e.at&&(n.lane===e.lane||n.chokes===e.lane)))continue;
                const stop=to.find(n=>n.lane===e.lane||n.chokes===e.lane);
                const head=Math.min(landing.at,stop?stop.at:period),tail=period-e.at;
                if(head<=0||tail<=0)continue;
                // Both halves play the same frozen source, pitch and reverse read position.
                if(carry)current.push({...e,at:0,gate:head,sourceGate:tail+head,elapsed:tail});
                else {e.gate=tail;e.sourceGate=tail+head;}
            }
        }
        connect(current,resolvePass(s,(pass+1)%4),false);
        connect(resolvePass(s,(pass+3)%4),current.slice(),true);
        return current.sort((a,b)=>a.at-b.at||a.lane-b.lane);
    }
    function weighted(l,rng){
        const w=l.sounds.map((_,i)=>Math.max(0,Number((l.weights||[])[i])||0));
        const total=w.reduce((a,b)=>a+b,0);if(!total)return Math.floor(rng()*l.sounds.length);
        let val=rng()*total;for(let i=0;i<w.length;i++){val-=w[i];if(val<0)return i;}return w.length-1;
    }
    return {rollName,sourceKey,inputs,poolSlot,replacePool,roles,notes,styles,jobs,laneJob,cueFor,alternative,answerThis,shapes,operations,actions,editSequence,gestures,clamp,clone,lane,session,hit,covers,protectedAt,phrase,buildAround,damage,resolve};
})();
if(typeof module!=='undefined')module.exports=Phrase;
