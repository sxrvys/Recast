autowatch=0;inlets=1;outlets=1;include("phrase.js");include("inspector.js");include("panel.js");include("tray.js");include("gesture-preview.js");
mgraphics.init();mgraphics.relative_coords=0;mgraphics.autofill=0;
var follow=true,gestureCopy=null,exactField='',midiVoices={},phraseFiles=[];
var self=this, s=Phrase.session(),ready=false,rev=0,loadedSession=false,bar=0,lane=0,selected=null,area=null,tool='Steps',target='All lanes',
    drawer=false,drawerMode='Folders',folder='',query='',palette='All',page=0,rows={},file='',wave=[],seconds=0,menu=null,drag=null,
    playing=false,wantPlay=false,cursor=null,lastPass=null,take=null,deck=[null,null],active=-1,armed=-1,loading=-1,waiting=null,
    history=[],future=[],controls=[],message='Starting audio engine…',help='',focus='',color=['#ecb970','#f08b71','#89cbb7','#bea7d2','#92bed8','#caca88'],
    seq=0,queryToken=0,sessionEpoch=0,lastTap=[],storeBusy=false,dict=null,asyncTasks=[],nativeShown=null,keepIds='',lastState='',sizeOptions=[1,2,4,8,12,16];
var G=mgraphics, C=display;
function send(cmd,o){outlet(0,'cmd',cmd,JSON.stringify(o||{}));}
function deferred(fn){var t=new Task(function(){try{fn();}catch(e){say(String(e));}var i=asyncTasks.indexOf(t);if(i>=0)asyncTasks.splice(i,1);},self);asyncTasks.push(t);t.schedule(1);}
function say(v){message=v;mgraphics.redraw();}
function base(f){return (f||'').split('/').pop();}
function persist(){var str=JSON.stringify(s);if(!ready||str===lastState)return;lastState=str;try{if(!dict)dict=new Dict();dict.parse(str);storeBusy=true;self.patcher.getnamed('phraseStore').message('dictionary',dict.name);}finally{storeBusy=false;}}
function restore(){if(storeBusy)return;try{var args=arrayfromargs(arguments),v=args[0]==='dictionary'?new Dict(args[1]).stringify():args.join(' ').replace(/^set /,'');if(v===lastState)return;var n=JSON.parse(v);if(n.format==='Recast Phrase'&&n.version===1){replaceSession(n);}}catch(e){}}
function loadbang(){for(const name of ['tempo','fileDrop']){const o=self.patcher.getnamed(name);if(o)self.patcher.bringtofront(o);}}
function getvalueof(){return JSON.stringify(s);}
function setvalueof(){restore.apply(self,arguments);}
function replaceSession(n){closeGestures();resetTray();resetInspection();stopNow();comparison=null;chosen=-1;temporarySound=null;sessionEpoch++;pendingExport=null;s=n;loadedSession=true;bar=0;lane=0;selected=null;area=null;target='All lanes';history=[];future=[];take=n.outputTake?Object.assign({epoch:sessionEpoch},n.outputTake):null;lastPass=null;recentSound=null;pendingCatch=null;caughtKeys={};hoverHit=null;menu=null;if(drawer){palette=s.lanes[0].palette||'All';file='';folder='';page=0;list();if(drawerTab==='Pads')openTray();}setNative();syncMode();compile('Opening phrase');}
function setNative(){var n=self.patcher.getnamed('tempo');if(n){n.message('set',s.tempo);n.hidden=0;self.patcher.bringtofront(n);}}
function remember(snapshot){history.push(snapshot||JSON.stringify(s));if(history.length>32)history.shift();future=[];}
function changed(title,fast){comparison=null;chosen=-1;persist();compile(title,fast);}
var temporarySound=null,comparison=null,chosen=-1,pendingExport=null,lastSave='',compareRound=0,compareArea='',freshSlots=[];
function buildCompare(){
    const a=currentArea(),scope=JSON.stringify(a),old=scope===compareArea?comparison:null;
    const soundKey=v=>JSON.stringify([v.hits,v.interruptions||[]]),baseKey=soundKey(s);
    if(!old)chosen=-1;
    compareArea=scope;freshSlots=[];
    comparison=['Timing','Broken','Sparse'].map((kind,i)=>{
        const last=old?soundKey(old[i]):baseKey;let candidate;
        for(let attempt=0;attempt<4;attempt++){
            const seed=(s.seed+Math.imul(++compareRound,2654435761))>>>0;
            candidate=Phrase.alternative(s,a,kind,seed,profiles);
            const key=soundKey(candidate);if(key!==last&&key!==baseKey){freshSlots.push(i);break;}
        }
        return candidate;
    });
    return freshSlots.length;
}
function heardState(){
    const model=comparison&&chosen>=0?comparison[chosen]:s;if(!temporarySound)return model;
    const v=Phrase.clone(model),t=temporarySound,cut=t.cut?{start:t.cut.start*1000,end:t.cut.end*1000}:null;
    Phrase.replacePool(v,t.lane,[{path:t.path,cut:cut,gain:t.gain==null?1:t.gain}]);return v;
}
var renderCaption='',fastRender=false,renderPad=-1,dockPrepared=null,dockLast='',dockRunState=null,dockNote='',dockUntil=0;
function dockScore(model){
    const masks=Array.from({length:model.bars},()=>model.lanes.map(()=>0));
    for(const h of model.hits){const k=Math.floor(h.step);if(masks[k>>4])masks[k>>4][h.lane]|=1<<(k%16);}
    return {bars:model.bars,tempo:model.tempo,style:Phrase.styles[model.style],masks};
}
function syncDock(){
    const cur=playing&&cursor&&deck[cursor.n]&&deck[cursor.n].epoch===sessionEpoch?cursor:null;
    const score=cur&&deck[cur.n].dock||dockPrepared;if(!score)return;
    const pos=cur?Math.min(score.bars*16-1,Math.floor(cur.f*score.bars*16)):0;
    const b=cur?pos>>4:Math.min(bar,score.bars-1),step=cur?pos%16:-1;
    const msg=JSON.stringify({bars:score.bars,tempo:score.tempo,style:score.style,rows:score.masks[b],bar:b,step,pass:cur?cur.p:0,playing,note:Date.now()<dockUntil?dockNote:''});
    if(msg!==dockLast){dockLast=msg;outlet(0,'dockstate',msg);}
    if(dockRunState!==playing){const parent=self.patcher.parentpatcher,btn=parent&&parent.getnamed('dockPlay');if(btn){btn.message('text',playing?'Stop':'Play');dockRunState=playing;}}
}
function dockFeedback(msg){dockNote=msg;dockUntil=Date.now()+2400;syncDock();}
function dockpads(){closeGestures();library(true,'Pads');}
function dockplay(){closeGestures();startStop();syncDock();}
function dockcatch(){if(playing)outlet(0,'catchnow','bang');else if(recentSound)catchPass(recentSound);else dockFeedback('Press Play to catch a pass');}

var profiles={},materialRequest='',materialToken=0;
function compile(title,fast){
    if(!ready)return;if(menu&&menu.gestures)closeGestures();rev++;renderCaption=title;fastRender=!!fast;
    renderPad=temporarySound&&temporarySound.tray?temporarySound.pad:-1;
    const items=Phrase.inputs(s),signature=JSON.stringify(items);
    if(signature!==materialRequest){materialRequest=signature;send('materials',{token:++materialToken,items});}
    const model=heardState();dockPrepared=dockScore(model);syncDock();send('render',{id:rev,s:model,preview:renderPad>=0});say(title+' · preparing audio');
}
function maintain(){var ids=[rev];[deck[0],deck[1],waiting,take,lastPass,recentSound,pendingCatch,pendingExport,menu&&menu.outputRef].forEach(v=>{if(v&&v.id!=null&&ids.indexOf(v.id)<0)ids.push(v.id);});ids.sort((a,b)=>a-b);if(String(ids)!==keepIds){keepIds=String(ids);send('retain',{ids:ids});}}
function loadDeck(){if(!waiting||loading>=0||armed>=0)return;loading=active===0?1:0;deck[loading]=waiting;waiting=null;outlet(0,loading?'loadb':'loada',deck[loading].file);maintain();}
var hostRunning=false,hostTempo=0,tempoTask=null,tempoObserver=null,fullHostPass=false,syncApplied=false;
function syncMode(){
    const previous=syncApplied;syncApplied=!!s.followLive;
    if(previous&&!syncApplied){stopNow();fullHostPass=false;}
    if(tempoTask){tempoTask.cancel();tempoTask=null;}
    outlet(0,'dsp','linked',s.followLive?1:0);
    if(tempoObserver){tempoObserver.property='';tempoObserver.id=0;tempoObserver=null;}
    if(!s.followLive)return;
    try{
        tempoObserver=new LiveAPI(function(args){if(args&&args[0]==='tempo')livetempo(args[1]);},'live_set');
        tempoObserver.property='tempo';
        const live=new LiveAPI(null,'live_set');hostRunning=!!Number(live.get('is_playing'));hostTempo=Number(live.get('tempo'));if(hostTempo>=30&&hostTempo<=300)s.tempo=hostTempo;}catch(e){}
    wantPlay=false;playing=hostRunning;cursor=null;fullHostPass=false;setNative();
}
function liveflag(n){
    hostRunning=Number(n)>0;if(!s.followLive)return;
    if(hostRunning)stopListen();
    if(playing!==hostRunning){cursor=null;fullHostPass=false;playing=hostRunning;wantPlay=false;mgraphics.redraw();}
}
function livetempo(v){
    v=Number(v);if(!s.followLive||!Number.isFinite(v)||v<30||v>300)return;
    if(tempoTask&&Math.abs(hostTempo-v)<.0001)return;hostTempo=v;if(tempoTask)tempoTask.cancel();
    if(Math.abs(v-s.tempo)<.005)return;
    tempoTask=new Task(function(){tempoTask=null;if(!s.followLive)return;s.tempo=hostTempo;setNative();persist();compile('Following Live tempo');},self);tempoTask.schedule(160);
}
function buffered(n){n=Number(n);if(loading!==n)return;loading=-1;if(deck[n].id!==rev&&active>=0){deck[n]=null;loadDeck();maintain();return;}armed=n;outlet(0,'dsp','audition',deck[n].fast?1:0);outlet(0,'dsp',n?'bbars':'abars',deck[n].bars);outlet(0,'dsp',n?'bms':'ams',deck[n].ms);outlet(0,'dsp','wanted',n);if(wantPlay){wantPlay=false;outlet(0,'dsp','running',1);playing=true;}say(deck[n].missing.length?deck[n].missing.length+' unavailable source(s) · affected hits are silent':(deck[n].caption||'Phrase')+(playing?(deck[n].fast?' · joins on the next step':' · joins on the next pass'):' · ready to play'));}
var partialPass=null;
function transport(v){v=Number(v);var n=Math.floor(v/10),p=Math.floor(v-n*10),f=v-n*10-p;if(!deck[n]){syncDock();return;}
    const crossedBank=cursor&&cursor.n!==n;
    const partialEnd=cursor&&partialPass===cursor.id+'/'+cursor.p;
    if(playing&&crossedBank&&deck[n].fast&&f>.025)partialPass=deck[n].id+'/'+p;
    else if(!cursor||cursor.p!==p||crossedBank)partialPass=null;
    if(s.followLive&&playing){
        const crossed=cursor&&(cursor.p!==p||cursor.n!==n);
        const elapsed=cursor?(Date.now()-cursor.wall)/Math.max(1,deck[n].ms):0;
        const seamless=crossed&&cursor.f>.80&&f<.20&&(n!==cursor.n||p===(cursor.p+1)%4);
        if(!partialEnd&&seamless&&fullHostPass&&Math.abs((deck[cursor.n].tempo||s.tempo)-hostTempo)<.03){lastPass={id:cursor.id,pass:cursor.p,bars:cursor.bars,epoch:cursor.epoch};maintain();}
        if(!cursor||crossed)fullHostPass=seamless||f<.013;
        else if(f<cursor.f-.008||Math.abs(f-cursor.f-elapsed)>.09)fullHostPass=false;
    }else if(cursor&&playing&&!partialEnd&&(n!==cursor.n||cursor.p!==p)&&(!crossedBank||f<.025)){lastPass={id:cursor.id,pass:cursor.p,bars:cursor.bars,epoch:cursor.epoch};maintain();}
    if(n===armed){active=n;armed=-1;if(playing&&deck[n].id===rev&&!deck[n].missing.length)say((deck[n].caption||'Phrase')+' · playing');loadDeck();}
    if(gestureHold&&gestureHold.heard)partialPass=deck[n].id+'/'+p;
    cursor={wall:Date.now(),n:n,p:p,f:f,id:deck[n].id,bars:deck[n].bars,epoch:deck[n].epoch};
    if(playing&&cursor.epoch===sessionEpoch&&(!recentSound||recentSound.id!==cursor.id||recentSound.pass!==p)){
        recentSound={id:cursor.id,pass:p,bars:cursor.bars,epoch:cursor.epoch};maintain();
    }
    if(!(menu&&menu.gestures)&&playing&&follow&&cursor.epoch===sessionEpoch&&cursor.bars===s.bars)bar=Math.min(s.bars-1,Math.floor(f*s.bars));syncDock();if(playing)mgraphics.redraw();
}
var pads=[],padNamespace='recastNext'+Date.now()+'_'+Math.floor(Math.random()*1000000),voiceCounter=0;
function loadMidiPads(next){
    pads=next;
    const parent=self.patcher.parentpatcher;
    for(let i=0;i<pads.length;i++){
        if(!pads[i])continue;
        const buffer=parent.getnamed('midiPad'+i);
        if(buffer){buffer.message('name',padNamespace+'-pad'+i);buffer.message('replace',pads[i].file);}
    }
}
function incoming(note,vel){if(vel<=0){const v=midiVoices[note];if(v){outlet(0,'midistop',v);delete midiVoices[note];}return;}const i=s.lanes.findIndex(l=>l.note===Number(note)),p=pads[i];if(!p||s.lanes[i].mute||s.lanes.some(l=>l.solo)&&!s.lanes[i].solo)return;
    voiceCounter=voiceCounter%24+1;Object.keys(midiVoices).forEach(k=>{if(midiVoices[k]===voiceCounter)delete midiVoices[k];});midiVoices[note]=voiceCounter;outlet(0,'midivoice',voiceCounter,padNamespace+'-pad'+i,0,p.ms,p.ms/Math.pow(2,(s.lanes[i].pitch||0)/12),vel/127*s.lanes[i].volume*(p.gain==null?1:p.gain),2,s.lanes[i].pan);}

function stopNow(){releaseGesture();stopListen();wantPlay=false;playing=false;cursor=null;outlet(0,'dsp','running',0);mgraphics.redraw();}
function startStop(){stopListen();if(s.followLive){deferred(()=>{const live=new LiveAPI(null,'live_set');live.call(Number(live.get('is_playing'))?'stop_playing':'continue_playing');});return;}if(playing||wantPlay){stopNow();say('Stopped');return;}if(active<0&&armed<0){wantPlay=true;say('Play queued · preparing phrase');return;}outlet(0,'dsp','running',1);playing=true;cursor=null;say('Playing');}
function list(){send('browse',{palette:palette,folder:folder,query:query,page:page,mode:drawerMode,token:++queryToken});}
function library(on,tab){
    if(!on)leaveTray();
    if(!on||!drawer){exitTrayPreview();if(temporarySound){temporarySound=null;compile('Assigned sounds',true);}}
    drawer=on;menu=null;
    if(on){palette=s.lanes[lane].palette||'All';drawerTab=tab||'Pads';send('refresh');list();if(drawerTab==='Pads')openTray();}
    syncSearch();mgraphics.redraw();
}
function currentArea(){if(area)return area;if(target==='This lane')return {lane:lane,start:0,end:s.bars*16};if(target==='This bar')return {lane:null,start:bar*16,end:(bar+1)*16};return null;}
function selectedCell(){return selected?{lane:selected.lane,start:selected.step,end:selected.step+1}:null;}
function editArea(){return area||(tool==='Select'&&selectedCell())||currentArea();}
function redrawLabel(){
    if(area)return area.lane==null&&area.end-area.start===16&&area.start%16===0?'Redraw bar':'Redraw range';
    if(target==='This lane')return 'Redraw lane';
    return target==='This bar'?'Redraw bar':'New phrase';
}
function hasEditableStep(scope){
    const lo=scope?scope.start:0,hi=scope?scope.end:s.bars*16;
    return s.lanes.some((l,r)=>{
        if(l.keep||scope&&scope.lane!=null&&scope.lane!==r)return false;
        for(let k=Math.ceil(lo);k<hi;k++)if(!Phrase.protectedAt(s,r,k))return true;
        return false;
    });
}
function assign(f,append){
    if(!f)return;temporarySound=null;remember();const l=s.lanes[lane];
    const cut=f===file&&drawer&&chosenCut?{start:chosenCut.start*1000,end:chosenCut.end*1000}:null;
    if(append){
        const slots=l.sounds.map((_,i)=>Phrase.poolSlot(l,i)),i=slots.findIndex(v=>v.path===f&&JSON.stringify(v.cut||null)===JSON.stringify(cut));
        if(i<0){slots.push({path:f,cut,gain:1});l.sounds.push(f);if(l.weights)l.weights.push(1);}
        l.sampleSlots=slots;
    }else Phrase.replacePool(s,lane,[{path:f,cut:cut}]);
    changed((append?'Added to ':'Assigned to ')+l.name);
}
function newLane(name,sounds){if(s.lanes.length>=24){say('All 24 lanes are in use');return -1;}var note=36;while(s.lanes.some(l=>l.note===note))note++;s.lanes.push(Phrase.lane(name||'Layer '+(s.lanes.length+1),note,sounds));return s.lanes.length-1;}
function engine(tag,str){try{
    var d=JSON.parse(str);
    if(tag==='boot'){send('hello');return;}
    if(tag==='materials'){if(d.token===materialToken)profiles=d.profiles;return;}
    if(tag==='hello'){if(ready)return;ready=true;profiles=d.profiles||{};phraseFiles=d.phrases||[];if(!loadedSession){s=Phrase.session(d.kit);Phrase.phrase(s);Phrase.damage(s,null,profiles);}setNative();syncMode();compile('Loading phrase');return;}
    if(tag==='ready'&&d.id===rev){requestLaneWave(lane);if(d.pads)loadMidiPads(d.pads);waiting={id:d.id,file:d.file,ms:d.ms,missing:d.missing,tempo:s.tempo,bars:s.bars,epoch:sessionEpoch,dock:dockPrepared,levels:d.levels,caption:renderCaption,fast:fastRender,pad:renderPad,trayKey:temporarySound&&temporarySound.tray?temporarySound.key:''};loadDeck();return;}
    if(tag==='failed'&&d.id===rev){wantPlay=false;say(d.message);return;}
    if(gestureReply(tag,d)||trayResult(tag,d))return;
    if(tag==='results'&&d.token===queryToken){rows=d;folder=d.folder;page=d.page;mgraphics.redraw();return;}
    if(tag==='newpalette'){selectPalette(d.name,true);say('Palette saved · '+palette);return;}
    if(tag==='favorites'||tag==='indexed'){if(drawer)list();return;}
    if(tag==='waveform'){waveformResult(d);return;}
    if(tag==='preview'&&!(menu&&menu.gestures)&&d.path===file&&drawer&&(!d.token||d.token===browserToken)){seconds=d.seconds;outlet(0,'preview',d.file);mgraphics.redraw();return;}
    if(tag==='kitdraw'){if(d.epoch!==sessionEpoch)return;remember();let count=0;for(const [index,f,old] of d.rows){const l=s.lanes[index];if(!l||l.keep||JSON.stringify(l.sounds)!==old)continue;Phrase.replacePool(s,index,[{path:f}]);count++;}changed('Drew '+count+' new lane sounds');return;}
    if(tag==='draw'){if(d.epoch!==sessionEpoch||!s.lanes[d.lane]||JSON.stringify(s.lanes[d.lane].sounds)!==d.previous)return;remember();Phrase.replacePool(s,d.lane,[{path:d.path}]);changed('New sound on '+s.lanes[d.lane].name);return;}
    if(tag==='refreshed'){if(drawer)list();return;}
    if(tag==='loaded'){replaceSession(d.s);return;}
    if(tag==='saved'){if(d.epoch===sessionEpoch){s.title=d.title;persist();}lastSave=d.path;phraseFiles=[d.path].concat(phraseFiles.filter(p=>p!==d.path)).slice(0,12);say('Saved '+d.path);return;}
    if(tag==='capture'){
        if(d.destination)lastSave=d.folder;
        if(d.mode==='namedTake'){
            if(d.epoch===sessionEpoch){
                const kept=(s.takes||[]).find(v=>v.folder===d.archive);
                if(kept){kept.name=base(d.folder);kept.folder=d.folder;if(take&&take.archive===d.archive)chooseTake(kept);persist();}
            }
            say('Saved take in '+d.folder);return;
        }
        if(d.mode==='keep'){
            if(d.epoch!==sessionEpoch)return;
            pendingCatch=null;if(!s.takes)s.takes=[];const kept={folder:d.folder,pass:d.pass,bars:d.bars};
            s.takes.push(kept);dockFeedback('Caught pass '+(d.pass+1)+' · take '+s.takes.length);caughtKeys[d.id+'/'+d.pass]=kept;chooseTake(kept);say('Caught pass '+(d.pass+1)+' · Takes to listen or export');return;}
        if(d.mode==='resample'){
            if(d.epoch!==sessionEpoch){say('Resample saved to '+d.folder);return;}remember();var i=newLane('Resample',[d.files[0]]);if(i>=0){var h=Phrase.hit(i,d.start,127);h.gate=d.steps;h.fixed=true;h.seed=(Date.now()>>>0);s.hits.push(h);s.lanes[i].volume=1;lane=i;changed('Resampled passage to a new lane');}
        }else if(d.mode==='liveStems'||d.mode==='liveLoop'||d.mode==='liveMidi')deferred(function(){insertLive(d);});
        else say('Saved '+d.files.length+' WAV'+(d.files.length===1?'':'s')+' + MIDI in '+d.folder);return;
    }
    if(tag==='takeAudio'){if(d.epoch===sessionEpoch&&d.token===listenToken&&d.folder===take?.archive&&!playing){listening=true;outlet(0,'preview',d.path);say('Listening to caught pass '+(d.pass+1));}return;}
    if(tag==='error'&&d.command==='capture'&&pendingCatch&&d.epoch===sessionEpoch){pendingCatch=null;maintain();}
    if(tag==='error'||tag==='status')say(d.message);
}catch(e){say('Audio engine · '+e.message);}}
var recentSound=null,pendingCatch=null,caughtKeys={},listening=false,listenToken=0;
function chooseTake(o){s.outputTake={archive:o.folder,pass:o.pass,bars:o.bars};take=Object.assign({epoch:sessionEpoch},s.outputTake);maintain();persist();}
function stopListen(){listenToken++;if(listening){listening=false;outlet(0,'audstop','bang');}}
function auditiondone(){if(listening){listening=false;say('Caught pass finished');}}
function hearTake(){if(listening){stopListen();say('Audition stopped');return;}if(!take||!take.archive)return say('Catch or select a take first');
    if(playing&&s.followLive)return say('Stop Live to audition a saved take');if(playing||wantPlay)stopNow();
    send('takeAudio',{folder:take.archive,epoch:sessionEpoch,token:++listenToken});}
function catchPass(ref){
    if(gestureHold&&gestureHold.heard)return say('Apply the gesture and catch a complete pass');
    if(ref&&partialPass===ref.id+'/'+ref.pass){dockFeedback('Catch the next full pass');return say('Audio changed during this pass · catch the next complete pass');}
    if(!ref||ref.epoch!==sessionEpoch)return say('Press Play, then Catch whenever you hear a pass you like');
    if(pendingCatch)return say('Saving the caught pass…');
    const saved=caughtKeys[ref.id+'/'+ref.pass];if(saved){dockFeedback('Pass already in Takes');chooseTake(saved);return say('That pass is already in Takes');}
    pendingCatch=Object.assign({},ref);maintain();capture('keep',ref);
}
// Read the sounding DSP bank on the click, including inside the very first pass.
function catchposition(value){
    const n=Math.floor(value/10),pass=Math.floor(value-n*10),bank=deck[n];
    if(playing&&bank&&pass>=0&&pass<4)catchPass({id:bank.id,pass,bars:bank.bars,epoch:bank.epoch});
    else catchPass(recentSound);
}
function takesMenu(z,page){
    const all=s.takes||[],end=Math.max(0,all.length-page*8),start=Math.max(0,end-8);
    const labels=[],calls=[];
    function offer(label,fn){labels.push(label);calls.push(fn);}
    if(take&&take.archive)offer('Save selected take as…',()=>capture('namedTake'));
    if(take&&take.archive)offer(listening?'Stop audition':'Listen to selected take',hearTake);
    if(lastPass)offer('Catch previous complete pass',()=>catchPass(lastPass));
    offer('Output follows last complete pass',()=>{stopListen();take=null;delete s.outputTake;persist();maintain();say('Output follows the last completed pass');});
    for(let i=end-1;i>=start;i--){const v=all[i];offer((take&&v.folder===take.archive?'●  ':'')+(v.name||('Take '+(i+1)))+'  ·  pass '+(v.pass+1),()=>{stopListen();chooseTake(v);say('Selected take '+(i+1)+' for audition and output');});}
    if(start)offer('Older takes  ›',()=>takesMenu(z,page+1));
    if(page)offer('‹  Newer takes',()=>takesMenu(z,page-1));
    pop(z,labels,i=>calls[i](),216);
}
function outputMenu(z){
    const current=take||lastPass,ref=current&&Object.assign({},current);
    const takes=s.takes||[],index=ref&&ref.archive?takes.findIndex(t=>t.folder===ref.archive):-1;
    const title=ref&&ref.archive?(index>=0?'Take '+(index+1):'Saved take'):'Last complete pass';
    const name=index>=0&&takes[index].name;
    const heading=ref?title+(name?' · '+trim(name,19):'')+' · pass '+(ref.pass+1):'Play one full pass to export';
    const labels=['Save loop + MIDI as…','Save stems + loop as…','Send loop to Live','Send stems to Live','Write MIDI clip to Live','Resample target to new lane'];
    const modes=['loop','stems','liveLoop','liveStems','liveMidi','resample'];
    pop(z,ref?labels:[],i=>{if(ref&&ref.epoch===sessionEpoch)capture(modes[i],ref);},308);
    menu.heading=heading;menu.outputRef=ref;maintain();mgraphics.redraw();
}
function capture(mode,source){const ref=source||take||lastPass;if(!ref){say('Let one complete pass play, then capture it');return;}
    const a=editArea();if(mode==='resample'&&ref.bars!==s.bars){say('Capture a pass at the current length before resampling');return;}if(mode==='resample'&&ref.epoch!==sessionEpoch){say('Capture a pass from this phrase first');return;}
    const request={archive:ref.archive||'',id:ref.id,pass:ref.pass,mode,range:mode==='resample'&&a?[a.start,a.end]:null,lane:mode==='resample'&&a?a.lane:null,epoch:sessionEpoch};
    if(['loop','stems','namedTake'].includes(mode)){
        if(pendingExport)return say('Finish or cancel the open save dialog');
        pendingExport=request;maintain();
        const label=mode==='namedTake'?'Take':mode==='stems'?'Stems':'Loop';
        const sourceTake=ref.archive&&(s.takes||[]).find(v=>v.folder===ref.archive);
        const title=sourceTake&&sourceTake.name||s.title||'Recast';
        say('Name the '+label.toLowerCase()+' folder and choose where to save it');
        deferred(()=>{if(pendingExport===request)outlet(0,'savebundle',title+' '+label+' '+(ref.pass+1));});return;
    }
    send('capture',request);say('Writing pass '+(ref.pass+1));
}
function exportcancel(){pendingExport=null;maintain();say('Save canceled');}
function exportpath(){
    const destination=arrayfromargs(arguments).join(' '),request=pendingExport;pendingExport=null;
    if(!destination||!request||request.epoch!==sessionEpoch){maintain();return;}
    send('capture',Object.assign({},request,{destination}));maintain();say('Writing '+base(destination));
}
function liveNotes(clip,beats){const raw=clip.call('get_notes_extended',0,128,0,beats);if(raw&&raw.notes)return raw.notes;let str=typeof raw==='string'?raw:raw.join(' ');if(str.indexOf('dictionary ')===0)str=new Dict(str.slice(11)).stringify();return JSON.parse(str).notes;}
function insertLive(d){
    let made=0;try{const song=new LiveAPI(null,'live_set'),at=Math.max(0,Math.floor(Number(song.get('current_song_time'))/4)*4);
        if(d.mode==='liveMidi'){
            const tr=new LiveAPI(null,'this_device canonical_parent');if(tr.type!=='Track')throw Error('Place the device directly on a MIDI track');
            let index=-1;for(let i=0;i<tr.get('clip_slots').length/2;i++){const slot=new LiveAPI(null,tr.unquotedpath+' clip_slots '+i);if(!Number(slot.get('has_clip'))){index=i;break;}}
            if(index<0)throw Error('Add an empty Session scene');const slot=new LiveAPI(null,tr.unquotedpath+' clip_slots '+index);slot.call('create_clip',d.bars*4);
            const clip=new LiveAPI(null,tr.unquotedpath+' clip_slots '+index+' clip');clip.set('name','Recast · pass '+(d.pass+1));clip.call('add_new_notes',JSON.stringify({notes:d.events.map(e=>({pitch:e[0],start_time:e[1],duration:Math.max(.001,e[2]),velocity:e[3],mute:0}))}));
            const count=liveNotes(clip,d.bars*4).length;if(count!==d.events.length)throw Error('Stored note count '+count+' differs from '+d.events.length);say('Added a MIDI clip to scene '+(index+1));return;
        }
        const files=d.mode==='liveStems'?d.files.slice(1):d.files;for(const f of files){const index=song.get('tracks').length/2;song.call('create_audio_track',-1);const tr=new LiveAPI(null,'live_set tracks '+index);
            tr.set('name',base(f).replace(/\.wav$/,''));tr.call('create_audio_clip',f,at);made++;const cl=new LiveAPI(null,tr.unquotedpath+' arrangement_clips 0');if(Number(cl.id)){cl.set('warping',0);cl.set('looping',0);}}
        say('Added '+made+' audio track'+(made===1?'':'s')+' at bar '+(at/4+1));
    }catch(e){say('Live transfer · '+made+' audio clips added · '+e.message+' · files in '+d.folder);}}
function bpm(v){if(s.followLive){setNative();return say('Tempo follows the Live Set');}v=Phrase.clamp(Number(v)||s.tempo,30,300);if(v!==s.tempo){remember();s.tempo=v;changed('Tempo '+v);}}
function search(){var a=arrayfromargs(arguments);if(a[0]==='text')a.shift();query=a.join(' ').trim();page=0;file='';list();}
function savefile(){const p=arrayfromargs(arguments).join(' ');if(p)send('save',{path:p,s:s,epoch:sessionEpoch});}
function openfile(){const p=arrayfromargs(arguments).join(' ');if(p)send('load',{path:p});}
function addroot(){const p=arrayfromargs(arguments).join(' ');if(p)send('root',{path:p});}
function folderdrop(){const args=arrayfromargs(arguments);const p=args.join(' ').replace(/^Macintosh HD:(?=\/)/,'');if(/\.(wav|aiff?|flac|mp3|m4a|ogg|caf)$/i.test(p))assign(p,false);else send('root',{path:p});}
function notifydeleted(){releaseGesture();if(tempoObserver){tempoObserver.property='';tempoObserver.id=0;}if(tempoTask)tempoTask.cancel();for(const t of asyncTasks)t.cancel();}
function rgb(hex,a){const n=parseInt(hex.slice(1),16);G.set_source_rgba(((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255,a==null?1:a);}
function boxfill(x,y,w,h,c){if(w<=0||h<=0)return;rgb(c);G.rectangle(x,y,w,h);G.fill();}
function line(x,y,x2,y2,c,width){rgb(c);G.set_line_width(width||1);G.move_to(x,y);G.line_to(x2,y2);G.stroke();}
function label(str,x,y,sz,c,bold){G.select_font_face('Helvetica Neue','normal',bold?'bold':'normal');G.set_font_size(sz);rgb(c||C.fg);G.move_to(x,y);G.show_text(String(str));}
function trim(str,n){str=String(str||'');return str.length>n?str.slice(0,Math.max(1,n-1))+'…':str;}
function zone(id,x,y,w,h,tip,data){controls.push({id,x,y,w,h,tip,data});}
function rounded(x,y,w,h,r,c){rgb(c);G.rectangle_rounded(x,y,w,h,r,r);G.fill();}
function btn(id,str,x,y,w,on,tip,h){
    h=h||28;const paper=C===face,strong=id==='generate'||id==='play',active=!!on;
    const fill=paper?(strong?face.fg:active?face.mint:face.raised):(active?C.mint:C.raised);
    rounded(x,y,w,h,paper?2:3,fill);
    if(paper&&!strong&&!active)line(x+2,y+h-1,x+w-2,y+h-1,'#b8b6a8');
    label(str,x+7,y+h/2+4,12,paper&&(strong||active)?face.ink:active?C.ink:C.fg,strong||active);
    zone(id,x,y,w,h,tip);
}
function quietBtn(id,str,x,y,w,enabled,tip){
    if(enabled){btn(id,str,x,y,w,false,tip);return;}
    label(str,x+8,y+18,12,C.dim);
}
function range(id,name,val,x,y,w,tip,col){const c=col||C.mint;label(name,x,y+10,11,C.muted);const value=id==='velocity'?Math.max(1,Math.round(val*127)):id==='pan'?(Math.abs(val-.5)<.005?'C':Math.round(Math.abs(val-.5)*200)+(val<.5?'L':'R')):id==='volume'?Math.round(val*150)+'%':id==='offset'?((val-.5)*.96).toFixed(2):Math.round(val*100)+'%';label(value,x+w-32,y+10,11,C.fg);
    boxfill(x,y+20,w,4,C.edge);boxfill(x,y+20,w*val,4,c);boxfill(x+val*(w-4),y+16,4,12,c);zone('slider',x,y,w,32,tip,id);}
function explain(str,x,y,max){label(trim(str,max),x,y,12,C.muted);}
function paint(){
    const W=1080,H=700;controls=[];C=display;boxfill(0,0,W,H,C.bg);
    C=face;boxfill(0,0,W,100,C.bg);wordmark();
    btn('play',s.followLive?(playing?'■ Stop Live':'▶ Play Live'):playing?'■  Stop':wantPlay?'Cancel':'▶  Play',161,13,88,playing||wantPlay,'Play or stop the phrase');
    label('BPM',259,50,8,C.dim,true);btn('tap','Tap',330,13,45,false,'Tap at least twice to set the tempo');
    btn('livebpm',s.followLive?'Live sync ▾':'Clock ▾',590,13,78,!!s.followLive,'Choose Follow Live or an independent clock');btn('bars',s.bars+(s.bars===1?' bar ▾':' bars ▾'),385,13,72,false,'Choose phrase length. Expansion repeats the existing phrase');
    btn('style',Phrase.styles[s.style]+' ▾',467,13,118,false,'Rhythmic vocabulary for the next phrase');
    quietBtn('undo','Undo',673,13,49,history.length,'Undo your last edit');quietBtn('redo','Redo',727,13,49,future.length,'Redo an undone edit');
    btn('file','File ▾',781,13,60,false,'Open or save a phrase');
    btn('library',drawer?'Close library':'Library',846,13,97,drawer,'Browse and audition alongside the grid');
    btn('output','Output ▾',952,13,108,false,'Export or send the captured pass into Live');
    line(18,51,1060,51,C.edge);
    btn('generate',redrawLabel(),18,62,96,true,area?'Generate inside the highlighted passage':target==='All lanes'?'Generate a fresh motif across the whole phrase':'Generate a fresh motif in '+target.toLowerCase());
    btn('vary','Vary',121,62,43,false,'Give the groove an answer or an ending inside the target');btn('compare','▾',165,62,20,false,'Compare the working phrase with variations');
    btn('damage','Write gestures',192,62,103,false,'Write conditional effects in the target');
    btn('target',(area?'Selection':target==='All lanes'?'Whole phrase':target)+' ▾',302,62,111,false,'Choose which lanes and time range to change');
    line(449,63,449,91,C.edge);drawCatch();btn('takes','Takes'+(s.takes&&s.takes.length?' '+s.takes.length:'')+' ▾',593,62,99,!!take,'Listen to a catch or choose a take for output');
    overviewRail();C=display;
    const gridRight=drawer?698:1060,left=157,top=163,rh=42,cw=(gridRight-left)/16;
    const maxVisible=6,group=Math.floor(lane/maxVisible)*maxVisible;
    btn('prevbar','‹',18,109,28,false,'Previous bar');label('Bar '+(bar+1)+' / '+s.bars,56,127,13,C.fg,true);btn('nextbar','›',121,109,27,false,'Next bar');
    for(let j=0;j<16;j++)label(j%4===0?String(j/4+1):['','e','&','a'][j%4],left+j*cw+5,146,j%4?10:14,j%4?C.dim:C.fg,j%4===0);
    boxfill(157,104,220,27,C.panel);toolKey('steps','Pencil',158,60,tool==='Steps','One click adds or removes the entire step');
    toolKey('select','Select',221,60,tool==='Select','Drag through a lane to select hits and silence');
    btn('protect','Protect',381,104,68,false,'Protect or release the selected passage, including silence');
    btn('allbar','Select bar',453,104,80,false,'Select this bar across all lanes');quietBtn('clear','Clear',537,104,53,area||selected||selectedRegion,'Clear the selected range');btn('follow','Scroll',621,104,63,follow,'Scroll the grid to the bar that is playing');
    toolKey('interrupt','Interrupt',285,92,tool==='Interrupt','Draw a shaped interruption across time on a lane or the whole mix');
    const hits=scoreIndex().cells,answer=markedAnswer(),soloed=s.lanes.some(l=>l.solo);
    line(18,153,gridRight,153,C.edge);
    for(let row=0;row<maxVisible;row++){
        const r=row+group,y=top+row*rh,l=s.lanes[r];if(!l)continue;
        const c=color[r%color.length];boxfill(18,y,134,rh-3,r===lane?'#344147':C.panel);boxfill(18,y,3,rh-3,c);
        label(trim(l.name,12),26,y+17,13,r===lane?C.fg:C.muted,true);if(l.keep){strokeBox(137,y+24,8,7,c);line(139,y+23,139,y+21,c);line(139,y+21,143,y+21,c);line(143,y+21,143,y+23,c);}label(trim(base(l.sounds[0])||'Choose a sound',15),26,y+32,10,C.dim);
        zone('lane',18,y,97,rh-3,'Select '+l.name+' and its sound',r);
        drawLaneLevel(r,26,y+36,81,c);
        const mx=115;label(l.mute?'M●':'M',mx,y+15,10,l.mute?C.orange:C.dim,true);zone('mute',mx-2,y,18,19,'Mute '+l.name,r);
        label(l.solo?'S●':'S',mx+19,y+15,10,l.solo?C.mint:C.dim,true);zone('solo',mx+16,y,20,19,'Solo '+l.name,r);
        for(let j=0;j<16;j++){
            const x=left+j*cw,k=bar*16+j,hs=hits.get(r+':'+k)||[],locked=Phrase.protectedAt(s,r,k),sel=area&&Phrase.covers(area,r,k);
            const first=j%4===0,last=j%4===3;
            boxfill(x,y,cw-(last?2:0),rh-3,sel?'#334848':r===lane?(j%8<4?'#27363b':'#243137'):(j%8<4?'#202c32':'#1d282e'));
            const beatLine=first?'#546264':'#354248';
            line(x+.5,y+1,x+.5,y+(first?rh-4:5),beatLine);
            if(!hs.length)line(x+cw*.42,y+23,x+cw*.52,y+23,'#465154');
            if(hs.length)noteGlyph(x,y,cw,hs[0],l.mute||soloed&&!l.solo?'#627075':c,selected&&selected.lane===r&&selected.step===k);
            if(locked)boxfill(x+2,y+1,cw-6,2,C.mint);
            if(sel)boxfill(x,y+rh-6,cw-2,2,C.fg);
            const wrap=hs.length&&hs[0].loopTo&&k>=s.bars*16-4&&hs[0].loopTo;
            const tip=wrap?'Continues across the loop to '+s.lanes[wrap.lane].name+' at '+positionName(wrap.step):'Step '+(j+1)+' · '+l.name;
            zone('cell',x,y,cw-1,rh-2,tip,{lane:r,step:k});
        }
        for(const v of s.interruptions||[])drawRegionOverlay(r,y,{left,cw},v,v===selectedRegion);
    }
    const answerLabel=drawAnswer(answer,left,top,cw,rh,group);
    if(answerLabel&&!drawer){circle(730,118,3,color[answer.cue.lane%6]);mono(answerLabel,740,122,11,C.fg);}
    const auditioning=gestureHold&&gestureHold.heard;
    const playStep=auditioning?gestureHold.start+gesturePosition*gestureHold.tempo/15000:
        playing&&cursor&&cursor.epoch===sessionEpoch&&cursor.bars===s.bars?cursor.f*cursor.bars*16:-1;
    if(Math.floor(playStep/16)===bar)boxfill(left+(playStep%16)*cw,top-9,2,rh*Math.min(6,s.lanes.length-group)+7,auditioning?C.orange:C.fg);
    line(18,417,gridRight,417,C.edge);
    btn('lanePrev','‹',18,425,22,false,'Previous group of lanes');btn('laneNext','›',42,425,22,false,'Next group of lanes');
    btn('addLane','+ Lane',68,425,58,false,'Add another instrument or recording');btn('sound','Browse',131,425,65,drawer,'Open library for '+s.lanes[lane].name);
    btn('swap','New sound',201,425,78,false,'Replace only this lane’s sound from its palette');btn('keep',s.lanes[lane].keep?'Held':'Hold lane',284,425,72,s.lanes[lane].keep,'Keep this lane during generation');
    if(tool==='Select'&&selected&&(!area||area.lane!=null))
        btn('answerThis','Answer this ▾',361,425,103,false,'Choose another lane to answer the selected rhythm');
    else btn('buildAround','Build around',361,425,103,false,'Keep '+s.lanes[lane].name+' and rewrite the other free lanes around its rhythm');
    btn('kitdraw','Redraw kit',469,425,86,false,'Replace sounds on all unheld lanes, respecting each palette');
    label('Drop audio or folder',573,443,11,C.muted);
    const l=s.lanes[lane];if(tool!=='Interrupt')label(trim(l.name+'  /  MIDI '+l.note,26),18,489,16,color[lane%color.length],true);
    const h=selected&&s.hits.find(h=>h.lane===selected.lane&&Math.floor(h.step)===selected.step);
    if(tool==='Interrupt'){regionInspector(gridRight);}
    else if(h){label('Bar '+(Math.floor(h.step/16)+1)+' · '+(Math.floor(h.step)%16+1),161,489,13,C.fg,true);
        btn('gesture',h.gesture==='Straight'?'Gesture ▾':h.gesture+' ▾',246,467,106,false,'Hold to audition a gesture, then choose Apply to keep it');
        btn('every',(h.every>1?'Pass ×'+h.every:'Each pass')+' ▾',359,467,89,false,'Apply the gesture every pass, every second pass, or every fourth');
        btn('reverse',h.reverse?'◀ Reverse':'Reverse',454,467,83,h.reverse,'Toggle reverse on the selected steps');
        btn('gate','Gate '+Number(h.gate.toFixed(2))+' ▾',544,467,110,false,'Length in sixteenth-note steps');
        range('velocity','Velocity',h.velocity/127,18,510,146,'Set velocity for all selected hits');
        range('chance','Play chance',h.chance==null?1:h.chance,180,510,146,'Probability for each of the four repeatable passes');
        range('offset','Timing offset',(h.offset+.48)/.96,344,510,146,'Move selected hits up to half a step early or late');
        btn('pitch','Step pitch '+signedPitch(h.pitch)+' ▾',512,508,112,false,'Tune selected hits relative to their lane in semitones');
        btn('artMore','Edit ▾',626,508,64,false,'Copy, paste or move selected hits');
    }else{
        if(area||selected)btn('gesture','Gesture ▾',165,467,123,false,'Try a gesture across the selected passage');
        else btn('pool',l.pick==='weighted'?'Weighted ▾':'Round robin ▾',165,467,123,false,'How this lane selects between its assigned sounds');
        btn('chokeTo',l.chokes==null?'Chokes: none ▾':'Chokes: '+s.lanes[l.chokes].name+' ▾',295,467,140,false,'Cut the specified lane when this lane plays');
        btn('sourceOption','Cuts / duck ▾',550,467,113,false,'Choose fragment starts, length range and ducking');
        btn('layersound',l.sounds.length+' sound'+(l.sounds.length===1?'':'s')+' ▾',442,467,103,false,'Inspect this lane’s source pool and weights');
        range('volume','Lane volume',l.volume/1.5,18,510,111,'Adjust the gain of the entire lane');
        range('pan','Pan',(l.pan+1)/2,142,510,82,'Place this lane in the stereo field');
        btn('job','Job  ·  '+Phrase.laneJob(s,lane)+' ▾',239,507,144,false,'Choose what this lane contributes to the next phrase');
        btn('lanePhrase','Redraw rhythm',390,507,113,false,'Generate a fresh rhythm for '+l.name+' across every bar. Keep its sounds and protected steps.');
        btn('lanePitch','Lane pitch '+signedPitch(l.pitch)+' ▾',512,508,116,false,'Tune every sound on '+l.name+'. Choose an interval or type semitones.');
        btn('pitchDown','−',633,508,26,false,'Tune '+l.name+' down one semitone');
        btn('pitchUp','+',664,508,26,false,'Tune '+l.name+' up one semitone');
    }
    if(!drawer&&tool!=='Interrupt'){if(h&&inspectorOpen)drawHitTiming(h);else if(!h)drawLaneWave();}
    if(h&&inspectorOpen&&tool!=='Interrupt')actionInspector(h,gridRight);else{C=face;boxfill(0,555,drawer?705:W,100,C.bg);const rw=(gridRight-48)/5-9;
    const ranges=[['density','Density'],['swing','Swing'],['drift','Loose timing'],['frequency',drawer?'Frequency':'Glitch frequency'],['severity',drawer?'Depth':'Glitch depth']];
    for(let i=0;i<ranges.length;i++){const [id,name]=ranges[i];sliderRail(id,name,s[id],18+i*(rw+9),590,rw,id==='density'?'Shapes the next New phrase or Vary':i<3?'Updates playback at the next pass':'Shapes the next Write gestures',i>2?C.orange:C.mint);}
    for(const [from,to,title] of [[0,1,'NEW PHRASE'],[1,3,'PLAYBACK'],[3,5,'WRITE GESTURES']]){
        const ax=18+from*(rw+9),end=18+to*(rw+9)-9;mono(title,ax,574,9,C.muted);line(ax,580,end,580,C.edge);
    }
    C=display;
    }
    if(drawer)drawLibrary();
    line(18,656,1060,656,C.edge);circle(23,677,3.2,playing?C.orange:C.mint);
    label(trim(help||answerLabel||message,143),35,682,12,help?C.muted:C.mint);
    if(menu&&menu.gestures){drawGestureChoices();return;}
    if(menu){const m=menu;const n=m.items.length;const width=m.w||190;const cols=n>12?2:1,per=Math.ceil(n/cols);
        const header=m.heading?29:0,height=header+per*24,mx=Math.min(m.x,1063-width*cols),my=Math.min(m.y,651-height);
        boxfill(mx-2,my-2,width*cols+4,height+4,C.edge);boxfill(mx,my,width*cols,height,C.panel);
        if(header){label(m.heading,mx+8,my+18,12,C.mint,true);line(mx+6,my+header-2,mx+width-6,my+header-2,C.edge);}
        controls=[];zone('dismiss',0,0,1080,700,'Close menu');m.items.forEach((v,i)=>{const xx=mx+Math.floor(i/per)*width,yy=my+header+(i%per)*24;label(trim(v,Math.floor(width/7)),xx+8,yy+16,12,C.fg);zone('pick',xx,yy,width,24,v,i);});}
}
function drawLibrary(){if(drawerTab==='Pads')return drawTray();const x=714,laneInk=color[lane%6];boxfill(x,101,346,550,'#202c32');
    boxfill(x,101,3,550,laneInk);label('Library',x+12,132,21,C.fg,true);mono('→ '+trim(s.lanes[lane].name,19).toUpperCase(),x+108,131,12,laneInk);
    btn('padsTab','Pads',957,110,58,false,'Return to the four audition pads');btn('closeLib','×',1020,110,27,false,'Close library');btn('palette','Palette: '+trim(palette,13)+' ▾',726,152,150,false,'Choose the collection to browse and draw from');
    btn('libmode',drawerMode+' ▾',882,152,95,false,'Browse folders, all files, or favorites');btn('manage','Manage ▾',983,152,66,false,'Add folders, save this folder as a palette or refresh the library');
    label('Search',727,209,11,C.muted,true);btn('up','↑',726,227,28,false,'Go up one folder');label(trim(folder?folder.split('/').slice(-2).join(' / '):drawerMode==='Favorites'?'Favorite sounds':drawerMode==='Files'?'All files in palette':'Library folders',32),761,245,12,C.muted,true);
    btn('pgprev','‹',983,226,28,false,'Previous results');btn('pgnext','›',1018,226,28,false,'Next results');
    (rows.rows||[]).forEach((v,i)=>{
        const y=262+i*32,selected=v.p===file,showPath=!v.dir&&(query||drawerMode!=='Folders');
        boxfill(725,y,321,31,selected?'#35484b':i%2?'#212e34':'#253239');
        if(selected)boxfill(725,y,3,31,laneInk);
        fileIcon(734,y+10,v.dir,v.star,selected?laneInk:v.dir?C.orange:C.muted);
        label(trim(v.n,39),755,y+(showPath?13:20),12,C.fg,selected);
        if(showPath)mono(trim(v.p.split('/').slice(-3,-1).join(' / '),48),755,y+26,8,C.dim);
        if(v.dir)label('›',1032,y+20,13,C.dim);
        zone('row',725,y,321,31,v.p,v);
    });
    if(!(rows.rows||[]).length)explain(rows.offline?'Drive offline · connect it or choose Starter kit.':'No matches. Try another folder or search.',727,294,50);
    label((rows.total||0)+' results  ·  '+((rows.page||0)+1)+' / '+(rows.pages||1)+(rows.offline?'  ·  offline folders '+rows.offline:''),727,533,10,C.dim);
    if(file){wavePanel({id:'libraryWave',x:726,y:541,w:242,h:34},browserWave,chosenCut);
        btn('libZoom',browserWave&&(browserWave.a||browserWave.z<browserWave.seconds)?'Full file':'Zoom cut',974,541,74,false,'Zoom into the chosen fragment',24);}
    btn('preview','▶ Preview',726,585,79,false,'Audition this file separately from the groove');btn('star','★',810,585,28,false,'Toggle favorite');
    btn('append','+ Pool',843,585,60,false,'Add as another source on this lane');btn('assign','Assign to '+trim(s.lanes[lane].name,11),908,585,139,true,'Replace the sounds on this lane');
    btn('context',temporarySound?'End in-groove preview':'Hear in groove',726,616,129,!!temporarySound,'Temporarily swap this file into the selected lane during playback');
    if(file)btn('cutFile','Four cuts',861,616,77,false,'Deal four cuts from this recording');
    if(chosenCut){label(timeText(chosenCut.start),944,633,10,C.muted);btn('clearCut','×',1021,616,26,false,'Clear the fragment and use the full file',24);}
    
}
function fieldSteps(){if(area)return s.hits.filter(h=>Phrase.covers(area,h.lane,h.step));return selected?s.hits.filter(h=>h.lane===selected.lane&&Math.floor(h.step)===selected.step):[];}
function answerMenu(z){
    const call=fieldSteps(),source=call.length?call[0].lane:-1;
    if(!call.length||call.some(h=>h.lane!==source))return say('Select one or more hits on a single lane');
    const solo=s.lanes.some(l=>l.solo);
    const lanes=s.lanes.map((_,i)=>i).filter(i=>{const l=s.lanes[i];return i!==source&&!l.keep&&!l.mute&&l.sounds.length&&(!solo||l.solo);});
    if(!lanes.length)return say('Give another lane a sound and make it audible and unheld to answer');
    pop(z,lanes.map(i=>s.lanes[i].name+'  ·  MIDI '+s.lanes[i].note),i=>{
        const r=lanes[i],before=JSON.stringify(s),result=Phrase.answerThis(s,call,r);
        if(result.error)return say(result.error);
        remember(before);activeLane(r);bar=Math.floor(result.hits[0].step/16);follow=false;
        selected={lane:r,step:Math.floor(result.hits[0].step)};tool='Select';inspectorOpen=true;
        changed(s.lanes[r].name+' answers '+s.lanes[source].name+' at '+positionName(result.hits[0].step));inspectHit();
    },220);
    menu.heading='Answer '+s.lanes[source].name+' on…';mgraphics.redraw();
}
var exactLane=null;
function signedPitch(v){const n=Number(v)||0;return (n>0?'+':'')+Number(n.toFixed(2));}
function setLanePitch(l,value){
    if(l!==s.lanes[lane]||!Number.isFinite(value))return;
    const pitch=Math.round(Phrase.clamp(value,-48,48)*100)/100;
    if(pitch===(l.pitch||0))return;
    remember();l.pitch=pitch;changed(l.name+' pitch '+signedPitch(pitch)+' semitones',true);
}
function numeric(k,v){
    const field=self.patcher.getnamed('exact');if(!field)return;
    exactField=k;exactLane=k==='lanePitch'?s.lanes[lane]:null;
    field.hidden=0;field.message('set',v);self.patcher.bringtofront(field);field.message('select');
    say(k==='lanePitch'?'Enter lane pitch in semitones (−48 to +48) and press Return':'Type '+k+' and press Return');
}
function exactval(v){
    if(!exactField)return;
    const key=exactField,targetLane=exactLane;exactField='';exactLane=null;self.patcher.getnamed('exact').hidden=1;
    v=Number(v);if(!Number.isFinite(v))return;
    if(key==='lanePitch')return setLanePitch(targetLane,v);
    setField(key,key==='gate'?Phrase.clamp(v,.01,256):key==='velocity'?Math.round(Phrase.clamp(v,1,127)):Phrase.clamp(v,-48,48));
}
function setField(k,v){remember();fieldSteps().forEach(h=>{if(k==='gesture')Phrase.editSequence(h,v==='Straight'?[]:[{type:v}]);else h[k]=v;if(k==='gate')delete h.loopTo;h.generatedGesture=false;});changed('Updated selected steps');inspectHit();}
function pop(z,items,fn,w){const search=self.patcher.getnamed('search');if(drawer&&search)search.hidden=1;menu={x:z.x,y:z.y+z.h+2,items:items,fn:fn,w:w};mgraphics.redraw();}
function activeLane(r){leaveTray();hoverHit=null;resetInspection();requestLaneWave(r);if(temporarySound){temporarySound=null;compile('Back to assigned sounds',true);}lane=r;selected=null;area=null;if(drawer){palette=s.lanes[r].palette||'All';folder='';file='';chosenCut=null;browserWave=null;page=0;list();if(drawerTab==='Pads')openTray();}mgraphics.redraw();}
function wholeRange(n){return {lane:null,start:n*16,end:(n+1)*16};}
function setSlider(z,x){
    const v=Phrase.clamp((x-z.x)/z.w,0,1),k=z.data;
    if(k==='regionDepth'&&selectedRegion){selectedRegion.depth=v;delete selectedRegion.generated;}else if(k==='velocity'||k==='chance'||k==='offset'){fieldSteps().forEach(h=>{h[k]=k==='velocity'?Math.max(1,Math.round(v*127)):k==='offset'?Math.round((v-.5)*96)/100:v;if(k==='offset')h.fixed=true;});}
    else if(k==='volume')s.lanes[lane].volume=v*1.5;else if(k==='pan')s.lanes[lane].pan=v*2-1;else s[k]=v;
    mgraphics.redraw();
}
function resize(n){
    const old=s.bars;if(n===old)return;remember();
    if(n>old){const orig=Phrase.clone(s.hits),locks=Phrase.clone(s.locks);for(let off=old*16;off<n*16;off+=old*16){for(const h of orig){if(h.step+off<n*16){const copy=Object.assign({},h,{step:h.step+off});if(h.answerTo)copy.answerTo=Object.assign({},h.answerTo,{step:h.answerTo.step+off});s.hits.push(copy);}}for(const a of locks){if(a.start+off<n*16)s.locks.push(Object.assign({},a,{start:a.start+off,end:Math.min(n*16,a.end+off)}));}}}
    else{s.hits=s.hits.filter(h=>h.step<n*16);s.locks=s.locks.filter(a=>a.start<n*16).map(a=>Object.assign({},a,{end:Math.min(a.end,n*16)}));}
    const original=Phrase.clone(s.interruptions||[]);s.interruptions=[];
    for(let off=0;off<n*16;off+=old*16){for(const v of original){if(v.start+off<n*16)s.interruptions.push(Object.assign({},v,{start:v.start+off,end:Math.min(n*16,v.end+off)}));}}
    resetInspection();s.bars=n;bar=Math.min(bar,n-1);area=null;selected=null;changed('Phrase length '+n+' bars');
}
function doAction(z,x,y,shift){
    const id=z.id,d=z.data,l=s.lanes[lane];if(id==='pick'){const m=menu;menu=null;syncSearch();m.fn(d);if(m.outputRef)maintain();mgraphics.redraw();return;}
    if(id==='gestureTry')return holdGesture(d);
    if(id==='gestureApply')return applyHeldGesture();
    if(id==='gestureClose'||id==='dismiss'&&menu&&menu.gestures)return closeGestures();
    if(id==='dismiss'){menu=null;maintain();syncSearch();mgraphics.redraw();return;}
    if(trayAction(id,z))return;
    if(id==='play')return startStop();
    if(id==='livebpm')return pop(z,['Independent clock','Follow Live','Copy Live BPM once'],i=>{
        remember();stopNow();s.followLive=i===1;syncMode();if(i===2)s.tempo=Phrase.clamp(Number(new LiveAPI(null,'live_set').get('tempo')),30,300);
        setNative();changed(i===1?'Following Live transport':'Independent clock');},174);
    if(id==='tap'){const now=Date.now();if(lastTap.length&&now-lastTap[lastTap.length-1]>2000)lastTap=[];lastTap.push(now);lastTap=lastTap.slice(-6);if(lastTap.length>1){bpm(Math.round(600000*(lastTap.length-1)/(now-lastTap[0]))/10);setNative();}return;}
    if(id==='bars')return pop(z,sizeOptions.map(n=>n+(n===1?' bar':' bars')),i=>resize(sizeOptions[i]));
    if(id==='style')return pop(z,Phrase.styles,i=>{remember();s.style=i;persist();say('Next generation uses '+Phrase.styles[i]);});
    if(id==='file'){
        const options=['Save phrase as…','Open phrase…','Roll a two-word name'];
        if(lastSave)options.push('Show last save in Finder');
        const first=options.length;
        return pop(z,options.concat(phraseFiles.map(f=>'Open · '+base(f).replace(/\.json$/i,''))),i=>{
            if(i===0)return deferred(()=>outlet(0,'save',(s.title||'Recast Phrase')+'.json'));
            if(i===1)return deferred(()=>outlet(0,'open','bang'));
            if(i===2){s.title=Phrase.rollName(s.title);persist();return say(s.title+' · suggested save name');}
            if(i<first)return send('reveal',{path:lastSave});
            send('load',{path:phraseFiles[i-first]});
        },205);
    }
    if(id==='undo'||id==='redo'){const from=id==='undo'?history:future,to=id==='undo'?future:history;if(from.length){to.push(JSON.stringify(s));const catches=s.takes,output=s.outputTake;s=JSON.parse(from.pop());if(catches)s.takes=catches;else delete s.takes;if(output)s.outputTake=output;else delete s.outputTake;temporarySound=null;resetTray();lane=Math.min(lane,s.lanes.length-1);if(drawer&&drawerTab==='Pads')openTray();bar=Math.min(bar,s.bars-1);area=null;selected=null;resetInspection();syncMode();setNative();changed(id==='undo'?'Undone':'Redone');}return;}
    if(id==='library'||id==='closeLib'||id==='sound')return library(!drawer);
    if(id==='output')return outputMenu(z);
    if(id==='capture'){if(playing)outlet(0,'catchnow','bang');else catchPass(recentSound);return;}
    if(id==='takes')return takesMenu(z,0);
    if(id==='compare'){if(!comparison||compareArea!==JSON.stringify(currentArea())){const wasPreview=chosen>=0;buildCompare();if(wasPreview)compile('Working phrase');}
        const alts=['Working phrase','Timing variation','Broken variation','Sparse variation','Keep this version','New alternatives'];return pop(z,alts.map((label,i)=>i===chosen+1?'●  '+label:label),i=>{
        if(i===5){const count=buildCompare(),note=count+' fresh alternative'+(count===1?'':'s')+(count<3?' · target limits changes':'');
            if(count&&!freshSlots.includes(chosen))chosen=freshSlots[0];
            if(chosen>=0)compile(alts[chosen+1]+' · '+note);else say(note);
            return doAction(z,0,0);}
        if(i===4){if(chosen>=0){remember();const kept=Phrase.clone(comparison[chosen]);s.hits=kept.hits;s.interruptions=kept.interruptions||[];s.seed=kept.seed;s.drift=kept.drift;s.swing=kept.swing;}comparison=null;chosen=-1;changed('Kept working version');return;}
        chosen=i===0?-1:i-1;compile(chosen<0?'Working phrase':alts[i]);},180);}
    if(id==='buildAround'){
        if(!s.hits.some(h=>h.lane===lane))return say('Add a hit to '+l.name+' for the other lanes to follow');
        const before=JSON.stringify(s);
        if(!Phrase.buildAround(s,lane,profiles))return say('Build around needs a sounding lead and a free accompanying lane');
        remember(before);selected=null;temporarySound=null;resetInspection();
        return changed('Built around '+l.name);
    }
    if(id==='generate'||id==='lanePhrase'||id==='vary'||id==='damage'){
        const scope=id==='lanePhrase'?{lane:lane,start:0,end:s.bars*16}:currentArea();
        if(!hasEditableStep(scope))return say('This target is held or protected. Release a lane or passage to generate here.');
        const title=id==='lanePhrase'?l.name+' rhythm':id==='generate'?redrawLabel():id==='vary'?'New variation':'New gestures';
        const before=s.hits;resetInspection();selected=null;remember();
        const development=id==='damage'?null:Phrase.phrase(s,scope,id==='vary');
        const episodes=id==='vary'?[]:Phrase.damage(s,scope,profiles);
        let feedback=development||title;
        if(id==='damage'&&episodes.length){
            const e=episodes[0],land=e.landing;
            if(e.seam==='breath')feedback=s.lanes[e.setup.lane].name+' leaves space for '+s.lanes[land.lane].name+' on the one';
            else if(e.seam==='carry')feedback=s.lanes[e.burst.lane].name+' reverses across the loop into '+s.lanes[land.lane].name+' at '+positionName(land.step);
            else feedback=s.lanes[e.setup.lane].name+' '+e.setup.gesture.toLowerCase()+' → '+s.lanes[e.burst.lane].name+' '+e.burst.gesture.toLowerCase()+
                ' → '+s.lanes[land.lane].name+' on '+(1+Math.floor(land.step/16))+'.'+(1+(land.step%16)/4);
        }
        if(id!=='damage'){
            const positions=hits=>new Set(hits.filter(h=>Phrase.covers(scope,h.lane,h.step)).map(h=>h.lane+':'+Math.floor(h.step)));
            const old=positions(before),now=positions(s.hits);
            let added=0,removed=0;
            for(const k of now)if(!old.has(k))added++;
            for(const k of old)if(!now.has(k))removed++;
            feedback+=' · '+(added||removed?added+' steps added, '+removed+' removed':'same step positions');
        }
        changed(feedback);return;
    }
    if(id==='target'){
        const opts=['Whole phrase','This lane','This bar'];
        if(area||selected)opts.push('Selected steps');
        return pop(z,opts,i=>{if(i===3){area=area||selectedCell();follow=false;}else{target=['All lanes','This lane','This bar'][i];area=null;}});
    }
    if(id==='follow'){follow=!follow;}
    if(id==='overview'){follow=false;bar=d;area=null;selected=null;}
    if(id==='prevbar'||id==='nextbar'){follow=false;bar=Phrase.clamp(bar+(id==='prevbar'?-1:1),0,s.bars-1);selected=null;area=null;}
    if(id==='steps'||id==='select'||id==='interrupt'){resetInspection();tool=id==='select'?'Select':id==='interrupt'?'Interrupt':'Steps';area=null;selected=null;}
    if(id==='allbar'){resetInspection();tool='Select';follow=false;area=wholeRange(bar);selected=null;}
    if(id==='clear'){area=null;selected=null;resetInspection();}
    if(id==='protect'){const a=editArea()||wholeRange(bar);remember();const idx=s.locks.findIndex(v=>v.lane===a.lane&&v.start===a.start&&v.end===a.end);if(idx<0)s.locks.push(Phrase.clone(a));else s.locks.splice(idx,1);persist();say(idx<0?'Passage protected, including rests':'Passage released');}
    if(id==='lanePrev'||id==='laneNext')return activeLane(Phrase.clamp((Math.floor(lane/6)+(id==='laneNext'?1:-1))*6,0,s.lanes.length-1));
    if(id==='lane')return activeLane(d);
    if(id==='addLane'){remember();const i=newLane();if(i>=0){activeLane(i);library(true);changed('Choose a sound for the new lane');}return;}
    if(id==='keep'){remember();l.keep=!l.keep;persist();}
    if(id==='kitdraw'){send('kitdraw',{epoch:sessionEpoch,lanes:s.lanes.map((l,i)=>({index:i,palette:l.palette,skip:l.keep,avoid:l.sounds}))});return;}
    if(id==='swap'){send('draw',{lane:lane,epoch:sessionEpoch,palette:l.palette||'All',avoid:l.sounds,previous:JSON.stringify(l.sounds)});return;}
    if(id==='solo'||id==='mute'){remember();s.lanes[d][id]=!s.lanes[d][id];changed(s.lanes[d].name+' '+id);return;}
    if(id==='cell'){
        if(tool==='Interrupt')return beginRegion(d.lane,x);
        const r=d.lane,k=d.step,already=s.hits.filter(h=>h.lane===r&&Math.floor(h.step)===k);
        if(lane!==r)activeLane(r);selected={lane:r,step:k};
        if(tool==='Select'||shift){area=shift?selectedCell():null;if(shift)follow=false;drag={type:'selection',start:k,r:r};inspectorOpen=true;waveKey='';opIndex=0;inspectHit();}
        else{remember();area=null;if(already.length){s.hits=s.hits.filter(h=>!(h.lane===r&&Math.floor(h.step)===k));selected=null;}else{const h=Phrase.hit(r,k,102);h.fixed=true;h.seed=(Date.now()>>>0);s.hits.push(h);}
            changed(already.length?'Removed step':'Added step');}
    }
    if(id==='slider'){remember();drag={type:'slider',z:z};setSlider(z,x);return;}
    if(inspectorAction(id,z,x))return;
    if(id==='gesture')return openGestures(null);
    if(id==='sourceOption'){const opts=['Cut fragments','Start from beginning','Automatic by role','Max length: 1 step','Max length: 3 steps','Max length: 8 steps','Max length: 16 steps','Use style lengths','Duck another lane…'];return pop(z,opts,i=>{
        if(i===8){pop(z,['None'].concat(s.lanes.map(l=>l.name)),j=>{remember();l.duckTo=j?j-1:null;changed('Updated ducking');});return;}
        remember();if(i<3){l.from=['fragments','start','auto'][i];changed('Updated sample start');}else{l.fragmentMax=[1,3,8,16,0][i-3];persist();say('Length range set for the next generation');}},192);}
    if(id==='answerThis')return answerMenu(z);
    if(id==='artMore'){const hs=fieldSteps();return pop(z,['Copy actions','Paste actions','Move one step earlier','Move one step later','Sound for this step…','Type velocity…','Answer this…'],i=>{
        if(i===6)return answerMenu(z);
        if(i===5)return numeric('velocity',hs[0].velocity);
        if(i===4){const opts=['Follow lane'].concat(l.sounds.map((_,i)=>poolLabel(l,i)));pop(z,opts,j=>{remember();hs.forEach(h=>{delete h.path;delete h.start;delete h.end;if(j)h.slot=j-1;else delete h.slot;});changed('Updated per-step source');},208);return;}
        if(!hs.length)return;if(i===0){const h=hs[0];gestureCopy={ops:Phrase.clone(Phrase.actions(h)),every:h.every,reverse:h.reverse,gate:h.gate};say('Articulation copied');return;}
        if(i===1&&!gestureCopy)return say('Copy an articulation first');
        remember();if(i===1)hs.forEach(h=>{Phrase.editSequence(h,gestureCopy.ops);h.every=gestureCopy.every;h.reverse=gestureCopy.reverse;h.gate=gestureCopy.gate;});
        else {const delta=i===2?-1:1;if(hs.some(h=>h.step+delta<0||h.step+delta>=s.bars*16)){history.pop();return say('Selected hits would leave the phrase');}const moved=new Set(hs);for(const answer of s.hits){const cue=Phrase.cueFor(s,answer);if(cue&&moved.has(cue))answer.answerTo=Object.assign({},answer.answerTo,{step:cue.step+delta});}hs.forEach(h=>h.step+=delta);if(area){area.start+=delta;area.end+=delta;}if(selected)selected.step+=delta;}
        changed('Edited articulation');},185);}
    if(id==='every')return pop(z,['Every pass','Every second pass','Every fourth pass'],i=>setField('every',[1,2,4][i]));
    if(id==='reverse'){const hits=fieldSteps();if(hits.length)setField('reverse',!hits[0].reverse);return;}
    if(id==='gate'){const gates=[.125,.25,.5,1,1.5,2,3,4,8,12,16,32,64];return pop(z,gates.map(g=>g+' steps').concat(['Type value…']),i=>i===gates.length?numeric('gate',fieldSteps()[0].gate):setField('gate',gates[i]),130);}
    if(id==='pitchDown'||id==='pitchUp')return setLanePitch(l,(l.pitch||0)+(id==='pitchUp'?1:-1));
    if(id==='lanePitch'||id==='pitch'){
        const vals=[-24,-12,-7,-5,-3,-2,-1,0,1,2,3,5,7,12,24],isLane=id==='lanePitch';
        return pop(z,vals.map(v=>v===0?'0 · Reset':signedPitch(v)+' st').concat(['Type value…']),i=>{
            if(i===vals.length)return numeric(id,isLane?l.pitch||0:fieldSteps()[0].pitch);
            if(isLane)setLanePitch(l,vals[i]);else setField('pitch',vals[i]);
        },116);
    }
    if(id==='pool')return pop(z,['Round robin','Weighted chance'],i=>{remember();l.pick=i?'weighted':'round robin';changed('Updated sample selection');});
    if(id==='chokeTo')return pop(z,['None'].concat(s.lanes.map(l=>l.name)),i=>{remember();l.chokes=i?i-1:null;changed('Updated choke relationship');});
    if(id==='layersound'){if(!l.sounds.length)return library(true);return pop(z,l.sounds.map((f,i)=>poolLabel(l,i)+' ×'+((l.weights||[])[i]||1)),i=>{
        const opts=[1,2,3,4,8];pop(z,opts.map(v=>'Weight ×'+v).concat(['Remove sound']),j=>{remember();if(!l.weights)l.weights=l.sounds.map(()=>1);if(j===opts.length){l.sounds.splice(i,1);l.weights.splice(i,1);if(l.sampleSlots)l.sampleSlots.splice(i,1);for(const h of s.hits)if(h.lane===lane&&h.slot!=null){if(h.slot===i)delete h.slot;else if(h.slot>i)h.slot--;}}else l.weights[i]=opts[j];changed('Updated lane pool');});},220);}
    if(id==='palette')return pop(z,rows.palettes||['All'],i=>selectPalette((rows.palettes||['All'])[i]));
    if(id==='libmode')return pop(z,['Folders','Files','Favorites'],i=>{drawerMode=['Folders','Files','Favorites'][i];folder='';page=0;list();});
    if(id==='manage')return pop(z,['Add library folder…','Save folder as palette','Add folder to this palette','Refresh library'],i=>{
        if(i===0)return deferred(()=>outlet(0,'folder','bang'));if(i===3)return send('refresh');
        if(!folder)return say('Open a folder first');send('makepalette',{folder:folder,name:i===1?base(folder):palette,append:i===2});},195);
    if(id==='root')return deferred(()=>outlet(0,'folder','bang'));
    if(id==='up'){folder=rows.root?'':folder.split('/').slice(0,-1).join('/');page=0;list();}
    if(id==='pgprev'||id==='pgnext'){page=Math.max(0,page+(id==='pgnext'?1:-1));list();}
    if(id==='row'){if(d.dir){folder=d.p;page=0;file='';list();}else{if(temporarySound){temporarySound=null;compile('Back to assigned sounds');}browseFile(d.p);}}
    if(id==='context'&&file){if(temporarySound&&temporarySound.path===file)temporarySound=null;else temporarySound={lane:lane,path:file,cut:chosenCut};compile(temporarySound?'Auditioning in '+l.name:'Back to assigned sounds');if(!s.followLive&&!playing&&!wantPlay)wantPlay=true;return;}
    if(id==='preview'&&file){stopListen();send('preview',{path:file,token:browserToken,begin:chosenCut?chosenCut.start:0,length:chosenCut?chosenCut.end-chosenCut.start:3});}
    if(id==='append'||id==='assign')assign(file,id==='append');
    if(id==='star'&&file)send('favorite',{path:file});
    mgraphics.redraw();
}
function at(x,y){for(var i=controls.length-1;i>=0;i--){const a=controls[i];if(x>=a.x&&x<a.x+a.w&&y>=a.y&&y<a.y+a.h)return a;}return null;}
function onclick(x,y,b,cmd,shift){hoverHit=null;help='';if(exactField){exactField='';self.patcher.getnamed('exact').hidden=1;}try{const z=at(x,y);if(z)doAction(z,x,y,shift);}catch(e){menu=null;say('Control: '+e.message);}}
function ondblclick(x,y){const z=at(x,y);if(z&&z.id==='row'&&!z.data.dir)assign(z.data.p,false);}
function extendSelection(x,y){
    const z=at(x,y);if(z&&z.id==='cell'){
        if(!area&&z.data.step===drag.start&&z.data.lane===drag.r)return;
        follow=false;area={lane:drag.r,start:Math.min(drag.start,z.data.step),end:Math.max(drag.start,z.data.step)+1};
        // Dragging across rows selects the passage across every lane.
        if(z.data.lane!==drag.r)area.lane=null;
        if(!fieldSteps().some(h=>selected&&h.lane===selected.lane&&Math.floor(h.step)===selected.step)){const first=fieldSteps()[0];if(first)selected={lane:first.lane,step:Math.floor(first.step)};}
        mgraphics.redraw();}
}
function ondrag(x,y,b){if(!drag)return;
    if(drag.type==='gestureHold'){if(!b)releaseGesture();return;}
    if(drag.type==='selection'){extendSelection(x,y);if(!b){drag=null;inspectHit();}return;}
    if(!b){
    if(drag.type==='cut')trimWave(x,true);
    if(drag.type==='actionTime'){setActionTime(x);changed('Moved action timing');inspectHit();}
    if(drag.type==='interrupt'){moveRegion(x);changed('Edited interruption');}
    if(drag.type==='slider'){const k=drag.z.data;if(['density','frequency','severity'].includes(k)){persist();say(k==='density'?'Density set for the next generation':'Set for the next Write gestures');}else changed('Updated '+k);}
    drag=null;return;}if(drag.type==='actionTime')return setActionTime(x);if(drag.type==='interrupt')return moveRegion(x);if(drag.type==='cut')return trimWave(x,false);if(drag.type==='slider'){setSlider(drag.z,x);return;}
}
function onidle(x,y){
    const z=at(x,y),slot=z&&z.id==='cell'?z.data:null;
    const moved=!!slot!==!!hoverHit||slot&&hoverHit&&(slot.lane!==hoverHit.lane||slot.step!==hoverHit.step);
    hoverHit=slot;const mark=slot&&markedAnswer(),str=mark&&mark.h.lane===slot.lane&&Math.floor(mark.h.step)===slot.step?
        s.lanes[mark.h.lane].name+' answers '+s.lanes[mark.cue.lane].name+' at '+positionName(mark.cue.step):z?z.tip:'';
    let hint=str;
    if(slot){const pos=slot.step+(x-z.x)/(((drawer?698:1060)-157)/16);
        const region=(s.interruptions||[]).find(v=>(v.lane==null||v.lane===slot.lane)&&pos>=v.start&&pos<v.end);
        if(region)hint=region.shape+' · '+Math.round(region.depth*100)+'% depth · '+((region.every||1)===1?'every pass':'every '+region.every+' passes')+' · click with Interrupt to edit';
    }
    if(moved||help!==hint){help=hint;mgraphics.redraw();}
}
function onidleout(){releaseGesture();hoverHit=null;help='';mgraphics.redraw();}
