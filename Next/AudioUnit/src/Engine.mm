#import "Engine.h"
#import <JavaScriptCore/JavaScriptCore.h>
#import <AudioToolbox/ExtendedAudioFile.h>
#include <map>
#include <cmath>
#include <algorithm>
#include <stdexcept>

static NSBundle *bundle() { return [NSBundle bundleForClass:RCModel.class]; }
static NSArray *kit() {
    NSMutableArray *paths=[NSMutableArray array];
    for(NSString *name in @[@"Kick",@"Snare",@"Hat",@"Metal",@"Relay",@"Bass"])
        [paths addObject:[bundle() pathForResource:name ofType:@"wav" inDirectory:@"Starter Kit"]];
    return paths;
}
static JSContext *runtime() {
    JSContext *ctx=[JSContext new];
    for(NSString *name in @[@"phrase",@"shared",@"bridge"]) {
        NSError *err=nil;
        NSString *script=[NSString stringWithContentsOfURL:[bundle() URLForResource:name withExtension:@"js"] encoding:NSUTF8StringEncoding error:&err];
        if(!script)throw std::runtime_error(err.localizedDescription.UTF8String ?: "Missing Recast script");
        [ctx evaluateScript:script];
        if(ctx.exception)throw std::runtime_error(ctx.exception.toString.UTF8String);
    }
    return ctx;
}
static void check(JSContext *ctx) {
    if(ctx.exception) {
        NSString *message=ctx.exception.toString;
        ctx.exception=nil;
        throw std::runtime_error(message.UTF8String ?: "Phrase error");
    }
}
struct Reader {
    ExtAudioFileRef file=nullptr;
    int64_t frames=0;
    double rate=0;
    ~Reader(){if(file)ExtAudioFileDispose(file);}
    bool open(NSString *path) {
        if(!path.length||ExtAudioFileOpenURL((__bridge CFURLRef)[NSURL fileURLWithPath:path],&file))return false;
        AudioStreamBasicDescription native{};
        UInt32 size=sizeof(native);
        if(ExtAudioFileGetProperty(file,kExtAudioFileProperty_FileDataFormat,&size,&native))return false;
        rate=native.mSampleRate;
        size=sizeof(frames);
        if(ExtAudioFileGetProperty(file,kExtAudioFileProperty_FileLengthFrames,&size,&frames)||rate<=0||frames<=0)return false;
        // Keep the original channel count. The shared renderer takes channel 1/2 or duplicates mono.
        channels=native.mChannelsPerFrame;
        if(channels<1||channels>64)return false;
        AudioStreamBasicDescription client{rate,kAudioFormatLinearPCM,kAudioFormatFlagsNativeFloatPacked,channels*4,1,channels*4,channels,32,0};
        return ExtAudioFileSetProperty(file,kExtAudioFileProperty_ClientDataFormat,sizeof(client),&client)==noErr;
    }
    UInt32 channels=0;
    std::vector<float> read(int64_t start, int64_t count) {
        if(start<0||start>=frames||count<1)return {};
        count=std::min(count,frames-start);
        if(count>32000000 || ExtAudioFileSeek(file,start))return {};
        std::vector<float> result; result.reserve(count*2);
        std::vector<float> buffer(8192*channels);
        while(count>0) {
            UInt32 n=(UInt32)std::min<int64_t>(8192,count);
            AudioBufferList bl{1,{{channels,n*channels*4,buffer.data()}}};
            if(ExtAudioFileRead(file,&n,&bl)||!n)break;
            for(unsigned i=0;i<n;i++){
                result.push_back(buffer[i*channels]);
                result.push_back(buffer[i*channels+(channels>1)]);
            }
            count-=n;
        }
        return result;
    }
};
struct Sources {
    std::map<std::string,std::unique_ptr<Reader>> readers;
    Reader *get(NSString *path) {
        if(![path isKindOfClass:NSString.class])return nullptr;
        auto &r=readers[path.UTF8String];
        if(!r){r=std::make_unique<Reader>();if(!r->open(path))r->rate=0;}
        return r->rate>0?r.get():nullptr;
    }
};
static void deletePCM(void*,void *owner){delete static_cast<std::vector<float>*>(owner);}
static JSValue *samples(Reader *r,int64_t first,int64_t count) {
    JSContext *c=[JSContext currentContext];
    if(!r)return [JSValue valueWithNullInContext:c];
    auto storage=std::make_unique<std::vector<float>>(r->read(first,count));
    if(storage->empty())return [JSValue valueWithNullInContext:c];
    auto a=JSObjectMakeTypedArrayWithBytesNoCopy(c.JSGlobalContextRef,kJSTypedArrayTypeFloat32Array,storage->data(),storage->size()*4,deletePCM,storage.get(),nullptr);
    if(!a)return [JSValue valueWithNullInContext:c];
    storage.release();
    return [JSValue valueWithJSValueRef:a inContext:c];
}
static void installAnalysis(JSContext *ctx,Sources *readers,BOOL (^cancel)(void)){
            ctx[@"fileInfo"]=^NSDictionary*(NSString *p){
                auto r=readers->get(p);
                if(!r)return nil;
                return @{@"rate":@(r->rate),@"seconds":@(r->frames/r->rate)};
            };
            ctx[@"readAudio"]=^JSValue*(NSString *p,double a,double n){return samples(readers->get(p),(int64_t)a,(int64_t)n);};
            ctx[@"cancelled"]=cancel;
            NSString *script=[NSString stringWithContentsOfURL:[bundle() URLForResource:@"sampling" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
            if(!script)throw std::runtime_error("Missing sample analysis");
            [ctx evaluateScript:script];check(ctx);
 }
@implementation RCPadAnalyser
+ (NSDictionary *)overview:(NSString *)path from:(double)a to:(double)z {
    Reader r;if(!r.open(path))return nil;
    NSMutableArray *peaks=[NSMutableArray array];const int bins=480;
    for(int i=0;i<bins;i++){
        double f=a+(z-a)*i/bins;
        auto pcm=r.read(std::min<int64_t>(r.frames-1,r.frames*f),std::max<int64_t>(1,std::min<int64_t>(768,r.frames*(z-a)/bins)));
        float peak=0;for(float v:pcm)peak=std::max(peak,std::abs(v));[peaks addObject:@(peak)];
    }
    return @{@"peaks":peaks,@"ms":@(1000.*r.frames/r.rate)};
}
+ (NSArray *)draw:(NSDictionary *)options files:(NSArray *)files cancelled:(BOOL (^)(void))cancel error:(NSString **)error {
        try {
            auto ctx=runtime();
            Sources sources;
            Sources *readers=&sources;
            installAnalysis(ctx,readers,cancel);
            __block NSArray *result;
            __block NSString *failure;
            ctx[@"padsDone"]=^(NSArray *pads){result=pads;};
            ctx[@"padsFailed"]=^(JSValue *value){failure=value.toString;};
            [ctx[@"dealPads"] callWithArguments:@[options,files]];check(ctx);
            if(!result && error)*error=failure?:@"Could not read samples.";
            return result;
        }catch(const std::exception& e){if(error)*error=[NSString stringWithUTF8String:e.what()];return nil;}
}
@end
static NSData *bytes(JSValue *value) {
    auto ctx=value.context.JSGlobalContextRef;
    auto obj=JSValueToObject(ctx,value.JSValueRef,nullptr);
    if(!obj)return nil;
    size_t n=JSObjectGetTypedArrayByteLength(ctx,obj,nullptr);
    size_t offset=JSObjectGetTypedArrayByteOffset(ctx,obj,nullptr);
    auto base=(uint8_t*)JSObjectGetTypedArrayBytesPtr(ctx,obj,nullptr);
    return base?[NSData dataWithBytes:base+offset length:n]:nil;
}
static NSString *msg(const std::exception& e){return [NSString stringWithUTF8String:e.what()] ?: @"Recast error";}
static NSData *waveHeader(uint32_t n) {
    struct Header{char riff[4];uint32_t length;char waveFmt[8];uint32_t fmt;uint16_t codec,channels;uint32_t rate,byteRate;uint16_t align,bits;char data[4];uint32_t size;};
    static_assert(sizeof(Header)==44);
    Header h={{'R','I','F','F'},36+n,{'W','A','V','E','f','m','t',' '},16,1,2,44100,176400,4,16,{'d','a','t','a'},n};
    return [NSData dataWithBytes:&h length:sizeof h];
}
static void checkedWrite(NSFileHandle *f,NSData *data) {
    NSError *err=nil;
    if(![f writeData:data error:&err])throw std::runtime_error(err.localizedDescription.UTF8String ?: "Could not write audio");
}
static NSString *safeName(NSString *name) {
    return [[name componentsSeparatedByCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@"/:\n\r"]] componentsJoinedByString:@"_"];
}
static NSArray *mixPhrase(NSDictionary *s,NSArray *passes,BOOL stems,BOOL (^cancel)(void),void (^emit)(int,NSData*),Sources &sources,JSContext *ctx) {
    Sources *src=&sources;
    ctx[@"fileInfo"]=^NSDictionary*(NSString *p){auto r=src->get(p);return r?@{@"frames":@(r->frames),@"seconds":@(r->frames/r->rate),@"rate":@(r->rate)}:nil;};
    ctx[@"readAudio"]=^JSValue*(NSString *p,double start,double count){return samples(src->get(p),(int64_t)start,(int64_t)count);};
    ctx[@"cancelled"]=cancel;
    ctx[@"outputBlock"]=^(int index,JSValue *v){@autoreleasepool {NSData *b=bytes(v);if(b)emit(index,b);}};
    auto result=[ctx[@"renderPhrase"] callWithArguments:@[s,passes,@(stems)]];
    check(ctx);
    return result.isArray?result.toArray:nil;
}

static NSUserDefaults *takeDefaults(){
    static NSUserDefaults *prefs;static dispatch_once_t once;dispatch_once(&once,^{prefs=[[NSUserDefaults alloc] initWithSuiteName:@"music.phosphorstudios.recast.takes"];});return prefs;
}
NSArray<NSString *> *RCSavedTakePaths(void){return [takeDefaults() stringArrayForKey:@"folders"]?:@[];}
void RCRememberTake(NSString *path){
    @synchronized(RCModel.class){
        NSMutableOrderedSet *items=[NSMutableOrderedSet orderedSetWithArray:RCSavedTakePaths()];
        [items removeObject:path];[items insertObject:path atIndex:0];[takeDefaults() setObject:items.array forKey:@"folders"];
    }
}
@implementation RCModel {
    std::shared_ptr<RCShared> _shared;
    JSContext *_model;
    NSDictionary *_phrase, *_auditionState, *_profiles;
    NSArray *_profileItems;
    bool _auditionStarted;
    NSMutableArray *_history;
    NSString *_message;
    dispatch_queue_t _work;
    dispatch_source_t _clock;
    double _queuedTempo;
    std::shared_ptr<const RCBank> _exportBank;
    int _exportPass;
}
- (instancetype)initWithShared:(std::shared_ptr<RCShared>)shared {
    if((self=[super init])) {
        _shared=std::move(shared);
        _work=dispatch_queue_create("music.phosphorstudios.recast.prepare",DISPATCH_QUEUE_SERIAL);
        _model=runtime();
        _history=[NSMutableArray array];
        _phrase=[[_model[@"initial"] callWithArguments:@[kit()]] toDictionary];
        check(_model);
        [self schedule];
        _clock=dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER,0,0,dispatch_get_global_queue(QOS_CLASS_UTILITY,0));
        dispatch_source_set_timer(_clock,dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC/4),NSEC_PER_SEC/4,NSEC_PER_SEC/20);
        __weak RCModel *weak=self;
        dispatch_source_set_event_handler(_clock,^{[weak clockChanged];});
        dispatch_resume(_clock);
    }
    return self;
}
- (void)clockChanged {
    @synchronized(self){
        if(_shared->closing||!_shared->follow)return;
        double bpm=_shared->hostTempo.load();
        if(bpm>=30&&bpm<=300&&fabs(bpm-_queuedTempo)>.025){[self schedule];}
    }
}
- (void)shutdown {
    _shared->closing=true;
    if(_clock){dispatch_source_cancel(_clock);_clock=nil;}
}
- (NSDictionary *)state {@synchronized(self){return _phrase;}}
- (BOOL)restore:(NSDictionary *)s {
    @synchronized(self){
        try{
            auto value=[_model[@"importPhrase"] callWithArguments:@[s,kit()]];
            check(_model);
            NSDictionary *loaded=value.toDictionary;
            if(!loaded)return NO;
            [self endAudition];
            _phrase=loaded;
            [_history removeAllObjects];
            [self schedule];return YES;
        }catch(const std::exception& e){_message=msg(e);return NO;}
    }
}
- (void)schedule {
    const unsigned rev=++_shared->requested;
    _shared->follow=[_phrase[@"followLive"] boolValue];
    double bpm=_shared->hostTempo.load();
    _queuedTempo=_shared->follow&&bpm>=30&&bpm<=300?bpm:[_phrase[@"tempo"] doubleValue];
    NSMutableDictionary *copy=[(_auditionState?:_phrase) mutableCopy];
    copy[@"tempo"]=@(_queuedTempo);
    NSDictionary *snapshot=[copy copy];
    NSArray *items=[[_model[@"sourceInputs"] callWithArguments:@[snapshot]] toArray];check(_model);
    BOOL needAnalysis=![items isEqual:_profileItems];
    _message=@"Preparing audio…";
    dispatch_async(_work,^{@autoreleasepool {
        auto shared=self->_shared;
        BOOL (^cancel)(void)=^BOOL{return shared->closing||shared->requested!=rev;};
        if(cancel())return;
        try {
            auto bank=std::make_shared<RCBank>();
            bank->revision=rev;bank->phrase=snapshot;
            bank->tempo=[snapshot[@"tempo"] doubleValue];bank->bars=[snapshot[@"bars"] intValue];
            bank->frames=(int)llround(bank->bars*240./bank->tempo*44100.);
            bank->mix.reserve((size_t)bank->frames*8);
            JSContext *ctx=runtime();Sources sources;
            RCBank *dest=bank.get();
            NSArray *missing=mixPhrase(snapshot,@[@0,@1,@2,@3],NO,cancel,^(int,NSData *b){
                auto v=(const int16_t*)b.bytes;dest->mix.insert(dest->mix.end(),v,v+b.length/2);
            },sources,ctx);
            if(cancel())return;
            if(bank->mix.size()!=(size_t)bank->frames*8)throw std::runtime_error("Incomplete audio render");
            for(NSDictionary *lane in snapshot[@"lanes"]) {
                RCPad pad;
                if(cancel())return;
                if(![lane[@"mute"] boolValue]&&(![snapshot[@"lanes"] filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"solo == YES"]].count||[lane[@"solo"] boolValue])){
                    NSString *path=[lane[@"sounds"] firstObject];auto r=sources.get(path);
                    if(r){
                        NSDictionary *slot=[lane[@"sampleSlots"] firstObject],*cut=slot[@"cut"];
                        if(![cut isKindOfClass:NSDictionary.class])cut=lane[@"regions"][path];
                        int64_t a=llround([cut[@"start"] doubleValue]*r->rate/1000);
                        int64_t z=cut?llround([cut[@"end"] doubleValue]*r->rate/1000):r->frames;
                        pad.pcm=r->read(a,std::min<int64_t>(r->rate*4,z-a));pad.rate=r->rate;
                        pad.note=[lane[@"note"] intValue];pad.speed=exp2([lane[@"pitch"] doubleValue]/12);
                        double pan=[lane[@"pan"] doubleValue],gain=[lane[@"volume"] doubleValue]*(slot[@"gain"]?[slot[@"gain"] doubleValue]:1.);
                        pad.left=gain*cos((pan+1)*M_PI/4)*M_SQRT2;pad.right=gain*sin((pan+1)*M_PI/4)*M_SQRT2;
                    }
                }
                bank->pads.push_back(std::move(pad));
            }
            std::shared_ptr<const RCBank> next=std::move(bank);
            {std::lock_guard guard(shared->bankLock);if(cancel())return;shared->bank.swap(next);}
            next.reset();
            @synchronized(self){if(!cancel()){
                shared->ready=rev;
                self->_message=missing.count?[NSString stringWithFormat:@"Missing %lu source(s) · %@",(unsigned long)missing.count,[missing.firstObject lastPathComponent]]:(self->_auditionState?@"Auditioning in groove":@"Ready");
            }}
            if(needAnalysis&&!cancel()){
                try{
                    installAnalysis(ctx,&sources,cancel);
                    __block NSDictionary *scores=nil;
                    ctx[@"materialsDone"]=^(NSDictionary *p){scores=p;};
                    ctx[@"padsFailed"]=^(JSValue *e){};
                    [ctx[@"analyseMaterials"] callWithArguments:@[items]];check(ctx);
                    @synchronized(self){if(scores&&!cancel()){self->_profileItems=items;self->_profiles=scores;}}
                }catch(const std::exception&){/* The rhythm generator can work before a source is profiled. */}
            }
        }catch(const std::exception& e){@synchronized(self){if(!cancel())self->_message=msg(e);}}
    }});
}
- (void)status:(RCStatus *)out {
    @synchronized(self){
        *out={};out->revision=_shared->requested;out->readyRevision=_shared->ready;
        out->step=_shared->step;out->pass=_shared->pass;out->playing=_shared->sounding;
        out->hostPlaying=_shared->hostPlaying;
        const double hostTempo=_shared->hostTempo.load();
        out->bpm=_shared->follow&&hostTempo>=30&&hostTempo<=300?hostTempo:[_phrase[@"tempo"] doubleValue];
        strlcpy(out->detail,(_message?:@"").UTF8String,sizeof(out->detail));
    }
}
- (void)endAudition {
    _auditionState=nil;
    if(_auditionStarted)_shared->preview=false;
    _auditionStarted=false;
}
- (BOOL)command:(NSDictionary *)c {
    @synchronized(self){
        NSString *action=c[@"action"];
        try {
            if([action isEqual:@"audition"]||[action isEqual:@"tryEdit"]){
                NSDictionary *edit=[action isEqual:@"audition"]?@{@"action":@"pool",@"items":c[@"items"],@"lane":c[@"lane"],@"pick":@"round"}:c[@"edit"];
                if(![edit isKindOfClass:NSDictionary.class])return NO;
                auto candidate=[_model[@"edit"] callWithArguments:@[_phrase,edit,_profiles?:@{}]];check(_model);
                _auditionState=candidate.toDictionary;
                if(!_shared->hostPlaying&&!_shared->preview){_auditionStarted=true;_shared->preview=true;}
                [self schedule];return YES;
            }
            if([action isEqual:@"keepPreview"]){
                if(!_auditionState)return NO;
                NSDictionary *next=_auditionState;
                [_history addObject:_phrase];if(_history.count>32)[_history removeObjectAtIndex:0];
                [self endAudition];_phrase=next;[self schedule];return YES;
            }
            if([action isEqual:@"endAudition"]){
                if(_auditionState){[self endAudition];[self schedule];}
                return YES;
            }
            if([action isEqual:@"play"]){_shared->preview=!_shared->preview.load();return YES;}
            if([action isEqual:@"stop"]){_shared->preview=false;return YES;}
            if([action isEqual:@"prepareExport"]){std::lock_guard lock(_shared->bankLock);_exportBank=_shared->bank;_exportPass=_shared->pass;return !!_exportBank;}
            if([action isEqual:@"cancelExport"]){_exportBank.reset();return YES;}
            if([action isEqual:@"export"]){return [self export:c];}
            if([action isEqual:@"resample"]||[action isEqual:@"resampleMix"])return [self resample:c];
            if([action isEqual:@"catch"]){
                {std::lock_guard lock(_shared->bankLock);_exportBank=_shared->bank;_exportPass=_shared->pass;}
                if(!_exportBank)return NO;
                NSString *folder=[NSHomeDirectory() stringByAppendingPathComponent:@"Music/Recast/Takes"];
                NSError *err=nil;
                if(![NSFileManager.defaultManager createDirectoryAtPath:folder withIntermediateDirectories:YES attributes:nil error:&err]){_message=err.localizedDescription;_exportBank.reset();return NO;}
                NSString *id=[NSUUID.UUID.UUIDString substringToIndex:8],*title=safeName(_exportBank->phrase[@"title"]?:@"Recast");
                NSString *name=[NSString stringWithFormat:@"%@ - Pass %d - %@",title,_exportPass+1,id];
                return [self export:@{@"path":[folder stringByAppendingPathComponent:name]}];
            }
            [self endAudition];
            if([action isEqual:@"undo"]){
                if(!_history.count)return YES;
                _phrase=_history.lastObject;[_history removeLastObject];[self schedule];return YES;
            }
            NSDictionary *next;
            if([action isEqual:@"clock"]){NSMutableDictionary *s=[_phrase mutableCopy];s[@"followLive"]=@(![_phrase[@"followLive"] boolValue]);next=s;}
            else if([action isEqual:@"open"]){
                NSData *data=[NSData dataWithContentsOfFile:c[@"path"] options:NSDataReadingMappedIfSafe error:nil];
                if(!data||data.length>32*1024*1024)throw std::runtime_error("Could not read phrase");
                id json=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
                if(![json isKindOfClass:NSDictionary.class])throw std::runtime_error("Choose a Recast phrase JSON file");
                auto v=[_model[@"importPhrase"] callWithArguments:@[json,kit()]];check(_model);
                NSMutableDictionary *loaded=[v.toDictionary mutableCopy];
                if(![loaded[@"title"] length])loaded[@"title"]=[[c[@"path"] lastPathComponent] stringByDeletingPathExtension];
                next=loaded;
            }else{
                auto v=[_model[@"edit"] callWithArguments:@[_phrase,c,_profiles?:@{}]];check(_model);next=v.toDictionary;
            }
            if(!next)return NO;
            [_history addObject:_phrase];if(_history.count>32)[_history removeObjectAtIndex:0];
            _phrase=next;[self schedule];return YES;
        }catch(const std::exception& e){_message=msg(e);return NO;}
    }
}
- (BOOL)resample:(NSDictionary*)c {
    std::shared_ptr<const RCBank> bank;int pass;
    {std::lock_guard lock(_shared->bankLock);bank=_shared->bank;pass=_shared->pass;}
    NSInteger lane=[c[@"lane"] integerValue],a=[c[@"start"] integerValue],z=[c[@"end"] integerValue];
    if(!bank||bank->revision!=_shared->requested||_auditionState){_message=@"Wait for the working phrase to be ready.";return NO;}
    NSDictionary *original=_phrase;NSArray *lanes=original[@"lanes"];NSInteger steps=bank->bars*16;
    if(lane<0||lane>=(NSInteger)lanes.count||lanes.count>=24||a<0||z<=a||z>steps){_message=@"Select a passage and leave room for a new lane.";return NO;}
    BOOL mix=[c[@"action"] isEqual:@"resampleMix"];
    _message=@"Resampling selected passage…";
    dispatch_async(_work,^{@autoreleasepool{
        try{
            NSInteger start=llround((double)bank->frames*a/steps),end=llround((double)bank->frames*z/steps);
            NSMutableData *wav=[waveHeader((uint32_t)((end-start)*4)) mutableCopy];
            if(mix)[wav appendBytes:bank->mix.data()+2*(pass*bank->frames+start) length:(end-start)*4];
            else{
                __block NSInteger offset=0;Sources sources;
                NSArray *missing=mixPhrase(bank->phrase,@[@(pass)],YES,^BOOL{return self->_shared->closing.load();},^(int index,NSData *block){
                    if(index!=lane)return;NSInteger n=block.length/4,lo=MAX(start,offset),hi=MIN(end,offset+n);
                    if(hi>lo)[wav appendBytes:(const uint8_t*)block.bytes+(lo-offset)*4 length:(hi-lo)*4];offset+=n;
                },sources,runtime());
                if(!missing||missing.count||wav.length!=(end-start)*4+44)throw std::runtime_error("Could not render passage. Check the source files.");
            }
            @synchronized(self){
                if(self->_shared->closing)return;
                if(self->_phrase!=original){self->_message=@"Phrase changed during resampling. Select the passage again.";return;}
                NSString *folder=[NSHomeDirectory() stringByAppendingPathComponent:@"Music/Recast/Resamples"];
                NSString *name=[NSString stringWithFormat:@"%@ · steps %ld–%ld",mix?@"Mix":lanes[lane][@"name"],a+1,z];
                NSString *path=[folder stringByAppendingPathComponent:[[safeName(name) stringByAppendingFormat:@"-%@.wav",[NSUUID.UUID.UUIDString substringToIndex:8]] copy]];
                NSError *err=nil;if(![NSFileManager.defaultManager createDirectoryAtPath:folder withIntermediateDirectories:YES attributes:nil error:&err]||![wav writeToFile:path options:NSDataWritingAtomic error:&err])throw std::runtime_error(err.localizedDescription.UTF8String);
                [self command:@{@"action":@"addLane",@"value":path,@"name":name}];
            }
        }catch(const std::exception &e){@synchronized(self){self->_message=msg(e);}}
    }});return YES;
}
- (BOOL)export:(NSDictionary *)c {
    NSURL *dest=[NSURL fileURLWithPath:c[@"path"] isDirectory:YES];
    if(!dest||[[NSFileManager defaultManager] fileExistsAtPath:dest.path]){_message=@"Choose a new folder name for the take";return NO;}
    std::shared_ptr<const RCBank> bank;
    {std::lock_guard lock(_shared->bankLock);bank=_shared->bank;}
    if(!bank){_message=@"Wait for a playable phrase";return NO;}
    int pass=_shared->pass.load();
    if(_exportBank){bank=std::move(_exportBank);pass=_exportPass;}
    NSDictionary *s=bank->phrase;
    _message=[NSString stringWithFormat:@"Writing pass %d…",pass+1];
    dispatch_async(_work,^{@autoreleasepool{
        NSFileManager *fm=[NSFileManager defaultManager];NSError *err=nil;
        NSURL *tmp=[dest.URLByDeletingLastPathComponent URLByAppendingPathComponent:[@".Recast-" stringByAppendingString:NSUUID.UUID.UUIDString]];
        NSMutableArray<NSFileHandle*> *handles=[NSMutableArray array];
        try{
            if(![fm createDirectoryAtURL:tmp withIntermediateDirectories:NO attributes:nil error:&err])throw std::runtime_error(err.localizedDescription.UTF8String);
            auto ctx=runtime();Sources sources;
            NSMutableArray *names=[NSMutableArray arrayWithObject:@"Loop.wav"];int k=1;
            for(NSDictionary *l in s[@"lanes"])[names addObject:[NSString stringWithFormat:@"%02d %@.wav",k++,safeName(l[@"name"])]];
            for(NSString *name in names){
                NSURL *u=[tmp URLByAppendingPathComponent:name];if(![fm createFileAtPath:u.path contents:nil attributes:nil])throw std::runtime_error("Cannot create output");
                NSFileHandle *f=[NSFileHandle fileHandleForWritingToURL:u error:&err];if(!f)throw std::runtime_error("Cannot open output");
                [handles addObject:f];checkedWrite(f,waveHeader(bank->frames*4));
            }
            // Use the frozen mix that was actually playing. Resolve its stems from the same snapshot.
            size_t start=(size_t)pass*bank->frames*2;
            checkedWrite(handles[0],[NSData dataWithBytes:&bank->mix[start] length:bank->frames*4]);
            auto missing=mixPhrase(s,@[@(pass)],YES,^BOOL{return self->_shared->closing.load();},^(int i,NSData *b){if(i>=0)checkedWrite(handles[i+1],b);},sources,ctx);
            if(!missing)throw std::runtime_error("Export canceled");
            if(missing.count)throw std::runtime_error("A source is missing. Reassign it before exporting stems.");
            for(NSFileHandle *f in handles){if(![f closeAndReturnError:&err])throw std::runtime_error("Could not finish audio files");}
            [handles removeAllObjects];
            auto midi=[ctx[@"midi"] callWithArguments:@[s,@(pass)]];check(ctx);
            if(![bytes(midi) writeToURL:[tmp URLByAppendingPathComponent:@"Phrase.mid"] options:0 error:&err]||
               ![[NSJSONSerialization dataWithJSONObject:s options:NSJSONWritingPrettyPrinted error:&err] writeToURL:[tmp URLByAppendingPathComponent:@"Phrase.json"] options:0 error:&err]||
               ![fm moveItemAtURL:tmp toURL:dest error:&err])throw std::runtime_error(err.localizedDescription.UTF8String ?: "Export failed");
            RCRememberTake(dest.path);
            @synchronized(self){self->_message=[@"Saved take · " stringByAppendingString:dest.lastPathComponent];}
        }catch(const std::exception& e){
            for(NSFileHandle *f in handles)[f closeAndReturnError:nil];
            [fm removeItemAtURL:tmp error:nil];@synchronized(self){self->_message=msg(e);}
        }
    }});
    return YES;
}
@end

