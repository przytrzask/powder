import { useEffect } from 'react'

/** Frees these geometries or textures on the graphics card once they are replaced or no longer drawn: R3F only frees what it made itself. */
export function useDispose(made: readonly { dispose: () => void }[]) {
  useEffect(
    () => () => {
      for (const thing of made) thing.dispose()
    },
    [made],
  )
}
