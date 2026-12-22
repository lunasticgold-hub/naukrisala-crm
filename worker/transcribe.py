#!/usr/bin/env python3
"""NaukriSala free server: speech to text with faster-whisper (open source), optional speaker labels with pyannote.
Prints JSON lines: {"progress": 0-100, "stage": "..."} while working, then one {"segments": [...], "duration": s}."""
import argparse, json, os, subprocess, sys, tempfile

p = argparse.ArgumentParser()
p.add_argument('--audio', required=True)
p.add_argument('--model', default='large-v3-turbo')
p.add_argument('--threads', type=int, default=4)
p.add_argument('--vocab', default='')
p.add_argument('--language', default='auto')   # auto | hi | en
p.add_argument('--speakers', type=int, default=0)
a = p.parse_args()

def say(**k):
    print(json.dumps(k, ensure_ascii=False), flush=True)

from faster_whisper import WhisperModel  # noqa: E402

say(progress=0, stage=f'Loading speech model ({a.model})')
model = WhisperModel(a.model, device='cpu', compute_type='int8', cpu_threads=a.threads)
prompt = 'NaukriSala team meeting in English, Hindi and Hinglish. ' + (f'Words: {a.vocab}.' if a.vocab else '')
segments, info = model.transcribe(a.audio, language=None if a.language == 'auto' else a.language, initial_prompt=prompt,
                                  vad_filter=True, word_timestamps=True, beam_size=5, condition_on_previous_text=False)
duration = info.duration or 1
out = []
for s in segments:
    words = s.words or []
    conf = sum(w.probability for w in words) / len(words) if words else float(2 ** s.avg_logprob)
    low = [w.word.strip() for w in words if w.probability < 0.5]
    out.append({'speaker': 'Speaker 1', 'start': round(s.start, 2), 'end': round(s.end, 2), 'text': s.text.strip(), 'confidence': round(conf, 3), 'low': low[:10]})
    say(progress=min(95, int(s.end / duration * 95)), stage='Transcribing on the free server', duration=int(duration))

# Speaker labels: pyannote (free, needs a free Hugging Face token with the model terms accepted). Without it, the
# whole meeting stays "Speaker 1" and the Admin can rename speakers in one tap.
hf = os.environ.get('HF_TOKEN')
if hf and out:
    try:
        say(progress=96, stage='Finding who spoke when')
        from pyannote.audio import Pipeline
        wav = tempfile.mktemp(suffix='.wav')
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', a.audio, '-ac', '1', '-ar', '16000', wav], check=True)
        pipe = Pipeline.from_pretrained('pyannote/speaker-diarization-3.1', use_auth_token=hf)
        kw = {'num_speakers': a.speakers} if 1 < a.speakers <= 8 else {}
        turns = [(t.start, t.end, lab) for t, _, lab in pipe(wav, **kw).itertracks(yield_label=True)]
        names = {}
        for seg in out:
            best, lab = 0, None
            for st, en, l in turns:
                ov = min(en, seg['end']) - max(st, seg['start'])
                if ov > best:
                    best, lab = ov, l
            if lab is not None:
                names.setdefault(lab, f'Speaker {len(names) + 1}')
                seg['speaker'] = names[lab]
        os.remove(wav)
    except Exception as e:  # keep the transcript even if speaker labels fail
        print(f'diarization skipped: {e}', file=sys.stderr)

say(segments=out, duration=duration, language=info.language)
