import { fileURLToPath } from 'node:url'
import { defineConfig, configDefaults } from 'vitest/config'

const chessImplementation = process.env.CHESS_IMPL ?? 'package'
if (chessImplementation !== 'package' && chessImplementation !== 'chessjs') {
  throw new Error('CHESS_IMPL must be either "package" or "chessjs"')
}
const useChessJs = chessImplementation === 'chessjs'
const chessJsOnlyExcludes = [
  '__tests__/ascii.test.ts',
  '__tests__/attackers.test.ts',
  '__tests__/clear-reset-parity.test.ts',
  '__tests__/clear.test.ts',
  '__tests__/comments.test.ts',
  '__tests__/cursor*.test.ts',
  '__tests__/fen.test.ts',
  '__tests__/game-api.test.ts',
  '__tests__/game-chessPgn-parity.test.ts',
  '__tests__/headerParser.test.ts',
  '__tests__/headers.test.ts',
  '__tests__/interface.test.ts',
  '__tests__/is-promotion.test.ts',
  '__tests__/load.test.ts',
  '__tests__/load-pgn.test.ts',
  '__tests__/move.test.ts',
  '__tests__/openings.test.ts',
  '__tests__/pgn.test.ts',
  '__tests__/position-counts.test.ts',
  '__tests__/put.test.ts',
  '__tests__/regression.test.ts',
  '__tests__/remove.test.ts',
  '__tests__/validate_fen.test.ts',
  '__tests__/zobrist.test.ts',
]

export default defineConfig({
  resolve: useChessJs
    ? {
        alias: {
          '../src/chessPGN': fileURLToPath(
            new URL('./__tests__/chessjsAdapter.ts', import.meta.url),
          ),
        },
      }
    : undefined,
  test: {
    testTimeout: 10000,
    setupFiles: ['./test-setup.ts'],
    exclude: [
      ...configDefaults.exclude,
      ...(useChessJs ? chessJsOnlyExcludes : []),
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{js,ts}'],
      exclude: ['src/pgn.js', 'src/workerParser.js'],
    },
  },
})
