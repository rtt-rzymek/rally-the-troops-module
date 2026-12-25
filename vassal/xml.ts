// Reads the XML that VASSAL writes (buildFile.xml), so that the package needs no XML parser: elements, attributes and
// text; no DTDs or namespaces.

export interface XmlNode {
  name: string
  attributes: Record<string, string>
  children: XmlNode[]
  /** The text directly in it. */
  text: string
}

const ENTITIES: Record<string, string> = {lt: "<", gt: ">", quot: '"', apos: "'", amp: "&"}
const decode = (text: string) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, decimal, name) =>
  hex ? String.fromCodePoint(parseInt(hex, 16)) : decimal ? String.fromCodePoint(Number(decimal)) : ENTITIES[name] ?? all)

export function parseXml(xml: string): XmlNode {
  const root: XmlNode = {name: "", attributes: {}, children: [], text: ""}
  const open = [root]
  const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  for (const [, cdata, close, name, attributes, empty, text] of xml.matchAll(TOKEN)) {
    const parent = open[open.length - 1]
    if (cdata !== undefined) parent.text += cdata
    else if (text !== undefined) parent.text += decode(text)
    else if (close !== undefined) {
      if (parent.name !== close) throw new Error(`</${close}> closes <${parent.name}>`)
      open.pop()
    } else if (name !== undefined) {
      const node: XmlNode = {name, attributes: {}, children: [], text: ""}
      for (const [, key, double, single] of attributes.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        node.attributes[key] = decode(double ?? single)
      parent.children.push(node)
      if (!empty) open.push(node)
    }
  }
  if (open.length > 1 || root.children.length !== 1) throw new Error("incomplete XML")
  return root.children[0]
}

/** The elements inside `node`, at any depth, whose name ends with ".<name>" (VASSAL names them by Java class). */
export function descendants(node: XmlNode, name: string): XmlNode[] {
  return node.children.flatMap(child => [...(child.name.endsWith(`.${name}`) ? [child] : []), ...descendants(child, name)])
}
