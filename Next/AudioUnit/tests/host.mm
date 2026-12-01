// Exercise the installed AU through the same public interfaces a host uses.
#import "../src/Engine.h"
#import <AudioUnit/AUCocoaUIView.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <unistd.h>
static void require(bool ok,const char *what){if(!ok){fprintf(stderr,"FAIL %s\n",what);exit(1);}}
static void ok(OSStatus v,const char *what){if(v){fprintf(stderr,"FAIL %s (%d)\n",what,(int)v);exit(1);}}
static RCStatus status(AudioUnit u){RCStatus s{};UInt32 n=sizeof s;ok(AudioUnitGetProperty(u,RCMeters,0,0,&s,&n),"status");return s;}
static RCStatus waitReady(AudioUnit u){
    RCStatus s{};for(int i=0;i<1500;i++){s=status(u);if(s.readyRevision==s.revision&&s.revision)return s;usleep(40000);}
    fprintf(stderr,"Last status: %s (%d/%d)\n",s.detail,s.readyRevision,s.revision);require(false,"preparing audio");return s;
}
static void command(AudioUnit u,NSDictionary *d){
    NSData *json=[NSJSONSerialization dataWithJSONObject:d options:0 error:nil];
    OSStatus e=AudioUnitSetProperty(u,RCCommand,0,0,json.bytes,(UInt32)json.length);
    if(e)fprintf(stderr,"Command %s: %s\n",[d[@"action"] UTF8String],status(u).detail);
    ok(e,"command");
}
static NSDictionary *saved(AudioUnit u){CFPropertyListRef cf=nullptr;UInt32 n=sizeof cf;ok(AudioUnitGetProperty(u,kAudioUnitProperty_ClassInfo,0,0,&cf,&n),"AU class info");return CFBridgingRelease(cf);}
static NSDictionary *phrase(AudioUnit u){return [NSJSONSerialization JSONObjectWithData:saved(u)[@"RecastPhraseJSON"] options:0 error:nil];}
struct Host {
    AudioUnit unit=nullptr; double frame=0,beat=0,bpm=120; Boolean running=false;
    explicit Host(AudioComponent c){ok(AudioComponentInstanceNew(c,&unit),"instantiate");ok(AudioUnitInitialize(unit),"initialize");}
    ~Host(){AudioUnitUninitialize(unit);AudioComponentInstanceDispose(unit);}
    double render(bool requireFinite=true){
        struct {UInt32 n;AudioBuffer buffers[2];} bl{};bl.n=2;float l[512]{},r[512]{};
        bl.buffers[0]={1,sizeof l,l};bl.buffers[1]={1,sizeof r,r};
        AudioTimeStamp ts{};ts.mFlags=kAudioTimeStampSampleTimeValid;ts.mSampleTime=frame;AudioUnitRenderActionFlags flags=0;
        ok(AudioUnitRender(unit,&flags,&ts,0,512,(AudioBufferList*)&bl),"render");frame+=512;if(running)beat+=512*bpm/60/44100;
        double peak=0;for(int i=0;i<512;i++){if(requireFinite)require(std::isfinite(l[i])&&std::isfinite(r[i]),"finite output");peak=std::max({peak,std::abs(double(l[i])),std::abs(double(r[i]))});}return peak;
    }
    void setCallbacks(){
        HostCallbackInfo cb{};cb.hostUserData=this;
        cb.beatAndTempoProc=[](void *p,Float64 *b,Float64 *t)->OSStatus{auto h=(Host*)p;if(b)*b=h->beat;if(t)*t=h->bpm;return 0;};
        cb.transportStateProc=[](void *p,Boolean *play,Boolean *changed,Float64 *sample,Boolean *cycle,Float64 *lo,Float64 *hi)->OSStatus{auto h=(Host*)p;if(play)*play=h->running;if(changed)*changed=false;if(sample)*sample=h->frame;if(cycle)*cycle=false;if(lo)*lo=0;if(hi)*hi=0;return 0;};
        ok(AudioUnitSetProperty(unit,kAudioUnitProperty_HostCallbacks,0,0,&cb,sizeof cb),"host clock callbacks");
    }
};
int main(int argc,char **argv){@autoreleasepool{
    require(argc>=3,"usage: host phrase.json /new/output/folder");
    AudioComponentDescription d={'aumu','Rcst','ScRg',0,0};auto comp=AudioComponentFindNext(nullptr,&d);require(comp,"component discovery");
    Host a(comp);auto u=a.unit;waitReady(u);
    ok(MusicDeviceMIDIEvent(u,0x90,36,110,16),"MIDI note");
    double peak=0;for(int i=0;i<10;i++)peak=std::max(peak,a.render());require(peak>.005,"audible MIDI pad");printf("MIDI pad peak %.5f\n",peak);
    command(u,@{@"action":@"open",@"path":@(argv[1])});auto loaded=waitReady(u);printf("Imported %s\n",loaded.detail);
    NSString *dir=@(argv[2]);command(u,@{@"action":@"prepareExport"});command(u,@{@"action":@"export",@"path":dir});
    for(int i=0;i<1500&&![[NSFileManager defaultManager]fileExistsAtPath:[dir stringByAppendingPathComponent:@"Phrase.mid"]];i++){
        auto s=status(u);if(!strstr(s.detail,"Writing")){fprintf(stderr,"Export status: %s\n",s.detail);break;}usleep(40000);
    }
    require([[NSFileManager defaultManager] fileExistsAtPath:[dir stringByAppendingPathComponent:@"Loop.wav"]],"export completed");
    NSDictionary *beforeResample=phrase(u);
    for(NSString *mode in @[@"resample",@"resampleMix"]){
        waitReady(u);command(u,@{@"action":mode,@"lane":@0,@"start":@2,@"end":@8});
        for(int tries=0;tries<1500&&[phrase(u)[@"lanes"] count]==[beforeResample[@"lanes"] count];tries++)usleep(40000);
        NSArray *lanes=phrase(u)[@"lanes"];require(lanes.count==[beforeResample[@"lanes"] count]+1,"resample adds one lane");
        NSString *file=[lanes.lastObject[@"sounds"] firstObject];NSData *wav=[NSData dataWithContentsOfFile:file];
        NSString *stem=nil;for(NSString *f in [NSFileManager.defaultManager contentsOfDirectoryAtPath:dir error:nil])if([f hasPrefix:@"01 "])stem=f;
        NSData *full=[NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:[mode isEqual:@"resampleMix"]?@"Loop.wav":stem]];
        NSInteger frames=(full.length-44)/4,steps=[beforeResample[@"bars"] integerValue]*16;
        NSInteger lo=llround(2.*frames/steps),hi=llround(8.*frames/steps);
        require(wav.length==44+(hi-lo)*4&&!memcmp((const char*)wav.bytes+44,(const char*)full.bytes+44+lo*4,(hi-lo)*4),"sampled passage matches exact PCM");
        command(u,@{@"action":@"undo"});require([phrase(u) isEqual:beforeResample],"undo resample");
        [NSFileManager.defaultManager removeItemAtPath:file error:nil];
    }
    NSDictionary *committed=phrase(u);NSString *alt=committed[@"lanes"][1][@"sounds"][0];
    command(u,@{@"action":@"audition",@"items":@[@{@"path":alt}],@"lane":@0});
    require(strstr(waitReady(u).detail,"Auditioning"),"candidate is playable");
    require([phrase(u) isEqual:committed],"temporary candidate excluded from project state");
    command(u,@{@"action":@"endAudition"});waitReady(u);require([phrase(u) isEqual:committed],"original restored");
    command(u,@{@"action":@"pool",@"items":@[@{@"path":alt,@"gain":@0.8},@{@"path":alt,@"cut":@{@"start":@3,@"end":@42}}],@"pick":@"weighted",@"lane":@0});
    require([phrase(u)[@"lanes"][0][@"sampleSlots"] count]==2,"two slots of same file with separate cuts");command(u,@{@"action":@"undo"});
    command(u,@{@"action":@"tryEdit",@"edit":@{@"action":@"alternative",@"kind":@"Timing",@"seed":@84661}});
    waitReady(u);require([phrase(u) isEqual:committed],"alternative preview excludes working phrase");
    command(u,@{@"action":@"keepPreview"});require(![phrase(u) isEqual:committed],"keep alternative");
    command(u,@{@"action":@"undo"});require([phrase(u) isEqual:committed],"undo alternative");
    NSDictionary *target=[committed[@"hits"] firstObject];if(target){
        NSDictionary *edit=@{@"action":@"editHit",@"lane":target[@"lane"],@"step":@((int)floor([target[@"step"] doubleValue])),
            @"ops":@[@{@"type":@"Triplet"},@{@"type":@"Choke",@"length":@0.4}],@"every":@2};
        command(u,@{@"action":@"tryEdit",@"edit":edit});waitReady(u);require([phrase(u) isEqual:committed],"candidate gesture is temporary");
        command(u,edit);require(![phrase(u) isEqual:committed],"gesture chain applied");command(u,@{@"action":@"undo"});
    }
    command(u,@{@"action":@"region",@"region":@{@"start":@0,@"end":@4,@"lane":@0,@"shape":@"Stutter",@"every":@2,@"depth":@0.75}});
    require([phrase(u)[@"interruptions"] count]==[committed[@"interruptions"] count]+1,"drawn interruption");
    command(u,@{@"action":@"undo"});require([phrase(u) isEqual:committed],"undo restores pre-draw state");
    NSDictionary *original=phrase(u);NSArray *before=original[@"hits"];command(u,@{@"action":@"generate"});
    require(![phrase(u)[@"hits"] isEqual:before],"new phrase changes hits");command(u,@{@"action":@"undo"});require([original isEqual:phrase(u)],"exact undo");
    command(u,@{@"action":@"toggle",@"lane":@0,@"step":@1});command(u,@{@"action":@"damage"});command(u,@{@"action":@"pitch",@"lane":@0,@"value":@(-5)});
    waitReady(u);NSDictionary *snapshot=saved(u),*edited=phrase(u);
    Host b(comp);CFPropertyListRef plist=(__bridge CFPropertyListRef)snapshot;
    ok(AudioUnitSetProperty(b.unit,kAudioUnitProperty_ClassInfo,0,0,&plist,sizeof plist),"restore into second AU");
    waitReady(b.unit);require([phrase(b.unit) isEqual:edited],"fresh instance recalls edits and sample choices");
    if(![phrase(b.unit)[@"followLive"] boolValue])command(b.unit,@{@"action":@"clock"});
    b.setCallbacks();b.running=true;waitReady(b.unit);
    peak=0;for(int i=0;i<300;i++)peak=std::max(peak,b.render());require(peak>.005,"host-synced phrase level");
    b.running=false;require(b.render()==0,"host stop");b.beat=8;b.running=true;b.render();
    require(status(b.unit).pass==int(8/[edited[@"bars"] intValue]/4)%4,"seek follows host beat");printf("Host play, seek and stop pass. Peak %.5f\n",peak);
    NSLog(@"Read/edit/undo/snapshot/recall/export passed, %@ lanes",@([original[@"lanes"] count]));
    return 0;
}}

