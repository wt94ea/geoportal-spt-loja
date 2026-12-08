#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Prueba una página en un navegador real a 390 px (teléfono) y 1440 px (escritorio).

USO
    1. Sirve el repositorio en local, en otra terminal:   python -m http.server 8000
    2. Ejecuta la prueba:
           python tools/probar_sitio.py http://localhost:8000/
           python tools/probar_sitio.py http://localhost:8000/ --capturas capturas/portada --pagina-completa
           python tools/probar_sitio.py http://localhost:8000/ --enlace "Explorar Loja en 3D=https://geoportal.geoarquitec.com/3d/"

REQUISITOS (una sola vez)
    pip install playwright
    playwright install chromium

QUÉ REVISA EN CADA ANCHO
    Consola ......... errores de JavaScript y archivos que no cargan.
    Desborde ........ que la página no se desplace en horizontal.
    Imágenes ........ que carguen, tengan atributo alt, usen WebP y lazy loading fuera de la primera pantalla.
    Teclado ......... recorre la página con Tab: cada parada debe verse en pantalla y tener foco visible.
    Menú móvil ...... a 390 px: se abre con Enter, expone aria-expanded y se cierra con Escape.
    Táctil .......... a 390 px: controles de al menos 44 x 44 px (se excluyen los enlaces dentro de un párrafo).
    Contraste ....... texto sobre fondo liso según WCAG 2.1 AA (4,5:1; 3:1 en texto grande).
                      El texto sobre imagen o degradado se lista aparte para revisarlo a ojo.
    Metadatos ....... idioma, título, descripción y Open Graph.
    Enlaces ......... con --enlace "Texto=URL" comprueba el destino de un enlace o botón.

SALIDA
    Un informe por ancho y un resumen final. Termina con código 1 si hay algún fallo.
    Los avisos (⚠) no hacen fallar la prueba: son cosas que conviene mirar.
"""
import argparse
import asyncio
import json
import os
import sys

try:
    from playwright.async_api import async_playwright
except ImportError:
    sys.exit('Falta Playwright. Instálalo con:\n    pip install playwright\n    playwright install chromium')

ANCHOS = ((1440, 900, False), (390, 844, True))
ARGS_GL = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--ignore-gpu-blocklist', '--disable-dev-shm-usage']

JS_AUDITORIA = r"""
(opc) => {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const nombre = (e) => (e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || e.getAttribute('alt') || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 48);
  const des = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '');
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]) => 0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
  // Cualquier color CSS (rgb, rgba, color(srgb …), color-mix…) a [r, g, b, a]: se pinta en un lienzo de 1 px y se lee.
  const lienzo = document.createElement('canvas'); lienzo.width = lienzo.height = 1;
  const ctx = lienzo.getContext('2d', { willReadFrequently: true }); const cache = new Map();
  const rgba = (t) => {
    if (cache.has(t)) return cache.get(t);
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = t; ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data; const v = [d[0], d[1], d[2], d[3] / 255];
    cache.set(t, v); return v;
  };
  const sobre = (f, b) => { const a = f[3] === undefined ? 1 : f[3]; return [0, 1, 2].map((i) => f[i] * a + b[i] * (1 - a)); };
  // Fondo efectivo de un elemento: sube por los ancestros mezclando colores semitransparentes.
  const fondo = (e) => {
    const capas = []; let imagen = false;
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== 'none') imagen = true;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) { capas.push(c); if (c[3] >= 0.999) break; }
    }
    let base = [255, 255, 255];
    for (const c of capas.reverse()) base = sobre(c, base);
    return { color: base, imagen };
  };
  const sobreImagen = (e) => {   // ¿hay una imagen, un vídeo o un lienzo detrás del texto?
    const r = e.getBoundingClientRect();
    return document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).some((x) => /^(IMG|VIDEO|CANVAS|PICTURE)$/.test(x.tagName) && !e.contains(x));
  };

  const out = { meta: {}, imagenes: [], contraste: [], sobreImagen: [], tactil: [], encabezados: [] };
  const m = (sel, attr = 'content') => { const e = document.querySelector(sel); return e ? e.getAttribute(attr) : null; };
  out.meta = { idioma: document.documentElement.lang, titulo: document.title, descripcion: m('meta[name=description]'), viewport: m('meta[name=viewport]'),
    'og:title': m('meta[property="og:title"]'), 'og:description': m('meta[property="og:description"]'), 'og:image': m('meta[property="og:image"]'), 'og:url': m('meta[property="og:url"]'),
    canonical: m('link[rel=canonical]', 'href'), h1: document.querySelectorAll('h1').length };
  out.encabezados = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(vis).map((h) => +h.tagName[1]);
  out.desborde = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  out.alto = document.documentElement.scrollHeight;

  const altoVentana = innerHeight;
  document.querySelectorAll('img').forEach((i) => {
    const r = i.getBoundingClientRect();
    out.imagenes.push({ src: (i.currentSrc || i.src).split('/').pop().split('?')[0].slice(0, 60), externa: (() => { try { return new URL(i.currentSrc || i.src, location.href).origin !== location.origin; } catch (e) { return false; } })(), alt: i.getAttribute('alt'), cargada: i.complete && i.naturalWidth > 0,
      lazy: i.loading === 'lazy', primeraPantalla: r.top + scrollY < altoVentana, visible: vis(i), ancho: Math.round(r.width), natural: i.naturalWidth });
  });

  // Contraste del texto visible
  const vistos = new Set();
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const txt = n.nodeValue.trim(); const e = n.parentElement;
    if (!txt || !e || vistos.has(e) || !vis(e) || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(e.tagName)) continue;
    if (e.closest('[aria-hidden="true"], [hidden], .leaflet-control-attribution, .maplibregl-ctrl-attrib')) continue;
    vistos.add(e);
    const s = getComputedStyle(e); const col = rgba(s.color); const f = fondo(e);
    const px = parseFloat(s.fontSize), peso = +s.fontWeight || 400; const grande = px >= 24 || (px >= 18.66 && peso >= 700);
    const item = { el: des(e), texto: txt.slice(0, 40), px: Math.round(px * 10) / 10 };
    if (f.imagen || sobreImagen(e)) { out.sobreImagen.push(item); continue; }
    const fg = sobre(col, f.color); const a = lum(fg), b = lum(f.color); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const min = grande ? 3 : 4.5;
    if (r < min - 0.005) out.contraste.push({ ...item, razon: Math.round(r * 100) / 100, minimo: min });
  }

  // Tamaño táctil
  if (opc.movil) {
    document.querySelectorAll('a[href], button, input, select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])').forEach((e) => {
      if (!vis(e) || e.disabled) return;
      const r = e.getBoundingClientRect();
      const enLinea = e.tagName === 'A' && getComputedStyle(e).display.startsWith('inline') && e.parentElement && /^(P|LI|SPAN|SMALL|FIGCAPTION|DD|TD)$/.test(e.parentElement.tagName) && e.parentElement.innerText.trim().length > (e.innerText || '').trim().length + 8;
      if (enLinea || e.closest('.leaflet-control-attribution, .maplibregl-ctrl-attrib')) return;
      if (r.width < 43.5 || r.height < 43.5) out.tactil.push({ el: des(e), nombre: nombre(e), tam: Math.round(r.width) + '×' + Math.round(r.height) });
    });
  }
  return out;
}
"""

JS_FOCO = r"""
() => {
  const e = document.activeElement;
  if (!e || e === document.body) return null;
  const s = getComputedStyle(e), r = e.getBoundingClientRect();
  const nombre = (e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || e.value || e.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 44);
  const anillo = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 1.5) || (s.boxShadow && s.boxShadow !== 'none' && /\d+px \d+px \d+px [1-9]/.test(s.boxShadow));
  if (!e.__paradaTab) e.__paradaTab = (window.__nTab = (window.__nTab || 0) + 1);   // identidad del elemento: dos enlaces pueden llamarse igual
  return { uid: e.__paradaTab, el: e.tagName.toLowerCase() + (e.id ? '#' + e.id : ''), nombre, anillo: !!anillo, outline: s.outlineStyle + ' ' + s.outlineWidth,
    enPantalla: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && r.width > 0 && r.height > 0,
    sinNombre: !nombre && !/^(input|select|textarea|canvas|div|iframe|video)$/.test(e.tagName.toLowerCase()) };
}
"""


def titulo(t):
    print('\n' + t)
    print('─' * len(t))


async def probar(pagina, url, w, movil, a, fallos, avisos):
    logs, caidas, http = [], [], []
    pagina.on('console', lambda m: logs.append(m.text[:170]) if m.type == 'error' else None)
    pagina.on('pageerror', lambda e: logs.append('Error de JavaScript: ' + str(e)[:170]))
    pagina.on('requestfailed', lambda r: caidas.append(r.url))
    pagina.on('response', lambda r: http.append((r.status, r.url)) if r.status >= 400 else None)
    await pagina.goto(url, wait_until='load', timeout=60000)
    try:
        await pagina.wait_for_load_state('networkidle', timeout=8000)
    except Exception:
        pass
    await pagina.evaluate('document.fonts.ready')
    await pagina.add_style_tag(content='html { scroll-behavior: auto !important; }')
    await pagina.wait_for_timeout(a.espera)
    marca = '[%d px] ' % w

    def falla(t):
        fallos.append(marca + t)
        print('  ✘ ' + t)

    def aviso(t):
        avisos.append(marca + t)
        print('  ⚠ ' + t)

    def bien(t):
        print('  ✔ ' + t)

    titulo('%d px · %s' % (w, url))
    r = await pagina.evaluate(JS_AUDITORIA, {'movil': movil})

    # consola y red
    externos = [u for u in caidas if not u.startswith(a.origen)]
    propios = [u for u in caidas if u.startswith(a.origen)] + [u for s, u in http if u.startswith(a.origen)]
    ruido = ('Failed to load resource', 'net::ERR_')
    errores = [l for l in logs if not any(x in l for x in ruido)]
    (falla if errores else bien)('Consola: %d error(es)%s' % (len(errores), ''.join('\n      ' + e for e in errores[:5])))
    (falla if propios else bien)('Archivos propios que no cargan: %d%s' % (len(propios), ''.join('\n      ' + u for u in sorted(set(propios))[:6])))
    if externos:
        hosts = sorted({u.split('/')[2] for u in externos})
        aviso('Recursos externos sin respuesta en este entorno (%d): %s' % (len(externos), ', '.join(hosts)))

    # desborde
    (falla if r['desborde'] > 1 else bien)('Desborde horizontal: %s' % ('%d px' % r['desborde'] if r['desborde'] > 1 else 'no'))

    # imágenes
    imgs = [i for i in r['imagenes'] if i['visible'] or i['lazy']]
    sin_alt = [i['src'] for i in r['imagenes'] if i['alt'] is None]
    rotas = [i['src'] for i in r['imagenes'] if not i['cargada'] and not i['lazy'] and not i.get('externa')]
    rotas_ext = [i['src'] for i in r['imagenes'] if not i['cargada'] and not i['lazy'] and i.get('externa')]
    no_webp = sorted({i['src'] for i in r['imagenes'] if not i['src'].lower().endswith(('.webp', '.svg', '.avif')) and i['natural'] > 96})
    no_lazy = sorted({i['src'] for i in r['imagenes'] if not i['primeraPantalla'] and not i['lazy']})
    (falla if sin_alt else bien)('Imágenes sin atributo alt: %d de %d%s' % (len(sin_alt), len(r['imagenes']), ''.join('\n      ' + s for s in sin_alt[:6])))
    (falla if rotas else bien)('Imágenes que no cargan: %d%s' % (len(rotas), ''.join('\n      ' + s for s in rotas[:6])))
    if rotas_ext:
        aviso('Imágenes de otro dominio sin respuesta en este entorno (teselas del mapa base, por ejemplo): %d' % len(rotas_ext))
    (aviso if no_webp else bien)('Imágenes que no son WebP: %d%s' % (len(no_webp), ''.join('\n      ' + s for s in no_webp[:8])))
    (aviso if no_lazy else bien)('Imágenes fuera de la primera pantalla sin lazy loading: %d%s' % (len(no_lazy), ''.join('\n      ' + s for s in no_lazy[:8])))

    # metadatos
    m = r['meta']
    faltan = [k for k in ('idioma', 'titulo', 'descripcion', 'viewport') if not m.get(k)]
    (falla if faltan else bien)('Metadatos básicos%s' % (': faltan ' + ', '.join(faltan) if faltan else ' (idioma «%s»)' % m['idioma']))
    og = [k for k in ('og:title', 'og:description', 'og:image', 'og:url') if not m.get(k)]
    (falla if og and not a.sin_og else bien)('Open Graph%s' % (': faltan ' + ', '.join(og) if og else ' completo'))
    (falla if m['h1'] != 1 else bien)('Un solo h1 (hay %d)' % m['h1'])
    saltos = [(x, y) for x, y in zip(r['encabezados'], r['encabezados'][1:]) if y - x > 1]
    (aviso if saltos else bien)('Jerarquía de encabezados%s' % (': salta de h%d a h%d' % saltos[0] if saltos else ' sin saltos'))

    # contraste
    c = r['contraste']
    (falla if c else bien)('Contraste AA: %d texto(s) por debajo del mínimo%s' % (len(c), ''.join('\n      %s «%s» %s:1 (mínimo %s)' % (x['el'], x['texto'], x['razon'], x['minimo']) for x in c[:8])))
    if r['sobreImagen']:
        aviso('Texto sobre imagen o degradado, revisar a ojo (%d): %s' % (len(r['sobreImagen']), '; '.join('«%s»' % x['texto'][:24] for x in r['sobreImagen'][:5])))

    # táctil
    if movil:
        t = r['tactil']
        (falla if t else bien)('Controles táctiles menores de 44 × 44 px: %d%s' % (len(t), ''.join('\n      %s «%s» %s' % (x['el'], x['nombre'], x['tam']) for x in t[:10])))

    # menú móvil
    if movil and a.menu:
        boton = pagina.locator(a.menu).first
        if await boton.count() and await boton.is_visible():
            await boton.focus()
            antes = await boton.get_attribute('aria-expanded')
            await pagina.keyboard.press('Enter')
            await pagina.wait_for_timeout(250)
            abierto = await boton.get_attribute('aria-expanded')
            await pagina.keyboard.press('Escape')
            await pagina.wait_for_timeout(250)
            cerrado = await boton.get_attribute('aria-expanded')
            ok = antes == 'false' and abierto == 'true' and cerrado == 'false'
            (bien if ok else falla)('Menú móvil con teclado: Enter abre (%s → %s), Escape cierra (→ %s)' % (antes, abierto, cerrado))
        else:
            aviso('No encuentro el botón de menú «%s» a este ancho' % a.menu)

    # teclado
    await pagina.evaluate('window.scrollTo(0, 0); document.activeElement && document.activeElement.blur()')
    paradas, vistas = [], set()
    for _ in range(a.tabs):
        await pagina.keyboard.press('Tab')
        await pagina.wait_for_timeout(60)
        f = await pagina.evaluate(JS_FOCO)
        if not f:
            continue
        clave = f['uid']
        if clave in vistas:
            break
        vistas.add(clave)
        paradas.append(f)
    sin_anillo = [p for p in paradas if not p['anillo']]
    fuera = [p for p in paradas if not p['enPantalla']]
    sin_nombre = [p for p in paradas if p['sinNombre']]
    (falla if not paradas else bien)('Teclado: %d paradas de Tab. Primeras: %s' % (len(paradas), ' → '.join((p['nombre'] or p['el'])[:22] for p in paradas[:6])))
    (falla if sin_anillo else bien)('Foco visible en todas las paradas%s' % (': faltan %d%s' % (len(sin_anillo), ''.join('\n      %s «%s» (%s)' % (p['el'], p['nombre'], p['outline']) for p in sin_anillo[:6])) if sin_anillo else ''))
    (falla if fuera else bien)('Foco siempre dentro de la pantalla%s' % (': %d fuera%s' % (len(fuera), ''.join('\n      %s «%s»' % (p['el'], p['nombre']) for p in fuera[:6])) if fuera else ''))
    (falla if sin_nombre else bien)('Controles con nombre accesible%s' % (': %d sin nombre%s' % (len(sin_nombre), ''.join('\n      ' + p['el'] for p in sin_nombre[:6])) if sin_nombre else ''))

    # enlaces esperados
    for par in a.enlace:
        texto, _, esperado = par.partition('=')
        loc = pagina.get_by_role('link', name=texto).first
        if not await loc.count():
            falla('Enlace «%s»: no existe' % texto)
            continue
        href = await loc.evaluate('e => e.href')
        (bien if href.rstrip('/') == esperado.rstrip('/') else falla)('Enlace «%s» → %s' % (texto, href))

    if a.capturas:
        await pagina.evaluate('window.scrollTo(0, 0); document.activeElement && document.activeElement.blur()')
        await pagina.wait_for_timeout(200)
        ruta = '%s_%d.png' % (a.capturas, w)
        os.makedirs(os.path.dirname(os.path.abspath(ruta)), exist_ok=True)
        await pagina.screenshot(path=ruta, full_page=a.pagina_completa)
        print('  Captura: ' + ruta)
    return r


async def main(a):
    fallos, avisos = [], []
    async with async_playwright() as p:
        opciones = dict(headless=True, args=ARGS_GL)
        if a.chrome:
            opciones['executable_path'] = a.chrome
        nav = await p.chromium.launch(**opciones)
        for w, h, movil in ANCHOS:
            # Movimiento reducido: sin desplazamiento suave ni transiciones, para medir el estado final.
            ctx = await nav.new_context(viewport={'width': w, 'height': h}, is_mobile=movil, has_touch=movil, device_scale_factor=1,
                                        locale='es-EC', reduced_motion='reduce')
            if a.bloquear:
                for patron in a.bloquear:
                    await ctx.route(patron, lambda ruta: ruta.abort())
            pagina = await ctx.new_page()
            await probar(pagina, a.url, w, movil, a, fallos, avisos)
            await ctx.close()
        await nav.close()
    titulo('RESUMEN')
    print('  Fallos: %d · Avisos: %d' % (len(fallos), len(avisos)))
    for f in fallos:
        print('  ✘ ' + f.split('\n')[0])
    if a.json:
        json.dump({'url': a.url, 'fallos': fallos, 'avisos': avisos}, open(a.json, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    sys.exit(1 if fallos else 0)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description='Prueba una página a 390 y 1440 px.')
    ap.add_argument('url')
    ap.add_argument('--capturas', metavar='PREFIJO', help='guarda PREFIJO_390.png y PREFIJO_1440.png')
    ap.add_argument('--pagina-completa', action='store_true', help='captura toda la página, no solo la primera pantalla')
    ap.add_argument('--menu', default='.menu-button, [data-menu]', help='selector del botón de menú móvil')
    ap.add_argument('--enlace', action='append', default=[], metavar='"Texto=URL"', help='comprueba el destino de un enlace; se puede repetir')
    ap.add_argument('--tabs', type=int, default=40, help='número máximo de pulsaciones de Tab (por defecto 40)')
    ap.add_argument('--espera', type=int, default=600, help='milisegundos de espera tras cargar (sube este valor para mapas)')
    ap.add_argument('--sin-og', action='store_true', help='no exigir Open Graph (páginas internas)')
    ap.add_argument('--bloquear', action='append', metavar='PATRÓN', help='no solicitar las URL que coincidan (p. ej. "**/*.mp4")')
    ap.add_argument('--chrome', metavar='RUTA', help='usar un Chrome ya instalado en vez del de Playwright')
    ap.add_argument('--json', metavar='ARCHIVO', help='guarda el resultado en JSON')
    a = ap.parse_args()
    a.origen = '/'.join(a.url.split('/')[:3])
    asyncio.run(main(a))
