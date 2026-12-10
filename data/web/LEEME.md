# Capas para la web

Generado por `tools/capas_web.py` el 2026-12-09 21:44. **No edites estos archivos a mano**: cambia `tools/capas_web.json` y vuelve a generar.

Todas las capas están en EPSG:4326 (WGS 84), con 6 decimales, y solo llevan los campos listados.
Los originales (SHP y GPKG) viven fuera del repositorio y no se modifican.

Para volver a generarlas, desde la carpeta del repositorio:

```text
python tools/capas_web.py --originales "C:\ruta\originales"
```

Con `--comprobar` solo muestra el resultado, sin escribir.

| Capa | Archivo | Origen | Fecha del origen | SRC de origen | Geometría | Entidades | Vértices (antes → después) | Tolerancia | Tamaño |
|---|---|---|---|---|---|---|---|---|---|
| Perímetro urbano de Loja | `perimetro_urbano.geojson` | `originales:perimetro_loja/perimetro_loja.shp` | 2026-06-22 | EPSG:32717 | Polygon | 1 | 3041 → 1046 | 0.6 m (entidad por entidad) | 23 KB |
| Parroquias urbanas de Loja | `parroquias_urbanas.geojson` | `originales:parroquias_loja/parroquias_loja.shp` | 2026-06-22 | EPSG:32717 | Polygon | 6 | 4008 → 3115 | 1.2 m (bordes compartidos) | 71 KB |
| Parroquias del sur del Ecuador | `parroquias_rurales.geojson` | `repo:data/parroquias.js` | 2026-10-26 | EPSG:4326 | MultiPolygon, Polygon | 270 | 59635 → 59597 | 19.1 m (entidad por entidad) | 1269 KB |
| Sondeos SPT (tabla histórica anonimizada) | `sondeos_spt.geojson` | `repo:data/spt_puntos.geojson` | 2026-07-04 | EPSG:4326 | Point | 245 | 245 → 245 | no aplica | 158 KB |
| Contorno de Ecuador | `ecuador_contorno.geojson` | `originales:dpa2023/provincias_dpa2023.gpkg` | 2024-10-11 | EPSG:32717 | MultiPolygon | 1 | 1850448 → 4996 | 150.0 m (entidad por entidad) | 110 KB |
| Provincia de Chimborazo | `provincia_chimborazo.geojson` | `originales:dpa2023/provincias_dpa2023.gpkg` | 2024-10-11 | EPSG:32717 | MultiPolygon | 1 | 53333 → 1290 | 40.0 m (entidad por entidad) | 29 KB |
| Parroquia Villa La Unión (Cajabamba), cantón Colta | `parroquia_colta.geojson` | `originales:ec-atlas/package/ecuador-transverse_mercator-50k.json` | 2023-11-01 | EPSG:4326 | Polygon | 1 | 72 → 72 | no aplica | 2 KB |

## Campos publicados

- **Perímetro urbano de Loja**: `categoria`, `descripcion`, `nombre`. Fuente: PUGS 2023 del cantón Loja, capa LÍMITES_URBANOS (cabecera cantonal). Se usa la copia de trabajo de Geoarquitec (perimetro_loja.shp): la misma superficie, 6060,19 ha, y como máximo 4,3 m de diferencia en un tramo
- **Parroquias urbanas de Loja**: `canton`, `etiqueta`, `id`, `lat`, `lon`, `nivel`, `nombre`, `provincia`. Fuente: PUGS 2023 del cantón Loja, capa PARROQUIAS_URBANAS_CIUDAD_LOJA. Geometría idéntica a la de la geodatabase PUGS_2023.gdb
- **Parroquias del sur del Ecuador**: `canton`, `etiqueta`, `id`, `lat`, `lon`, `nivel`, `nombre`, `provincia`. Fuente: INEC, División Político-Administrativa 2012 (Loja, Zamora Chinchipe, El Oro y Azuay). Se parte de la versión ya simplificada a 25 m porque el shapefile original no está en la carpeta de originales
- **Sondeos SPT (tabla histórica anonimizada)**: `aashto`, `anio_ensayo`, `aptitud_referencial`, `canton`, `capacidad_portante_kg_cm2`, `codigo`, `elevacion_msnm`, `humedad_pct`, `indice_plasticidad_pct`, `limite_liquido_pct`, `limite_plastico_pct`, `n60`, `nivel_freatico`, `profundidad_cimentacion_m`, `profundidad_sondeo_m`, `provincia`, `resistencia_n60`, `sucs`, `tipo_cimentacion`, `tipo_suelo`, `zona_publica`. Fuente: informes de suelos de Geoarquitec, 2022 a 2026. Se parte del GeoJSON ya anonimizado; no se publican «registro_fuente» (identificador interno) ni «privacidad» (valor constante)
- **Contorno de Ecuador**: `nombre`, `tipo`. Fuente: INEC, División Político-Administrativa 2023: capa ORGANIZACION_TERRITORIAL_PROVINCIAL de la geodatabase PUGS_2023.gdb, exportada a GeoPackage. Unión de las 24 provincias, las islas y la zona no delimitada; se omiten los islotes de menos de 2 km²
- **Provincia de Chimborazo**: `codigo`, `lat`, `lon`, `nombre`, `tipo`. Fuente: INEC, División Político-Administrativa 2023: capa ORGANIZACION_TERRITORIAL_PROVINCIAL de la geodatabase PUGS_2023.gdb, exportada a GeoPackage
- **Parroquia Villa La Unión (Cajabamba), cantón Colta**: `canton`, `id`, `lat`, `lon`, `nivel`, `nombre`, `provincia`. Fuente: INEC, límites cartográficos 2015, en la versión generalizada del paquete ec-atlas 0.0.7 (licencia MIT). Límite aproximado: 72 vértices. Conviene sustituirlo por la capa parroquial de la DPA 2023

## Cómo se decide la simplificación

La tolerancia es medio píxel en el zoom máximo en que se usa la capa (`zoom_max`).
A la latitud de Loja, un píxel mide 2,4 m en zoom 16, 9,5 m en zoom 14 y 38 m en zoom 12.
Los polígonos que comparten bordes (parroquias) se simplifican juntos para que no queden huecos.
