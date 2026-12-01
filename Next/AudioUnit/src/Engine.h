#pragma once
#import <Cocoa/Cocoa.h>
#import <AudioToolbox/AudioToolbox.h>
#include <atomic>
#include <array>
#include <vector>
#include <memory>
#include <mutex>

enum : UInt32 { RCCommand = 75001, RCMeters = 75002 };
struct RCStatus {
    UInt32 revision, readyRevision;
    int32_t playing, step, pass;
    char detail[384];
    double bpm;
    int32_t hostPlaying;
};
struct RCPad {
    std::vector<float> pcm;
    double rate=44100, speed=1;
    float left=1, right=1;
    int note=-1;
};
struct RCBank {
    std::vector<int16_t> mix;
    std::vector<RCPad> pads;
    int frames=0, bars=0, revision=0;
    double tempo=84;
    NSDictionary *phrase=nil;
};
struct RCShared {
    std::mutex bankLock;
    std::shared_ptr<const RCBank> bank;
    std::atomic<unsigned> requested{0}, ready{0};
    std::atomic<int> step{0}, pass{0};
    std::atomic<bool> preview{false}, sounding{false}, hostPlaying{false}, follow{true}, closing{false};
    std::atomic<double> hostTempo{0};
};
@interface RCModel : NSObject
- (instancetype)initWithShared:(std::shared_ptr<RCShared>)shared;
- (NSDictionary *)state;
- (BOOL)restore:(NSDictionary *)state;
- (BOOL)command:(NSDictionary *)cmd;
- (void)status:(RCStatus *)status;
- (void)shutdown;
@end
Class RCViewFactoryClass(void);


@interface RCPadAnalyser : NSObject
+ (NSDictionary *)overview:(NSString *)path from:(double)a to:(double)z;
+ (NSArray *)draw:(NSDictionary *)options files:(NSArray *)files cancelled:(BOOL (^)(void))cancel error:(NSString **)error;
@end

NSArray<NSString *> *RCSavedTakePaths(void);
void RCRememberTake(NSString *path);
