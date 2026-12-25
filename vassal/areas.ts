// VASSAL's zones to an areas SVG, as `importAreas` (/map) reads it: zones are clicked in by hand, so the corners
// neighbours share are near each other but not the same.
import {distanceToSegment} from "../map/geometry.ts"
import type {Point} from "../map/svgPath.ts"
import type {VassalZone} from "./module.ts"

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Moves corners closer than `snap` onto each other, and puts a corner that lies on a neighbour's side into it. */
export function snapPolygons(polygons: readonly (readonly Point[])[], snap: number): Point[][] {
  const clusters: Point[][] = []
  for (const point of polygons.flat()) {
    const near = clusters.filter(it => it.some(other => distance(point, other) < snap))
    for (const it of near) clusters.splice(clusters.indexOf(it), 1)
    clusters.push([point, ...near.flat()])
  }
  const corners = clusters.map((it): Point => [0, 1].map(axis => it.reduce((sum, p) => sum + p[axis], 0) / it.length) as Point)
  const cornerOf = new Map(clusters.flatMap((it, i) => it.map(p => [String(p), corners[i]] as const)))
  return polygons.map(points => {
    const moved = points.map(p => cornerOf.get(String(p))!).filter((p, i, all) => p !== all[(i || all.length) - 1])
    return moved.flatMap((a, i) => {
      const b = moved[(i + 1) % moved.length]
      const between = corners.filter(p => !moved.includes(p) && distanceToSegment(p, a, b) < snap)
      return [a, ...between.sort((p, q) => distance(a, p) - distance(a, q))]
    })
  })
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")

export interface AreasSvgOptions {
  /** Of the board's image, in its own pixels. */
  width: number
  height: number
  /** The size the map is shown at, relative to the image. Default: 1. */
  scale?: number
  /** Corners closer than this, in the image's pixels, become one. Default: 0.5% of the image's longer side. */
  snap?: number
  /** The link to the image, to see the areas over it. */
  image?: string
}

/** The zones as one closed path each, in a layer "areas" of Inkscape's: ids made of their names, names as labels. */
export function areasSvg(zones: readonly Pick<VassalZone, "name" | "polygon">[], options: AreasSvgOptions): string {
  const {scale = 1, snap = Math.max(options.width, options.height) * 0.005, image} = options
  const n = (value: number) => String(Math.round(value * scale * 10) / 10)
  const used = new Set<string>()
  const idOf = (name: string) => {
    const base = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "area"
    let id = base
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`
    used.add(id)
    return id
  }
  const paths = snapPolygons(zones.map(it => it.polygon), snap).map((points, i) =>
    `    <path id="${escape(idOf(zones[i].name))}" inkscape:label="${escape(zones[i].name)}" d="M ${points.map(([x, y]) => `${n(x)},${n(y)}`).join(" L ")} Z"/>`)
  const size = `width="${Math.round(options.width * scale)}" height="${Math.round(options.height * scale)}"`
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     ${size} viewBox="0 0 ${Math.round(options.width * scale)} ${Math.round(options.height * scale)}">
${image ? `  <image href="${escape(image)}" ${size}/>\n` : ""}  <g id="areas" inkscape:label="areas" inkscape:groupmode="layer" fill="none" stroke="#000">
${paths.join("\n")}
  </g>
</svg>
`
}
