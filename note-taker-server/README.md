# "NaukriSala Notes": the server that joins Google Meet

It joins a meeting as a visible guest, muted, listens, and sends **only text** to the CRM. Cost ₹0: open-source software on a free server.

| Part | What it is |
|---|---|
| `bot` | [Vexa](https://github.com/Vexa-ai/vexa) v0.12.28 (Apache-2.0, commit `f1a62fbb`), only its meeting bot, plus our helper `agent/agent.mjs` |
| `stt` | [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT) with the large-v3-turbo model, on the CPU |
| `redis` | passes messages between them, in memory |

## No recording: how it is made sure
1. `recordingEnabled: false`, **and** `captureSignalEnabled: false`. The second one matters: Vexa saves a raw sound "tape" by default, and `RECORDING_ENABLED=false` does not switch that off.
2. Vexa's storage, database and upload services are not installed. The bot gets no upload address.
3. Every container is read-only. Scratch space is memory, wiped after each meeting (Vexa takes pictures of the join page there). No volumes, no swap, no crash dumps.
4. `stt` accepts sound in a request, keeps it in memory until it is text, and has no internet access. Vexa's own speech service is not used: it can write temporary sound files.
5. After a meeting run `./prove-no-sound.sh`.

## Changes to Vexa (`open-join.patch`)
- Removed the parts that make the browser look like a person (stealth plugin, false graphics card, hidden automation, imitated mouse). The note taker joins openly. If Google asks it to prove it is a person, it leaves and the CRM says so.
- Google Meet uses Vexa's "cut long speech at a quiet moment" rule, as Zoom does. Without it, long speech could be dropped.

## Set up (Ubuntu 22.04/24.04, 2 CPU cores, 8 GB memory or more; ARM or Intel)
1. Install Docker: https://docs.docker.com/engine/install/ubuntu/
2. `git clone https://github.com/lunasticgold-hub/naukrisala-crm && cd naukrisala-crm/note-taker-server`
3. `cp .env.example .env && chmod 600 .env`, then put in the CRM's publishable key and the server key (CRM → Settings → Note taker → **Make server key**). Never send the server key in a chat.
4. `docker compose up -d --build` (the first time 15–30 minutes)
5. CRM → Settings → Note taker: three green ticks, then **Switch on**.

No port has to be opened: the server calls the CRM, nobody calls the server.
On a Windows laptop (for a test only): install Docker Desktop, then open `START-ON-WINDOWS.bat`. The laptop must stay on and awake. `STOP-ON-WINDOWS.bat` stops it.

## When something breaks
- The CRM checks every day and tells the Admin. State: Settings → Note taker. Log: `docker compose logs bot --tail 50` (no names, links or words from meetings are in it).
- "Google Meet's page looks different": Google changed Meet. A newer Vexa is needed.

## New Vexa version
Change `VEXA_COMMIT` and `VEXA_VERSION` in `agent/Dockerfile`. The build stops if `open-join.patch` does not fit. Read the new version for anything that saves sound (`grep -rn "captureSignal\|recordingEnabled\|/tmp"`), test one meeting, run `./prove-no-sound.sh`.

## Speed and memory
| `STT_WHEN` | During the call | Text ready |
|---|---|---|
| `live` (12 GB or more) | model loaded, about 1.5 GB | a little after it is said |
| `after` (chosen by itself on an 8 GB laptop) | speech waits in memory: about 115 MB for each hour of speech, up to 4 hours | after the call |

In both modes the same large model is used, and it needs up to 2.4 GB for a moment while it loads. In `after` mode that happens only when the bot's browser is closed. If the computer is switched off or sleeps before the text is ready, the waiting speech is lost, because it is never saved to disk; the CRM then says so.
On 2 cores each piece of speech (up to 24 seconds) takes 10–16 seconds to write down. `STT_THREADS` sets the cores (0 = half of them).

## Hindi and English
The language is found out again for every piece of speech. `stt/glossary.py` holds NaukriSala's own words and names; the words in CRM → Settings → Note taker are added to them.
