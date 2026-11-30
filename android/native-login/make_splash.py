"""
Genera desde el icono (frontend/public/icon-paper-512.png) la marca sin fondo para la pantalla de
arranque de la app (claro y oscuro) y la capa monocroma del icono (iconos temáticos de Android 13).
Se ejecuta a mano cuando cambie el icono; apply.mjs copia el resultado al proyecto de Bubblewrap.

    python native-login/make_splash.py
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent
ICON = HERE.parent.parent / 'frontend' / 'public' / 'icon-paper-512.png'
OUT = HERE / 'res'

PAPER = (243, 236, 220)   # fondo crema del icono
INK = (15, 23, 42)        # tinta de la P y la portería
LIGHT_MARK = INK          # marca sobre el fondo claro (#F4F3F0)
DARK_MARK = (244, 243, 240)  # marca sobre el fondo oscuro (#0C0D10)

SPLASH = {'mdpi': 300, 'hdpi': 450, 'xhdpi': 600, 'xxhdpi': 900, 'xxxhdpi': 1200}
# La capa monocroma va en un lienzo de 108 dp y debe caber en el círculo central de 66 dp.
MONO = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}


def mark_alpha() -> Image.Image:
    """Opacidad de la marca: 1 en la tinta, 0 en el crema, con el suavizado de los bordes."""
    src = Image.open(ICON).convert('RGB')
    lum = lambda c: 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
    paper, ink = lum(PAPER), lum(INK)
    alpha = Image.new('L', src.size)
    px, out = src.load(), alpha.load()
    for y in range(src.size[1]):
        for x in range(src.size[0]):
            a = (paper - lum(px[x, y])) / (paper - ink)
            out[x, y] = max(0, min(255, round(a * 255)))
    return alpha


def tinted(alpha: Image.Image, color) -> Image.Image:
    img = Image.new('RGBA', alpha.size, color + (0,))
    img.putalpha(alpha)
    return img


def place(mark: Image.Image, canvas: int, share: float) -> Image.Image:
    """La marca centrada, ocupando `share` del lienzo."""
    side = round(canvas * share)
    out = Image.new('RGBA', (canvas, canvas), (0, 0, 0, 0))
    m = mark.resize((side, side), Image.LANCZOS)
    out.alpha_composite(m, ((canvas - side) // 2, (canvas - side) // 2))
    return out


def main() -> None:
    alpha = mark_alpha()
    light, dark, mono = tinted(alpha, LIGHT_MARK), tinted(alpha, DARK_MARK), tinted(alpha, (255, 255, 255))
    for density, size in SPLASH.items():
        for folder, mark in ((f'drawable-{density}', light), (f'drawable-night-{density}', dark)):
            (OUT / folder).mkdir(parents=True, exist_ok=True)
            place(mark, size, 0.7).save(OUT / folder / 'splash.png', optimize=True)
    for density, size in MONO.items():
        folder = OUT / f'mipmap-{density}'
        folder.mkdir(parents=True, exist_ok=True)
        place(mono, size, 0.6).save(folder / 'ic_launcher_monochrome.png', optimize=True)
    print('Listo:', OUT)


if __name__ == '__main__':
    main()
