import {execFileSync} from "node:child_process"
import {mkdtempSync, readFileSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {deflateRawSync} from "node:zlib"
import {DOMParser} from "@xmldom/xmldom"
import sharp from "sharp"
import {beforeAll, describe, expect, it} from "vitest"
import {importAreas} from "../map/index.ts"
import {areasSvg, hexAt, locate, readVassalModule, type VassalModule} from "../vassal/index.ts"
import {decodeSavedGame, parsePiece, splitSequence} from "../vassal/save.ts"
import {parseXml} from "../vassal/xml.ts"

/** Writes a zip, every other file deflated, as openZip reads it (no checksums: it doesn't check them). */
function zip(files: Record<string, string | Buffer>): Buffer {
  const local: Buffer[] = [], central: Buffer[] = []
  let offset = 0
  Object.entries(files).forEach(([name, content], i) => {
    const method = i % 2 === 0 ? 8 : 0
    const data = method ? deflateRawSync(content) : Buffer.from(content)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50)
    head.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(method, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    local.push(head, Buffer.from(name), data)
    central.push(entry, Buffer.from(name))
    offset += head.length + name.length + data.length
  })
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}

const obfuscate = (text: string, key = 0xa7) =>
  "!VCSK" + key.toString(16).padStart(2, "0") + Buffer.from(Array.from(Buffer.from(text), byte => byte ^ key)).toString("hex")

const GUARDS = String.raw`mark;side` + "\t" + String.raw`emb2;Flip;2;;;2;;;2;;;;1;false;0;0;Guards back.png;;true;Flip` + "\\\t" + String.raw`piece;;;Guards.png;1\/Guards`
const stateOf = (flip: number, place: string) => `Red\t${flip}\\\t${place}`

const BUILD = `<?xml version="1.0" encoding="UTF-8"?>
<VASSAL.build.GameModule name="Test &amp; Game" version="1.2">
  <!-- <VASSAL.build.module.Map mapName="not this"/> -->
  <VASSAL.build.module.Map edgeHeight="20" edgeWidth="10" mapName="Main">
    <VASSAL.build.module.map.BoardPicker>
      <VASSAL.build.module.map.boardPicker.Board image="map.png" name="Hexes">
        <VASSAL.build.module.map.boardPicker.board.HexGrid dx="90" dy="100" sideways="false" x0="0" y0="0">
          <VASSAL.build.module.map.boardPicker.board.mapgrid.HexGridNumbering first="H" hDescend="false" hLeading="1" hOff="0" hType="N" sep="" stagger="true" vDescend="false" vLeading="1" vOff="0" vType="N"/>
        </VASSAL.build.module.map.boardPicker.board.HexGrid>
      </VASSAL.build.module.map.boardPicker.Board>
    </VASSAL.build.module.map.BoardPicker>
  </VASSAL.build.module.Map>
  <VASSAL.build.module.Map mapName="Areas">
    <VASSAL.build.module.map.boardPicker.Board image="map.png" name="Areas">
      <VASSAL.build.module.map.boardPicker.board.ZonedGrid>
        <VASSAL.build.module.map.boardPicker.board.mapgrid.Zone name="The Hills" path="0,0;100,2;101,100;0,100" useParentGrid="false"/>
        <VASSAL.build.module.map.boardPicker.board.mapgrid.Zone name="Farm" path="103,0;200,0;200,99;99,98" useParentGrid="false"/>
        <VASSAL.build.module.map.boardPicker.board.mapgrid.Zone name="River &quot;A&quot;" path="1,102;200,101;200,200;0,200" useParentGrid="false"/>
        <VASSAL.build.module.map.boardPicker.board.mapgrid.Zone name="Turn 1" path="300,0;340,0;340,40;300,40" useParentGrid="false"/>
      </VASSAL.build.module.map.boardPicker.board.ZonedGrid>
      <VASSAL.build.module.map.boardPicker.board.RegionGrid>
        <VASSAL.build.module.map.boardPicker.board.Region name="Port" originx="350" originy="250"/>
      </VASSAL.build.module.map.boardPicker.board.RegionGrid>
    </VASSAL.build.module.map.boardPicker.Board>
  </VASSAL.build.module.Map>
  <VASSAL.build.widget.PieceSlot entryName="1/Guards">+/null/${GUARDS}/${stateOf(-1, "null;0;0;5;0")}</VASSAL.build.widget.PieceSlot>
</VASSAL.build.GameModule>`

const SAVE = [
  "begin_save",
  "MainBoardPicker\tHexes\t0\t0",
  "AreasBoardPicker\tAreas\t0\t0",
  "+/1/stack/Main;190;220;2;3",
  // Hex 0202 has its center at 180, 200; the margin around the board is 10 x 20.
  `+/2/${GUARDS}/${stateOf(1, "Main;190;220;5;0")}`,
  `+/3/${GUARDS}/${stateOf(-1, "Areas;150;50;5;0")}`,
  `+/4/${GUARDS}/${stateOf(-1, "null;0;0;5;0")}`,
  "end_save",
].join("\\\x1b")

const dir = mkdtempSync(join(tmpdir(), "vassal-"))
const vmod = join(dir, "test.vmod")
let module: VassalModule

beforeAll(async () => {
  const image = await sharp({create: {width: 400, height: 300, channels: 3, background: "#fff"}}).png().toBuffer()
  writeFileSync(vmod, zip({"buildFile.xml": BUILD, "images/map.png": image, "Set-up.vsav": zip({savedGame: obfuscate(SAVE)})}))
  module = await readVassalModule(vmod)
})

describe("a module", () => {
  it("has its maps, boards, grids, zones and regions", () => {
    expect([module.name, module.version, module.saves]).toEqual(["Test & Game", "1.2", ["Set-up.vsav"]])
    expect(module.maps.map(it => it.name)).toEqual(["Main", "Areas"])
    expect(module.maps[0].edge).toEqual([10, 20])
    expect(module.maps[0].boards[0]).toMatchObject({image: "images/map.png", width: 400, height: 300, hexGrid: {dx: 90, dy: 100}, zones: []})
    expect(module.maps[1].boards[0].zones.map(it => it.name)).toEqual(["The Hills", "Farm", 'River "A"', "Turn 1"])
    expect(module.maps[1].boards[0].regions).toEqual([{name: "Port", at: [350, 250]}])
  })

  it("has its palette's pieces, with both sides", () => {
    expect(module.pieces).toMatchObject([{
      name: "1/Guards", image: "Guards.png", markers: {side: "Red"}, layers: [{name: "Flip", images: ["Guards back.png"]}],
    }])
    expect(module.pieces[0].layers[0].shown).toBeUndefined()
  })
})

describe("a saved game", () => {
  it("says where the pieces are, and which side shows; stacks left out", () => {
    const save = module.readSave("Set-up.vsav")
    expect(save.boards).toEqual([{map: "Main", board: "Hexes", column: 0, row: 0}, {map: "Areas", board: "Areas", column: 0, row: 0}])
    expect(save.pieces.map(it => it.layers[0].shown)).toEqual([0, undefined, undefined])
    expect(save.pieces.map(it => locate(module, save, it))).toEqual([
      {board: "Hexes", at: [180, 200], name: "0202"},
      {board: "Areas", at: [150, 50], name: "Farm"},
      undefined,
    ])
  })

  it("is read whether obfuscated or not", () => {
    expect(decodeSavedGame(Buffer.from(obfuscate("Königsberg\x1b", 0x0f)))).toBe("Königsberg\x1b")
    expect(decodeSavedGame(Buffer.from("plain"))).toBe("plain")
  })
})

it("splits nested sequences: a backslash keeps the delimiter, and is dropped a level at a time", () => {
  expect(splitSequence("a\tb\\\tc\\\\\td", "\t")).toEqual(["a", "b\tc\\\td"])
  expect(splitSequence("'ends with \\';;x", ";")).toEqual(["ends with \\", "", "x"])
  expect(parsePiece("+/1/stack/Main;1;2;3")).toBeUndefined()
  expect(parsePiece("TURN\t1")).toBeUndefined()
})

describe("hex numbers", () => {
  const numbering = {first: "H", hType: "N", vType: "N", hLeading: "1", vLeading: "1", hOff: "0", vOff: "0", sep: "."}
  // Canadian Crucible's grid: rows numbered from the bottom, with the offset its author needed. Hexes as in its saves.
  const board = {width: 5080, height: 3333, hexGrid: {x0: 3, y0: 3, dx: 81.3, dy: 94, sideways: false, numbering: {...numbering, vDescend: "true", vOff: "-6"}}}

  it("count downwards from VASSAL's idea of the last row", () => {
    expect(hexAt(board, [246, 1178])?.name).toBe("03.23")
    expect(hexAt(board, [409, 2870])?.name).toBe("05.05")
    expect(hexAt(board, [1932, 260])?.name).toBe("24.32")
  })

  it("can be letters, rows first, and give the hex's center", () => {
    const grid = {...board.hexGrid, numbering: {...numbering, first: "V", hType: "A", hLeading: "0", vLeading: "0", sep: "-"}}
    expect(hexAt({...board, hexGrid: grid}, [3 + 27 * 81.3 + 20, 3 + 2 * 94 + 47])).toEqual({name: "2-BB", center: [3 + 27 * 81.3, 238]})
  })

  it("are left out for sideways grids", () => {
    expect(hexAt({...board, hexGrid: {...board.hexGrid, sideways: true}}, [0, 0])).toBeUndefined()
  })
})

describe("areas", () => {
  const read = (svg: string) => importAreas(svg, {parser: new DOMParser()})

  it("are snapped, so that importAreas finds the borders", () => {
    const zones = module.maps[1].boards[0].zones.slice(0, 3)
    const {areas, borders} = read(areasSvg(zones, {width: 400, height: 300, snap: 6}))
    expect(areas.map(it => [it.id, it.label])).toEqual([["the-hills", "The Hills"], ["farm", "Farm"], ["river-a", 'River "A"']])
    expect(borders.map(it => `${it.a}|${it.b}`).sort()).toEqual(["farm|river-a", "farm|the-hills", "river-a|the-hills"])
  })

  it("are written by the command, which doesn't overwrite them unless told to", async () => {
    const out = join(dir, "resources/map-areas.svg"), image = join(dir, "public/images/map.jpg")
    const run = (...args: string[]) => execFileSync(process.execPath,
      [new URL("../vassal/cli.ts", import.meta.url).pathname, vmod, "--areas", "Areas", "--zones", "^(?!Turn)", "--scale", "0.5", "-o", out, "--image", image, ...args], {encoding: "utf8", stdio: "pipe"})
    expect(run()).toContain("3 areas")
    expect(readFileSync(out, "utf8")).toContain('<image href="../public/images/map.jpg" width="200" height="150"/>')
    expect(await sharp(image).metadata()).toMatchObject({format: "jpeg", width: 200, height: 150})
    expect(() => run()).toThrow(/already there/)
    expect(run("--force")).toContain("3 areas")
  })
})

it("reads XML, and refuses what is cut off", () => {
  expect(parseXml(`<a.B x='1 &gt; 0' y="&#x41;"><!-- <c> --><d/>t<![CDATA[<&]]></a.B>`)).toMatchObject({attributes: {x: "1 > 0", y: "A"}, text: "t<&", children: [{name: "d"}]})
  expect(() => parseXml("<a><b></b>")).toThrow(/incomplete/)
  expect(() => parseXml("<a></b>")).toThrow()
})
