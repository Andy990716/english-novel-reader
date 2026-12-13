"""Build and register a chapter's audiobook, reusing unchanged sentences."""

import argparse
import hashlib
from importlib.metadata import version
import json
import os
from pathlib import Path
import subprocess
import tempfile
import zlib


ROOT = Path(__file__).resolve().parents[1]
CHAPTERS = ['node', str(ROOT / 'scripts/chapters.mjs')]
SAMPLE_RATE = 24000
VOICE = 'af_heart'
LANGUAGE = 'en-us'
BIT_RATE = 48000
CACHE_VERSION = 1


def file_hash(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def current_recording(recording, timings, source):
    try:
        data = json.loads(timings.read_text(encoding='utf-8'))
        return (isinstance(data, dict) and data.get('source') == source['source']
                and isinstance(data.get('cues'), list) and len(data['cues']) == len(source['sentences'])
                and data.get('audio') == file_hash(recording)[:12])
    except (FileNotFoundError, ValueError):
        return False


class SentenceCache:
    def __init__(self, args):
        # Only reuse PCM produced by the same models and speech engine settings.
        signature = json.dumps([
            CACHE_VERSION, SAMPLE_RATE, VOICE, LANGUAGE,
            file_hash(args.model), file_hash(args.voices),
            *[version(name) for name in ('kokoro-onnx', 'onnxruntime', 'phonemizer', 'espeakng-loader', 'numpy')],
        ])
        self.directory = args.cache_dir / hashlib.sha256(signature.encode()).hexdigest()
        self.directory.mkdir(parents=True, exist_ok=True)
        self.model = args.model
        self.voices = args.voices
        self.narrator = None
        self.reused = 0
        self.generated = 0

    def get(self, line):
        text = line['text']
        path = self.directory / (hashlib.sha256(text.encode('utf-8')).hexdigest() + '.pcm.z')
        try:
            pcm = zlib.decompress(path.read_bytes())
        except (FileNotFoundError, zlib.error):
            pcm = b''
        if pcm and len(pcm) % 2 == 0:
            self.reused += 1
            return pcm

        import numpy as np

        if self.narrator is None:
            from kokoro_onnx import Kokoro
            import onnxruntime as ort

            settings = ort.SessionOptions()
            settings.intra_op_num_threads = 2
            session = ort.InferenceSession(str(self.model), settings, providers=['CPUExecutionProvider'])
            self.narrator = Kokoro.from_session(session, str(self.voices))

        samples, rate = self.narrator.create(text, voice=VOICE, lang=LANGUAGE)
        if rate != SAMPLE_RATE or not samples.size or not np.all(np.isfinite(samples)) or not np.any(samples):
            raise ValueError(f"No usable narration for paragraph {line['paragraph'] + 1}.")
        pcm = (np.clip(samples, -1, 1) * 32767).astype('<i2').tobytes()
        with tempfile.NamedTemporaryFile(dir=self.directory, delete=False) as stream:
            temporary = Path(stream.name)
            try:
                stream.write(zlib.compress(pcm, level=1))
                stream.close()
                temporary.replace(path)
            finally:
                temporary.unlink(missing_ok=True)
        self.generated += 1
        return pcm


def verify_encoding(recording, expected_duration):
    probe = json.loads(subprocess.check_output([
        'ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries',
        'stream=codec_name,sample_rate,channels,bit_rate:format=duration', '-of', 'json', str(recording),
    ]))
    audio = probe['streams'][0]
    duration = float(probe['format']['duration'])
    if (audio['codec_name'] != 'mp3' or int(audio['sample_rate']) != SAMPLE_RATE or audio['channels'] != 1
            or int(audio['bit_rate']) != BIT_RATE or abs(duration - expected_duration) > 0.12):
        raise ValueError('The encoded MP3 does not match the narration format or duration.')


def encode(source, recording, timings, cache):
    cues = []
    offset = 0
    with subprocess.Popen([
        'ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', str(SAMPLE_RATE),
        '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', str(BIT_RATE), str(recording),
    ], stdin=subprocess.PIPE) as encoder:
        for line in source['sentences']:
            pcm = cache.get(line)
            cues.append([round(offset / SAMPLE_RATE, 3), line['paragraph'], line['start'], line['end']])
            silence = round(line['pause'] * SAMPLE_RATE)
            encoder.stdin.write(pcm)
            encoder.stdin.write(bytes(silence * 2))
            offset += len(pcm) // 2 + silence
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError('FFmpeg could not encode the recording.')

    duration = offset / SAMPLE_RATE
    verify_encoding(recording, duration)
    timings.write_text(json.dumps({
        'source': source['source'], 'audio': file_hash(recording)[:12], 'cues': cues,
    }, separators=(',', ':')) + '\n', encoding='utf-8')
    return duration


def build(args):
    target = [args.book, str(args.chapter)]
    draft = [str(args.draft)] if args.draft else []
    narration = [*CHAPTERS, 'narration', *target, *draft]
    source = json.loads(subprocess.check_output(narration))
    if not source['sentences']:
        raise ValueError('This chapter has no prose to narrate.')

    directory = (ROOT if args.book == 'faceless-mask' else ROOT / args.book) / 'audio'
    name = f'chapter-{args.chapter:03d}'
    recording = directory / f'{name}.mp3'
    timings = directory / f'{name}.json'

    if not args.rebuild and current_recording(recording, timings, source):
        print(f'{name}: narration is up to date.', flush=True)
    else:
        cache = SentenceCache(args)
        directory.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=directory, prefix='.render-') as folder:
            staged_recording = Path(folder) / recording.name
            staged_timings = Path(folder) / timings.name
            duration = encode(source, staged_recording, staged_timings, cache)
            if json.loads(subprocess.check_output(narration))['source'] != source['source']:
                raise ValueError('The prose changed during rendering. Run the command again to use the updated text.')
            staged_recording.replace(recording)
            staged_timings.replace(timings)
        print(f'{name}: {cache.generated} sentences generated, {cache.reused} reused, {duration:.1f} seconds.', flush=True)

    subprocess.run([*CHAPTERS, 'add', *target, *draft] if draft else CHAPTERS, check=True)
    subprocess.run([*CHAPTERS, 'check'], check=True)


if __name__ == '__main__':
    data_dir = Path(os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share') / 'novel-audiobook'
    model_dir = Path(os.environ.get('NOVEL_AUDIO_MODEL_DIR') or data_dir)
    cache_dir = Path(os.environ.get('XDG_CACHE_HOME') or Path.home() / '.cache') / 'novel-audiobook'
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('book', choices=['faceless-mask', 'fate', 'future-girlfriend'])
    parser.add_argument('chapter', type=int)
    parser.add_argument('--draft', type=Path, help='add a chapter from this Markdown draft after rendering')
    parser.add_argument('--rebuild', action='store_true', help='rebuild even when the current recording matches the prose')
    parser.add_argument('--model', type=Path, default=model_dir / 'kokoro-v1.0.int8.onnx')
    parser.add_argument('--voices', type=Path, default=model_dir / 'voices-v1.0.bin')
    parser.add_argument('--cache-dir', type=Path, default=cache_dir)
    try:
        build(parser.parse_args())
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{error}\n')
