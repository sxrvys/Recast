// The drawer belongs to the selected lane. Only pins and assigned sources are saved.
var drawerTab='Pads',trayByLane={},trayToken=0;
function leaveTray(){const t=trayByLane[lane];if(t)t.busy=false;trayToken++;}
function resetTray(){trayByLane={};trayToken++;}
function trayState(){
    if(!trayByLane[lane]){
        const saved=s.lanes[lane].auditionTray||{};
        const bank=(pins)=>({pads:(pins||[null,null,null,null]).slice(),selected:-1,loaded:false});
        trayByLane[lane]={mode:'sounds',file:saved.file||s.lanes[lane].sounds[0]||'',sounds:bank(saved.sounds),cuts:bank(saved.cuts),token:0,busy:false,error:''};
    }
    return trayByLane[lane];
}
function trayPins(t){
    const saved=s.lanes[lane].auditionTray||{};
    return t.mode==='cuts'&&t.file!==saved.file?[]:saved[t.mode]||[];
}
function poolLabel(l,i){
    const item=Phrase.poolSlot(l,i);
    return base(item.path)+(item.cut?' @ '+timeText(item.cut.start/1000):'');
}
function syncSearch(){
    const field=self.patcher.getnamed('search');
    if(field){field.hidden=drawer&&drawerTab==='Files'&&!menu?0:1;if(!field.hidden)self.patcher.bringtofront(field);}
}
function exitTrayPreview(){
    if(temporarySound&&temporarySound.tray){temporarySound=null;compile('Original lane',true);}
}
function originalLane(){
    if(temporarySound){temporarySound=null;compile('Original lane',true);}
    else say('Original lane · '+s.lanes[lane].name);
}
function openTray(){
    const t=trayState();
    if(!t[t.mode].loaded&&!t.busy)dealTray();
}
function selectPalette(name,force){
    const t=trayState(),bank=t.sounds;
    if(name===palette&&!force)return;
    palette=name;s.lanes[lane].palette=name;folder='';page=0;file='';
    const pins=(s.lanes[lane].auditionTray||{}).sounds||[];
    bank.pads=[0,1,2,3].map(i=>pins[i]||null);
    if(!pins[bank.selected])bank.selected=-1;
    bank.loaded=bank.pads.every(Boolean);
    if(t.mode==='sounds'){
        if(temporarySound&&temporarySound.tray&&!pins[temporarySound.pad])exitTrayPreview();
        leaveTray();t.error='';
    }
    list();persist();
    if(drawer&&drawerTab==='Pads'&&t.mode==='sounds')openTray();
    mgraphics.redraw();
}
function trayReference(bank,pins){
    return pins[bank.selected]||pins.find(Boolean)||bank.pads[bank.selected]||null;
}
function dealTray(similar){
    const t=trayState(),bank=t[t.mode],pins=trayPins(t);
    if([0,1,2,3].every(i=>pins[i]))return say('All four pads are pinned. Unpin one to draw another.');
    const reference=similar?trayReference(bank,pins):null;
    if(similar&&!reference)return say('Pin or audition a pad to find related sounds');
    if(temporarySound&&temporarySound.tray&&!pins[temporarySound.pad])exitTrayPreview();
    t.token=++trayToken;t.busy=true;t.error='';
    send('tray',{token:t.token,mode:t.mode,file:t.file,palette,tempo:s.tempo,pinned:pins,previous:bank.pads,reference});
    mgraphics.redraw();
}
function trayResult(tag,d){
    if(tag!=='tray'&&!(tag==='error'&&d.command==='tray'))return false;
    const t=trayByLane[lane];
    if(!drawer||drawerTab!=='Pads'||!t||t.token!==d.token||trayToken!==d.token)return true;
    t.busy=false;
    if(tag==='error'){t.error=d.message;say(d.message);return true;}
    const bank=t[t.mode],pins=trayPins(t);
    bank.pads=[0,1,2,3].map(i=>pins[i]||d.items[i]||null);
    if(!pins[bank.selected])bank.selected=-1;
    bank.loaded=true;
    const count=bank.pads.filter(Boolean).length;
    t.error=count<4?(t.mode==='cuts'?count+' separate audible cuts found':count+' available in this palette'):t.mode==='cuts'&&bank.pads.filter(c=>c&&c.similar).length>=3?'These excerpts have a similar sound.':'';
    mgraphics.redraw();return true;
}
function trayView(tab){
    exitTrayPreview();
    if(temporarySound){temporarySound=null;compile('Original lane',true);}
    const t=trayState();t.busy=false;t.token=++trayToken;
    drawerTab=tab;menu=null;syncSearch();
    if(tab==='Pads')openTray();else list();
    mgraphics.redraw();
}
function trayMode(mode,filePath){
    const t=trayState();
    if(t.mode===mode&&(!filePath||t.file===filePath)&&drawerTab==='Pads')return;
    exitTrayPreview();
    if(filePath&&t.file!==filePath){
        t.file=filePath;
        const saved=s.lanes[lane].auditionTray||{};
        t.cuts={pads:(saved.file===filePath&&saved.cuts||[null,null,null,null]).slice(),selected:-1,loaded:false};
    }
    t.mode=mode;t.error='';trayView('Pads');
}
function trayListen(i){
    const t=trayState(),bank=t[t.mode],c=bank.pads[i];
    if(!c||t.busy&&!trayPins(t)[i])return;
    if(temporarySound&&temporarySound.tray&&temporarySound.key===trayKey(c)&&playing)return;
    bank.selected=i;stopListen();
    if(s.lanes[lane].mute||s.lanes.some(l=>l.solo)&&!s.lanes[lane].solo){exitTrayPreview();return say('Unmute '+s.lanes[lane].name+' or release the other solo to hear this lane');}
    if(!s.hits.some(h=>h.lane===lane)){exitTrayPreview();return say('Add a step or click Redraw rhythm on '+s.lanes[lane].name+' to hear these pads in the groove');}
    temporarySound={tray:true,pad:i,key:trayKey(c),lane,path:c.path,gain:c.gain,cut:c.cut?{start:c.cut.start/1000,end:c.cut.end/1000}:null};
    if(!playing&&!s.followLive)wantPlay=true;
    compile('Pad '+(i+1)+' · '+s.lanes[lane].name,true);
    if(s.followLive&&!hostRunning)say('Pad '+(i+1)+' queued · start Live to hear the groove');
}
function trayKey(c){return JSON.stringify([lane,c.path,c.cut&&c.cut.start,c.cut&&c.cut.end]);}
function togglePin(i){
    const t=trayState(),c=t[t.mode].pads[i];if(!c||t.busy)return;
    const l=s.lanes[lane],saved=l.auditionTray||(l.auditionTray={}),pins=trayPins(t).slice();
    while(pins.length<4)pins.push(null);
    pins[i]=pins[i]?null:c;saved[t.mode]=pins;if(t.mode==='cuts')saved.file=t.file;
    persist();mgraphics.redraw();
}
function keepPads(pool){
    const t=trayState(),bank=t[t.mode],pins=trayPins(t);
    const choices=pool?pins.filter(Boolean):[bank.pads[bank.selected]].filter(Boolean);
    if(!choices.length||t.busy)return;
    remember();temporarySound=null;comparison=null;chosen=-1;
    Phrase.replacePool(s,lane,choices);if(pool)s.lanes[lane].pick='round robin';
    persist();compile(pool?choices.length+' pinned pads assigned · round robin':'Assigned pad '+(bank.selected+1)+' to '+s.lanes[lane].name,true);
}
function onkeydown(keycode,character,down,cmd,shift,caps,opt,ctrl){
    if(menu&&menu.gestures&&(keycode===27||character==='Escape')){closeGestures();return 1;}
    if(!drawer||drawerTab!=='Pads'||menu||exactField||cmd||shift||opt||ctrl)return 0;
    const text=typeof character==='number'?String.fromCharCode(character):String(character);
    if(!/^[1-4]$/.test(text))return 0;
    trayListen(Number(text)-1);return 1;
}
function trayAction(id,z){
    if(id==='padsTab')trayView('Pads');
    else if(id==='filesTab')trayView('Files');
    else if(id==='traySounds')trayMode('sounds');
    else if(id==='trayCuts')trayMode('cuts',file||trayState().file||s.lanes[lane].sounds[0]);
    else if(id==='cutFile')trayMode('cuts',file);
    else if(id==='trayDeal')dealTray();
    else if(id==='traySimilar')dealTray(true);
    else if(id==='trayPad')trayListen(z.data);
    else if(id==='trayPin')togglePin(z.data);
    else if(id==='trayOriginal')originalLane();
    else if(id==='trayAssign')keepPads(false);
    else if(id==='trayPool')keepPads(true);
    else return false;
    return true;
}
function drawTray(){
    const t=trayState(),bank=t[t.mode],pins=trayPins(t),cutMode=t.mode==='cuts',ink=color[lane%6];
    const left=714,right=1060;
    boxfill(left,101,346,550,'#202c32');boxfill(left,101,3,550,ink);
    label('Audition',728,131,21,C.fg,true);mono('→ '+trim(s.lanes[lane].name,13).toUpperCase(),821,131,11,ink);
    btn('filesTab','Files ›',950,110,61,false,'Search the library or choose a recording to cut');
    btn('closeLib','×',1018,110,30,false,'Close the drawer and return to the assigned sounds');
    btn('traySounds','Four sounds',727,153,152,!cutMode,'Compare four different files from a palette');
    btn('trayCuts','Four cuts',886,153,161,cutMode,'Find contrasting attacks, tones and textures in one recording');
    if(cutMode){label(trim(base(t.file)||'Choose a recording',28),729,210,12,C.fg,true);btn('filesTab','Choose file',957,189,90,false,'Pick a recording in Files, then press Four cuts',28);}
    else btn('palette',trim(palette,35)+' ▾',727,189,320,false,'Choose the palette for unpinned pads',28);
    const audible=active>=0&&deck[active]&&deck[active].trayKey;
    for(let i=0;i<4;i++){
        const col=i%2,x=727+col*163,y=231+Math.floor(i/2)*109,w=156,h=100,c=bank.pads[i];
        const requested=c&&temporarySound&&temporarySound.tray&&temporarySound.key===trayKey(c);
        const sounding=playing&&c&&audible===trayKey(c);
        rounded(x,y,w,h,4,requested?'#36494c':'#29383e');
        if(requested||sounding)boxfill(x,y,3,h,ink);
        mono(String(i+1),x+10,y+18,13,c?ink:C.dim);
        if(sounding)circle(x+29,y+14,3,ink);
        if(c){
            const levels=c.wave||[],span=(w-20)/Math.max(1,levels.length);
            for(let j=0;j<levels.length;j++){const half=Math.max(.7,levels[j]*10);line(x+10+j*span,y+39-half,x+10+j*span,y+39+half,requested||sounding?ink:'#849b9e',2);}
            label(c.cut?timeText(c.cut.start/1000)+' – '+timeText(c.cut.end/1000):trim(base(c.path),20),x+10,y+66,11,C.fg,true);
            mono((c.matchRole?c.matchRole+' · ':'')+(c.cut?timeText((c.cut.end-c.cut.start)/1000):timeText(c.seconds))+(c.cut&&!c.matchRole?' · '+(c.character||'Cut'):''),x+9,y+85,8,C.muted);
            zone('trayPad',x,y,w,h,'Hear pad '+(i+1)+' in '+s.lanes[lane].name+' · '+c.path,i);
            rounded(x+w-47,y+6,40,19,3,pins[i]?ink:'#38474c');
            label(pins[i]?'Pinned':'Pin',x+w-43,y+20,10,pins[i]?C.ink:C.fg,!!pins[i]);
            zone('trayPin',x+w-49,y+3,46,23,pins[i]?'Release this pad for the next draw':'Keep this pad when drawing again',i);
        }else label(t.busy?'Drawing…':'Empty',x+10,y+60,12,C.dim);
    }
    btn('trayDeal',t.busy?'Drawing…':'Redraw',727,464,84,false,'Replace unpinned pads with a fresh draw');
    const ref=trayReference(bank,pins);
    quietBtn('traySimilar','More like this',817,464,140,!!ref&&!t.busy&&pins.filter(Boolean).length<4,ref?'Find sounds like '+base(ref.path)+' · keep all pinned pads':'Pin or audition a pad first');
    btn('trayOriginal','Original',963,464,84,!temporarySound,'Hear the lane’s assigned sounds in the same groove');
    const selected=bank.selected,pinCount=pins.filter(Boolean).length;
    quietBtn('trayAssign',selected>=0?'Assign pad '+(selected+1):'Assign pad',727,511,148,selected>=0&&!t.busy,'Use this pad for every hit on this lane');
    quietBtn('trayPool','Pool pins'+(pinCount?' ('+pinCount+')':''),881,511,166,pinCount>0&&!t.busy,'Replace this lane’s pool with pinned pads in numerical order');
    line(727,551,right-13,551,C.edge);
    label(trim(t.error||'Click a pad or press 1–4 to hear it in the groove.',53),728,572,11,t.error?C.orange:C.muted);
    if(bank.pads[selected]){
        const c=bank.pads[selected];mono('PAD '+(selected+1),728,600,10,ink);
        label(trim(base(c.path),43),728,620,12,C.fg,true);
        mono(trim(c.path.split('/').slice(-3,-1).join(' / '),49),728,638,9,C.muted);
    }
}
