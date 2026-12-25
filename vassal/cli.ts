#!/usr/bin/env node
import {existsSync, mkdirSync, writeFileSync} from "node:fs"
import {dirname, relative} from "node:path"
import {parseArgs} from "node:util"
import sharp from "sharp"
import {areasSvg, locate, readVassalModule, type VassalBoard, type VassalModule} from "./index.ts"

const USAGE = `Usage: rtt-vassal <module.vmod>                    what is in it: boards, grids, zones, regions, set-ups
       rtt-vassal <module.vmod> --pieces           the pieces of its palettes, with their images
       rtt-vassal <module.vmod> --save <name>      the pieces of a set-up, and where they are
       rtt-vassal <module.vmod> --areas <board>    a board's zones as resources/map-areas.svg

Options:
      --json            pieces as JSON, with their layers and markers
      --all             with --save: also the pieces that are not in a named place
      --zones <regex>   with --areas: only the zones whose names match (not tracks and boxes)
      --scale <n>       with --areas: the size the map is shown at, relative to its image (default: 1)
      --snap <n>        with --areas: corners closer than this become one, in pixels (default: 0.5% of the image)
      --image <file>    with --areas: write the board's image there too, scaled, e.g. public/images/map.jpg
  -o, --out <file>      with --areas (default: resources/map-areas.svg)
  -f, --force           overwrite files that exist: corrections made in map-areas.svg are lost
  -h, --help

The rest of the module (images/, charts) can be taken out with unzip.`

const options = {
  pieces: {type: "boolean"}, save: {type: "string"}, areas: {type: "string"}, json: {type: "boolean"}, all: {type: "boolean"},
  zones: {type: "string"}, scale: {type: "string"}, snap: {type: "string"}, image: {type: "string"},
  out: {type: "string", short: "o", default: "resources/map-areas.svg"}, force: {type: "boolean", short: "f"}, help: {type: "boolean", short: "h"},
} as const

const names = (list: readonly {name: string}[]) => list.map(it => it.name).join(", ")

function describe(module: VassalModule) {
  console.log(`${module.name} ${module.version}`)
  for (const map of module.maps) {
    console.log(`\n${map.name || "(unnamed map)"}`)
    for (const board of map.boards) {
      console.log(`  board "${board.name}": ${board.image ?? "no image"}, ${board.width} x ${board.height}`)
      for (const [where, grid] of [["", board.hexGrid], ...board.zones.map(it => [` in zone "${it.name}"`, it.hexGrid] as const)] as const) {
        if (!grid) continue
        const {x0, y0, dx, dy, sideways} = grid
        console.log(`    hexes${where}: columns ${dx} apart, rows ${dy}, column 0 row 0 at ${x0}, ${y0}${sideways ? ", sideways (x and y swapped)" : ""}`)
      }
      if (board.zones.length > 0) console.log(`    ${board.zones.length} zones: ${names(board.zones)}`)
      if (board.regions.length > 0) console.log(`    ${board.regions.length} regions: ${names(board.regions)}`)
    }
  }
  console.log(`\n${module.pieces.length} pieces in the palettes`)
  console.log(`${module.saves.length} saved games${module.saves.map(it => `\n  ${it}`).join("")}`)
}

function printPieces(rows: Record<string, unknown>[], columns: string[]) {
  if (values.json) console.log(JSON.stringify(rows, null, 1))
  else for (const row of rows) console.log(columns.map(it => row[it] ?? "-").join("\t"))
}

function save(module: VassalModule, name: string) {
  const file = module.saves.find(it => it === name || it === `${name}.vsav`)
  if (!file) throw new Error(`no saved game "${name}"; there are: ${module.saves.join(", ") || "none"}`)
  const game = module.readSave(file)
  const rows = game.pieces.map(piece => {
    const {name, image, layers, markers, map, x, y} = piece
    const place = locate(module, game, piece)
    return {name, map, place: place?.name, at: place?.at ?? [x, y], shown: shownImages(piece), image, layers, markers}
  }).filter(it => values.all || it.place !== undefined)
  printPieces(rows, ["map", "place", "at", "shown", "name"])
}

/** The images that show, bottom to top: the piece's own, then its layers that are on (the outermost comes first). */
const shownImages = ({image, layers}: {image: string, layers: {images: string[], shown?: number}[]}) =>
  [image, ...layers.map(it => it.shown === undefined ? "" : it.images[it.shown]).reverse()].filter(Boolean).join(", ")

function write(file: string, content: string | Buffer) {
  mkdirSync(dirname(file), {recursive: true})
  writeFileSync(file, content)
  console.log(`Wrote ${file}`)
}

async function areas(module: VassalModule, name: string) {
  const boards = module.maps.flatMap(it => it.boards)
  const board: VassalBoard | undefined = boards.find(it => it.name === name)
  if (!board) throw new Error(`no board "${name}"; there are: ${names(boards)}`)
  const wanted = new RegExp(values.zones ?? "")
  const zones = board.zones.filter(it => it.polygon.length > 2 && wanted.test(it.name))
  if (zones.length === 0) throw new Error(`"${name}" has no such zones`)
  const {out, image} = values
  const existing = [out, image].filter(it => it !== undefined && existsSync(it))
  if (existing.length > 0 && !values.force) throw new Error(`${existing.join(" and ")}: already there, use --force to overwrite`)
  const scale = values.scale ? Number(values.scale) : 1
  const snap = values.snap ? Number(values.snap) : undefined
  if (!(scale > 0) || (snap !== undefined && !(snap >= 0))) throw new Error("--scale and --snap have to be numbers")
  const {width, height} = board
  if (image) {
    if (!board.image) throw new Error(`"${name}" has no image`)
    write(image, await sharp(module.zip.read(board.image), {limitInputPixels: false})
      .resize(Math.round(width * scale), Math.round(height * scale))
      .toFormat(/\.png$/i.test(image) ? "png" : /\.webp$/i.test(image) ? "webp" : "jpeg").toBuffer())
  }
  write(out, areasSvg(zones, {width, height, scale, snap, ...(image && {image: relative(dirname(out), image)})}))
  console.log(`${zones.length} areas`)
}

const {values, positionals} = parse()

function parse() {
  try {
    return parseArgs({allowPositionals: true, options})
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`)
    process.exit(1)
  }
}

if (values.help || positionals.length !== 1) {
  console.log(USAGE)
  process.exit(values.help ? 0 : 1)
}

try {
  const module = await readVassalModule(positionals[0])
  if (values.areas !== undefined) await areas(module, values.areas)
  else if (values.save !== undefined) save(module, values.save)
  else if (values.pieces) {
    printPieces(module.pieces.map(({name, image, layers, markers, prototypes}) =>
      ({name, image, images: layers.flatMap(it => it.images).filter(Boolean).join(", "), layers, markers, prototypes})), ["name", "image", "images"])
  } else describe(module)
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
}
