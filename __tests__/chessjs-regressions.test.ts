import { ChessPGN } from '../src/chessPGN'
import { describe, expect, it } from 'vitest'

const pgnAnnotationTest = process.env.CHESS_IMPL === 'chessjs' ? it.fails : it

describe('chess.js PR #602 and #603 regressions', () => {
  pgnAnnotationTest('pgn() preserves suffix annotations and NAGs', () => {
    const chess = new ChessPGN()
    chess.loadPgn('1. e4!? $1 e5 $14 2. Nf3!! $6 *')

    expect(chess.pgn()).toContain('1. e4!? $1 e5 $14 2. Nf3!! $6 *')
  })

  it('getComments() removes comments belonging to undone positions', () => {
    const chess = new ChessPGN()
    chess.move('e4')
    chess.setComment('undone move')

    chess.undo()

    expect(chess.getComments()).toEqual([])
  })
})
