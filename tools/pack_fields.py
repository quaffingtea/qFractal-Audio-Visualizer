"""Rebuild the six 512² R8 textures from the supplied cache (standard library)."""
import ast
import math
import sys
import zipfile
from array import array
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'inspiration'
SIZE = 512
AREA = SIZE * SIZE


def header(stream, dtype, shape):
    if stream.read(8) != b'\x93NUMPY\x01\x00':
        raise ValueError('Expected a NumPy v1 file')
    length = int.from_bytes(stream.read(2), 'little')
    info = ast.literal_eval(stream.read(length).decode('ascii'))
    if (info['descr'], info['shape'], info['fortran_order']) != (dtype, shape, False):
        raise ValueError(info)


def read_values(stream, code, count):
    data = array(code)
    data.frombytes(stream.read(4 * count))
    if len(data) != count:
        raise ValueError('Short read')
    if sys.byteorder != 'little':
        data.byteswap()
    return data


def cached(name, planes=1):
    path = SOURCE / 'playground/fractal-cache' / name / str(SIZE) / 'field.npy'
    with path.open('rb') as stream:
        shape = (SIZE, SIZE) if planes == 1 else (planes, SIZE, SIZE)
        header(stream, '<f4', shape)
        return read_values(stream, 'f', AREA * planes)


def mandelbrot():
    # Integrate each footprint after logarithmic mapping, preserving fine escape bands.
    path = SOURCE / 'fractal/escape_res10000_iter2500.mfield'
    table = [min(1., math.log1p(i)/5.) for i in range(2500)] + [0.065]
    edges = [i*10000//SIZE for i in range(SIZE+1)]
    with zipfile.ZipFile(path) as archive, archive.open('escape.npy') as stream:
        header(stream, '<i4', (10000, 10000))
        for top, bottom in zip(edges, edges[1:]):
            rows = read_values(stream, 'i', (bottom-top)*10000)
            for x, right in zip(edges, edges[1:]):
                total = 0.
                for row in range(0, len(rows), 10000):
                    total += sum(map(table.__getitem__, rows[row+x:row+right]))
                yield total / ((bottom-top)*(right-x))


def coral():
    # Keep particle age on occupied sites. Propagate a decaying influence
    # into the empty spaces so the thin branches can steer nearby grains.
    data = [1.-0.45*t if t >= 0 else 0. for t in cached('dla')]
    for order, step in [(range(AREA), -1), (range(AREA-1, -1, -1), 1)]:
        for i in order:
            if 0 <= i%SIZE + step < SIZE:
                data[i] = max(data[i], data[i+step]*0.89)
            if 0 <= i+step*SIZE < AREA:
                data[i] = max(data[i], data[i+step*SIZE]*0.89)
    return data


def fields():
    yield mandelbrot()
    yield (0.05 if t < 0 else math.log1p(t)/4.3 for t in cached('burning-ship'))
    yield (0.5+0.5*math.tanh(5*t) for t in cached('lyapunov'))
    counts = cached('nebulabrot', 3)
    yield (math.log1p((counts[i]+counts[i+AREA]+counts[i+2*AREA])/600000)/3
           for i in range(AREA))
    yield coral()
    flame = cached('flame', 2)
    yield (math.log1p(flame[i])/17*(0.68+0.64*flame[i+AREA]/max(flame[i],1))
           for i in range(AREA))


if __name__ == '__main__':
    data = bytes(round(min(1., max(0., v))*255) for plane in fields() for v in plane)
    if len(data) != 6*AREA:
        raise ValueError('Unexpected field dimensions')
    (ROOT / 'assets/fields.r8').write_bytes(data)
