import { afterEach, describe, expect, it, vi } from 'vitest'

// Each test loads a fresh store module, because it reads the saved settings when it's created.
async function freshStore(storage: Partial<Storage> | undefined) {
  vi.resetModules()
  if (storage) vi.stubGlobal('localStorage', storage)
  return await import('./store')
}

const result = { time: 90, style: 1200, bonus: 300, total: 1500 }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('saved settings and best score', () => {
  it('starts with defaults when the browser blocks storage entirely', async () => {
    const blocked = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    }
    const { useGame } = await freshStore({ getItem: blocked, setItem: blocked })
    const game = useGame.getState()
    expect(game.camera).toBe('classic')
    expect(game.character).toBe('skier')
    expect(game.timeOfDay).toBe('sunset')
    // choosing and finishing still work, they just aren't remembered
    game.setCamera('chase')
    expect(useGame.getState().camera).toBe('chase')
    game.setTimeOfDay('morning')
    expect(useGame.getState().timeOfDay).toBe('morning')
    game.finish(result)
    expect(useGame.getState().results).toMatchObject({ total: 1500, best: 1500, newBest: true })
  })

  it('falls back to the first option for a stale saved value', async () => {
    const { useGame } = await freshStore({ getItem: (key) => (key === 'powder.camera' ? 'drone' : 'skier-blue'), setItem: () => {} })
    expect(useGame.getState().camera).toBe('classic')
    expect(useGame.getState().character).toBe('skier-blue')
  })

  it('gives players who saved their settings before there was a time of day the sunset, and keeps the rest', async () => {
    const saved = new Map([
      ['powder.camera', 'chase'],
      ['powder.character', 'skier-blue'],
    ])
    const { useGame } = await freshStore({ getItem: (key) => saved.get(key) ?? null, setItem: () => {} })
    expect(useGame.getState()).toMatchObject({ timeOfDay: 'sunset', camera: 'chase', character: 'skier-blue' })
  })

  it.each(['', 'noon', 'Morning', '{"id":"morning"}', 'null'])('falls back to sunset when the saved time of day is %j', async (broken) => {
    const { useGame } = await freshStore({ getItem: (key) => (key === 'powder.timeOfDay' ? broken : null), setItem: () => {} })
    expect(useGame.getState().timeOfDay).toBe('sunset')
  })

  it.each(['morning', 'sunset'] as const)('remembers %s after a reload', async (time) => {
    const saved = new Map([['powder.timeOfDay', time === 'sunset' ? 'morning' : 'sunset']])
    const storage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => {
        saved.set(key, value)
      },
    }
    const before = await freshStore(storage)
    before.useGame.getState().setTimeOfDay(time)
    const after = await freshStore(storage)
    expect(after.useGame.getState().timeOfDay).toBe(time)
  })

  it('ignores a corrupted best score instead of showing NaN', async () => {
    const saves: [string, string][] = []
    const setItem = (key: string, value: string) => {
      saves.push([key, value])
    }
    const { useGame } = await freshStore({ getItem: (key) => (key.startsWith('powder.best') ? 'abc' : null), setItem })
    useGame.getState().finish(result)
    expect(useGame.getState().results).toMatchObject({ best: 1500, newBest: true })
    expect(saves).toEqual([[expect.stringMatching(/^powder\.best\./u), '1500']])
  })

  it('keeps a real best score', async () => {
    const { useGame } = await freshStore({ getItem: (key) => (key.startsWith('powder.best') ? '2000' : null), setItem: () => {} })
    useGame.getState().finish(result)
    expect(useGame.getState().results).toMatchObject({ best: 2000, newBest: false })
  })
})

it.each([
  ['hopping was limited', 'powder.best.1400'],
  ['speed had to be earned', 'powder.best.v2.1400'],
])('does not compare with a best score from before %s', async (_, old) => {
  const { useGame } = await freshStore({ getItem: (key) => (key === old ? '999999' : null), setItem: () => {} })
  useGame.getState().finish(result)
  expect(useGame.getState().results).toMatchObject({ best: 1500, newBest: true })
})

it('keeps the best score of every course, and the one saved before there were others', async () => {
  const saved = new Map([['powder.best.v3.1400', '2000']])
  const setItem = (key: string, value: string) => {
    saved.set(key, value)
  }
  const { useGame } = await freshStore({ getItem: (key) => saved.get(key) ?? null, setItem })
  const { generateCourse, setPlayedCourse } = await import('./course')
  const { courseOf } = await import('./maps')
  setPlayedCourse(courseOf('slalom'))
  useGame.getState().finish(result)
  expect(useGame.getState().results).toMatchObject({ best: 1500, newBest: true })
  setPlayedCourse(generateCourse())
  useGame.getState().finish(result)
  expect(useGame.getState().results).toMatchObject({ best: 2000, newBest: false })
  expect(saved.get('powder.best.v3.1400')).toBe('2000')
  expect(saved.get('powder.best.v3.slalom')).toBe('1500')
})

describe('phase mirror', () => {
  it('zustand follows the phase actor, and refused events change nothing', async () => {
    const { useGame, sendPhase } = await freshStore({ getItem: () => null, setItem: () => {} })
    expect(useGame.getState().phase).toBe('menu')
    sendPhase({ type: 'PAUSE' })
    expect(useGame.getState().phase).toBe('menu')
    sendPhase({ type: 'START' })
    expect(useGame.getState().phase).toBe('playing')
    useGame.getState().finish(result)
    expect(useGame.getState().phase).toBe('finished')
  })
})
