#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Pinta los rásteres del visor 3D con las rampas de assets/tokens.css.

USO (desde la carpeta del repositorio)
    python tools/colorear_rasters.py
    python tools/colorear_rasters.py --comprobar      # informa y no escribe nada

REQUISITOS (una sola vez)
    pip install pillow numpy

CÓMO FUNCIONA
    Cada superficie interpolada tiene dos imágenes en 3d/data/rasters/:
        NOMBRE_val.png ... el valor de cada celda, codificado en los canales rojo y verde
                           (valor = vmin + (R x 256 + G) / 65000 x (vmax - vmin)). No se toca.
        NOMBRE_rgb.png ... lo que se ve en el mapa. Este programa la vuelve a generar.
    El color sale de interpolar el valor entre los cinco pasos de la rampa, a lo largo del
    intervalo «leyenda» [mínimo, máximo] que declara 3d/data/rasters/rasters.js.
    Fuera de ese intervalo se usa el color del extremo.

    Qué rampa lleva cada superficie se decide en PALETAS, aquí abajo. Los valores de color
    no se escriben en este archivo: se leen de assets/tokens.css.

RESULTADO ESPERADO
    Una línea por ráster y, al final:  «Escritos 6 rásteres y 3d/data/rasters/rasters.js».
"""
import argparse
import json
import os
import re
import sys

try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.exit('Faltan librerías. Instálalas con:\n    pip install pillow numpy')

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CARPETA = os.path.join(REPO, '3d', 'data', 'rasters')
TOKENS = os.path.join(REPO, 'assets', 'tokens.css')

# Superficie → rampa de tokens.css (--ga-mapa-RAMPA-1 … -5)
PALETAS = {
    'n60_pred': 'n60', 'n60_se': 'error',
    'hum_pred': 'humedad', 'hum_se': 'error',
    'qadm_pred': 'qadm', 'qadm_se': 'error',
}


def leer_rampa(nombre):
    css = open(TOKENS, encoding='utf-8').read()
    cols = []
    for i in range(1, 6):
        m = re.search(r'--ga-mapa-%s-%d:\s*(#[0-9A-Fa-f]{6})' % (nombre, i), css)
        if not m:
            sys.exit('No encuentro --ga-mapa-%s-%d en assets/tokens.css' % (nombre, i))
        h = m.group(1)
        cols.append([int(h[j:j + 2], 16) for j in (1, 3, 5)])
    return np.array(cols, dtype=np.float64)


def main():
    ap = argparse.ArgumentParser(description='Pinta los rásteres del visor 3D con las rampas de tokens.css.')
    ap.add_argument('--comprobar', action='store_true', help='informa y no escribe nada')
    a = ap.parse_args()

    ruta_js = os.path.join(CARPETA, 'rasters.js')
    texto = open(ruta_js, encoding='utf-8').read()
    m = re.search(r'const\s+RASTERS\s*=\s*', texto)
    R = json.loads(texto[m.end():].rstrip().rstrip(';'))

    for nombre, meta in R.items():
        if nombre not in PALETAS:
            sys.exit('«%s» no tiene rampa asignada en PALETAS.' % nombre)
        rampa = leer_rampa(PALETAS[nombre])
        val = np.array(Image.open(os.path.join(CARPETA, nombre + '_val.png')).convert('RGBA')).astype(np.float64)
        mascara = val[..., 3] > 0
        valor = meta['vmin'] + (val[..., 0] * 256 + val[..., 1]) / 65000.0 * (meta['vmax'] - meta['vmin'])
        lo, hi = meta['leyenda']
        t = np.clip((valor - lo) / (hi - lo), 0, 1) * (len(rampa) - 1)      # posición en la rampa, de 0 a 4
        i = np.minimum(t.astype(int), len(rampa) - 2)
        f = (t - i)[..., None]
        rgb = np.rint(rampa[i] * (1 - f) + rampa[i + 1] * f).astype(np.uint8)
        salida = np.zeros(val.shape, dtype=np.uint8)
        salida[..., :3] = rgb
        salida[..., 3] = np.where(mascara, 255, 0)
        v = valor[mascara]
        fuera = float(((v < lo) | (v > hi)).mean() * 100)
        print('%-10s rampa %-8s %d x %d · valores %.2f a %.2f %s · leyenda %s a %s · fuera de la leyenda %.1f %%'
              % (nombre, PALETAS[nombre], val.shape[1], val.shape[0], v.min(), v.max(), meta['unidad'], lo, hi, fuera))
        meta['paleta'] = PALETAS[nombre]
        meta['rampa'] = [[k / (len(rampa) - 1), [int(c) for c in rampa[k]]] for k in range(len(rampa))]
        if not a.comprobar:
            Image.fromarray(salida, 'RGBA').save(os.path.join(CARPETA, nombre + '_rgb.png'), optimize=True)

    if a.comprobar:
        print('Modo --comprobar: no se escribió ningún archivo.')
        return
    with open(ruta_js, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Colores generados por tools/colorear_rasters.py a partir de assets/tokens.css. Los valores (_val.png) no cambian.\n')
        f.write('const RASTERS = %s;\n' % json.dumps(R, ensure_ascii=False))
    print('Escritos %d rásteres y 3d/data/rasters/rasters.js' % len(R))


if __name__ == '__main__':
    main()
