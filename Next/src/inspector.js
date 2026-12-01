// UI state is transient. Phrase edits live in the serializable session model.
var selectedRegion=null, shapeChoice='Mute', drawAll=false, opIndex=0, inspectorOpen=false;
var waveCounter=0, hitWave=null, browserWave=null, chosenCut=null, waveKey='', browserToken=0,hitToken=0;
function resetInspection(){
    selectedRegion=null;inspectorOpen=false;waveKey='';hitWave=null;opIndex=0;drag=null;hitToken=++waveCounter;
}
function requestWave(usage,path,a,z,event){
    const token=++waveCounter;
    if(usage==='hit')hitToken=token;else browserToken=token;
    send('waveform',{usage,path,token,viewStart:a,viewEnd:z,event});
}
function firstSelected(){return fieldSteps()[0];}
function inspectHit(){
    const h=firstSelected();if(!h||!inspectorOpen)return;
    const pass=cursor?cursor.p:0,events=Phrase.resolve(s,pass);
    let e=events.find(e=>!e.elapsed&&e.lane===h.lane&&e.step===h.step);
    if(!e){
        // A conditional rest can still be inspected and edited.
        const v=Phrase.clone(s),i=s.hits.indexOf(h),copy=v.hits[i];
        copy.chance=1;copy.ops=[];copy.gesture='Straight';delete copy.then;
        v.lanes.forEach(l=>{l.mute=false;l.solo=false;});
        e=Phrase.resolve(v,pass).find(e=>!e.elapsed&&e.lane===h.lane&&e.step===h.step);
    }
    if(!e){hitWave=null;return;}
    const key=JSON.stringify([sessionEpoch,h.lane,h.step,e.path,e.start,e.end,e.offsetFraction,e.gate,e.reverse,e.pitch]);
    if(key!==waveKey){waveKey=key;hitWave=null;requestWave('hit',e.path,0,0,e);}
}
function waveformResult(d){
    if(d.usage==='lane'){
        if(d.token!==laneWaveToken||d.path!==laneWavePath)return;
        laneWave=d;mgraphics.redraw();return;
    }
    if(d.usage==='library'){
        if(d.token!==browserToken||d.path!==file)return;
        browserWave=d;seconds=d.seconds;
    }else{
        if(d.token!==hitToken||!inspectorOpen)return;
        hitWave=d;
    }
    mgraphics.redraw();
}
function browseFile(path){
    temporarySound=null;file=path;chosenCut=null;browserWave=null;wave=[];seconds=0;
    requestWave('library',path,0,0);
}
function wavePanel(z,model,cut){
    const {x,y,w,h}=z;boxfill(x,y,w,h,'#101c1e');
    if(!model){label('Reading waveform…',x+8,y+h/2+4,10,C.muted);return;}
    const span=model.z-model.a;
    if(cut){
        const lo=Phrase.clamp((cut.start-model.a)/span,0,1),hi=Phrase.clamp((cut.end-model.a)/span,0,1);
        boxfill(x+w*lo,y,Math.max(2,(hi-lo)*w),h,'#345549');
    }
    const max=Math.max(.02,...model.wave);
    model.wave.forEach((a,i)=>{const bh=Math.max(1,Math.sqrt(a/max)*(h-6));const xx=x+i*w/model.wave.length;
        line(xx,y+h/2-bh/2,xx,y+h/2+bh/2,C.mint,Math.max(1,w/model.wave.length*.62));});
    if(cut)for(const point of [cut.start,cut.end]){const pos=(point-model.a)/span;if(pos>=0&&pos<=1)line(x+w*pos,y,x+w*pos,y+h,C.orange,2);}
    zone(z.id,x,y,w,h,'Drag a cut, or drag either amber edge to trim it');
}
function timeText(v){return v<60?v.toFixed(2)+'s':Math.floor(v/60)+'m '+(v%60).toFixed(1)+'s';}
function editWave(z,x){
    const lib=z.id==='libraryWave',m=lib?browserWave:hitWave;if(!m)return;
    const cut=lib?chosenCut||{start:0,end:m.seconds}:{start:m.start,end:m.end};
    const pick=Phrase.clamp(m.a+(x-z.x)/z.w*(m.z-m.a),0,m.seconds),tol=7*(m.z-m.a)/z.w;
    const edge=Math.min(Math.abs(pick-cut.start),Math.abs(pick-cut.end));
    const anchor=edge<=tol?(Math.abs(pick-cut.start)<Math.abs(pick-cut.end)?cut.end:cut.start):pick;
    drag={type:'cut',lib,z,m,anchor,pick,changed:false};
}
function trimWave(x,release){
    const d=drag,m=d.m,span=m.z-m.a;
    let p=Phrase.clamp(m.a+(x-d.z.x)/d.z.w*span,0,m.seconds);
    if(release&&!d.changed&&Math.abs(p-d.anchor)<.008)p=Math.min(m.seconds,d.anchor+Math.min(.5,span*.1));
    const a=Math.max(0,Math.min(Math.min(d.anchor,p),m.seconds-.001)),z=Math.min(m.seconds,Math.max(a+.001,d.anchor,p));
    if(d.lib)chosenCut={start:a,end:z};else{m.start=a;m.end=z;}
    d.changed=true;
    if(release){
        if(d.lib){if(temporarySound&&temporarySound.path===file){temporarySound.cut=chosenCut;compile('Auditioning selected fragment');}}
        else{remember();const h=firstSelected();if(h){h.path=m.path;h.start=a*1000;h.end=z*1000;delete h.region;changed('Trimmed source cut');}}
    }
    mgraphics.redraw();
}
function zoomWave(lib){
    const m=lib?browserWave:hitWave;if(!m)return;
    const cut=lib?chosenCut:{start:m.start,end:m.end};
    const full=m.a<=.001&&m.z>=m.seconds-.001;
    if(full&&(!cut||cut.end-cut.start>=m.seconds*.8))return say('Drag over the waveform to choose a shorter fragment');
    const pad=cut?Math.max(.04,(cut.end-cut.start)*.5):0;
    const a=full?Math.max(0,cut.start-pad):0,z=full?Math.min(m.seconds,cut.end+pad):m.seconds;
    if(lib)requestWave('library',m.path,a,z);
    else{
        const e={start:m.start*1000,end:m.end*1000,gate:m.end-m.start,reverse:false,pitch:0,offsetFraction:0};
        requestWave('hit',m.path,a,z,e);
    }
}
function updateOps(fn,title){
    const hs=fieldSteps();if(!hs.length)return;
    const copies=hs.map(h=>Phrase.actions(h).map(o=>Object.assign({},o)));
    try{copies.forEach(fn);}catch(e){say(e.message);return;}
    remember();
    if(hitWave&&hs.length===1&&!hs[0].end){hs[0].path=hitWave.path;hs[0].start=hitWave.start*1000;hs[0].end=hitWave.end*1000;}
    hs.forEach((h,i)=>Phrase.editSequence(h,copies[i]));changed(title);inspectHit();
}
function actionInspector(h,right){
    const w=right-36;
    line(18,553,right,553,C.edge);
    label('SOURCE CUT',18,573,10,C.mint,true);
    label(hitWave?trim(base(hitWave.path),30):'Selected hit',101,573,11,C.fg);
    if(hitWave)label(timeText(hitWave.start)+' – '+timeText(hitWave.end),right-229,572,10,C.muted);
    btn('hitZoom',hitWave&&(hitWave.a>0||hitWave.z<hitWave.seconds)?'Full file':'Zoom cut',right-72,557,72,false,'Zoom the source waveform around its selected cut',21);
    wavePanel({id:'hitWave',x:18,y:580,w:w,h:26},hitWave,hitWave);
    const ops=Phrase.actions(h);opIndex=Math.min(opIndex,Math.max(0,ops.length-1));const ow=Math.min(95,(right-306)/4);
    let x=18;
    ops.forEach((o,i)=>{const title=(i+1)+'  '+o.type+(o.chance!=null&&o.chance<1?' '+Math.round(o.chance*100)+'%':'');btn('operation',title,x,614,ow,i===opIndex,'Inspect this action in playback order',25);
        controls[controls.length-1].data=i;x+=ow+4;});
    if(ops.length<4){btn('appendOp','+ Action',x,614,74,false,'Append an action to the selected hits',25);x+=78;}
    if(ops.length){btn('opOptions','Edit action ▾',x,614,100,false,'Reorder, remove or change this action',25);x+=104;
        const o=ops[opIndex];if(['Choke','Rush','Double','Triplet','Stumble'].includes(o.type)){
            btn('opLength',(o.type==='Choke'?'Cut at ':'Span ')+(o.length==null?(o.type==='Choke'?.22:1):o.length)+' st ▾',x,614,120,false,'Set cutoff or roll span in sixteenth-note steps',25);
        }}
}
function drawRegionOverlay(r,y,grid,region,active){
    if(region.lane!=null&&region.lane!==r)return;
    const lo=Math.max(region.start,bar*16),hi=Math.min(region.end,(bar+1)*16);if(hi<=lo)return;
    const x=grid.left+(lo-bar*16)*grid.cw,end=grid.left+(hi-bar*16)*grid.cw,w=end-x;
    const col=active?'#ffe1a5':'#e8ab74';rgb(col,active?.24:.12);G.rectangle(x,y+1,w,36);G.fill();
    const top=y+4,low=y+35,deep=top+(low-top)*region.depth;
    const knots=region.shape==='Fade out'?[[0,0],[1,1]]:region.shape==='Fade in'?[[0,1],[1,0]]:region.shape==='Stutter'?
        [[0,0],[.18,0],[.18,1],[.33,1],[.33,0],[.5,0],[.5,1],[.66,1],[.66,0],[.83,0],[.83,1],[1,1]]:[[0,1],[1,1]];
    for(let i=1;i<knots.length;i++){const a=knots[i-1],b=knots[i];line(x+a[0]*w,top+a[1]*(deep-top),x+b[0]*w,top+b[1]*(deep-top),col,1.5);}
    for(const edge of [x,end])line(edge,y+2,edge,y+37,col,active?2:1);
}
function regionInspector(right){
    const v=selectedRegion,shape=v?v.shape:shapeChoice;
    label(v?'Interruption':'Draw an interruption',18,480,16,C.orange,true);
    btn('regionShape',shape+' ▾',194,462,100,true,'Choose the gain shape for this time range');
    btn('regionScope',(v?v.lane==null:drawAll)?'All lanes ▾':'One lane ▾',302,462,112,false,'Draw on a single lane or the entire kit');
    if(v){
        btn('regionEvery','Every '+(v.every||1)+' ▾',423,462,90,false,'Choose which passes hear this interruption');
        btn('removeRegion','Remove',522,462,82,false,'Remove only this interruption');
        range('regionDepth','Depth',v.depth,18,510,174,'Attenuation applied to audio already ringing',C.orange);
        label(v.start.toFixed(2)+' – '+v.end.toFixed(2)+' steps',209,535,12,C.fg);
    }
    label(v?'Drag an edge to resize. Drag the middle to move.':'Drag across a lane, including empty steps, to shape the sound underneath.',18,552,11,C.muted);
}
function regionPoint(x){const cw=((drawer?698:1060)-157)/16;return Phrase.clamp(bar*16+Math.round((x-157)/cw*4)/4,bar*16,(bar+1)*16);}
function beginRegion(r,x){
    const k=regionPoint(x),list=s.interruptions||(s.interruptions=[]),cw=((drawer?698:1060)-157)/16;
    const exact=bar*16+(x-157)/cw,tol=Math.min(.20,6/cw);
    let v=list.slice().reverse().find(v=>(v.lane==null||v.lane===r)&&exact>=v.start-tol&&exact<=v.end+tol);
    remember();let kind='new';
    if(v){kind=Math.abs(exact-v.start)<=tol?'left':Math.abs(exact-v.end)<=tol?'right':'move';}
    else{v={lane:drawAll?null:r,start:Math.min(k,(bar+1)*16-.25),end:Math.min((bar+1)*16,k+.25),shape:shapeChoice,depth:1,every:1};list.push(v);}
    if(lane!==r)activeLane(r);
    selectedRegion=v;selected=null;inspectorOpen=false;area=null;
    drag={type:'interrupt',v,kind,start:v.start,end:v.end,origin:k};mgraphics.redraw();
}
function moveRegion(x){
    const d=drag,v=d.v,k=regionPoint(x),max=s.bars*16;
    if(d.kind==='left')v.start=Math.min(v.end-.25,k);
    if(d.kind==='right')v.end=Math.max(v.start+.25,k);
    if(d.kind==='move'){const delta=Phrase.clamp(k-d.origin,-d.start,max-d.end);v.start=d.start+delta;v.end=d.end+delta;}
    if(d.kind==='new'){v.start=Math.min(d.start,k);v.end=Math.min(max,Math.max(v.start+.25,d.start,k));}
    delete v.generated;mgraphics.redraw();
}
function inspectorAction(id,z,x){
    if(id==='actionTime'){
        const hits=fieldSteps(),index=opIndex;
        if(!hits.length||hits.some(h=>!Phrase.actions(h)[index]||Phrase.actions(h)[index].type!==Phrase.actions(hits[0])[index].type)){say('Choose hits with the same timing action');return true;}
        remember();hits.forEach(h=>Phrase.editSequence(h,Phrase.actions(h)));
        if(hitWave&&hits.length===1&&!hits[0].end){hits[0].path=hitWave.path;hits[0].start=hitWave.start*1000;hits[0].end=hitWave.end*1000;}
        drag={type:'actionTime',z,hits,index,span:z.data};setActionTime(x);return true;
    }
    if(id==='laneWave'){library(true,'Files');browseFile(laneWavePath);return true;}
    if(id==='job'){pop(z,Phrase.jobs,i=>{remember();s.lanes[lane].job=Phrase.jobs[i];persist();say('Next generation · '+Phrase.laneJob(s,lane));});return true;}
    if(id==='clearCut'){
        chosenCut=null;if(temporarySound&&temporarySound.path===file){temporarySound.cut=null;compile('Auditioning file');}
        if(file)requestWave('library',file,0,0);mgraphics.redraw();return true;
    }
    if(id==='libraryWave'||id==='hitWave'){editWave(z,x);return true;}
    if(id==='hitZoom'||id==='libZoom'){zoomWave(id==='libZoom');return true;}
    if(id==='operation'){opIndex=z.data;mgraphics.redraw();return true;}
    if(id==='appendOp'){
        pop(z,Phrase.operations,i=>{const type=Phrase.operations[i];updateOps(list=>{
            if(list.length>=4)throw Error('A hit can have four actions');
            const repeats=['Double','Triplet','Rush','Stumble'];
            if(repeats.includes(type)&&list.some(o=>repeats.includes(o.type)))throw Error('This hit already has a roll. Select that action to replace it.');
            list.push({type});},'Added '+type);
            if(firstSelected())opIndex=Phrase.actions(firstSelected()).length-1;
        });return true;
    }
    if(id==='opOptions'){
        const index=opIndex;
        pop(z,['Move earlier','Move later','Replace action…','Remove action','Chance 25%','Chance 50%','Chance 75%','Always'],i=>{
            if(i===2){pop(z,Phrase.operations,j=>updateOps(list=>{
                if(!list[index])throw Error('Choose hits with a matching action');
                const type=Phrase.operations[j],roll=['Double','Triplet','Rush','Stumble'];
                if(roll.includes(type)&&list.some((o,k)=>k!==index&&roll.includes(o.type)))throw Error('One roll per hit');
                list[index]={type};
            },'Replaced action'));return;}
            updateOps(list=>{if(!list[index])throw Error('Choose hits with a matching action');
                if(i<2){const dest=index+(i===0?-1:1);if(dest<0||dest>=list.length)throw Error('The action is already at that end');list.splice(dest,0,list.splice(index,1)[0]);}
                else if(i===3)list.splice(index,1);else list[index].chance=[.25,.5,.75,1][i-4];
            },'Edited action order or chance');
            if(i<2&&firstSelected())opIndex=Phrase.clamp(index+(i===0?-1:1),0,Phrase.actions(firstSelected()).length-1);
        },152);return true;
    }
    if(id==='opLength'){
        const index=opIndex,values=[.0625,.125,.25,.5,.75,1,1.5,2,3,4,8];
        pop(z,values.map(v=>v+' steps'),i=>updateOps(list=>{
            if(!list[index])throw Error('Choose hits with a matching action');list[index].length=values[i];
        },'Updated action length'),125);return true;
    }
    if(id==='regionShape'){
        if(selectedRegion){openGestures(selectedRegion);return true;}
        pop(z,Phrase.shapes,i=>{shapeChoice=Phrase.shapes[i];if(selectedRegion){remember();selectedRegion.shape=shapeChoice;delete selectedRegion.generated;changed('Changed interruption');}});return true;}
    if(id==='regionScope'){
        pop(z,['One lane','All lanes'],i=>{drawAll=i===1;if(selectedRegion){remember();selectedRegion.lane=drawAll?null:lane;delete selectedRegion.generated;changed('Updated interruption target');}});return true;}
    if(id==='regionEvery'&&selectedRegion){
        pop(z,['Every pass','Every second pass','Every fourth pass'],i=>{remember();selectedRegion.every=[1,2,4][i];delete selectedRegion.generated;changed('Updated recurrence');});return true;}
    if(id==='removeRegion'&&selectedRegion){remember();s.interruptions=s.interruptions.filter(v=>v!==selectedRegion);selectedRegion=null;changed('Removed interruption');return true;}
    return false;
}

var laneWave=null,laneWavePath='',laneWaveToken=0;
function requestLaneWave(i){
    const l=s.lanes[i],path=l&&l.sounds[0]||'';
    if(path===laneWavePath)return;laneWavePath=path;laneWave=null;laneWaveToken=++waveCounter;
    if(path)send('waveform',{usage:'lane',path,token:laneWaveToken});
}
function drawLaneWave(){
    const x=717,y=465,w=342,h=76;
    boxfill(x,y,w,h,'#202f35');boxfill(x,y,3,h,color[lane%6]);
    label(trim(base(laneWavePath)||'Choose a source',36),x+11,y+16,11,C.fg,true);
    if(!laneWave)return;
    label(timeText(laneWave.seconds),x+w-61,y+16,10,C.muted);
    const l=s.lanes[lane],v=Phrase.poolSlot(l,0).cut,cut=v?{start:v.start/1000,end:v.end/1000}:null;
    wavePanel({id:'laneWave',x:x+10,y:y+24,w:w-20,h:39},laneWave,cut);
    controls[controls.length-1].tip='Browse and choose a fragment for '+l.name;
}
var timingKey='',timingNotes=[];
function drawHitTiming(h){
    const pass=cursor?cursor.p:0,key=[rev,h.lane,h.step,pass,h.gate,JSON.stringify(Phrase.actions(h))].join('/');
    if(key!==timingKey){
        timingKey=key;
        const beat=15/s.tempo,at=h.step;
        timingNotes=Phrase.resolve(s,pass).filter(e=>!e.elapsed&&e.lane===h.lane&&e.step===h.step)
            .map(e=>({start:e.at/beat-at,end:(e.at+e.gate)/beat-at,velocity:e.velocity}));
    }
    const actions=Phrase.actions(h),action=actions[opIndex],timed=action&&['Choke','Double','Triplet','Rush','Stumble'].includes(action.type);
    const length=timed?(action.length==null?(action.type==='Choke'?.22:1):action.length):0;
    const x=717,y=465,w=342,rail=x+12,rw=w-24;
    const span=(drag&&drag.type==='actionTime')?drag.span:Math.min(256,Math.max(1,Math.ceil(length),...timingNotes.map(n=>Math.ceil(n.end))));
    boxfill(x,y,w,77,'#202f35');boxfill(x,y,3,77,color[lane%6]);
    label('Hit timing  ·  pass '+(pass+1),rail,y+16,11,C.fg,true);
    label(span+(span===1?' step':' steps'),x+w-57,y+16,10,C.muted);
    const row=y+30;boxfill(rail,row,rw,20,'#152021');
    const divisions=Math.min(16,span===1?4:span);
    for(let i=0;i<=divisions;i++)line(rail+rw*i/divisions,row,rail+rw*i/divisions,row+20,C.edge);
    timingNotes.forEach(n=>{const a=Phrase.clamp(n.start/span,0,1),z=Phrase.clamp(n.end/span,0,1);
        if(z>a)rounded(rail+a*rw,row+5,(z-a)*rw,11,2,color[h.lane%6]);});
    if(timed){
        const edge=rail+Phrase.clamp(length/span,0,1)*rw;
        line(edge,row-3,edge,row+23,C.orange,2);boxfill(edge-3,row-3,6,4,C.orange);
        label((action.type==='Choke'?'Cut at ':'Roll span ')+Number(length.toFixed(3))+' steps  ·  drag to adjust',rail,y+68,10,C.muted);
        zone('actionTime',rail,row-5,rw,31,'Drag the amber timing marker. The audio updates on release.',span);
    }else label(timingNotes.length?'Each block is a sounding note.':'This hit rests on this pass.',rail,y+68,10,C.muted);
}
function setActionTime(x){
    const d=drag,value=Phrase.clamp(Math.round((x-d.z.x)/d.z.w*d.span*32)/32,1/32,16);
    d.hits.forEach(h=>{if(h.ops[d.index])h.ops[d.index].length=value;});mgraphics.redraw();
}
