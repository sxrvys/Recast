#import "Library.h"
#import "Engine.h"
#include <atomic>
#include <memory>

static NSArray *emptyPads(){return @[NSNull.null,NSNull.null,NSNull.null,NSNull.null];}
static NSDictionary *readObject(NSString *path) {
    NSData *d=[NSData dataWithContentsOfFile:path];
    id o=d?[NSJSONSerialization JSONObjectWithData:d options:0 error:nil]:nil;
    return [o isKindOfClass:NSDictionary.class]?o:@{};
}
static NSButton *key(NSView *v,NSString *title,NSRect r,id target,SEL action) {
    NSButton *b=[NSButton buttonWithTitle:title target:target action:action];b.frame=r;b.font=[NSFont systemFontOfSize:11];[v addSubview:b];return b;
}
static BOOL matches(NSString *path,NSString *query) {
    for(NSString *term in [query componentsSeparatedByCharactersInSet:NSCharacterSet.whitespaceCharacterSet])
        if(term.length && ![path localizedCaseInsensitiveContainsString:term])return NO;
    return YES;
}
static BOOL hasRule(NSString *path,NSString *rules) {
    for(NSString *r in [rules componentsSeparatedByCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@",;\n"]]){
        NSString *term=[r stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
        if(term.length && [path localizedCaseInsensitiveContainsString:term])return YES;
    }
    return NO;
}
@interface RCTrimWave : NSView
@property NSArray *peaks;
@property double left,right,lo,hi,anchor;
@property(copy) void (^changed)(void);
@end
@implementation RCTrimWave
- (void)drawRect:(NSRect)dirty {
    [[NSColor colorWithWhite:.13 alpha:1] setFill];NSRectFill(self.bounds);
    if(!_peaks.count||_hi<=_lo)return;
    double w=NSWidth(self.bounds),h=NSHeight(self.bounds);
    [[NSColor colorWithSRGBRed:.30 green:.41 blue:.36 alpha:1] setFill];
    NSRectFill(NSMakeRect((_left-_lo)*w/(_hi-_lo),0,(_right-_left)*w/(_hi-_lo),h));
    [[NSColor colorWithSRGBRed:.94 green:.73 blue:.46 alpha:1] setStroke];NSBezierPath *path=[NSBezierPath bezierPath];int i=0;
    for(NSNumber *n in _peaks){double x=w*i++/_peaks.count,y=MAX(.5,n.doubleValue*h*.48);[path moveToPoint:NSMakePoint(x,h/2-y)];[path lineToPoint:NSMakePoint(x,h/2+y)];}[path stroke];
}
- (double)position:(NSEvent*)e{return _lo+(_hi-_lo)*MIN(1.,MAX(0.,[self convertPoint:e.locationInWindow fromView:nil].x/NSWidth(self.bounds)));}
- (void)mouseDown:(NSEvent*)e{_anchor=[self position:e];}
- (void)mouseDragged:(NSEvent*)e{if(!_peaks.count)return;double b=[self position:e];if(b==_anchor)return;_left=MIN(_anchor,b);_right=MAX(_anchor,b);self.needsDisplay=YES;if(_changed)_changed();}
@end
@implementation RCLibrary {
    NSPopover *_popover;
    RCTrimWave *_wave;double _ms;NSUInteger _waveVersion;NSString *_wavePath;
    NSDictionary *_lane;
    double _tempo;
    void (^_send)(NSString *,NSDictionary *);
    NSMutableDictionary<NSString*,NSMutableDictionary*> *_palettes;
    NSPopUpButton *_palette;
    NSButton *_deal;
    NSSearchField *_search;
    NSTableView *_table;
    NSTextField *_message;
    NSButton *_pads[4],*_pins[4];
    NSMutableArray *_items,*_pinned;
    NSMutableDictionary *_lanePins;
    NSString *_mode,*_selectedFile;
    NSArray<NSString*> *_files,*_rows;
    NSInteger _choice;
    std::shared_ptr<std::atomic_uint> _indexToken,_drawToken;
    dispatch_queue_t _indexQueue,_drawQueue;
}
- (instancetype)initWithLane:(NSDictionary*)lane tempo:(double)tempo send:(void (^)(NSString*,NSDictionary*))send {
    if((self=[super initWithNibName:nil bundle:nil])){
        _lane=lane;_tempo=tempo;_send=[send copy];_mode=@"sounds";_choice=-1;
        _lanePins=[(lane[@"auditionTray"]?:@{}) mutableCopy];
        _pinned=[(_lanePins[_mode]?:emptyPads()) mutableCopy];_items=[_pinned mutableCopy];
        _indexToken=std::make_shared<std::atomic_uint>(0);_drawToken=std::make_shared<std::atomic_uint>(0);
        _indexQueue=dispatch_queue_create("recast.palette.index",DISPATCH_QUEUE_CONCURRENT);
        _drawQueue=dispatch_queue_create("recast.pad.analysis",DISPATCH_QUEUE_SERIAL);
    }return self;
}
- (void)merge:(NSString*)name roots:(NSArray*)roots include:(NSString*)inc exclude:(NSString*)exc {
    if(![name isKindOfClass:NSString.class]||!name.length||![roots isKindOfClass:NSArray.class])return;
    NSMutableOrderedSet *folders=[NSMutableOrderedSet orderedSetWithArray:_palettes[name][@"roots"]?:@[]];
    for(id p in roots)if([p isKindOfClass:NSString.class]&&[p isAbsolutePath])[folders addObject:p];
    _palettes[name]=[@{@"roots":folders.array,@"include":inc?:_palettes[name][@"include"]?:@"",@"exclude":exc?:_palettes[name][@"exclude"]?:@""} mutableCopy];
}
- (void)loadPalettes {
    _palettes=[NSMutableDictionary dictionary];
    NSString *kit=[[NSBundle bundleForClass:RCModel.class].resourcePath stringByAppendingPathComponent:@"Starter Kit"];
    [self merge:@"Starter kit" roots:@[kit] include:nil exclude:nil];
    NSString *music=[NSHomeDirectory() stringByAppendingPathComponent:@"Music"];
    NSDictionary *legacy=readObject([music stringByAppendingPathComponent:@"Ableton/User Library/Presets/Instruments/Max Instrument/Recast/LibraryPreferences.json"]);
    NSDictionary *next=readObject([music stringByAppendingPathComponent:@"Recast/Library.json"]);
    for(id prefs in @[legacy,next])
        for(NSDictionary *p in prefs[@"palettes"])[self merge:p[@"name"] roots:p[@"roots"] include:p[@"include"] exclude:p[@"exclude"]];
    NSDictionary *user=[NSUserDefaults.standardUserDefaults persistentDomainForName:@"music.phosphorstudios.recast.palettes"]?:@{};
    for(NSString *name in user)[self merge:name roots:user[name] include:nil exclude:nil];
    for(NSString *name in [_palettes.allKeys copy])[self merge:@"All" roots:_palettes[name][@"roots"] include:nil exclude:nil];
    [self merge:@"All" roots:next[@"roots"] include:nil exclude:nil];
    [self merge:@"All" roots:legacy[@"libraryRoots"] include:nil exclude:nil];
    [_palette removeAllItems];[_palette addItemWithTitle:@"All"];
    for(NSString *name in [_palettes.allKeys sortedArrayUsingSelector:@selector(localizedStandardCompare:)])if(![name isEqual:@"All"])[_palette addItemWithTitle:name];
    [_palette selectItemWithTitle:(_palettes[_lane[@"palette"]?:@""]?_lane[@"palette"]:@"Starter kit")];
}
- (void)loadView {
    NSView *v=[[NSView alloc] initWithFrame:NSMakeRect(0,0,600,470)];self.view=v;
    NSTextField *heading=[NSTextField labelWithString:[NSString stringWithFormat:@"Sounds for %@",_lane[@"name"]]];heading.font=[NSFont boldSystemFontOfSize:16];heading.frame=NSMakeRect(14,357,230,22);[v addSubview:heading];
    _palette=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(247,355,177,26)];_palette.target=self;_palette.action=@selector(paletteChanged:);[v addSubview:_palette];
    key(v,@"+ Palette folder…",NSMakeRect(430,354,155,28),self,@selector(addFolder:));
    _search=[NSSearchField new];_search.placeholderString=@"Search filenames or folders";_search.frame=NSMakeRect(14,321,572,24);_search.delegate=self;[v addSubview:_search];
    NSScrollView *scroll=[[NSScrollView alloc] initWithFrame:NSMakeRect(14,185,572,127)];scroll.hasVerticalScroller=YES;
    _table=[NSTableView new];_table.headerView=nil;_table.doubleAction=@selector(assignFile:);_table.target=self;
    for(NSString *name in @[@"File",@"Folder"]){NSTableColumn *col=[[NSTableColumn alloc] initWithIdentifier:name];col.width=[name isEqual:@"File"]?300:247;[_table addTableColumn:col];}
    _table.dataSource=self;_table.delegate=self;_table.usesAlternatingRowBackgroundColors=YES;scroll.documentView=_table;[v addSubview:scroll];
    key(v,@"Hear file in groove",NSMakeRect(14,150,145,26),self,@selector(hearFile:));
    key(v,@"Assign file",NSMakeRect(158,150,95,26),self,@selector(assignFile:));
    _deal=key(v,@"Four sounds",NSMakeRect(268,150,110,26),self,@selector(fourSounds:));
    key(v,@"Four cuts",NSMakeRect(379,150,90,26),self,@selector(fourCuts:));
    key(v,@"More like this",NSMakeRect(470,150,115,26),self,@selector(similar:));
    for(int i=0;i<4;i++){
        _pads[i]=key(v,@"",NSMakeRect(14+144*i,109,140,32),self,@selector(hearPad:));_pads[i].tag=i;_pads[i].lineBreakMode=NSLineBreakByTruncatingMiddle;
        _pins[i]=key(v,@"Pin",NSMakeRect(14+144*i,82,140,24),self,@selector(pin:));_pins[i].tag=i;
    }
    key(v,@"Original",NSMakeRect(14,42,92,27),self,@selector(original:));
    key(v,@"Assign pad",NSMakeRect(110,42,107,27),self,@selector(assignPad:));
    key(v,@"Pool pins · rotate",NSMakeRect(219,42,153,27),self,@selector(pool:));
    key(v,@"Pool pins · random",NSMakeRect(375,42,157,27),self,@selector(weighted:));
    _message=[NSTextField labelWithString:@""];_message.frame=NSMakeRect(14,10,570,22);[_message setLineBreakMode:NSLineBreakByTruncatingTail];[v addSubview:_message];
    for(NSView *child in v.subviews){if(NSMinY(child.frame)>=185){NSRect f=child.frame;f.origin.y+=80;child.frame=f;}}
    _wave=[[RCTrimWave alloc] initWithFrame:NSMakeRect(15,205,570,52)];[v addSubview:_wave];
    key(v,@"Zoom to cut",NSMakeRect(14,178,110,25),self,@selector(zoomTrim:));
    key(v,@"Whole file",NSMakeRect(126,178,100,25),self,@selector(resetTrim:));
    __weak RCLibrary *weak=self;_wave.changed=^{[weak trimLabel];};
    [self loadPalettes];[self updatePads];[self indexFiles];
    [self loadWave:[_lane[@"sounds"] firstObject] reset:YES];
}
- (void)showAt:(NSView*)anchor {
    _popover=[NSPopover new];_popover.behavior=NSPopoverBehaviorTransient;_popover.delegate=self;_popover.contentViewController=self;
    [_popover showRelativeToRect:anchor.bounds ofView:anchor preferredEdge:NSRectEdgeMinY];
}
- (void)close{[_popover close];}
- (void)popoverDidClose:(NSNotification*)n{++*_indexToken;++*_drawToken;_send(@"endAudition",@{});_popover.contentViewController=nil;_popover=nil;}
- (void)addFolder:(id)b{
    NSOpenPanel *p=[NSOpenPanel openPanel];p.canChooseDirectories=YES;p.canChooseFiles=NO;p.allowsMultipleSelection=NO;
    [p beginSheetModalForWindow:self.view.window completionHandler:^(NSModalResponse a){
        if(a!=NSModalResponseOK)return;
        NSString *path=p.URL.path,*name=p.URL.lastPathComponent;
        if([@[@"All",@"Starter kit"] containsObject:name])name=[name stringByAppendingString:@" folder"];
        NSString *domain=@"music.phosphorstudios.recast.palettes";
        NSMutableDictionary *d=[([NSUserDefaults.standardUserDefaults persistentDomainForName:domain]?:@{}) mutableCopy];
        NSMutableOrderedSet *roots=[NSMutableOrderedSet orderedSetWithArray:d[name]?:@[]];[roots addObject:path];d[name]=roots.array;
        [NSUserDefaults.standardUserDefaults setPersistentDomain:d forName:domain];
        [self loadPalettes];[self->_palette selectItemWithTitle:name];[self paletteChanged:nil];
    }];
}
- (void)paletteChanged:(id)b {
    _send(@"palette",@{@"value":_palette.titleOfSelectedItem});++*_drawToken;
    _mode=@"sounds";_choice=-1;_pinned=[(_lanePins[_mode]?:emptyPads()) mutableCopy];_items=[_pinned mutableCopy];[self updatePads];[self indexFiles];
}
- (void)indexFiles {
    auto flag=_indexToken;const unsigned token=++*flag;
    NSDictionary *pal=_palettes[_palette.titleOfSelectedItem];_files=@[];_rows=@[];_selectedFile=nil;[_table reloadData];_message.stringValue=@"Reading folders…";
    _deal.enabled=NO;
    NSBundle *bundle=[NSBundle bundleForClass:RCModel.class];
    if([_palette.titleOfSelectedItem isEqual:@"Starter kit"]){
        NSMutableArray *paths=[NSMutableArray array];for(NSString *name in @[@"Kick",@"Snare",@"Hat",@"Metal",@"Relay",@"Bass"]){
            NSString *p=[bundle pathForResource:name ofType:@"wav" inDirectory:@"Starter Kit"];if(p)[paths addObject:p];
        }
        _files=paths;_deal.enabled=paths.count>0;[self filter];return;
    }
    static NSSet *ext;static dispatch_once_t once;dispatch_once(&once,^{ext=[NSSet setWithArray:@[@"wav",@"aif",@"aiff",@"m4a",@"mp3",@"flac",@"caf"]];});
    __weak RCLibrary *weak=self;
    dispatch_async(_indexQueue,^{@autoreleasepool{
        NSMutableOrderedSet *results=[NSMutableOrderedSet orderedSet];NSMutableArray *visited=[NSMutableArray array];
        NSArray *roots=[pal[@"roots"] sortedArrayUsingComparator:^NSComparisonResult(NSString *a,NSString *b){return a.length<b.length?NSOrderedAscending:a.length>b.length?NSOrderedDescending:NSOrderedSame;}];
        NSString *cache=[NSHomeDirectory() stringByAppendingPathComponent:@"Music/Ableton/User Library/Presets/Instruments/Max Instrument/Recast/LibraryCache.json"];
        NSArray *known=readObject(cache)[@"files"];NSMutableArray *quick=[NSMutableArray array];
        NSMutableArray *prefixes=[NSMutableArray array];for(NSString *root in roots)[prefixes addObject:[root stringByAppendingString:@"/"]];
        for(id path in known){
            if(*flag!=token)return;
            if(![path isKindOfClass:NSString.class]||![ext containsObject:[path pathExtension].lowercaseString])continue;
            BOOL inside=NO;for(NSString *prefix in prefixes)if([path hasPrefix:prefix]){inside=YES;break;}
            if(inside&&(![pal[@"include"] length]||hasRule(path,pal[@"include"]))&&!hasRule(path,pal[@"exclude"]))[quick addObject:path];
        }
        if(quick.count)dispatch_async(dispatch_get_main_queue(),^{RCLibrary *self=weak;
            if(self&&*flag==token){self->_files=quick;self->_deal.enabled=YES;[self filter];}});
                for(NSString *root in roots){
            if(*flag!=token)return;BOOL covered=NO;for(NSString *seen in visited)if([root hasPrefix:[seen stringByAppendingString:@"/"]]||[root isEqual:seen]){covered=YES;break;}
            if(covered)continue;
            NSURL *u=[NSURL fileURLWithPath:root isDirectory:YES];
            NSDirectoryEnumerator *it=[NSFileManager.defaultManager enumeratorAtURL:u includingPropertiesForKeys:@[NSURLIsRegularFileKey] options:NSDirectoryEnumerationSkipsHiddenFiles|NSDirectoryEnumerationSkipsPackageDescendants errorHandler:nil];
            if(!it)continue;[visited addObject:root];
            for(NSURL *f in it){@autoreleasepool{
                if(*flag!=token)return;
                if(![ext containsObject:f.pathExtension.lowercaseString])continue;NSNumber *regular=nil;[f getResourceValue:&regular forKey:NSURLIsRegularFileKey error:nil];if(!regular.boolValue)continue;
                NSString *path=f.path;if([pal[@"include"] length]&&!hasRule(path,pal[@"include"]))continue;
                if(hasRule(path,pal[@"exclude"]))continue;
                [results addObject:path];
            }}
        }
        NSArray *found=[results.array sortedArrayUsingSelector:@selector(localizedStandardCompare:)];
        dispatch_async(dispatch_get_main_queue(),^{RCLibrary *self=weak;if(self&&*flag==token){self->_files=found;self->_deal.enabled=found.count>0;[self filter];}});
    }});
}
- (void)filter {
    NSString *q=_search.stringValue;NSMutableArray *visible=[NSMutableArray array];
    for(NSString *path in _files)if(!q.length||matches(path,q)){[visible addObject:path];if(visible.count>=500)break;}
    _rows=visible;_selectedFile=nil;[_table deselectAll:nil];[_table reloadData];
    _message.stringValue=[NSString stringWithFormat:@"%lu files in palette · %lu shown",(unsigned long)_files.count,(unsigned long)_rows.count];
}
- (void)controlTextDidChange:(NSNotification*)n{[self filter];}
- (NSInteger)numberOfRowsInTableView:(NSTableView*)t{return _rows.count;}
- (id)tableView:(NSTableView*)t objectValueForTableColumn:(NSTableColumn*)col row:(NSInteger)r {
    if(r<0||r>=(NSInteger)_rows.count)return @"";
    NSString *p=_rows[r];return [col.identifier isEqual:@"File"]?p.lastPathComponent:p.stringByDeletingLastPathComponent.lastPathComponent;
}
- (void)tableViewSelectionDidChange:(NSNotification*)n{NSInteger r=_table.selectedRow;_selectedFile=r>=0&&r<(NSInteger)_rows.count?_rows[r]:nil;if(_selectedFile){_message.stringValue=_selectedFile;[self loadWave:_selectedFile reset:YES];}else [self loadWave:nil reset:YES];}
- (void)updatePads {
    for(int i=0;i<4;i++){
        id item=_items[i];BOOL populated=[item isKindOfClass:NSDictionary.class];
        NSString *title=populated?[item[@"path"] lastPathComponent]:@"Empty";if(populated&&[item[@"cut"] isKindOfClass:NSDictionary.class])title=[NSString stringWithFormat:@"%.2f s", [item[@"cut"][@"start"] doubleValue]/1000];
        _pads[i].title=[NSString stringWithFormat:@"%@%d  %@",_choice==i?@"♪ ":@"",i+1,title];_pads[i].enabled=populated;
        _pads[i].toolTip=populated?item[@"path"]:@"Draw four sounds or cuts";
        _pins[i].title=[_pinned[i] isKindOfClass:NSDictionary.class]?@"✓ Pinned":@"Pin";_pins[i].enabled=populated;
    }
}
- (void)draw:(NSString*)mode like:(BOOL)like {
    if(![_mode isEqual:mode]){_mode=mode;_pinned=[(_lanePins[mode]?:emptyPads()) mutableCopy];_items=[_pinned mutableCopy];_choice=-1;[self updatePads];}
    NSString *file=_selectedFile?:[_lane[@"sounds"] firstObject]?:@"";
    id reference=nil;
    if(like){if(_choice>=0)reference=_items[_choice];if(![reference isKindOfClass:NSDictionary.class])for(id p in _pinned)if([p isKindOfClass:NSDictionary.class]){reference=p;break;}
        if(![reference isKindOfClass:NSDictionary.class]){_message.stringValue=@"Audition or pin a pad to find related sounds.";return;}}
    if([mode isEqual:@"sounds"]&&!_files.count){_message.stringValue=@"Waiting for readable files in this palette.";return;}
    if(![_pinned containsObject:NSNull.null]){_message.stringValue=@"Unpin a pad to draw another sound.";return;}
    NSMutableDictionary *o=[@{@"mode":mode,@"tempo":@(_tempo),@"file":file,@"pinned":[_pinned copy],@"previous":[_items copy]} mutableCopy];if(reference)o[@"reference"]=reference;
    auto flag=_drawToken;unsigned token=++*flag;NSArray *files=_files?:@[];__weak RCLibrary *weak=self;
    _message.stringValue=[mode isEqual:@"cuts"]?@"Listening for different cuts…":@"Drawing sounds…";
    dispatch_async(_drawQueue,^{@autoreleasepool{
        NSString *err=nil;NSArray *pads=[RCPadAnalyser draw:o files:files cancelled:^BOOL{return flag->load()!=token;} error:&err];
        dispatch_async(dispatch_get_main_queue(),^{RCLibrary *self=weak;if(!self||*flag!=token)return;
            if(!pads){self->_message.stringValue=err?:@"Could not draw pads.";return;}
            for(int i=0;i<4;i++)if(self->_pinned[i]==NSNull.null)self->_items[i]=pads[i];
            self->_choice=-1;[self updatePads];self->_message.stringValue=@"Click a pad to hear it in the groove. Assign keeps that sound.";
        });
    }});
}
- (void)fourSounds:(id)b{[self draw:@"sounds" like:NO];}
- (void)fourCuts:(id)b{[self draw:@"cuts" like:NO];}
- (void)similar:(id)b{[self draw:_mode like:YES];}
- (void)trimLabel{_message.stringValue=[NSString stringWithFormat:@"%@   %.3f – %.3f s",_wavePath.lastPathComponent,_ms*_wave.left/1000,_ms*_wave.right/1000];}
- (void)loadWave:(NSString*)path reset:(BOOL)reset{
    NSUInteger token=++_waveVersion;_wavePath=path;_wave.peaks=nil;_wave.needsDisplay=YES;_ms=0;
    if(reset){_wave.lo=_wave.left=0;_wave.hi=_wave.right=1;}if(!path)return;
    double lo=_wave.lo,hi=_wave.hi;dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY,0),^{
        NSDictionary *info=[RCPadAnalyser overview:path from:lo to:hi];
        dispatch_async(dispatch_get_main_queue(),^{if(token!=self->_waveVersion)return;self->_wave.peaks=info[@"peaks"];self->_ms=[info[@"ms"] doubleValue];self->_wave.needsDisplay=YES;
            if(info&&reset&&[path isEqual:[self->_lane[@"sounds"] firstObject]]){
                NSDictionary *slot=[self->_lane[@"sampleSlots"] firstObject];id cut=slot[@"cut"];
                if(![cut isKindOfClass:NSDictionary.class])cut=self->_lane[@"regions"][path];
                if([cut isKindOfClass:NSDictionary.class]){self->_wave.left=MAX(0.,[cut[@"start"] doubleValue]/self->_ms);self->_wave.right=MIN(1.,[cut[@"end"] doubleValue]/self->_ms);}
            }
            if(info)[self trimLabel];else self->_message.stringValue=@"Could not read this recording.";});
    });
}
- (void)zoomTrim:(id)b{if(!_wave.peaks.count)return;_wave.lo=_wave.left;_wave.hi=_wave.right;[self loadWave:_wavePath reset:NO];}
- (void)resetTrim:(id)b{_wave.left=_wave.lo=0;_wave.right=_wave.hi=1;[self loadWave:_wavePath reset:NO];}
- (NSDictionary*)trimSlot{
    if(!_wavePath||!_ms)return nil;NSMutableDictionary *slot=[@{@"path":_wavePath} mutableCopy];
    if(_wave.left>0||_wave.right<1)slot[@"cut"]=@{@"start":@(_ms*_wave.left),@"end":@(_ms*_wave.right)};
    return slot;
}
- (void)hearFile:(id)b{NSDictionary *slot=[self trimSlot];if(slot)_send(@"audition",@{@"items":@[slot]});}
- (void)assignFile:(id)b{NSDictionary *slot=[self trimSlot];if(slot){_send(@"pool",@{@"items":@[slot],@"pick":@"round robin"});[self trimLabel];}}
- (void)hearPad:(NSButton*)b{_choice=b.tag;_send(@"audition",@{@"items":@[_items[_choice]]});[self updatePads];}
- (void)original:(id)b{_send(@"endAudition",@{});_choice=-1;[self updatePads];}
- (void)assignPad:(id)b{if(_choice<0)return;_send(@"pool",@{@"items":@[_items[_choice]],@"pick":@"round robin"});_message.stringValue=@"Pad assigned to the lane.";}
- (void)pin:(NSButton*)b{++*_drawToken;int i=(int)b.tag;_pinned[i]=_pinned[i]==NSNull.null?_items[i]:NSNull.null;_lanePins[_mode]=[_pinned copy];_send(@"tray",@{@"mode":_mode,@"pins":[_pinned copy]});[self updatePads];}
- (void)pool:(id)b{[self commitPool:@"round robin"];}
- (void)weighted:(id)b{[self commitPool:@"weighted"];}
- (void)commitPool:(NSString*)pick {
    NSMutableArray *pool=[NSMutableArray array];for(id p in _pinned)if(p!=NSNull.null)[pool addObject:p];
    if(!pool.count){_message.stringValue=@"Pin the sounds you want in this pool.";return;}
    _send(@"pool",@{@"items":pool,@"pick":pick});_message.stringValue=[NSString stringWithFormat:@"%lu sounds assigned · %@",(unsigned long)pool.count,pick];
}
@end
