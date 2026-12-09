/* GEOARQUITEC · utilidades de mapa compartidas por el geoportal 2D y el visor 3D.
   Aquí vive lo que los dos visores deben decir igual: variables, cortes de clase, unidades,
   grupos de suelo, textos de leyenda y el aviso de carácter preliminar.
   Los colores no se escriben aquí: se leen de tokens.css, así el mapa y su leyenda no se desajustan. */
const GA = (() => {
  'use strict';

  // ───────── colores desde tokens.css ─────────
  const estilo = getComputedStyle(document.documentElement);
  const token = (nombre) => estilo.getPropertyValue(nombre).trim();
  const rampa = (nombre, n = 5) => Array.from({ length: n }, (_, i) => token(`--ga-mapa-${nombre}-${i + 1}`));
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  // Paradas [posición 0–1, [r, g, b]] para colorear un valor continuo con una rampa de 5 clases.
  const paradas = (nombre) => rampa(nombre).map((h, i, a) => [i / (a.length - 1), rgb(h)]);
  const colorContinuo = (t, stops) => {
    if (t == null || Number.isNaN(t)) return rgb(token('--ga-mapa-sin-dato'));
    t = Math.min(1, Math.max(0, t));
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) {
        const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (t - a) / (b - a || 1);
        return ca.map((c, j) => Math.round(c + (cb[j] - c) * f));
      }
    }
    return stops[stops.length - 1][1];
  };

  // ───────── formato ─────────
  const num = (v) => { const n = Number(v); return v === null || v === '' || v === undefined || !Number.isFinite(n) ? null : n; };
  const fmt = (v, d = 1) => { const n = num(v); return n === null ? 'Sin dato' : n.toLocaleString('es-EC', { minimumFractionDigits: 0, maximumFractionDigits: d }); };
  const fijo = (v, d) => v.toLocaleString('es-EC', { minimumFractionDigits: d, maximumFractionDigits: d });
  const KPA = 98.0665;                       // 1 kg/cm² en kPa
  const kpa = (kgcm2) => Math.round(kgcm2 * KPA);

  // ───────── variables temáticas: cortes y unidades en un solo sitio ─────────
  // «cortes» son los límites inferiores de las clases 2 a 5. Un valor igual al corte entra en la clase superior.
  const VARIABLES = {
    qadm:      { titulo: 'Capacidad admisible', corto: 'q adm', unidad: 'kg/cm²', rampa: 'qadm', cortes: [1.0, 1.5, 2.0, 2.5], decimales: 1, kpa: true },
    n60:       { titulo: 'N60', corto: 'N60', unidad: 'golpes', rampa: 'n60', cortes: [10, 20, 30, 40], entero: true },
    humedad:   { titulo: 'Humedad natural', corto: 'Humedad', unidad: '%', rampa: 'humedad', cortes: [15, 22, 30, 38], decimales: 0 },
    elevacion: { titulo: 'Elevación', corto: 'Elevación', unidad: 'm s. n. m.', rampa: 'relieve', cortes: [1500, 1900, 2200, 2500], decimales: 0 },
  };
  const clase = (valor, cortes) => { const v = num(valor); return v === null ? 0 : 1 + cortes.filter((c) => v >= c).length; };   // 0 = sin dato
  const colorClase = (variable, k) => (k ? rampa(VARIABLES[variable].rampa)[k - 1] : token('--ga-mapa-sin-dato'));
  // Textos de las cinco clases, con kPa entre paréntesis cuando la variable es una presión.
  function textosClases(variable) {
    const v = VARIABLES[variable], c = v.cortes, d = v.decimales || 0;
    const t = (x) => (v.entero ? String(x) : fijo(x, d));
    const k = (a, b) => (v.kpa ? ` (${a === null ? 'menos de ' + kpa(b) + ' kPa' : b === null ? kpa(a) + ' kPa o más' : kpa(a) + ' a ' + kpa(b) + ' kPa'})` : '');
    const out = [`Menos de ${t(c[0])}${k(null, c[0])}`];
    for (let i = 0; i < c.length - 1; i++) out.push(`${t(c[i])} a ${v.entero ? c[i + 1] - 1 : t(c[i + 1])}${k(c[i], c[i + 1])}`);
    out.push(`${t(c[c.length - 1])} o más${k(c[c.length - 1], null)}`);
    return out;
  }

  // ───────── tipos de suelo: 7 clases a partir del SUCS ─────────
  const SUELOS = [
    { id: 'grava',        nombre: 'Grava',                       sucs: 'GW GP GM GC', trama: 'grava' },
    { id: 'arena',        nombre: 'Arena',                       sucs: 'SW SP SM SC', trama: 'arena' },
    { id: 'limo-baja',    nombre: 'Limo de baja plasticidad',    sucs: 'ML',          trama: 'limo' },
    { id: 'limo-alta',    nombre: 'Limo de alta plasticidad',    sucs: 'MH',          trama: 'limo' },
    { id: 'arcilla-baja', nombre: 'Arcilla de baja plasticidad', sucs: 'CL CL-ML',    trama: 'arcilla' },
    { id: 'arcilla-alta', nombre: 'Arcilla de alta plasticidad', sucs: 'CH',          trama: 'arcilla' },
    { id: 'organico',     nombre: 'Suelo orgánico',              sucs: 'OL OH PT',    trama: 'organico' },
  ];
  // Código SUCS → id de grupo. Los símbolos dobles (GP-GM, SC-SM…) siguen a su primera letra; CL-ML es arcilla.
  function grupoSuelo(sucs) {
    const s = String(sucs || '').trim().toUpperCase();
    if (!s) return null;
    if (s[0] === 'G') return 'grava';
    if (s[0] === 'S') return 'arena';
    if (s.startsWith('MH')) return 'limo-alta';
    if (s[0] === 'M') return 'limo-baja';
    if (s.startsWith('CH')) return 'arcilla-alta';
    if (s[0] === 'C') return 'arcilla-baja';
    if (s[0] === 'O' || s.startsWith('PT')) return 'organico';
    return null;
  }
  const colorSuelo = (sucs) => { const g = grupoSuelo(sucs); return g ? token(`--ga-suelo-${g}`) : token('--ga-suelo-sin-dato'); };

  // ───────── coordenadas: WGS 84 → UTM zona 17 Sur (EPSG:32717), serie de Krüger ─────────
  function utm17s(lon, lat) {
    const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, E0 = 500000, N0 = 10000000, lon0 = -81 * Math.PI / 180;
    const n = f / (2 - f), A = (a / (1 + n)) * (1 + n * n / 4 + n ** 4 / 64);
    const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
    const fi = lat * Math.PI / 180, dl = lon * Math.PI / 180 - lon0, e = 2 * Math.sqrt(n) / (1 + n);
    const t = Math.sinh(Math.atanh(Math.sin(fi)) - e * Math.atanh(e * Math.sin(fi)));
    const xi = Math.atan2(t, Math.cos(dl)), eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
    let x = eta, y = xi;
    al.forEach((c, j) => { const m = 2 * (j + 1); x += c * Math.cos(m * xi) * Math.sinh(m * eta); y += c * Math.sin(m * xi) * Math.cosh(m * eta); });
    return { e: E0 + k0 * A * x, n: N0 + k0 * A * y };
  }
  const miles = (v) => Math.round(v).toLocaleString('es-EC').replace(/[.,]/g, ' ');   // 698 284
  function textoCoordenadas(lon, lat) {
    const u = utm17s(lon, lat);
    return { geo: `${fijo(Math.abs(lat), 5)}° ${lat < 0 ? 'S' : 'N'}, ${fijo(Math.abs(lon), 5)}° ${lon < 0 ? 'O' : 'E'}`, utm: `${miles(u.e)} E, ${miles(u.n)} N` };
  }

  // ───────── textos comunes ─────────
  const AVISO = 'Referencia preliminar. No sustituye el estudio geotécnico de cada predio.';
  const ICONO_AVISO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 10v5M12 18h.01"/></svg>';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ───────── leyenda ─────────
  // clases: [{ color, texto, forma: 'punto' | 'area', sinDato: true }]. rampaCSS: degradado para valores continuos.
  function leyenda({ titulo, unidad, clases = [], rampaCSS, extremos, fuente, fecha, nota = AVISO, pie }) {
    const muestra = (c) => `<span class="ga-leyenda__muestra${c.forma === 'punto' ? ' ga-leyenda__muestra--punto' : ''}${c.sinDato ? ' ga-leyenda__muestra--sin-dato' : ''}"${c.color ? ` style="--c:${c.color}"` : ''}></span>`;
    return `<h3 class="ga-leyenda__titulo">${esc(titulo)}${unidad ? ` <span class="ga-leyenda__unidad">${esc(unidad)}</span>` : ''}</h3>` +
      (rampaCSS ? `<div class="ga-leyenda__rampa" style="background:${rampaCSS}"></div><div class="ga-leyenda__extremos"><span>${esc(extremos[0])}</span><span>${esc(extremos[1])}</span></div>` : '') +
      (clases.length ? `<ul class="ga-leyenda__clases">${clases.map((c) => `<li>${muestra(c)}<span>${esc(c.texto)}</span></li>`).join('')}</ul>` : '') +
      (pie ? `<p class="ga-leyenda__fuente">${esc(pie)}</p>` : '') +
      (fuente || fecha ? `<p class="ga-leyenda__fuente">${[fuente && 'Fuente: ' + esc(fuente), fecha && esc(fecha)].filter(Boolean).join(' ')}</p>` : '') +
      (nota ? `<p class="ga-leyenda__nota">${esc(nota)}</p>` : '');
  }
  const degradado = (nombre) => `linear-gradient(90deg, ${rampa(nombre).join(', ')})`;

  return { token, rampa, rgb, paradas, colorContinuo, num, fmt, fijo, kpa, KPA, VARIABLES, clase, colorClase, textosClases,
    SUELOS, grupoSuelo, colorSuelo, utm17s, textoCoordenadas, AVISO, ICONO_AVISO, esc, leyenda, degradado };
})();
