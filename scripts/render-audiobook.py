"""Render the current English prose with Kokoro and record sentence timings."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

from kokoro_onnx import Kokoro
import numpy as np
import onnxruntime as ort


ROOT = Path(__file__).resolve().parents[1]
SAMPLE_RATE = 24000


def render(args):
    source = json.loads(subprocess.check_output([
        'node', str(ROOT / 'scripts/chapters.mjs'), 'narration', args.book, str(args.chapter),
    ]))
    if not source['sentences']:
        raise ValueError('This chapter has no prose to narrate.')

    settings = ort.SessionOptions()
    settings.intra_op_num_threads = 2
    session = ort.InferenceSession(args.model, settings, providers=['CPUExecutionProvider'])
    narrator = Kokoro.from_session(session, args.voices)
    directory = (ROOT if args.book == 'faceless-mask' else ROOT / args.book) / 'audio'
    directory.mkdir(exist_ok=True)
    name = f'chapter-{args.chapter:03d}'
    with tempfile.TemporaryDirectory(dir=directory, prefix='.render-') as folder:
        recording = Path(folder) / f'{name}.mp3'
        cues = []
        offset = 0
        with subprocess.Popen([
            'ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', str(SAMPLE_RATE),
            '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', '48k', str(recording),
        ], stdin=subprocess.PIPE) as encoder:
            for line in source['sentences']:
                samples, rate = narrator.create(line['text'], voice='af_heart', lang='en-us')
                if rate != SAMPLE_RATE or not samples.size or not np.any(samples):
                    raise ValueError(f"No usable narration for paragraph {line['paragraph'] + 1}.")
                pcm = (np.clip(samples, -1, 1) * 32767).astype('<i2')
                cues.append([round(offset / rate, 3), line['paragraph'], line['start'], line['end']])
                silence = round(line['pause'] * rate)
                encoder.stdin.write(pcm.tobytes())
                encoder.stdin.write(bytes(silence * 2))
                offset += pcm.size + silence
            encoder.stdin.close()
            if encoder.wait() != 0:
                raise RuntimeError('FFmpeg could not encode the recording.')

        with recording.open('rb') as stream:
            version = hashlib.file_digest(stream, 'sha256').hexdigest()[:12]
        timings = Path(folder) / f'{name}.json'
        timings.write_text(json.dumps({
            'source': source['source'], 'audio': version, 'cues': cues,
        }, separators=(',', ':')) + '\n', encoding='utf-8')
        recording.replace(directory / recording.name)
        timings.replace(directory / timings.name)
    print(f'Rendered {name}: {len(cues)} sentences, {offset / SAMPLE_RATE:.1f} seconds.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', choices=['faceless-mask', 'fate', 'future-girlfriend'])
    parser.add_argument('chapter', type=int)
    parser.add_argument('--model', required=True)
    parser.add_argument('--voices', required=True)
    render(parser.parse_args())
