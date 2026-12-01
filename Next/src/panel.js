// The transport is a printed faceplate. The editable score sits inside the dark display.
var face={bg:'#e6e2d3',panel:'#dcd8c8',raised:'#d6d2c3',edge:'#aaa99b',fg:'#1b2629',muted:'#3f4e4e',dim:'#52625f',mint:'#28594e',ink:'#fff8e8',orange:'#a14626'};
var display={bg:'#141d22',panel:'#1c282e',raised:'#2a383e',edge:'#425155',fg:'#f6efdb',muted:'#c2d0c8',dim:'#98aaa7',mint:'#acdbca',ink:'#152925',orange:'#f6af77'};
var hoverHit=null, cachedScore=null;
function mono(text,x,y,size,c){
    G.select_font_face('Menlo','normal','normal');G.set_font_size(size);rgb(c);G.move_to(x,y);G.show_text(String(text));
}
function circle(x,y,r,c){rgb(c);G.ellipse(x-r,y-r,r*2,r*2);G.fill();}
function strokeBox(x,y,w,h,c,size){
    rgb(c);G.set_line_width(size||1);G.rectangle(x+.5,y+.5,w-1,h-1);G.stroke();
}
function wordmark(){
    // A splice in the R aligns the two strokes of the mark.
    rgb(face.fg);G.move_to(18,37);G.line_to(18,14);G.line_to(31,14);G.line_to(25,20);G.line_to(24,20);G.line_to(24,31);G.close_path();G.fill();
    rgb('#c85131');G.move_to(25,28);G.line_to(39,14);G.line_to(39,22);G.line_to(33,28);G.line_to(40,37);G.line_to(32,37);G.close_path();G.fill();
    G.select_font_face('Avenir Next','normal','bold');G.set_font_size(25);rgb(face.fg);G.move_to(46,37);G.show_text('Recast');
}
function drawCatch(){
    const x=475,y=62,w=112,h=30,c='#af4025';
    rounded(x,y,w,h,3,c);strokeBox(x+3,y+3,w-6,h-6,'#d88359');
    circle(x+13,y+15,3.5,'#fff2d7');
    label(pendingCatch?'Catching…':'Catch pass',x+23,y+20,13,'#fff4df',true);
    zone('capture',x,y,w,h,'Save the full pass sounding at this instant. Playback continues.');
}
function overviewRail(){
    const x=704,y=58,w=356,h=38;
    boxfill(x,y,w,h,display.bg);
    const phrase=scoreIndex(),pos=playing&&cursor&&cursor.epoch===sessionEpoch&&cursor.bars===s.bars?cursor.f:null;
    mono(playing&&cursor?'PASS '+(cursor.p+1)+'/4':'PHRASE',x+8,y+11,8,display.muted);
    const ox=x+58,ow=w-62,cell=ow/s.bars;
    for(let b=0;b<s.bars;b++){
        const bx=ox+b*cell;
        if(b===bar)boxfill(bx,y+3,Math.max(1,cell-1),h-6,'#30413f');
        if(b)line(bx,y+4,bx,y+h-4,display.edge);
        zone('overview',bx,y,cell,h,'View bar '+(b+1),b);
    }
    for(const mark of phrase.overview){
        const px=ox+mark.step/(16*s.bars)*ow,py=y+5+(mark.lane%6)*4.8;
        boxfill(px,py,Math.max(1,Math.min(6,mark.gate*cell/17)),2.5,color[mark.lane%6]);
    }
    if(pos!=null)line(ox+pos*ow,y+2,ox+pos*ow,y+h-2,'#fffbdf',1.5);
    for(let p=0;p<4;p++)boxfill(x+8+p*8,y+20,6,7,playing&&cursor&&cursor.p===p?display.orange:'#51615f');
}
function scoreIndex(){
    if(cachedScore&&cachedScore.list===s.hits&&cachedScore.rev===rev)return cachedScore;
    const cells=new Map();
    for(const h of s.hits){const key=h.lane+':'+Math.floor(h.step);const list=cells.get(key)||[];list.push(h);cells.set(key,list);}
    cachedScore={list:s.hits,rev,cells,overview:s.hits};return cachedScore;
}
function noteGlyph(x,y,cw,h,c,selectedNote){
    const ops=Phrase.actions(h),roll=ops.find(o=>['Double','Triplet','Rush','Stumble'].includes(o.type));
    const n=roll?({Double:2,Triplet:3,Rush:4,Stumble:2})[roll.type]:1;
    const reverse=!!h.reverse!==ops.some(o=>o.type==='Reverse');
    const height=6+15*h.velocity/127,w=Math.max(4,cw-10);
    for(let i=0;i<n;i++){
        const unit=w/n,bx=x+5+i*unit,by=y+26,bh=height*(i?(.68+.18*i/n):1);
        const len=Math.max(2,Math.min(unit-1.5,unit*(.32+.68*Math.min(1,h.gate))));
        const head=reverse?bx+len:bx,tail=reverse?bx:bx+len,sgn=reverse?-1:1;
        rgb(c);G.move_to(head,by);G.line_to(head,by-bh);
        G.line_to(head+sgn*Math.min(len*.26,4),by-bh);
        G.curve_to(head+sgn*len*.43,by-bh,head+sgn*len*.57,by-3,tail,by-3);
        G.line_to(tail,by);G.close_path();G.fill();
    }
    if(h.gate>1){const len=Math.min(cw-9,Math.max(5,(cw-9)*Math.min(1,h.gate/8)));line(x+5,y+30,x+5+len,y+30,c);line(x+5+len,y+28,x+5+len,y+32,c);}
    if(h.every>1)mono('/'+h.every,x+cw-15,y+37,8,display.muted);
    if(h.loopTo&&h.step>=s.bars*16-4)label('↻',x+5,y+37,10,c,true);
    if(selectedNote)strokeBox(x+2,y+1,cw-4,36,display.fg,1.4);
}
function markedAnswer(){
    const cells=scoreIndex().cells;
    for(const slot of [hoverHit,selected]){
        if(!slot)continue;
        for(const h of cells.get(slot.lane+':'+slot.step)||[]){const cue=Phrase.cueFor(s,h);if(cue)return {h,cue};}
    }
    return null;
}
function positionName(k){const i=Math.floor(k);return (Math.floor(i/16)+1)+'.'+(Math.floor(i%16/4)+1)+'.'+(i%4+1);}
function drawAnswer(mark,left,top,cw,rh,group){
    if(!mark)return '';
    const {h,cue}=mark;
    const name='Answers '+s.lanes[cue.lane].name+'  '+positionName(cue.step);
    const point=a=>({x:left+(a.step%16+.45)*cw,y:top+(a.lane-group)*rh+19});
    const visible=a=>Math.floor(a.step/16)===bar&&a.lane>=group&&a.lane<group+6;
    const a=point(cue),b=point(h),seeA=visible(cue),seeB=visible(h);
    const reference=color[cue.lane%6],flash=momentStrength(mark);
    if(seeA){
        const xa=left+Math.floor(cue.step%16)*cw,ya=top+(cue.lane-group)*rh;
        rgb(reference,.19+.36*flash);G.rectangle(xa+1,ya,cw-2,rh-4);G.fill();
        strokeBox(xa+2,ya+1,cw-4,rh-6,flash>.32?display.fg:reference,1.6+flash);
    }
    if(seeA&&seeB){
        const right=left+16*cw,m=(a.y+b.y)/2;
        rgb(display.fg,.8);G.set_line_width(1.35);G.move_to(a.x,a.y);
        if(h.step<cue.step){G.curve_to(a.x,m,right-4,m,right-2,m);G.stroke();G.move_to(left+2,m);G.curve_to(left+7,m,b.x,m,b.x,b.y);}
        else G.curve_to(a.x,m,b.x,m,b.x,b.y);
        G.stroke();circle(a.x,a.y,3.2,reference);circle(b.x,b.y,3,display.fg);
    }
    if(seeB&&!seeA){circle(b.x,b.y,3,display.fg);}
    return name;
}
function toolKey(id,str,x,w,on,tip){
    const y=105,h=25;
    if(on)boxfill(x,y,w,h,display.mint);
    else if(id!=='steps')line(x,y+4,x,y+h-4,display.edge);
    label(str,x+8,y+17,11,on?display.ink:display.muted,!!on);
    zone(id,x,y,w,h,tip);
}
function sliderRail(id,name,val,x,y,w,tip,c){
    mono(name.toUpperCase(),x,y+10,10,C.muted);
    mono(Math.round(val*100)+'%',x+w-30,y+10,10,C.fg);
    const start=x+3,span=w-6,knob=start+val*span;
    for(let t=0;t<=16;t++){
        const xx=start+span*t/16;line(xx,y+22,xx,y+(t%4===0?31:26),C.edge);
    }
    boxfill(start,y+19,span,2,C.edge);boxfill(start,y+19,span*val,2,c);
    boxfill(knob-3,y+15,6,13,C.fg);boxfill(knob-1,y+16,2,6,C.bg);
    zone('slider',x,y,w,34,tip,id);
}
function fileIcon(x,y,folder,favorite,ink){
    if(folder){
        rgb(ink);G.set_line_width(1.3);G.move_to(x,y+10);G.line_to(x,y+1);G.line_to(x+4,y+1);G.line_to(x+6,y+3);G.line_to(x+12,y+3);G.line_to(x+12,y+10);G.close_path();G.stroke();
    }else if(favorite)label('★',x,y+11,12,ink);
    else{for(let k=0;k<5;k++){const h=[4,9,13,7,3][k];line(x+k*2.6,y+6-h/2,x+k*2.6,y+6+h/2,ink,1.2);}}
}
function momentStrength(mark){
    if(!playing||!cursor||cursor.id!==rev||comparison&&chosen>=0||temporarySound)return 0;
    const idx=scoreIndex(),p=cursor.p;
    if(idx.pulsePass!==p){idx.pulsePass=p;idx.times=new Map();for(const e of Phrase.resolve(s,p)){
        const key=e.lane+':'+e.step,arr=idx.times.get(key)||[];arr.push(e.at);idx.times.set(key,arr);
    }}
    const now=cursor.f*s.bars*240/s.tempo,threshold=Math.min(.14,7.5/s.tempo);
    let intensity=0;
    for(const h of [mark.cue,mark.h])for(const time of idx.times.get(h.lane+':'+h.step)||[]){
        const dt=now-time;if(dt>=0&&dt<threshold)intensity=Math.max(intensity,1-dt/threshold);
    }
    return intensity;
}

function drawLaneLevel(laneIndex,x,y,width,ink){
    let levels,time;
    if(gestureHold&&gestureHold.heard){levels=gestureHold.levels;time=gesturePosition;}
    else if(playing&&cursor&&cursor.epoch===sessionEpoch){
        const current=deck[cursor.n];if(!current||current.id!==cursor.id)return;
        levels=current.levels&&current.levels[cursor.p];time=cursor.f*current.ms;
    }
    const row=levels&&levels[laneIndex];if(!row)return;
    const v=parseInt(row.charAt(Math.min(row.length-1,Math.max(0,Math.floor(time*.04)))),16);
    if(v>0){rgb(ink,.43+.45*v/15);G.rectangle(x,y,width*v/15,2);G.fill();}
}
