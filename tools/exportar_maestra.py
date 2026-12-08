#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Exporta la BASE MAESTRA SPT (privada) a los datos públicos del visor 3D.

USO (desde la carpeta del repositorio)
    python tools/exportar_maestra.py RUTA/BASE_MAESTRA_SPT_AAAAMMDD.xlsx
    python tools/exportar_maestra.py RUTA/maestra.xlsx --comparar      # solo informa qué cambiaría; no escribe
    python tools/exportar_maestra.py RUTA/maestra.xlsx --ebk CARPETA   # además: puntos para EBK3D (privados)

ENTRADA
    La maestra descargada de Google Sheets: Archivo > Descargar > Microsoft Excel (.xlsx).
    El .xlsx es privado (nombres de clientes): NO se guarda en el repositorio.

SALIDA
    3d/data/sondeos.js      un registro por sondeo con coordenadas válidas
    3d/data/intervalos.js   un registro por estrato apto para 3D (pestaña 09_GEO3D_EXPORT)
    3d/data/meta.js         fecha, fuente y conteos

REQUISITOS
    Python 3.8 o superior y la librería openpyxl  (pip install openpyxl)

PRIVACIDAD
    Lo publicado no lleva nombres de clientes, propietarios, proyectos ni identificadores internos.
    Cada sondeo se publica con un código anónimo estable: "SPT-" + 6 primeros caracteres de SHA-1(id_spt).
    Antes de escribir, el programa revisa que ningún identificador interno ni nombre aparezca en la salida.

REGLAS DE CÁLCULO (las mismas de la exportación del 25/10/2026, más lo marcado como NUEVO)
    Sondeo publicado ... este y norte numéricos y crs_epsg sin BLOQUEADO / CONFLICTO / PENDIENTE_UBICACION.
    lon, lat ........... UTM zona 17 Sur (EPSG:32717) a WGS84, serie de Krüger.
    anio ............... año de fecha_informe si es una fecha limpia; si no, el año del id del sondeo.
    estado_revision .... "Revisión parcial · cota pendiente" si estado_qa trae VERTICAL, NO_PUBLICAR o NO_APTO.
                         NUEVO: añade "· ubicación estimada" cuando crs_epsg dice ESTIMADO.
    n60_2m_rep/est ..... mediana de los N60 (reportados / estimados) con inicio de ensayo entre 1,5 y 2,5 m.
    hum_med ............ mediana de la humedad de referencia de sus intervalos 3D.
    qadm_kg_cm2, df_m .. se leen de 02_SONDEOS, columnas qadm_adoptada_kg_cm2, df_adoptada_m y qadm_origen
                         (desde el 08/12/2026). Es el valor adoptado o seleccionado por el informe cuando lo
                         declara; qadm_origen dice de dónde sale:
                           ADOPTADA_INFORME        valor adoptado o seleccionado en el informe
                           SELECCION_DISCORDANTE   el informe trae dos selecciones; se toma la menor
                           VALOR_UNICO_INFORME     el informe da un solo valor para el sondeo
                           MEDIANA_ALTERNATIVAS    el informe tabula alternativas sin adoptar ninguna
                           LEGADO_REVISADO         registro histórico revisado (15_VINCULO_LEGADO)
                           CONJUNTO_INFORME        cálculo conjunto del informe
                         Para cambiar lo que se publica de un sondeo basta editar esas celdas en la maestra.
                         Si el .xlsx es anterior y no trae esas columnas, se usa la regla antigua:
                         fila ADOPTADA_ de 07, mediana de 07, legado o cálculo conjunto.
    Intervalos ......... filas de 09_GEO3D_EXPORT con estado "APTO…". La descripción se publica sin las notas
                         internas de revisión (se corta en ';', '(', ' - SUCS', '. ', ', perfil…').
                         NUEVO: humedad_estimada = true si el estado dice HUMEDAD_CON_ESTIMACION.
"""
import argparse
import datetime
import hashlib
import json
import math
import os
import re
import statistics
import sys
import unicodedata

try:
    from openpyxl import Workbook, load_workbook
except ImportError:  # mensaje claro para quien ejecuta por primera vez
    sys.exit('Falta la librería openpyxl. Instálala con:  pip install openpyxl')

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(REPO, '3d', 'data')
PESTANAS = ['01_INVENTARIO', '02_SONDEOS', '04_SPT_ENSAYOS', '05_LABORATORIO', '07_CAPACIDAD',
            '09_GEO3D_EXPORT', '15_VINCULO_LEGADO', '21_N60_ESTIMADO']
N60_METODO = ('N_campo x CE(1,0) x CB(1,0) x CR(0,75|0,85|0,95|1,0 por profundidad) x CS(1,0); '
              'ver 21_N60_ESTIMADO!N1:N6')


# --------------------------------------------------------------------------- utilidades
def num(x):
    """Número o None. Acepta textos con coma decimal ('5,5')."""
    if isinstance(x, bool) or x is None:
        return None
    if isinstance(x, (int, float)):
        return float(x)
    if isinstance(x, str):
        try:
            return float(x.strip().replace(',', '.'))
        except ValueError:
            return None
    return None


def sin_tildes(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')


def codigo_publico(id_spt):
    """Código anónimo estable del sondeo."""
    return 'SPT-' + hashlib.sha1(id_spt.encode('utf-8')).hexdigest()[:6].upper()


def mediana(valores):
    v = [x for x in valores if x is not None]
    return statistics.median(v) if v else None


def leer_maestra(ruta):
    """Devuelve {pestaña: [filas como diccionario]} con los valores ya calculados de cada celda."""
    wb = load_workbook(ruta, data_only=True, read_only=True)
    faltan = [p for p in PESTANAS if p not in wb.sheetnames]
    if faltan:
        sys.exit('El archivo no parece la base maestra: faltan las pestañas ' + ', '.join(faltan))
    tablas = {}
    for nombre in PESTANAS:
        filas = wb[nombre].iter_rows(values_only=True)
        cab = [str(h) if h is not None else None for h in next(filas)]
        out = []
        for n, r in enumerate(filas, start=2):
            if r is None or all(x in (None, '') for x in r):
                continue
            r = list(r) + [None] * (len(cab) - len(r))
            d = {h: (None if x == '' else x) for h, x in zip(cab, r) if h}
            d['_fila'] = n
            out.append(d)
        tablas[nombre] = out
    wb.close()
    return tablas


def agrupar(filas, clave):
    g = {}
    for r in filas:
        k = r.get(clave)
        if k not in (None, ''):
            g.setdefault(k, []).append(r)
    return g


# --------------------------------------------------------------------------- coordenadas
_A, _FI, _K0, _E0, _N0, _LON0 = 6378137.0, 298.257223563, 0.9996, 500000.0, 10000000.0, -81.0


def utm17s_a_lonlat(este, norte):
    """UTM zona 17 Sur (EPSG:32717) -> longitud, latitud WGS84 (grados). Serie de Krüger."""
    f = 1 / _FI
    n = f / (2 - f)
    aq = _A / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64)
    xi = (norte - _N0) / (_K0 * aq)
    eta = (este - _E0) / (_K0 * aq)
    b1 = n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96
    b2 = n ** 2 / 48 + n ** 3 / 15
    b3 = 17 * n ** 3 / 480
    xi_p = xi - (b1 * math.sin(2 * xi) * math.cosh(2 * eta) + b2 * math.sin(4 * xi) * math.cosh(4 * eta)
                 + b3 * math.sin(6 * xi) * math.cosh(6 * eta))
    eta_p = eta - (b1 * math.cos(2 * xi) * math.sinh(2 * eta) + b2 * math.cos(4 * xi) * math.sinh(4 * eta)
                   + b3 * math.cos(6 * xi) * math.sinh(6 * eta))
    chi = math.asin(math.sin(xi_p) / math.cosh(eta_p))
    d1 = 2 * n - 2 * n ** 2 / 3 - 2 * n ** 3
    d2 = 7 * n ** 2 / 3 - 8 * n ** 3 / 5
    d3 = 56 * n ** 3 / 15
    lat = chi + d1 * math.sin(2 * chi) + d2 * math.sin(4 * chi) + d3 * math.sin(6 * chi)
    lon = math.radians(_LON0) + math.atan2(math.sinh(eta_p), math.cos(xi_p))
    return math.degrees(lon), math.degrees(lat)


def dentro_del_poligono(lon, lat, anillo):
    """Punto en polígono (ray casting). anillo = [[lon, lat], …]."""
    c = False
    n = len(anillo)
    for i in range(n):
        x1, y1 = anillo[i]
        x2, y2 = anillo[(i + 1) % n]
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            c = not c
    return c


# --------------------------------------------------------------------------- reglas por sondeo
def en_mapa(s):
    e, n = num(s.get('este')), num(s.get('norte'))
    if e is None or n is None:
        return False
    if re.search(r'BLOQUEADO|CONFLICTO|PENDIENTE_UBICACION', str(s.get('crs_epsg') or '')):
        return False
    return 160000 <= e <= 840000 and 1000000 <= n <= 10000000


def anio_de(s, informe):
    f = informe.get('fecha_informe') if informe else None
    if isinstance(f, (datetime.date, datetime.datetime)):
        return f.year
    t = str(f or '')
    m = re.fullmatch(r'\s*(20\d\d)-\d\d-\d\d\s*', t) or re.fullmatch(r'\s*\d{1,2}/\d{1,2}/(20\d\d)\s*', t)
    if m:
        return int(m.group(1))
    m = re.search(r'-(20\d\d)-', s['id_spt'])
    return int(m.group(1)) if m else None


def nivel_freatico_txt(nf, prof):
    t = sin_tildes(str(nf or '')).upper().strip()
    if not t or t.startswith('NO CONFIRMADO'):
        return 'No documentado'
    if 'DISCORDANTE' in t or (re.search(r'\bNO\b', t) and re.search(r'\bSI\b', t)):
        return 'Discordante entre documentos'
    if t.startswith('NO'):
        return 'No'
    if t.startswith('SI') or 'DETECTADO' in t:
        p = num(prof)
        return 'Sí' if p is None else 'Sí · ' + str(p).replace('.', ',') + ' m'
    return 'No documentado'


def estado_revision_txt(s):
    t = 'Revisión parcial'
    if re.search(r'VERTICAL|NO_PUBLICAR|NO_APTO', str(s.get('estado_qa') or '')):
        t += ' · cota pendiente'
    if 'ESTIMADO' in str(s.get('crs_epsg') or ''):
        t += ' · ubicación estimada'
    return t


def n60_a_2m(filas, campo):
    v = []
    for r in filas:
        p, x = num(r.get('prof_inicio_m')), num(r.get(campo))
        if p is not None and x is not None and 1.5 - 1e-9 <= p <= 2.5 + 1e-9:
            v.append(x)
    return mediana(v)


ADOPTADA = re.compile(r'^(VIGENTE; .*?)?ADOPTADA_')


def capacidad(s, cap_sondeo, cap_informe, legado):
    """(qadm_kg_cm2, df_m, origen). Lee las columnas de 02_SONDEOS; sin ellas aplica la regla antigua."""
    if 'qadm_origen' in s:
        origen = s.get('qadm_origen')
        q = num(s.get('qadm_adoptada_kg_cm2'))
        if q is None or origen in (None, 'SIN_DATO'):
            return None, None, None
        return q, num(s.get('df_adoptada_m')), str(origen)
    filas = [r for r in cap_sondeo.get(s['id_spt'], []) if num(r.get('qadm_kg_cm2')) is not None]
    adopt = [r for r in filas if ADOPTADA.match(str(r.get('alcance_calculo') or ''))]
    if adopt:
        vig = [r for r in adopt if str(r.get('alcance_calculo')).startswith('VIGENTE')] or adopt
        q = mediana([num(r['qadm_kg_cm2']) for r in vig])
        df = mediana([num(r.get('Df_m')) if num(r.get('Df_m')) is not None else num(r.get('prof_apoyo_m')) for r in vig])
        return q, df, 'ADOPTADA_INFORME'
    if filas:
        return (mediana([num(r['qadm_kg_cm2']) for r in filas]),
                mediana([num(r.get('prof_apoyo_m')) for r in filas]), 'CALCULO_07')
    leg = [num(r.get('qadm_legacy_kg_cm2_revisado')) for r in legado.get(s['id_spt'], [])]
    if mediana(leg) is not None:
        return mediana(leg), None, 'LEGADO_REVISADO'
    conj = [r for r in cap_informe.get(s.get('id_informe'), []) if num(r.get('qadm_kg_cm2')) is not None]
    if conj:
        return (mediana([num(r['qadm_kg_cm2']) for r in conj]),
                mediana([num(r.get('prof_apoyo_m')) for r in conj]), 'CONJUNTO_INFORME')
    return None, None, None


CORTE_DESCRIPCION = re.compile(r'\s*(?:;|\(|\s[-–]\s|\.\s|,\s*perfil|,\s*no equivale|\s+según modelo|\s+en columna|,\s*rotulada)')


def descripcion_publica(texto):
    """Descripción del estrato sin las notas internas de revisión (lo que sigue a ';', '(', ' - SUCS', etc.)."""
    t = str(texto or '').strip()
    m = CORTE_DESCRIPCION.search(t)
    t = (t[:m.start()] if m else t).strip()
    t = re.sub(r',\s*[A-Z]{2}(?:-[A-Z]{2})?$', '', t)   # quita un código SUCS suelto al final (", ML")
    return t or None


def aashto_de(filas_lab):
    orden = sorted(range(len(filas_lab)), key=lambda k: (num(filas_lab[k].get('prof_desde_m')) is None,
                                                         num(filas_lab[k].get('prof_desde_m')) or 0.0, k))
    out = []
    for k in orden:
        a = str(filas_lab[k].get('aashto') or '').strip()
        if a and a not in out:
            out.append(a)
    return out


# --------------------------------------------------------------------------- construcción
def construir(T, nombre_fuente):
    informes = {r['id_informe']: r for r in T['01_INVENTARIO'] if r.get('id_informe')}
    g9 = agrupar(T['09_GEO3D_EXPORT'], 'id_spt')
    g4 = agrupar(T['04_SPT_ENSAYOS'], 'id_spt')
    g21 = agrupar(T['21_N60_ESTIMADO'], 'id_spt')
    g5 = agrupar(T['05_LABORATORIO'], 'id_spt')
    g7 = agrupar(T['07_CAPACIDAD'], 'id_spt')
    g7i = agrupar(T['07_CAPACIDAD'], 'id_informe')
    g15 = agrupar(T['15_VINCULO_LEGADO'], 'id_spt_validado')
    apto = lambda r: str(r.get('estado_qa') or '').startswith('APTO')

    sondeos, intervalos, pos = [], [], {}
    for s in T['02_SONDEOS']:
        if not s.get('id_spt') or not en_mapa(s):
            continue
        cod = codigo_publico(s['id_spt'])
        este, norte = num(s['este']), num(s['norte'])
        lon, lat = utm17s_a_lonlat(este, norte)
        pos[s['id_spt']] = (cod, lon, lat)
        ints = [r for r in g9.get(s['id_spt'], []) if apto(r)]
        rep = [num(r.get('n60_ref_reportado')) for r in ints if num(r.get('n60_ref_reportado')) is not None]
        est = [num(r.get('n60_ref_estimado')) for r in ints if num(r.get('n60_ref_estimado')) is not None]
        q, df, qo = capacidad(s, g7, g7i, g15)
        aas = aashto_de(g5.get(s['id_spt'], []))
        canton = (informes.get(s.get('id_informe')) or {}).get('canton')
        sondeos.append({
            'id_spt': cod,
            'nivel_freatico': nivel_freatico_txt(s.get('nivel_freatico'), s.get('prof_nf_m')),
            'estado_revision': estado_revision_txt(s),
            'codigo_publico': cod,
            'canton': str(canton).title() if canton else None,
            'anio': anio_de(s, informes.get(s.get('id_informe'))),
            'lon': lon, 'lat': lat, 'este': este, 'norte': norte,
            'elevacion_msnm': num(s.get('elevacion_msnm')),
            'profundidad_total_m': num(s.get('profundidad_total_m')),
            'prof_nf_m': num(s.get('prof_nf_m')),
            'crs_epsg': (re.match(r'\d+', str(s.get('crs_epsg') or '')) or [None])[0],
            'n_intervalos': float(len(ints)) if ints else None,
            'n60_rep_min': min(rep) if rep else None, 'n60_rep_max': max(rep) if rep else None,
            'n60_est_min': min(est) if est else None, 'n60_est_max': max(est) if est else None,
            'n60_2m_rep': n60_a_2m(g4.get(s['id_spt'], []), 'n60'),
            'n60_2m_est': n60_a_2m(g21.get(s['id_spt'], []), 'n60_estimado'),
            'hum_med': mediana([num(r.get('humedad_ref_pct')) for r in ints]),
            'qadm_kg_cm2': q, 'df_m': df, 'qadm_origen': qo,
            'aashto_ref': aas[0] if aas else None,
            'aashto_lista': ', '.join(aas) if aas else None,
        })

    for r in T['09_GEO3D_EXPORT']:
        if not apto(r) or r.get('id_spt') not in pos:
            continue
        cod, lon, lat = pos[r['id_spt']]
        fila = {
            'id_spt': cod, 'descripcion': descripcion_publica(r.get('descripcion')), 'sucs': descripcion_publica(r.get('sucs')), 'codigo_publico': cod,
            'lon': lon, 'lat': lat, 'cota_sondeo_m': num(r.get('cota_sondeo_m')),
            'prof_desde_m': num(r.get('prof_desde_m')), 'prof_hasta_m': num(r.get('prof_hasta_m')),
            'z_top_m': num(r.get('z_top_m')), 'z_bottom_m': num(r.get('z_bottom_m')),
            'n60_ref_reportado': num(r.get('n60_ref_reportado')), 'n60_ref_estimado': num(r.get('n60_ref_estimado')),
            'n_campo_ref': num(r.get('n_campo_ref')), 'origen_n60': r.get('origen_n60'),
            'humedad_ref_pct': num(r.get('humedad_ref_pct')),
        }
        if 'HUMEDAD_CON_ESTIMACION' in str(r.get('estado_qa') or ''):
            fila['humedad_estimada'] = True
        intervalos.append(fila)

    ahora = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    meta = {
        'fecha_export': ahora, 'fuente': nombre_fuente,
        'crs_origen': 'EPSG:32717 (declarado por practica de campo)',
        'n_sondeos': sum(1 for s in T['02_SONDEOS'] if s.get('id_spt')),
        'n_sondeos_mapa': len(sondeos), 'n_sondeos_publicos': len(sondeos),
        'n_intervalos_3d': len(intervalos), 'n60_estimado_metodo': N60_METODO,
    }
    return sondeos, intervalos, meta


# --------------------------------------------------------------------------- privacidad
def revisar_privacidad(T, *bloques):
    """Detiene la exportación si un identificador interno o un nombre aparece en lo que se va a publicar."""
    texto = sin_tildes(' '.join(json.dumps(b, ensure_ascii=False) for b in bloques)).upper()
    prohibidos = set()
    for s in T['02_SONDEOS']:
        for k in ('id_spt', 'id_informe'):
            if s.get(k):
                prohibidos.add(str(s[k]))
    for r in T['01_INVENTARIO']:
        for k in ('proyecto', 'propietario_predio', 'beneficiario_proyecto'):
            v = str(r.get(k) or '').strip()
            if len(v) >= 8:
                prohibidos.add(v)
    fugas = sorted(p for p in prohibidos if sin_tildes(p).upper() in texto)
    if fugas:
        sys.exit('EXPORTACIÓN DETENIDA: aparecerían datos privados en la salida: ' + '; '.join(fugas[:10]))
    return len(prohibidos)


# --------------------------------------------------------------------------- lectura / escritura .js
def leer_js(ruta):
    if not os.path.exists(ruta):
        return None
    t = open(ruta, encoding='utf-8').read()
    m = re.search(r'const\s+\w+\s*=\s*', t)
    return json.loads(t[m.end():].rstrip().rstrip(';'))


def escribir_js(ruta, constante, obj, sello):
    with open(ruta, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Generado por tools/exportar_maestra.py — %s\n' % sello)
        f.write('const %s = %s;\n' % (constante, json.dumps(obj, ensure_ascii=False)))


def igual(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return abs(a - b) <= 1e-7
    return a == b


def comparar(sondeos, intervalos):
    """Resumen de diferencias frente a lo que hoy está publicado en 3d/data."""
    viejo_s = leer_js(os.path.join(DATA, 'sondeos.js')) or []
    viejo_i = leer_js(os.path.join(DATA, 'intervalos.js')) or []
    vs = {s['id_spt']: s for s in viejo_s}
    ns = {s['id_spt']: s for s in sondeos}
    nuevos = [c for c in ns if c not in vs]
    quitados = [c for c in vs if c not in ns]
    cambios = {}
    for c in ns:
        if c in vs:
            dif = [k for k in ns[c] if not igual(ns[c].get(k), vs[c].get(k))]
            if dif:
                cambios[c] = dif

    def por_orden(lista):
        cuenta, out = {}, {}
        for i in lista:
            k = cuenta.get(i['id_spt'], 0)
            cuenta[i['id_spt']] = k + 1
            out[(i['id_spt'], k)] = i
        return out
    vi, ni = por_orden(viejo_i), por_orden(intervalos)
    cambios_i = {}
    for k in ni:
        if k in vi:
            dif = [c for c in sorted(set(ni[k]) | set(vi[k])) if not igual(ni[k].get(c), vi[k].get(c))]
            if dif:
                cambios_i[k] = dif
    print('Comparación con lo publicado')
    print('  sondeos:    %d publicados -> %d  (nuevos %d, retirados %d, con cambios %d)'
          % (len(vs), len(ns), len(nuevos), len(quitados), len(cambios)))
    print('  intervalos: %d publicados -> %d  (nuevos %d, retirados %d, con cambios %d)'
          % (len(vi), len(ni), len([k for k in ni if k not in vi]), len([k for k in vi if k not in ni]), len(cambios_i)))
    for c, dif in list(cambios.items())[:25]:
        print('    %s: %s' % (c, ', '.join('%s %r -> %r' % (k, vs[c].get(k), ns[c].get(k)) for k in dif)))
    for k, dif in list(cambios_i.items())[:25]:
        print('    %s estrato %d: %s' % (k[0], k[1] + 1, ', '.join('%s %r -> %r' % (c, vi[k].get(c), ni[k].get(c)) for c in dif)))
    return dict(nuevos=nuevos, quitados=quitados, cambios=cambios, cambios_i=cambios_i)


# --------------------------------------------------------------------------- puntos para EBK3D (privado)
def exportar_ebk(T, carpeta, sondeos):
    """Puntos 3D (este, norte, z) dentro del perímetro urbano de Loja para Empirical Bayesian Kriging 3D.
    Archivo privado: conserva id_spt para poder cotejar con la maestra. No subir al repositorio."""
    t = open(os.path.join(DATA, 'perimetro.js'), encoding='utf-8').read()
    anillo = json.loads(t[t.find('=') + 1:].strip().rstrip(';'))['coordinates'][0]
    pub = {s['id_spt']: s for s in sondeos}
    son = {}
    for s in T['02_SONDEOS']:
        if not s.get('id_spt') or not en_mapa(s) or num(s.get('elevacion_msnm')) is None:
            continue
        p = pub[codigo_publico(s['id_spt'])]
        if dentro_del_poligono(p['lon'], p['lat'], anillo):
            son[s['id_spt']] = (s, p)
    g21 = {r['id_ensayo']: r for r in T['21_N60_ESTIMADO'] if r.get('id_ensayo')}
    cab_n = ['codigo', 'id_spt', 'este', 'norte', 'z_msnm', 'prof_m', 'n60', 'origen_n60', 'n_campo', 'cota_sondeo_m', 'estado_revision', 'apto_recomendado']
    cab_h = ['codigo', 'id_spt', 'este', 'norte', 'z_msnm', 'prof_m', 'humedad_pct', 'origen', 'cota_sondeo_m', 'estado_revision', 'apto_recomendado']
    fn, fh = [], []
    for r in T['04_SPT_ENSAYOS']:
        if r.get('id_spt') not in son:
            continue
        s, p = son[r['id_spt']]
        d = num(r.get('prof_inicio_m'))
        n60, origen = num(r.get('n60')), 'REPORTADO'
        if n60 is None:
            e = g21.get(r.get('id_ensayo'))
            n60, origen = (num(e.get('n60_estimado')) if e else None), 'ESTIMADO'
        if d is None or n60 is None:
            continue  # rechazos y ensayos sin N numérico no entran
        prof = d + 0.30  # centro del tramo que cuenta para N (15 a 45 cm)
        limpio = p['estado_revision'] == 'Revisión parcial'
        fn.append([p['codigo_publico'], s['id_spt'], p['este'], p['norte'], round(p['elevacion_msnm'] - prof, 3), prof, n60,
                   origen, num(r.get('n_campo')), p['elevacion_msnm'], p['estado_revision'], 1 if limpio else 0])
    for r in T['05_LABORATORIO']:
        if r.get('id_spt') not in son:
            continue
        s, p = son[r['id_spt']]
        a, b, h = num(r.get('prof_desde_m')), num(r.get('prof_hasta_m')), num(r.get('humedad_pct'))
        if a is None or h is None:
            continue
        prof = (a + (b if b is not None else a + 0.45)) / 2
        estimado = 'ESTIMADO' in str(r.get('estado_qa') or '')
        limpio = p['estado_revision'] == 'Revisión parcial' and not estimado
        fh.append([p['codigo_publico'], s['id_spt'], p['este'], p['norte'], round(p['elevacion_msnm'] - prof, 3), round(prof, 3), h,
                   'ESTIMADO' if estimado else 'MEDIDO', p['elevacion_msnm'], p['estado_revision'], 1 if limpio else 0])
    os.makedirs(carpeta, exist_ok=True)
    sello = datetime.datetime.now().strftime('%Y%m%d')
    wb = Workbook()
    hoja = wb.active
    hoja.title = 'LEEME'
    for linea in [
        'Puntos para EBK3D — perímetro urbano de Loja — generado el ' + sello,
        'CRS horizontal: WGS84 / UTM zona 17 Sur (EPSG:32717). Z = cota del sondeo − profundidad (msnm).',
        'N60_3D: un punto por ensayo SPT. N60 reportado si existe; si no, el estimado de 21_N60_ESTIMADO. Sin rechazos.',
        'HUMEDAD_3D: un punto por muestra de laboratorio. origen = MEDIDO o ESTIMADO.',
        'apto_recomendado = 1: sondeo sin cota pendiente ni ubicación estimada, y valor medido. Filtro sugerido en ArcGIS Pro.',
        'Alternativa: interpolar por profundidad usando Z = −prof_m; así una cota pendiente no desplaza el perfil.',
        'Si hay muestras repetidas en el mismo XYZ, EBK3D las trata como puntos coincidentes (usar la media).',
        'ArcGIS Pro: Excel To Table > XY Table To Point (X = este, Y = norte, Z = z_msnm, EPSG:32717) > Empirical Bayesian Kriging 3D.',
        'Archivo privado: conserva id_spt. No publicar.',
    ]:
        hoja.append([linea])
    for titulo, cab, filas in (('N60_3D', cab_n, fn), ('HUMEDAD_3D', cab_h, fh)):
        h = wb.create_sheet(titulo)
        h.append(cab)
        for f in filas:
            h.append(f)
    ruta = os.path.join(carpeta, 'EBK3D_puntos_urbano_Loja_%s.xlsx' % sello)
    wb.save(ruta)
    print('EBK3D: %d sondeos urbanos · %d puntos N60 (%d recomendados) · %d puntos de humedad (%d recomendados)'
          % (len(son), len(fn), sum(f[-1] for f in fn), len(fh), sum(f[-1] for f in fh)))
    print('       ' + ruta)
    return ruta


# --------------------------------------------------------------------------- principal
def main():
    ap = argparse.ArgumentParser(description='Exporta la base maestra SPT a los datos del visor 3D.')
    ap.add_argument('maestra', help='ruta del .xlsx descargado de la base maestra')
    ap.add_argument('--comparar', action='store_true', help='solo muestra las diferencias; no escribe archivos')
    ap.add_argument('--ebk', metavar='CARPETA', help='escribe además los puntos para EBK3D en esa carpeta (privado)')
    a = ap.parse_args()

    print('Leyendo ' + a.maestra + ' …')
    T = leer_maestra(a.maestra)
    sondeos, intervalos, meta = construir(T, os.path.basename(a.maestra))
    n = revisar_privacidad(T, sondeos, intervalos, meta)
    print('Privacidad: %d identificadores y nombres internos comprobados; ninguno aparece en la salida.' % n)
    print('Sondeos en la maestra: %d · publicados en el mapa: %d · intervalos 3D: %d'
          % (meta['n_sondeos'], meta['n_sondeos_mapa'], meta['n_intervalos_3d']))
    comparar(sondeos, intervalos)
    if a.ebk:
        exportar_ebk(T, a.ebk, sondeos)
    if a.comparar:
        print('Modo --comparar: no se escribió ningún archivo.')
        return
    sello = meta['fecha_export']
    escribir_js(os.path.join(DATA, 'meta.js'), 'META', meta, sello)
    escribir_js(os.path.join(DATA, 'sondeos.js'), 'SONDEOS', sondeos, sello)
    escribir_js(os.path.join(DATA, 'intervalos.js'), 'INTERVALOS', intervalos, sello)
    print('Escritos: 3d/data/meta.js, 3d/data/sondeos.js, 3d/data/intervalos.js')


if __name__ == '__main__':
    main()
