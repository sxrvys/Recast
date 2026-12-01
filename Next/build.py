"""Build an independently loadable Max for Live instrument from its source."""
import argparse, hashlib, json, struct, shutil, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--repo',type=Path,default=ROOT.parent if (ROOT.parent/'MaxForLive').is_dir() else Path.home()/'Documents/Recast')
parser.add_argument('--output',type=Path,default=ROOT/'dist'/'Recast Next')
opt=parser.parse_args()
repo,out=opt.repo,opt.output
out.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(repo/'tools'))
from make_starter_kit import generate
generate(out/'Starter Kit')
names=sorted((ROOT/'src').glob('*.js'))
digest=hashlib.sha256(b''.join(f.read_bytes() for f in names)+Path(__file__).read_bytes()).hexdigest()[:10]
prefix='rcn-'+digest+'-'
for f in names:
    src=f.read_text()
    for q in names:
        for old in ['"'+q.name+'"',"'./"+q.name+"'"]:
            src=src.replace(old,old.replace(q.name,prefix+q.name))
    (out/(prefix+f.name)).write_text(src)
template=json.loads((repo/'MaxForLive/Recast.maxpat').read_text())['patcher']
old={d['box']['id']:d['box'] for d in template['boxes']}
def patch(rect,presentation=0):return {'fileversion':1,'appversion':{'major':9,'minor':0,'revision':0,'architecture':'x64','modernui':1},'rect':rect,'openinpresentation':presentation,'boxes':[],'lines':[]}
def box(p,id,kind,rect,**kw):
    d={'id':id,'maxclass':kind,'patching_rect':rect,**kw};p['boxes'].append({'box':d});return d
def obj(p,id,text,x=0,y=0,**kw):return box(p,id,'newobj',[x,y,max(75,min(410,len(text)*6+10)),22],text=text,**kw)
def msg(p,id,text,x=0,y=0):return box(p,id,'message',[x,y,160,22],text=text)
def wire(p,a,b,o=0,i=0):p['lines'].append({'patchline':{'source':[a,o],'destination':[b,i]}})
def visible(rect):return {'presentation':1,'presentation_rect':rect}
p=patch([60,60,1150,800],1);p.update(devicewidth=142,openrect=[0,0,142,146])
e=patch([70,70,1080,700],1);e.update(openrect=[70,70,1080,700],locked=1)
box(p,'dock','v8ui',[0,0,142,78],filename=prefix+'dock.js',varname='miniScore',numinlets=1,numoutlets=0,**visible([0,1,142,78]))
for key,caption,x,width,fill in [('dockPlay','Play',4,61,[.17,.25,.25,1]),('dockCatch','Catch pass',68,70,[.55,.23,.15,1])]:
    box(p,key,'textbutton',[x,85,width,24],varname=key,text=caption,texton=caption,mode=0,rounded=3.,fontsize=11.,bgcolor=fill,textcolor=[.96,.94,.86,1],**visible([x,84,width,25]))
    msg(p,key+'Action','dockplay' if key=='dockPlay' else 'dockcatch',100 if key=='dockPlay' else 280,920)
    wire(p,key,key+'Action');wire(p,key+'Action','editor')

launch=dict(old['launch']);launch['text']=launch['texton']='Open sequencer';launch['presentation_rect']=[4,114,88,24];p['boxes'].append({'box':launch})
box(p,'dockPads','textbutton',[96,114,42,24],text='Pads',texton='Pads',mode=0,rounded=3.,fontsize=11.,bgcolor=[.18,.28,.30,1],textcolor=[.9,.95,.86,1],**visible([96,114,42,24]))
obj(p,'openPads','t b b',560,900);msg(p,'padsAction','dockpads',560,925)
wire(p,'dockPads','openPads');wire(p,'openPads','openeditor',1);wire(p,'openPads','padsAction');wire(p,'padsAction','editor')
obj(p,'editor','p Recast Next',330,40,patcher=e);obj(p,'pc','pcontrol',160,50);msg(p,'openeditor','open',120,24)
obj(p,'lr','route bang',90,90);obj(p,'one','sel 1',100,120);wire(p,'launch','lr');wire(p,'lr','openeditor');wire(p,'lr','one',1);wire(p,'one','openeditor');wire(p,'openeditor','pc');wire(p,'pc','editor')
ui=box(e,'ui','v8ui',[0,0,1080,700],filename=prefix+'editor.js',varname='sequencer',jsarguments=[],numinlets=1,numoutlets=1,parameter_enable=0,**visible([0,0,1080,700]))
box(e,'in','inlet',[20,730,25,25]);box(e,'out','outlet',[65,730,25,25]);wire(e,'in','ui');wire(e,'ui','out')
store=dict(next(b['box'] for b in old['editor']['patcher']['boxes'] if b['box']['id']=='stateStore'));store.update(id='store',text='pattr phraseStore',varname='phraseStore')
e['boxes'].append({'box':store});obj(e,'restore','prepend restore',250,770);wire(e,'store','restore');wire(e,'restore','ui')
box(e,'tempo','flonum',[256,13,69,28],varname='tempo',minimum=30.,maximum=300.,format=6,parameter_enable=0,bgcolor=[.79,.79,.73,1],textcolor=[.09,.14,.15,1],fontsize=14.,**visible([256,13,69,28]))
obj(e,'bpm','prepend bpm',320,740);wire(e,'tempo','bpm');wire(e,'bpm','ui')
box(e,'search','textedit',[772,190,274,30],varname='search',hidden=1,lines=1,keymode=1,outputmode=1,**visible([772,190,274,30]))
obj(e,'searchmsg','prepend search',480,740);wire(e,'search','searchmsg');wire(e,'searchmsg','ui')
# Keep all native dialogs off the custom UI mouse stack.
box(e,'exact','flonum',[510,510,115,27],varname='exact',hidden=1,format=6,parameter_enable=0,**visible([510,510,115,27]))
obj(e,'exactmsg','prepend exactval',420,770);wire(e,'exact','exactmsg');wire(e,'exactmsg','ui')
box(e,'drop','dropfile',[565,425,128,28],varname='fileDrop',border=1,bordercolor=[.29,.37,.35,1],**visible([565,425,128,28]))
obj(e,'dropmsg','prepend folderdrop',600,770);wire(e,'drop','dropmsg');wire(e,'dropmsg','ui')
routes=['cmd','loada','loadb','dsp','preview','save','open','folder','midivoice','midistop','catchnow','audstop','dockstate','gesturefile','savebundle']
obj(p,'route','route '+' '.join(routes),305,100);wire(p,'editor','route')
def route(name,dest):wire(p,'route',dest,routes.index(name))
obj(p,'dockstate','prepend state',450,880);route('dockstate','dockstate');wire(p,'dockstate','dock')
obj(p,'cmd','prepend cmd',20,160);route('cmd','cmd');obj(p,'node','node.script '+prefix+'host.js @autostart 1 @watch 0',30,200);wire(p,'cmd','node');wire(p,'node','editor')
for i,(request,dialog,reply) in enumerate([('save','savedialog','savefile'),('open','opendialog','openfile'),('folder','opendialog fold','addroot')]):
    x=630+i*160;obj(p,request+'defer','deferlow',x,120);route(request,request+'defer');obj(p,request+'dlg',dialog,x,150);obj(p,request+'msg','prepend '+reply,x,178);
    if request=='save':
        obj(p,'phraseorder','t b s',x,206);obj(p,'phrasename','prepend name',x,232)
        wire(p,'savedefer','phraseorder');wire(p,'phraseorder','phrasename',1);wire(p,'phrasename','savedlg');wire(p,'phraseorder','savedlg')
    else:wire(p,request+'defer',request+'dlg')
    wire(p,request+'dlg',request+'msg');wire(p,request+'msg','editor')
# The output key supplies the proposed name. Max asks for a name and a location.
obj(p,'bundledefer','deferlow',620,940);route('savebundle','bundledefer')
obj(p,'bundleorder','t b s',620,966);wire(p,'bundledefer','bundleorder')
obj(p,'bundlename','prepend name',765,966);wire(p,'bundleorder','bundlename',1)
obj(p,'bundledialog','savedialog',620,994);wire(p,'bundlename','bundledialog');wire(p,'bundleorder','bundledialog')
obj(p,'bundlepath','prepend exportpath',620,1020);wire(p,'bundledialog','bundlepath');wire(p,'bundlepath','editor')
msg(p,'bundlecancel','exportcancel',780,1020);wire(p,'bundledialog','bundlecancel',2);wire(p,'bundlecancel','editor')
for i,k in enumerate('ab'):
    x=40+i*165;obj(p,'replace'+k,'prepend replace',x,280);route('load'+k,'replace'+k);obj(p,'buffer'+k,'buffer~ #0-'+k+' 1 2',x,310);wire(p,'replace'+k,'buffer'+k)
    msg(p,'ready'+k,'buffered '+str(i),x,340);wire(p,'buffer'+k,'ready'+k,1);wire(p,'ready'+k,'editor')
# Signal-rate deck swap at exact phrase boundaries. Both stereo channels read the same clock.
g=patch([100,100,700,400]);g['classnamespace']='dsp.gen'
code="""Param running(0); Param wanted(0); Param ams(1000); Param bms(1000);
Param linked(0); Param abars(2); Param bbars(2); Param audition(0);
Param gestureOn(0); Param gestureStart(0); Param gestureLen(1);
History holdPos(0); History held(0); History wet(0);
History active(0); History frame(0); History pass(0); History lastcycle(-1); History laststep(-1); History blend(0);
bank = active; n = frame; turn = pass;
if (linked < 0.5 && running < 0.5) { bank = wanted; n = 0; turn = 0; }
len = max(1, round((bank < 0.5 ? ams : bms) * samplerate / 1000));
if (linked < 0.5 && n >= len) { n = 0; turn = wrap(turn+1,0,4); if (bank != wanted) { bank = wanted; if (audition < 0.5 || abars != bbars || abs(ams-bms) >= 0.1) { turn = 0; } } }
len = max(1, round((bank < 0.5 ? ams : bms) * samplerate / 1000));
// A matching audition mix can join at the next sixteenth without restarting the pass.
fast = audition > 0.5 && abars == bbars && abs(ams-bms) < 0.1;
gridstep = floor(n * 16 * (bank < 0.5 ? abars : bbars) / len);
if (linked < 0.5 && fast && gridstep != laststep) { bank = wanted; }
gate = running;
cycle = lastcycle;
if (linked > 0.5) {
    beat = max(0, round(in2-in1)+in1);
    bars = bank < 0.5 ? abars : bbars;
    cycle = floor(beat/(4*bars));
    gridstep = floor(beat * 4);
    if (in3 < 0.5 || cycle != lastcycle || (fast && gridstep != laststep)) { bank = wanted; }
    bars = bank < 0.5 ? abars : bbars;
    cycle = floor(beat/(4*bars));
    turn = wrap(cycle,0,4);
    len = max(1,round((bank < 0.5 ? ams : bms)*samplerate/1000));
    n = wrap(beat/(4*bars),0,1)*len;
    gate = in3;
}
lastcycle = cycle; laststep = gridstep;
ms = (turn+n/len)*(bank < 0.5 ? ams : bms);
mixpos = fast && gate > 0.5 ? blend + clamp(bank-blend,-1/max(1,samplerate*0.004),1/max(1,samplerate*0.004)) : bank;
blend = mixpos;
// The audition reads its own short loop. Releasing always restores the running decks.
rel = ms-turn*(bank < 0.5 ? ams : bms)-gestureStart;
pos = holdPos;
if (gestureOn > 0.5 && held < 0.5) { pos = gate > 0.5 && rel >= 0 && rel < gestureLen ? rel : 0; }
amount = wet+clamp(gestureOn-wet,-1/max(1,samplerate*.004),1/max(1,samplerate*.004));
out1 = ms; out2 = gate*(1-mixpos)*(1-amount); out3 = gate*mixpos*(1-amount); out4 = bank*10+turn+n/len;
out5 = pos; out6 = amount * min(1,min(pos,max(0,gestureLen-pos))/2);
holdPos = wrap(pos+1000/samplerate,0,max(1,gestureLen)); held = gestureOn; wet = amount;
active = bank; frame = n+(running>=0.5); pass = turn;"""
box(g,'logic','codebox',[10,10,600,190],numinlets=3,numoutlets=6,code=code)
for i in range(3):obj(g,'i'+str(i),'in '+str(i+1),100*i,215);wire(g,'i'+str(i),'logic',0,i)
for i in range(6):obj(g,'o'+str(i),'out '+str(i+1),100*i,260);wire(g,'logic','o'+str(i),i)
obj(p,'clock','gen~',380,310,patcher=g);route('dsp','clock')
# Combine the sample-synchronous beat phase with the host's absolute beat position.
obj(p,'phase','plugphasor~',590,250);wire(p,'phase','clock')
obj(p,'hostSync','plugsync~',770,240);obj(p,'hostBeat','sig~',740,275);wire(p,'hostSync','hostBeat',6);wire(p,'hostBeat','clock',0,1)
obj(p,'hostRun','sig~',840,275);wire(p,'hostSync','hostRun');wire(p,'hostRun','clock',0,2)
obj(p,'runChange','change',920,240);obj(p,'runMsg','prepend liveflag',930,270);wire(p,'hostSync','runChange');wire(p,'runChange','runMsg');wire(p,'runMsg','editor')
obj(p,'position','snapshot~ 25',530,365);wire(p,'clock','position',3);obj(p,'posmsg','prepend transport',530,395);wire(p,'position','posmsg');wire(p,'posmsg','editor')
obj(p,'catchpos','snapshot~',740,465);wire(p,'clock','catchpos',3);route('catchnow','catchpos')
obj(p,'catchmsg','prepend catchposition',740,495);wire(p,'catchpos','catchmsg');wire(p,'catchmsg','editor')
obj(p,'out','plugout~',430,660)
for i,k in enumerate('ab'):
    obj(p,'play'+k,'play~ #0-'+k+' 2',30+i*240,395);wire(p,'clock','play'+k)
    for ch in range(2):
        name='gain'+k+str(ch);obj(p,name,'*~',30+i*240+ch*90,450);wire(p,'play'+k,name,ch);wire(p,'clock',name,i+1,1);wire(p,name,'out',0,ch)
obj(p,'gestureLoad','prepend replace',640,690);route('gesturefile','gestureLoad')
obj(p,'gestureBuf','buffer~ #0-gesture 1 2',640,720);wire(p,'gestureLoad','gestureBuf')
msg(p,'gestureReady','gesturebuffered',640,748);wire(p,'gestureBuf','gestureReady',1);wire(p,'gestureReady','editor')
obj(p,'gesturePlay','play~ #0-gesture 2',800,690);wire(p,'clock','gesturePlay',4)
for ch in range(2):
    gid='gestureGain'+str(ch);obj(p,gid,'*~',800+65*ch,720)
    wire(p,'gesturePlay',gid,ch);wire(p,'clock',gid,5,1);wire(p,gid,'out',0,ch)
obj(p,'gestureSnap','snapshot~ 25',960,690);wire(p,'clock','gestureSnap',4)
obj(p,'gestureTime','prepend gestureclock',960,720);wire(p,'gestureSnap','gestureTime');wire(p,'gestureTime','editor')
obj(p,'prtrig','t b s',810,300);route('preview','prtrig');obj(p,'prfile','prepend open',850,330);wire(p,'prtrig','prfile',1)
msg(p,'prstart','1',800,360);wire(p,'prtrig','prstart');obj(p,'aud','sfplay~ 2',850,390);wire(p,'prstart','aud');wire(p,'prfile','aud');wire(p,'aud','out');wire(p,'aud','out',1,1)
msg(p,'audoff','0',940,360);route('audstop','audoff');wire(p,'audoff','aud')
msg(p,'audend','auditiondone',940,420);wire(p,'aud','audend',2);wire(p,'audend','editor')
# Incoming Live MIDI drives independent per-note voices while the phrase transport is stopped.
obj(p,'note','notein',8,710);obj(p,'pair','pack 0 0',95,710);wire(p,'note','pair');wire(p,'note','pair',1,1);obj(p,'midmsg','prepend incoming',180,710);wire(p,'pair','midmsg');wire(p,'midmsg','editor')
shutil.copyfile(repo/'MaxForLive/recast-voice.maxpat',out/(prefix+'voice.maxpat'))
obj(p,'voices','poly~ '+prefix+'voice 24',700,620);msg(p,'dispatch','target $1, $2 $3 $4 $5 $6 $7 $8',650,580);route('midivoice','dispatch');wire(p,'dispatch','voices');wire(p,'voices','out');wire(p,'voices','out',1,1)
msg(p,'notestop','target $1, stop',630,540);route('midistop','notestop');wire(p,'notestop','voices')
for i in range(24):
    x=10+(i%8)*136;y=820+(i//8)*60
    obj(p,'mp'+str(i),'buffer~ #0-pad'+str(i)+' 1 2',x,y,varname='midiPad'+str(i))
p['dependency_cache']=[{'name':prefix+'editor.js','type':'TEXT','implicit':1},{'name':prefix+'host.js','type':'TEXT','implicit':1},{'name':prefix+'voice.maxpat','type':'JSON','implicit':1}]
body=json.dumps({'patcher':p},ensure_ascii=True,separators=(',',':')).encode()+b'\0'
(out/'Recast Next.amxd').write_bytes(bytes.fromhex('616d706604000000696969696d657461040000000000000070746368')+struct.pack('<I',len(body))+body)
(out/'build-info.json').write_text(json.dumps({'build':digest,'name':'Recast Next','version':'0.8.0-preview'},indent=2))
if (ROOT/'README.md').exists():shutil.copyfile(ROOT/'README.md',out/'README.md')
shutil.copyfile(repo/'LICENSE',out/'LICENSE')
print(out/'Recast Next.amxd')
