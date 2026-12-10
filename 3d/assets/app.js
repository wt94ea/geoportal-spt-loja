/* Geoarquitec · Loja en 3D — app.js
   Datos: data/sondeos.js (SONDEOS), data/intervalos.js (INTERVALOS), data/meta.js (META)
   Librerías: MapLibre GL (mapa) + deck.gl (columnas 3D). Sin servidor: funciona con doble clic en index.html.
   Colores, cortes de clase, unidades y textos de leyenda: ../assets/tokens.css y ../assets/ga-mapa.js (objeto GA). */

const $ = id => document.getElementById(id);
const fmt = (v,d=1) => v==null||isNaN(v) ? '—' : Number(v).toLocaleString('es-EC',{maximumFractionDigits:d,minimumFractionDigits:0});


/* ---------- paletas: todo sale de tokens.css a través de GA ---------- */
const SUCS_CONOCIDOS = ['GW','GP','GP-GM','GM','GW-GM','GC','SW','SP','SW-SM','SM','SC-SM','SC','ML','CL-ML','CL','MH','CH','OH','OL','PT'];
const sucsKey = s => { s = String(s || 'NONE').trim().toUpperCase(); if (SUCS_CONOCIDOS.includes(s)) return s; return SUCS_CONOCIDOS.find(x => s.startsWith(x)) || 'NONE'; };
const T = n => GA.token(n), RGB = n => GA.rgb(GA.token(n));
const SUELO_RGB = Object.fromEntries(GA.SUELOS.map(s => [s.id, RGB('--ga-suelo-' + s.id)])); SUELO_RGB.null = RGB('--ga-suelo-sin-dato');
const colorSuelo = sucs => SUELO_RGB[GA.grupoSuelo(sucsKey(sucs) === 'NONE' ? '' : sucsKey(sucs))];        // [r, g, b] del grupo de suelo
const CLASES_RGB = { n60: GA.rampa('n60').map(GA.rgb), humedad: GA.rampa('humedad').map(GA.rgb) }, SIN_DATO = RGB('--ga-mapa-sin-dato');
const colorClase = (variable, v) => { const k = GA.clase(v, GA.VARIABLES[variable].cortes); return k ? CLASES_RGB[variable][k - 1] : SIN_DATO; };
const CAL = { ok: { rgb: RGB('--ga-ok-300'), css: T('--ga-ok-300'), texto: 'Ubicación de informe y N60 reportado' }, est: { rgb: RGB('--ga-hidro-300'), css: T('--ga-hidro-300'), texto: 'N60 estimado' }, legado: { rgb: RGB('--ga-aviso-300'), css: T('--ga-aviso-300'), texto: 'Ubicación del registro histórico, por cotejar' } };
// Colores de los dibujos (perfil y corte), sobre el fondo oscuro del visor
const C = { fondo: T('--ga-tinta-950'), linea: T('--ga-tinta-600'), texto: T('--ga-tinta-300'), claro: T('--ga-tinta-50'), acento: T('--ga-naranja-400'), tinta: T('--ga-tinta-950'), relleno: T('--ga-tinta-800'), cielo: T('--ga-hidro-300') };
const FUENTE_SVG = 'Archivo, sans-serif';

/* ---------- estado ---------- */
const S = { mode:'up', exag:25, raster:'qadm_pred', rasterOp:0.25, terrain:true, hillshade:true, terrainEx:1.5, colorBy:'sucs', ambito:'', canton:'', parr:'', anio:'', sucs:'', q:'', sel:null, base:'dark', tilt:true, parrOn:true, parrLab:true };
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const FECHA_DATOS = (() => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((typeof META !== 'undefined' && META.fecha_export) || ''); return m ? `${+m[3]} de ${MESES[+m[2] - 1]} de ${m[1]}` : 'fecha no registrada'; })();
const TITULOS_RASTER = { qadm_pred:'Capacidad admisible', qadm_se:'Capacidad admisible, incertidumbre', n60_pred:'N60', n60_se:'N60, incertidumbre', hum_pred:'Humedad natural', hum_se:'Humedad natural, incertidumbre' };
// Fuente, fecha y alcance de cada interpolación. La de capacidad admisible es anterior a los valores adoptados que hoy publica cada sondeo.
const NOTAS_RASTER = {
  qadm: 'Fuente: interpolación EBK 3D de Geoarquitec sobre 143 sondeos, 25 de octubre de 2026. Es anterior a la capacidad adoptada que hoy muestra cada sondeo y está pendiente de volver a interpolarse. Depende de la cimentación asumida en cada informe; validación cruzada r = 0,25.',
  n60: 'Fuente: interpolación EBK 3D de Geoarquitec sobre 416 ensayos con N60 reportado, 25 de octubre de 2026. Validación cruzada: RMS 11,1 golpes.',
  hum: 'Fuente: interpolación EBK 3D de Geoarquitec sobre 834 muestras, 25 de octubre de 2026. Validación cruzada: RMS 5,5 %.'
};
const sondById = new Map(SONDEOS.map(s => [s.id_spt, s]));
const pub = s => s.codigo_publico || ('SPT-' + s.id_spt);  // código anonimizado para la interfaz
const sentence = x => { x = String(x||'').trim().toLowerCase(); return x ? x.charAt(0).toUpperCase() + x.slice(1) : '—'; };
function suelo(s, ints){ const top = ints.find(i => i.descripcion) || null; return top ? sentence(top.descripcion) : '—'; }  // descripción del estrato más superficial
// La capacidad admisible que se publica es la que adopta cada informe. Si el informe calcula varias alternativas y no adopta ninguna,
// la base maestra guarda su mediana (qadm_origen = MEDIANA_ALTERNATIVAS): ese número no se publica como capacidad admisible.
// Para volver a mostrarlo, con su etiqueta de mediana, cambie PUBLICAR_MEDIANA a true.
const PUBLICAR_MEDIANA = false;
const NO_ADOPTADA = new Set(['MEDIANA_ALTERNATIVAS', 'CALCULO_07']);
const Q_ORIGEN = {  // de dónde sale la q adm publicada (columna qadm_origen de la base maestra): [texto, variante de etiqueta]
  ADOPTADA_INFORME: ['Valor adoptado por el informe', 'ok'], VALOR_UNICO_INFORME: ['Valor único del informe', 'ok'],
  SELECCION_DISCORDANTE: ['Menor de dos selecciones del informe', 'aviso'], MEDIANA_ALTERNATIVAS: ['Mediana de alternativas: el informe no adopta un valor', 'aviso'],
  LEGADO_REVISADO: ['Registro histórico revisado', ''], CONJUNTO_INFORME: ['Cálculo conjunto del informe', ''], CALCULO_07: ['Mediana de los cálculos del informe', 'aviso']
};
const SIN_ADOPTAR = ['Sin valor adoptado: el informe calcula varias alternativas y no elige una', 'aviso'];
const qPub = s => (s.qadm_kg_cm2 != null && (PUBLICAR_MEDIANA || !NO_ADOPTADA.has(s.qadm_origen))) ? s.qadm_kg_cm2 : null;   // valor que se muestra, o null
const qOrigen = s => (!PUBLICAR_MEDIANA && NO_ADOPTADA.has(s.qadm_origen)) ? SIN_ADOPTAR : Q_ORIGEN[s.qadm_origen];
const qOrig = s => { const o = qOrigen(s); return o && qPub(s) != null ? `<small>${o[0]}</small>` : ''; };
const qEtiqueta = s => { const o = qOrigen(s); return o ? `<span class="ga-etiqueta${o[1] ? ' ga-etiqueta--' + o[1] : ''}">${o[0].split(':')[0]}</span>` : ''; };
const qCorto = s => qPub(s) != null ? fmt(qPub(s),2) + ' kg/cm²' : (qOrigen(s) === SIN_ADOPTAR ? 'Sin valor adoptado' : 'Sin dato');
const qTexto = s => qPub(s) != null ? `${fmt(qPub(s),2)} kg/cm² <small>${GA.kpa(qPub(s))} kPa${s.df_m != null ? ', Df ' + fmt(s.df_m,1) + ' m' : ''}</small>`
  : (qOrigen(s) === SIN_ADOPTAR ? 'Sin valor adoptado <small>El informe calcula varias alternativas y no elige una</small>' : 'Sin dato');
const legible = v => v == null ? v : String(v).replace(/^Sí · /, 'Sí, a ').replace(/ · /g, ', ');   // los textos de la base separan con punto medio
const estadoTxt = s => legible(s.estado_revision) || (/NO_PUBLICAR|NO_APTO|CRS_VERTICAL|REFERENCIA_VERTICAL/.test(s.estado_qa||'') ? 'Revisión parcial, cota pendiente' : (/REVISADO_CON_QA/.test(s.estado_qa||'') && !/PENDIENTE/.test(s.estado_qa||'') ? 'Revisado' : 'Revisión parcial'));
const humTxt = i => i && i.humedad_ref_pct!=null ? fmt(i.humedad_ref_pct,1)+' %'+(i.humedad_estimada ? ' (estimada)' : '') : '—';  // humedad del intervalo; marca las estimadas
function sucsAashto(s, ints){ const sucs = [...new Set(ints.map(i=>i.sucs).filter(Boolean))].slice(0,3).join(', ') || '—'; return sucs + ' / ' + (s.aashto_ref || '—'); }
// Parroquia de cada sondeo (punto en polígono, ray casting sobre el GeoJSON WGS84)
function pip(pt, ring){ let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++){ const [xi, yi] = ring[i], [xj, yj] = ring[j]; if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi)) c = !c; } return c; }
const ctxOn = () => { const e = document.getElementById('ctx-on'); return !e || e.checked; };   // casilla «País y provincia»
function inGeom(pt, g){ const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates; return polys.some(p => pip(pt, p[0]) && !p.slice(1).some(h => pip(pt, h))); }
const PARR_FC = JSON.parse(JSON.stringify(PARROQUIAS));
SONDEOS.forEach(s => { s.parroquia = null; s.urbano = false; if (s.lon == null) return; const pt = [s.lon, s.lat]; const f = PARROQUIAS.features.find(f => f.properties.nivel === 'urbana' && inGeom(pt, f.geometry)) || PARROQUIAS.features.find(f => f.properties.nivel === 'parroquia' && inGeom(pt, f.geometry)); if (f){ s.parroquia = f.properties.nombre; s.canton_parr = f.properties.canton; } s.urbano = inGeom([s.lon, s.lat], PERIMETRO); });
PARR_FC.features.forEach(f => { f.properties.n_sondeos = f.properties.nivel === 'cabecera' ? 0 : SONDEOS.filter(s => s.parroquia === f.properties.nombre && (f.properties.nivel === 'urbana' || s.canton_parr === f.properties.canton)).length; f.properties.con_sondeos = f.properties.n_sondeos > 0; });
const intervalsBySond = new Map(); INTERVALOS.forEach(i => { if (!intervalsBySond.has(i.id_spt)) intervalsBySond.set(i.id_spt, []); intervalsBySond.get(i.id_spt).push(i); });
intervalsBySond.forEach(a => a.sort((x,y)=>x.prof_desde_m-y.prof_desde_m));
const profMax = new Map(); intervalsBySond.forEach((a, id) => profMax.set(id, Math.max(...a.map(i => i.prof_hasta_m || 0))));

/* ---------- filtros ---------- */
function fill(sel, vals){ vals.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); }); }
fill($('f-canton'), [...new Set(SONDEOS.map(s=>s.canton).filter(Boolean))].sort());
fill($('f-parr'), [...new Set(SONDEOS.map(s=>s.parroquia).filter(Boolean))].sort());
fill($('f-sucs'), [...new Set(INTERVALOS.map(i=>sucsKey(i.sucs)))].sort());

function visibleSondeos(){
  const q = S.q.toLowerCase();
  return SONDEOS.filter(s => s.lon != null
    && (!S.ambito || s.urbano)
    && (!S.canton || s.canton === S.canton)
    && (!S.parr || s.parroquia === S.parr)
    && (!q || pub(s).toLowerCase().includes(q) || s.id_spt.toLowerCase().includes(q))
    && (!S.sucs || (intervalsBySond.get(s.id_spt)||[]).some(i => sucsKey(i.sucs) === S.sucs)));
}
function n60Origin(i){ return i.n60_ref_reportado != null ? 'REPORTADO' : (i.n60_ref_estimado != null ? 'ESTIMADO' : null); }
function n60Val(i){ return i.n60_ref_reportado != null ? i.n60_ref_reportado : i.n60_ref_estimado; }
function visibleIntervals(ids){ return INTERVALOS.filter(i => ids.has(i.id_spt)); }

/* ---------- color ---------- */
function colorFor(i, s){
  let c;
  if (S.colorBy === 'sucs') c = colorSuelo(i.sucs);
  else if (S.colorBy === 'n60') c = colorClase('n60', n60Val(i));
  else if (S.colorBy === 'hum') c = colorClase('humedad', i.humedad_ref_pct);
  else c = (s.estado_mapa === 'XY_LEGADO_PENDIENTE' ? CAL.legado : (n60Origin(i) === 'ESTIMADO' ? CAL.est : CAL.ok)).rgb;
  const a = (S.sel && S.sel !== i.id_spt) ? 170 : 255;
  return [...c, a];
}

/* ---------- mapa ---------- */
// Con doble clic (file://) el navegador bloquea fetch a archivos locales: usamos data/embebido.js (base64) vía protocolo emb://
const LOCAL = location.protocol === 'file:' && typeof EMB !== 'undefined';
const rasterUrl = (k, kind) => LOCAL ? 'data:image/png;base64,' + EMB.rasters[`${k}_${kind}`] : `data/rasters/${k}_${kind}.png`;
if (LOCAL) maplibregl.addProtocol('emb', async (params) => { const key = params.url.replace('emb://', ''); const b64 = EMB.terrain[key]; if (!b64) throw new Error('sin tesela ' + key);
  const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return { data: u8.buffer }; });
const DEM_TILES = LOCAL ? ['emb://{z}/{x}/{y}'] : ['data/terrain/{z}/{x}/{y}.png'];
const DEM_BOUNDS = [-79.2773, -4.0823, -79.1675, -3.9202];  // cobertura de las teselas del MDT (zoom 15: x 9168–9177, y 16741–16755); evita pedir teselas que no existen
const BASES = {
  dark: { tiles:[], attribution:'' },  // Dark Tech: solo relieve sombreado del MDT, sin cartografía externa
  sat:  { tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], attribution:'Imágenes © Esri' },
  topo: { tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'], attribution:'Topográfico © Esri' },
  osm:  { tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], attribution:'© OpenStreetMap contributors' }
};
// Solo se descarga la superficie elegida; las demás, al seleccionarlas (ahorra 0,6 MB en la primera carga)
function rasterSource(k){ const b = RASTERS[k].bounds; // [W,N,E,S]
  return { type:'image', url:rasterUrl(k,'rgb'), coordinates:[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]] }; }
const rasterLayer = k => ({ id:'r_'+k, type:'raster', source:'r_'+k, layout:{ visibility: S.raster===k ? 'visible' : 'none' }, paint:{ 'raster-opacity': S.rasterOp, 'raster-resampling':'nearest', 'raster-fade-duration':0 } });
function rasterSources(){ return S.raster ? { ['r_'+S.raster]: rasterSource(S.raster) } : {}; }
function style(base){
  const layers = [
    { id:'bg', type:'background', paint:{'background-color': C.fondo} },
    { id:'base', type:'raster', source:'base', layout:{ visibility: base === 'dark' ? 'none' : 'visible' }, paint:{ 'raster-opacity': S.mode==='sub' ? 0.55 : 0.95, 'raster-saturation': -0.2 } },
    { id:'hillshade', type:'hillshade', source:'dem', layout:{ visibility: S.hillshade ? 'visible' : 'none' }, paint: base === 'dark'
        ? { 'hillshade-exaggeration':0.55, 'hillshade-shadow-color':'#05080c', 'hillshade-highlight-color':T('--ga-tinta-400'), 'hillshade-accent-color':T('--ga-tinta-800'), 'hillshade-illumination-direction':335 }
        : { 'hillshade-exaggeration':0.3, 'hillshade-shadow-color':T('--ga-tinta-950'), 'hillshade-highlight-color':T('--ga-naranja-50'), 'hillshade-accent-color':T('--ga-tinta-600') } },
    { id:'parroquias-fill', type:'fill', source:'parroquias', layout:{ visibility: S.parrOn ? 'visible' : 'none' }, paint:{ 'fill-color':T('--ga-tinta-50'), 'fill-opacity':['case', ['==', ['get','nivel'], 'cabecera'], 0, ['get','con_sondeos'], 0.05, 0.02] } },
  ];
  if (S.raster) layers.push(rasterLayer(S.raster));
  layers.push({ id:'parroquias', type:'line', source:'parroquias', layout:{ visibility: S.parrOn ? 'visible' : 'none' }, paint:{ 'line-color':['case', ['get','con_sondeos'], T('--ga-tinta-200'), T('--ga-tinta-400')], 'line-width':['case', ['get','con_sondeos'], 1.2, 0.8], 'line-opacity':['case', ['get','con_sondeos'], 0.8, 0.5], 'line-dasharray':[3,2] } });
  // Contexto nacional: contorno de Ecuador (se desvanece al acercarse) y provincia de los sondeos de Colta
  const ctxVis = ctxOn() ? 'visible' : 'none';
  layers.push({ id:'pais', type:'line', source:'contexto', filter:['==', ['get','tipo'], 'pais'], layout:{ visibility: ctxVis }, paint:{ 'line-color':T('--ga-tinta-300'), 'line-width':['interpolate', ['linear'], ['zoom'], 4, 1, 9, 1.8], 'line-opacity':['interpolate', ['linear'], ['zoom'], 9.5, 0.9, 11.5, 0] } });
  layers.push({ id:'provincia', type:'line', source:'contexto', filter:['==', ['get','tipo'], 'provincia'], layout:{ visibility: ctxVis }, paint:{ 'line-color':T('--ga-tinta-200'), 'line-width':1.6, 'line-opacity':0.85 } });
  layers.push({ id:'perimetro', type:'line', source:'perimetro', paint:{ 'line-color':T('--ga-mapa-perimetro'), 'line-width':2.5, 'line-opacity':0.95 } });
  return { version:8,
    sources:{ base:{ type:'raster', tiles:BASES[base].tiles, tileSize:256, attribution:BASES[base].attribution, maxzoom:19 },
      dem:{ type:'raster-dem', tiles:DEM_TILES, tileSize:256, encoding:'terrarium', minzoom:9, maxzoom:15, bounds:DEM_BOUNDS, attribution:'MDT de 3 m, Geoarquitec' },
      perimetro:{ type:'geojson', data:{ type:'Feature', geometry:PERIMETRO, properties:{} }, attribution:'Límite urbano y parroquias urbanas: PUGS 2023 del cantón Loja' },
      contexto:{ type:'geojson', data:CONTEXTO, attribution:'País y provincia: INEC, DPA 2023' },
      parroquias:{ type:'geojson', data:PARR_FC },
      ...rasterSources() },
    terrain: S.terrain ? { source:'dem', exaggeration:S.terrainEx } : undefined,
    layers };
}
const map = new maplibregl.Map({ container:'map', style: style(S.base), center:[-79.21,-3.99], zoom:12.3, pitch:0, bearing:0, maxPitch:75, antialias:true, attributionControl:true });
// Control de capas (como en el geoportal 2D): mapa base y vista 2D/3D, plegado tras un icono
class CapasControl {
  onAdd(m){ this._c = document.createElement('div'); this._c.className = 'maplibregl-ctrl maplibregl-ctrl-group capas-ctrl';
    this._c.innerHTML = `<button type="button" class="capas-btn" aria-label="Mapa base y vista" title="Mapa base y vista" aria-expanded="false" aria-haspopup="true"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3 2 8.5 12 14l10-5.5L12 3Z" fill="currentColor"/><path d="M4.3 12.2 2 13.5 12 19l10-5.5-2.3-1.3L12 16.4l-7.7-4.2Z" fill="currentColor" opacity=".55"/></svg></button>
      <div class="capas-menu" hidden><div class="capas-grupo"><span>Mapa base</span>
        <label><input type="radio" name="base" value="dark" checked> Oscuro</label><label><input type="radio" name="base" value="sat"> Satélite</label><label><input type="radio" name="base" value="topo"> Topográfico</label><label><input type="radio" name="base" value="osm"> Calles</label></div>
        <div class="capas-grupo"><span>Vista</span><label><input type="radio" name="vista" value="3d" checked> 3D (perspectiva)</label><label><input type="radio" name="vista" value="2d"> 2D (planta)</label></div></div>`;
    const btn = this._c.querySelector('.capas-btn'), menu = this._c.querySelector('.capas-menu');
    const abrir = v => { menu.hidden = !v; btn.setAttribute('aria-expanded', String(v)); this._c.classList.toggle('open', v); };
    btn.addEventListener('click', () => abrir(menu.hidden));
    m.on('click', () => abrir(false)); document.addEventListener('click', e => { if (!this._c.contains(e.target)) abrir(false); });
    this._c.querySelectorAll('input[name=base]').forEach(r => r.addEventListener('change', () => { S.base = r.value; map.setStyle(style(S.base)); }));
    this._c.querySelectorAll('input[name=vista]').forEach(r => r.addEventListener('change', () => { S.tilt = r.value === '3d'; map.easeTo(S.tilt ? { pitch:58, bearing:-20 } : { pitch:0, bearing:0 }); }));
    return this._c; }
  onRemove(){ this._c.remove(); }
}
map.getCanvas().setAttribute('aria-label', 'Mapa 3D de Loja con los sondeos SPT. Con las flechas se mueve; con más y menos se acerca y se aleja.');
map.addControl(new CapasControl(), 'top-right');
map.addControl(new maplibregl.NavigationControl({ visualizePitch:true }), 'top-right');
const LOCALE = { 'NavigationControl.ZoomIn':'Acercar', 'NavigationControl.ZoomOut':'Alejar', 'NavigationControl.ResetBearing':'Orientar al norte' };
document.querySelectorAll('.maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out, .maplibregl-ctrl-compass').forEach(b => { const k = b.classList.contains('maplibregl-ctrl-zoom-in') ? 'ZoomIn' : b.classList.contains('maplibregl-ctrl-zoom-out') ? 'ZoomOut' : 'ResetBearing'; b.title = LOCALE['NavigationControl.' + k]; b.setAttribute('aria-label', b.title); });
map.addControl(new maplibregl.ScaleControl({ unit:'metric', maxWidth:120 }), 'bottom-left');
const overlay = new deck.MapboxOverlay({ interleaved:true, layers:[] });
$('ctx-on').addEventListener('change', () => { ['pais','provincia'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', ctxOn() ? 'visible' : 'none'); }); layers(); });
map.addControl(overlay);

/* ---------- capas deck ---------- */
function colRadius(){ const z = map ? map.getZoom() : 13; return Math.max(4, Math.min(140, 7 * Math.pow(2, 16 - z))); } // ~7 m a z16, ~56 m a z13, 140 m máx.

function layers(){
  const vs = visibleSondeos(); const ids = new Set(vs.map(s=>s.id_spt));
  const vi = visibleIntervals(ids);
  const ex = S.exag;
  // Columna por intervalo: en "sub" la base está a -prof_hasta·ex (bajo la superficie), altura = espesor·ex.
  // En "up" se apila hacia arriba: base = prof_desde·ex.
  const z0 = i => (S.terrain ? (i.cota_sondeo_m||0)*S.terrainEx : 0);
  // Modo 'levantado': el perfil se alza sobre el terreno conservando el orden real (superficie arriba, fondo abajo):
  // base del intervalo = (prof_total - prof_hasta)·ex, así el estrato más superficial queda en la cima de la columna.
  const profTot = i => (profMax.get(i.id_spt) || i.prof_hasta_m);
  const getPos = i => [i.lon, i.lat, z0(i) + (S.mode === 'sub' ? -i.prof_hasta_m*ex : (profTot(i) - i.prof_hasta_m)*ex)];
  const getEl  = i => Math.max(0.2, (i.prof_hasta_m - i.prof_desde_m)) * ex;
  const cols = new deck.ColumnLayer({ id:'intervalos', data:vi, diskResolution:12, radius:colRadius(), extruded:true, pickable:true,
    getPosition:getPos, getElevation:getEl, getFillColor:i => colorFor(i, sondById.get(i.id_spt)), getLineColor:[15,20,25,200], lineWidthMinPixels:1, stroked:true, material:{ ambient:0.75, diffuse:0.55, shininess:16, specularColor:[40,40,40] },
    updateTriggers:{ getFillColor:[S.colorBy,S.sel], getPosition:[S.mode,ex,S.terrain,S.terrainEx], getElevation:[ex] },

    onHover: info => tip(info), onClick: info => info.object && pick(info.object.id_spt) });
  // Cabeza del sondeo en superficie
  const heads = new deck.ScatterplotLayer({ id:'cabezas', data:vs, pickable:true, radiusMinPixels:4, radiusMaxPixels:9, getPosition:s=>[s.lon,s.lat,(S.terrain?(s.elevacion_msnm||0)*S.terrainEx:0)+0.5],
    getFillColor:s => s.estado_mapa==='XY_LEGADO_PENDIENTE' ? CAL.legado.rgb : RGB('--ga-tinta-50'), getLineColor:RGB('--ga-tinta-950'), lineWidthMinPixels:1, stroked:true,
    getRadius:12, onHover:info=>tip(info,true), onClick:info=>info.object && pick(info.object.id_spt) });
  // Eje vertical del sondeo seleccionado
  const sel = S.sel ? sondById.get(S.sel) : null;
  const axis = sel ? new deck.LineLayer({ id:'eje', data:[sel], getSourcePosition:s=>[s.lon,s.lat,(S.terrain?(s.elevacion_msnm||0)*S.terrainEx:0)+(S.mode==='sub'?-(s.prof_max||s.profundidad_total_m||6)*ex-2:0)], getTargetPosition:s=>[s.lon,s.lat,(S.terrain?(s.elevacion_msnm||0)*S.terrainEx:0)+(S.mode==='sub'?3:(s.prof_max||6)*ex+2)], getColor:RGB('--ga-naranja-400'), getWidth:2, widthUnits:'pixels' }) : null;
  const rech = new deck.ScatterplotLayer({ id:'rechazos', data:vi.filter(i=>n60Val(i)!=null && n60Val(i)>=50), pickable:false, stroked:true, filled:false, radiusMinPixels:7, radiusMaxPixels:14, getRadius:14, lineWidthMinPixels:2,
    getPosition:i=>[i.lon,i.lat,z0(i)+1], getLineColor:[...RGB('--ga-naranja-400'),235] });
  const labels = (S.parrOn && S.parrLab) ? new deck.TextLayer({ id:'parr-lab', data:PARR_FC.features.filter(f => f.properties.nivel === 'cabecera' ? map.getZoom() < 12.5 : (f.properties.etiqueta !== false && (f.properties.con_sondeos || f.properties.nivel === 'urbana') && (f.properties.nivel === 'urbana' ? map.getZoom() >= 12.5 : map.getZoom() < 14.5))), getPosition:f=>[f.properties.lon, f.properties.lat, (S.terrain ? 2300*S.terrainEx : 0)], getText:f=>f.properties.nivel === 'cabecera' ? 'Loja' : f.properties.nombre, getSize:f => f.properties.nivel === 'cabecera' ? 16 : (f.properties.nivel === 'urbana' ? 13 : 11), getColor:f => f.properties.nivel !== 'parroquia' ? [255,255,255,235] : [...RGB('--ga-tinta-200'),225], fontFamily:FUENTE_SVG, fontWeight:600, outlineWidth:3, outlineColor:[...RGB('--ga-tinta-950'),235], fontSettings:{ sdf:true }, characterSet:'auto', billboard:true, getTextAnchor:'middle', getAlignmentBaseline:'center' }) : null;
  const corteLine = CORTE.ids.length > 1 ? new deck.PathLayer({ id:'corte-linea', data:[CORTE.ids.map(id => { const s = sondById.get(id); return [s.lon, s.lat, (S.terrain ? (s.elevacion_msnm||0)*S.terrainEx : 0) + 2]; })], getPath:d=>d, getColor:[255,255,255,230], getWidth:3, widthUnits:'pixels', getDashArray:[6,4], dashJustified:true, extensions:[new deck.PathStyleExtension({ dash:true })] }) : null;
  const corteMarks = CORTE.ids.length ? new deck.ScatterplotLayer({ id:'corte-marcas', data:CORTE.ids.map(id=>sondById.get(id)), getPosition:s=>[s.lon,s.lat,(S.terrain?(s.elevacion_msnm||0)*S.terrainEx:0)+1], radiusMinPixels:9, radiusMaxPixels:16, getRadius:16, stroked:true, filled:false, lineWidthMinPixels:3, getLineColor:[255,255,255,240] }) : null;
  const provLab = (ctxOn() && S.parrLab && map.getZoom() < 11) ? new deck.TextLayer({ id:'prov-lab', data:CONTEXTO.features.filter(f => f.properties.tipo === 'provincia'), getPosition:f=>[f.properties.lon, f.properties.lat, 0], getText:f=>f.properties.nombre, getSize:13, getColor:[...RGB('--ga-tinta-200'),235], fontFamily:FUENTE_SVG, fontWeight:600, outlineWidth:3, outlineColor:[...RGB('--ga-tinta-950'),235], fontSettings:{ sdf:true }, characterSet:'auto', billboard:true, getTextAnchor:'middle', getAlignmentBaseline:'center' }) : null;
  overlay.setProps({ layers:[cols, heads, rech, axis, labels, provLab, corteLine, corteMarks].filter(Boolean) });
  $('k-sond').textContent = vs.length;
  return vs;
}
const TOUCH = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;  // en pantallas táctiles no hay "pasar el cursor": solo la ficha al tocar
function tip(info, head){
  const t = $('tip'); if (!info.object || TOUCH){ t.hidden = true; return; }
  const o = info.object; t.hidden = false; t.style.left = (info.x+14)+'px'; t.style.top = (info.y+14)+'px';
  const s = head ? o : sondById.get(o.id_spt); const ints = intervalsBySond.get(s.id_spt)||[];
  const n2 = s.n60_2m_rep!=null ? fmt(s.n60_2m_rep,0)+' (rep.)' : (s.n60_2m_est!=null ? fmt(s.n60_2m_est,0)+' (est.)' : '—');
  const sucs = [...new Set(ints.map(i=>i.sucs).filter(Boolean))].slice(0,3).join(', ') || '—'; const top = ints[0];
  const r = (k,v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  let extra = '';
  if (!head){ const n = n60Val(o), org = n60Origin(o); extra = r('Intervalo', `${fmt(o.prof_desde_m,2)}–${fmt(o.prof_hasta_m,2)} m · ${o.sucs||'—'}`) + r('N60 intervalo', `${n!=null?fmt(n,0):'—'}${org?' ('+org.toLowerCase().slice(0,3)+'.)':''}`); }
  t.innerHTML = `<div class="tt-head"><b>${pub(s)}</b><span>${s.parroquia||s.canton||''} · ${s.anio||''}</span></div><table>` + extra +
    r('Elevación', fmt(s.elevacion_msnm,0)+' msnm') + r('Profundidad', fmt(s.profundidad_total_m,2)+' m') + r('N60 a 2 m', n2) +
    r('Capacidad admisible', qCorto(s)) + r('Humedad', humTxt(top)) +
    r('SUCS y AASHTO', sucsAashto(s, ints)) + r('Nivel freático', legible(s.nivel_freatico)||'Sin dato') + r('Tipo de suelo', suelo(s, ints)) + `</table><div class="tt-foot">Clic: ficha completa</div>`;
}

/* ---------- ficha + perfil ---------- */
const n60a2m = s => s.n60_2m_rep!=null ? fmt(s.n60_2m_rep,0)+' golpes <small>Reportado</small>' : (s.n60_2m_est!=null ? fmt(s.n60_2m_est,0)+' golpes <small>Estimado</small>' : 'Sin dato');
const SIN_ANIMAR = window.matchMedia('(prefers-reduced-motion: reduce)');
function select(id){
  S.sel = id; $('tip').hidden = true; const s = sondById.get(id); const ints = intervalsBySond.get(id)||[];
  $('ficha').hidden = false; $('ficha-id').textContent = pub(s);
  const rows = [['Parroquia', s.parroquia||'Sin dato'],['Cantón y año', `${s.canton||'Sin dato'}, ${s.anio||'sin año'}`],['Cota', fmt(s.elevacion_msnm,2)+' m s. n. m.'],['Profundidad', fmt(s.profundidad_total_m,2)+' m'],
    ['Nivel freático', legible(s.nivel_freatico)||'Sin dato'],['N60 a 2 m', n60a2m(s)],
    ['Capacidad admisible', qTexto(s) + qOrig(s)],['SUCS y AASHTO', sucsAashto(s, ints)],['Tipo de suelo', suelo(s, ints)],['Estado', estadoTxt(s)]];
  $('ficha-meta').innerHTML = rows.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('');
  perfil(s, ints);
  map.flyTo({ center:[s.lon,s.lat], zoom:Math.max(map.getZoom(),16), duration:900, offset:(window.innerWidth <= 860 && panelOpen()) ? [0, 40] : [0, 0] });
  popup(s, ints); layers();
  if (panelOpen()) $('ficha').scrollIntoView({ block:'start', behavior: SIN_ANIMAR.matches ? 'auto' : 'smooth' });   // la ficha y el perfil quedan a la vista en el panel
}
let POP = null;
const panelOpen = () => !document.querySelector('.app').classList.contains('panel-collapsed');
function popup(s, ints, sinFoco){
  if (POP) POP.remove(); $('mini').hidden = true;
  // En el teléfono con el panel abierto el mapa es media pantalla: ficha compacta anclada arriba a la derecha en vez del globo
  if (window.innerWidth <= 860 && panelOpen()){
    const n2 = s.n60_2m_rep!=null ? fmt(s.n60_2m_rep,0)+' golpes, reportado' : (s.n60_2m_est!=null ? fmt(s.n60_2m_est,0)+' golpes, estimado' : 'Sin dato');
    const r = (k,v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
    $('mini').innerHTML = `<div class="mh"><b>${pub(s)}</b><button id="mini-close" type="button" aria-label="Cerrar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><table>` +
      r('Parroquia', s.parroquia||s.canton||'Sin dato') + r('Elevación', fmt(s.elevacion_msnm,0)+' m s. n. m.') + r('Profundidad', fmt(s.profundidad_total_m,2)+' m') + r('N60 a 2 m', n2) +
      r('Cap. admisible', qCorto(s)) + r('SUCS', sucsAashto(s, ints)) + `</table><div class="mf">Detalle y perfil en el panel de abajo.</div>`;
    $('mini').hidden = false; $('mini-close').addEventListener('click', () => { $('mini').hidden = true; });
    return;
  }
  const n2 = n60a2m(s), top = ints[0];
  const rows = [['Capacidad admisible', qTexto(s) + qOrig(s)],['N60 a 2 m', n2],['Humedad natural', humTxt(top)],['SUCS y AASHTO', sucsAashto(s, ints)],['Tipo de suelo', suelo(s, ints)],
    ['Nivel freático', legible(s.nivel_freatico)||'Sin dato'],['Profundidad', fmt(s.profundidad_total_m,2)+' m'],['Elevación', fmt(s.elevacion_msnm,0)+' m s. n. m.'],
    ['Ubicación', `${s.parroquia ? s.parroquia + ', ' : ''}${s.canton||''}`],['Año del informe', s.anio||'Sin dato'],['Estado', estadoTxt(s)]];
  const html = `<article class="pop"><div class="pop-head"><h3>${pub(s)}</h3><span class="ga-etiqueta">Anonimizado</span>${qEtiqueta(s)}</div>
    <dl>${rows.map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><p class="pop__nota">${GA.AVISO} El perfil completo está en el panel.</p></article>`;
  POP = new maplibregl.Popup({ maxWidth:'340px', offset:14, focusAfterOpen:!sinFoco }).setLngLat([s.lon,s.lat]).setHTML(html).addTo(map);
  document.querySelector('.map-wrap').classList.add('has-pop');
  POP.on('close', () => { POP = null; document.querySelector('.map-wrap').classList.remove('has-pop'); });
}
function lista(){
  const vs = visibleSondeos(); $('lista-n').textContent = vs.length;
  $('lista').innerHTML = vs.slice(0,400).map(s => `<button data-id="${s.id_spt}"><b>${pub(s)}</b><span>${s.parroquia||s.canton||''} · ${s.anio||''} · N60₂ₘ ${s.n60_2m_rep!=null?fmt(s.n60_2m_rep,0):(s.n60_2m_est!=null?fmt(s.n60_2m_est,0)+'*':'—')}</span></button>`).join('') + (vs.length>400?`<p class="hint">Y ${vs.length-400} más: afine los filtros para verlos.</p>`:'') || '<p class="hint">Ningún sondeo coincide con los filtros. Cambie un filtro o restablézcalos.</p>';
}
$('lista').addEventListener('click', e => { const b = e.target.closest('button'); if (b) select(b.dataset.id); });
function mapLegend(){
  const R = $('map-legend'), L = $('map-legend-int');
  if (S.raster){ const m = RASTERS[S.raster], [lo, hi] = m.leyenda, d = S.raster.startsWith('qadm') ? 1 : 0;
    const marcas = [0, 0.25, 0.5, 0.75, 1].map(f => fmt(lo + (hi - lo) * f, d));
    if (m.vmax > hi) marcas[4] += ' o más'; if (m.vmin < lo) marcas[0] += ' o menos';
    const kpa = S.raster.startsWith('qadm') ? `<div class="leyenda__marcas leyenda__marcas--kpa">${[0, 0.25, 0.5, 0.75, 1].map((f, j) => `<span>${GA.kpa(lo + (hi - lo) * f)}${j === 4 && m.vmax > hi ? ' o más' : ''}</span>`).join('')}</div>` : '';
    R.hidden = false;
    R.innerHTML = `<h3 class="ga-leyenda__titulo">${TITULOS_RASTER[S.raster]} <span class="ga-leyenda__unidad">${m.unidad}${kpa ? ' y kPa' : ''}</span></h3>
      <div class="ga-leyenda__rampa" style="background:${GA.degradado(m.paleta)}"></div><div class="leyenda__marcas">${marcas.map(x => `<span>${x}</span>`).join('')}</div>${kpa}
      <p class="ga-leyenda__fuente">${NOTAS_RASTER[S.raster.split('_')[0]]}</p>`; }
  else R.hidden = true;
  const item = (css, txt, sinDato) => `<li><span class="ga-leyenda__muestra${sinDato ? ' ga-leyenda__muestra--sin-dato' : ''}" style="--c:${css}"></span><span>${txt}</span></li>`;
  const pie = `<p class="ga-leyenda__fuente">Fuente: base maestra SPT de Geoarquitec, ${FECHA_DATOS}.</p>`;
  if (S.colorBy === 'n60' || S.colorBy === 'hum'){ const v = S.colorBy === 'n60' ? 'n60' : 'humedad', V = GA.VARIABLES[v];
    L.innerHTML = `<h3 class="ga-leyenda__titulo">${V.titulo} por estrato <span class="ga-leyenda__unidad">${V.unidad}</span></h3><ul class="ga-leyenda__clases">` +
      GA.textosClases(v).map((txt, k) => item(GA.colorClase(v, k + 1), txt)).join('') + item(T('--ga-mapa-sin-dato'), 'Sin dato') + '</ul>' +
      (v === 'n60' ? '<p class="ga-leyenda__fuente">Anillo naranja: rechazo, N60 de 50 o más.</p>' : '') + pie; }
  else if (S.colorBy === 'calidad') L.innerHTML = '<h3 class="ga-leyenda__titulo">Estado de revisión</h3><ul class="ga-leyenda__clases">' + Object.values(CAL).map(c => item(c.css, c.texto)).join('') + '</ul>' + pie;
  else L.innerHTML = '<h3 class="ga-leyenda__titulo">Tipo de suelo <span class="ga-leyenda__unidad">SUCS</span></h3><ul class="ga-leyenda__clases">' +
    GA.SUELOS.map(s => item(T('--ga-suelo-' + s.id), `${s.nombre} (${s.sucs})`)).join('') + item(T('--ga-suelo-sin-dato'), 'Sin clasificar') + '</ul>' + pie;
  $('leyendas-aviso').textContent = GA.AVISO;
}
function perfil(s, ints){
  const svg = $('perfil'); const W=320,H=300, L=70, T=14, B=20, R=16; const pw=W-L-R, ph=H-T-B;
  const dmax = Math.max(1, ...ints.map(i=>i.prof_hasta_m||0), s.profundidad_total_m||0);
  const y = d => T + d/dmax*ph;
  const hatchOf = k => k.startsWith('G') ? 'h-grava' : k.startsWith('S') ? 'h-arena' : (k.startsWith('M') || k === 'CL-ML') ? 'h-limo' : (k.startsWith('C') ? 'h-arcilla' : (k.startsWith('O') || k === 'PT' ? 'h-organico' : null));
  let g = `<defs>
    <pattern id="h-grava" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.7" fill="none" stroke="${C.fondo}" stroke-width=".9"/><circle cx="8" cy="7.5" r="1.3" fill="none" stroke="${C.fondo}" stroke-width=".9"/></pattern>
    <pattern id="h-arena" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".8" fill="${C.fondo}"/><circle cx="4.5" cy="4" r=".8" fill="${C.fondo}"/></pattern>
    <pattern id="h-limo" width="10" height="6" patternUnits="userSpaceOnUse"><path d="M0 3 H4 M6 3 H10" stroke="${C.fondo}" stroke-width=".9"/></pattern>
    <pattern id="h-arcilla" width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5 H8" stroke="${C.fondo}" stroke-width=".9"/></pattern>
    <pattern id="h-organico" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8 L8 0" stroke="${C.fondo}" stroke-width=".9"/></pattern>
  </defs><rect width="${W}" height="${H}" fill="${C.fondo}"/>`;
  for (let d=0; d<=dmax; d+=1) g += `<line x1="${L-4}" x2="${W-R}" y1="${y(d)}" y2="${y(d)}" stroke="${C.linea}" stroke-width="1"/><text x="${L-8}" y="${y(d)+4}" fill="${C.texto}" font-size="10" text-anchor="end" font-family="${FUENTE_SVG}" style="font-stretch:84%;font-variant-numeric:tabular-nums">${d} m</text>`;
  ints.forEach(i => { const c = colorSuelo(i.sucs); g += `<rect x="${L}" y="${y(i.prof_desde_m)}" width="34" height="${Math.max(1,y(i.prof_hasta_m)-y(i.prof_desde_m))}" fill="rgb(${c.join(',')})" stroke="${C.fondo}"><title>${i.sucs||'—'} · ${fmt(i.prof_desde_m,2)}–${fmt(i.prof_hasta_m,2)} m · ${i.descripcion||''}</title></rect><text x="${L+17}" y="${(y(i.prof_desde_m)+y(i.prof_hasta_m))/2+4}" fill="${C.fondo}" font-size="10" font-weight="700" text-anchor="middle" font-family="${FUENTE_SVG}">${i.sucs||''}</text>`; });
  // eje N60: escala 0–80
  const x0 = L+50, xw = pw-50; const x = n => x0 + Math.min(n,80)/80*xw;
  [0,20,40,60,80].forEach(n => g += `<line x1="${x(n)}" x2="${x(n)}" y1="${T}" y2="${H-B}" stroke="${C.linea}"/><text x="${x(n)}" y="${H-6}" fill="${C.texto}" font-size="9" text-anchor="middle" font-family="${FUENTE_SVG}" style="font-stretch:84%;font-variant-numeric:tabular-nums">${n}</text>`);
  g += `<text x="${x0+xw/2}" y="${T-4}" fill="${C.acento}" font-size="10" text-anchor="middle" font-family="${FUENTE_SVG}" font-weight="700">N60 por estrato</text>`;
  const pts = ints.filter(i=>n60Val(i)!=null).map(i=>({d:(i.prof_desde_m+i.prof_hasta_m)/2, n:n60Val(i), o:n60Origin(i)}));
  if (pts.length>1) g += `<polyline points="${pts.map(p=>x(p.n)+','+y(p.d)).join(' ')}" fill="none" stroke="${C.acento}" stroke-width="1.5" opacity=".7"/>`;
  pts.forEach(p => g += `<circle cx="${x(p.n)}" cy="${y(p.d)}" r="4" fill="${p.o==='REPORTADO'?C.acento:C.fondo}" stroke="${C.acento}" stroke-width="1.5"><title>N60 ${fmt(p.n,0)} (${p.o.toLowerCase()}) a ${fmt(p.d,2)} m</title></circle>`);
  if (!ints.length) g += `<text x="${W/2}" y="${H/2}" fill="${C.texto}" font-size="12" text-anchor="middle" font-family="${FUENTE_SVG}">Este sondeo no tiene estratos aptos para el 3D</text>`;
  svg.innerHTML = g;
}

/* ---------- eventos ---------- */
function fit(){ const vs = visibleSondeos(); if (!vs.length) return; const lons = vs.map(s=>s.lon), lats = vs.map(s=>s.lat); map.fitBounds([[Math.min(...lons),Math.min(...lats)],[Math.max(...lons),Math.max(...lats)]], { padding:60, pitch:S.tilt?58:0, duration:800 }); }
document.querySelectorAll('.seg-btn').forEach(b => b.addEventListener('click', () => { document.querySelectorAll('.seg-btn').forEach(x=>{ x.classList.remove('active'); x.setAttribute('aria-pressed','false'); }); b.classList.add('active'); b.setAttribute('aria-pressed','true'); S.mode = b.dataset.mode; map.setPaintProperty('base','raster-opacity', S.mode==='sub'?0.55:0.95); syncTerrainMode(); }));
$('exag').addEventListener('input', e => { S.exag = +e.target.value; $('exag-out').textContent = S.exag+'×'; layers(); });
$('color-by').addEventListener('change', e => { S.colorBy = e.target.value; mapLegend(); layers(); });
[['f-ambito','ambito'],['f-canton','canton'],['f-parr','parr'],['f-sucs','sucs']].forEach(([id,k]) => $(id).addEventListener('change', e => { S[k] = e.target.value; layers(); lista(); if (k==='ambito' || k==='parr' || k==='canton') fit(); }));
$('q').addEventListener('input', e => { S.q = e.target.value.trim(); layers(); lista(); });
$('reset').addEventListener('click', () => { Object.assign(S,{ambito:'',canton:'',parr:'',sucs:'',q:'',sel:null}); ['f-canton','f-parr','f-sucs','q'].forEach(id=>$(id).value=''); $('f-ambito').value=''; $('ficha').hidden=true; $('mini').hidden=true; if (POP) POP.remove(); layers(); lista(); fit(); });
$('fit').addEventListener('click', fit);
$('ficha-close').addEventListener('click', () => { S.sel=null; $('ficha').hidden=true; $('mini').hidden=true; if (POP) POP.remove(); layers(); });
function setPanel(open, foco){ document.querySelector('.app').classList.toggle('panel-collapsed', !open); $('panel-toggle').hidden = open; $('panel-toggle').setAttribute('aria-expanded', String(open));
  if (foco) (open ? $('panel-min') : $('panel-toggle')).focus();
  setTimeout(() => { map.resize(); if (S.sel) popup(sondById.get(S.sel), intervalsBySond.get(S.sel)||[], true); }, 60); }
$('panel-toggle').addEventListener('click', () => setPanel(true, true));
$('panel-min').addEventListener('click', () => setPanel(false, true));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && window.innerWidth <= 860 && panelOpen()) setPanel(false, true); });
if (window.innerWidth <= 860) setPanel(false); else $('panel-toggle').hidden = true;  // en el teléfono el mapa ocupa toda la pantalla al entrar
// Leyenda: siempre visible en escritorio; en el teléfono se pliega tras un botón
const cajaLeyendas = $('leyendas'), botonLeyendas = $('leyendas-boton');
function plegarLeyendas(plegada){ cajaLeyendas.classList.toggle('plegada', plegada); botonLeyendas.setAttribute('aria-expanded', String(!plegada)); botonLeyendas.textContent = plegada ? 'Leyenda' : 'Ocultar leyenda'; }
botonLeyendas.addEventListener('click', () => plegarLeyendas(!cajaLeyendas.classList.contains('plegada')));
if (window.innerWidth <= 860) plegarLeyendas(true);
// Coordenadas del cursor: geográficas y UTM zona 17 Sur
map.on('mousemove', e => { const c = GA.textoCoordenadas(e.lngLat.lng, e.lngLat.lat); $('coord-geo').textContent = c.geo; $('coord-utm').textContent = 'UTM 17S: ' + c.utm; });
$('pie-fuente').textContent = `Fuente: base maestra SPT de Geoarquitec. Datos del ${FECHA_DATOS}: ${SONDEOS.length} sondeos y ${INTERVALOS.length} estratos.`;

/* ---------- rásteres de interpolación ---------- */
const valImgs = {};
const AYUDA_VALOR = TOUCH ? 'Toque el mapa para leer el valor en ese punto.' : 'Con el cursor sobre el mapa se lee el valor en ese punto.';
// La imagen de valores (hasta 0,8 MB) se descarga la primera vez que se pide un valor, no al abrir el visor
let ULTIMO_PUNTO = null; const pidiendo = {};
function loadVal(k){ if (valImgs[k] || pidiendo[k] || !k) return; pidiendo[k] = true; const im = new Image();
  im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently:true }); g.drawImage(im,0,0); valImgs[k] = { g, w:im.width, h:im.height }; if (k === S.raster && ULTIMO_PUNTO) mostrarValor(ULTIMO_PUNTO); };
  im.onerror = () => { pidiendo[k] = false; if (k === S.raster) $('raster-val').textContent = 'No se pudo leer el valor. Mueva el cursor o toque de nuevo.'; };
  im.src = rasterUrl(k,'val'); }
function mostrarValor(lngLat){ if (!S.raster) return; ULTIMO_PUNTO = lngLat;
  if (!valImgs[S.raster]){ loadVal(S.raster); $('raster-val').textContent = 'Leyendo el valor…'; return; }
  const v = rasterValueAt(lngLat), m = RASTERS[S.raster], q = S.raster === 'qadm_pred';
  $('raster-val').textContent = v == null ? 'Fuera del perímetro urbano: sin valor.' : `${TITULOS_RASTER[S.raster]}: ${fmt(v, S.raster.startsWith('qadm') ? 2 : 1)} ${m.unidad}${q ? ' (' + GA.kpa(v) + ' kPa)' : ''}`; }
function rasterValueAt(lngLat){
  const k = S.raster; if (!k || !valImgs[k]) return null; const m = RASTERS[k], b = m.bounds; // [W,N,E,S]
  // la imagen está en Web Mercator: convertir lat a y mercator para interpolar fila
  const my = l => Math.log(Math.tan(Math.PI/4 + l*Math.PI/360));
  const fx = (lngLat.lng - b[0]) / (b[2] - b[0]), fy = (my(b[1]) - my(lngLat.lat)) / (my(b[1]) - my(b[3]));
  if (fx<0||fx>=1||fy<0||fy>=1) return null;
  const px = valImgs[k].g.getImageData(Math.floor(fx*valImgs[k].w), Math.floor(fy*valImgs[k].h), 1, 1).data;
  if (px[3] === 0) return null; const q = px[0]*256 + px[1]; return m.vmin + q/65000*(m.vmax - m.vmin);
}
function rasterLegend(){ $('raster-note').textContent = S.raster ? NOTAS_RASTER[S.raster.split('_')[0]] : ''; }
function applyRaster(){
  if (S.raster && !map.getSource('r_'+S.raster)){
    try { map.addSource('r_'+S.raster, rasterSource(S.raster)); map.addLayer(rasterLayer(S.raster), map.getLayer('parroquias') ? 'parroquias' : undefined); }
    catch (e) { return; }   // el estilo aún se está cargando: «style.load» vuelve a llamar a esta función
  }
  for (const k in RASTERS){ if (map.getLayer('r_'+k)){ map.setLayoutProperty('r_'+k,'visibility', S.raster===k?'visible':'none'); map.setPaintProperty('r_'+k,'raster-opacity',S.rasterOp); } } rasterLegend(); if ($('map-legend')) mapLegend(); }
$('raster-sel').addEventListener('change', e => { S.raster = e.target.value; ULTIMO_PUNTO = null; applyRaster(); $('raster-val').textContent = S.raster ? AYUDA_VALOR : ''; });
$('raster-op').addEventListener('input', e => { S.rasterOp = +e.target.value/100; $('raster-op-out').textContent = e.target.value+' %'; applyRaster(); });
map.on(TOUCH ? 'click' : 'mousemove', e => mostrarValor(e.lngLat));
/* ---------- terreno ---------- */
// Subsuelo real = rayos X sin relieve (el terreno taparía las columnas). Levantado = perfiles sobre el relieve 3D.
function syncTerrainMode(){ const sub = S.mode==='sub'; $('terrain-on').disabled = sub; $('terrain-ex').disabled = sub; S.terrain = sub ? false : $('terrain-on').checked; $('terrain-note').textContent = sub ? 'En modo Subsuelo el relieve se desactiva: las columnas se ven a través del terreno.' : ''; applyTerrain(); }
function applyTerrain(){ map.setTerrain(S.terrain ? { source:'dem', exaggeration:S.terrainEx } : null); if (map.getLayer('hillshade')) map.setLayoutProperty('hillshade','visibility', S.hillshade?'visible':'none'); layers(); }
$('terrain-on').addEventListener('change', e => { S.terrain = e.target.checked; applyTerrain(); });
$('hillshade-on').addEventListener('change', e => { S.hillshade = e.target.checked; applyTerrain(); });
$('parr-on').addEventListener('change', e => { S.parrOn = e.target.checked; ['parroquias','parroquias-fill'].forEach(id => { if (map.getLayer(id)) map.setLayoutProperty(id,'visibility', S.parrOn?'visible':'none'); }); layers(); });
$('parr-lab').addEventListener('change', e => { S.parrLab = e.target.checked; layers(); });
$('terrain-ex').addEventListener('input', e => { S.terrainEx = +e.target.value; $('terrain-ex-out').textContent = String(S.terrainEx).replace('.',',')+'×'; applyTerrain(); });

map.on('load', () => { applyRaster(); syncTerrainMode(); mapLegend(); lista(); $('raster-val').textContent = S.raster ? AYUDA_VALOR : '';
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => layers());   // los nombres de parroquia se dibujan con la tipografía ya cargada
  const movil = window.innerWidth <= 860;
  setTimeout(() => {
    // En móvil, al terminar la entrada, encuadra el perímetro urbano en el centro de la pantalla (considera relieve y perspectiva)
    if (movil) map.once('moveend', () => setTimeout(() => encuadrarPerimetro(3), 60));
    map.flyTo(movil ? { center:[-79.2208,-3.9964], zoom:11.9, pitch:55, bearing:-15, duration:3000, essential:true } : { center:[-79.2035,-4.003], zoom:14.4, pitch:60, bearing:-25, duration:3500, essential:true });
  }, 600);
  setTimeout(() => $('ayuda').classList.add('off'), 12000); });
function encuadrarPerimetro(pasos){
  const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
  const ring = PERIMETRO.coordinates[0].filter((c, i) => i % 3 === 0);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  ring.forEach(c => { const p = map.project(c); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
  const esc = Math.min(W * 0.9 / (x1 - x0), H * 0.74 / (y1 - y0));
  const dx = (x0 + x1) / 2 - W / 2, dy = (y0 + y1) / 2 - H / 2;
  if (pasos > 1) map.easeTo({ center: map.unproject([(x0 + x1) / 2, (y0 + y1) / 2]), zoom: map.getZoom() + Math.log2(esc), pitch: 55, bearing: -15, duration: 700, essential: true });
  else { if (Math.hypot(dx, dy) < 4) return; map.panBy([dx, dy], { duration: 500, essential: true }); }
  if (pasos > 1) map.once('moveend', () => setTimeout(() => encuadrarPerimetro(pasos - 1), 80));
}
map.on('zoomend', () => layers());
let baseFail = 0;
map.on('error', e => { if (S.base !== 'dark' && e && e.sourceId === 'base' && ++baseFail === 3){ S.hillshade = true; $('hillshade-on').checked = true; if (map.getLayer('hillshade')) map.setLayoutProperty('hillshade','visibility','visible'); if (map.getLayer('base')) map.setPaintProperty('base','raster-opacity',0); $('terrain-note').textContent = 'El mapa base externo no respondió: se muestra el relieve sombreado.'; } });
map.on('click', e => { let best = null, bd = 28; visibleSondeos().forEach(s => { const p = map.project([s.lon, s.lat]); const d = Math.hypot(p.x - e.point.x, p.y - e.point.y); if (d < bd){ bd = d; best = s; } }); if (best) pick(best.id_spt); });
map.on('style.load', () => { if (map.getLayer('base')) map.setPaintProperty('base','raster-opacity', S.mode==='sub'?0.55:0.95); applyRaster(); if (map.getLayer('hillshade')) map.setLayoutProperty('hillshade','visibility', S.hillshade?'visible':'none'); });


/* ---------- corte geotécnico (nivel 1: correlación entre sondeos) ---------- */
const CORTE = { activo:false, ids:[], dmax:500 };
const distM = (a, b) => { const R = 6371000, toR = Math.PI/180; const dLat = (b.lat-a.lat)*toR, dLon = (b.lon-a.lon)*toR; const h = Math.sin(dLat/2)**2 + Math.cos(a.lat*toR)*Math.cos(b.lat*toR)*Math.sin(dLon/2)**2; return 2*R*Math.asin(Math.sqrt(h)); };
function pick(id){ if (!CORTE.activo) return select(id); if (CORTE.ids.includes(id)) return; if (CORTE.ids.length >= 3){ corteMsg('Máximo 3 sondeos. Quite uno para cambiarlo.'); return; }
  const s = sondById.get(id); if (CORTE.ids.length){ const prev = sondById.get(CORTE.ids[CORTE.ids.length-1]); const d = distM(prev, s); if (d > CORTE.dmax){ corteMsg(`${pub(s)} está a ${fmt(d,0)} m del anterior (máximo ${CORTE.dmax} m).`); return; } }
  CORTE.ids.push(id); corteUI(); layers(); }
function corteMsg(m){ $('corte-msg').textContent = m; }
function corteUI(){ $('corte-chips').innerHTML = CORTE.ids.map((id,i) => `<span class="chip">${i+1} · ${pub(sondById.get(id))}<button type="button" data-i="${i}" aria-label="Quitar ${pub(sondById.get(id))} del corte"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></span>`).join(''); $('corte-gen').disabled = CORTE.ids.length < 2; $('corte-sel').textContent = CORTE.activo ? 'Terminar selección' : 'Seleccionar sondeos'; $('corte-sel').classList.toggle('ghost', !CORTE.activo); document.body.classList.toggle('modo-corte', CORTE.activo);
  if (CORTE.activo) corteMsg(['Toque el primer sondeo en el mapa.', `1 sondeo elegido. Toque el siguiente, a menos de ${CORTE.dmax} m.`, `2 sondeos elegidos. Genere el corte o añada un tercero, a menos de ${CORTE.dmax} m.`, '3 sondeos elegidos. Ya puede generar el corte.'][CORTE.ids.length]); }
$('corte-sel').addEventListener('click', () => { CORTE.activo = !CORTE.activo; if (CORTE.activo && S.sel){ S.sel = null; $('ficha').hidden = true; if (POP) POP.remove(); } corteUI(); layers(); if (!CORTE.activo) corteMsg(''); });
$('corte-chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; CORTE.ids.splice(+b.dataset.i, 1); corteUI(); layers(); });
$('corte-dmax').addEventListener('input', e => { CORTE.dmax = +e.target.value; $('corte-dmax-out').textContent = CORTE.dmax + ' m'; });
$('corte-close').addEventListener('click', () => { $('corte').hidden = true; });
$('corte-gen').addEventListener('click', () => { corte(); });

function corte(){
  const ss = CORTE.ids.map(id => sondById.get(id)); if (ss.length < 2) return;
  // distancias acumuladas a lo largo de la traza
  const X = [0]; for (let i = 1; i < ss.length; i++) X.push(X[i-1] + distM(ss[i-1], ss[i]));
  const L = X[X.length-1];
  const ints = ss.map(s => (intervalsBySond.get(s.id_spt)||[]).filter(i => i.prof_hasta_m != null));
  const cota = ss.map(s => s.elevacion_msnm || 0);
  const zTop = Math.max(...cota) + 1.5, zBot = Math.min(...ss.map((s,k) => cota[k] - Math.max(s.profundidad_total_m||0, ...ints[k].map(i=>i.prof_hasta_m)))) - 1.5;
  // lienzo
  const W = 960, H = 380, ml = 64, mr = 24, mt = 34, mb = 40; const pw = W - ml - mr, ph = H - mt - mb;
  const sangria = 40, pwU = pw - 2 * sangria;   // las columnas de los extremos no pisan el eje ni el borde
  const ex = Math.max(1, Math.min(6, (pwU / Math.max(L, 60)) / (ph / (zTop - zBot)) ));  // exageración vertical implícita, se informa
  const x = d => ml + sangria + (L > 0 ? d / L : 0.5) * pwU, y = z => mt + (zTop - z) / (zTop - zBot) * ph;
  const colW = Math.max(18, Math.min(40, pw / (ss.length * 6)));
  const hatchOf = k => k.startsWith('G') ? 'h-grava' : k.startsWith('S') ? 'h-arena' : (k.startsWith('M') || k === 'CL-ML') ? 'h-limo' : (k.startsWith('C') ? 'h-arcilla' : (k.startsWith('O') || k === 'PT' ? 'h-organico' : null));
  let g = `<defs>
    <pattern id="h-grava" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.7" fill="none" stroke="${C.fondo}" stroke-width=".9"/><circle cx="8" cy="7.5" r="1.3" fill="none" stroke="${C.fondo}" stroke-width=".9"/></pattern>
    <pattern id="h-arena" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".8" fill="${C.fondo}"/><circle cx="4.5" cy="4" r=".8" fill="${C.fondo}"/></pattern>
    <pattern id="h-limo" width="10" height="6" patternUnits="userSpaceOnUse"><path d="M0 3 H4 M6 3 H10" stroke="${C.fondo}" stroke-width=".9"/></pattern>
    <pattern id="h-arcilla" width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5 H8" stroke="${C.fondo}" stroke-width=".9"/></pattern>
    <pattern id="h-organico" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8 L8 0" stroke="${C.fondo}" stroke-width=".9"/></pattern>
  </defs><rect width="${W}" height="${H}" fill="${C.fondo}"/>`;
  // rejilla de cotas
  const step = (zTop - zBot) > 30 ? 5 : ((zTop - zBot) > 12 ? 2 : 1);
  for (let z = Math.ceil(zBot/step)*step; z <= zTop; z += step) g += `<line x1="${ml}" x2="${W-mr}" y1="${y(z)}" y2="${y(z)}" stroke="${C.linea}"/><text x="${ml-6}" y="${y(z)+3}" fill="${C.texto}" font-size="10" text-anchor="end" font-family="${FUENTE_SVG}" style="font-stretch:84%;font-variant-numeric:tabular-nums">${z}</text>`;
  // superficie del terreno entre sondeos
  const surf = []; const n = 40;
  for (let k = 0; k < ss.length - 1; k++) for (let j = 0; j <= n; j++){ const f = j/n; const lon = ss[k].lon + (ss[k+1].lon - ss[k].lon)*f, lat = ss[k].lat + (ss[k+1].lat - ss[k].lat)*f; const z = cota[k] + (cota[k+1]-cota[k])*f; surf.push([X[k] + (X[k+1]-X[k])*f, z]); }  // superficie: recta entre cotas de informe (el MDT se incorpora en el nivel 2)
  // ajuste: que la superficie pase por la cota real de cada sondeo (corrige diferencias MDT vs informe)
  ss.forEach((s,k) => { const i = k*(n+1) + (k < ss.length-1 ? 0 : n); if (surf[i]) surf[i][1] = cota[k]; });
  g += `<path d="M ${surf.map(p => x(p[0]).toFixed(1)+' '+y(p[1]).toFixed(1)).join(' L ')} L ${x(L).toFixed(1)} ${H-mb} L ${x(0).toFixed(1)} ${H-mb} Z" fill="${C.relleno}"/>`;
  g += `<path d="M ${surf.map(p => x(p[0]).toFixed(1)+' '+y(p[1]).toFixed(1)).join(' L ')}" fill="none" stroke="${C.cielo}" stroke-width="1.5"/>`;
  // correlación de estratos entre sondeos vecinos (mismo SUCS, orden similar)
  for (let k = 0; k < ss.length - 1; k++){
    const A = ints[k], B = ints[k+1]; const used = new Set();
    A.forEach(ia => { const ka = sucsKey(ia.sucs); if (ka === 'NONE') return;
      let best = null, bd = 1e9; B.forEach((ib, j) => { if (used.has(j) || sucsKey(ib.sucs) !== ka) return; const d = Math.abs(ib.prof_desde_m - ia.prof_desde_m) + Math.abs(ib.prof_hasta_m - ia.prof_hasta_m); if (d < bd){ bd = d; best = j; } });
      if (best == null || bd > 4) return; used.add(best); const ib = B[best]; const c = colorSuelo(ka);
      const pts = [[X[k]+colW/2/ (pwU/L||1), cota[k]-ia.prof_desde_m],[X[k+1], cota[k+1]-ib.prof_desde_m],[X[k+1], cota[k+1]-ib.prof_hasta_m],[X[k], cota[k]-ia.prof_hasta_m]];
      const ptsS = pts.map(p => x(p[0]).toFixed(1)+','+y(p[1]).toFixed(1)).join(' '); const hk2 = hatchOf(ka);
      g += `<polygon points="${ptsS}" fill="rgb(${c.join(',')})" fill-opacity=".30" stroke="rgb(${c.join(',')})" stroke-opacity=".6" stroke-dasharray="4 3"/>`;
      if (hk2) g += `<polygon points="${ptsS}" fill="url(#${hk2})" fill-opacity=".35" stroke="none"/>`; });
  }
  // columnas
  ss.forEach((s,k) => { const cx = x(X[k]);
    ints[k].forEach(i => { const c = colorSuelo(i.sucs); const y1 = y(cota[k]-i.prof_desde_m), y2 = y(cota[k]-i.prof_hasta_m);
      const hk = hatchOf(sucsKey(i.sucs)); const ttl = `<title>${pub(s)} · ${fmt(i.prof_desde_m,2)}–${fmt(i.prof_hasta_m,2)} m · ${i.sucs||'—'}${n60Val(i)!=null?' · N60 '+fmt(n60Val(i),0):''}</title>`;
      g += `<rect x="${cx-colW/2}" y="${y1}" width="${colW}" height="${Math.max(1,y2-y1)}" fill="rgb(${c.join(',')})" stroke="${C.fondo}">${ttl}</rect>`;
      if (hk) g += `<rect x="${cx-colW/2}" y="${y1}" width="${colW}" height="${Math.max(1,y2-y1)}" fill="url(#${hk})" fill-opacity=".55" stroke="none" pointer-events="none"/>`;
      if (y2-y1 > 11) g += `<text x="${cx}" y="${(y1+y2)/2+3}" fill="${C.fondo}" font-size="9" font-weight="700" text-anchor="middle" font-family="${FUENTE_SVG}">${i.sucs||''}</text>`;
      const nv = n60Val(i); if (nv != null) g += `<text x="${cx+colW/2+4}" y="${(y1+y2)/2+3}" fill="${n60Origin(i)==='REPORTADO'?C.acento:C.texto}" font-size="9" font-family="${FUENTE_SVG}" style="font-stretch:84%;font-variant-numeric:tabular-nums">${fmt(nv,0)}</text>`; });
    g += `<text x="${cx}" y="${y(cota[k])-8}" fill="${C.claro}" font-size="11" font-weight="700" text-anchor="middle" font-family="${FUENTE_SVG}" style="font-stretch:84%;font-variant-numeric:tabular-nums">${pub(s)}</text><text x="${cx}" y="${H-mb+14}" fill="${C.texto}" font-size="10" text-anchor="middle" font-family="${FUENTE_SVG}" style="font-stretch:84%;font-variant-numeric:tabular-nums">${fmt(X[k],0)} m</text>`; });
  [['h-grava','Grava'],['h-arena','Arena'],['h-limo','Limo'],['h-arcilla','Arcilla']].forEach(([id,lab],q) => { const lx = ml + q*74; g += `<rect x="${lx}" y="${mt-27}" width="18" height="11" fill="${C.texto}"/><rect x="${lx}" y="${mt-27}" width="18" height="11" fill="url(#${id})" fill-opacity=".7"/><text x="${lx+22}" y="${mt-18}" fill="${C.texto}" font-size="10" font-family="${FUENTE_SVG}">${lab}</text>`; });
  g += `<text x="${ml}" y="${H-6}" fill="${C.texto}" font-size="10" font-family="${FUENTE_SVG}">Cotas en m s. n. m. N60 junto a cada estrato: naranja, reportado; gris, estimado. Franjas: correlación interpretativa entre estratos de igual SUCS. Exageración vertical aproximada: ${ex.toFixed(1).replace('.', ',')}×.</text>`;
  g += `<text x="${W-mr}" y="${mt-18}" fill="${C.texto}" font-size="10" text-anchor="end" font-family="${FUENTE_SVG}">Longitud: ${fmt(L,0)} m. Geoarquitec, referencia preliminar.</text>`;
  const svg = $('corte-svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
  $('corte-titulo').textContent = `Corte ${ss.map(pub).join(' – ')}, ${fmt(L,0)} m`;
  $('corte').hidden = false; corteMsg('Corte generado. Puede cambiar los sondeos y generarlo de nuevo.');
}
$('corte-png').addEventListener('click', () => { const svg = $('corte-svg'); const xml = new XMLSerializer().serializeToString(svg); const img = new Image(); const url = URL.createObjectURL(new Blob([xml], { type:'image/svg+xml' }));
  img.onload = () => { const c = document.createElement('canvas'); c.width = 1920; c.height = 760; const g2 = c.getContext('2d'); g2.drawImage(img, 0, 0, 1920, 760); URL.revokeObjectURL(url); const a = document.createElement('a'); a.download = 'corte_geotecnico.png'; a.href = c.toDataURL('image/png'); a.click(); }; img.src = url; });
