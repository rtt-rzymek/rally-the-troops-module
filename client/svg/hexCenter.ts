import {apply, multiply, parseTransform} from "../../map/transform.ts"

/**
 * Finds hex centres on a map with `#hexes` holding one `<use id="<hex id>">` per hex of `#hexTemplate`.
 * @param templateCenter the centre of the hex template, in its own coordinates
 */
export function createHexCenterLocator(templateCenter: DOMPoint) {
  const matrixOf = (id: string) => parseTransform(document.getElementById(id)!.getAttribute('transform'))
  return (hexId: string): DOMPoint => {
    const matrix = multiply(multiply(matrixOf('hexes'), matrixOf(hexId)), matrixOf('hexTemplate'))
    return new DOMPoint(...apply(matrix, [templateCenter.x, templateCenter.y]))
  }
}
