// VASSAL's saved games and the text format its pieces are written in, in saves and in the module's palette alike.
import {openZip} from "./zip.ts"

/** The commands of a saved game: "!VCSK", a key byte, then the text with every byte XORed with the key, in hex. */
export function decodeSavedGame(data: Buffer): string {
  const text = data.toString("latin1").trimEnd()
  if (!text.startsWith("!VCSK")) return data.toString("utf8")
  const key = parseInt(text.slice(5, 7), 16)
  return Buffer.from(Array.from(Buffer.from(text.slice(7), "hex"), byte => byte ^ key)).toString("utf8")
}

/** The fields of a VASSAL sequence. A backslash keeps the delimiter after it in the field, so sequences nest. */
export function splitSequence(text: string, delimiter: string): string[] {
  const fields: string[] = []
  let field = ""
  let start = 0
  for (;;) {
    const at = text.indexOf(delimiter, start)
    if (at > start && text[at - 1] === "\\") {
      field += text.slice(start, at - 1) + delimiter
      start = at + 1
      continue
    }
    field += text.slice(start, at < 0 ? undefined : at)
    fields.push(field.length > 1 && field.startsWith("'") && field.endsWith("'") ? field.slice(1, -1) : field)
    if (at < 0) return fields
    field = ""
    start = at + 1
  }
}

/** One of a piece's traits, e.g. type "mark;side" with the state "British": what this package doesn't interpret. */
export interface VassalTrait {
  type: string
  state: string
}

/** A layer of images: a counter's other side, its steps, a status. */
export interface VassalLayer {
  name: string
  images: string[]
  /** Which of them shows, from 0; undefined when the layer is off, or for one always decided by a property. */
  shown?: number
}

export interface VassalPiece {
  name: string
  /** The image under the layers, in the module's images/; "" when only layers have one. */
  image: string
  layers: VassalLayer[]
  /** The values of its Marker traits, e.g. {side: "British"}. */
  markers: Record<string, string>
  /** The prototypes it uses: the traits they add are not read. */
  prototypes: string[]
  traits: VassalTrait[]
  /** Where it is, in a save: the map window, and the pixel in it (see `locate`). */
  map?: string
  x: number
  y: number
}

/** The traits, outermost first: each type and state holds those of the piece inside it as a second field. */
function traitsOf(type: string, state: string): VassalTrait[] {
  const traits: VassalTrait[] = []
  for (let inner: string | undefined = type, innerState: string | undefined = state; inner !== undefined;) {
    const [own, rest]: (string | undefined)[] = splitSequence(inner, "\t")
    const [ownState, restState]: (string | undefined)[] = splitSequence(innerState ?? "", "\t")
    traits.push({type: own!, state: ownState ?? ""})
    inner = rest
    innerState = restState
  }
  return traits
}

/** Reads a piece ("+/<id>/<type>/<state>"); undefined for a stack, a deck or another kind of command. */
export function parsePiece(command: string): VassalPiece | undefined {
  if (!command.startsWith("+/")) return undefined
  const [, , type = "", state = ""] = splitSequence(command, "/")
  const traits = traitsOf(type, state)
  const basic = traits[traits.length - 1]
  const [kind, , , image = "", name = ""] = splitSequence(basic.type, ";")
  if (kind !== "piece") return undefined
  const [map, x, y] = splitSequence(basic.state, ";")
  const piece: VassalPiece = {name, image, layers: [], markers: {}, prototypes: [], traits, x: Number(x) || 0, y: Number(y) || 0}
  if (map && map !== "null") piece.map = map
  for (const trait of traits) {
    const fields = splitSequence(trait.type, ";")
    if (fields[0] === "prototype") piece.prototypes.push(fields[1])
    if (fields[0] === "mark") {
      const values = splitSequence(trait.state, ",")
      splitSequence(fields[1] ?? "", ",").forEach((key, i) => piece.markers[key] = values[i] ?? "")
    }
    if (fields[0] === "emb2") {
      const images = splitSequence(fields[16] ?? "", ",")
      const level = Number(splitSequence(trait.state, ";")[0])
      piece.layers.push({name: fields[19] ?? "", images, ...(level > 0 && level <= images.length && {shown: level - 1})})
    }
  }
  return piece
}

export interface VassalSave {
  /** The boards laid out in each map window, with the column and row each is in. */
  boards: {map: string, board: string, column: number, row: number}[]
  pieces: VassalPiece[]
}

/** Reads a saved game or set-up (.vsav). */
export function readVassalSave(file: Buffer): VassalSave {
  // Commands are nested sequences too: backslashes before the separator belong to it.
  const commands = decodeSavedGame(openZip(file).read("savedGame")).split(/\\*\x1b/)
  const boards = commands.flatMap(command => {
    const [head, ...fields] = command.split("\t")
    if (!head.endsWith("BoardPicker")) return []
    return Array.from({length: Math.floor(fields.length / 3)}, (_, i) =>
      ({map: head.slice(0, -"BoardPicker".length), board: fields[i * 3], column: Number(fields[i * 3 + 1]), row: Number(fields[i * 3 + 2])}))
  })
  return {boards, pieces: commands.map(command => parsePiece(command.replace(/\\+$/, ""))).filter(piece => piece !== undefined)}
}
