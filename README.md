# Geoportal SPT Geoarquitec

Geoportal profesional para visualización pública de sondeos SPT con datos anonimizados.

## Datos

Archivo principal:

```text
data/spt_puntos.geojson
```

Registros publicados:

```text
245
```

## Privacidad

El dataset público NO contiene:

- Nombre del cliente
- Dueño del predio
- Barrio
- Parroquia
- Nombre específico del lugar perforado

Se conserva únicamente información técnica geotécnica y una zona pública general.

## Publicación en GitHub Pages

1. Subir estos archivos al repositorio.
2. Ir a Settings → Pages.
3. Seleccionar:
   - Source: Deploy from a branch
   - Branch: main
   - Folder: /root
4. Guardar.

## Dominio empresarial sugerido

```text
geoportal.geoarquitec.com
```

Para activarlo, configurar un CNAME en el proveedor DNS:

```text
Host/Name: geoportal
Type: CNAME
Target: wt94ea.github.io
```

Luego colocar el dominio en Settings → Pages → Custom domain.

## Visor 3D: actualizar los datos desde la base maestra

Los datos del visor 3D (`3d/data/sondeos.js`, `3d/data/intervalos.js` y `3d/data/meta.js`) se generan con `tools/exportar_maestra.py`.

1. En Google Sheets, abre la base maestra y descárgala: Archivo → Descargar → Microsoft Excel (.xlsx). Guárdala fuera de esta carpeta: es privada.
2. Abre una terminal en la carpeta del repositorio y ejecuta:

   ```text
   python tools/exportar_maestra.py "C:\ruta\BASE_MAESTRA_SPT_AAAAMMDD.xlsx" --comparar
   ```

   Muestra cuántos sondeos se publicarían y qué cambia frente a lo publicado. No escribe nada.
3. Si el resumen es correcto, repite el comando sin `--comparar`. Resultado esperado: `Escritos: 3d/data/meta.js, 3d/data/sondeos.js, 3d/data/intervalos.js`.
4. Sube los tres archivos al repositorio; GitHub Pages publica el cambio.

Requisitos: Python 3.8 o superior y `pip install openpyxl`.

La q adm de cada sondeo se toma de la pestaña `02_SONDEOS` de la maestra (columnas `qadm_adoptada_kg_cm2`, `df_adoptada_m` y `qadm_origen`): es el valor adoptado o seleccionado por el informe cuando lo declara. Para cambiar lo que se publica de un sondeo, edita esas celdas y vuelve a exportar.

Cuando un informe calcula varias alternativas y no adopta ninguna, la maestra guarda su mediana con `qadm_origen = MEDIANA_ALTERNATIVAS`. El visor 3D **no publica ese número como capacidad admisible**: muestra «Sin valor adoptado». Para volver a mostrar la mediana con su etiqueta, cambia `PUBLICAR_MEDIANA` a `true` en `3d/assets/app.js`.

Privacidad: cada sondeo se publica con un código anónimo estable (`SPT-` más 6 caracteres). El programa se detiene si detecta un nombre de cliente, de proyecto o un identificador interno en la salida, y `.gitignore` excluye los `.xlsx`.

Opcional: `--ebk CARPETA` escribe además los puntos del perímetro urbano de Loja para EBK3D en ArcGIS Pro. Ese archivo es privado y no va al repositorio.

## Capas para la web (`data/web/`)

`tools/capas_web.py` convierte los SHP y GPKG originales en las capas que carga el geoportal. Los originales no se tocan y nunca entran al repositorio.

Qué hace con cada capa de `tools/capas_web.json`: reproyecta a EPSG:4326, simplifica según el zoom máximo de uso, deja solo los campos listados, redondea a 6 decimales y exporta a GeoJSON (a FlatGeobuf si pasa de 5 MB).

1. Instala una sola vez: `pip install geopandas pyogrio shapely pyproj`
2. Guarda los originales en una carpeta fuera del repositorio, con esta forma: `perimetro_loja/perimetro_loja.shp`, `parroquias_loja/parroquias_loja.shp`.
3. En una terminal, dentro de la carpeta del repositorio:

   ```text
   python tools/capas_web.py --originales "C:\ruta\originales" --comprobar
   python tools/capas_web.py --originales "C:\ruta\originales"
   ```

   El primero solo muestra qué se generaría. El segundo escribe `data/web/*.geojson`, `data/web/LEEME.md` (inventario con vértices, tolerancia, tamaño y campos) y `3d/data/perimetro.js` y `3d/data/parroquias.js`.

Resultado esperado: una línea por capa, con `original intacto`, y al final `Escritas 4 capas en data/web`. Si aparece `DETENIDO`, la salida contenía un campo o un valor sensible (dueño, barrio, cédula, identificador interno) y no se escribió nada.

Para añadir una capa, copia un bloque de `tools/capas_web.json`, cambia origen, campos y `zoom_max`, y vuelve a ejecutar.

Capas de contexto del visor 3D (`3d/data/contexto.js`):

| Capa | Origen | Nota |
|---|---|---|
| Contorno de Ecuador | `dpa2023/provincias_dpa2023.gpkg`: la capa `ORGANIZACION_TERRITORIAL_PROVINCIAL` de `PUGS_2023.gdb` exportada a GeoPackage (INEC, DPA 2023) | Unión de las provincias (`"disolver": true`), 150 m de tolerancia |
| Provincia de Chimborazo | la misma | 40 m de tolerancia |
| Parroquia Villa La Unión (Cajabamba), cantón Colta | paquete `ec-atlas` 0.0.7 (INEC 2015, generalizado, licencia MIT) | Límite aproximado, 72 vértices. Se sustituye exportando esa parroquia de la capa parroquial de la DPA 2023 y cambiando `origen` |

## Colores de las superficies interpoladas

- **Visor 3D.** `python tools/colorear_rasters.py` vuelve a pintar `3d/data/rasters/*_rgb.png` con las rampas de `assets/tokens.css`. Los valores (`*_val.png`) no cambian. Ejecútalo después de exportar una interpolación nueva desde ArcGIS Pro o de cambiar una rampa.
- **Geoportal 2D.** Las teselas de `tiles/` conservan los colores originales. El navegador las repinta con las rampas del sistema. Para ver los colores originales, cambia `PALETA_SUPERFICIES` a `'v1'` en `assets/app.js`.

## Sistema visual compartido

`assets/tokens.css` define el color, la tipografía, las medidas y las paletas de mapa del geoportal y de la web. Es una copia idéntica, byte a byte, de `tokens.css` en el repositorio `geoarquitec-web`.

- Guía visual con todos los valores, componentes y paletas: `https://geoarquitec.com/sistema-visual/` (cuando esté publicada).
- Si cambias el archivo en un repositorio, cópialo al otro y sube el número de versión de la primera línea.
- Después de tocar un color, comprueba contraste y daltonismo. No necesita instalar nada:

  ```text
  python tools/validar_paletas.py
  ```

  Resultado esperado: una tabla por bloque y, al final, `RESULTADO: todo pasa.`

Las tipografías (Archivo y Source Serif 4, licencia SIL OFL 1.1) están en `assets/fuentes/` y se sirven desde el propio sitio.

## Probar una página antes de publicar

`tools/probar_sitio.py` abre la página en un navegador real a 390 px y 1440 px y revisa consola, imágenes, teclado, foco, tamaño táctil, contraste y metadatos.

1. Instala una sola vez: `pip install playwright` y después `playwright install chromium`.
2. En una terminal, dentro de la carpeta del repositorio: `python -m http.server 8000`
3. En otra terminal:

   ```text
   python tools/probar_sitio.py http://localhost:8000/ --espera 4000 --menu "#panel-abrir" --capturas capturas/geoportal
   python tools/probar_sitio.py http://localhost:8000/3d/ --espera 9000 --menu "#panel-toggle" --capturas capturas/visor3d
   ```

Resultado esperado: un informe por ancho y, al final, `Fallos: 0`. Los avisos (⚠) no hacen fallar la prueba.

## Nota

El archivo `CNAME_para_activar_dominio.txt` contiene el dominio sugerido. No lo subas como `CNAME` hasta tener configurado el DNS.
