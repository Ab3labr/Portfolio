import { useEffect } from "react"
import { subscribeToScrollFrame } from "./scrollFrame"

const CHARACTER_SELECTOR = "[data-proximity-char]"
const BLOCK_SELECTOR = "[data-proximity-block]"
const proximityRadius = 180

export function ProximityEffects() {
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".site-shell")
    if (!shell) return

    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)")
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let activeCharacters = new Set<HTMLElement>()
    let animationFrame = 0
    let unsubscribeScroll: (() => void) | null = null
    let enabled = false
    let hasPointer = false
    let pointerX = 0
    let pointerY = 0

    const clearCharacters = () => {
      activeCharacters.forEach((character) => {
        character.style.setProperty("--proximity", "0")
      })
      activeCharacters = new Set()
    }

    const updateProximity = () => {
      animationFrame = 0
      if (!enabled || !hasPointer) return

      const nextCharacters = new Set<HTMLElement>()
      // Read phase: gather every measurement before touching any style, so
      // the browser computes layout once per frame instead of once per
      // character.
      const readings: { character: HTMLElement; proximity: number }[] = []

      shell.querySelectorAll<HTMLElement>(BLOCK_SELECTOR).forEach((block) => {
        const bounds = block.getBoundingClientRect()
        if (bounds.width === 0 && bounds.height === 0) return
        if (
          pointerX < bounds.left - proximityRadius ||
          pointerX > bounds.right + proximityRadius ||
          pointerY < bounds.top - proximityRadius ||
          pointerY > bounds.bottom + proximityRadius
        ) {
          return
        }

        block
          .querySelectorAll<HTMLElement>(CHARACTER_SELECTOR)
          .forEach((character) => {
            const characterBounds = character.getBoundingClientRect()
            const distance = Math.hypot(
              pointerX - (characterBounds.left + characterBounds.width / 2),
              pointerY - (characterBounds.top + characterBounds.height / 2),
            )
            const linear = Math.max(0, 1 - distance / proximityRadius)
            const proximity = linear * linear * (3 - 2 * linear)

            readings.push({ character, proximity })
            if (proximity > 0) nextCharacters.add(character)
          })
      })

      // Write phase: no reads happen after the first write.
      readings.forEach(({ character, proximity }) => {
        character.style.setProperty("--proximity", proximity.toFixed(3))
      })

      activeCharacters.forEach((character) => {
        if (nextCharacters.has(character)) return
        character.style.setProperty("--proximity", "0")
      })
      activeCharacters = nextCharacters
    }

    const requestUpdate = () => {
      if (animationFrame) return
      animationFrame = window.requestAnimationFrame(updateProximity)
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return

      pointerX = event.clientX
      pointerY = event.clientY
      hasPointer = true
      requestUpdate()
    }

    const handlePointerExit = () => {
      hasPointer = false
      clearCharacters()
    }

    const start = () => {
      if (enabled || !finePointer.matches || reducedMotion.matches) return

      enabled = true

      window.addEventListener("pointermove", handlePointerMove, {
        passive: true,
      })
      document.documentElement.addEventListener("pointerleave", handlePointerExit)
      window.addEventListener("blur", handlePointerExit)
      unsubscribeScroll = subscribeToScrollFrame(requestUpdate)
    }

    const stop = () => {
      if (!enabled) return

      enabled = false
      window.removeEventListener("pointermove", handlePointerMove)
      document.documentElement.removeEventListener(
        "pointerleave",
        handlePointerExit,
      )
      window.removeEventListener("blur", handlePointerExit)
      unsubscribeScroll?.()
      unsubscribeScroll = null

      if (animationFrame) window.cancelAnimationFrame(animationFrame)
      animationFrame = 0
      hasPointer = false
      clearCharacters()
    }

    const sync = () => {
      stop()
      start()
    }

    start()
    finePointer.addEventListener("change", sync)
    reducedMotion.addEventListener("change", sync)

    return () => {
      finePointer.removeEventListener("change", sync)
      reducedMotion.removeEventListener("change", sync)
      stop()
    }
  }, [])

  return null
}

