"""Reproduce the light Play listing using the supplied art and local fonts.

Windows' GDI+ backend requires no downloaded packages. Pillow, when installed,
additionally verifies the output sizes and modes. The existing icon is read only.
"""
from pathlib import Path
import hashlib
import struct
import subprocess

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'kaynak'


def main():
    icon = ROOT / 'ikon-512.png'
    before = hashlib.sha256(icon.read_bytes()).digest()
    subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass',
                    '-File', str(SRC / 'gorselleri-uret.ps1'), str(ROOT)], check=True)
    assert hashlib.sha256(icon.read_bytes()).digest() == before, 'Icon was modified'
    files = [icon, ROOT / 'one-cikan-gorsel-1024x500.png', *sorted(ROOT.glob('ekran-*.png'))]
    try:
        from PIL import Image
    except ImportError:
        Image = None
    for path in files:
        data = path.read_bytes()
        assert data[:8] == b'\x89PNG\r\n\x1a\n'
        w, h, depth, color = struct.unpack('>IIBB', data[16:26])
        mode = {2: 'RGB', 6: 'RGBA'}[color]
        expected = (512, 512) if path == icon else (1024, 500) if path.name.startswith('one-') else (1080, 1920)
        assert (w, h) == expected and depth == 8
        assert path == icon or mode == 'RGB'
        if Image:
            with Image.open(path) as im:
                assert im.size == expected and im.mode == mode
                if im.mode == 'RGBA':
                    assert im.getchannel('A').getextrema() == (255, 255)
        print(f'{path.name}: {w} x {h}, {mode}, {len(data):,} bytes')
    print('ikon-512.png: original SHA-256 unchanged')


if __name__ == '__main__':
    main()
