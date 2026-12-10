#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Convierte las capas del proyecto (SHP, GPKG, GeoJSON) en capas ligeras para la web.
Los originales solo se leen: nunca se modifican ni se copian al repositorio.

USO (desde la carpeta del repositorio)
    python tools/capas_web.py --originales "D:\\RUTA\\originales"
    python tools/capas_web.py --originales RUTA --comprobar          # informa y no escribe nada
    python tools/capas_web.py --originales RUTA --solo perimetro_urbano

REQUISITOS (una sola vez)
    Python 3.9 o superior y:   pip install geopandas

ENTRADA
    tools/capas_web.json ... qué capas se convierten y cómo (es el único archivo que se edita).
    --originales RUTA ...... carpeta privada con los SHP y GPKG. Va fuera del repositorio.
                             Estructura esperada por la configuración incluida:
                                 RUTA/perimetro_loja/perimetro_loja.shp   (+ .shx .dbf .prj .cpg)
                                 RUTA/parroquias_loja/parroquias_loja.shp (+ .shx .dbf .prj .cpg)

SALIDA
    data/web/*.geojson ..... una capa por archivo, en EPSG:4326, con 6 decimales y sin saltos de línea.
    data/web/LEEME.md ...... inventario: origen, SRC, entidades, vértices, tolerancia, campos y tamaño.
    3d/data/*.js ........... las mismas capas como variables de JavaScript para el visor 3D,
                             que funciona también abriendo index.html con doble clic.

QUÉ HACE CON CADA CAPA
    1. Lee el original y comprueba que declare su sistema de referencia (.prj). Si no lo declara,
       se detiene: el SRC no se supone, se escribe en la configuración ("epsg_origen").
    2. Conserva solo los campos listados en "campos". Lo demás no sale del original.
    3. Simplifica según la escala de uso: la tolerancia es medio píxel en el zoom máximo previsto
       ("zoom_max"). En polígonos que comparten bordes mantiene los bordes comunes sin huecos.
    4. Reproyecta a EPSG:4326 (WGS 84) y redondea a 6 decimales (unos 11 cm).
    5. Revisa que no salgan campos ni valores con datos personales y, si los hay, se detiene.
    6. Si el GeoJSON supera el límite ("limite_mb", 5 MB), escribe además un FlatGeobuf (.fgb),
       que el navegador puede leer por partes, y lo avisa.

RESULTADO ESPERADO
    Una línea por capa con entidades, vértices antes y después, tolerancia y tamaño,
    y al final:  «Escritas N capas en data/web».
"""
import argparse
import datetime
import hashlib
import json
import math
import os
import re
import sys
import unicodedata

try:
    import geopandas as gpd
    import shapely
    from shapely.geometry import mapping, shape
except ImportError:
    sys.exit('Faltan librerías. Instálalas con:\n    pip install geopandas')

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.path.join(REPO, 'tools', 'capas_web.json')

# Nombres de campo que delatan datos personales o de clientes. Si aparece uno en la salida, se detiene.
CAMPO_SENSIBLE = re.compile(r'(cedul|\bruc\b|propiet|duen|client|apellid|benefici|contrat|telef|celular|correo|email|direcc|barrio|predio|catastr|represent|registro_fuente)', re.I)
# Valores con forma de cédula o RUC (10 o 13 dígitos seguidos), correo o teléfono móvil ecuatoriano.
VALOR_SENSIBLE = re.compile(r'(?<!\d)(\d{10}|\d{13})(?!\d)|[\w.+-]+@[\w-]+\.[\w.]+|(?<!\d)09\d{8}(?!\d)')


# --------------------------------------------------------------------------- utilidades
def sin_tildes(s):
    return ''.join(c for c in unicodedata.normalize('NFD', str(s)) if unicodedata.category(c) != 'Mn')


def leer_js(ruta):
    """Lee un archivo «const NOMBRE = {...};» y devuelve el objeto."""
    t = open(ruta, encoding='utf-8').read()
    m = re.search(r'const\s+\w+\s*=\s*', t)
    return json.loads(t[m.end():].rstrip().rstrip(';'))


def huella(carpeta_o_archivo):
    """Suma SHA-256 de un original y sus archivos hermanos (.shx, .dbf…), para probar que no cambian."""
    base = os.path.splitext(carpeta_o_archivo)[0]
    carpeta = os.path.dirname(carpeta_o_archivo)
    h = hashlib.sha256()
    for nombre in sorted(os.listdir(carpeta)):
        if os.path.splitext(os.path.join(carpeta, nombre))[0] == base:
            h.update(open(os.path.join(carpeta, nombre), 'rb').read())
    return h.hexdigest()


def tolerancia_metros(zoom_max, latitud):
    """Medio píxel de un mapa web (teselas de 256 px) en el zoom indicado, en metros."""
    return 0.5 * 156543.03392 * math.cos(math.radians(latitud)) / (2 ** zoom_max)


def contar_vertices(geoms):
    return int(sum(shapely.get_num_coordinates(g) for g in geoms if g is not None))


def redondear(coords, decimales):
    """Redondea una estructura de coordenadas GeoJSON y descarta la Z."""
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], decimales), round(coords[1], decimales)]
    return [redondear(c, decimales) for c in coords]


def quitar_repetidos(coords):
    """Tras redondear, dos vértices seguidos pueden coincidir: se deja uno."""
    if not coords or isinstance(coords[0], (int, float)):
        return coords
    if isinstance(coords[0][0], (int, float)):
        out = [coords[0]]
        for c in coords[1:]:
            if c != out[-1]:
                out.append(c)
        return out
    return [quitar_repetidos(c) for c in coords]


# --------------------------------------------------------------------------- lectura
def abrir(capa, originales):
    """Devuelve (GeoDataFrame, ruta, fecha del archivo, huella o None)."""
    tipo, _, rel = capa['origen'].partition(':')
    if tipo == 'originales':
        if not originales:
            sys.exit('La capa «%s» lee de la carpeta privada. Indícala:  --originales RUTA' % capa['id'])
        ruta = os.path.join(originales, rel)
    elif tipo == 'repo':
        ruta = os.path.join(REPO, rel)
    else:
        sys.exit('Origen no reconocido en «%s»: usa «originales:…» o «repo:…»' % capa['id'])
    if not os.path.exists(ruta):
        sys.exit('No encuentro el original de «%s»: %s' % (capa['id'], ruta))
    # Fecha del original: la escrita en la configuración o, si falta, la del archivo en disco.
    fecha = capa.get('fecha') or datetime.date.fromtimestamp(os.path.getmtime(ruta)).isoformat()
    if ruta.endswith('.js'):
        g = gpd.GeoDataFrame.from_features(leer_js(ruta)['features'], crs='EPSG:4326')
        return g, ruta, fecha, None
    g = gpd.read_file(ruta, layer=capa.get('capa')) if capa.get('capa') else gpd.read_file(ruta)
    if g.crs is None:
        if not capa.get('epsg_origen'):
            sys.exit('«%s» no declara sistema de referencia (falta el .prj). Confírmalo y escríbelo en la configuración: "epsg_origen": 32717' % capa['id'])
        g = g.set_crs(epsg=capa['epsg_origen'])
    return g, ruta, fecha, (huella(ruta) if tipo == 'originales' else None)


# --------------------------------------------------------------------------- conversión
def simplificar(g, tol):
    """Simplifica en metros. En coberturas de polígonos conserva los bordes compartidos."""
    tipos = set(g.geom_type)
    if tipos <= {'Point', 'MultiPoint'} or tol <= 0:
        return g, 'sin simplificar (puntos)'
    geoms = shapely.force_2d(g.geometry.values)
    if tipos <= {'Polygon', 'MultiPolygon'} and len(g) > 1 and hasattr(shapely, 'coverage_simplify'):
        try:
            if shapely.coverage_is_valid(geoms):
                out = shapely.coverage_simplify(geoms, tol)
                return g.set_geometry(gpd.GeoSeries(out, index=g.index, crs=g.crs)), 'bordes compartidos'
        except Exception:
            pass
    out = shapely.make_valid(shapely.simplify(geoms, tol, preserve_topology=True))
    return g.set_geometry(gpd.GeoSeries(out, index=g.index, crs=g.crs)), 'entidad por entidad'


def convertir(capa, originales, decimales):
    g, ruta, fecha, sha_antes = abrir(capa, originales)
    epsg = g.crs.to_epsg() or g.crs.name
    total = len(g)

    # filtro por atributo y entidades sin geometría
    for campo, valores in (capa.get('filtro') or {}).items():
        g = g[g[campo].isin(valores)]
    g = g[g.geometry.notna() & ~g.geometry.is_empty].copy()
    info = {'id': capa['id'], 'titulo': capa.get('titulo', capa['id']), 'origen': capa['origen'], 'fecha_origen': fecha,
            'src_origen': 'EPSG:%s' % epsg if isinstance(epsg, int) else str(epsg), 'geometria': ', '.join(sorted(set(g.geom_type.dropna()))),
            'entidades_origen': total, 'vertices_origen': contar_vertices(g.geometry.values), 'fuente': capa.get('fuente', '')}

    # tolerancia según la escala de uso, en un sistema métrico
    lat = g.to_crs(4326).total_bounds[[1, 3]].mean()
    tol = capa.get('tolerancia_m')
    if tol is None:
        tol = tolerancia_metros(capa['zoom_max'], lat) if capa.get('zoom_max') else 0
    metrico = g if g.crs.is_projected else g.to_crs(g.estimate_utm_crs())
    if capa.get('disolver'):
        # Une todas las entidades en una sola (por ejemplo, las provincias en el contorno del país).
        metrico = gpd.GeoDataFrame({'geometry': [shapely.union_all(shapely.force_2d(metrico.geometry.values))]}, crs=metrico.crs)
    if capa.get('area_min_km2'):
        # Descarta islotes y partes menores que el umbral: no se distinguen a la escala de uso y pesan.
        limite = capa['area_min_km2'] * 1e6
        def sin_menores(geom):
            partes = [p for p in (geom.geoms if geom.geom_type == 'MultiPolygon' else [geom]) if p.area >= limite]
            return shapely.MultiPolygon(partes) if len(partes) != 1 else partes[0]
        metrico = metrico.set_geometry(metrico.geometry.apply(sin_menores))
    metrico, modo = simplificar(metrico, tol)
    g = metrico.to_crs(4326)

    # atributos: solo los declarados
    filas = []
    for (_, fila), geom in zip(g.iterrows(), g.geometry):
        props = {}
        for salida, fuente in capa['campos'].items():
            if isinstance(fuente, str) and fuente.startswith('='):
                v = fuente[1:]
            else:
                v = fila.get(fuente)
                if v is not None and not isinstance(v, (str, bool)) and v != v:   # NaN
                    v = None
                if hasattr(v, 'item'):
                    v = v.item()
                if isinstance(v, float) and v.is_integer() and capa.get('enteros', True):
                    v = int(v)
            v = (capa.get('valores') or {}).get(salida, {}).get(v, v)
            props[salida] = v
        if capa.get('punto_etiqueta'):
            # Punto donde se escribe el nombre: el fijado a mano en la configuración o, si no hay, uno interior calculado.
            fijo = capa['punto_etiqueta'].get(props.get('nombre')) if isinstance(capa['punto_etiqueta'], dict) else None
            if fijo:
                props['lon'], props['lat'] = fijo
            else:
                c = geom.centroid if geom.contains(geom.centroid) else geom.representative_point()
                props['lon'], props['lat'] = round(c.x, decimales), round(c.y, decimales)
        gj = mapping(shapely.force_2d(geom))
        gj = {'type': gj['type'], 'coordinates': quitar_repetidos(redondear(gj['coordinates'], decimales))}
        filas.append({'type': 'Feature', 'properties': props, 'geometry': gj})

    # privacidad
    nombres = set(k for f in filas for k in f['properties'])
    malos = sorted(n for n in nombres if CAMPO_SENSIBLE.search(sin_tildes(n)))
    if malos:
        sys.exit('DETENIDO: «%s» publicaría campos sensibles: %s. Quítalos de "campos".' % (capa['id'], ', '.join(malos)))
    for f in filas:
        for k, v in f['properties'].items():
            if isinstance(v, str) and VALOR_SENSIBLE.search(v):
                sys.exit('DETENIDO: «%s», campo «%s», contiene un valor con forma de cédula, RUC, correo o teléfono.' % (capa['id'], k))

    fc = {'type': 'FeatureCollection', 'name': capa['id'], 'features': filas}
    texto = json.dumps(fc, ensure_ascii=False, separators=(',', ':'))
    info.update(entidades=len(filas), vertices=contar_vertices([shape(f['geometry']) for f in filas]), tolerancia_m=round(tol, 2), modo=modo,
                campos=sorted(nombres), bytes=len(texto.encode('utf-8')), salida=capa['salida'],
                original_intacto=(huella(ruta) == sha_antes) if sha_antes else None)
    return fc, texto, info, g


# --------------------------------------------------------------------------- escritura
def escribir_js(regla, colecciones, sello):
    feats = [f for cid in regla['de'] for f in colecciones[cid]['features']]
    obj = feats[0]['geometry'] if regla.get('forma') == 'geometria' else {'type': 'FeatureCollection', 'features': feats}
    ruta = os.path.join(REPO, regla['ruta'])
    with open(ruta, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Generado por tools/capas_web.py — %s. No editar a mano: cambia tools/capas_web.json y vuelve a generar.\n' % sello)
        f.write('const %s = %s;\n' % (regla['constante'], json.dumps(obj, ensure_ascii=False, separators=(',', ':'))))
    return ruta


def escribir_leeme(infos, cfg, sello):
    L = ['# Capas para la web', '',
         'Generado por `tools/capas_web.py` el %s. **No edites estos archivos a mano**: cambia `tools/capas_web.json` y vuelve a generar.' % sello, '',
         'Todas las capas están en EPSG:4326 (WGS 84), con %d decimales, y solo llevan los campos listados.' % cfg['decimales'],
         'Los originales (SHP y GPKG) viven fuera del repositorio y no se modifican.', '',
         'Para volver a generarlas, desde la carpeta del repositorio:', '',
         '```text', 'python tools/capas_web.py --originales "C:\\ruta\\originales"', '```', '',
         'Con `--comprobar` solo muestra el resultado, sin escribir.', '',
         '| Capa | Archivo | Origen | Fecha del origen | SRC de origen | Geometría | Entidades | Vértices (antes → después) | Tolerancia | Tamaño |',
         '|---|---|---|---|---|---|---|---|---|---|']
    for i in infos:
        L.append('| %s | `%s` | `%s` | %s | %s | %s | %d | %d → %d | %s | %s |' % (
            i['titulo'], os.path.basename(i['salida']), i['origen'], i['fecha_origen'], i['src_origen'], i['geometria'], i['entidades'],
            i['vertices_origen'], i['vertices'], ('%.1f m (%s)' % (i['tolerancia_m'], i['modo'])) if i['tolerancia_m'] else 'no aplica',
            '%.0f KB' % (i['bytes'] / 1024)))
    L += ['', '## Campos publicados', '']
    for i in infos:
        L.append('- **%s**: %s%s' % (i['titulo'], ', '.join('`%s`' % c for c in i['campos']), ('. Fuente: %s' % i['fuente']) if i['fuente'] else ''))
    L += ['', '## Cómo se decide la simplificación', '',
          'La tolerancia es medio píxel en el zoom máximo en que se usa la capa (`zoom_max`).',
          'A la latitud de Loja, un píxel mide 2,4 m en zoom 16, 9,5 m en zoom 14 y 38 m en zoom 12.',
          'Los polígonos que comparten bordes (parroquias) se simplifican juntos para que no queden huecos.', '']
    with open(os.path.join(REPO, 'data', 'web', 'LEEME.md'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(L))


def main():
    ap = argparse.ArgumentParser(description='Convierte las capas del proyecto en capas ligeras para la web.')
    ap.add_argument('--originales', metavar='RUTA', help='carpeta privada con los SHP y GPKG originales')
    ap.add_argument('--solo', metavar='ID', action='append', help='convierte solo esta capa (se puede repetir)')
    ap.add_argument('--comprobar', action='store_true', help='informa y no escribe nada')
    a = ap.parse_args()

    cfg = json.load(open(CONFIG, encoding='utf-8'))
    limite = cfg.get('limite_mb', 5) * 1024 * 1024
    sello = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    colecciones, infos = {}, []
    os.makedirs(os.path.join(REPO, 'data', 'web'), exist_ok=True)
    for capa in cfg['capas']:
        if a.solo and capa['id'] not in a.solo:
            continue
        fc, texto, info, g = convertir(capa, a.originales, cfg['decimales'])
        colecciones[capa['id']] = fc
        infos.append(info)
        print('%-20s %4d entidades · vértices %6d → %6d · tolerancia %5.1f m (%s) · %6.0f KB%s'
              % (info['id'], info['entidades'], info['vertices_origen'], info['vertices'], info['tolerancia_m'], info['modo'], info['bytes'] / 1024,
                 '' if info['original_intacto'] is None else (' · original intacto' if info['original_intacto'] else ' · ¡EL ORIGINAL CAMBIÓ!')))
        if info['original_intacto'] is False:
            sys.exit('DETENIDO: el original de «%s» cambió durante la conversión.' % capa['id'])
        if a.comprobar:
            continue
        ruta = os.path.join(REPO, capa['salida'])
        with open(ruta, 'w', encoding='utf-8', newline='\n') as f:
            f.write(texto)
        if info['bytes'] > limite:
            fgb = os.path.splitext(ruta)[0] + '.fgb'
            gpd.GeoDataFrame.from_features(fc['features'], crs='EPSG:4326').to_file(fgb, driver='FlatGeobuf')
            print('    ⚠ supera %d MB: escrito además %s (FlatGeobuf). Cárgala por partes o pásala a PMTiles.' % (cfg.get('limite_mb', 5), os.path.relpath(fgb, REPO)))
    if a.comprobar:
        print('Modo --comprobar: no se escribió ningún archivo.')
        return
    for regla in cfg.get('js', []):
        if all(cid in colecciones for cid in regla['de']):
            ruta = escribir_js(regla, colecciones, sello)
            print('%-20s %6.0f KB  (variable %s para el visor 3D)' % (os.path.relpath(ruta, REPO), os.path.getsize(ruta) / 1024, regla['constante']))
    if not a.solo:
        escribir_leeme(infos, cfg, sello)
    print('Escritas %d capas en data/web' % len(infos))


if __name__ == '__main__':
    main()
