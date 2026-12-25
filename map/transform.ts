// SVG transforms without a DOM. The client uses this too, so it imports nothing but types.
import type {Point} from "./svgPath.ts"

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number]
export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

export const multiply = ([a1, b1, c1, d1, e1, f1]: Matrix, [a2, b2, c2, d2, e2, f2]: Matrix): Matrix =>
  [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1]

/** The SVG transform attribute as a matrix: matrix, translate, scale and rotate. */
export function parseTransform(transform: string | null): Matrix {
  let result = IDENTITY
  for (const [, name, args] of (transform ?? "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const n = args.split(/[\s,]+/).filter(Boolean).map(Number)
    let m: Matrix
    if (name === "matrix") m = n as Matrix
    else if (name === "translate") m = [1, 0, 0, 1, n[0], n[1] ?? 0]
    else if (name === "scale") m = [n[0], 0, 0, n[1] ?? n[0], 0, 0]
    else if (name === "rotate") {
      const r = n[0] * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r)
      const [cx = 0, cy = 0] = n.slice(1)
      m = multiply(multiply([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]), [1, 0, 0, 1, -cx, -cy])
    } else throw new Error(`transform ${name} is not supported`)
    result = multiply(result, m)
  }
  return result
}

export const apply = ([a, b, c, d, e, f]: Matrix, [x, y]: Point): Point => [a * x + c * y + e, b * x + d * y + f]
