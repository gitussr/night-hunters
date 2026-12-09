"""Beat / energy analysis of the trailer soundtrack.

Usage: python -I analyze_music.py <mp3> <out.json>
Writes tempo, beats, downbeats, onsets, an RMS energy curve (10 Hz),
low-band (kick/bass) energy, and detected sections / big transients.
"""
import json
import sys

import librosa
import numpy as np

src, out = sys.argv[1], sys.argv[2]
y, sr = librosa.load(src, sr=22050, mono=True)
dur = len(y) / sr
hop = 512

# tempo + beats (no fixed BPM assumed: also report local tempo)
onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr, hop_length=hop, units="frames")
beat_t = librosa.frames_to_time(beats, sr=sr, hop_length=hop)
local_tempo = librosa.feature.tempo(onset_envelope=onset_env, sr=sr, hop_length=hop, aggregate=None)
lt_t = librosa.frames_to_time(np.arange(len(local_tempo)), sr=sr, hop_length=hop)

# onsets
onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr, hop_length=hop, units="time", backtrack=False)
on_str = [float(onset_env[librosa.time_to_frames(t, sr=sr, hop_length=hop)]) for t in onsets]

# energy curves at 10 Hz
S = np.abs(librosa.stft(y, n_fft=2048, hop_length=hop))
freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)
rms = librosa.feature.rms(S=S, frame_length=2048)[0]
low = S[freqs < 150].sum(axis=0)
high = S[freqs > 4000].sum(axis=0)
ft = librosa.frames_to_time(np.arange(S.shape[1]), sr=sr, hop_length=hop)
grid = np.arange(0, dur, 0.1)
def resample(v):
    v = np.interp(grid, ft, v)
    return (v / (v.max() + 1e-9)).round(3).tolist()

# downbeats: pick the beat phase (of 4) with the most low-band energy
low_at_beats = np.interp(beat_t, ft, low)
phase = int(np.argmax([low_at_beats[p::4].sum() for p in range(4)]))
downbeats = beat_t[phase::4]

# sections via agglomerative segmentation on chroma+mfcc
feat = np.vstack([
    librosa.feature.mfcc(y=y, sr=sr, hop_length=hop, n_mfcc=13),
    librosa.feature.chroma_stft(S=S**2, sr=sr),
])
feat = librosa.util.sync(feat, beats, aggregate=np.median)
k = 10
bounds = librosa.segment.agglomerative(feat, k)
bound_t = sorted(set([0.0] + [float(beat_t[min(b, len(beat_t) - 1)]) for b in bounds[1:]] + [dur]))

# big transients: strongest onsets with a jump in low energy
env_t = librosa.frames_to_time(np.arange(len(onset_env)), sr=sr, hop_length=hop)
lowN = low / (low.max() + 1e-9)
impacts = []
for t, s in zip(onsets, on_str):
    i = np.searchsorted(ft, t)
    before = lowN[max(0, i - 20):i].mean() if i > 0 else 0
    after = lowN[i:i + 10].max() if i < len(lowN) else 0
    impacts.append((float(t), float(s), float(after - before)))
impacts.sort(key=lambda r: -(r[1] * (0.5 + max(r[2], 0))))

def sect_energy(a, b):
    m = (grid >= a) & (grid < b)
    r = np.interp(grid, ft, rms)
    return float(r[m].mean() / rms.max()) if m.any() else 0

data = {
    "file": src.replace("\\", "/").split("/")[-1],
    "duration": round(dur, 3),
    "tempo_bpm": round(float(np.atleast_1d(tempo)[0]), 2),
    "local_tempo": {"t": lt_t[::43].round(2).tolist(), "bpm": local_tempo[::43].round(1).tolist()},
    "beats": beat_t.round(3).tolist(),
    "downbeats": downbeats.round(3).tolist(),
    "onsets": [{"t": round(float(t), 3), "s": round(s, 2)} for t, s in zip(onsets, on_str)],
    "impacts_top": [{"t": round(t, 3), "s": round(s, 2), "lowJump": round(j, 3)} for t, s, j in impacts[:40]],
    "sections": [{"start": round(a, 2), "end": round(b, 2), "energy": round(sect_energy(a, b), 3)}
                 for a, b in zip(bound_t[:-1], bound_t[1:])],
    "energy_10hz": {"rms": resample(rms), "low": resample(low), "high": resample(high)},
}
with open(out, "w") as f:
    json.dump(data, f, indent=1)

print("duration", data["duration"], "tempo", data["tempo_bpm"], "beats", len(beat_t))
print("local tempo", list(zip(data["local_tempo"]["t"], data["local_tempo"]["bpm"])))
print("sections:")
for s in data["sections"]:
    print("  ", s)
print("top impacts:", [(d["t"], d["s"], d["lowJump"]) for d in data["impacts_top"][:20]])
r = data["energy_10hz"]["rms"]
lo = data["energy_10hz"]["low"]
print("rms per second:")
for sec in range(0, int(dur)):
    print(f"{sec:4d} rms {np.mean(r[sec*10:sec*10+10]):.2f} low {np.mean(lo[sec*10:sec*10+10]):.2f} " + "#" * int(40 * np.mean(r[sec*10:sec*10+10])))
