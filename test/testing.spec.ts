import {mkdtempSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {afterEach, expect, it, vi} from "vitest"
import {frameworkNameClashes, stubFramework} from "../testing/index.ts"

declare function set_add(set: unknown[], item: unknown): void
declare function goto(name: string): void
declare function random(range: number): number
declare function shuffle(list: unknown[]): void
declare function shuffle_bigint(list: unknown[]): void
declare function script(text: string): string

afterEach(() => {
  vi.unstubAllGlobals()
})

it("uses the framework's real, sorted sets", () => {
  stubFramework()
  const set = [1, 3]
  set_add(set, 2)
  expect(set).toEqual([1, 2, 3])
})

it("spies on control flow and honours overrides", () => {
  const myGoto = vi.fn()
  stubFramework({goto: myGoto, random: () => 4})
  goto("next")
  expect(myGoto).toHaveBeenCalledWith("next")
  expect(random(6)).toBe(4)
})

it("refuses to roll dice unless told what they say", () => {
  stubFramework()
  expect(() => random(6)).toThrow(/random/)
})

it("shuffles for real, with the test's random", () => {
  stubFramework({random: () => 0})
  const list = [1, 2, 3], other = [1, 2, 3]
  shuffle(list)
  shuffle_bigint(other)
  expect(list).toEqual([2, 3, 1])
  expect(other).toEqual([2, 3, 1])
  expect(script("log('x')")).toBe("log('x')")
  stubFramework()
  expect(() => shuffle([1, 2])).toThrow(/random/)
  expect(() => shuffle_bigint([1, 2])).toThrow(/random/)
})

it("clears the undo stack before rolling a die", async () => {
  const {rollDie} = await import("../rules/index.ts")
  const clear = vi.fn()
  stubFramework({clear_undo: clear, random: (n: number) => n - 1})
  expect(rollDie()).toBe(6)
  expect(rollDie(10)).toBe(10)
  expect(clear).toHaveBeenCalledTimes(2)
})

it("finds top-level rules names that would replace the framework's", () => {
  const dir = mkdtempSync(join(tmpdir(), "rules-"))
  writeFileSync(join(dir, "a.ts"), "export function resume() {}\nexport let G = {}\nconst fine = 1\n")
  writeFileSync(join(dir, "a.spec.ts"), "function finish() {}\n")
  expect(frameworkNameClashes(dir)).toEqual(["a.ts: resume"])
})

it("the library's own rules helpers clash with nothing in the framework", () => {
  expect(frameworkNameClashes(new URL("../rules/", import.meta.url).pathname)).toEqual([])
})
