import { useEffect, useRef, useState } from 'react'
import { simplifyPoints, type WhiteboardPoint, type WhiteboardStroke } from '@shared/whiteboard'
import { useWhiteboard } from '../../stores/whiteboardStore'

/**
 * The drawing surface. Strokes live in 0..1 space (see @shared/whiteboard) and
 * are painted here at whatever size the board happens to be, so the same doodle
 * is the same doodle on a 10" panel and on the sheet.
 *
 * `live` is the stroke under the finger, kept in React state rather than in the
 * store: it only becomes a stroke when the finger lifts, which is also what
 * makes undo feel like undo instead of a stutter.
 */
export function WhiteboardCanvas({
  interactive,
  pen,
  className
}: {
  interactive: boolean
  /** the tool in hand; ignored when not interactive */
  pen: { tool: 'pen' | 'eraser'; color: string; size: number }
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { strokes, draw } = useWhiteboard()
  const [live, setLive] = useState<WhiteboardStroke | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })

  // track the element's real pixel size so lines stay sharp at any scale
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const measure = (): void => {
      const rect = el.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      setSize({ w: Math.round(rect.width * dpr), h: Math.round(rect.height * dpr) })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || size.w === 0) return
    canvas.width = size.w
    canvas.height = size.h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, size.w, size.h)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const shortSide = Math.min(size.w, size.h)

    for (const stroke of live ? [...strokes, live] : strokes) {
      if (stroke.points.length === 0) continue
      ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over'
      ctx.strokeStyle = stroke.color
      ctx.fillStyle = stroke.color
      ctx.lineWidth = Math.max(1, stroke.size * shortSide)
      const [first, ...rest] = stroke.points
      if (rest.length === 0) {
        ctx.beginPath()
        ctx.arc(first.x * size.w, first.y * size.h, ctx.lineWidth / 2, 0, Math.PI * 2)
        ctx.fill()
        continue
      }
      ctx.beginPath()
      ctx.moveTo(first.x * size.w, first.y * size.h)
      for (const point of rest) ctx.lineTo(point.x * size.w, point.y * size.h)
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
  }, [strokes, live, size])

  const pointFrom = (event: React.PointerEvent<HTMLCanvasElement>): WhiteboardPoint => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
    }
  }

  return (
    <canvas
      ref={canvasRef}
      className={className ?? 'h-full w-full touch-none'}
      onPointerDown={(event) => {
        if (!interactive) return
        event.currentTarget.setPointerCapture(event.pointerId)
        setLive({ ...pen, points: [pointFrom(event)] })
      }}
      onPointerMove={(event) => {
        if (!interactive || !live) return
        const next = pointFrom(event)
        setLive((current) => (current ? { ...current, points: simplifyPoints([...current.points, next]) } : current))
      }}
      onPointerUp={() => {
        if (!interactive || !live) return
        if (live.points.length > 0) draw(live)
        setLive(null)
      }}
      onPointerCancel={() => setLive(null)}
    />
  )
}
