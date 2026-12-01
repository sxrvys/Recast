// A hold auditions a separate stereo buffer. The normal transport and phrase keep their state.
var gestureToken=0,gestureHold=null,gestureLoading=null,gestureWaiting=null,gesturePosition=0;
const rangeShapes={'Stutter gate':'Stutter','Mute range':'Mute'};
function openGestures(region){
    if(comparison&&chosen>=0)return say('Keep the variation or return to the working phrase before editing gestures');
    const scope=region?{lane:region.lane,start:region.start,end:region.end}:area||selectedCell();
    if(!scope)return say('Select a hit or drag over a passage first');
    const types=region?Phrase.shapes:fieldSteps().length?Phrase.gestures.concat(Object.keys(rangeShapes)):Object.keys(rangeShapes);
    menu={gestures:true,items:['Original'].concat(types),scope:Phrase.clone(scope),region:region||null,choice:null};
    syncSearch();mgraphics.redraw();
}
function writeGesture(model,m,type){
    if(type==='Original')return;
    if(m.region){
        const i=(s.interruptions||[]).indexOf(m.region);
        if(i>=0){model.interruptions[i].shape=type;delete model.interruptions[i].generated;}
    }else if(rangeShapes[type]){
        const a=m.scope,regions=model.interruptions||(model.interruptions=[]);
        const existing=regions.find(v=>v.start===a.start&&v.end===a.end&&v.lane===a.lane&&v.shape===rangeShapes[type]);
        if(!existing)regions.push({lane:a.lane,start:a.start,end:a.end,shape:rangeShapes[type],depth:1,every:1});
    }else{
        for(const h of model.hits)if(Phrase.covers(m.scope,h.lane,h.step)){
            Phrase.editSequence(h,type==='Straight'?[]:[{type}]);h.generatedGesture=false;
        }
    }
}
function releaseGesture(){
    if(!gestureHold)return;
    gestureHold=null;gesturePosition=0;outlet(0,'dsp','gestureOn',0);send('gestureStop');
    if(gestureWaiting){send('gestureRead',{token:gestureWaiting.token});gestureWaiting=null;}
    if(drag&&drag.type==='gestureHold')drag=null;
    say(playing?'Back to the working groove':'Audition ended');
}
function closeGestures(){releaseGesture();if(menu&&menu.gestures){menu=null;syncSearch();mgraphics.redraw();}}
function onblur(){releaseGesture();}
function holdGesture(type){
    const m=menu;if(!m||!m.gestures)return;
    releaseGesture();stopListen();outlet(0,'audstop','bang');m.choice=type;
    const model=Phrase.clone(heardState()),scope=m.scope;
    writeGesture(model,m,type);
    // Keep a long selection immediately playable. Apply still targets the full selection.
    const playStep=playing&&cursor?Math.floor(cursor.f*model.bars*16):-1;
    const focusStep=playStep>=scope.start&&playStep<scope.end?playStep:scope.start;
    const start=Math.max(0,Math.floor(focusStep/4)*4-4);
    const end=Math.min(model.bars*16,start+32,Math.ceil(scope.end/4)*4+4);
    let pass=playing&&cursor?cursor.p:0;
    const passes=m.region?[m.region.every||1]:model.hits.filter(h=>Phrase.covers(scope,h.lane,h.step)).map(h=>h.every||1);
    if(passes.length&&!passes.some(n=>(pass+1)%n===0)){
        for(let offset=1;offset<4;offset++)if(passes.some(n=>((pass+offset)%4+1)%n===0)){pass=(pass+offset)%4;break;}
    }
    gestureHold={token:++gestureToken,type,start,end,pass,tempo:model.tempo,heard:false};
    drag={type:'gestureHold'};send('gesturePreview',{token:gestureToken,s:model,start,end,pass});
    say('Preparing '+type+' · keep holding to hear the passage');
}
function loadGesture(){
    if(gestureLoading||!gestureWaiting)return;
    gestureLoading=gestureWaiting;gestureWaiting=null;
    outlet(0,'gesturefile',gestureLoading.file);
}
function gesturebuffered(){
    if(!gestureLoading)return;
    const item=gestureLoading;gestureLoading=null;
    if(gestureHold&&gestureHold.token===item.token&&menu&&menu.gestures){
        gestureHold.ms=item.ms;gestureHold.levels=item.levels;
        outlet(0,'dsp','gestureStart',gestureHold.start*15000/gestureHold.tempo);
        outlet(0,'dsp','gestureLen',item.ms);outlet(0,'dsp','gestureOn',1);
        gestureHold.heard=true;if(playing&&cursor)partialPass=cursor.id+'/'+cursor.p;say('Hearing '+gestureHold.type+' · release to return');
    }
    send('gestureRead',{token:item.token});loadGesture();
}
function gestureclock(ms){
    if(gestureHold&&gestureHold.heard){gesturePosition=Number(ms);if(!playing)mgraphics.redraw();}
}
function gestureReply(tag,d){
    if(tag==='error'&&d.command==='gesturePreview'){
        if(gestureHold&&gestureHold.token===d.token){releaseGesture();say(d.message);}return true;
    }
    if(tag!=='gestureReady')return false;
    if(gestureHold&&gestureHold.token===d.token){gestureWaiting=d;loadGesture();}
    else send('gestureRead',{token:d.token});
    return true;
}
function applyHeldGesture(){
    const m=menu;if(!m||!m.gestures||!m.choice||m.choice==='Original')return;
    const type=m.choice;closeGestures();remember();writeGesture(s,m,type);changed('Applied '+type);inspectHit();
}
function drawGestureChoices(){
    const m=menu,x=18,y=457,w=672,h=190;
    controls=[];zone('dismiss',0,0,1080,700,'Return to the grid');
    boxfill(x-2,y-2,w+4,h+4,display.edge);boxfill(x,y,w,h,display.panel);
    zone('gestureBackground',x,y,w,h,'');
    label('Hold to hear',x+13,y+23,16,C.fg,true);
    const targetName=m.scope.lane==null?'All lanes':s.lanes[m.scope.lane].name;
    mono(targetName+'  ·  '+positionName(m.scope.start),x+135,y+22,10,C.muted);
    btn('gestureClose','Close',x+w-68,y+6,56,false,'Return to the grid',22);
    for(let i=0;i<m.items.length;i++){
        const type=m.items[i],bx=x+12+(i%4)*163,by=y+35+Math.floor(i/4)*31;
        btn('gestureTry',type,bx,by,154,m.choice===type,'Hold to hear '+type+' in the groove',26);
        controls[controls.length-1].data=type;
    }
    const status=gestureHold?(gestureHold.heard?'Hearing ':'Preparing ')+gestureHold.type+' · pass '+(gestureHold.pass+1):
        m.choice==='Original'?'Original passage':m.choice?m.choice+' selected':'Hold any choice to preview it';
    label(status,x+13,y+160,12,C.mint,true);
    mono(playing?'Release to return to the groove':'Hold Original to compare the same passage',x+13,y+178,9,C.muted);
    quietBtn('gestureApply','Apply',x+w-92,y+143,78,!!m.choice&&m.choice!=='Original','Write this choice to the selection');
}
