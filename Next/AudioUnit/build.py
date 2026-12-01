#!/usr/bin/env python3
"""Build from Next/AudioUnit. Set RECAST_NEXT_SOURCE for a separate checkout."""
import concurrent.futures
import os
import pathlib
import plistlib
import shutil
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parent
source = pathlib.Path(os.environ.get("RECAST_NEXT_SOURCE", root.parent / "src"))
out = root / "build"
bundle = out / "Recast.component"
resources = bundle / "Contents/Resources"
exe = bundle / "Contents/MacOS/Recast"
sdk = root / "vendor/AudioUnitSDK"
resources.mkdir(parents=True, exist_ok=True)
exe.parent.mkdir(parents=True, exist_ok=True)
shutil.copytree(root / "resources", resources, dirs_exist_ok=True)
shutil.copyfile(sdk / "LICENSE.txt", resources / "AudioUnitSDK-LICENSE.txt")
shutil.copyfile(source.parent.parent / "LICENSE", resources / "Recast-LICENSE.txt")
shutil.copyfile(source / "phrase.js", resources / "phrase.js")

# Package the same pure session, mix and MIDI functions that the M4L worker uses.
# Filesystem, typed audio buffers and task cancellation are supplied by macOS.
def section(filename, start, end):
    text = (source / filename).read_text()
    return text[text.index(start):text.index(end, text.index(start))]

shared = [
    "const P = Phrase, SR = 44100;",
    section("session.js", "function validate(", "module.exports"),
    section("audio.js", "function bounds(", "async function prepare("),
    section("audio.js", "function interruptionGain(", "async function render("),
    section("worker.js", "function midi(", "function start(")
]
# Run the original cut analyser and pad selection code behind a native audio reader.
analysis = ["const rcModules = {};",
            "function require(name) { return rcModules[name]; }",
            "const setImmediate = callback => callback();",
            "rcModules['./phrase.js'] = Phrase;",
            """rcModules['./audio.js'] = {
                info(path) { const meta=fileInfo(path); if(!meta) throw Error('Source offline'); return meta; },
                sample(path, start, seconds) {
                    const m=this.info(path), pcm=readAudio(path, Math.floor(start*m.rate), Math.ceil(seconds*m.rate));
                    if(!pcm) throw Error('No readable audio'); return {pcm, rate:m.rate};
                }
            };"""]
for name in ["cut-analysis", "audition"]:
    analysis.append("(function(){ const module = {exports:{}};\n" + (source/(name+".js")).read_text() +
                    "\nrcModules['./" + name + ".js'] = module.exports; })();")
analysis.append("""function dealPads(options, files) {
    return rcModules['./audition.js'].draw(options,{sources:()=>files},cancelled).then(padsDone, padsFailed);
}
function analyseMaterials(items) { return rcModules['./cut-analysis.js'].listen(items,cancelled).then(materialsDone,padsFailed); }""")
(resources / "sampling.js").write_text("\n".join(analysis))
(resources / "shared.js").write_text("\n".join(shared))
desc = dict(name="Phosphor Studios: Recast", description="Recast phrase sampler and sequencer",
            manufacturer="ScRg", type="aumu", subtype="Rcst", version=257, factoryFunction="RecastUnitFactory",
            sandboxSafe=True)
info = dict(CFBundleIdentifier="music.phosphorstudios.recast.instrument", CFBundleExecutable="Recast",
            CFBundleName="Recast", CFBundlePackageType="BNDL", CFBundleVersion="2", CFBundleShortVersionString="0.1.1",
            LSMinimumSystemVersion="14.0", AudioComponents=[desc])
(bundle / "Contents/Info.plist").write_bytes(plistlib.dumps(info))
flags = ["-std=c++23", "-O2", "-mmacosx-version-min=14.0", "-fvisibility=hidden",
         "-Wno-deprecated-declarations", "-I"+str(sdk / "include")]
architectures = os.environ.get("RECAST_ARCHS","arm64 x86_64").split()
def run(args):
    subprocess.run(args, check=True)
def compile_one(pair):
    arch, file = pair
    obj = out / arch / (file.stem + ".o")
    obj.parent.mkdir(parents=True, exist_ok=True)
    deps = list((root / "src").glob("*.h")) if file.suffix == ".mm" else list((sdk / "include/AudioUnitSDK").glob("*.h"))
    if not obj.exists() or any(f.stat().st_mtime > obj.stat().st_mtime for f in [file, pathlib.Path(__file__), *deps]):
        run(["xcrun", "clang++", *flags, "-arch", arch, *(["-fobjc-arc"] if file.suffix == ".mm" else []),
             "-c", str(file), "-o", str(obj)])
files = sorted((sdk / "src/AudioUnitSDK").glob("*.cpp")) + sorted((root / "src").glob("*.mm"))
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
    list(pool.map(compile_one, [(a,f) for a in architectures for f in files]))
bins = []
for arch in architectures:
    binary = out / arch / "Recast"
    run(["xcrun","clang++","-arch",arch,"-mmacosx-version-min=14.0","-bundle",
         *[str(out / arch / (f.stem + ".o")) for f in files], "-framework","Cocoa","-framework","CoreMIDI",
         "-framework","AudioToolbox","-framework","CoreAudio","-framework","JavaScriptCore","-o",str(binary)])
    bins.append(str(binary))
run(["xcrun","lipo","-create",*bins,"-output",str(exe)])
run(["codesign","--force","--sign","-",str(bundle)])
run(["codesign","--verify","--strict",str(bundle)])
print(bundle)

