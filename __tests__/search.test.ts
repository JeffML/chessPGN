import { ChessPGN, Game, type SearchMove } from '../src/chessPGN'
import { describe, expect, test } from 'vitest'

function searchPerft(chess: ChessPGN | Game, depth: number): number {
  const moves = chess.searchMoves()
  if (depth === 1) {
    return moves.length
  }

  let nodes = 0
  for (const move of moves) {
    chess.makeSearchMove(move)
    nodes += searchPerft(chess, depth - 1)
    chess.undoSearchMove()
  }
  return nodes
}

describe.each([
  ['ChessPGN', () => new ChessPGN()],
  ['Game', () => new Game()],
])('lightweight search API - %s', (_, create) => {
  test('matches opening perft and restores state', () => {
    const chess = create()
    const beforeFen = chess.fen()

    expect(searchPerft(chess, 3)).toBe(8902)
    expect(chess.fen()).toBe(beforeFen)
  })

  test('tracks half-move clock across make and undo', () => {
    const chess = create()
    expect(chess.halfMoves()).toBe(0)

    const knight = chess
      .searchMoves()
      .find((move) => move.from === 'g1' && move.to === 'f3')!
    chess.makeSearchMove(knight)
    expect(chess.halfMoves()).toBe(1)
    expect(chess.undoSearchMove()).toBe(knight)
    expect(chess.halfMoves()).toBe(0)
  })

  test('tracks repetition and rejects stale sibling moves', () => {
    const chess = create()
    const sanMoves = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']
    const played: SearchMove[] = []

    for (const san of sanMoves) {
      const verbose = chess
        .moves({ verbose: true })
        .find((move) => move.san === san)!
      const searchMove = chess
        .searchMoves()
        .find(
          (move) =>
            move.from === verbose.from &&
            move.to === verbose.to &&
            move.promotion === verbose.promotion,
        )!
      chess.makeSearchMove(searchMove)
      played.push(searchMove)
    }

    expect(chess.isThreefoldRepetition()).toBe(true)

    for (let i = played.length - 1; i >= 0; i--) {
      expect(chess.undoSearchMove()).toBe(played[i])
    }
    expect(chess.isThreefoldRepetition()).toBe(false)
  })

  test('rejects stale and forged moves without changing state', () => {
    const chess = create()
    const moves = chess.searchMoves()
    const before = chess.fen()

    chess.makeSearchMove(moves[0])
    expect(() => chess.makeSearchMove(moves[1])).toThrow(/Stale search move/)
    expect(chess.fen()).not.toBe(before)

    expect(chess.undoSearchMove()).toBe(moves[0])
    expect(chess.fen()).toBe(before)
    expect(() => chess.makeSearchMove({} as SearchMove)).toThrow(
      /Invalid search move/,
    )
  })
})
