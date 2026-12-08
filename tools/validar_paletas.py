#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Comprueba los colores de tokens.css: contraste (WCAG 2.1 AA) y lectura con daltonismo.

USO (desde la carpeta del repositorio; no necesita instalar nada)
    python tools/validar_paletas.py
    python tools/validar_paletas.py ruta/a/tokens.css

QUÉ REVISA
    1. Texto e interfaz ....... pares texto/fondo de los temas claro y oscuro.
                                Texto normal >= 4,5:1. Contornos de control y anillo de foco >= 3:1.
    2. Rampas secuenciales .... 5 clases de un solo tono, de claro a oscuro:
                                luminosidad siempre decreciente, salto >= 0,06 entre clases,
                                variación de tono <= 40 grados, extremo claro >= 2:1 sobre blanco,
                                extremo oscuro >= 2:1 sobre el mapa oscuro,
                                clases contiguas distinguibles con daltonismo (Delta E >= 8).
    3. Paleta divergente ...... punto medio neutro, brazos simétricos en luminosidad,
                                clases contiguas y brazos opuestos distinguibles con daltonismo.
    4. Categórica de suelos ... TODAS las parejas distinguibles: Delta E >= 8 con daltonismo
                                y >= 15 con visión normal (en un mapa cualquier par puede quedar junto).

CÓMO SE MIDE
    Delta E = distancia en el espacio OKLab x 100.
    Daltonismo = protanopía y deuteranopía simuladas (Machado, Oliveira y Fernandes, 2009, severidad 1).
    Contraste = fórmula de luminancia relativa de WCAG 2.x.

SALIDA
    Una tabla por bloque. Termina con código 0 si todo pasa y 1 si algo falla.
"""
import itertools
import math
import os
import re
import sys

# --------------------------------------------------------------------------- color
def hex2rgb(h):
    h = h.strip().lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def rgb2hex(rgb):
    return '#' + ''.join('%02X' % max(0, min(255, round(c * 255))) for c in rgb)


def lineal(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def gamma(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def oklab(h):
    r, g, b = (lineal(c) for c in hex2rgb(h))
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l, m, s = (x ** (1 / 3) for x in (l, m, s))
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


def oklch(h):
    L, a, b = oklab(h)
    return L, math.hypot(a, b), math.degrees(math.atan2(b, a)) % 360


def luminancia(h):
    r, g, b = (lineal(c) for c in hex2rgb(h))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contraste(a, b):
    la, lb = sorted((luminancia(a), luminancia(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


MACHADO = {
    'protanopía': ((0.152286, 1.052583, -0.204868), (0.114503, 0.786281, 0.099216), (-0.003882, -0.048116, 1.051998)),
    'deuteranopía': ((0.367322, 0.860646, -0.227968), (0.280085, 0.672501, 0.047413), (-0.011820, 0.042940, 0.968881)),
}


def simular(h, tipo):
    lin = [lineal(c) for c in hex2rgb(h)]
    m = MACHADO[tipo]
    out = [sum(m[i][j] * lin[j] for j in range(3)) for i in range(3)]
    return rgb2hex(tuple(gamma(max(0.0, min(1.0, c))) for c in out))


def delta_e(a, b):
    return 100 * math.dist(oklab(a), oklab(b))


def delta_dalt(a, b):
    return min(delta_e(simular(a, t), simular(b, t)) for t in MACHADO)


# --------------------------------------------------------------------------- lectura de tokens.css
def leer_tokens(ruta):
    css = open(ruta, encoding='utf-8').read()
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    bloques = {'claro': {}, 'oscuro': {}}
    for selector, cuerpo in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
        sel = selector.strip()
        if sel == ':root':
            destino = bloques['claro']
        elif sel == '[data-tema="oscuro"]':
            destino = bloques['oscuro']
        else:
            continue
        for nombre, valor in re.findall(r'(--ga-[\w-]+)\s*:\s*([^;]+);', cuerpo):
            destino[nombre] = valor.strip()
    bloques['oscuro'] = dict(bloques['claro'], **bloques['oscuro'])
    return bloques


def color(tokens, nombre, _prof=0):
    """Valor hexadecimal de un token, resolviendo var(--otro). None si no es un color hexadecimal."""
    v = tokens.get(nombre)
    if v is None or _prof > 8:
        return None
    m = re.fullmatch(r'var\((--ga-[\w-]+)\)', v)
    if m:
        return color(tokens, m.group(1), _prof + 1)
    return v.upper() if re.fullmatch(r'#[0-9a-fA-F]{6}', v) else None


# --------------------------------------------------------------------------- informe
FALLOS = []


def linea(ok, texto):
    print(('  ✔ ' if ok else '  ✘ ') + texto)
    if not ok:
        FALLOS.append(texto)


def bloque_interfaz(T):
    print('\n1. TEXTO E INTERFAZ (WCAG 2.1 AA)')
    pares = [
        ('texto', 'fondo', 4.5), ('texto', 'fondo-2', 4.5), ('texto', 'superficie-2', 4.5),
        ('texto-2', 'fondo', 4.5), ('texto-2', 'fondo-2', 4.5), ('texto-2', 'superficie-2', 4.5),
        ('texto-acento', 'fondo', 4.5), ('texto-acento', 'fondo-2', 4.5),
        ('enlace', 'fondo', 4.5), ('accion-texto', 'accion', 4.5), ('accion-texto', 'accion-activa', 4.5),
        ('foco', 'fondo', 3.0), ('foco', 'superficie-2', 3.0), ('borde-control', 'superficie', 3.0),
        ('ok', 'superficie', 4.5), ('aviso', 'superficie', 4.5), ('alerta', 'superficie', 4.5),
    ]
    for tema in ('claro', 'oscuro'):
        print('  Tema ' + tema)
        for a, b, minimo in pares:
            ca, cb = color(T[tema], '--ga-' + a), color(T[tema], '--ga-' + b)
            if not ca or not cb:
                continue
            r = contraste(ca, cb)
            linea(r >= minimo, '%-14s sobre %-13s %s / %s  %5.2f:1  (mínimo %.1f)' % (a, b, ca, cb, r, minimo))


def bloque_secuenciales(T):
    print('\n2. RAMPAS SECUENCIALES (5 clases)')
    blanco, oscuro = '#FFFFFF', color(T['oscuro'], '--ga-fondo') or '#0E141E'
    for nombre in ('n60', 'qadm', 'humedad', 'error', 'relieve'):
        cols = [color(T['claro'], '--ga-mapa-%s-%d' % (nombre, i)) for i in range(1, 6)]
        if not all(cols):
            linea(False, '%s: faltan tokens' % nombre)
            continue
        L = [oklch(c)[0] for c in cols]
        H = [oklch(c)[2] for c in cols]
        saltos = [L[i] - L[i + 1] for i in range(4)]
        tono = max(H) - min(H)
        tono = min(tono, 360 - tono)
        dalt = min(delta_dalt(cols[i], cols[i + 1]) for i in range(4))
        cl, co = contraste(cols[0], blanco), contraste(cols[-1], oscuro)
        ok = min(saltos) >= 0.06 and tono <= 40 and cl >= 2 and co >= 2 and dalt >= 8
        linea(ok, '%-8s %s | salto mín %.3f | tono ±%2.0f° | claro %.2f:1 sobre blanco | oscuro %.2f:1 sobre %s | Delta E daltonismo %.1f'
              % (nombre, ' '.join(cols), min(saltos), tono, cl, co, oscuro, dalt))


def bloque_divergente(T):
    print('\n3. PALETA DIVERGENTE (7 clases)')
    cols = [color(T['claro'], '--ga-mapa-div-%d' % i) for i in range(1, 8)]
    if not all(cols):
        return linea(False, 'divergente: faltan tokens')
    L = [oklch(c)[0] for c in cols]
    medio = oklch(cols[3])[1]
    simetria = max(abs(L[i] - L[6 - i]) for i in range(3))
    contiguas = min(delta_dalt(cols[i], cols[i + 1]) for i in range(6))
    opuestas = min(delta_dalt(cols[i], cols[6 - i]) for i in range(3))
    linea(medio <= 0.02, 'punto medio neutro %s (croma %.3f, máximo 0,02)' % (cols[3], medio))
    linea(simetria <= 0.03, 'brazos simétricos en luminosidad (diferencia máxima %.3f)' % simetria)
    linea(contiguas >= 8, 'clases contiguas con daltonismo: Delta E %.1f' % contiguas)
    linea(opuestas >= 8, 'brazos opuestos con daltonismo: Delta E %.1f' % opuestas)
    print('    ' + ' '.join(cols))


def bloque_suelos(T):
    print('\n4. CATEGÓRICA DE SUELOS (todas las parejas)')
    nombres = ['grava', 'arena', 'limo-baja', 'limo-alta', 'arcilla-baja', 'arcilla-alta', 'organico']
    cols = {n: color(T['claro'], '--ga-suelo-' + n) for n in nombres}
    if not all(cols.values()):
        return linea(False, 'suelos: faltan tokens')
    for n, c in cols.items():
        L, C, _ = oklch(c)
        linea(0.48 <= L + 0.005 and L - 0.005 <= 0.70 and C >= 0.10, '%-13s %s  luminosidad %.2f (0,48–0,70) · croma %.2f (≥ 0,10)' % (n, c, L, C))
    pares = list(itertools.combinations(nombres, 2))
    peor_d = min(pares, key=lambda p: delta_dalt(cols[p[0]], cols[p[1]]))
    peor_n = min(pares, key=lambda p: delta_e(cols[p[0]], cols[p[1]]))
    d, n = delta_dalt(cols[peor_d[0]], cols[peor_d[1]]), delta_e(cols[peor_n[0]], cols[peor_n[1]])
    linea(d >= 8, 'peor pareja con daltonismo: %s / %s  Delta E %.1f (mínimo 8)' % (peor_d[0], peor_d[1], d))
    linea(n >= 15, 'peor pareja con visión normal: %s / %s  Delta E %.1f (mínimo 15)' % (peor_n[0], peor_n[1], n))
    sd = color(T['claro'], '--ga-suelo-sin-dato')
    if sd:
        s = min(delta_dalt(sd, c) for c in cols.values())
        linea(s >= 8, 'sin dato %s frente a cualquier clase: Delta E %.1f (mínimo 8)' % (sd, s))


def main():
    repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    candidatas = sys.argv[1:2] or [os.path.join(repo, 'tokens.css'), os.path.join(repo, 'assets', 'tokens.css')]
    ruta = next((r for r in candidatas if os.path.exists(r)), None)
    if not ruta:
        sys.exit('No encuentro tokens.css. Indica la ruta:  python tools/validar_paletas.py ruta/a/tokens.css')
    T = leer_tokens(ruta)
    version = re.search(r'v(\d+\.\d+\.\d+)', open(ruta, encoding='utf-8').read())
    print('Validando %s%s  (%d tokens)' % (ruta, ' · v' + version.group(1) if version else '', len(T['claro'])))
    bloque_interfaz(T)
    bloque_secuenciales(T)
    bloque_divergente(T)
    bloque_suelos(T)
    if FALLOS:
        print('\nRESULTADO: %d comprobación(es) fallan.' % len(FALLOS))
        sys.exit(1)
    print('\nRESULTADO: todo pasa.')


if __name__ == '__main__':
    main()
