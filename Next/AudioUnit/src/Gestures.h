#pragma once
#import <Cocoa/Cocoa.h>
@interface RCGestures : NSViewController<NSPopoverDelegate>
- (instancetype)initWithHit:(NSDictionary *)hit send:(void (^)(NSString *,NSDictionary *))send;
- (void)showAt:(NSView *)anchor;
- (void)close;
@end
