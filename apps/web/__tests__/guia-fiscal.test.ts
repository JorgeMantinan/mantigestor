import { describe, it, expect } from 'vitest'
import { resumenNormativa, obtenerGuia, GUIAS_POR_SECCION } from '@/lib/fiscal/guia-fiscal'

describe('guía fiscal — índice para el asistente (#17)', () => {
  it('obtenerGuia sigue funcionando tras el refactor (regresión)', () => {
    const campo = obtenerGuia('irpf', 'trabajo')
    expect(campo?.titulo).toBe('Rendimientos netos del trabajo')
    expect(obtenerGuia('modelo303', 'no-existe')).toBeNull()
    expect(obtenerGuia('seccion-inventada', 'x')).toBeNull()
    expect(Object.keys(GUIAS_POR_SECCION).length).toBeGreaterThan(30)
  })

  it('resumenNormativa trae las secciones más consultadas primero', () => {
    const texto = resumenNormativa()
    expect(texto).toContain('### irpf')
    expect(texto).toContain('### iva')
    expect(texto).toContain('### modelo303')
    expect(texto).toContain('Rendimientos netos del trabajo')
    // va antes que las secciones de al lado en el orden de prioridad
    expect(texto.indexOf('### irpf')).toBeLessThan(texto.indexOf('### iva'))
    expect(texto.indexOf('### iva')).toBeLessThan(texto.indexOf('### reta'))
  })

  it('respeta el tope de caracteres (no dispara el coste del prompt)', () => {
    expect(resumenNormativa().length).toBeLessThanOrEqual(8000)
    const corto = resumenNormativa(500)
    expect(corto.length).toBeLessThanOrEqual(500)
    expect(corto.length).toBeGreaterThan(0)
    expect(corto).toContain('### irpf') // lo importante cabe siempre
    // corta por campos completos: no deja líneas a medias
    expect(corto.split('\n').every(l => l === '' || l.startsWith('###') || l.startsWith('- '))).toBe(true)
  })

  it('sin ejemplos ni "dónde ver": solo título y contenido', () => {
    const texto = resumenNormativa()
    expect(texto).not.toContain('dondeVer')
    expect(texto).not.toContain('Si tu nómina dice30.000€ brutos') // ejemplo, fuera
  })
})
