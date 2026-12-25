"""Speech to text for the note taker. Free, on this machine only (faster-whisper on the CPU).

The bot hands over a piece of speech and gets a ticket back at once, so it can leave a meeting at any moment.
The speech waits in memory, is turned into text in order, and is dropped. No code here writes a file,
and nothing that was said is ever logged.

STT_WHEN=live   the model stays loaded and works during the meeting (server).
STT_WHEN=after  speech only waits in memory during the meeting; the model is loaded when the meeting is over (8 GB laptop).
"""
import ctypes, gc, io, json, os, re, threading, time, wave
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

from glossary import prompt, spell

MODEL = os.environ.get('STT_MODEL', '/models/turbo')
LANGS = [x for x in os.environ.get('STT_LANGUAGES', 'en,hi').split(',') if x]
AFTER = os.environ.get('STT_WHEN', 'live') == 'after'
THREADS = int(os.environ.get('STT_THREADS') or 0) or max(2, (os.cpu_count() or 2) // 2)
LIMIT = 4 * 1024 * 1024  # about 2 minutes of sound in one piece
MAX_WAIT_S = 4 * 3600  # never hold more than 4 hours of speech: 2 bytes x 16,000 a second = about 115 MB an hour
cond = threading.Condition()
waiting: 'OrderedDict[str, np.ndarray]' = OrderedDict()  # ticket -> sound (16-bit), in memory only
texts: dict = {}  # ticket -> {'text', 'language'}, until the helper has collected it
words, working, last, go, model = '', None, 0, not AFTER, None
stats = {'pieces': 0, 'sound_s': 0.0, 'work_s': 0.0, 'unclear': 0}


def tidy():
    """Gives unused memory back. Loading the model leaves about 1 GB behind otherwise."""
    gc.collect()
    try: ctypes.CDLL('libc.so.6').malloc_trim(0)
    except OSError: pass


def load():
    global model
    if model is None:
        from faster_whisper import WhisperModel
        model = WhisperModel(MODEL, device='cpu', compute_type='int8', cpu_threads=THREADS); tidy()


def unload():
    global model
    if model is not None: model.model.unload_model(); model = None; tidy()


def parts(body: bytes, ctype: str) -> dict:
    m = re.search(r'boundary="?([^";]+)', ctype or '')
    if not m: raise ValueError('not a form')
    out = {}
    for chunk in body.split(b'--' + m[1].encode())[1:-1]:
        head, _, data = chunk.partition(b'\r\n\r\n')
        name = re.search(rb'name="([^"]+)"', head)
        if name: out[name[1].decode()] = data[:-2]
    return out


def sound(data: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(data)) as w:  # only plain WAV: nothing that would need a helper program or a temporary file
        if w.getsampwidth() != 2 or w.getframerate() != 16000 or w.getnchannels() != 1: raise ValueError('need 16-bit 16 kHz mono WAV')
        return np.frombuffer(w.readframes(w.getnframes()), np.int16).copy()


def listen(a: np.ndarray) -> dict:
    """The language is found out again for every piece, so Hindi, English and both in one sentence work."""
    a = a.astype(np.float32) / 32768
    opt = dict(beam_size=1, vad_filter=True, vad_parameters={'min_silence_duration_ms': 400}, condition_on_previous_text=False, temperature=[0, 0.4], initial_prompt=prompt(words))
    segs, info = model.transcribe(a, **opt)
    if info.language not in LANGS:  # Hindi is often mistaken for Urdu or Nepali: keep to the team's languages
        p = dict(info.all_language_probs or [])
        segs, info = model.transcribe(a, language=max(LANGS, key=lambda x: p.get(x, 0)), **opt)
    segs = list(segs)
    # A guess is worse than nothing: silence turned into words, or the same words in a loop, is left out.
    good = [s.text.strip() for s in segs if not (s.no_speech_prob > 0.6 and s.avg_logprob < -1) and s.avg_logprob > -1.3 and s.compression_ratio < 2.4]
    return {'text': spell(' '.join(x for x in good if x)), 'language': info.language, 'unclear': len(good) < len(segs)}


def work():
    global working, go
    while True:
        with cond:
            while not (go and waiting):
                working = None
                if AFTER and go and not waiting: go = False; unload()  # all written down: the memory is free again
                cond.wait()
            k, a = next(iter(waiting.items())); working = k
        t = time.time()
        try: load()
        except Exception as e:  # not enough memory yet: the speech stays, and it is tried again
            print('model not loaded', type(e).__name__, flush=True); unload(); time.sleep(20); continue
        try: r = listen(a)
        except Exception as e: print('speech error', type(e).__name__, flush=True); r = {'text': '', 'language': None, 'unclear': True}
        with cond:
            waiting.pop(k, None)
            if working == k: texts[k] = r  # not thrown away meanwhile
            stats['pieces'] += 1; stats['sound_s'] = round(stats['sound_s'] + len(a) / 16000, 1); stats['work_s'] = round(stats['work_s'] + time.time() - t, 1); stats['unclear'] += r['unclear']
        del a; tidy()


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def send(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self.send_header('content-type', 'application/json'); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self):
        if self.path != '/health': return self.send(404, {})
        with cond: self.send(200, {'ok': True, 'when': 'after' if AFTER else 'live', 'loaded': model is not None, 'waiting': len(waiting), 'waiting_s': round(sum(map(len, waiting.values())) / 16000, 1), **stats})
    def do_POST(self):
        global words, working, last, go
        n = int(self.headers.get('content-length') or 0)
        if n > LIMIT: self.close_connection = True; return self.send(413, {'error': 'too long'})
        body = self.rfile.read(n)  # stays in memory
        if self.path == '/words':
            words = str(json.loads(body or b'{}').get('words', ''))[:400]; return self.send(200, {'ok': True})
        if self.path == '/texts':  # the helper names the tickets it already has; those are forgotten, the finished ones are given
            have = json.loads(body or b'{}').get('have', [])
            with cond:
                for k in have: texts.pop(k, None)
                return self.send(200, {'texts': texts, 'waiting': len(waiting)})
        if self.path == '/clear':  # notes thrown away, or a new meeting: forget everything
            with cond: waiting.clear(); texts.clear(); working = None; go = not AFTER
            return self.send(200, {'ok': True})
        if self.path == '/go':  # the bot has left and its browser is closed: now there is memory for the model
            with cond: go = True; cond.notify()
            return self.send(200, {'ok': True})
        if self.path != '/v1/audio/transcriptions': return self.send(404, {})
        try: a = sound(parts(body, self.headers.get('content-type'))['file'])
        except Exception: return self.send(400, {'error': 'need a 16-bit 16 kHz mono WAV'})
        with cond:
            if sum(map(len, waiting.values())) / 16000 > MAX_WAIT_S: return self.send(503, {'error': 'too far behind'})
            last += 1; k = f'speech-ticket-{last:07d}'; waiting[k] = a; cond.notify()
        d = len(a) / 16000
        self.send(200, {'text': k, 'language': 'unknown', 'duration': d, 'segments': [{'start': 0, 'end': d, 'text': k}]})


if __name__ == '__main__':
    if AFTER: assert os.path.getsize(os.path.join(MODEL, 'model.bin')) > 1.5e9, 'the model file is not complete'  # it was tried out when the image was built
    else: load(); list(model.transcribe(np.zeros(16000, np.float32), language='en')[0]); tidy()  # proves it works before saying "ready"
    threading.Thread(target=work, daemon=True).start()
    ThreadingHTTPServer((os.environ.get('STT_HOST', '0.0.0.0'), int(os.environ.get('STT_PORT', '9000'))), H).serve_forever()
