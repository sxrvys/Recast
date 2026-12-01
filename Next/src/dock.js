// The small Device View display shares the editor's transport and resolved score.
autowatch=0;inlets=1;outlets=0;
mgraphics.init();mgraphics.relative_coords=0;mgraphics.autofill=0;
var dockData={bars:1,tempo:0,style:'Loading…',rows:[],bar:0,step:-1,pass:0,playing:false,note:''};
var ink=['#ecb970','#f08b71','#89cbb7','#bea7d2','#92bed8','#caca88'];
function tone(hex){const c=parseInt(hex.slice(1),16);mgraphics.set_source_rgba((c>>16)/255,((c>>8)&255)/255,(c&255)/255,1);}
function rect(x,y,w,h,col){tone(col);mgraphics.rectangle(x,y,w,h);mgraphics.fill();}
function type(str,x,y,size,col,bold){tone(col);mgraphics.select_font_face('Helvetica Neue','normal',bold?'bold':'normal');mgraphics.set_font_size(size);mgraphics.move_to(x,y);mgraphics.show_text(String(str));}
function state(str){try{dockData=JSON.parse(str);mgraphics.redraw();}catch(e){}}
function paint(){
    const d=dockData;rect(0,0,142,78,'#162126');rect(0,0,142,19,'#e6e2d3');rect(5,4,3,11,'#b04b30');
    type(d.style,12,14,11,'#1b2629',true);
    type(d.tempo?Math.round(d.tempo*10)/10+'':'',111,14,10,'#344747',true);
    const top=24,height=30,pitch=height/Math.max(1,d.rows.length);
    for(let k=0;k<16;k++){
        const x=6+8.17*k;
        rect(x,top,7.6,height,k%8<4?'#28373c':'#202e33');
        for(let r=0;r<d.rows.length;r++)if(d.rows[r]&(1<<k))rect(x+.5,top+r*pitch,6.3,Math.max(1,pitch-1),ink[r%6]);
        if(d.playing&&d.step===k)rect(x,top-2,1.2,height+4,'#fff8e8');
    }
    if(d.note)type(d.note,6,71,9.5,'#f6af77',true);
    else{type('Bar '+(d.bar+1)+' / '+d.bars,6,71,10,'#c2d0c8',false);
        type(d.playing?'Pass '+(d.pass+1)+' / 4':'Stopped',83,71,9.5,d.playing?'#acdbca':'#98aaa7',false);}
}
