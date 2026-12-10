"""Pack a character pose sheet for character/character-reveal.js.

    python tools/pack-character-sheet.py <in.png> [<in2.png> ...] <out.jpg> --cols 5 --rows 4 [--erase-labels]

The input is a grid of frames separated by thin dark gutters (the way image
generators lay out a pose sheet). The output is the same grid with the gutters
removed and every frame cut to one common size, so the module only needs
`cols` and `rows`. Several sheets (e.g. front, left profile, right profile)
are stacked top to bottom into one atlas, so sheet k starts at frame
k * cols * rows. --erase-labels paints over the frame number (a black box
with white digits) baked into the top-left corner of each frame.
"""
import argparse, json
import numpy as np
from PIL import Image


def runs(dark):
    """Indices -> list of (start, end) runs of True."""
    out, start = [], None
    for i, d in enumerate(list(dark) + [False]):
        if d and start is None: start = i
        if not d and start is not None: out.append((start, i)); start = None
    return out


def cells_along(profile, n, size, thresh):
    """Split one axis into n cells using the darkest gutter runs."""
    gutters = [r for r in runs(profile < thresh)]
    # inner gutters: the n-1 runs closest to the ideal split points
    inner = []
    for k in range(1, n):
        ideal = size * k / n
        best = min(gutters, key=lambda r: abs((r[0] + r[1]) / 2 - ideal))
        inner.append(best)
    lo = gutters[0][1] if gutters and gutters[0][0] == 0 else 0
    hi = gutters[-1][0] if gutters and gutters[-1][1] == size else size
    edges = [lo] + [x for r in inner for x in r] + [hi]
    return [(edges[2 * i], edges[2 * i + 1]) for i in range(n)]


def erase_label(cell):
    """Inpaint the dark label box in the top-left corner by diffusion."""
    a = cell.astype(np.float32)
    lum = a.mean(2)
    h, w = lum.shape
    box = lum[: h // 4, : w // 5] < 40
    ys, xs = np.nonzero(box)
    if len(ys) < 50: return cell
    y1, x1 = min(ys.max() + 3, h), min(xs.max() + 3, w)
    mask = np.zeros((h, w), bool); mask[:y1, :x1] = True
    # seed with the mean of the border around the box, then diffuse inwards
    ring = np.zeros_like(mask); ring[: y1 + 3, : x1 + 3] = True; ring &= ~mask
    a[mask] = a[ring].mean(0)
    for _ in range(600):
        p = np.pad(a, ((1, 1), (1, 1), (0, 0)), mode='edge')
        avg = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4
        a[mask] = avg[mask]
    # a little grain so the patch is not perfectly smooth
    rng = np.random.default_rng(7)
    a[mask] += rng.normal(0, 2.0, a[mask].shape)
    return np.clip(a, 0, 255).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('files', nargs='+', help='input sheets, then the output file')
    ap.add_argument('--cols', type=int, required=True); ap.add_argument('--rows', type=int, required=True)
    ap.add_argument('--erase-labels', action='store_true')
    ap.add_argument('--gutter', type=float, default=20, help='mean luminance below this counts as gutter')
    ap.add_argument('--inset', type=int, default=1, help='pixels trimmed off every frame edge')
    args = ap.parse_args()

    def pack(path):
        img = np.asarray(Image.open(path).convert('RGB'))
        lum = img.mean(2)
        H, W = lum.shape
        cols = cells_along(lum.mean(0), args.cols, W, args.gutter)
        rows = cells_along(lum.mean(1), args.rows, H, args.gutter)
        return img, cols, rows

    i = args.inset
    sheets = [pack(p) for p in args.files[:-1]]
    cw = min(b - a for _, cols, _ in sheets for a, b in cols) - 2 * i
    ch = min(b - a for _, _, rows in sheets for a, b in rows) - 2 * i

    R = args.rows
    out = np.zeros((ch * R * len(sheets), cw * args.cols, 3), np.uint8)
    for k, (img, cols, rows) in enumerate(sheets):
        for r, (y0, y1) in enumerate(rows):
            for c, (x0, x1) in enumerate(cols):
                # centre-crop each frame to the common size
                oy = y0 + i + ((y1 - y0 - 2 * i) - ch) // 2
                ox = x0 + i + ((x1 - x0 - 2 * i) - cw) // 2
                cell = img[oy: oy + ch, ox: ox + cw]
                if args.erase_labels: cell = erase_label(cell)
                Y = (k * R + r) * ch
                out[Y: Y + ch, c * cw: (c + 1) * cw] = cell

    dst = args.files[-1]
    if dst.lower().endswith(('.jpg', '.jpeg')): Image.fromarray(out).save(dst, quality=93, subsampling=0)
    else: Image.fromarray(out).save(dst, optimize=True)
    print(json.dumps({'cols': args.cols, 'rows': args.rows * len(sheets), 'frame': [cw, ch], 'size': [out.shape[1], out.shape[0]]}))


if __name__ == '__main__':
    main()
