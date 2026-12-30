# Yune Radar map overlays

- `borders.json` contains the internal regional mesh derived from `public/data/zones.geojson` with topojson-server and topojson-client. Shared edges between different oblasts are retained.
- `water.json` is a simplified extract of @geo-maps/earth-lakes-10m and @geo-maps/earth-rivers-10m version 0.6.0 by Simone Primarosa, © OpenStreetMap contributors. The derived water database is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [OpenStreetMap copyright](https://www.openstreetmap.org/copyright). Polygons are clipped to the vicinity of the map, filtered for size, and simplified. The former Kakhovka reservoir area is omitted. This historical basemap is for geographical context only.
