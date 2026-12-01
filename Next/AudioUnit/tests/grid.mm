#import "../src/Engine.h"
#import "../src/Library.h"
#import <AudioUnit/AUCocoaUIView.h>
#include <cstdio>
static void require(bool test,const char *s){if(!test){fprintf(stderr,"FAIL %s\n",s);exit(1);}}
static NSDictionary *state(AudioUnit unit){
    CFPropertyListRef value=nullptr;UInt32 n=sizeof value;
    require(!AudioUnitGetProperty(unit,kAudioUnitProperty_ClassInfo,0,0,&value,&n),"class info");
    NSDictionary *d=CFBridgingRelease(value);return [NSJSONSerialization JSONObjectWithData:d[@"RecastPhraseJSON"] options:0 error:nil];
}
static NSView *find(NSView *v,BOOL (^matches)(NSView*)){
    if(matches(v))return v;for(NSView *c in v.subviews){NSView *found=find(c,matches);if(found)return found;}return nil;
}
@interface NSView (RCTestTakes)
- (NSMenu*)savedTakesMenu;
@end
int main(int argc,char **argv){@autoreleasepool{
    [NSApplication sharedApplication];
    AudioComponentDescription desc={'aumu','Rcst','ScRg',0,0};auto comp=AudioComponentFindNext(nullptr,&desc);AudioUnit unit=nullptr;
    require(comp&&!AudioComponentInstanceNew(comp,&unit),"instantiate");require(!AudioUnitInitialize(unit),"initialize");
    AudioUnitCocoaViewInfo ui{};UInt32 n=sizeof ui;require(!AudioUnitGetProperty(unit,kAudioUnitProperty_CocoaUI,0,0,&ui,&n),"view information");
    NSBundle *bundle=[NSBundle bundleWithURL:(__bridge NSURL*)ui.mCocoaAUViewBundleLocation];require([bundle load],"editor bundle");
    id<AUCocoaUIBase> factory=[[NSClassFromString((__bridge NSString*)ui.mCocoaAUViewClass[0]) alloc] init];NSView *v=[factory uiViewForAudioUnit:unit withSize:NSZeroSize];
    CFRelease(ui.mCocoaAUViewBundleLocation);CFRelease(ui.mCocoaAUViewClass[0]);
    NSWindow *window=[[NSWindow alloc] initWithContentRect:v.bounds styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];window.contentView=v;
    NSPopUpButton *tool=(id)find(v,^BOOL(NSView *c){return [c isKindOfClass:NSPopUpButton.class]&&[(NSPopUpButton*)c itemWithTitle:@"Draw interruption"]!=nil;});
    require(tool!=nil,"interruption tool");[tool selectItemWithTitle:@"Draw interruption"];[tool sendAction:tool.action to:tool.target];
    NSView *grid=find(v,^BOOL(NSView *c){return [NSStringFromClass(c.class) isEqual:@"RCGrid"];});require(grid!=nil,"grid");
    NSInteger count=[state(unit)[@"interruptions"] count];
    auto event=[&](NSEventType type,int col){CGFloat width=(grid.bounds.size.width-130.)/16;
        NSPoint p=[grid convertPoint:NSMakePoint(130+(col+.5)*width,21+2*29+12) toView:nil];
        return [NSEvent mouseEventWithType:type location:p modifierFlags:0 timestamp:0 windowNumber:window.windowNumber context:nil eventNumber:1 clickCount:1 pressure:1];};
    [grid mouseDown:event(NSEventTypeLeftMouseDown,3)];
    [grid mouseDragged:event(NSEventTypeLeftMouseDragged,6)];
    [grid mouseUp:event(NSEventTypeLeftMouseUp,6)];
    NSArray *r=state(unit)[@"interruptions"];require(r.count==count+1,"drag creates one interruption");
    NSDictionary *last=r.lastObject;require([last[@"start"] intValue]==3&&[last[@"end"] intValue]==7&&[last[@"lane"] intValue]==2,"correct range on hat lane");
    [tool selectItemWithTitle:@"Toggle steps"];[tool sendAction:tool.action to:tool.target];NSArray *cells=grid.accessibilityChildren;require(cells.count==96,"six accessible rows of sixteen");
    NSInteger hits=[state(unit)[@"hits"] count];require([cells[4] accessibilityPerformPress],"step accessible");
    require((NSInteger)[state(unit)[@"hits"] count]!=hits,"step toggle changes the working phrase");
    NSDictionary *testLane=[state(unit)[@"lanes"][0] mutableCopy];
    testLane=[@{@"name":@"Trim test",@"sounds":testLane[@"sounds"],@"palette":@"Starter kit"} copy];
    __block NSDictionary *assigned;
    RCLibrary *library=[[NSClassFromString(@"RCLibrary") alloc] initWithLane:testLane tempo:84 send:^(NSString *action,NSDictionary *extra){if([action isEqual:@"pool"])assigned=extra;}];
    NSView *browser=library.view;NSWindow *browserWindow=[[NSWindow alloc] initWithContentRect:browser.bounds styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];browserWindow.contentView=browser;
    NSView *wave=find(browser,^BOOL(NSView *c){return [NSStringFromClass(c.class) isEqual:@"RCTrimWave"];});
    for(int i=0;i<200&&![[wave valueForKey:@"peaks"] count];i++)[NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.02]];
    require([[wave valueForKey:@"peaks"] count]==480,"library displays waveform");
    auto waveEvent=[&](NSEventType type,double fraction){NSPoint p=[wave convertPoint:NSMakePoint(NSWidth(wave.bounds)*fraction,14) toView:nil];return [NSEvent mouseEventWithType:type location:p modifierFlags:0 timestamp:0 windowNumber:browserWindow.windowNumber context:nil eventNumber:1 clickCount:1 pressure:1];};
    [wave mouseDown:waveEvent(NSEventTypeLeftMouseDown,.25)];[wave mouseDragged:waveEvent(NSEventTypeLeftMouseDragged,.75)];
    NSButton *assign=(id)find(browser,^BOOL(NSView *c){return [c isKindOfClass:NSButton.class]&&[[(NSButton*)c title] isEqual:@"Assign file"];});
    [assign sendAction:assign.action to:assign.target];
    NSDictionary *cut=assigned[@"items"][0][@"cut"];require([cut[@"start"] doubleValue]>0&&fabs([cut[@"end"] doubleValue]/[cut[@"start"] doubleValue]-3)<.001,"dragged waveform boundaries applied to lane slot");
    browserWindow.contentView=nil;
    if(argc==2){
        NSString *dir=@(argv[1]);NSMenuItem *take=[[v savedTakesMenu] itemWithTitle:dir.lastPathComponent];
        require(take.submenu.numberOfItems>=4,"export appears in take manager with actions");
        NSMenuItem *open=[take.submenu itemWithTitle:@"Open editable phrase"];[NSApp sendAction:open.action to:open.target from:open];
        NSDictionary *file=[NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:[dir stringByAppendingPathComponent:@"Phrase.json"]] options:0 error:nil];
        require([state(unit)[@"hits"] isEqual:file[@"hits"]],"open take restores saved hits");
    }
    window.contentView=nil;v=nil;factory=nil;AudioUnitUninitialize(unit);AudioComponentInstanceDispose(unit);
    puts("Cocoa editor drag is committed on the correct lane and range. Accessible step toggles passed.");return 0;
}}

