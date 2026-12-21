/**
 * @license BSD 2-Clause License
 * Copyright (c) 2025, Jeff Hlywa (jhlywa@gmail.com)
 * Refactored by Jeff Lowery (jlowery2663@gmail.com)
 * See the LICENSE file for the full text, including disclaimer.
 */

import type { IChessGame } from './IChessGame'
import { Game } from './Game'
import { Move } from './Move'
import { createPrettyMove } from './moveUtils'
import { parse } from './pgn'
import { clearNags, setNags } from './nags'
import {
  QUEEN,
  KING,
  Color,
  PieceSymbol,
  Square,
  Piece,
  InternalMove,
  SearchMove,
  BITS,
  rank,
  file,
  algebraic,
  Ox88,
  History,
  Suffix,
} from './types'

// Re-export types and constants from types.ts for backward compatibility
export {
  WHITE,
  BLACK,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  Color,
  PieceSymbol,
  Square,
  Piece,
  InternalMove,
  SearchMove,
  FLAGS,
  BITS,
} from './types'
export { Move } from './Move'
export { xoroshiro128 } from './types'
export type { IChessGame } from './IChessGame'
export { Game } from './Game'

// Re-export Cursor functionality for multi-game PGN parsing
export { indexPgnGames, CursorImpl } from './Cursor'
export type { Cursor, CursorOptions } from './Cursor'

// Opening annotation (requires optional peer dep @chess-openings/eco.json)
export { annotateOpenings } from './openings'
export type { AnnotateOpeningsOptions } from './types'

export const DEFAULT_POSITION =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

const EMPTY = -1

// prettier-ignore
export const SQUARES: Square[] = [
  'a8', 'b8', 'c8', 'd8', 'e8', 'f8', 'g8', 'h8',
  'a7', 'b7', 'c7', 'd7', 'e7', 'f7', 'g7', 'h7',
  'a6', 'b6', 'c6', 'd6', 'e6', 'f6', 'g6', 'h6',
  'a5', 'b5', 'c5', 'd5', 'e5', 'f5', 'g5', 'h5',
  'a4', 'b4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4',
  'a3', 'b3', 'c3', 'd3', 'e3', 'f3', 'g3', 'h3',
  'a2', 'b2', 'c2', 'd2', 'e2', 'f2', 'g2', 'h2',
  'a1', 'b1', 'c1', 'd1', 'e1', 'f1', 'g1', 'h1'
]

/* eslint-disable @typescript-eslint/naming-convention */

// these are required, according to spec
export const SEVEN_TAG_ROSTER: Record<string, string> = {
  Event: '?',
  Site: '?',
  Date: '????.??.??',
  Round: '?',
  White: '?',
  Black: '?',
  Result: '*',
}

/**
 * These nulls are placeholders to fix the order of tags (as they appear in PGN spec); null values will be
 * eliminated in getHeaders()
 */
const SUPPLEMENTAL_TAGS: Record<string, string | null> = {
  WhiteTitle: null,
  BlackTitle: null,
  WhiteElo: null,
  BlackElo: null,
  WhiteUSCF: null,
  BlackUSCF: null,
  WhiteNA: null,
  BlackNA: null,
  WhiteType: null,
  BlackType: null,
  EventDate: null,
  EventSponsor: null,
  Section: null,
  Stage: null,
  Board: null,
  Opening: null,
  Variation: null,
  SubVariation: null,
  ECO: null,
  NIC: null,
  Time: null,
  UTCTime: null,
  UTCDate: null,
  TimeControl: null,
  SetUp: null,
  FEN: null,
  Termination: null,
  Annotator: null,
  Mode: null,
  PlyCount: null,
}

const HEADER_TEMPLATE = {
  ...SEVEN_TAG_ROSTER,
  ...SUPPLEMENTAL_TAGS,
}
/* eslint-enable @typescript-eslint/naming-convention */

/*
 * NOTES ABOUT 0x88 MOVE GENERATION ALGORITHM
 * ----------------------------------------------------------------------------
 * From https://github.com/jhlywa/chess.js/issues/230
 *
 * A lot of people are confused when they first see the internal representation
 * of chess.js. It uses the 0x88 Move Generation Algorithm which internally
 * stores the board as an 8x16 array. This is purely for efficiency but has a
 * couple of interesting benefits:
 *
 * 1. 0x88 offers a very inexpensive "off the board" check. Bitwise AND (&) any
 *    square with 0x88, if the result is non-zero then the square is off the
 *    board. For example, assuming a knight square A8 (0 in 0x88 notation),
 *    there are 8 possible directions in which the knight can move. These
 *    directions are relative to the 8x16 board and are stored in the
 *    PIECE_OFFSETS map. One possible move is A8 - 18 (up one square, and two
 *    squares to the left - which is off the board). 0 - 18 = -18 & 0x88 = 0x88
 *    (because of two-complement representation of -18). The non-zero result
 *    means the square is off the board and the move is illegal. Take the
 *    opposite move (from A8 to C7), 0 + 18 = 18 & 0x88 = 0. A result of zero
 *    means the square is on the board.
 *
 * 2. The relative distance (or difference) between two squares on a 8x16 board
 *    is unique and can be used to inexpensively determine if a piece on a
 *    square can attack any other arbitrary square. For example, let's see if a
 *    pawn on E7 can attack E2. The difference between E7 (20) - E2 (100) is
 *    -80. We add 119 to make the ATTACKS array index non-negative (because the
 *    worst case difference is A8 - H1 = -119). The ATTACKS array contains a
 *    bitmask of pieces that can attack from that distance and direction.
 *    ATTACKS[-80 + 119=39] gives us 24 or 0b11000 in binary. Look at the
 *    PIECE_MASKS map to determine the mask for a given piece type. In our pawn
 *    example, we would check to see if 24 & 0x1 is non-zero, which it is
 *    not. So, naturally, a pawn on E7 can't attack a piece on E2. However, a
 *    rook can since 24 & 0x8 is non-zero. The only thing left to check is that
 *    there are no blocking pieces between E7 and E2. That's where the RAYS
 *    array comes in. It provides an offset (in this case 16) to add to E7 (20)
 *    to check for blocking pieces. E7 (20) + 16 = E6 (36) + 16 = E5 (52) etc.
 */

const SYMBOLS = 'pnbrqkPNBRQK'

const SIDES = {
  [KING]: BITS.KSIDE_CASTLE,
  [QUEEN]: BITS.QSIDE_CASTLE,
}

const SAN_NULLMOVE = '--'

function isDigit(c: string): boolean {
  return '0123456789'.indexOf(c) !== -1
}

export function validateFen(fen: string): { ok: boolean; error?: string } {
  // 1st criterion: 6 space-seperated fields?
  const tokens = fen.split(/\s+/)
  if (tokens.length !== 6) {
    return {
      ok: false,
      error: 'Invalid FEN: must contain six space-delimited fields',
    }
  }

  // 2nd criterion: move number field is a integer value > 0?
  const moveNumber = parseInt(tokens[5], 10)
  if (isNaN(moveNumber) || moveNumber <= 0) {
    return {
      ok: false,
      error: 'Invalid FEN: move number must be a positive integer',
    }
  }

  // 3rd criterion: half move counter is an integer >= 0?
  const halfMoves = parseInt(tokens[4], 10)
  if (isNaN(halfMoves) || halfMoves < 0) {
    return {
      ok: false,
      error:
        'Invalid FEN: half move counter number must be a non-negative integer',
    }
  }

  // 4th criterion: 4th field is a valid e.p.-string?
  if (!/^(-|[abcdefgh][36])$/.test(tokens[3])) {
    return { ok: false, error: 'Invalid FEN: en-passant square is invalid' }
  }

  // 5th criterion: 3th field is a valid castle-string?
  if (/[^kKqQ-]/.test(tokens[2])) {
    return { ok: false, error: 'Invalid FEN: castling availability is invalid' }
  }

  // 6th criterion: 2nd field is "w" (white) or "b" (black)?
  if (!/^(w|b)$/.test(tokens[1])) {
    return { ok: false, error: 'Invalid FEN: side-to-move is invalid' }
  }

  // 7th criterion: 1st field contains 8 rows?
  const rows = tokens[0].split('/')
  if (rows.length !== 8) {
    return {
      ok: false,
      error: "Invalid FEN: piece data does not contain 8 '/'-delimited rows",
    }
  }

  // 8th criterion: every row is valid?
  for (let i = 0; i < rows.length; i++) {
    // check for right sum of fields AND not two numbers in succession
    let sumFields = 0
    let previousWasNumber = false

    for (let k = 0; k < rows[i].length; k++) {
      if (isDigit(rows[i][k])) {
        if (previousWasNumber) {
          return {
            ok: false,
            error: 'Invalid FEN: piece data is invalid (consecutive number)',
          }
        }
        sumFields += parseInt(rows[i][k], 10)
        previousWasNumber = true
      } else {
        if (!/^[prnbqkPRNBQK]$/.test(rows[i][k])) {
          return {
            ok: false,
            error: 'Invalid FEN: piece data is invalid (invalid piece)',
          }
        }
        sumFields += 1
        previousWasNumber = false
      }
    }
    if (sumFields !== 8) {
      return {
        ok: false,
        error: 'Invalid FEN: piece data is invalid (too many squares in rank)',
      }
    }
  }

  // 9th criterion: is en-passant square legal?
  if (
    (tokens[3][1] == '3' && tokens[1] == 'w') ||
    (tokens[3][1] == '6' && tokens[1] == 'b')
  ) {
    return { ok: false, error: 'Invalid FEN: illegal en-passant square' }
  }

  // 10th criterion: does chess position contain exact two kings?
  const kings = [
    { color: 'white', regex: /K/g },
    { color: 'black', regex: /k/g },
  ]

  for (const { color, regex } of kings) {
    if (!regex.test(tokens[0])) {
      return { ok: false, error: `Invalid FEN: missing ${color} king` }
    }

    if ((tokens[0].match(regex) || []).length > 1) {
      return { ok: false, error: `Invalid FEN: too many ${color} kings` }
    }
  }

  // 11th criterion: are any pawns on the first or eighth rows?
  if (
    Array.from(rows[0] + rows[7]).some((char) => char.toUpperCase() === 'P')
  ) {
    return {
      ok: false,
      error: 'Invalid FEN: some pawns are on the edge rows',
    }
  }

  /*
   * 12th criterion: is the side to move already delivering check?
   * The side to move should not be attacking the opponent's king —
   * that means the opponent's last move left their king in check,
   * and it should be the opponent's turn to respond.
   */
  try {
    const tempGame = new Game()
    tempGame.load(fen, { skipValidation: true })
    const them = tokens[1] === 'w' ? 'b' : 'w'
    if (tempGame._isKingAttacked(them as Color)) {
      return {
        ok: false,
        error: 'Invalid FEN: side to move is already delivering check',
      }
    }
  } catch {
    // If loading fails, don't override — structural checks already ran
  }

  return { ok: true }
}

export class ChessPGN implements IChessGame {
  private _game!: Game
  // Per-position metadata now lives on Game instances

  constructor(fen = DEFAULT_POSITION, { skipValidation = false } = {}) {
    this._game = new Game()
    this.load(fen, { skipValidation })
  }

  private get _board() {
    return this._game._board
  }

  private get _turn() {
    return this._game._turn
  }

  private set _turn(value: Color) {
    this._game._turn = value
  }

  private get _kings() {
    return this._game._kings
  }

  private set _kings(value: Record<Color, number>) {
    this._game._kings = value
  }

  private get _halfMoves() {
    return this._game._halfMoves
  }

  private set _halfMoves(value: number) {
    this._game._halfMoves = value
  }

  private get _hash() {
    return this._game._hash
  }

  private set _hash(value: bigint) {
    this._game._hash = value
  }

  private get _positionCount() {
    return this._game._positionCount
  }

  private set _positionCount(value: Map<bigint, number>) {
    this._game._positionCount = value
  }

  private get _epSquare() {
    return this._game._epSquare
  }

  private set _epSquare(value: number) {
    this._game._epSquare = value
  }

  private get _castling() {
    return this._game._castling
  }

  private set _castling(value: Record<Color, number>) {
    this._game._castling = value
  }

  private get _history() {
    return this._game._history
  }

  private set _history(value: History[]) {
    this._game._history = value
  }

  private get _fenEpSquare() {
    return this._game._fenEpSquare
  }

  private set _fenEpSquare(value: number) {
    this._game._fenEpSquare = value
  }

  private get _moveNumber() {
    return this._game._moveNumber
  }

  private set _moveNumber(value: number) {
    this._game._moveNumber = value
  }

  clear({ preserveHeaders = false } = {}) {
    /*
     * Delegate clearing the board to Game.clear() to keep
     * ChessPGN as a thin wrapper over Game internals.
     */
    this._game.clear(preserveHeaders)

    // Game.clear already clears per-position metadata when appropriate
  }

  load(fen: string, { skipValidation = false, preserveHeaders = false } = {}) {
    // Game.load() will auto-fill missing FEN tokens, so we need to expand first
    const tokens = fen.split(/\s+/)
    if (tokens.length >= 2 && tokens.length < 6) {
      const adjustments = ['-', '-', '0', '1']
      fen = tokens.concat(adjustments.slice(-(6 - tokens.length))).join(' ')
    }

    if (!skipValidation) {
      const { ok, error } = validateFen(fen)
      if (!ok) {
        throw new Error(error)
      }
    }

    this._game.load(fen, { skipValidation: true })

    if (!preserveHeaders) {
      this._game._header = { ...HEADER_TEMPLATE }
    }

    this._updateSetup(fen)
    this._incPositionCount()
    /**
     * Clear comments and suffixes when loading a new position so that
     * metadata from a previously used Game/ChessPGN instance isn't retained.
     */
    this._game._comments = {}
    this._game._suffixes = {}
    clearNags(this._game)
  }

  fen({
    forceEnpassantSquare = false,
  }: { forceEnpassantSquare?: boolean } = {}) {
    return this._game.fen({ forceEnpassantSquare })
  }

  private _pieceKey(i: number) {
    return this._game._pieceKey(i)
  }

  private _epKey() {
    return this._game._epKey()
  }

  private _castlingKey() {
    return this._game._castlingKey()
  }

  private _computeHash() {
    return this._game._computeHash()
  }

  /*
   * Called when the initial board setup is changed with put() or remove().
   * modifies the SetUp and FEN properties of the header object. If the FEN
   * is equal to the default position, the SetUp and FEN are deleted the setup
   * is only updated if history.length is zero, ie moves haven't been made.
   */
  private _updateSetup(fen: string) {
    if (this._history.length > 0) return

    if (fen !== DEFAULT_POSITION) {
      this._game._header['SetUp'] = '1'
      this._game._header['FEN'] = fen
    } else {
      this._game._header['SetUp'] = null
      this._game._header['FEN'] = null
    }
  }

  reset(preserveHeaders?: boolean) {
    this.load(DEFAULT_POSITION, { preserveHeaders })
  }

  get(square: Square): Piece | undefined {
    return this._game.get(square)
  }

  findPiece(piece: Piece): Square[] {
    return this._game.findPiece(piece)
  }

  put(
    { type, color }: { type: PieceSymbol; color: Color },
    square: Square,
  ): boolean {
    if (this._put({ type, color }, square)) {
      this._updateCastlingRights()
      this._updateEnPassantSquare()
      this._updateSetup(this.fen())
      this._game._invalidateSearch()
      return true
    }
    return false
  }

  private _set(sq: number, piece: Piece) {
    this._game._set(sq, piece)
  }

  private _put(
    { type, color }: { type: PieceSymbol; color: Color },
    square: Square,
  ): boolean {
    // check for piece
    if (SYMBOLS.indexOf(type.toLowerCase()) === -1) {
      return false
    }

    // check for valid square
    if (!(square in Ox88)) {
      return false
    }

    const sq = Ox88[square]

    // don't let the user place more than one king
    if (
      type == KING &&
      !(this._kings[color] == EMPTY || this._kings[color] == sq)
    ) {
      return false
    }

    const currentPieceOnSquare = this._board[sq]

    // if one of the kings will be replaced by the piece from args, set the `_kings` respective entry to `EMPTY`
    if (currentPieceOnSquare && currentPieceOnSquare.type === KING) {
      this._kings[currentPieceOnSquare.color] = EMPTY
    }

    this._set(sq, { type: type as PieceSymbol, color: color as Color })

    if (type === KING) {
      this._kings[color] = sq
    }

    return true
  }

  private _clear(sq: number) {
    this._game._clear(sq)
  }

  remove(square: Square): Piece | undefined {
    const piece = this.get(square)
    this._clear(Ox88[square])
    if (piece && piece.type === KING) {
      this._kings[piece.color] = EMPTY
    }

    this._updateCastlingRights()
    this._updateEnPassantSquare()
    this._updateSetup(this.fen())
    this._game._invalidateSearch()

    return piece
  }

  private _updateCastlingRights() {
    this._game._updateCastlingRights()
  }

  private _updateEnPassantSquare() {
    this._game._updateEnPassantSquare()
  }

  private _attacked(color: Color, square: number): boolean
  private _attacked(color: Color, square: number, verbose: false): boolean
  private _attacked(color: Color, square: number, verbose: true): Square[]
  private _attacked(
    color: Color,
    square: number,
    verbose?: boolean,
  ): boolean | Square[] {
    return this._game._attacked(color, square, verbose as true)
  }

  attackers(
    square: Square,
    attackedBy?: Color,
    options?: { xray?: boolean },
  ): Square[] {
    return this._game.attackers(square, attackedBy, options)
  }

  private _isKingAttacked(color: Color): boolean {
    return this._game._isKingAttacked(color)
  }

  hash(): string {
    return this._hash.toString(16)
  }

  isAttacked(
    square: Square,
    attackedBy: Color,
    options?: { xray?: boolean },
  ): boolean {
    return this._game.isAttacked(square, attackedBy, options)
  }

  isCheck(): boolean {
    return this._game.isCheck()
  }

  inCheck(): boolean {
    return this._game.inCheck()
  }

  isCheckmate(): boolean {
    return this._game.isCheckmate(this._moves())
  }

  isStalemate(): boolean {
    return this._game.isStalemate(this._moves())
  }

  isInsufficientMaterial(): boolean {
    return this._game.isInsufficientMaterial()
  }

  isThreefoldRepetition(): boolean {
    return this._game.isThreefoldRepetition()
  }

  isDrawByFiftyMoves(): boolean {
    return this._game.isDrawByFiftyMoves()
  }

  /**
   * Return the half-move clock since the last pawn move or capture.
   */
  halfMoves(): number {
    return this._game.halfMoves()
  }

  isDraw(): boolean {
    return this._game.isDraw(this._moves())
  }

  isGameOver(): boolean {
    return this._game.isGameOver(this._moves())
  }

  isPromotion({ from, to }: { from: Square; to: Square }): boolean {
    return this._moves({ square: from, piece: 'p' }).some(
      (move) => move.to === Ox88[to] && move.promotion,
    )
  }

  private _createMove(internal: InternalMove) {
    // Delegate pretty move construction to moveUtils to keep this class thin
    return createPrettyMove(this._game, internal)
  }

  moves(): string[]
  moves({ square }: { square: Square }): string[]
  moves({ piece }: { piece: PieceSymbol }): string[]

  moves({ square, piece }: { square: Square; piece: PieceSymbol }): string[]

  moves({ verbose, square }: { verbose: true; square?: Square }): Move[]
  moves({ verbose, square }: { verbose: false; square?: Square }): string[]
  moves({
    verbose,
    square,
  }: {
    verbose?: boolean
    square?: Square
  }): string[] | Move[]

  moves({ verbose, piece }: { verbose: true; piece?: PieceSymbol }): Move[]
  moves({ verbose, piece }: { verbose: false; piece?: PieceSymbol }): string[]
  moves({
    verbose,
    piece,
  }: {
    verbose?: boolean
    piece?: PieceSymbol
  }): string[] | Move[]

  moves({
    verbose,
    square,
    piece,
  }: {
    verbose: true
    square?: Square
    piece?: PieceSymbol
  }): Move[]
  moves({
    verbose,
    square,
    piece,
  }: {
    verbose: false
    square?: Square
    piece?: PieceSymbol
  }): string[]
  moves({
    verbose,
    square,
    piece,
  }: {
    verbose?: boolean
    square?: Square
    piece?: PieceSymbol
  }): string[] | Move[]

  moves({ square, piece }: { square?: Square; piece?: PieceSymbol }): Move[]

  moves({
    verbose = false,
    square = undefined,
    piece = undefined,
  }: { verbose?: boolean; square?: Square; piece?: PieceSymbol } = {}) {
    const moves = this._moves({ square, piece })

    if (verbose) {
      return moves.map((move) => this._createMove(move))
    } else {
      return moves.map((move) => this._moveToSan(move, moves))
    }
  }

  private _moves({
    legal = true,
    piece = undefined,
    square = undefined,
  }: {
    legal?: boolean
    piece?: PieceSymbol
    square?: Square
  } = {}): InternalMove[] {
    // Get pseudo-legal moves from Game
    const moves = this._game._moves({ legal: false, piece, square })

    // If legal filtering not required, return pseudo-legal moves
    if (!legal || this._kings[this._turn] === -1) {
      return moves
    }

    // Filter out illegal moves
    const legalMoves = []
    const us = this._turn

    for (let i = 0, len = moves.length; i < len; i++) {
      this._makeMove(moves[i])
      if (!this._isKingAttacked(us)) {
        legalMoves.push(moves[i])
      }
      this._undoMove()
    }

    return legalMoves
  }

  /**
   * Generate lightweight legal move tokens for game-tree search.
   */
  searchMoves({
    square = undefined,
    piece = undefined,
  }: { square?: Square; piece?: PieceSymbol } = {}): SearchMove[] {
    return this._game.searchMoves({ square, piece })
  }

  /**
   * Apply a SearchMove from the current position.
   */
  makeSearchMove(move: SearchMove): void {
    this._game.makeSearchMove(move)
  }

  /**
   * Undo the most recent move applied with makeSearchMove().
   */
  undoSearchMove(): SearchMove | null {
    return this._game.undoSearchMove()
  }

  move(
    move: string | { from: string; to: string; promotion?: string } | null,
    { strict = false }: { strict?: boolean } = {},
  ): Move {
    /*
     * The move function can be called with in the following parameters:
     *
     * .move('Nxb7')       <- argument is a case-sensitive SAN string
     *
     * .move({ from: 'h7', <- argument is a move object
     *         to :'h8',
     *         promotion: 'q' })
     *
     *
     * An optional strict argument may be supplied to tell chessPGN to
     * strictly follow the SAN specification.
     */

    let moveObj = null

    if (typeof move === 'string') {
      moveObj = this._moveFromSan(move, strict)
    } else if (move === null) {
      moveObj = this._moveFromSan(SAN_NULLMOVE, strict)
    } else if (typeof move === 'object') {
      const moves = this._moves()

      // convert the pretty move object to an ugly move object
      for (let i = 0, len = moves.length; i < len; i++) {
        if (
          move.from === algebraic(moves[i].from) &&
          move.to === algebraic(moves[i].to) &&
          (!('promotion' in moves[i]) || move.promotion === moves[i].promotion)
        ) {
          moveObj = moves[i]
          break
        }
      }
    }

    // failed to find move
    if (!moveObj) {
      if (typeof move === 'string') {
        throw new Error(`Invalid move: ${move}`)
      } else {
        throw new Error(`Invalid move: ${JSON.stringify(move)}`)
      }
    }

    //disallow null moves when in check
    if (this.isCheck() && moveObj.flags & BITS.NULL_MOVE) {
      throw new Error('Null move not allowed when in check')
    }

    /*
     * need to make a copy of move because we can't generate SAN after the move
     * is made
     */
    const prettyMove = this._createMove(moveObj)

    this._makeMove(moveObj)
    this._incPositionCount()
    this._game._invalidateSearch()
    return prettyMove
  }

  private _push(move: InternalMove) {
    this._game._push(move)
  }

  private _movePiece(from: number, to: number) {
    this._game._movePiece(from, to)
  }

  private _makeMove(move: InternalMove) {
    this._game._makeMove(move)
  }

  undo(): Move | null {
    const hash = this._hash
    const move = this._undoMove()
    if (move) {
      const prettyMove = this._createMove(move)
      this._decPositionCount(hash)
      this._game._invalidateSearch()
      return prettyMove
    }
    return null
  }

  private _undoMove(): InternalMove | null {
    return this._game._undoMove()
  }

  moveList(options?: { newline?: string; maxWidth?: number }): string {
    return this._game.moveList(options)
  }

  pgn({
    newline = '\n',
    maxWidth = 0,
  }: { newline?: string; maxWidth?: number } = {}): string {
    return this._game.pgn({ newline, maxWidth })
  }

  /**
   * @deprecated Use `setHeader` and `getHeaders` instead. This method will return null header tags (which is not what you want)
   */
  header(...args: string[]): Record<string, string | null> {
    return this._game.header(...args)
  }

  // TODO: value validation per spec
  setHeader(key: string, value: string): Record<string, string> {
    return this._game.setHeader(key, value)
  }

  removeHeader(key: string): boolean {
    return this._game.removeHeader(key)
  }

  // return only non-null headers (omit placemarker nulls)
  getHeaders(): Record<string, string> {
    return this._game.getHeaders()
  }

  loadPgn(
    pgn: string,
    {
      strict = false,
      newlineChar = '\r?\n',
    }: { strict?: boolean; newlineChar?: string } = {},
  ) {
    // If newlineChar is not the default, replace all instances with \n
    if (newlineChar !== '\r?\n') {
      pgn = pgn.replace(new RegExp(newlineChar, 'g'), '\n')
    }

    const parsedPgn = parse(pgn)

    // Put the board in the starting position
    this.reset()

    // parse PGN header
    const headers = parsedPgn.headers
    let fen = ''

    for (const key in headers) {
      // check to see user is including fen (possibly with wrong tag case)
      if (key.toLowerCase() === 'fen') {
        fen = headers[key]
      }

      this.header(key, headers[key])
    }

    /*
     * the permissive parser should attempt to load a fen tag, even if it's the
     * wrong case and doesn't include a corresponding [SetUp "1"] tag
     */
    if (!strict) {
      if (fen) {
        this.load(fen, { preserveHeaders: true })
      }
    } else {
      /*
       * strict parser - load the starting position indicated by [Setup '1']
       * and [FEN position]
       */
      if (headers['SetUp'] === '1') {
        if (!('FEN' in headers)) {
          throw new Error(
            'Invalid PGN: FEN tag must be supplied with SetUp tag',
          )
        }
        // don't clear the headers when loading
        this.load(headers['FEN'], { preserveHeaders: true })
      }
    }

    let node = parsedPgn.root

    while (node) {
      if (node.move) {
        const suffixAnnotation = node.suffixAnnotation

        const move = this._moveFromSan(node.move, strict)
        if (!move) {
          throw new Error(`Invalid move in PGN: ${node.move}`)
        } else {
          this._makeMove(move)
          this._incPositionCount()

          if (suffixAnnotation) {
            this._game.setSuffixAnnotation(suffixAnnotation as Suffix)
          }
          if (node.nags.length > 0) {
            setNags(this._game, this.fen(), node.nags)
          }
        }
      }

      if (node.comment !== undefined) {
        this._game._setCommentRaw(node.comment)
      }

      node = node.variations[0]
    }

    /*
     * Per section 8.2.6 of the PGN spec, the Result tag pair must match match
     * the termination marker. Only do this when headers are present, but the
     * result tag is missing
     */

    const result = parsedPgn.result
    if (
      result &&
      Object.keys(this._game._header).length &&
      this._game._header['Result'] !== result
    ) {
      this.setHeader('Result', result)
    }
  }

  /*
   * Convert a move from 0x88 coordinates to Standard Algebraic Notation
   * (SAN)
   *
   * @param {boolean} strict Use the strict SAN parser. It will throw errors
   * on overly disambiguated moves (see below):
   *
   * r1bqkbnr/ppp2ppp/2n5/1B1pP3/4P3/8/PPPP2PP/RNBQK1NR b KQkq - 2 4
   * 4. ... Nge7 is overly disambiguated because the knight on c6 is pinned
   * 4. ... Ne7 is technically the valid SAN
   */

  private _moveToSan(move: InternalMove, moves: InternalMove[]): string {
    return this._game._moveToSan(move, moves)
  }

  // convert a move from Standard Algebraic Notation (SAN) to 0x88 coordinates
  private _moveFromSan(move: string, strict = false): InternalMove | null {
    return this._game._moveFromSan(move, strict)
  }

  ascii(): string {
    return this._game.ascii()
  }

  perft(depth: number): number {
    const moves = this._moves({ legal: false })
    let nodes = 0
    const color = this._turn

    for (let i = 0, len = moves.length; i < len; i++) {
      this._makeMove(moves[i])
      if (!this._isKingAttacked(color)) {
        if (depth - 1 > 0) {
          nodes += this.perft(depth - 1)
        } else {
          nodes++
        }
      }
      this._undoMove()
    }

    return nodes
  }

  setTurn(color: Color): boolean {
    if (this._turn == color) {
      return false
    }

    this.move('--')
    return true
  }

  turn(): Color {
    return this._turn
  }

  board(): ({ square: Square; type: PieceSymbol; color: Color } | null)[][] {
    return this._game.board()
  }

  squareColor(square: Square): 'light' | 'dark' | null {
    if (square in Ox88) {
      const sq = Ox88[square]
      return (rank(sq) + file(sq)) % 2 === 0 ? 'light' : 'dark'
    }

    return null
  }

  history(): string[]
  history({ verbose }: { verbose: true }): Move[]
  history({ verbose }: { verbose: false }): string[]
  history({ verbose }: { verbose: boolean }): string[] | Move[]
  history({ verbose = false }: { verbose?: boolean } = {}): string[] | Move[] {
    if (verbose) {
      return this._game.history({ verbose: true })
    }
    return this._game.history({ verbose: false })
  }

  /*
   * Keeps track of position occurrence counts for the purpose of repetition
   * checking. Old positions are removed from the map if their counts are reduced to 0.
   */
  private _getPositionCount(hash: bigint): number {
    return this._game._getPositionCount(hash)
  }

  private _incPositionCount() {
    this._game._incPositionCount()
  }

  private _decPositionCount(hash: bigint) {
    this._game._decPositionCount(hash)
  }

  private _pruneComments() {
    /**
     * Delegate pruning to Game so metadata remains consistent when ChessPGN
     * is a thin wrapper around a Game instance.
     */
    this._game._pruneComments()
  }

  getComment(fen?: string): string | undefined {
    return this._game.getComment(fen)
  }

  setComment(comment: string, fen?: string): void {
    // Delegate to Game, which handles sanitization
    this._game.setComment(comment, fen)
  }

  /**
   * @deprecated Renamed to `removeComment` for consistency
   */
  deleteComment(fen?: string): string | undefined {
    return this.removeComment(fen)
  }

  removeComment(fen?: string): string | undefined {
    return this._game.removeComment(fen)
  }

  getComments(): {
    fen: string
    comment?: string
    suffixAnnotation?: string
  }[] {
    return this._game.getComments()
  }

  /**
   * Get the suffix annotation for the given position (or current one).
   */
  public getSuffixAnnotation(fen?: string): Suffix | undefined {
    return this._game.getSuffixAnnotation(fen)
  }

  /**
   * Set or overwrite the suffix annotation for the given position (or current).
   * Throws if the suffix isn't one of the allowed SUFFIX_LIST values.
   */
  public setSuffixAnnotation(suffix: Suffix, fen?: string): void {
    this._game.setSuffixAnnotation(suffix, fen)
  }

  /**
   * Remove the suffix annotation for the given position (or current).
   */

  public removeSuffixAnnotation(fen?: string): Suffix | undefined {
    return this._game.removeSuffixAnnotation(fen)
  }

  /**
   * @deprecated Renamed to `removeComments` for consistency
   */
  deleteComments(): { fen: string; comment: string }[] {
    return this.removeComments()
  }

  removeComments(): { fen: string; comment: string }[] {
    return this._game.removeComments()
  }

  setCastlingRights(
    color: Color,
    rights: Partial<Record<typeof KING | typeof QUEEN, boolean>>,
  ): boolean {
    for (const side of [KING, QUEEN] as const) {
      if (rights[side] !== undefined) {
        if (rights[side]) {
          this._castling[color] |= SIDES[side]
        } else {
          this._castling[color] &= ~SIDES[side]
        }
      }
    }

    this._updateCastlingRights()
    const result = this.getCastlingRights(color)
    this._game._invalidateSearch()

    return (
      (rights[KING] === undefined || rights[KING] === result[KING]) &&
      (rights[QUEEN] === undefined || rights[QUEEN] === result[QUEEN])
    )
  }

  getCastlingRights(color: Color): { [KING]: boolean; [QUEEN]: boolean } {
    return {
      [KING]: (this._castling[color] & SIDES[KING]) !== 0,
      [QUEEN]: (this._castling[color] & SIDES[QUEEN]) !== 0,
    }
  }

  moveNumber(): number {
    return this._moveNumber
  }
}
