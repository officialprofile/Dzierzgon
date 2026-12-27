"""Voices of animals and of running water, cut from free recordings -> public/voices, with a list of their authors. Needs ffmpeg."""
import re, subprocess, time, urllib.request
from pathlib import Path
import numpy as np
from scipy import signal
from config import RAW

OUT, RATE, LOOP = Path(__file__).parent.parent / 'public/voices', 24000, 40
FREESOUND, INAT, COMMONS, XENO = 'https://freesound.org/s/%s/', 'https://static.inaturalist.org/sounds/%s', 'https://commons.wikimedia.org/wiki/Special:FilePath/%s', 'https://xeno-canto.org/sounds/uploaded/%s'
YLE, EA, BY = ('YleArkisto', 'CC BY 4.0'), ('E. A.', 'CC BY 4.0'), 'CC BY 4.0'
# Recorded in Poland where there was a choice, then in the countries around it. Whole phrases with their own silences, not single calls.
# kind: [(recording, page, author, licence, (lowest, highest tone in Hz), [(from, to) in seconds])]
VOICES = {
    'lark': [(INAT % '230925.mp3', None, 'Sylvester Kociniak', BY, (1800, 9000), [(6, 14.8)]), (INAT % '1496154.wav', None, 'Paweł Sadkowski', 'CC0', (1800, 9000), [(12, 27)])],
    'yellowhammer': [(INAT % '1947559.m4a', None, 'aga_l_', BY, (2500, 10000), [(30, 39)]), (INAT % '2022020.m4a', None, 'aga_l_', BY, (2500, 10000), [(0, 12)])],
    'corncrake': [(INAT % '1981601.m4a', None, 'Demian Hiß', BY, (1500, 9000), [(0, 14)]), (INAT % '1976397.mp3', None, 'oskar0710', BY, (1500, 9000), [(0, 9)])],
    'crane': [(INAT % '1813523.wav', None, 'prmtl', BY, (500, 4500), [(3, 18)]), (INAT % '2153022.m4a', None, 'aga_l_', BY, (500, 4500), [(9, 24)])],
    'buzzard': [('https://xeno-canto.org/sounds/uploaded/CDGCKQPQPG/XC1175004-260712_0914_Buteo_buteo.mp3', 'https://xeno-canto.org/1175004', 'Alvaro Ortiz Troncoso', 'CC BY-SA 4.0', (1100, 6000), [(30, 36)]), ('https://xeno-canto.org/sounds/uploaded/CDGCKQPQPG/XC1174999-260712_0912_Buteo_buteo.mp3', 'https://xeno-canto.org/1174999', 'Alvaro Ortiz Troncoso', 'CC BY-SA 4.0', (1100, 6000), [(36, 42)])],
    'geese': [(INAT % '1748639.wav', None, 'tobijw', BY, (350, 5000), [(0, 18)]), ('https://xeno-canto.org/sounds/uploaded/NXQKEWVNBN/XC1048108-2025-10-14.wav', 'https://xeno-canto.org/1048108', 'Christian Kahle', 'CC0', (350, 5000), [(0, 15)])],
    'roe': [(INAT % '1470453.wav', None, 'Bartosz Czołczyński', 'CC0', (550, 3600), [(2.2, 9)]), (INAT % '1144775.mpga', None, 'K.P.', BY, (550, 3600), [(18.8, 25.5)])],
    'frog': [(INAT % '334150.mp3', None, 'Christoph Moning', BY, (350, 5000), [(6.5, 24)]), (INAT % '1467054.wav', None, 'Jono', BY, (350, 5000), [(11, 29)])],
    'toad': [(INAT % '2000309.mp3', None, 'Maciej Boenisch', BY, (400, 780), [(0.5, 17.8)]), (INAT % '1988607.m4a', None, 'Hubert', 'CC0', (400, 780), [(0, 10.4)])],
    'reedwarbler': [(INAT % '2019918.m4a', None, 'aga_l_', BY, (900, 9000), [(3, 19)]), ('https://xeno-canto.org/sounds/uploaded/NXQKEWVNBN/XC1149033-2026-06-23c.wav', 'https://xeno-canto.org/1149033', 'Christian Kahle', 'CC0', (900, 9000), [(0, 15)])],
    'nightingale': [(INAT % '218324.mp3', None, 'Sylvester Kociniak', BY, (900, 9000), [(12, 27)]), (INAT % '1964706.m4a', None, 'Demian Hiß', BY, (900, 9000), [(21, 36)])],
    'eagle': [(INAT % '1809174.mp3', None, 'Thorsten Hackbarth', BY, (550, 5000), [(15, 30)])],
    'stork': [('https://xeno-canto.org/sounds/uploaded/SEIQHUBHAF/XC824502-White-Stork-%282%29.mp3', 'https://xeno-canto.org/824502', 'Pascal Christe', 'CC BY-SA 4.0', (450, 7000), [(0, 9)])],
    'swallow': [(INAT % '1023743.m4a', None, 'aga_l_', BY, (1800, 10000), [(0, 15)])],
    'sparrow': [(INAT % '1060498.wav', None, 'Paweł Sadkowski', 'CC0', (1500, 9500), [(0, 15)]), (INAT % '2143976.wav', None, 'Andrew Skotnicki', BY, (1500, 9500), [(27, 42)])],
    'dove': [(INAT % '968846.m4a', None, 'aga_l_', BY, (330, 1400), [(21, 36)]), (INAT % '1837557.m4a', None, 'aga_l_', BY, (330, 1400), [(9, 21)])],
    'starling': [(INAT % '2046581.wav', None, 'Aurelijus Narbutas', BY, (800, 9500), [(3, 9)]), ('https://xeno-canto.org/sounds/uploaded/NXQKEWVNBN/XC1000026-2025-05-20.wav', 'https://xeno-canto.org/1000026', 'Christian Kahle', 'CC0', (800, 9500), [(0, 15)])],
    'wagtail': [(INAT % '1985842.mp3', None, 'Piotr Panek', BY, (2000, 10500), [(0, 9)])],
    'blackbird': [(INAT % '1360080.wav', None, 'gdzietakpieknie', BY, (1200, 8500), [(0, 15)]), (INAT % '1855482.m4a', None, 'aga_l_', BY, (1200, 8500), [(6, 21)])],
    'chiffchaff': [(INAT % '1345501.mp3', None, 'oskar0710', BY, (2500, 9500), [(3, 18)])],
    'blackcap': [(INAT % '1951691.m4a', None, 'aga_l_', BY, (1500, 9000), [(0, 15)])],
    'tit': [(INAT % '1798931.m4a', None, 'aga_l_', BY, (2000, 9500), [(0, 15)]), (INAT % '1304798.wav', None, 'gdzietakpieknie', BY, (2000, 9500), [(0, 9)])],
    'oriole': [(INAT % '1951689.m4a', None, 'aga_l_', BY, (850, 5000), [(0.9, 3)])],
    'pigeon': [(INAT % '1861271.mp3', None, 'valentinkempf', 'CC0', (240, 1200), [(0, 12)])],
    'jay': [(INAT % '1132797.m4a', None, 'aga_l_', BY, (700, 8500), [(0, 15)]), (INAT % '1598224.wav', None, 'Paweł Sadkowski', 'CC0', (700, 8500), [(6, 21)])],
    'robin': [(INAT % '1821601.m4a', None, *EA, (2000, 11000), [(1, 18)]), (INAT % '1811723.m4a', None, *EA, (2000, 11000), [(.6, 14.8)])],
    'thrush': [(INAT % '1871617.m4a', None, *EA, (1500, 9000), [(0, 14.5)]), (INAT % '1822674.m4a', None, *EA, (1700, 11000), [(5.4, 20.6)])],
    'wren': [(INAT % '1896109.m4a', None, *EA, (2600, 11000), [(15, 30)]), (INAT % '1795165.m4a', None, *EA, (2600, 11000), [(7.4, 13.4)])],
    'chaffinch': [(INAT % '621703.m4a', 152022474, 'Vlasta Loya', 'CC0', (1500, 11000), [(12.5, 25.6)]), (INAT % '23322.wav', 13639116, None, 'CC0', (1700, 11000), [(1.3, 13.8)])],
    'cuckoo': [(INAT % '1880353.wav', None, 'Gerhard Josip Majewski', 'CC0', (300, 1500), [(0, 6)]), (FREESOUND % 352125, None, *YLE, (280, 1300), [(3.6, 13.4)])],
    'woodpecker': [(INAT % '897259.m4a', 199291898, *EA, (400, 9000), [(9.7, 11.8)])],
    'raven': [(INAT % '1630682.m4a', 312715574, 'aga_l_', BY, (350, 5000), [(1.9, 9.2), (11.9, 23.9)])],
    'owl': [(FREESOUND % 243806, None, *YLE, (400, 5000), [(.3, 7.6)]), (XENO % 'XCSVSMRFGI/XC1093349-b9e48e8a305e416ab02cfb8b1b573bf7.mp3', 'https://xeno-canto.org/1093349', 'Thibault Noirot', 'CC0', (500, 6000), [(2.5, 16.6)])],
    'deer': [(INAT % '1718954.wav', None, 'Patrascu Lucian-Marius', 'CC0', (90, 5000), [(2.3, 14.4), (26.1, 34)]), (INAT % '1714554.wav', None, 'Patrascu Lucian-Marius', 'CC0', (90, 5000), [(23.8, 32.4)])],
    'fox': [(INAT % '2037695.wav', 374451863, 'Tommy Andriollo', 'CC BY 4.0', (500, 8000), [(.05, .95), (2.05, 2.95), (5.05, 5.95)]), (INAT % '1793764.mp3', 341566866, 'Andrejus Gaidamavičius', 'CC BY 4.0', (500, 8000), [(.3, 2.45)])]
}
STREAM = FREESOUND % 841365, 'potok Bystra w Zakopanem, GirlWithSoundRecorder', 'CC0', 8       # from this second on

# Steps on every kind of ground, all of them CC0 from Freesound: (recording, author, from, to in seconds, lowest tone in Hz).
STEPS = {
    'grass': (852318, 'soundandmelodies', 0, 67, 80), 'forest': (437455, 'devy32', 0, 80, 170), 'gravel': (750797, 'simonjeffery13', 0, 37, 110),
    'rock': (770085, 'Vrymaa', 0, 16, 80), 'snow': (719624, 'msimmonsvoice', 0, 56, 90), 'ice': (732880, 'SoundsLikeYukon', 0, 12, 90),
    'wade': (861369, 'ChristopherJngs', 0, 8.8, 90), 'floor': (565716, 'ralph.whitehead', 0, 59, 60)
}
SLOT, PACES = .6, 8      # every step has its own SLOT seconds in the file and begins a twentieth of a second into it

def fetch(url):
    """The recording as a file in RAW; a page of Freesound leads to its mp3."""
    file = Path(RAW) / 'voices' / re.sub(r'\W+', '_', url.split('//')[1])
    if not file.exists():
        get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60).read()
        data = get(url)
        if 'freesound' in url: data = get(re.search(rb'https://cdn\.freesound\.org/previews/\d+/\d+_\d+-[lh]q\.mp3', data)[0].decode().replace('-lq', '-hq'))
        file.parent.mkdir(exist_ok=True)
        file.write_bytes(data)
        time.sleep(4)
    return file

def clip(sound, start, end, band):
    part = sound[int(start * RATE):int(end * RATE)]
    part = signal.sosfiltfilt(signal.butter(2, (band[0], min(band[1], RATE * .48)), 'bandpass', fs=RATE, output='sos'), part)
    # A soft beginning and end; the loudest tenth of a second is equally loud in every clip.
    rise, fall = int(min(.3, (end - start) * .05) * RATE), int(min(1, (end - start) * .2) * RATE)
    part[:rise] *= np.linspace(0, 1, rise)
    part[-fall:] *= np.linspace(1, 0, fall) ** 2
    loud = np.sqrt(signal.fftconvolve(part ** 2, np.ones(RATE // 10) / (RATE // 10), 'valid').max())
    return part * min(.2 / loud, .95 / np.abs(part).max())

def loop(sound, start):
    """LOOP seconds that run on into themselves, with a tenth of a second more at both ends, where mp3 keeps its padding."""
    n, over, edge = LOOP * RATE, 3 * RATE, RATE // 10
    part = signal.sosfiltfilt(signal.butter(2, 60, 'highpass', fs=RATE, output='sos'), sound[int(start * RATE):int(start * RATE) + n + over])
    k = np.linspace(0, np.pi / 2, over)
    part[:over] = part[:over] * np.sin(k) + part[n:] * np.cos(k)
    part = part[:n] * .1 / part[:n].std()
    return np.concatenate([part[-edge:], part, part[:edge]])

def paces(sound, start, end, low):
    """PACES single steps, equally loud, one after another. Those that shuffle or crack sharply are the last choice."""
    x = signal.sosfiltfilt(signal.butter(2, low, 'highpass', fs=RATE, output='sos'), sound[int(start * RATE):int(end * RATE)])
    hop, lead = RATE // 200, RATE // 20
    level = np.sqrt(np.maximum(signal.fftconvolve(x ** 2, np.ones(4 * hop) / (4 * hop), 'same'), 0))[::hop]
    beats, _ = signal.find_peaks(level, height=np.percentile(level, 97) * .3, distance=80)
    found = []
    for before, beat, after in zip([-200, *beats], beats, [*beats[1:], len(level) + 200]):
        # From the quiet before the heel to the quiet after the toes, or to the next step.
        rise = beat - np.argmax(level[max(0, beat - 40):beat + 1][::-1] < level[beat] * .15) if (level[max(0, beat - 40):beat + 1] < level[beat] * .15).any() else beat - 25
        stop = min(rise + int((SLOT - .06) * 200), after - 12)
        if rise < 2 or stop - rise < 60 or stop >= len(level): continue
        found.append((abs(np.log(level[beat] / np.median(level[beats]))) + 3 * (level[stop] + level[rise]) / level[beat] + .02 * (beat - rise), rise, stop))
    def loudest(part, seconds): return np.sqrt(np.maximum(signal.fftconvolve(part ** 2, np.ones(int(RATE * seconds)) / int(RATE * seconds), 'same'), 0))
    found = [(bad + np.log(loudest(x[a * hop:b * hop], .003).max() / loudest(x[a * hop:b * hop], .1).max()), a, b) for bad, a, b in found]
    out = np.zeros(int(PACES * SLOT * RATE))
    for k, (_, rise, stop) in enumerate(sorted(sorted(found)[:PACES], key=lambda f: f[1])):
        part = x[rise * hop:stop * hop].copy()
        part[:120] *= np.linspace(0, 1, 120)
        fall = int(len(part) * .45)
        part[-fall:] *= np.cos(np.linspace(0, np.pi / 2, fall)) ** 2
        # The crack of a twig or a pebble is pressed down towards the rest of the step.
        part *= np.minimum(1, 2 * loudest(part, .1).max() / (loudest(part, .003) + 1e-6)) ** .8
        at = int(k * SLOT * RATE) + lead
        out[at:at + len(part)] = part * min(.14 / loudest(part, .1).max(), .9 / np.abs(part).max())
    return out, len(found)

def steps():
    credits = []
    for ground, (number, author, start, end, low) in STEPS.items():
        sound, count = paces(read(FREESOUND % number), start, end, low)
        write(f'step_{ground}', sound)
        credits.append(f'step_{ground}.mp3: {author}, CC0, {FREESOUND % number}')
        print('step', ground, count)
    return credits

def read(url):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', fetch(url), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)

def write(name, sound):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-b:a', '48k', OUT / f'{name}.mp3'], input=sound.astype(np.float32).tobytes(), check=True)

if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    for old in OUT.glob('*.mp3'): old.unlink()
    credits = ['Głosy zwierząt, szum wody i kroki to fragmenty tych nagrań, przefiltrowane i z wyrównaną głośnością.', 'Fragmenty nagrań na licencji CC BY-SA są udostępnione na tej samej licencji.', '']
    for kind, recordings in VOICES.items():
        count = 0
        for url, page, author, licence, band, cuts in recordings:
            sound, names = read(url), []
            for start, end in cuts:
                count += 1
                names.append(f'{kind}{count}.mp3')
                write(f'{kind}{count}', clip(sound, start, end, band))
            number = re.search(r'inaturalist.org/sounds/(\d+)', url)
            where = page if isinstance(page, str) else f'https://www.inaturalist.org/observations/{page}' if page else f'https://www.inaturalist.org/sounds/{number[1]}' if number else url
            credits.append(f'{", ".join(names)}: {author or "autor anonimowy"}, {licence}, {where}')
        print(kind, count)
    write('stream', loop(read(STREAM[0]), STREAM[3]))
    credits.append(f'stream.mp3: {STREAM[1]}, {STREAM[2]}, {STREAM[0]}')
    credits += steps()
    (OUT / 'autorzy.txt').write_text('\n'.join(credits) + '\n')
