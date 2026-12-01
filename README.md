# Recast

Recast is a phrase sampler and step sequencer for Logic Pro and Ableton Live. Build a groove from drums, machinery, voices or a long recording. Keep a lane you like, ask another lane to answer it, and draw exactly where the sound should stutter, fade or fall silent. When a pass lands the way you want, catch it as audio, stems and MIDI.

## Download and install

| Host | Download | Installation |
| --- | --- | --- |
| Logic Pro on macOS 14 or newer | [Recast Audio Unit for macOS](https://github.com/sxrvys/Recast/releases/latest/download/Recast-Logic-macOS.dmg) | Quit Logic. Open the signed, notarized disk image. In Finder press **Shift–Command–G**, enter `~/Library/Audio/Plug-Ins/Components/`, and copy **Recast.component** there. Create the Components folder if necessary. Reopen Logic and add a software instrument track. Choose **AU Instruments → Phosphor Studios → Recast → Stereo**. |
| Ableton Live with Max for Live and Max 9 | [Recast Next for Max for Live](https://github.com/sxrvys/Recast/releases/latest/download/Recast-Max-for-Live.zip) | Unzip the download. Copy the entire **Recast Next** folder into your Live User Library. Keep the scripts, patch and Starter Kit together. Drag **Recast Next.amxd** onto a MIDI track and click **Open sequencer**. |

The AU contains Apple silicon and Intel binaries. Logic playback was tested on Apple silicon. Intel hardware testing is still open. The Live device uses V8 and Node for Max. PCM WAV is a good first choice for your library. The Live version can decode additional formats when FFmpeg is available.

## Make a first loop

1. Start Logic’s transport or press **Play** in the Live sequencer. Six starter sounds give you an audible kit straight away.
2. Click **New phrase** for a fresh rhythm, or **Vary** to hear a related idea. Hold a lane you want to preserve. **Build around** makes its accents guide the other parts.
3. Select a lane and open **Sounds** in Logic or **Library** in Live. Add a folder as a palette. **Four sounds** lets you hear four replacements against the same groove. **Four cuts** tries contrasting fragments of one recording. Pin a favorite, compare it with **Original**, then **Assign pad**.
4. Select a hit to edit velocity, gate or pitch. Drag across a passage to work on that part of the phrase. Try an interruption over a ringing sample to hear the tail duck or stutter. Use **Answer this** to give a second lane a rhythmic reply.
5. Click **Catch** in Logic or **Catch pass** in Live while the pass you like is playing. Save the editable phrase to return to its settings. Keep the original sample files accessible. Export audio to preserve the exact cuts, reverses and effects you heard.

## Bring it into your arrangement

**Logic:** **Export take** writes a stereo loop, aligned lane stems, MIDI and an editable phrase into a folder you choose. Drag the files you want into your project. **Takes** lets you revisit caught performances. [Logic instrument guide](Next/AudioUnit/README.md)

**Live:** **Output** shows the take selected for export. Save a loop or stems, send audio to Arrangement tracks, or insert a MIDI clip on the device track. Each lane has its own MIDI note. [Max for Live instrument guide](Next/README.md)

## Build from source

Run `python3 Next/build.py` from the repository root to build the Live device. Run `npm test` with Node and Python installed to build and exercise it. On macOS with Xcode command line tools, run `python3 Next/AudioUnit/build.py` for a local universal AU. The download above carries the Developer ID signature. [Release notes](CHANGELOG.md) · [MIT license](LICENSE) · [Apple AudioUnitSDK license](Next/AudioUnit/vendor/AudioUnitSDK/LICENSE.txt)
