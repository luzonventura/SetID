// Ventana de confirmación con la estética de la app (en lugar del confirm() del sistema).
//
// Es un <dialog> modal de verdad: el resto de la app queda inerte, el foco se queda dentro,
// Esc la cierra y pulsar fuera también. El foco empieza en «Cancelar», la opción segura.

import { useEffect, useRef, type ReactNode } from 'react'

export function ConfirmDialog({
  open,
  kicker,
  title,
  subject,
  children,
  confirmLabel,
  busyLabel,
  busy = false,
  tone = 'danger',
  onConfirm,
  onClose,
}: {
  open: boolean
  /** Línea pequeña de arriba (p. ej. «WAV-002 · Historial»). */
  kicker: string
  title: string
  /** De qué se habla (el nombre del set), en la voz cursiva de la app. */
  subject?: string
  children?: ReactNode
  confirmLabel: string
  busyLabel?: string
  busy?: boolean
  tone?: 'danger' | 'neutral'
  onConfirm(): void
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (open && !el.open) {
      el.showModal()
      // El foco empieza en la opción segura: con Enter o espacio no se borra nada sin querer.
      cancel.current?.focus()
    } else if (!open && el.open) el.close()
  }, [open])

  const danger = tone === 'danger'
  return (
    // El clic en el fondo es un atajo de ratón; con teclado, Esc hace lo mismo (onCancel).
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      aria-labelledby="confirm-title"
      aria-describedby={children ? 'confirm-body' : undefined}
      // Esc (o el cierre del sistema): se avisa y React decide.
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      // Pulsar en el fondo (fuera de la tarjeta) es como cancelar.
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] max-w-none overflow-visible border-0 bg-transparent p-0 text-chalk backdrop:bg-ink/75 backdrop:backdrop-blur-[6px]"
    >
      {open && (
        <div className="relative animate-rise border border-line-strong bg-booth shadow-[0_40px_120px_-20px_rgb(0_0_0/0.9)]">
          {/* Filo de color arriba y trama, como las etiquetas de un vinilo de promo. */}
          <span
            aria-hidden
            className={`absolute inset-x-0 top-0 h-[3px] ${danger ? 'bg-bad' : 'bg-signal'}`}
          />
          <div className="hatch border-b border-line px-6 pt-6 pb-5 sm:px-7">
            <p className="label flex items-center gap-2">
              <span
                aria-hidden
                className={`size-1.5 rounded-full ${danger ? 'bg-bad' : 'bg-signal'}`}
              />
              {kicker}
            </p>
            <h2 id="confirm-title" className="display mt-4 text-[clamp(2rem,6vw,2.75rem)]">
              {title}
            </h2>
            {subject && (
              <p className="voice mt-2 truncate text-xl text-chalk/85" title={subject}>
                {subject}
              </p>
            )}
          </div>

          {children && (
            <div id="confirm-body" className="px-6 py-5 text-sm leading-relaxed text-fog sm:px-7">
              {children}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line px-6 py-4 sm:px-7">
            <button
              ref={cancel}
              type="button"
              className="btn-ghost"
              disabled={busy}
              onClick={onClose}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={
                danger
                  ? 'btn border-bad bg-bad text-ink hover:border-chalk hover:bg-chalk'
                  : 'btn-primary'
              }
            >
              {busy ? (busyLabel ?? confirmLabel) : confirmLabel}
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
