import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { CRONS_ESPERADOS } from '@/lib/health'

describe('CRONS_ESPERADOS (#s)', () => {
  it('coincide exactamente con los crons de apps/web/vercel.json', () => {
    const vercel = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../vercel.json'), 'utf8')
    ) as { crons?: { path: string }[] }

    const enVercel = (vercel.crons ?? []).map(c => c.path).sort()
    const enCodigo = [...CRONS_ESPERADOS].sort()

    expect(enCodigo).toEqual(enVercel)
  })

  it('sin duplicados y con formato de ruta', () => {
    expect(new Set(CRONS_ESPERADOS).size).toBe(CRONS_ESPERADOS.length)
    for (const ruta of CRONS_ESPERADOS) {
      expect(ruta).toMatch(/^\/api\/cron\/[a-z0-9-]+$/)
    }
  })
})
