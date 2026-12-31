import { createRoot } from '@react-three/fiber'
import type { WebGLRenderer } from 'three'

const ignore = () => null

/** An R3F root for tests: builds the real scene graph, with nothing rendered to a screen. */
export async function createTestRoot() {
  const canvas = Object.assign(new EventTarget(), { width: 1, height: 1 })
  const gl = {
    domElement: canvas,
    getPixelRatio: () => 1,
    render: ignore,
    setSize: ignore,
    setPixelRatio: ignore,
    shadowMap: {},
    xr: new EventTarget(),
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- stand-ins with just what R3F calls when it never draws
  const root = createRoot(canvas as unknown as HTMLCanvasElement)
  await root.configure({
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above
    gl: gl as unknown as WebGLRenderer,
    frameloop: 'never',
    size: { width: 1, height: 1, top: 0, left: 0 },
  })
  return root
}
