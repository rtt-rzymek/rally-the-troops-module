import {existsSync, readFileSync} from "node:fs"
import {join} from "node:path"
import {expect, it} from "vitest"

// The server's checkout: $RTT_DIR, or the one next to this repository. Without either there is nothing to compare.
const server = process.env.RTT_DIR ?? new URL("../../server", import.meta.url).pathname

it.skipIf(!process.env.RTT_DIR && !existsSync(server))("framework.js is the same as the server's", () => {
  const ours = readFileSync(new URL("../plugins/framework.js", import.meta.url), "utf8")
  expect(ours).toBe(readFileSync(join(server, "public/common/framework.js"), "utf8"))
})
