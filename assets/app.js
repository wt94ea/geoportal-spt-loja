/* Geoportal geotécnico 2D · Leaflet 1.9.4
   Datos: data/web/*.geojson (generados por tools/capas_web.py) y teselas de tiles/.
   Colores, cortes de clase, unidades y textos de leyenda: assets/tokens.css y assets/ga-mapa.js. */
(() => {
  'use strict';

  // ───────── configuración ─────────
  const DATOS = {
    sondeos: 'data/web/sondeos_spt.geojson',
    perimetro: 'data/web/perimetro_urbano.geojson',
    parroquiasUrbanas: 'data/web/parroquias_urbanas.geojson',
    parroquiasRurales: 'data/web/parroquias_rurales.geojson',
  };
  // Color de las superficies interpoladas. Las teselas publicadas en julio de 2026 llevan una rampa
  // amarillo-rojo igual para las seis capas. Con 'sistema' se repintan al vuelo con la rampa de cada
  // magnitud (tokens.css); con 'v1' se muestran tal como se exportaron. Los archivos no cambian.
  const PALETA_SUPERFICIES = 'sistema';
  const COLORES_V1 = ['#F5F500', '#F5B800', '#F57A00', '#F53D00', '#F50000'];
  const LOJA = L.latLngBounds([-4.043034, -79.250782], [-3.936663, -79.187002]);   // extensión de las superficies
  const CUALITATIVAS = ['Muy baja', 'Baja', 'Media', 'Alta', 'Muy alta'];
  const SUPERFICIES = {
    n60:                      { titulo: 'N60', unidad: 'golpes', rampa: 'n60', clases: GA.textosClases('n60') },
    n60_error:                { titulo: 'N60, incertidumbre', unidad: 'error estándar', rampa: 'error', clases: null },
    capacidad_portante:       { titulo: 'Capacidad admisible', unidad: 'kg/cm²', rampa: 'qadm', clases: null },
    capacidad_portante_error: { titulo: 'Capacidad admisible, incertidumbre', unidad: 'error estándar', rampa: 'error', clases: null },
    humedad:                  { titulo: 'Humedad natural', unidad: '%', rampa: 'humedad', clases: ['10 o menos', '10 a 14', '14 a 18', '18 a 22', '22 a 27,3'] },
    humedad_error:            { titulo: 'Humedad natural, incertidumbre', unidad: 'error estándar, %', rampa: 'error', clases: ['5,93 o menos', '5,93 a 6,44', '6,44 a 7,14', '7,14 a 8,09', '8,09 a 9,79'] },
  };
  // Variable de color de los puntos → campo del GeoJSON
  const CAMPOS = { qadm: 'capacidad_portante_kg_cm2', n60: 'n60', humedad: 'humedad_pct', elevacion: 'elevacion_msnm' };
  const FUENTE_SONDEOS = 'informes de suelos de Geoarquitec, 2022 a 2026.';
  const FECHA_SONDEOS = 'Publicado en julio de 2026.';

  const $ = (id) => document.getElementById(id);
  const movil = () => window.matchMedia('(max-width: 56.25rem)').matches;
  const tactil = window.matchMedia('(pointer: coarse)').matches;
  const estado = { variable: 'qadm', superficie: '', opacidad: 0.7, datos: null, baseOscura: false };

  // ───────── mapa y bases ─────────
  const map = L.map('map', { zoomControl: false, preferCanvas: true, renderer: L.canvas({ tolerance: tactil ? 10 : 4 }) }).fitBounds(LOJA);
  // Línea de créditos del mapa: solo la biblioteca y el mapa base en uso («Leaflet, Imágenes © Esri»).
  // Las fuentes de los límites están en el pie del panel. OpenStreetMap y CARTO exigen su crédito cuando se usan sus mapas.
  map.attributionControl.setPrefix(false);
  const credito = (texto) => `<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>, ${texto}`;
  const esri = (servicio, maxZoom) => L.tileLayer(`https://server.arcgisonline.com/ArcGIS/rest/services/${servicio}/MapServer/tile/{z}/{y}/{x}`, { maxZoom, attribution: credito('Imágenes © Esri'), updateWhenIdle: true, keepBuffer: 4 });
  const bases = {
    'Topográfico': esri('World_Topo_Map', 19),
    'Claro': L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', { maxZoom: 20, subdomains: 'abcd', attribution: credito('© OpenStreetMap, © CARTO'), updateWhenIdle: true, keepBuffer: 4 }),
    'Calles': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: credito('© OpenStreetMap'), updateWhenIdle: true, keepBuffer: 4 }),
    'Satélite': esri('World_Imagery', 19),
    'Oscuro': esri('Canvas/World_Dark_Gray_Base', 16),
  };
  const BASES_OSCURAS = new Set(['Satélite', 'Oscuro']);
  bases['Topográfico'].addTo(map);

  map.createPane('parroquias').style.zIndex = 300;
  map.createPane('superficie').style.zIndex = 350;
  map.getPane('parroquias').style.pointerEvents = 'none';
  map.getPane('superficie').style.pointerEvents = 'none';

  // ───────── superficies interpoladas: teselas repintadas con la rampa del sistema ─────────
  const CapaSuperficie = L.TileLayer.extend({
    createTile(coords, done) {
      if (PALETA_SUPERFICIES !== 'sistema') return L.TileLayer.prototype.createTile.call(this, coords, done);
      const lienzo = document.createElement('canvas');
      lienzo.width = lienzo.height = 256;
      const destino = this.options.destino;
      const img = new Image();
      img.onload = () => {
        const ctx = lienzo.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const datos = ctx.getImageData(0, 0, 256, 256), p = datos.data;
        for (let i = 0; i < p.length; i += 4) {
          if (p[i + 3] === 0) continue;
          const g = p[i + 1];                                   // el canal verde separa las cinco clases: 245, 184, 122, 61 y 0
          const k = g > 214 ? 0 : g > 153 ? 1 : g > 91 ? 2 : g > 30 ? 3 : 4;
          p[i] = destino[k][0]; p[i + 1] = destino[k][1]; p[i + 2] = destino[k][2];
        }
        ctx.putImageData(datos, 0, 0);
        done(null, lienzo);
      };
      img.onerror = () => done(null, lienzo);                   // sin tesela en este punto: queda transparente
      img.src = this.getTileUrl(coords);
      return lienzo;
    },
  });
  const superficies = {};
  Object.entries(SUPERFICIES).forEach(([id, s]) => {
    superficies[id] = new CapaSuperficie(`tiles/${id}/{z}/{x}/{y}.png`, {
      pane: 'superficie', bounds: LOJA, noWrap: true, minNativeZoom: 10, maxNativeZoom: 16, maxZoom: 20, opacity: estado.opacidad,
      updateWhenIdle: true, keepBuffer: 4, destino: GA.rampa(s.rampa).map(GA.rgb),
    });
  });

  // ───────── capas de referencia ─────────
  const capaParroquias = L.layerGroup().addTo(map);
  const capaPerimetro = L.layerGroup().addTo(map);
  const control = L.control.layers(bases, { 'Parroquias': capaParroquias, 'Perímetro urbano de Loja': capaPerimetro }, { collapsed: window.innerWidth < 1200 || window.innerHeight < 1000, position: 'topright' }).addTo(map);
  // títulos de grupo dentro del control, para que se lea qué es cada lista
  const cajaCapas = control.getContainer();
  cajaCapas.querySelector('.leaflet-control-layers-toggle').setAttribute('aria-label', 'Mapa base y capas de referencia');
  cajaCapas.querySelector('.leaflet-control-layers-toggle').setAttribute('title', 'Mapa base y capas de referencia');
  cajaCapas.querySelector('.leaflet-control-layers-base').insertAdjacentHTML('beforebegin', '<p class="ga-capas-titulo">Mapa base</p>');
  cajaCapas.querySelector('.leaflet-control-layers-overlays').insertAdjacentHTML('beforebegin', '<p class="ga-capas-titulo">Referencia</p>');
  L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(map);   // bajo el control de capas, como en el visor 3D
  L.control.scale({ imperial: false, maxWidth: 140, position: 'bottomleft' }).addTo(map);

  // ───────── coordenadas del cursor ─────────
  const Coordenadas = L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd() {
      const d = L.DomUtil.create('div', 'ga-control coordenadas');
      d.setAttribute('aria-hidden', 'true');   // sigue al cursor: para lectores de pantalla, cada ficha da sus datos
      d.innerHTML = '<span id="coord-geo">Coordenadas del cursor</span><span id="coord-utm" class="sec">WGS 84 y UTM zona 17 Sur</span>';
      return d;
    },
  });
  new Coordenadas().addTo(map);
  map.on('mousemove', (e) => {
    const t = GA.textoCoordenadas(e.latlng.lng, e.latlng.lat);
    $('coord-geo').textContent = t.geo;
    $('coord-utm').textContent = 'UTM 17S: ' + t.utm;
  });

  // ───────── leyendas ─────────
  const Leyendas = L.Control.extend({
    options: { position: 'bottomright' },
    onAdd() {
      const d = L.DomUtil.create('div', 'ga-control leyendas' + (movil() ? ' plegada' : ''));
      d.innerHTML = '<button type="button" class="leyendas__boton" aria-expanded="' + String(!movil()) + '">Leyenda</button>' +
        '<section class="ga-leyenda" id="leyenda-superficie" aria-label="Leyenda de la superficie" hidden></section>' +
        '<section class="ga-leyenda" id="leyenda-sondeos" aria-label="Leyenda de los sondeos"></section>' +
        '<p class="leyendas__aviso">' + GA.AVISO + '</p>';
      L.DomEvent.disableClickPropagation(d);
      L.DomEvent.disableScrollPropagation(d);
      const boton = d.querySelector('.leyendas__boton');
      boton.addEventListener('click', () => { const plegada = d.classList.toggle('plegada'); boton.setAttribute('aria-expanded', String(!plegada)); boton.textContent = plegada ? 'Leyenda' : 'Ocultar leyenda'; });
      return d;
    },
  });
  new Leyendas().addTo(map);

  function pintarLeyendas() {
    const forma = 'punto';
    if (estado.variable === 'suelo') {
      $('leyenda-sondeos').innerHTML = GA.leyenda({
        titulo: 'Tipo de suelo', unidad: 'SUCS del sondeo',
        clases: GA.SUELOS.map((s) => ({ color: GA.token(`--ga-suelo-${s.id}`), texto: `${s.nombre} (${s.sucs})`, forma })).concat([{ sinDato: true, texto: 'Sin clasificar', forma }]),
        fuente: FUENTE_SONDEOS, fecha: FECHA_SONDEOS, nota: '',
      });
    } else {
      const v = GA.VARIABLES[estado.variable];
      $('leyenda-sondeos').innerHTML = GA.leyenda({
        titulo: v.titulo, unidad: v.unidad,
        clases: GA.textosClases(estado.variable).map((texto, i) => ({ color: GA.colorClase(estado.variable, i + 1), texto, forma })).concat([{ sinDato: true, texto: 'Sin dato', forma }]),
        fuente: FUENTE_SONDEOS, fecha: FECHA_SONDEOS, nota: '',
      });
    }
    const caja = $('leyenda-superficie'), s = SUPERFICIES[estado.superficie];
    caja.hidden = !s;
    if (!s) return;
    const colores = PALETA_SUPERFICIES === 'sistema' ? GA.rampa(s.rampa) : COLORES_V1;
    caja.innerHTML = GA.leyenda({
      titulo: s.titulo, unidad: s.unidad,
      clases: (s.clases || CUALITATIVAS).map((texto, i) => ({ color: colores[i], texto })),
      pie: s.clases ? '' : 'Clases relativas: la versión publicada no documenta sus rangos numéricos.',
      fuente: 'interpolación EBK de Geoarquitec.', fecha: 'Publicada en julio de 2026.', nota: '',
    });
  }

  // ───────── sondeos ─────────
  const capaHalos = L.layerGroup().addTo(map), capaPuntos = L.layerGroup().addTo(map);
  const porCodigo = new Map();
  const RADIO = tactil ? 8 : 7;

  function colorDe(p) {
    if (estado.variable === 'suelo') return GA.colorSuelo(p.sucs);
    return GA.colorClase(estado.variable, GA.clase(p[CAMPOS[estado.variable]], GA.VARIABLES[estado.variable].cortes));
  }
  const fila = (dt, dd) => (dd ? `<dt>${dt}</dt><dd>${dd}</dd>` : '');
  const valor = (v, d, unidad) => (GA.num(v) === null ? '' : `${GA.fmt(v, d)} ${unidad}`);
  function ficha(p) {
    const q = GA.num(p.capacidad_portante_kg_cm2);
    const limites = [['LL', p.limite_liquido_pct], ['LP', p.limite_plastico_pct], ['IP', p.indice_plasticidad_pct]].filter(([, v]) => GA.num(v) !== null).map(([k, v]) => `${k} ${GA.fmt(v, 1)}`).join(', ');
    return `<article class="ficha">
      <div class="ficha__cabecera"><h3>${GA.esc(p.codigo || 'Sondeo')}</h3><span class="ga-etiqueta">Anonimizado</span></div>
      <dl>
        ${fila('Capacidad admisible', q === null ? '' : `${GA.fmt(q, 2)} kg/cm² <small>${GA.kpa(q)} kPa</small>`)}
        ${fila('N60', GA.num(p.n60) === null ? '' : `${GA.fmt(p.n60, 0)} golpes${p.resistencia_n60 ? ` <small>Resistencia ${GA.esc(String(p.resistencia_n60).toLowerCase())}</small>` : ''}`)}
        ${fila('Humedad natural', valor(p.humedad_pct, 1, '%'))}
        ${fila('Límites de Atterberg', limites ? limites + ' %' : '')}
        ${fila('SUCS y AASHTO', [p.sucs, p.aashto].filter(Boolean).map(GA.esc).join(' · '))}
        ${fila('Tipo de suelo', GA.esc(p.tipo_suelo))}
        ${fila('Nivel freático', GA.esc(p.nivel_freatico))}
        ${fila('Profundidad', [valor(p.profundidad_sondeo_m, 2, 'm de sondeo'), valor(p.profundidad_cimentacion_m, 2, 'm de cimentación')].filter(Boolean).join('<br>'))}
        ${fila('Elevación', valor(p.elevacion_msnm, 0, 'm s. n. m.'))}
        ${fila('Cimentación de referencia', GA.esc(p.tipo_cimentacion))}
        ${fila('Aptitud referencial', GA.esc(p.aptitud_referencial))}
        ${fila('Ubicación', [p.canton, p.provincia].filter(Boolean).map(GA.esc).join(', ') + (p.zona_publica ? `<small>${GA.esc(p.zona_publica)}</small>` : ''))}
        ${fila('Año del ensayo', GA.esc(p.anio_ensayo))}
      </dl>
      <p class="ficha__nota">${GA.AVISO}</p>
    </article>`;
  }

  function filtrados() {
    const f = { sucs: $('f-sucs').value, nf: $('f-nf').value, canton: $('f-canton').value, zona: $('f-zona').value, q: $('buscar').value.trim().toLowerCase() };
    return estado.datos.features.filter(({ properties: p }) =>
      (!f.sucs || p.sucs === f.sucs) && (!f.nf || p.nivel_freatico === f.nf) && (!f.canton || p.canton === f.canton) && (!f.zona || p.zona_publica === f.zona) &&
      (!f.q || String(p.codigo || '').toLowerCase().includes(f.q) || String(p.sucs || '').toLowerCase().includes(f.q)));
  }

  function pintarSondeos({ encuadrar = false } = {}) {
    capaHalos.clearLayers(); capaPuntos.clearLayers(); porCodigo.clear();
    const lista = filtrados();
    const trazo = estado.baseOscura ? GA.token('--ga-mapa-halo') : GA.token('--ga-mapa-trazo');
    lista.forEach((f) => {
      const [lon, lat] = f.geometry.coordinates, p = f.properties;
      if (!estado.baseOscura) L.circleMarker([lat, lon], { radius: RADIO + 2, stroke: false, fillColor: GA.token('--ga-mapa-halo'), fillOpacity: 0.9, interactive: false }).addTo(capaHalos);
      const m = L.circleMarker([lat, lon], { radius: RADIO, color: trazo, weight: 1.5, fillColor: colorDe(p), fillOpacity: 1 });
      m.bindPopup(() => ficha(p), { maxWidth: 340, minWidth: 0, autoPanPaddingTopLeft: [56, 64], autoPanPaddingBottomRight: [16, 24], closeButton: true });
      m.on('mouseover', () => m.setStyle({ weight: 3 })).on('mouseout', () => m.setStyle({ weight: 1.5 }));
      m.addTo(capaPuntos);
      porCodigo.set(p.codigo, m);
    });
    $('conteo').textContent = lista.length === 1 ? '1 sondeo visible' : `${lista.length} sondeos visibles`;
    $('lista-n').textContent = lista.length;
    $('lista').innerHTML = lista.length
      ? lista.map(({ properties: p }) => `<button type="button" data-codigo="${GA.esc(p.codigo)}"><strong>${GA.esc(p.codigo)}</strong><span>${GA.esc(p.sucs || 'Sin SUCS')}, ${GA.esc(p.canton || '')}</span><span>N60 ${GA.fmt(p.n60, 0)}</span></button>`).join('')
      : '<p class="vacio">Ningún sondeo coincide con los filtros. Cambie un filtro o restablézcalos.</p>';
    pintarLeyendas();
    if (encuadrar && lista.length) map.fitBounds(L.latLngBounds(lista.map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]])).pad(0.12), { maxZoom: 15 });
  }

  function irA(codigo) {
    const m = porCodigo.get(codigo);
    if (!m) return;
    if (movil()) abrirPanel(false);
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 15), { animate: false });
    m.openPopup();
  }

  // ───────── parroquias y perímetro (se cargan después de los sondeos) ─────────
  const dentroAnillo = (pt, anillo) => { let c = false; for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) { const [xi, yi] = anillo[i], [xj, yj] = anillo[j]; if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) c = !c; } return c; };
  const dentro = (pt, g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some((pol) => dentroAnillo(pt, pol[0]) && !pol.slice(1).some((h) => dentroAnillo(pt, h)));
  function estiloParroquia(f) {
    const p = f.properties, oscura = estado.baseOscura;
    return { color: oscura ? (p.con ? '#FFFFFF' : GA.token('--ga-tinta-300')) : (p.con ? GA.token('--ga-tinta-700') : GA.token('--ga-tinta-500')),
      weight: p.con ? 1.2 : 0.8, opacity: p.con ? 0.85 : 0.55, dashArray: '4 3', fill: false };
  }
  let geoParroquias = null;
  function cargarReferencia() {
    const json = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.json(); });
    json(DATOS.perimetro).then((fc) => {
      L.geoJSON(fc, { pane: 'parroquias', style: { color: GA.token('--ga-mapa-perimetro'), weight: 2.5, fill: false }, interactive: false }).addTo(capaPerimetro);
    }).catch(() => {});
    Promise.all([json(DATOS.parroquiasUrbanas), json(DATOS.parroquiasRurales)]).then(([urb, rur]) => {
      const pts = estado.datos.features.map((f) => f.geometry.coordinates);
      const feats = urb.features.concat(rur.features).map((f) => ({ ...f, properties: { ...f.properties, con: f.properties.nivel !== 'cabecera' && pts.some((pt) => dentro(pt, f.geometry)) } }));
      geoParroquias = L.geoJSON({ type: 'FeatureCollection', features: feats }, {
        pane: 'parroquias', interactive: false, style: estiloParroquia,
        filter: (f) => f.properties.nivel !== 'cabecera',
        onEachFeature: (f, capa) => {
          const p = f.properties;
          if (!(p.con || p.nivel === 'urbana') || p.etiqueta === false) return;
          capa.bindTooltip(p.nombre, { permanent: true, direction: 'center', className: 'parroquia-rotulo ' + (p.nivel === 'urbana' ? 'urbana' : 'rural') });
        },
      }).addTo(capaParroquias);
      const cab = feats.find((f) => f.properties.nivel === 'cabecera');
      if (cab) L.marker([cab.properties.lat, cab.properties.lon], { pane: 'parroquias', interactive: false, keyboard: false, icon: L.divIcon({ className: 'parroquia-rotulo ciudad', html: 'Loja', iconSize: null }) }).addTo(capaParroquias);
      rotulos();
    }).catch(() => {});
  }
  function rotulos() {   // cada rótulo en su rango de zoom, para que no se pisen
    const z = map.getZoom(), ver = (sel, si) => document.querySelectorAll(sel).forEach((e) => { e.style.display = si ? '' : 'none'; });
    ver('.parroquia-rotulo.urbana', z >= 13); ver('.parroquia-rotulo.rural', z >= 10 && z < 14); ver('.parroquia-rotulo.ciudad', z < 13);
  }
  map.on('zoomend', rotulos);
  map.on('overlayadd', rotulos);

  map.on('baselayerchange', (e) => {
    estado.baseOscura = BASES_OSCURAS.has(e.name);
    map.getContainer().classList.toggle('base-oscura', estado.baseOscura);
    if (geoParroquias) geoParroquias.setStyle(estiloParroquia);
    if (estado.datos) pintarSondeos();
  });

  // ───────── superficie activa ─────────
  function ponerSuperficie(id) {
    Object.values(superficies).forEach((c) => map.removeLayer(c));
    estado.superficie = id;
    if (superficies[id]) {
      superficies[id].setOpacity(estado.opacidad).addTo(map);
      if (!map.getBounds().intersects(LOJA) || map.getZoom() < 11) map.fitBounds(LOJA, { maxZoom: 14 });   // solo se mueve el mapa si la superficie no se ve
    }
    pintarLeyendas();
  }

  // ───────── panel ─────────
  function abrirPanel(abierto, { foco = true } = {}) {
    $('app').classList.toggle('panel-cerrado', !abierto);
    $('panel-abrir').setAttribute('aria-expanded', String(abierto));
    setTimeout(() => map.invalidateSize(), 60);
    if (!foco) return;
    if (abierto) $(movil() ? 'panel-cerrar' : 'variable').focus(); else $('panel-abrir').focus();
  }
  $('panel-abrir').addEventListener('click', () => abrirPanel(true));
  $('panel-cerrar').addEventListener('click', () => abrirPanel(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && movil() && !$('app').classList.contains('panel-cerrado')) abrirPanel(false); });
  if (movil()) abrirPanel(false, { foco: false });   // en el teléfono se entra viendo el mapa
  window.addEventListener('resize', () => { if (!movil()) abrirPanel(true, { foco: false }); else map.invalidateSize(); });

  // ───────── controles ─────────
  $('variable').addEventListener('change', (e) => { estado.variable = e.target.value; pintarSondeos(); });
  ['f-sucs', 'f-nf', 'f-canton', 'f-zona'].forEach((id) => $(id).addEventListener('change', () => pintarSondeos({ encuadrar: true })));
  $('buscar').addEventListener('input', () => pintarSondeos());
  $('restablecer').addEventListener('click', () => {
    ['f-sucs', 'f-nf', 'f-canton', 'f-zona', 'buscar'].forEach((id) => { $(id).value = ''; });
    pintarSondeos({ encuadrar: true });
  });
  $('superficie').addEventListener('change', (e) => ponerSuperficie(e.target.value));
  $('opacidad').addEventListener('input', (e) => {
    estado.opacidad = +e.target.value / 100;
    $('opacidad-valor').textContent = e.target.value + ' %';
    if (superficies[estado.superficie]) superficies[estado.superficie].setOpacity(estado.opacidad);
  });
  $('lista').addEventListener('click', (e) => { const b = e.target.closest('button[data-codigo]'); if (b) irA(b.dataset.codigo); });

  // ───────── carga ─────────
  const opciones = (id, campo) => {
    const valores = [...new Set(estado.datos.features.map((f) => f.properties[campo]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'es'));
    $(id).insertAdjacentHTML('beforeend', valores.map((v) => `<option value="${GA.esc(v)}">${GA.esc(v)}</option>`).join(''));
  };
  function cargar() {
    $('estado').hidden = true;
    fetch(DATOS.sondeos)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((datos) => {
        estado.datos = datos;
        opciones('f-sucs', 'sucs'); opciones('f-nf', 'nivel_freatico'); opciones('f-canton', 'canton'); opciones('f-zona', 'zona_publica');
        pintarSondeos();
        cargarReferencia();
      })
      .catch(() => {
        $('estado').innerHTML = '<p><strong>No se cargaron los sondeos.</strong> Revise la conexión y vuelva a intentarlo.</p><button type="button" class="ga-boton" id="reintentar">Reintentar</button>';
        $('estado').hidden = false;
        $('reintentar').addEventListener('click', cargar);
        $('conteo').textContent = 'Sin datos';
      });
  }
  pintarLeyendas();
  cargar();
})();
