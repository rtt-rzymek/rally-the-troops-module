// Reads a VASSAL module (.vmod): its maps with their boards, grids, zones and regions, the pieces of its palettes and
// its set-ups. A module is a zip: buildFile.xml, images/ and the .vsav files.
import {readFileSync} from "node:fs"
import sharp from "sharp"
import {contains} from "../map/geometry.ts"
import type {Point} from "../map/svgPath.ts"
import {parsePiece, readVassalSave, type VassalPiece, type VassalSave} from "./save.ts"
import {descendants, parseXml, type XmlNode} from "./xml.ts"
import {openZip, type Zip} from "./zip.ts"

/** A hex grid as VASSAL has it, in pixels of the board's image. */
export interface VassalHexGrid {
  /** The center of VASSAL's own column 0, row 0: usually outside the map, or not the hex printed as the first. */
  x0: number
  y0: number
  /** Between the centers of neighbouring columns, and of the hexes of a column. Odd columns sit dy / 2 lower. */
  dx: number
  dy: number
  /** Pointy-topped hexes, in rows: x and y change places. Hexes of such a grid are not named here. */
  sideways: boolean
  /** VASSAL's HexGridNumbering attributes, when the hexes are numbered. */
  numbering?: Record<string, string>
}

export interface VassalZone {
  name: string
  polygon: Point[]
  /** Its places are named by the board's grid rather than by the zone. */
  usesBoardGrid: boolean
  /** A grid of its own, which names them then. */
  hexGrid?: VassalHexGrid
}

export interface VassalBoard {
  name: string
  /** The path of its image in the module, e.g. "images/map.jpg". */
  image?: string
  width: number
  height: number
  hexGrid?: VassalHexGrid
  /** Named polygons: areas, tracks' boxes, holding boxes. */
  zones: VassalZone[]
  /** Named points: the spaces of a point-to-point map. */
  regions: {name: string, at: Point}[]
}

export interface VassalMap {
  /** The name of its window, as in the pieces of a save. */
  name: string
  /** The margin around the boards: a piece's position includes it. */
  edge: Point
  boards: VassalBoard[]
}

export interface VassalModule {
  name: string
  version: string
  maps: VassalMap[]
  /** The pieces of the palettes and decks. */
  pieces: VassalPiece[]
  /** The names of its set-ups and other saved games. */
  saves: string[]
  readSave(name: string): VassalSave
  /** Any file of the module, e.g. a board's image. */
  zip: Zip
}

const number = (value: string | undefined) => Number(value) || 0

function readHexGrid(node: XmlNode): VassalHexGrid {
  const {x0, y0, dx, dy, sideways} = node.attributes
  const [numbering] = descendants(node, "HexGridNumbering")
  return {
    x0: number(x0), y0: number(y0), dx: number(dx), dy: number(dy), sideways: sideways === "true",
    ...(numbering && {numbering: numbering.attributes}),
  }
}

/** The hex grid that is directly in one of the elements. */
function ownHexGrid(holders: XmlNode[]): VassalHexGrid | undefined {
  const grid = holders.flatMap(it => it.children).find(it => it.name.endsWith(".HexGrid"))
  return grid && readHexGrid(grid)
}

async function readBoard(node: XmlNode, zip: Zip): Promise<VassalBoard> {
  const {name, image, width, height} = node.attributes
  const path = image && zip.names.find(it => it === `images/${image}` || it === image)
  const size = path ? await sharp(zip.read(path), {limitInputPixels: false}).metadata() : undefined
  // The board's own grid is directly on it or on its ZonedGrid; one inside a zone is only that zone's.
  const hexGrid = ownHexGrid([node, ...node.children.filter(it => it.name.endsWith(".ZonedGrid"))])
  return {
    name: name ?? "",
    ...(path && {image: path}),
    width: size?.width ?? number(width),
    height: size?.height ?? number(height),
    ...(hexGrid && {hexGrid}),
    zones: descendants(node, "Zone").map(zone => {
      const own = ownHexGrid([zone])
      return {
        name: zone.attributes.name ?? "",
        polygon: (zone.attributes.path ?? "").split(";").filter(Boolean).map(it => it.split(",").map(Number) as Point),
        usesBoardGrid: zone.attributes.useParentGrid === "true",
        ...(own && {hexGrid: own}),
      }
    }),
    regions: descendants(node, "Region").map(({attributes}) =>
      ({name: attributes.name ?? "", at: [number(attributes.originx), number(attributes.originy)] as Point})),
  }
}

export async function readVassalModule(file: string): Promise<VassalModule> {
  const zip = openZip(readFileSync(file))
  const build = ["buildFile.xml", "buildFile"].find(it => zip.names.includes(it))
  if (!build) throw new Error(`${file}: no buildFile.xml, not a VASSAL module`)
  const root = parseXml(zip.read(build).toString("utf8"))
  const mapNodes = ["Map", "PrivateMap", "PlayerHand", "WidgetMap"].flatMap(it => descendants(root, it))
  const maps: VassalMap[] = []
  for (const node of mapNodes) {
    const boards: VassalBoard[] = []
    for (const board of descendants(node, "Board")) boards.push(await readBoard(board, zip))
    const {mapName, edgeWidth, edgeHeight} = node.attributes
    maps.push({name: mapName ?? "", edge: [number(edgeWidth), number(edgeHeight)], boards})
  }
  return {
    name: root.attributes.name ?? "",
    version: root.attributes.version ?? "",
    maps,
    pieces: ["PieceSlot", "CardSlot"].flatMap(it => descendants(root, it)).map(it => parsePiece(it.text.trim())).filter(it => it !== undefined),
    saves: zip.names.filter(it => /\.vsav$/i.test(it)).sort(),
    readSave(name) {
      return readVassalSave(zip.read(name))
    },
    zip,
  }
}

/** The number or letters VASSAL prints for a column or row: A to Z, then AA, BB, ... */
function label(value: number, type: string | undefined, leading: number): string {
  if (type === "A") {
    const letter = String.fromCharCode(65 + Math.abs(value) % 26).repeat(Math.floor(Math.abs(value) / 26) + 1)
    return value < 0 ? `-${letter}` : letter
  }
  return (value < 0 ? "-" : "") + String(Math.abs(value)).padStart(leading + 1, "0")
}

/**
 * The hex at a point of the board, and its center; undefined without a hex grid, or with a sideways one. `size` is that
 * of what the grid covers, the board unless it is a zone's: grids numbered downwards count from there.
 */
export function hexAt({hexGrid: grid, width, height}: Pick<VassalBoard, "hexGrid" | "width" | "height">, [x, y]: Point): {name?: string, center: Point} | undefined {
  if (!grid || grid.sideways || !grid.dx || !grid.dy) return undefined
  const {x0, y0, dx, dy, numbering} = grid
  const near = Math.round((x - x0) / dx)
  let best = {column: 0, row: 0, center: [0, 0] as Point, distance: Infinity}
  for (const column of [near - 1, near, near + 1]) {
    const shift = column % 2 === 0 ? 0 : dy / 2
    const row = Math.round((y - y0 - shift) / dy)
    const center: Point = [x0 + column * dx, y0 + shift + row * dy]
    const distance = Math.hypot(center[0] - x, center[1] - y)
    if (distance < best.distance) best = {column, row, center, distance}
  }
  if (!numbering) return {center: best.center}
  const {hOff, vOff, hDescend, vDescend, stagger, hType, vType, hLeading, vLeading, first, sep = ""} = numbering
  let {column, row} = best
  const odd = column % 2 !== 0
  // Not a mistake here: VASSAL divides the height by the columns' distance and the width by the rows', and the
  // offsets that module authors enter make up for it.
  if (hDescend === "true") column = Math.floor(width / dy + 0.5) - column
  if (vDescend === "true") row = Math.floor(height / dx + 0.5) - row
  if (stagger === "true" && odd) row += vDescend === "true" ? -1 : 1
  const names = [label(column + number(hOff), hType, number(hLeading)), label(row + number(vOff), vType, number(vLeading))]
  return {name: (first === "V" ? names.reverse() : names).join(sep), center: best.center}
}

/**
 * Where a piece of a save is: the point on the board, and the name of the zone, region or hex there. Only for a map
 * window with a single board laid out; undefined when the piece is on no map.
 */
export function locate(module: VassalModule, save: VassalSave, piece: VassalPiece): {board: string, at: Point, name?: string} | undefined {
  const laidOut = save.boards.filter(it => it.map === piece.map)
  const map = module.maps.find(it => it.name === piece.map && it.boards.some(board => board.name === laidOut[0]?.board))
  const board = map?.boards.find(it => it.name === laidOut[0].board)
  if (!map || !board || laidOut.length !== 1) return undefined
  const at: Point = [piece.x - map.edge[0], piece.y - map.edge[1]]
  return {board: board.name, at, name: placeAt(board, at)}
}

/** The name of the zone, region (the nearest) or hex at a point of the board. */
export function placeAt(board: VassalBoard, at: Point): string | undefined {
  const zone = board.zones.find(it => it.polygon.length > 2 && contains(it.polygon, at))
  if (zone?.hexGrid) {
    const span = (axis: 0 | 1) => {
      const values = zone.polygon.map(it => it[axis])
      return Math.max(...values) - Math.min(...values)
    }
    return hexAt({hexGrid: zone.hexGrid, width: span(0), height: span(1)}, at)?.name ?? zone.name
  }
  if (zone && !zone.usesBoardGrid) return zone.name
  const distance = ([x, y]: Point) => Math.hypot(x - at[0], y - at[1])
  return hexAt(board, at)?.name ?? [...board.regions].sort((a, b) => distance(a.at) - distance(b.at))[0]?.name
}
