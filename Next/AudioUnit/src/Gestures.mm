#import "Gestures.h"

@interface RCHoldButton : NSButton
@property(copy) void (^begin)(void);
@property(copy) void (^end)(void);
@end
@implementation RCHoldButton
- (void)mouseDown:(NSEvent*)e {
    if(self.begin)self.begin();
    @try{[super mouseDown:e];}@finally{if(self.end)self.end();}
}
@end
@implementation RCGestures {
    NSDictionary *_hit;void (^_send)(NSString*,NSDictionary*);
    NSPopover *_popup;
    NSPopUpButton *_op[4],*_every;
    NSTextField *_length[4],*_chance[4];
}
- (instancetype)initWithHit:(NSDictionary*)hit send:(void (^)(NSString*,NSDictionary*))send{
    if((self=[super initWithNibName:nil bundle:nil])){_hit=hit;_send=[send copy];}return self;
}
- (void)loadView{
    NSView *v=[[NSView alloc] initWithFrame:NSMakeRect(0,0,390,244)];self.view=v;
    NSArray *labels=@[@"Gesture order",@"Length (steps)",@"Chance (%)"];
    for(int i=0;i<3;i++){NSTextField *title=[NSTextField labelWithString:labels[i]];title.frame=NSMakeRect(12+i*132,215,130,19);[v addSubview:title];}
    NSMutableArray *ops=[(_hit[@"ops"]?:@[]) mutableCopy];
    if(!_hit[@"ops"]){
        if(_hit[@"gesture"]&&![_hit[@"gesture"] isEqual:@"Straight"])[ops addObject:@{@"type":_hit[@"gesture"]}];
        if(_hit[@"then"])[ops addObject:@{@"type":_hit[@"then"]}];
    }
    for(int i=0;i<4;i++){
        int y=179-i*30;NSDictionary *op=i<ops.count?ops[i]:@{};
        _op[i]=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(12,y,125,26)];
        [_op[i] addItemsWithTitles:@[@"—",@"Double",@"Triplet",@"Rush",@"Stumble",@"Reverse",@"Choke",@"Drop",@"Substitute"]];
        [_op[i] selectItemWithTitle:op[@"type"]?:@"—"];[v addSubview:_op[i]];
        _length[i]=[[NSTextField alloc] initWithFrame:NSMakeRect(147,y+2,86,22)];
        _length[i].placeholderString=@"Auto";if(op[@"length"])_length[i].doubleValue=[op[@"length"] doubleValue];[v addSubview:_length[i]];
        _chance[i]=[[NSTextField alloc] initWithFrame:NSMakeRect(273,y+2,84,22)];_chance[i].doubleValue=op[@"chance"]?100*[op[@"chance"] doubleValue]:100;[v addSubview:_chance[i]];
    }
    _every=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(12,51,164,26)];[_every addItemsWithTitles:@[@"Every pass",@"Every second pass",@"Every fourth pass"]];[_every selectItemAtIndex:[_hit[@"every"] intValue]==4?2:[_hit[@"every"] intValue]==2?1:0];[v addSubview:_every];
    __weak RCGestures *weak=self;RCHoldButton *hold=[RCHoldButton new];hold.bezelStyle=NSBezelStyleRounded;hold.title=@"Hold to hear";hold.frame=NSMakeRect(12,13,126,30);
    hold.begin=^{[weak preview:nil];};hold.end=^{[weak original:nil];};[v addSubview:hold];
    NSButton *listen=[NSButton buttonWithTitle:@"Audition" target:self action:@selector(preview:)];listen.frame=NSMakeRect(140,13,100,30);[v addSubview:listen];
    NSButton *keep=[NSButton buttonWithTitle:@"Apply gesture" target:self action:@selector(apply:)];keep.frame=NSMakeRect(244,13,134,30);[v addSubview:keep];
}
- (NSDictionary*)settings{
    NSMutableArray *ops=[NSMutableArray array];BOOL subdivision=NO;
    for(int i=0;i<4;i++){
        NSString *op=_op[i].titleOfSelectedItem;if([op isEqual:@"—"])continue;
        if([@[@"Double",@"Triplet",@"Rush",@"Stumble"] containsObject:op]){
            if(subdivision){NSBeep();_op[i].toolTip=@"Use one subdivision per chain";return nil;}subdivision=YES;
        }
        NSMutableDictionary *v=[@{@"type":op,@"chance":@(MIN(1.,MAX(0.,_chance[i].doubleValue/100.)))} mutableCopy];
        if(_length[i].stringValue.length)v[@"length"]=@(MIN(16.,MAX(.01,_length[i].doubleValue)));
        [ops addObject:v];
    }
    return @{@"action":@"editHit",@"step":@((int)floor([_hit[@"step"] doubleValue])),@"lane":_hit[@"lane"],@"ops":ops,@"every":@[@1,@2,@4][_every.indexOfSelectedItem]};
}
- (void)preview:(id)b{NSDictionary *s=[self settings];if(s)_send(@"tryEdit",@{@"edit":s});}
- (void)original:(id)b{_send(@"endAudition",@{});}
- (void)apply:(id)b{NSDictionary *s=[self settings];if(s){_send(@"editHit",s);[self close];}}
- (void)showAt:(NSView*)anchor{_popup=[NSPopover new];_popup.behavior=NSPopoverBehaviorTransient;_popup.delegate=self;_popup.contentViewController=self;[_popup showRelativeToRect:anchor.bounds ofView:anchor preferredEdge:NSRectEdgeMinY];}
- (void)close{[_popup close];}
- (void)popoverDidClose:(NSNotification*)n{[self original:nil];_popup.contentViewController=nil;_popup=nil;}
@end
