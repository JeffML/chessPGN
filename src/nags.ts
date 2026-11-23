const nagsByGame = new WeakMap<object, Record<string, string[]>>()

export function setNags(game: object, fen: string, nags: string[]): void {
  let gameNags = nagsByGame.get(game)
  if (!gameNags) {
    gameNags = {}
    nagsByGame.set(game, gameNags)
  }
  gameNags[fen] = [...nags]
}

export function getNags(game: object, fen: string): string[] {
  return nagsByGame.get(game)?.[fen] ?? []
}

export function clearNags(game: object): void {
  nagsByGame.delete(game)
}
