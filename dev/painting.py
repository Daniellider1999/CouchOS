"""Makes an animated painting for the wallpaper menu (engine: ui/loops.js) from one or two short films.

    python dev/painting.py NAME "Title" calm.mp4 [big.mp4]  [--folder DIR] [--rate 24]

calm.mp4 loops all the time; big.mp4 (optional) is played every now and then. Every film must end on the picture it starts
with, and both must share that picture. A few seconds are enough: 8 s at 24 pictures a second take about 340 MB on the disk
and in graphics memory. Needs ffmpeg, and: pip install numpy opencv-python pillow
"""
import argparse, glob, gzip, json, os, re, subprocess, tempfile
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import cv2, numpy as np
from PIL import Image
W, H, FW, FH = 2048, 1152, 320, 180
LUMA = np.array([.2126, .7152, .0722], np.float32)


def bc4(a):  # one channel in blocks of 4 x 4, the way the graphics chip reads it (BC4)
    h, w = a.shape
    b = a.reshape(h // 4, 4, w // 4, 4).transpose(0, 2, 1, 3).reshape(-1, 16).astype(np.float32)
    hi, lo = np.ceil(b.max(1)), np.floor(b.min(1))
    lo = np.where(hi == lo, np.maximum(lo - 1, 0), lo)
    hi = np.where(hi == lo, hi + 1, hi)
    q = np.clip(np.rint((hi[:, None] - b) / (hi - lo)[:, None] * 7), 0, 7).astype(np.uint64)
    idx = np.where(q == 0, 0, np.where(q == 7, 1, q + 1)).astype(np.uint64)
    v = hi.astype(np.uint64) | (lo.astype(np.uint64) << np.uint64(8))
    for k in range(16):
        v |= idx[:, k] << np.uint64(16 + 3 * k)
    return v.astype('<u8')


def picture(f):
    a = np.asarray(Image.open(f).convert('RGB').resize((W, H), Image.LANCZOS)).astype(np.float32)
    s = a.reshape(H // 2, 2, W // 2, 2, 3).mean((1, 3))
    y = s @ LUMA
    colour = np.stack([bc4(np.clip((s[..., 2] - y) / 1.8556 + 128, 0, 255)), bc4(np.clip((s[..., 0] - y) / 1.5748 + 128, 0, 255))], 1)
    return bc4(np.clip(a @ LUMA, 0, 255)).tobytes() + colour.tobytes(), cv2.resize((a @ LUMA).astype(np.uint8), (960, 540), interpolation=cv2.INTER_AREA)


def flow(a, b):  # where every part of the picture goes, forwards and backwards
    r = []
    for x, y in ((a, b), (b, a)):
        d = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        d.setFinestScale(1)
        r.append(cv2.resize(cv2.medianBlur(d.calc(x, y, None), 5), (FW, FH), interpolation=cv2.INTER_AREA) / np.array([960, 540], np.float32))
    v = np.concatenate(r, 2)
    s = float(max(np.abs(v).max(), 1e-4))
    return s, np.round(v / s * 127).astype(np.int8)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('name'); p.add_argument('title'); p.add_argument('films', nargs='+'); p.add_argument('--rate', type=int, default=24)
    p.add_argument('--folder', default=os.path.join(os.environ.get('LOCALAPPDATA', '.'), 'CouchOS', 'wallpapers', 'loops'))
    a = p.parse_args()
    if not re.fullmatch(r'[\w-]+', a.name) or len(a.films) > 2:
        p.error('NAME: letters, digits, - and _ only; one or two films')
    out = os.path.join(a.folder, a.name)
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        parts = []
        for k, f in enumerate(a.films):
            subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-vf', f'fps={a.rate}', f'{tmp}/{k}-%05d.png'], check=True)
            parts.append(sorted(glob.glob(f'{tmp}/{k}-*.png'))[:-1])      # the last picture is the first one again
        files = sum(parts, [])
        small = []
        with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) // 2)) as pool, open(f'{out}/frames.bin', 'wb') as f:
            for data, grey in pool.map(picture, files, chunksize=4):
                f.write(data); small.append(grey)
        Image.open(files[0]).convert('RGB').resize((2560, 1440), Image.LANCZOS).save(f'{out}/still.jpg', quality=92)
    n, first = len(files), len(parts[0])
    after = lambda i: 0 if i in (first - 1, n - 1) else i + 1
    with ThreadPoolExecutor(4) as pool:
        moves = list(pool.map(lambda i: flow(small[i], small[after(i)]), range(n)))
    with open(f'{out}/flow.gz', 'wb') as f:
        f.write(gzip.compress(np.stack([v for _, v in moves]).tobytes(), 6))
    meta = {'n': n, 'w': W, 'h': H, 'fw': FW, 'fh': FH, 'fps': a.rate, 's': [round(s, 6) for s, _ in moves]}
    if len(parts) == 2:
        sec = first / a.rate
        meta['clips'] = [{'from': f, 'n': len(c), 'len': len(c) / a.rate, 't': [round(i / a.rate, 4) for i in range(len(c))]} for f, c in zip((0, first), parts)]
        meta['first'], meta['pause'] = max(1, round(7 / sec)), max(3, round(31 / sec))   # calm rounds before the first big moment, and between two
    json.dump(meta, open(f'{out}/meta.json', 'w'))
    listing = os.path.join(a.folder, 'index.json')
    known = json.load(open(listing, encoding='utf-8')) if os.path.exists(listing) else []
    known = [x for x in known if x['id'] != a.name] + [{'id': a.name, 'en': a.title, 'de': a.title}]
    json.dump(known, open(listing, 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'{out}: {n} pictures, {os.path.getsize(out + "/frames.bin") // 1_000_000} MB')


if __name__ == '__main__':
    main()
