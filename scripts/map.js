// Convert Natural Earth land geometry (world-atlas) to a compact dotted SVG pattern.
import { geoPath, geoEquirectangular } from 'd3-geo'
import { feature } from 'topojson-client'
import { readFileSync, writeFileSync } from 'node:fs'
const land = JSON.parse(readFileSync('node_modules/world-atlas/land-110m.json'))
const projection = geoEquirectangular()
  .scale(720 / (2 * Math.PI))
  .translate([360, 169])
const path = geoPath(projection).digits(1)(feature(land, land.objects.land))
writeFileSync(
  'public/land.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 292"><defs><pattern id="dots" width="5.5" height="5.5" patternUnits="userSpaceOnUse"><circle cx="2.75" cy="2.75" r="1.98" fill="#b9cbe2"/></pattern></defs><path fill="url(#dots)" d="${path}"/></svg>`,
)
