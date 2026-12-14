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
LANGUAGE = 'en-us'
BIT_RATE = 48000
CACHE_VERSION = 2


def file_hash(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def current_recording(recording, timings, source):
    try:
        data = json.loads(timings.read_text(encoding='utf-8'))
        return (isinstance(data, dict) and data.get('source') == source['source']
                and data.get('cast') == source['cast']
                and isinstance(data.get('cues'), list) and len(data['cues']) == len(source['sentences'])
                and data.get('audio') == file_hash(recording)[:12])
    except (FileNotFoundError, ValueError):
        return False


class SentenceCache:
    def __init__(self, args):
        # Only reuse PCM produced by the same models and speech engine settings.
        signature = json.dumps([
            CACHE_VERSION, SAMPLE_RATE, LANGUAGE,
            file_hash(args.model), file_hash(args.voices),
            *[version(name) for name in ('kokoro-onnx', 'onnxruntime', 'phonemizer', 'espeakng-loader', 'numpy')],
        ])
        self.directory = args.cache_dir / hashlib.sha256(signature.encode()).hexdigest()
        self.directory.mkdir(parents=True, exist_ok=True)
        self.model = args.model
        self.voices = args.voices
        self.threads = args.threads
        self.narrator = None
        self.reused = 0
        self.generated = 0

    def get(self, piece, paragraph):
        text, voice = piece['text'], piece['voice']
        speed = piece.get('speed', 1.0)
        # Keep original cached narrator takes; different deliveries must never reuse one another.
        cache_key = voice + '\0' + text if speed == 1.0 else f'{voice}\0speed={speed}\0{text}'
        digest = hashlib.sha256(cache_key.encode('utf-8')).hexdigest()
        path = self.directory / (digest + '.pcm.z')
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
            settings.intra_op_num_threads = self.threads
            settings.log_severity_level = 3
            session = ort.InferenceSession(str(self.model), settings, providers=['CPUExecutionProvider'])
            self.narrator = Kokoro.from_session(session, str(self.voices))

        samples, rate = self.narrator.create(text, voice=voice, lang=LANGUAGE, speed=speed)
        if rate != SAMPLE_RATE or not samples.size or not np.all(np.isfinite(samples)) or not np.any(samples):
            raise ValueError(f'No usable narration for paragraph {paragraph + 1}.')
        samples = np.array(samples, dtype=np.float32, copy=True)
        active = samples[np.abs(samples) > 0.012]
        if active.size:
            speech_level = np.sqrt(np.mean(active ** 2))
            samples *= min(10 ** (5 / 20), 0.85 / np.max(np.abs(samples)), 0.12 / speech_level)
        fade_length = min(round(SAMPLE_RATE * 0.006), samples.size // 2)
        if fade_length:
            fade = np.linspace(0, 1, fade_length, dtype=np.float32)
            samples[:fade_length] *= fade
            samples[-fade_length:] *= fade[::-1]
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


def previous_positions(timings, source):
    try:
        old = json.loads(timings.read_text(encoding='utf-8'))
        if old['source'] == source['source']:
            previous = {old['audio']: [[cue[0], cue[1]] for cue in old['cues']], **old.get('previous', {})}
            return dict(list(previous.items())[:3])
    except (FileNotFoundError, KeyError, ValueError, TypeError):
        pass
    return {}


def encode(source, recording, timings, cache, previous):
    cues = []
    offset = 0
    with subprocess.Popen([
        'ffmpeg', '-hide_banner', '-loglevel', 'error', '-f', 's16le', '-ar', str(SAMPLE_RATE),
        '-ac', '1', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', str(BIT_RATE), str(recording),
    ], stdin=subprocess.PIPE) as encoder:
        for line in source['sentences']:
            cues.append([round(offset / SAMPLE_RATE, 3), line['paragraph'], line['start'], line['end']])
            for i, piece in enumerate(line['pieces']):
                if i:
                    transition = round(line.get('transition', 0.08) * SAMPLE_RATE)
                    encoder.stdin.write(bytes(transition * 2))
                    offset += transition
                pcm = cache.get(piece, line['paragraph'])
                encoder.stdin.write(pcm)
                offset += len(pcm) // 2
            silence = round(line['pause'] * SAMPLE_RATE)
            encoder.stdin.write(bytes(silence * 2))
            offset += silence
        encoder.stdin.close()
        if encoder.wait() != 0:
            raise RuntimeError('FFmpeg could not encode the recording.')

    duration = offset / SAMPLE_RATE
    verify_encoding(recording, duration)
    audio = file_hash(recording)[:12]
    data = {'source': source['source'], 'cast': source['cast'], 'audio': audio, 'cues': cues}
    previous.pop(audio, None)
    if previous:
        data['previous'] = previous
    timings.write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8')
    return duration


def build(args):
    target = [args.book, str(args.chapter)]
    draft = [str(args.draft)] if args.draft else []
    narration = [*CHAPTERS, 'narration', *target, *draft]
    source = json.loads(subprocess.check_output(narration))
    if not source['sentences']:
        raise ValueError('This chapter has no prose to narrate.')

    book_dir = Path() if args.book == 'faceless-mask' else Path(args.book)
    directory = ROOT / book_dir / 'audio'
    name = f'chapter-{args.chapter:03d}'
    recording = directory / f'{name}.mp3'
    timings = directory / f'{name}.json'

    if not args.rebuild and current_recording(recording, timings, source):
        print(f'{name}: narration is up to date.', flush=True)
    else:
        cache = SentenceCache(args)
        output = args.stage / book_dir / 'audio' if args.stage else directory
        output.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=output, prefix='.render-') as folder:
            staged_recording = Path(folder) / recording.name
            staged_timings = Path(folder) / timings.name
            duration = encode(source, staged_recording, staged_timings, cache, previous_positions(timings, source))
            if json.loads(subprocess.check_output(narration))['cast'] != source['cast']:
                raise ValueError('The prose or cast changed during rendering. Run the command again.')
            staged_recording.replace(output / recording.name)
            staged_timings.replace(output / timings.name)
        print(f'{args.book} {name}: {cache.generated} clips generated, {cache.reused} reused, {duration:.1f} seconds.', flush=True)

    if not args.stage:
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
    parser.add_argument('--stage', type=Path, help='write generated files to a separate build directory')
    parser.add_argument('--threads', type=int, default=2, help='CPU threads used by the speech engine')
    parser.add_argument('--model', type=Path, default=model_dir / 'kokoro-v1.0.int8.onnx')
    parser.add_argument('--voices', type=Path, default=model_dir / 'voices-v1.0.bin')
    parser.add_argument('--cache-dir', type=Path, default=cache_dir)
    try:
        args = parser.parse_args()
        if args.threads < 1 or (args.stage and args.draft):
            parser.error('Use a positive thread count and use either --stage or --draft.')
        build(args)
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        parser.exit(1, f'{error}\n')
