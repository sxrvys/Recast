#import "Engine.h"
#import <AudioUnit/AUCocoaUIView.h>
#include <AudioUnitSDK/MusicDeviceBase.h>
#include <AudioUnitSDK/AUPlugInDispatch.h>
#include <algorithm>
#include <cmath>
using namespace ausdk;

class RecastUnit final : public MusicDeviceBase {
    std::shared_ptr<RCShared> shared=std::make_shared<RCShared>();
    RCModel *model;
    double rate=44100, cursor=0;
    bool wasRunning=false;
    unsigned previousBank=0;
    struct Event { UInt32 delay; UInt8 note,velocity; };
    std::array<Event,512> queue{},pending{};
    unsigned pendingCount=0,voiceIndex=0;
    std::atomic<unsigned> head{0},tail{0};
    std::atomic_flag producer=ATOMIC_FLAG_INIT;
    std::atomic<bool> panic{false};
    struct Voice { int pad=-1; UInt8 note=0; float level=0; double frame=0; };
    std::array<Voice,48> voices{};
    OSStatus enqueue(UInt8 note,UInt8 velocity,UInt32 delay) {
        if(producer.test_and_set(std::memory_order_acquire)){panic=true;return noErr;}
        unsigned w=head.load(std::memory_order_relaxed),next=(w+1)%queue.size();
        if(next==tail.load(std::memory_order_acquire))panic=true;
        else{queue[w]={delay,note,velocity};head.store(next,std::memory_order_release);}
        producer.clear(std::memory_order_release);return noErr;
    }
    void trigger(const RCBank& bank, const Event& e) {
        for(auto &v:voices)if(v.note==e.note)v.pad=-1;
        if(!e.velocity)return;
        for(size_t i=0;i<bank.pads.size();i++)if(bank.pads[i].note==e.note&&!bank.pads[i].pcm.empty()){
            voices[voiceIndex++%voices.size()]={(int)i,e.note,e.velocity/127.f,0};break;
        }
    }
public:
    explicit RecastUnit(AudioComponentInstance instance):MusicDeviceBase(instance,0,1),model([[RCModel alloc] initWithShared:shared]){}
    ~RecastUnit() override {[model shutdown];}
    bool CanScheduleParameters() const override{return false;}
    bool StreamFormatWritable(AudioUnitScope scope,AudioUnitElement el) override {return scope==kAudioUnitScope_Output&&el==0;}
    bool ValidFormat(AudioUnitScope scope,AudioUnitElement el,const AudioStreamBasicDescription &f) override {
        return f.mChannelsPerFrame==2&&f.mSampleRate>=8000&&f.mSampleRate<=384000&&MusicDeviceBase::ValidFormat(scope,el,f);
    }
    UInt32 SupportedNumChannels(const AUChannelInfo **out) override {static const AUChannelInfo io={0,2};if(out)*out=&io;return 1;}
    OSStatus Initialize() override {auto e=MusicDeviceBase::Initialize();rate=GetStreamFormat(kAudioUnitScope_Output,0).mSampleRate;return e;}
    OSStatus Reset(AudioUnitScope scope,AudioUnitElement element) override {
        panic=true;wasRunning=false;cursor=0;return MusicDeviceBase::Reset(scope,element);
    }
    OSStatus HandleNoteOn(UInt8,UInt8 note,UInt8 v,UInt32 f) override{return enqueue(note,v,f);}
    OSStatus HandleNoteOff(UInt8,UInt8 note,UInt8,UInt32 f) override{return enqueue(note,0,f);}
    OSStatus HandleAllNotesOff(UInt8) override{panic=true;return noErr;}
    OSStatus HandleAllSoundOff(UInt8) override{panic=true;return noErr;}
    OSStatus StartNote(MusicDeviceInstrumentID,MusicDeviceGroupID,NoteInstanceID *id,UInt32 f,const MusicDeviceNoteParams &p) override {
        const auto n=(UInt8)std::clamp(p.mPitch,0.f,127.f);
        if(id)*id=n;
        return enqueue(n,(UInt8)std::clamp(p.mVelocity,0.f,127.f),f);
    }
    OSStatus StopNote(MusicDeviceGroupID,NoteInstanceID id,UInt32 f) override{return enqueue(id&127,0,f);}
    OSStatus SaveState(CFPropertyListRef *out) override {
        CFPropertyListRef base=nullptr;auto err=MusicDeviceBase::SaveState(&base);if(err)return err;
        NSMutableDictionary *d=[CFBridgingRelease(base) mutableCopy];
        NSData *data=[NSJSONSerialization dataWithJSONObject:[model state] options:0 error:nil];
        if(!data)return kAudioUnitErr_InvalidPropertyValue;
        d[@"RecastPhraseJSON"]=data;*out=(CFPropertyListRef)CFBridgingRetain(d);return noErr;
    }
    OSStatus RestoreState(CFPropertyListRef data) override {
        OSStatus err=MusicDeviceBase::RestoreState(data);if(err)return err;
        NSData *v=((__bridge NSDictionary*)data)[@"RecastPhraseJSON"];
        if(!v)return noErr;
        if(![v isKindOfClass:NSData.class]||v.length>32*1024*1024)return kAudioUnitErr_InvalidPropertyValue;
        id s=[NSJSONSerialization JSONObjectWithData:v options:0 error:nil];
        if(![s isKindOfClass:NSDictionary.class]||![model restore:s])return kAudioUnitErr_InvalidPropertyValue;
        return noErr;
    }
    OSStatus GetPropertyInfo(AudioUnitPropertyID id,AudioUnitScope scope,AudioUnitElement el,UInt32 &sz,bool &w) override {
        if(scope==kAudioUnitScope_Global&&el==0){
            if(id==kAudioUnitProperty_CocoaUI){sz=sizeof(AudioUnitCocoaViewInfo);w=false;return noErr;}
            if(id==RCMeters){sz=sizeof(RCStatus);w=false;return noErr;}
            if(id==RCCommand){sz=sizeof(UInt8);w=true;return noErr;}
        }
        return MusicDeviceBase::GetPropertyInfo(id,scope,el,sz,w);
    }
    OSStatus GetProperty(AudioUnitPropertyID id,AudioUnitScope scope,AudioUnitElement el,void *data) override {
        if(scope==kAudioUnitScope_Global&&el==0){
            if(id==kAudioUnitProperty_CocoaUI){
                auto *ui=static_cast<AudioUnitCocoaViewInfo*>(data);
                ui->mCocoaAUViewBundleLocation=(CFURLRef)CFBridgingRetain([NSBundle bundleForClass:RCViewFactoryClass()].bundleURL);
                ui->mCocoaAUViewClass[0]=(CFStringRef)CFRetain(CFSTR("PhosphorRecastViewFactory"));return noErr;
            }
            if(id==RCMeters){[model status:(RCStatus*)data];return noErr;}
            if(id==RCCommand){*(UInt8*)data=0;return noErr;}
        }
        return MusicDeviceBase::GetProperty(id,scope,el,data);
    }
    OSStatus SetProperty(AudioUnitPropertyID id,AudioUnitScope scope,AudioUnitElement el,const void *data,UInt32 sz) override {
        if(id==RCCommand&&scope==kAudioUnitScope_Global&&el==0){
            if(!data||sz<2||sz>1024*1024)return kAudioUnitErr_InvalidPropertyValue;
            NSDictionary *cmd=[NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:data length:sz] options:0 error:nil];
            if(![cmd isKindOfClass:NSDictionary.class]||![model command:cmd])return kAudioUnitErr_InvalidPropertyValue;
            PropertyChanged(kAudioUnitProperty_ClassInfo,kAudioUnitScope_Global,0);
            return noErr;
        }
        return MusicDeviceBase::SetProperty(id,scope,el,data,sz);
    }
    OSStatus Render(AudioUnitRenderActionFlags &flags,const AudioTimeStamp&,UInt32 frames) override {
        auto &buf=GetOutput(0)->GetBufferList();
        if(buf.mNumberBuffers!=2)return kAudioUnitErr_FormatNotSupported;
        auto *left=(float*)buf.mBuffers[0].mData,*right=(float*)buf.mBuffers[1].mData;
        std::fill_n(left,frames,0);std::fill_n(right,frames,0);
        flags|=kAudioUnitRenderAction_OutputIsSilence;
        std::unique_lock guard(shared->bankLock,std::try_to_lock);
        if(!guard||!shared->bank)return noErr;
        auto &bank=*shared->bank;
        if(panic.exchange(false)){for(auto &v:voices)v.pad=-1;pendingCount=0;}
        if(previousBank!=(unsigned)bank.revision){previousBank=bank.revision;for(auto &v:voices)v.pad=-1;}
        unsigned r=tail.load(std::memory_order_relaxed),w=head.load(std::memory_order_acquire);
        while(r!=w&&pendingCount<pending.size()){pending[pendingCount++]=queue[r];r=(r+1)%queue.size();}
        tail.store(r,std::memory_order_release);
        std::sort(pending.begin(),pending.begin()+pendingCount,[](auto a,auto b){return a.delay<b.delay;});
        double beat=0,tempo=0;Boolean play=false,changed=false,cycle=false;Float64 sample=0,lo=0,hi=0;
        bool valid=CallHostBeatAndTempo(&beat,&tempo)==noErr&&std::isfinite(beat)&&tempo>=30&&tempo<=300;
        if(valid)shared->hostTempo=tempo;
        bool host=shared->follow&&valid&&CallHostTransportState(&play,&changed,&sample,&cycle,&lo,&hi)==noErr&&play;
        shared->hostPlaying=host;
        if(host)shared->preview=false;
        bool running=host||shared->preview;
        double length=bank.frames*4.;
        double increment=44100./rate;
        if(host){
            cursor=fmod(beat/(4*bank.bars)*bank.frames,length);if(cursor<0)cursor+=length;
            increment=tempo*bank.frames/(60.*bank.bars*4*rate);
        }else if(running&&!wasRunning)cursor=0;
        if(!std::isfinite(cursor))cursor=0;
        cursor=fmod(cursor,length);
        unsigned event=0;bool any=false;
        for(UInt32 f=0;f<frames;f++){
            while(event<pendingCount&&pending[event].delay<=f)trigger(bank,pending[event++]);
            if(running){
                auto i=(size_t)cursor;size_t j=(i+1)%(bank.mix.size()/2);double k=cursor-i;
                left[f]=(bank.mix[2*i]*(1-k)+bank.mix[2*j]*k)/32768.;
                right[f]=(bank.mix[2*i+1]*(1-k)+bank.mix[2*j+1]*k)/32768.;
                cursor+=increment;if(cursor>=length)cursor=fmod(cursor,length);
            }
            for(auto &v:voices)if(v.pad>=0){
                auto &pad=bank.pads[v.pad];
                auto i=(size_t)v.frame;
                if(i>=pad.pcm.size()/2){v.pad=-1;continue;}
                auto j=std::min(i+1,pad.pcm.size()/2-1);double k=v.frame-i;
                left[f]+=(pad.pcm[i*2]*(1-k)+pad.pcm[j*2]*k)*v.level*pad.left;
                right[f]+=(pad.pcm[i*2+1]*(1-k)+pad.pcm[j*2+1]*k)*v.level*pad.right;
                v.frame+=pad.rate/rate*pad.speed;
            }
            any|=left[f]!=0||right[f]!=0;
        }
        for(unsigned i=event;i<pendingCount;i++){pending[i-event]=pending[i];pending[i-event].delay-=frames;}
        pendingCount-=event;
        if(any)flags&=~kAudioUnitRenderAction_OutputIsSilence;
        if(running){shared->pass=(int)(cursor/bank.frames);shared->step=(int)(fmod(cursor,bank.frames)/bank.frames*bank.bars*16);}
        shared->sounding=running;wasRunning=running;return noErr;
    }
};
AUSDK_COMPONENT_ENTRY(AUMusicDeviceFactory,RecastUnit)
