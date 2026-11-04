import { ChessPGN } from '../src/chessPGN'
import { Game } from '../src/Game'
import { describe, expect, it, test } from 'vitest'

describe('.load() / .fen() should be symmetric', () => {
  const validPositions = [
    'k7/8/8/8/8/8/8/7K w - - 0 1',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
    '1nbqkbn1/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/1NBQKBN1 b - - 1 2',
  ]

  const chess = new ChessPGN()

  validPositions.forEach((fen) => {
    it('fen - symmetry - ' + fen, () => {
      expect(() => chess.load(fen)).not.toThrow()
      expect(chess.fen()).toEqual(fen)
    })
  })
})

test('fen - ep square present only if en passant is legal (legal)', () => {
  const chess = new ChessPGN('4k3/8/8/8/5p2/8/4P3/4K3 w - - 0 1')
  chess.move('e4')
  expect(chess.fen()).toEqual('4k3/8/8/8/4Pp2/8/8/4K3 b - e3 0 1')
})

test('fen - ep square only if en passant is legal (illegal - pinned) - #1)', () => {
  const chess = new ChessPGN('5k2/8/8/8/5p2/8/4P3/4KR2 w - - 0 1')
  chess.move('e4')
  expect(chess.fen()).toEqual('5k2/8/8/8/4Pp2/8/8/4KR2 b - - 0 1')
})

test('fen - ep square only if en passant is legal (illegal - pinned - #2)', () => {
  // black queen pins the ep pawn, making ep illegal (submitted by @ajax333221)
  const chess = new ChessPGN(
    'rnb1kbn1/p1p1pp2/PpPp2qr/5Pp1/8/R1P4p/1PK1P1PP/1NBQ1BNR b - - 0 1',
  )
  chess.move('e5')
  expect(chess.fen()).toEqual(
    'rnb1kbn1/p1p2p2/PpPp2qr/4pPp1/8/R1P4p/1PK1P1PP/1NBQ1BNR w - - 0 2',
  )
})

test('fen - allow EP square to be included by option (pinned)', () => {
  // black queen pins the ep pawn, making ep illegal (submitted by @ajax333221)
  const chess = new ChessPGN(
    'rnb1kbn1/p1p1pp2/PpPp2qr/5Pp1/8/R1P4p/1PK1P1PP/1NBQ1BNR b - - 0 1',
  )
  chess.move('e5')
  expect(chess.fen({ forceEnpassantSquare: true })).toEqual(
    'rnb1kbn1/p1p2p2/PpPp2qr/4pPp1/8/R1P4p/1PK1P1PP/1NBQ1BNR w - e6 0 2',
  )
})

test('fen - allow EP square to be included by option (no capturing pawn)`', () => {
  // GitHub Issue #544
  const chess = new ChessPGN()
  chess.move('h4')

  expect(chess.fen({ forceEnpassantSquare: true })).toEqual(
    'rnbqkbnr/pppppppp/8/8/7P/8/PPPPPPP1/RNBQKBNR b KQkq h3 0 1',
  )
})

describe('load - impossible en passant square (chess.js #591)', () => {
  const impossible = [
    // no black pawn on e5
    '4k3/8/8/3P4/8/8/8/4K3 w - e6 0 1',
    // e6 occupied
    '4k3/8/4n3/3Pp3/8/8/8/4K3 w - e6 0 1',
    // e7 still occupied
    '4k3/4p3/8/3Pp3/8/8/8/4K3 w - e6 0 1',
    // black to move, no white pawn on e4
    '4k3/8/8/8/3p4/8/8/4K3 b - e3 0 1',
  ]

  impossible.forEach((fen) => {
    test('discards ep square and leaves board unchanged - ' + fen, () => {
      const chess = new ChessPGN(fen)
      const before = chess.board()
      expect(chess.fen({ forceEnpassantSquare: true })).toEqual(
        fen.replace(/ [a-h][36] /, ' - '),
      )
      expect(chess.moves({ verbose: true }).some((m) => m.isEnPassant())).toBe(
        false,
      )
      expect(chess.board()).toEqual(before)
    })
  })

  test('moves() does not add a pawn to the board', () => {
    const chess = new ChessPGN('4k3/8/8/3P4/8/8/8/4K3 w - e6 0 1')
    chess.moves()
    expect(chess.get('e5')).toBeUndefined()
    expect(chess.fen()).toEqual('4k3/8/8/3P4/8/8/8/4K3 w - - 0 1')
  })

  test('keeps a valid ep square', () => {
    const chess = new ChessPGN('4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1')
    expect(chess.moves()).toContain('dxe6')
    expect(chess.fen()).toEqual('4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1')
  })

  test('keeps a valid ep square with no capturing pawn (forced)', () => {
    const chess = new ChessPGN('4k3/8/8/4p3/8/8/8/4K3 w - e6 0 1')
    expect(chess.fen({ forceEnpassantSquare: true })).toEqual(
      '4k3/8/8/4p3/8/8/8/4K3 w - e6 0 1',
    )
  })

  test('Game and ChessPGN agree', () => {
    const fen = '4k3/8/8/3P4/8/8/8/4K3 w - e6 0 1'
    const game = new Game()
    game.load(fen)
    const chess = new ChessPGN(fen)
    expect(game.moves()).toEqual(chess.moves())
    expect(game.fen()).toEqual(chess.fen())
  })
})
