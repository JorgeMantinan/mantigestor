'use client'

import { memo } from 'react'
import { Button } from '@/components/ui/button'
import { UseSpeechRecognitionReturn } from '@/hooks/use-speech-recognition'
import { useLanguage } from '@/contexts/language-context'

interface Props {
  speech: UseSpeechRecognitionReturn
  parseandoVoz: boolean
  onParsear: () => void
  compact?: boolean
}

export const VoiceInput = memo(function VoiceInput({ speech, parseandoVoz, onParsear, compact }: Props) {
  const { t } = useLanguage()
  if (!speech.soportado) return null

  return (
    <div className="space-y-2">
      <p className={compact ? 'text-xs font-medium' : 'text-sm font-medium'}>{t('voiceInput.titulo')}</p>
      <div className="flex gap-2">
        {!speech.escuchando ? (
          <Button type="button" size="sm" onClick={speech.iniciar}>
            {compact ? t('voiceInput.hablar') : t('voiceInput.empezar')}
          </Button>
        ) : (
          <Button type="button" size="sm" variant="destructive" onClick={speech.parar}>{t('voiceInput.detener')}</Button>
        )}
        {speech.transcripcion && (
          <Button type="button" size="sm" variant="ghost" onClick={speech.limpiar}>{t('voiceInput.borrar')}</Button>
        )}
      </div>
      {speech.escuchando && <p className={compact ? 'text-xs text-muted-foreground' : 'text-sm text-muted-foreground'}>{t('voiceInput.escuchando')}</p>}
      {(speech.transcripcion || speech.transcripcionInterina) && (
        <p className={compact ? 'text-xs text-muted-foreground' : 'text-sm text-muted-foreground'}>
          {speech.transcripcion}{speech.transcripcionInterina}
        </p>
      )}
      {speech.error && <p className="text-xs text-destructive">{speech.error}</p>}
      {speech.transcripcion && (
        <Button type="button" size="sm" onClick={onParsear} disabled={parseandoVoz}>
          {parseandoVoz ? t('voiceInput.procesando') : t('voiceInput.autorellenar')}
        </Button>
      )}
    </div>
  )
})
