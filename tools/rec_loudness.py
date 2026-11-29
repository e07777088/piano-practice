"""从原曲录音算每小节响度（给 tools/dynamics.py 用）
需要: pip install librosa；fluidsynth 把曲谱 MIDI 合成成 syn.wav，录音转成 rec.wav（单声道 22050Hz）
做法: 合成音频和录音做色度 DTW 对齐 -> 找到每小节在录音里的位置 -> 算 A 计权响度（取 75 分位, dB）
用法: 在放着 rec.wav、syn.wav 的目录运行，输出 bar_loud.json
"""
import librosa, numpy as np, json
SR=22050; H=1024
rec,_=librosa.load('rec.wav',sr=SR); syn,_=librosa.load('syn.wav',sr=SR)
C=lambda y: librosa.feature.chroma_cqt(y=y,sr=SR,hop_length=H)
A=C(syn); B=C(rec)
D,wp=librosa.sequence.dtw(X=A,Y=B,metric='cosine'); wp=wp[::-1]
song=json.load(open('/mnt/project-files/practice-web/songs/yuandai.json'))
bars=song['bars']; starts=[b['t'] for b in bars]; ends=starts[1:]+[song['duration']]
fr=lambda t:int(t*SR/H)
amap={}
for i,j in wp: amap.setdefault(i,[]).append(j)
rms=librosa.feature.rms(y=rec,frame_length=2048,hop_length=H)[0]
# 感知响度近似: 用 A 计权的频谱能量
S_=np.abs(librosa.stft(rec,n_fft=2048,hop_length=H))**2
freqs=librosa.fft_frequencies(sr=SR,n_fft=2048)
aw=librosa.A_weighting(freqs)
loud=10*np.log10((S_*10**(aw[:,None]/10)).sum(0)+1e-10)
out=[]
for b,s,e in zip(bars,starts,ends):
    js=[j for i in range(fr(s),max(fr(s)+1,fr(e))) for j in amap.get(i,[])]
    j0,j1=min(js),max(js)+1
    L=loud[j0:j1]
    out.append(dict(n=b['n'],rec_t=round(j0*H/SR,2),db=round(float(np.percentile(L,75)),2)))
json.dump(out,open('bar_loud.json','w'))
db=np.array([o['db'] for o in out]); print('range',db.min(),db.max())
print(' '.join(f"{o['n']}:{o['db']-db.max():.0f}" for o in out))
print('rec times', out[0]['rec_t'], out[50]['rec_t'], out[-1]['rec_t'], len(rec)/SR)
