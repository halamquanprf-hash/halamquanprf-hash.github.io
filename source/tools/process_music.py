#!/usr/bin/env python3
"""Make the background music file: quiet, with loud passages evened out, soft at both ends, small.

Usage: python3 -I tools/process_music.py <input audio> <output .mp3>

Quan asked for the music to be "small, almost like ambience music". iPhones ignore any volume a web
page sets, so the quiet level is built into the file itself:
- a gentle compressor narrows the gap between soft and loud passages,
- the result is normalised to -28 LUFS (ordinary music and videos sit around -14), true peak -6 dBTP,
- a slight treble cut softens the piano a little,
- 4 s fade in, 4 s fade out and 2 s of silence before the loop starts again,
- 96 kbit/s stereo MP3 (plays in every browser), metadata stripped.
"""
import json, subprocess, sys

TARGET, PEAK, LRA = -28.0, -6.0, 7.0


def run(args):
    return subprocess.run(args, check=True, capture_output=True, text=True)


def main(src, dst):
    dur = float(run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]).stdout.strip())
    shape = 'highpass=f=35,treble=g=-2:f=6000,acompressor=threshold=0.08:ratio=2.5:attack=60:release=700:knee=6'
    measure = run(['ffmpeg', '-hide_banner', '-nostats', '-i', src, '-af',
                   f'{shape},loudnorm=I={TARGET}:TP={PEAK}:LRA={LRA}:print_format=json', '-f', 'null', '-']).stderr
    m = json.loads(measure[measure.rindex('{'):measure.rindex('}') + 1])
    norm = (f"loudnorm=I={TARGET}:TP={PEAK}:LRA={LRA}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
            f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    ends = f'afade=t=in:d=4,afade=t=out:st={max(0.0, dur - 4):.2f}:d=4,apad=pad_dur=2'
    run(['ffmpeg', '-hide_banner', '-y', '-i', src, '-af', f'{shape},{norm},{ends}', '-ar', '44100', '-ac', '2',
         '-c:a', 'libmp3lame', '-b:a', '96k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '1', dst])
    check = run(['ffmpeg', '-hide_banner', '-nostats', '-i', dst, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']).stderr
    c = json.loads(check[check.rindex('{'):check.rindex('}') + 1])
    print(f"{dst}: {dur:.0f} s, loudness {c['input_i']} LUFS, true peak {c['input_tp']} dBTP, range {c['input_lra']} LU")


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
