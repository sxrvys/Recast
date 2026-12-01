#import "../src/Engine.h"
#include <cstdio>

static void require(bool test,NSString *message){
    if(!test){fprintf(stderr,"FAIL %s\n",message.UTF8String);exit(1);}
}
int main(int argc,char **argv){@autoreleasepool{
    require(argc==3,@"usage: sampling /path/to/Recast.component /path/to/a/break-or-loop.wav");
    NSBundle *bundle=[NSBundle bundleWithPath:[@(argv[1]) stringByStandardizingPath]];
    NSError *error=nil;require([bundle loadAndReturnError:&error],error.localizedDescription?:@"load component");
    Class analyser=NSClassFromString(@"RCPadAnalyser");require(analyser!=nil,@"pad analyser registered");
    NSString *kit=[bundle.resourcePath stringByAppendingPathComponent:@"Starter Kit"];
    NSMutableArray *files=[NSMutableArray array];
    for(NSString *name in [NSFileManager.defaultManager contentsOfDirectoryAtPath:kit error:nil])
        if([name.pathExtension isEqual:@"wav"])[files addObject:[kit stringByAppendingPathComponent:name]];
    BOOL (^active)(void)=^BOOL{return NO;};NSString *problem=nil;
    NSArray *pads=[analyser draw:@{@"mode":@"sounds"} files:@[] cancelled:active error:&problem];
    require(!pads && problem.length,@"empty palette returns a readable error");
    pads=[analyser draw:@{@"mode":@"sounds"} files:files cancelled:active error:&problem];
    require(pads.count==4,problem?:@"draw four pads");require([NSSet setWithArray:[pads valueForKey:@"path"]].count==4,@"distinct files");
    NSArray *pinned=@[pads[0],NSNull.null,NSNull.null,NSNull.null];
    NSArray *related=[analyser draw:@{@"mode":@"sounds",@"reference":pads[0],@"pinned":pinned} files:files cancelled:active error:&problem];
    require(related.count==4&&related[0]==NSNull.null,problem?:@"keep pinned slot");
    require([related[1][@"matchRole"] isEqual:@"Near"],@"near match");
    NSDictionary *overview=[analyser overview:@(argv[2]) from:0 to:1];
    NSDictionary *zoom=[analyser overview:@(argv[2]) from:.2 to:.3];
    require([overview[@"peaks"] count]==480&&[zoom[@"peaks"] count]==480&&[overview[@"ms"] doubleValue]>0,@"waveform and zoom");
    NSArray *cuts=[analyser draw:@{@"mode":@"cuts",@"file":@(argv[2])} files:@[] cancelled:active error:&problem];
    require(cuts.count==4,problem?:@"cut analysis");
    NSMutableSet *starts=[NSMutableSet set];for(id item in cuts)if(item!=NSNull.null){require([item[@"cut"][@"end"] doubleValue]>[item[@"cut"][@"start"] doubleValue],@"positive cut duration");[starts addObject:item[@"cut"][@"start"]];}
    require(starts.count>=2,@"find different parts of a break");
    printf("Four distinct sounds, a pinned reference, related candidates, %lu distinct cuts and empty-palette handling passed.\n",(unsigned long)starts.count);
    return 0;
}}

