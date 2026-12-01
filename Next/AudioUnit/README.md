# Recast Audio Unit for Logic

Recast is a stereo phrase sampler and step sequencer. This development build runs as a native AU instrument on macOS 14 or newer. It shares its rhythm generator, playback decisions, audio mixing functions and MIDI writer with Recast Next. The editor and host integration are native to the Audio Unit.

## Play it

Copy `Recast.component` to `~/Library/Audio/Plug-Ins/Components/` with Logic closed. In Logic, add a software instrument track and choose **AU Instruments → Phosphor Studios → Recast → Stereo**. Start Logic’s transport. The six starter sounds are included. Click **New phrase** to generate another groove or **Vary** to develop it. Click a lane name to work on that sound. **Preview** auditions with the transport stopped. **Free clock** lets you set an independent BPM.

**Open phrase** reads a Recast phrase JSON. **Save as** writes editable phrase settings and references to the original audio files. Keep custom recordings accessible to reopen them. **Export take** captures the current pass when you click, then asks for a new destination folder. It writes a stereo 44.1 kHz, 16-bit loop, a matching stem per lane, a MIDI file and the phrase JSON. Drag the exported audio or MIDI into Logic. The MIDI notes correspond to the lanes. For exact reproduction of sample cuts, reverse playback and fades, use the WAV files.

## Work on a groove

- **Sounds** opens the library for the selected lane. Choose a palette, search filenames and folders, or add a sample folder as a palette. Recast reads existing Recast palette definitions on this Mac. macOS may ask Logic for permission to read a removable drive.
- **Four sounds** offers four candidates from the palette. **Four cuts** listens for contrasting excerpts of the selected recording, or the lane’s recording when no file is selected. Click a pad to hear it against the groove. **Original** returns to the committed sound. Pin a pad to preserve it through another draw. **More like this** uses the selected or pinned pad as a reference. **Assign pad** commits one sound. The two **Pool pins** buttons rotate or randomly choose between the pinned sounds.
- **Lane actions** includes adding a sampled lane, choosing its rhythmic job and building around it. Select a range on the grid to redraw, protect, damage or ask another lane to answer that passage. Select one hit to type its velocity, gate in sixteenth notes or pitch in semitones.
- Choose **Draw interruption**, select a shape, then drag across the grid. Depth controls how much the sound is attenuated. **All lanes** applies the interruption across the mix. To remove a region, select a time range and use **Range actions**.
- **Gesture chain** edits up to four ordered operations on a selected hit. Enter their length and probability or leave length on Auto. Hold to hear a candidate, use **Audition** for a longer listen, and choose **Apply gesture** to commit it.
- **Compare** offers Timing, Broken and Sparse interpretations of the working phrase. Select **Keep audition** to adopt one or **Working phrase** to return. **Catch** writes the current pass, stems, MIDI and phrase into a new folder under `~/Music/Recast/Takes/`. **Export take** lets you choose the folder yourself.

This preview uses a native Logic editor. In Sounds, drag across the waveform to mark a cut, zoom for finer edits and click Hear file in groove or Assign file. Select range on the phrase grid, drag across steps, then choose Range actions → Resample lane passage or Resample mix passage. The captured audio appears on a new lane you can trigger or sequence, with its WAV in ~/Music/Recast/Resamples. Takes lists caught performances and exported take folders; open their editable phrase, preview their stereo loop using the Mac audio output, save a named copy to a new destination, or reveal the stems and MIDI in Finder. In Logic, import exported files to create arrangement regions.

## Build and validate

From this folder run `python3 build.py` using Xcode command line tools. The default target is a universal arm64 and x86_64 component in `build/`. The local build uses an ad hoc signature. Copy the component to your user Components folder before running `auval -v aumu Rcst ScRg`.

The host integration test opens the installed Audio Unit, triggers MIDI, imports and edits a phrase, recalls it in a second instance, checks transport sync and exports the take. Build it with `xcrun clang++ -std=c++20 -fobjc-arc tests/host.mm -framework AudioUnit -framework AudioToolbox -framework Cocoa -o build/verify-host`. Run `build/verify-host "/path/to/phrase.json" "/path/to/a/new/export/folder"`. The named output folder must be new. Include accessible samples in the test phrase.


The sampler test covers four unique sounds, pinned reference matching, contrasting cuts and empty palettes. Build it with `xcrun clang++ -std=c++20 -fobjc-arc tests/sampling.mm -framework Cocoa -o build/verify-sampling`. Run it with the absolute paths to the built component and a WAV recording containing several recognizably different sounds.

The native grid regression test opens the installed AU in an isolated Cocoa window and sends a mouse drag across four hat steps. Build it with `xcrun clang++ -std=c++20 -fobjc-arc tests/grid.mm -framework AudioUnit -framework AudioToolbox -framework Cocoa -o build/verify-grid`, then run `build/verify-grid`.
