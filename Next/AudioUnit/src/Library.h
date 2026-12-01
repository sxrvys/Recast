#pragma once
#import <Cocoa/Cocoa.h>
@interface RCLibrary : NSViewController<NSPopoverDelegate,NSTableViewDataSource,NSTableViewDelegate,NSSearchFieldDelegate>
- (instancetype)initWithLane:(NSDictionary *)lane tempo:(double)tempo send:(void (^)(NSString *, NSDictionary *))send;
- (void)showAt:(NSView *)anchor;
- (void)close;
@end
