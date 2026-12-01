#import "Engine.h"
#import "Library.h"
#import "Gestures.h"
#import <AudioUnit/AUCocoaUIView.h>

static NSColor *color(unsigned rgb) {
    return [NSColor colorWithSRGBRed:((rgb>>16)&255)/255. green:((rgb>>8)&255)/255. blue:(rgb&255)/255. alpha:1];
}
static NSColor *ink(){return color(0xe6ece7);}
static NSColor *laneColor(NSInteger i){const unsigned c[]={0xe6b267,0xe98876,0x8cccb7,0xb7a0cd,0x8abdcf,0xcac686};return color(c[i%6]);}
static void text(NSString *s,NSRect r,CGFloat size,NSColor *t,BOOL bold) {
    NSMutableParagraphStyle *p=[NSMutableParagraphStyle new];p.lineBreakMode=NSLineBreakByTruncatingTail;
    [s drawInRect:r withAttributes:@{NSFontAttributeName:[NSFont systemFontOfSize:size weight:bold?NSFontWeightSemibold:NSFontWeightRegular],NSForegroundColorAttributeName:t,NSParagraphStyleAttributeName:p}];
}
@class RCPanel;
@interface RCStepElement : NSAccessibilityElement
@property(copy) BOOL (^press)(void);
@end
@implementation RCStepElement
- (BOOL)accessibilityPerformPress{return self.press?self.press():NO;}
@end
@interface RCGrid : NSView
@property(weak) RCPanel *panel;
@end
@interface RCPanel : NSView
@property NSDictionary *phrase;
@property NSInteger lane,bar,selectedStep,rangeStart,rangeEnd;
@property NSInteger gridMode;
@property(copy) NSString *shape;
- (void)finishRange:(NSEvent*)event;
@property RCStatus status;
- (void)selectLane:(NSInteger)lane;
- (void)send:(NSString*)action extras:(NSDictionary*)params;
- (void)gestureAt:(NSInteger)step event:(NSEvent*)event;
@end
@implementation RCGrid {
    NSArray *_stepElements;
    __weak NSDictionary *_accessiblePhrase;
    NSInteger _accessibleBar;
}
- (BOOL)isAccessibilityElement{return YES;}
- (NSString*)accessibilityRole{return NSAccessibilityGroupRole;}
- (NSString*)accessibilityLabel{return @"Phrase grid";}
- (NSArray*)accessibilityChildren{
    RCPanel *p=self.panel;if(!p.phrase||!self.window)return @[];
    if(_accessiblePhrase==p.phrase&&_accessibleBar==p.bar&&_stepElements)return _stepElements;
    NSMutableArray *items=[NSMutableArray array];NSArray *lanes=p.phrase[@"lanes"];
    NSMutableIndexSet *filled=[NSMutableIndexSet indexSet];for(NSDictionary *h in p.phrase[@"hits"]){
        NSInteger step=floor([h[@"step"] doubleValue])-16*p.bar;
        if(step>=0&&step<16)[filled addIndex:16*[h[@"lane"] unsignedIntegerValue]+step];
    }
    CGFloat w=(self.bounds.size.width-130)/16;__weak RCGrid *weak=self;
    for(NSInteger lane=0;lane<(NSInteger)lanes.count;lane++)for(NSInteger col=0;col<16;col++){
        BOOL hit=[filled containsIndex:lane*16+col];NSInteger step=16*p.bar+col;
        NSString *label=[NSString stringWithFormat:@"%@, bar %ld, step %ld, %@",lanes[lane][@"name"],p.bar+1,col+1,hit?@"hit":@"empty"];
        NSRect tile=NSMakeRect(130+col*w,21+lane*29,w-2,27);NSRect screen=[self.window convertRectToScreen:[self convertRect:tile toView:nil]];
        RCStepElement *e=[RCStepElement accessibilityElementWithRole:NSAccessibilityButtonRole frame:screen label:label parent:self];
        e.press=^BOOL{RCPanel *v=weak.panel;if(!v)return NO;
            [v selectLane:lane];
            if(v.gridMode){v.selectedStep=v.rangeStart=step;v.rangeEnd=step+1;[v finishRange:nil];}
            else [v send:@"toggle" extras:@{@"step":@(step)}];
            weak.needsDisplay=YES;return YES;};
        [items addObject:e];
    }
    _stepElements=items;_accessiblePhrase=p.phrase;_accessibleBar=p.bar;return items;
}
- (BOOL)isFlipped{return YES;}
- (void)drawRect:(NSRect)dirty {
    RCPanel *p=self.panel;NSDictionary *s=p.phrase;
    NSArray *lanes=s[@"lanes"];NSArray *hits=s[@"hits"];CGFloat w=(self.bounds.size.width-130)/16;
    [color(0x162329) setFill];NSRectFill(self.bounds);
    for(NSInteger col=0;col<16;col++){
        NSString *tick=col%4==0?[NSString stringWithFormat:@"%ld",1+col/4]:@[@"",@"e",@"&",@"a"][col%4];
        text(tick,NSMakeRect(134+col*w,1,w,18),10,color(0x9aabae),col%4==0);
    }
    for(NSInteger r=0;r<(NSInteger)lanes.count;r++) {
        NSDictionary *l=lanes[r];CGFloat y=21+r*29;
        if(r==p.lane){[color(0x324448) setFill];NSRectFill(NSMakeRect(0,y,127,27));}
        text(l[@"name"],NSMakeRect(7,y+1,118,15),12,laneColor(r),YES);
        text([[l[@"sounds"] firstObject] lastPathComponent]?:@"Assign a sound",NSMakeRect(7,y+14,118,13),9,color(0xa1adad),NO);
        for(NSInteger col=0;col<16;col++){
            NSRect tile=NSMakeRect(130+col*w,y,w-2,27);
            [color(col%4==0?0x34454b:0x26353b) setFill];NSRectFill(tile);
            if(p.status.playing&&p.status.step==p.bar*16+col){[color(0xc0d5d1) setFill];NSRectFill(NSMakeRect(tile.origin.x,y,2,27));}
        }
    }
    if(p.rangeEnd>p.rangeStart){
        int a=(int)MAX(0,p.rangeStart-p.bar*16),z=(int)MIN(16,p.rangeEnd-p.bar*16);
        if(z>a){[[color(0x91bccc) colorWithAlphaComponent:.35] setFill];NSRectFill(NSMakeRect(130+a*w,21+p.lane*29,(z-a)*w-2,27));}
    }
    for(NSDictionary *h in hits){
        NSInteger step=(NSInteger)floor([h[@"step"] doubleValue]),r=[h[@"lane"] integerValue],col=step-p.bar*16;
        if(col<0||col>=16||r<0||r>=(NSInteger)lanes.count)continue;
        CGFloat x=134+col*w,y=22+r*29,height=5+15*[h[@"velocity"] doubleValue]/127;
        NSString *gesture=h[@"gesture"];int pieces=[gesture isEqual:@"Double"]?2:[gesture isEqual:@"Triplet"]?3:[gesture isEqual:@"Rush"]?4:1;
        CGFloat width=(w-8)/pieces;
        [laneColor(r) setFill];
        for(int j=0;j<pieces;j++) {
            NSBezierPath *shape=[NSBezierPath bezierPath];CGFloat left=x+j*width;
            [shape moveToPoint:NSMakePoint(left,y+23)];[shape lineToPoint:NSMakePoint(left,y+23-height)];
            [shape curveToPoint:NSMakePoint(left+width-2,y+22) controlPoint1:NSMakePoint(left+width*.5,y+23-height) controlPoint2:NSMakePoint(left+width*.5,y+22)];
            [shape closePath];[shape fill];
        }
    }
    for(NSDictionary *region in s[@"interruptions"]){
        CGFloat a=[region[@"start"] doubleValue]-p.bar*16,z=[region[@"end"] doubleValue]-p.bar*16;
        if(a>=16||z<=0||z<=a)continue;
        CGFloat x=130+a*w,length=(z-a)*w,depth=[region[@"depth"] doubleValue];
        for(NSInteger r=0;r<(NSInteger)lanes.count;r++){
            if(region[@"lane"]!=NSNull.null&&[region[@"lane"] integerValue]!=r)continue;
            CGFloat top=23+r*29;
            [NSGraphicsContext saveGraphicsState];NSRectClip(NSMakeRect(130,top,w*16,25));
            [[color(0xf0a568) colorWithAlphaComponent:.12] setFill];NSRectFill(NSMakeRect(x,top,length,23));
            NSBezierPath *path=[NSBezierPath bezierPath];path.lineWidth=1.5;
            NSString *shape=region[@"shape"];
            [path moveToPoint:NSMakePoint(x,top)];
            for(int i=0;i<=48;i++){
                double t=i/48.,v=[shape isEqual:@"Fade in"]?1-t:[shape isEqual:@"Fade out"]?t:[shape isEqual:@"Stutter"]?floor(t*6)<6?((int)floor(t*6)%2):1:1;
                [path lineToPoint:NSMakePoint(x+t*length,top+20*depth*v)];
            }
            [color(0xf0a568) setStroke];[path stroke];[NSGraphicsContext restoreGraphicsState];
        }
    }
}
- (void)mouseDown:(NSEvent*)e {
    NSPoint pt=[self convertPoint:e.locationInWindow fromView:nil];
    NSInteger r=floor((pt.y-21)/29);if(r<0||r>=(NSInteger)[self.panel.phrase[@"lanes"] count])return;
    [self.panel selectLane:r];if(pt.x<130)return;
    NSInteger c=floor((pt.x-130)/((self.bounds.size.width-130)/16));
    if(c<0||c>=16)return;
    NSInteger step=self.panel.bar*16+c;
    if(!self.panel.gridMode){self.panel.rangeStart=self.panel.rangeEnd=0;[self.panel send:@"toggle" extras:@{@"step":@(step)}];}
    else{self.panel.selectedStep=step;self.panel.rangeStart=step;self.panel.rangeEnd=step+1;self.needsDisplay=YES;}
}
- (void)mouseDragged:(NSEvent*)e{
    if(!self.panel.gridMode||self.panel.rangeEnd<=self.panel.rangeStart)return;
    NSPoint pt=[self convertPoint:e.locationInWindow fromView:nil];
    NSInteger col=MAX(0,MIN(15,(NSInteger)floor((pt.x-130)/((self.bounds.size.width-130)/16))));
    NSInteger step=self.panel.bar*16+col,anchor=self.panel.selectedStep;
    self.panel.rangeStart=MIN(anchor,step);self.panel.rangeEnd=MAX(anchor,step)+1;self.needsDisplay=YES;
}
- (void)mouseUp:(NSEvent*)e{
    if(self.panel.gridMode&&self.panel.rangeEnd>self.panel.rangeStart)[self.panel finishRange:e];
}
- (void)rightMouseDown:(NSEvent*)e {
    NSPoint pt=[self convertPoint:e.locationInWindow fromView:nil];
    NSInteger r=floor((pt.y-21)/29),col=floor((pt.x-130)/((self.bounds.size.width-130)/16));
    if(r<0||r>=(NSInteger)[self.panel.phrase[@"lanes"] count]||col<0||col>=16)return;
    [self.panel selectLane:r];[self.panel gestureAt:self.panel.bar*16+col event:e];
}
@end

@implementation RCPanel {
    AudioUnit _unit;
    RCGrid *_grid;
    NSScrollView *_scroll;
    NSPopUpButton *_style,*_length;
    NSButton *_play,*_clock,*_mute,*_solo,*_keep;
    NSTextField *_name,*_statusLine,*_bpm,*_barLabel,*_laneLabel,*_pitch;
    NSMutableDictionary<NSString*,NSSlider*> *_sliders;
    NSTimer *_timer;
    unsigned _displayRevision;
    RCLibrary *_library;
    NSSound *_takeSound;
    RCGestures *_gestures;
    NSButton *_gestureButton;
    NSPopUpButton *_versions;
    unsigned _seeds[3];
    NSInteger _lastComparison;
    NSPopUpButton *_gridTool,*_shapeMenu;
    NSSlider *_depth;
    NSTextField *_velocity,*_gate,*_hitPitch;
    NSButton *_allLanes;
}
- (BOOL)isFlipped{return YES;}
- (NSTextField*)label:(NSString*)s x:(int)x y:(int)y w:(int)w size:(int)size {
    NSTextField *f=[NSTextField labelWithString:s];f.frame=NSMakeRect(x,y,w,size+7);
    f.font=[NSFont systemFontOfSize:size weight:NSFontWeightMedium];f.textColor=ink();[self addSubview:f];return f;
}
- (NSButton*)button:(NSString*)s x:(int)x y:(int)y w:(int)w selector:(SEL)sel {
    NSButton *b=[NSButton buttonWithTitle:s target:self action:sel];b.frame=NSMakeRect(x,y,w,28);
    b.bezelStyle=NSBezelStyleRounded;b.font=[NSFont systemFontOfSize:12];[self addSubview:b];return b;
}
- (NSTextField*)number:(int)x y:(int)y w:(int)w action:(SEL)sel {
    NSTextField *f=[[NSTextField alloc] initWithFrame:NSMakeRect(x,y,w,22)];f.alignment=NSTextAlignmentCenter;
    f.target=self;f.action=sel;[self addSubview:f];return f;
}
- (NSPopUpButton*)popup:(NSArray*)items x:(int)x y:(int)y w:(int)w selector:(SEL)sel {
    NSPopUpButton *b=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(x,y,w,26) pullsDown:NO];
    [b addItemsWithTitles:items];b.target=self;b.action=sel;[self addSubview:b];return b;
}
- (instancetype)initWithUnit:(AudioUnit)unit {
    if((self=[super initWithFrame:NSMakeRect(0,0,796,535)])){
        _unit=unit;self.wantsLayer=YES;self.layer.backgroundColor=color(0x152126).CGColor;
        self.appearance=[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
        NSTextField *logo=[self label:@"RECAST" x:16 y:9 w:145 size:24];logo.textColor=color(0xf0bf78);
        _name=[self label:@"" x:144 y:17 w:242 size:13];
        _name.frame=NSMakeRect(144,17,162,20);
        [self button:@"Takes ▾" x:309 y:9 w:82 selector:@selector(takes:)];
        [self button:@"Open phrase…" x:393 y:9 w:100 selector:@selector(open:)];
        [self button:@"Save as…" x:494 y:9 w:85 selector:@selector(save:)];
        [self button:@"Undo" x:581 y:9 w:60 selector:@selector(undo:)];
        [self button:@"Export take…" x:643 y:9 w:136 selector:@selector(exportTake:)];
        _play=[self button:@"▶ Preview" x:14 y:51 w:90 selector:@selector(play:)];
        _clock=[self button:@"Follow Logic" x:105 y:51 w:105 selector:@selector(clock:)];
        [self label:@"BPM" x:217 y:58 w:31 size:11];_bpm=[self number:250 y:54 w:52 action:@selector(tempo:)];
        _style=[self popup:@[@"Broken funk",@"Half time",@"Two step",@"Motorik",@"Sparse collage",@"Chopped break",@"Tape collage"] x:311 y:52 w:128 selector:@selector(style:)];
        _length=[self popup:@[@"1 bar",@"2 bars",@"4 bars",@"8 bars",@"12 bars",@"16 bars"] x:440 y:52 w:82 selector:@selector(bars:)];
        [self button:@"New phrase" x:529 y:51 w:94 selector:@selector(generate:)];
        [self button:@"Vary" x:624 y:51 w:59 selector:@selector(vary:)];
        [self button:@"Glitch" x:685 y:51 w:94 selector:@selector(damage:)];
        _scroll=[[NSScrollView alloc] initWithFrame:NSMakeRect(15,90,765,205)];_scroll.hasVerticalScroller=YES;_scroll.autohidesScrollers=YES;
        _grid=[[RCGrid alloc] initWithFrame:NSMakeRect(0,0,750,205)];_grid.panel=self;_scroll.documentView=_grid;[self addSubview:_scroll];
        _laneLabel=[self label:@"" x:16 y:310 w:78 size:13];
        [self button:@"Sounds ▾" x:94 y:302 w:76 selector:@selector(library:)];
        [self button:@"Redraw lane" x:171 y:302 w:97 selector:@selector(redraw:)];
        _keep=[self button:@"Hold" x:270 y:302 w:54 selector:@selector(keep:)];
        _mute=[self button:@"Mute" x:326 y:302 w:54 selector:@selector(mute:)];
        _solo=[self button:@"Solo" x:382 y:302 w:54 selector:@selector(solo:)];
        [self label:@"Pitch" x:442 y:310 w:35 size:11];_pitch=[self number:477 y:306 w:48 action:@selector(pitch:)];
        [self button:@"‹" x:602 y:302 w:40 selector:@selector(prev:)];_barLabel=[self label:@"" x:649 y:310 w:80 size:12];
        [self button:@"›" x:742 y:302 w:38 selector:@selector(next:)];
        [self button:@"Catch" x:531 y:302 w:65 selector:@selector(catchPass:)];
        _versions=[self popup:@[@"Compare ▾",@"Working phrase",@"Timing",@"Broken",@"Sparse",@"New alternatives",@"Keep audition"] x:444 y:398 w:185 selector:@selector(compare:)];
        for(unsigned &seed:_seeds)seed=arc4random();
        _gestureButton=[self button:@"Gesture chain…" x:444 y:437 w:185 selector:@selector(gestureChain:)];
        _sliders=[NSMutableDictionary dictionary];
        NSArray *keys=@[@"density",@"swing",@"drift",@"frequency",@"severity"],*labels=@[@"Density",@"Swing",@"Looseness",@"Glitch frequency",@"Glitch depth"];
        for(int i=0;i<5;i++){
            int x=16+i*153;[self label:labels[i] x:x y:350 w:145 size:11];
            NSSlider *v=[NSSlider sliderWithValue:0 minValue:0 maxValue:1 target:self action:@selector(slider:)];v.frame=NSMakeRect(x,367,143,20);
            v.identifier=keys[i];v.continuous=NO;[self addSubview:v];_sliders[keys[i]]=v;
        }
        _gridTool=[self popup:@[@"Toggle steps",@"Select range",@"Draw interruption"] x:14 y:399 w:140 selector:@selector(gridTool:)];
        _shapeMenu=[self popup:@[@"Mute",@"Fade out",@"Fade in",@"Stutter"] x:155 y:399 w:103 selector:@selector(drawShape:)];
        _shape=@"Mute";_depth=[NSSlider sliderWithValue:1 minValue:0 maxValue:1 target:nil action:nil];_depth.frame=NSMakeRect(267,400,86,22);_depth.toolTip=@"Interruption depth";[self addSubview:_depth];
        _allLanes=[NSButton checkboxWithTitle:@"All lanes" target:nil action:nil];_allLanes.frame=NSMakeRect(357,396,86,29);[self addSubview:_allLanes];
        [self button:@"Lane actions ▾" x:636 y:397 w:143 selector:@selector(laneMenu:)];
        [self label:@"Hit velocity" x:16 y:444 w:75 size:11];_velocity=[self number:89 y:440 w:50 action:@selector(editHit:)];
        [self label:@"Gate (steps)" x:155 y:444 w:82 size:11];_gate=[self number:240 y:440 w:55 action:@selector(editHit:)];
        [self label:@"Hit pitch" x:314 y:444 w:61 size:11];_hitPitch=[self number:377 y:440 w:50 action:@selector(editHit:)];
        [self button:@"Range actions ▾" x:636 y:437 w:143 selector:@selector(rangeMenu:)];
        [self gridTool:_gridTool];
        NSTextField *hint=[self label:@"Right-click a hit for gestures. Select a range to edit a hit or redraw part of a lane." x:16 y:477 w:758 size:11];hint.textColor=color(0x9eb9b6);
        _statusLine=[self label:@"" x:16 y:505 w:761 size:12];
        [self refresh];
    }return self;
}
- (void)viewDidMoveToWindow {
    [super viewDidMoveToWindow];[_timer invalidate];_timer=nil;
    if(!self.window){[_library close];[_gestures close];}
    if(self.window){
        __weak RCPanel *weak=self;
        _timer=[NSTimer scheduledTimerWithTimeInterval:.10 repeats:YES block:^(NSTimer *t){if(weak)[weak refresh];else[t invalidate];}];
        [self refresh];
    }
}
- (void)dealloc{[_takeSound stop];[_timer invalidate];}
- (void)refresh {
    RCStatus v{};UInt32 size=sizeof v;
    if(AudioUnitGetProperty(_unit,RCMeters,kAudioUnitScope_Global,0,&v,&size)!=noErr)return;
    if(v.revision!=_displayRevision||!self.phrase){
        CFPropertyListRef plist=nullptr;UInt32 n=sizeof plist;
        if(AudioUnitGetProperty(_unit,kAudioUnitProperty_ClassInfo,kAudioUnitScope_Global,0,&plist,&n)==noErr&&plist){
            NSDictionary *d=CFBridgingRelease(plist);NSData *json=d[@"RecastPhraseJSON"];
            if(json){self.phrase=[NSJSONSerialization JSONObjectWithData:json options:0 error:nil];_displayRevision=v.revision;[self showPhrase];}
        }
    }
    if(v.step!=_status.step||v.playing!=_status.playing)_grid.needsDisplay=YES;
    if(v.playing&&v.step/16!=_status.step/16&&v.step/16<[self.phrase[@"bars"] integerValue]){_bar=v.step/16;[self barText];}
    _status=v;
    _play.enabled=!v.hostPlaying;
    _play.title=v.hostPlaying?@"Logic playing":v.playing?@"■ Stop":@"▶ Preview";
    _play.toolTip=v.hostPlaying?@"Use Logic’s transport to stop playback.":@"Audition the phrase with Logic stopped.";
    if(!_bpm.enabled&&v.bpm>0)_bpm.doubleValue=v.bpm;
    _statusLine.stringValue=[NSString stringWithFormat:@"%@   ·   Pass %d of 4",[NSString stringWithUTF8String:v.detail]?:@"",v.pass+1];
}
- (void)barText{_barLabel.stringValue=[NSString stringWithFormat:@"Bar %ld / %@",_bar+1,self.phrase[@"bars"]?:@1];_grid.needsDisplay=YES;}
- (void)showPhrase {
    NSDictionary *s=self.phrase;if(!s)return;
    _name.stringValue=[s[@"title"] isKindOfClass:NSString.class]?s[@"title"]:@"Untitled phrase";
    [_style selectItemAtIndex:[s[@"style"] integerValue]];[_length selectItemWithTitle:[NSString stringWithFormat:@"%@ %@",s[@"bars"],[s[@"bars"] intValue]==1?@"bar":@"bars"]];
    _bpm.doubleValue=[s[@"tempo"] doubleValue];_bpm.enabled=![s[@"followLive"] boolValue];
    _clock.title=[s[@"followLive"] boolValue]?@"✓ Follow Logic":@"Free clock";
    for(NSString *key in _sliders)_sliders[key].doubleValue=[s[key] doubleValue];
    _lane=MIN(_lane,(NSInteger)[s[@"lanes"] count]-1);_bar=MIN(_bar,[s[@"bars"] integerValue]-1);
    _grid.frameSize=NSMakeSize(_scroll.contentSize.width,MAX(205.,21+[s[@"lanes"] count]*29.));
    [self selectLane:_lane];[self barText];[self syncHit];
}
- (void)selectLane:(NSInteger)i {
    if(self.lane!=i){[_gestures close];[_library close];self.rangeStart=self.rangeEnd=0;}
    self.lane=i;NSDictionary *l=self.phrase[@"lanes"][i];_laneLabel.stringValue=l[@"name"]?:@"Lane";_pitch.doubleValue=[l[@"pitch"] doubleValue];
    _keep.title=[l[@"keep"] boolValue]?@"✓ Hold":@"Hold";_mute.title=[l[@"mute"] boolValue]?@"✓ Mute":@"Mute";_solo.title=[l[@"solo"] boolValue]?@"✓ Solo":@"Solo";_grid.needsDisplay=YES;
}
- (void)send:(NSString*)action extras:(NSDictionary*)extra {
    NSMutableDictionary *c=[@{@"action":action,@"lane":@(_lane)} mutableCopy];[c addEntriesFromDictionary:extra?:@{}];
    NSData *d=[NSJSONSerialization dataWithJSONObject:c options:0 error:nil];
    AudioUnitSetProperty(_unit,RCCommand,kAudioUnitScope_Global,0,d.bytes,(UInt32)d.length);
    [self refresh];
}
- (void)gestureAt:(NSInteger)step event:(NSEvent*)event {
    BOOL exists=NO;for(NSDictionary *h in self.phrase[@"hits"])if([h[@"lane"] integerValue]==_lane&&floor([h[@"step"] doubleValue])==step){exists=YES;break;}
    if(!exists)return;
    _selectedStep=step;NSMenu *m=[NSMenu new];
    for(NSString *v in @[@"Straight",@"Double",@"Triplet",@"Rush",@"Stumble",@"Reverse",@"Choke",@"Drop"]){NSMenuItem *it=[m addItemWithTitle:v action:@selector(chooseGesture:) keyEquivalent:@""];it.target=self;}
    NSMenuItem *edit=[m addItemWithTitle:@"Edit gesture chain…" action:@selector(gestureFromMenu:) keyEquivalent:@""];edit.target=self;
    [NSMenu popUpContextMenu:m withEvent:event forView:_grid];
}
- (void)chooseGesture:(NSMenuItem*)m{[self send:@"stepGesture" extras:@{@"step":@(_selectedStep),@"value":m.title}];}
- (void)prev:(id)b{_bar=MAX(0,_bar-1);[self barText];}
- (void)next:(id)b{_bar=MIN([self.phrase[@"bars"] integerValue]-1,_bar+1);[self barText];}
- (void)slider:(NSSlider*)v{[self send:v.identifier extras:@{@"value":@(v.doubleValue)}];}
- (void)bars:(NSPopUpButton*)b{[self send:@"bars" extras:@{@"value":@(b.titleOfSelectedItem.integerValue)}];}
- (void)style:(NSPopUpButton*)b{[self send:@"style" extras:@{@"value":@(b.indexOfSelectedItem)}];}
- (void)tempo:(NSTextField*)f{[self send:@"tempo" extras:@{@"value":@(f.doubleValue)}];}
- (void)pitch:(NSTextField*)f{[self send:@"pitch" extras:@{@"value":@(f.doubleValue)}];}
- (void)play:(id)b{[self send:@"play" extras:nil];}
- (void)clock:(id)b{[self send:@"clock" extras:nil];}
- (void)generate:(id)b{[self send:@"generate" extras:nil];}
- (void)vary:(id)b{[self send:@"vary" extras:nil];}
- (void)damage:(id)b{[self send:@"damage" extras:nil];}
- (void)undo:(id)b{[self send:@"undo" extras:nil];}
- (void)redraw:(id)b{[self send:@"redraw" extras:nil];}
- (void)mute:(id)b{[self send:@"mute" extras:nil];}
- (void)solo:(id)b{[self send:@"solo" extras:nil];}
- (void)keep:(id)b{[self send:@"keep" extras:nil];}
- (void)gridTool:(NSPopUpButton*)button {
    self.gridMode=button.indexOfSelectedItem;_shapeMenu.hidden=_depth.hidden=_allLanes.hidden=self.gridMode!=2;
    self.rangeStart=self.rangeEnd=0;[self syncHit];_grid.needsDisplay=YES;
}
- (void)drawShape:(NSPopUpButton*)b{self.shape=b.titleOfSelectedItem;}
- (void)syncHit{
    NSDictionary *hit=nil;if(self.gridMode==1&&self.rangeEnd==self.rangeStart+1)
        for(NSDictionary *h in self.phrase[@"hits"])if([h[@"lane"] integerValue]==_lane&&floor([h[@"step"] doubleValue])==self.rangeStart){hit=h;break;}
    _gestureButton.enabled=_velocity.enabled=_gate.enabled=_hitPitch.enabled=hit!=nil;
    _velocity.stringValue=hit?[hit[@"velocity"] stringValue]:@"";_gate.stringValue=hit?[NSString stringWithFormat:@"%.3g",[hit[@"gate"] doubleValue]]:@"";
    _hitPitch.stringValue=hit?[hit[@"pitch"] stringValue]:@"";
}
- (void)editHit:(NSTextField*)f{
    if(!f.enabled)return;
    NSString *k=f==_velocity?@"velocity":f==_gate?@"gate":@"pitch";[self send:@"editHit" extras:@{@"step":@(self.rangeStart),k:@(f.doubleValue)}];
}
- (void)finishRange:(NSEvent*)e {
    [self syncHit];if(self.gridMode!=2)return;
    [self send:@"region" extras:@{@"region":@{@"start":@(self.rangeStart),@"end":@(self.rangeEnd),@"shape":self.shape,@"depth":@(_depth.doubleValue),@"every":@1,@"lane":_allLanes.state?NSNull.null:@(_lane)}}];
    self.rangeStart=self.rangeEnd=0;_grid.needsDisplay=YES;
}
- (void)laneMenu:(NSButton*)button {
    NSMenu *m=[NSMenu new];
    for(NSArray *a in @[@[@"Build around this lane",@"build"],@[@"Assign audio file…",@"sound"],@[@"Add lane…",@"addLane"]]){
        NSMenuItem *it=[m addItemWithTitle:a[0] action:@selector(laneAction:) keyEquivalent:@""];it.target=self;it.representedObject=a[1];
    }
    NSMenuItem *job=[m addItemWithTitle:@"Lane job" action:nil keyEquivalent:@""];job.submenu=[NSMenu new];
    for(NSString *v in @[@"Auto",@"Pulse",@"Backbeat",@"Subdivision",@"Answer",@"Build",@"Leave space",@"Low counter"]){
        NSMenuItem *it=[job.submenu addItemWithTitle:v action:@selector(setJob:) keyEquivalent:@""];it.target=self;
    }
    [m popUpMenuPositioningItem:nil atLocation:NSMakePoint(0,NSHeight(button.bounds)) inView:button];
}
- (void)setJob:(NSMenuItem*)it{[self send:@"job" extras:@{@"value":it.title}];}
- (void)laneAction:(NSMenuItem*)it{
    NSString *action=it.representedObject;
    if([action isEqual:@"sound"]){[self chooseFile:YES];return;}
    if([action isEqual:@"addLane"]){
        NSOpenPanel *p=[NSOpenPanel openPanel];p.allowedFileTypes=@[@"wav",@"aif",@"aiff",@"flac",@"m4a",@"mp3",@"caf"];
        [p beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse a){if(a==NSModalResponseOK){[self send:action extras:@{@"value":p.URL.path,@"name":p.URL.lastPathComponent.stringByDeletingPathExtension}];[self selectLane:[self.phrase[@"lanes"] count]-1];}}];return;
    }
    [self send:action extras:nil];
}
- (void)rangeMenu:(NSButton*)button{
    NSMenu *m=[NSMenu new];BOOL range=self.rangeEnd>self.rangeStart;
    for(NSArray *item in @[@[@"Resample lane passage to new lane",@"resample"],@[@"Resample mix passage to new lane",@"resampleMix"],@[@"Redraw selected steps",@"redrawRange"],@[@"Glitch selected steps",@"damageRange"],@[@"Protect this passage",@"protect"],@[@"Release passage",@"unprotect"],@[@"Erase interruptions in range",@"erase"]]){
        NSMenuItem *it=[m addItemWithTitle:item[0] action:@selector(rangeAction:) keyEquivalent:@""];it.target=range?self:nil;it.representedObject=item[1];it.enabled=range;
    }
    NSMenuItem *answers=[m addItemWithTitle:@"Answer this on…" action:nil keyEquivalent:@""];answers.submenu=[NSMenu new];
    for(NSInteger idx=0;range&&idx<(NSInteger)[self.phrase[@"lanes"] count];idx++){
        if(idx==_lane)continue;NSMenuItem *it=[answers.submenu addItemWithTitle:self.phrase[@"lanes"][idx][@"name"] action:@selector(answer:) keyEquivalent:@""];it.target=self;it.tag=idx;
    }
    [m popUpMenuPositioningItem:nil atLocation:NSMakePoint(0,NSHeight(button.bounds)) inView:button];
}
- (void)answer:(NSMenuItem*)it{[self send:@"answer" extras:@{@"start":@(self.rangeStart),@"end":@(self.rangeEnd),@"to":@(it.tag)}];}
- (void)rangeAction:(NSMenuItem*)it{[self send:it.representedObject extras:@{@"start":@(self.rangeStart),@"end":@(self.rangeEnd)}];}
- (void)library:(NSButton*)b{
    [_library close];NSInteger lane=_lane;__weak RCPanel *weak=self;
    _library=[[RCLibrary alloc] initWithLane:self.phrase[@"lanes"][lane] tempo:_status.bpm send:^(NSString *action,NSDictionary *extra){
        NSMutableDictionary *args=[extra mutableCopy];args[@"lane"]=@(lane);[weak send:action extras:args];
    }];[_library showAt:b];
}
- (void)gestureFromMenu:(id)b{
    NSInteger step=_selectedStep;[_gridTool selectItemAtIndex:1];[self gridTool:_gridTool];self.rangeStart=step;self.rangeEnd=step+1;[self syncHit];[self gestureChain:_gestureButton];
}
- (void)gestureChain:(NSButton*)b{
    NSDictionary *hit=nil;
    for(NSDictionary *h in self.phrase[@"hits"])if([h[@"lane"] integerValue]==_lane&&floor([h[@"step"] doubleValue])==self.rangeStart){hit=h;break;}
    if(!hit)return;[_gestures close];__weak RCPanel *weak=self;
    _gestures=[[RCGestures alloc] initWithHit:hit send:^(NSString *a,NSDictionary *options){[weak send:a extras:options];}];[_gestures showAt:b];
}
- (NSMenu*)savedTakesMenu{
    NSString *folder=[NSHomeDirectory() stringByAppendingPathComponent:@"Music/Recast/Takes"];
    NSMutableOrderedSet *paths=[NSMutableOrderedSet orderedSetWithArray:RCSavedTakePaths()];
    for(NSString *name in [NSFileManager.defaultManager contentsOfDirectoryAtPath:folder error:nil])if(![name hasPrefix:@"."])[paths addObject:[folder stringByAppendingPathComponent:name]];
    NSMenu *menu=[NSMenu new];for(NSString *path in paths){
        if(![NSFileManager.defaultManager fileExistsAtPath:[path stringByAppendingPathComponent:@"Phrase.json"]])continue;
        NSMenuItem *row=[menu addItemWithTitle:path.lastPathComponent action:nil keyEquivalent:@""];row.submenu=[NSMenu new];
        for(NSString *op in @[@"Open editable phrase",@"Preview loop",@"Save a copy…",@"Show files in Finder"]){
            NSMenuItem *it=[row.submenu addItemWithTitle:op action:@selector(takeAction:) keyEquivalent:@""];it.target=self;it.representedObject=path;}
    }
    if(!menu.numberOfItems)[menu addItemWithTitle:@"No saved takes yet" action:nil keyEquivalent:@""];
    NSMenuItem *stop=[menu addItemWithTitle:@"Stop take preview" action:@selector(stopTake:) keyEquivalent:@""];stop.target=self;
    return menu;
}
- (void)takes:(NSButton*)b{
    [[self savedTakesMenu] popUpMenuPositioningItem:nil atLocation:NSMakePoint(0,NSHeight(b.bounds)) inView:b];
}
- (void)stopTake:(id)b{[_takeSound stop];_takeSound=nil;}
- (void)takeAction:(NSMenuItem*)it{
    NSString *path=it.representedObject;[self stopTake:nil];
    if([it.title hasPrefix:@"Open"])[self send:@"open" extras:@{@"path":[path stringByAppendingPathComponent:@"Phrase.json"]}];
    else if([it.title hasPrefix:@"Preview"]){_takeSound=[[NSSound alloc] initWithContentsOfFile:[path stringByAppendingPathComponent:@"Loop.wav"] byReference:YES];[_takeSound play];}
    else if([it.title hasPrefix:@"Save"]){
        NSSavePanel *panel=[NSSavePanel savePanel];panel.nameFieldStringValue=[path.lastPathComponent stringByAppendingString:@" copy"];
        [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
            if(result!=NSModalResponseOK)return;NSURL *dest=panel.URL;
            dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
                NSError *err=nil;NSFileManager *fm=NSFileManager.defaultManager;
                NSURL *tmp=[dest.URLByDeletingLastPathComponent URLByAppendingPathComponent:[@".Recast-" stringByAppendingString:NSUUID.UUID.UUIDString]];
                if([fm copyItemAtURL:[NSURL fileURLWithPath:path] toURL:tmp error:&err]&&[fm moveItemAtURL:tmp toURL:dest error:&err])RCRememberTake(dest.path);
                else{[fm removeItemAtURL:tmp error:nil];dispatch_async(dispatch_get_main_queue(),^{if(self.window)[[NSAlert alertWithError:err] beginSheetModalForWindow:self.window completionHandler:nil];});}
            });
        }];
    }
    else [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[[NSURL fileURLWithPath:path]]];
}
- (void)catchPass:(NSButton*)b{[self send:@"catch" extras:nil];}
- (void)compare:(NSPopUpButton*)b{
    NSInteger i=b.indexOfSelectedItem;
    if(i==5){for(unsigned &seed:_seeds)seed=arc4random();i=_lastComparison>=2?_lastComparison:2;[b selectItemAtIndex:i];}
    if(i>=2&&i<=4){
        _lastComparison=i;
        [self send:@"tryEdit" extras:@{@"edit":@{@"action":@"alternative",@"kind":b.titleOfSelectedItem,@"seed":@(_seeds[i-2])}}];return;
    }
    [self send:i==6?@"keepPreview":@"endAudition" extras:nil];[b selectItemAtIndex:0];
}
- (void)chooseFile:(BOOL)sound {
    NSOpenPanel *p=[NSOpenPanel openPanel];p.canChooseDirectories=NO;
    if(sound)p.allowedFileTypes=@[@"wav",@"aif",@"aiff",@"caf",@"m4a",@"mp3",@"flac"];
    NSInteger target=_lane;
    [p beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse a){
        if(a==NSModalResponseOK)[self send:sound?@"assign":@"open" extras:sound?@{@"value":p.URL.path,@"lane":@(target)}:@{@"path":p.URL.path}];
    }];
}
- (void)sound:(id)b{[self chooseFile:YES];}
- (void)open:(id)b{[self chooseFile:NO];}
- (void)save:(id)b {
    NSSavePanel *p=[NSSavePanel savePanel];p.allowedFileTypes=@[@"json"];p.nameFieldStringValue=[_name.stringValue stringByAppendingPathExtension:@"json"];
    NSDictionary *snapshot=self.phrase;
    [p beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse a){if(a==NSModalResponseOK){NSError *e=nil;NSMutableDictionary *named=[snapshot mutableCopy];named[@"title"]=p.URL.lastPathComponent.stringByDeletingPathExtension;NSData *json=[NSJSONSerialization dataWithJSONObject:named options:NSJSONWritingPrettyPrinted error:&e];if(!json||![json writeToURL:p.URL options:NSDataWritingAtomic error:&e])[[NSAlert alertWithError:e] beginSheetModalForWindow:self.window completionHandler:nil];}}];
}
- (void)exportTake:(id)b {
    [self send:@"prepareExport" extras:nil];
    NSSavePanel *p=[NSSavePanel savePanel];p.nameFieldStringValue=[_name.stringValue stringByAppendingString:@" - Take"];
    [p beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse a){if(a==NSModalResponseOK)[self send:@"export" extras:@{@"path":p.URL.path}];else [self send:@"cancelExport" extras:nil];}];
}
@end
@interface PhosphorRecastViewFactory : NSObject<AUCocoaUIBase> @end
@implementation PhosphorRecastViewFactory
- (unsigned)interfaceVersion{return 0;}
- (NSString*)description{return @"Recast";}
- (NSView*)uiViewForAudioUnit:(AudioUnit)unit withSize:(NSSize)size{return [[RCPanel alloc] initWithUnit:unit];}
@end
Class RCViewFactoryClass(void){return PhosphorRecastViewFactory.class;}

