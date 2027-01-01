import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react"
import { projects } from "../data/projects"
import "./WorkCarousel.css"

const TOTAL = projects.length
const TOTAL_LABEL = String(TOTAL).padStart(2, "0")
const LAST_INDEX = Math.max(TOTAL - 1, 0)

const WHEEL_STEP_THRESHOLD = 24
const WHEEL_GESTURE_GAP_MS = 150
const WHEEL_BOUNDARY_HOLD_MS = 260
const WHEEL_PX_PER_INDEX_RATIO = 0.3
const WHEEL_SNAP_QUIET_MS = 350
const WHEEL_CONTINUOUS_GAP_MS = 350
const WHEEL_NOTCH_MIN_PX = 80
const SCROLL_SETTLE_MS = 140
const DRAG_START_PX = 6
const SWIPE_DECIDE_PX = 5
const SPRING_STIFFNESS = 170
const SPRING_DAMPING = 26
const SPRING_SETTLE_POS = 0.0008
const SPRING_SETTLE_VEL = 0.004
const SPRING_MAX_STEP = 1 / 120

type LayoutMode = "desktop" | "tablet" | "mobile"

type Metrics = {
  top: number
  step: number
  stepY: number
  wordStep: number
  mode: LayoutMode
}

type SpringState = {
  pos: number
  vel: number
  target: number
  settled: boolean
}

type MouseDragState = {
  pointerId: number
  startX: number
  startY: number
  originProgress: number
  dragging: boolean
  ignored: boolean
  lastT: number
  velocity: number
}

type TouchDragState = {
  id: number
  startX: number
  startY: number
  originProgress: number
  originY: number
  direction: "pending" | "claimed" | "ignore" | "exit"
  lastT: number
  velocity: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function padTwo(value: number): string {
  return String(value).padStart(2, "0")
}

function splitCategory(category?: string): [string, string] {
  if (!category) return ["Project", ""]
  const parts = category
    .split("·")
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length <= 1) return [category.toUpperCase(), ""]
  return [parts[0].toUpperCase(), parts.slice(1).join(" · ").toUpperCase()]
}

async function scrollInstantly(top: number) {
  const behavior = "instant" as ScrollBehavior
  window.scrollTo({ top, left: 0, behavior })
}

export function ProjectShowcase() {
  const sectionRef = useRef<HTMLElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const reelRef = useRef<HTMLDivElement>(null)
  const cardRefs = useRef<Array<HTMLElement | null>>([])
  const wordRefs = useRef<Array<HTMLSpanElement | null>>([])

  const [activeIndex, setActiveIndex] = useState(0)
  const activeRef = useRef(0)

  const springRef = useRef<SpringState>({
    pos: 0,
    vel: 0,
    target: 0,
    settled: true,
  })
  const rafRef = useRef(0)
  const lastFrameRef = useRef(0)
  const reducedMotionRef = useRef(false)
  const metricsRef = useRef<Metrics>({
    top: 0,
    step: 1,
    stepY: 420,
    wordStep: 64,
    mode: "desktop",
  })

  const syncGuardUntilRef = useRef(0)
  const snapTimerRef = useRef(0)

  const wheelLockedRef = useRef(false)
  const wheelLockDirectionRef = useRef(0)
  const wheelAccumRef = useRef(0)
  const wheelReverseAccumRef = useRef(0)
  const wheelBoundaryIndexRef = useRef(-1)
  const wheelBoundaryCommittedAtRef = useRef(0)
  const wheelUnlockTimerRef = useRef(0)
  const wheelLastEventAtRef = useRef(0)
  const wheelStartedOutsideRef = useRef(false)
  const wheelTargetRef = useRef(0)
  const wheelSnapTimerRef = useRef(0)
  const lastScrollMoveAtRef = useRef(0)
  const lastScrollYRef = useRef(0)

  const draggingRef = useRef(false)
  const suppressClickRef = useRef(false)
  const suppressClickTimerRef = useRef(0)

  const stopLoop = useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }, [])

  const applyProgress = useCallback((progress: number) => {
    const { stepY, wordStep } = metricsRef.current

    cardRefs.current.forEach((card, index) => {
      if (!card) return
      const offset = index - progress
      const abs = Math.abs(offset)
      const scale = 1 - Math.min(abs, 2) * 0.08
      const y = offset * stepY
      const rotate = -0.8 + offset * 1.6
      const opacity = clamp(
        1 - Math.pow(Math.min(abs, 2.2), 1.15) * 0.36,
        0.18,
        1,
      )

      card.style.transform = `translate3d(-50%, calc(-50% + ${y.toFixed(2)}px), 0) scale(${scale.toFixed(4)}) rotate(${rotate.toFixed(3)}deg)`
      card.style.opacity = opacity.toFixed(3)
      card.style.zIndex = String(Math.round(100 - abs * 10))
    })

    wordRefs.current.forEach((word, index) => {
      if (!word) return
      const offset = index - progress
      const abs = Math.abs(offset)
      const y = offset * wordStep
      const prominence = Math.pow(Math.max(0, 1 - abs / 2.4), 2.4)

      word.style.transform = `translate3d(-50%, calc(-50% + ${y.toFixed(2)}px), 0)`
      word.style.opacity = (0.03 + 0.095 * prominence).toFixed(3)
    })
  }, [])

  const syncScrollToStep = useCallback((index: number) => {
    const { top, step } = metricsRef.current
    const targetY = Math.round(top + index * step)
    if (Math.abs(window.scrollY - targetY) < 1) return
    syncGuardUntilRef.current = performance.now() + 140
    void scrollInstantly(targetY)
  }, [])

  const setActiveState = useCallback((next: number) => {
    const clamped = clamp(next, 0, LAST_INDEX)
    if (activeRef.current === clamped) return
    activeRef.current = clamped
    setActiveIndex(clamped)
  }, [])

  const startLoop = useCallback(() => {
    const state = springRef.current

    if (reducedMotionRef.current) {
      state.pos = state.target
      state.vel = 0
      state.settled = true
      stopLoop()
      applyProgress(state.pos)
      return
    }

    if (rafRef.current) return

    state.settled = false
    lastFrameRef.current = performance.now()

    const tick = (now: number) => {
      const current = springRef.current
      let remaining = Math.min(
        Math.max((now - lastFrameRef.current) / 1000, 0),
        0.032,
      )
      lastFrameRef.current = now

      while (remaining > 0) {
        const step = Math.min(remaining, SPRING_MAX_STEP)
        const accel =
          SPRING_STIFFNESS * (current.target - current.pos) -
          SPRING_DAMPING * current.vel
        current.vel += accel * step
        current.pos += current.vel * step
        remaining -= step
      }

      setActiveState(clamp(Math.round(current.pos), 0, LAST_INDEX))

      if (
        Math.abs(current.target - current.pos) < SPRING_SETTLE_POS &&
        Math.abs(current.vel) < SPRING_SETTLE_VEL
      ) {
        current.pos = current.target
        current.vel = 0
        current.settled = true
        rafRef.current = 0
        applyProgress(current.pos)
        return
      }

      applyProgress(current.pos)
      rafRef.current = window.requestAnimationFrame(tick)
    }

    rafRef.current = window.requestAnimationFrame(tick)
  }, [applyProgress, setActiveState, stopLoop])

  const measure = useCallback(
    (options?: { sync?: boolean }) => {
      const track = trackRef.current
      const stage = stageRef.current
      const firstCard = cardRefs.current[0]
      if (!track || !stage || !firstCard) return

      const previous = metricsRef.current
      const width = window.innerWidth
      const mode: LayoutMode =
        width < 768 ? "mobile" : width < 1024 ? "tablet" : "desktop"
      const top = track.getBoundingClientRect().top + window.scrollY
      const step = stage.offsetHeight || window.innerHeight
      const cardHeight = firstCard.offsetHeight || 280
      const cardCenter = firstCard.offsetTop || step / 2
      const peek =
        mode === "mobile"
          ? clamp(step * 0.052, 24, 48)
          : clamp(step * 0.08, 44, 84)
      const stepY = Math.max(
        cardHeight * 1.04,
        step - peek - cardCenter + cardHeight / 2,
      )
      const wordElement = wordRefs.current[0]
      const wordSize = wordElement
        ? parseFloat(window.getComputedStyle(wordElement).fontSize) || 120
        : 120
      const wordStep = wordSize * (mode === "mobile" ? 0.5 : 0.6)

      const previousLastY = previous.top + LAST_INDEX * previous.step
      const scrollY = window.scrollY
      const wasInRange = scrollY >= previous.top - 1 && scrollY <= previousLastY + 1

      metricsRef.current = { top, step, stepY, wordStep, mode }

      if (options?.sync && wasInRange) {
        const targetY = Math.round(top + activeRef.current * step)
        if (Math.abs(window.scrollY - targetY) >= 1) {
          syncGuardUntilRef.current = performance.now() + 140
          void scrollInstantly(targetY)
        }
      }

      applyProgress(springRef.current.pos)
    },
    [applyProgress],
  )

  const goToStep = useCallback(
    (next: number, options?: { syncScroll?: boolean }) => {
      const clamped = clamp(next, 0, LAST_INDEX)
      const state = springRef.current

      setActiveState(clamped)
      state.target = clamped
      wheelTargetRef.current = clamped

      if (reducedMotionRef.current) {
        state.pos = clamped
        state.vel = 0
        state.settled = true
        stopLoop()
        applyProgress(clamped)
      } else {
        if (Math.abs(state.vel) > 4) state.vel = Math.sign(state.vel) * 4
        startLoop()
      }

      if (options?.syncScroll !== false) syncScrollToStep(clamped)
    },
    [applyProgress, setActiveState, startLoop, stopLoop, syncScrollToStep],
  )

  const scheduleWheelUnlock = useCallback(() => {
    window.clearTimeout(wheelUnlockTimerRef.current)

    const tryUnlock = () => {
      if (!wheelLockedRef.current) return

      const now = performance.now()
      const quietFor = now - wheelLastEventAtRef.current

      if (quietFor < WHEEL_GESTURE_GAP_MS) {
        wheelUnlockTimerRef.current = window.setTimeout(
          tryUnlock,
          WHEEL_GESTURE_GAP_MS - quietFor + 20,
        )
        return
      }

      // The gesture has ended: release the lock immediately, even if the
      // spring is still settling, so the next deliberate gesture is recognized.
      wheelLockedRef.current = false
      wheelLockDirectionRef.current = 0
      wheelAccumRef.current = 0
      wheelReverseAccumRef.current = 0
    }

    wheelUnlockTimerRef.current = window.setTimeout(
      tryUnlock,
      WHEEL_GESTURE_GAP_MS + 20,
    )
  }, [])

  // Initial layout before first paint: place every stack item without a flash.
  useLayoutEffect(() => {
    reducedMotionRef.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches
    measure()

    const state = springRef.current
    const { top, step } = metricsRef.current
    const scrollY = window.scrollY
    const lastY = top + LAST_INDEX * step
    let initial = 0

    if (scrollY > lastY + 1) {
      initial = LAST_INDEX
    } else if (scrollY >= top - 1) {
      initial = clamp(Math.round((scrollY - top) / Math.max(step, 1)), 0, LAST_INDEX)
    }

    state.pos = initial
    state.target = initial
    state.vel = 0
    state.settled = true
    activeRef.current = initial
    setActiveIndex(initial)
    applyProgress(initial)

    if (initial !== 0 && scrollY <= lastY + 1) syncScrollToStep(initial)
  }, [applyProgress, measure, syncScrollToStep])

  useEffect(() => {
    const stage = stageRef.current
    const reel = reelRef.current
    const track = trackRef.current
    if (!stage || !reel || !track) return

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)")

    const handleMotionChange = () => {
      reducedMotionRef.current = motionQuery.matches
      const state = springRef.current
      if (motionQuery.matches) {
        state.pos = state.target
        state.vel = 0
        state.settled = true
        stopLoop()
        applyProgress(state.pos)
      }
    }

    motionQuery.addEventListener("change", handleMotionChange)

    const armClickSuppression = () => {
      suppressClickRef.current = true
      window.clearTimeout(suppressClickTimerRef.current)
      suppressClickTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false
      }, 140)
    }

    const releaseDrag = (
      velocity: number,
      cancelled: boolean,
      originProgress: number,
    ) => {
      draggingRef.current = false
      stage.classList.remove("is-dragging")
      armClickSuppression()

      const state = springRef.current
      const carry =
        cancelled || velocity === 0 ? 0 : clamp(velocity, -3.5, 3.5)
      const moved = state.pos - originProgress
      const nudge =
        !cancelled && Math.abs(moved) > 0.14 ? Math.sign(moved) * 0.18 : 0
      const target = clamp(
        Math.round(state.pos + carry * 0.14 + nudge),
        0,
        LAST_INDEX,
      )

      state.vel = carry
      state.target = target
      wheelTargetRef.current = target
      setActiveState(target)
      startLoop()
      syncScrollToStep(target)
    }

    // ---------------------------------------------------------------- wheel
    const resetWheelLock = () => {
      window.clearTimeout(wheelUnlockTimerRef.current)
      wheelLockedRef.current = false
      wheelLockDirectionRef.current = 0
      wheelAccumRef.current = 0
      wheelReverseAccumRef.current = 0
    }

    const isBoundaryReleaseReady = (now: number) => {
      const guardIndex = wheelBoundaryIndexRef.current
      if (guardIndex !== activeRef.current) return true
      return (
        springRef.current.settled &&
        now - wheelBoundaryCommittedAtRef.current >= WHEEL_BOUNDARY_HOLD_MS
      )
    }

    const commitWheelStep = (direction: number, now: number) => {
      const next = clamp(activeRef.current + direction, 0, LAST_INDEX)
      if (next === activeRef.current) return

      wheelLockedRef.current = true
      wheelLockDirectionRef.current = direction
      if (next === 0 || next === LAST_INDEX) {
        wheelBoundaryIndexRef.current = next
        wheelBoundaryCommittedAtRef.current = now
      } else {
        wheelBoundaryIndexRef.current = -1
      }
      scheduleWheelUnlock()
      goToStep(next)
    }

    // Legacy step-lock wheel path, retained verbatim for reduced motion.
    const handleWheelStepLocked = (event: WheelEvent) => {
      if (event.ctrlKey) return

      const now = performance.now()
      const metrics = metricsRef.current
      const scrollY = window.scrollY
      const lastStepY = metrics.top + LAST_INDEX * metrics.step
      const inPinnedRange =
        scrollY >= metrics.top - 1 && scrollY <= lastStepY + 1

      if (now - wheelLastEventAtRef.current > WHEEL_GESTURE_GAP_MS) {
        resetWheelLock()
        wheelStartedOutsideRef.current = false
      }
      wheelLastEventAtRef.current = now

      if (!inPinnedRange) {
        resetWheelLock()
        wheelBoundaryIndexRef.current = -1
        wheelStartedOutsideRef.current = true
        return
      }

      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? window.innerHeight
            : 1
      const deltaY = event.deltaY * unit
      const direction = Math.sign(deltaY)
      if (direction === 0) return

      // The gesture that scrolled the page into this section keeps delivering
      // momentum; absorb it so the section settles on project one.
      if (wheelStartedOutsideRef.current) {
        event.preventDefault()
        wheelAccumRef.current = 0
        wheelReverseAccumRef.current = 0
        return
      }

      if (wheelLockedRef.current) {
        const lockedDirection = wheelLockDirectionRef.current
        const sameDirection = direction === lockedDirection
        const atLockedBoundary =
          (lockedDirection < 0 && activeRef.current <= 0) ||
          (lockedDirection > 0 && activeRef.current >= LAST_INDEX)

        if (sameDirection && atLockedBoundary) {
          // Absorb the momentum that arrives at the boundary so the project is
          // not skipped. Once the transition has settled and held, hand the
          // remaining gesture back to the page to continue into Hero/Skills.
          if (isBoundaryReleaseReady(now)) {
            wheelBoundaryIndexRef.current = -1
            resetWheelLock()
            return
          }
          event.preventDefault()
          wheelReverseAccumRef.current = 0
          return
        }

        if (!sameDirection) {
          // A deliberate reversal retargets the active step even while the
          // previous transition is still running.
          wheelReverseAccumRef.current += deltaY
          if (
            Math.abs(wheelReverseAccumRef.current) >= WHEEL_STEP_THRESHOLD
          ) {
            event.preventDefault()
            wheelAccumRef.current = 0
            wheelReverseAccumRef.current = 0
            commitWheelStep(direction, now)
            return
          }
          event.preventDefault()
          return
        }

        event.preventDefault()
        wheelReverseAccumRef.current = 0
        return
      }

      const atStart = activeRef.current <= 0 && direction < 0
      const atEnd = activeRef.current >= LAST_INDEX && direction > 0
      if (atStart || atEnd) {
        if (!isBoundaryReleaseReady(now)) {
          // A slow notch following the one that arrived at the boundary is
          // still part of the boundary protection, not an exit yet.
          event.preventDefault()
          wheelAccumRef.current = 0
          wheelReverseAccumRef.current = 0
          return
        }
        // Release the page: up from the first project returns to the Hero,
        // down from the last continues into Skills.
        wheelBoundaryIndexRef.current = -1
        wheelAccumRef.current = 0
        wheelReverseAccumRef.current = 0
        return
      }

      event.preventDefault()

      if (Math.sign(wheelAccumRef.current) !== direction) {
        wheelAccumRef.current = 0
      }
      wheelAccumRef.current += deltaY
      if (Math.abs(wheelAccumRef.current) < WHEEL_STEP_THRESHOLD) return

      wheelAccumRef.current = 0
      wheelReverseAccumRef.current = 0
      commitWheelStep(direction, now)
    }

    // Continuous wheel path: deltas accumulate into a fractional target the
    // spring follows, so trackpad streams move the gallery fluidly instead
    // of being quantized into locked steps. Phase-1 protections are kept:
    // entry momentum is absorbed, and boundary exit still requires the
    // spring to have settled at the boundary for WHEEL_BOUNDARY_HOLD_MS.
    const snapWheelToNearest = () => {
      const nearest = clamp(Math.round(wheelTargetRef.current), 0, LAST_INDEX)
      wheelTargetRef.current = nearest
      springRef.current.target = nearest
      setActiveState(nearest)
      syncScrollToStep(nearest)
      startLoop()
    }

    const scheduleWheelSnap = () => {
      window.clearTimeout(wheelSnapTimerRef.current)
      wheelSnapTimerRef.current = window.setTimeout(
        snapWheelToNearest,
        WHEEL_SNAP_QUIET_MS,
      )
    }

    const handleWheelContinuous = (event: WheelEvent) => {
      if (event.ctrlKey) return

      const now = performance.now()
      const metrics = metricsRef.current
      const scrollY = window.scrollY
      const lastStepY = metrics.top + LAST_INDEX * metrics.step
      const inPinnedRange =
        scrollY >= metrics.top - 1 && scrollY <= lastStepY + 1

      const wheelGap = now - wheelLastEventAtRef.current
      if (wheelGap > WHEEL_CONTINUOUS_GAP_MS) {
        wheelTargetRef.current = clamp(
          springRef.current.target,
          0,
          LAST_INDEX,
        )
        wheelBoundaryIndexRef.current = Math.round(wheelTargetRef.current)
        wheelBoundaryCommittedAtRef.current = now
      }
      wheelLastEventAtRef.current = now

      if (!inPinnedRange) {
        wheelStartedOutsideRef.current = true
        wheelBoundaryIndexRef.current = -1
        window.clearTimeout(wheelSnapTimerRef.current)
        return
      }

      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? window.innerHeight
            : 1
      const deltaY = event.deltaY * unit
      const direction = Math.sign(deltaY)
      if (direction === 0) return

      // Absorb the momentum of the gesture that carried the page into this
      // section. Release requires BOTH a wheel-event gap (gesture ended)
      // and native scroll quiescence — either alone can occur mid-gesture
      // (absorbed events themselves stop native scroll).
      if (wheelStartedOutsideRef.current) {
        const scrollQuiet = now - lastScrollMoveAtRef.current > 600
        const gestureEnded = wheelGap > 500
        if (inPinnedRange && scrollQuiet && gestureEnded) {
          wheelStartedOutsideRef.current = false
        } else {
          event.preventDefault()
          return
        }
      }

      const state = springRef.current
      const target = wheelTargetRef.current
      const pushingOut =
        (target <= 0 && direction < 0) || (target >= LAST_INDEX && direction > 0)

      if (pushingOut) {
        const ready =
          state.settled &&
          Math.abs(state.pos - target) < 0.01 &&
          now - wheelBoundaryCommittedAtRef.current >= WHEEL_BOUNDARY_HOLD_MS
        if (ready) {
          // Hand the remaining gesture back to the page (Hero above,
          // Skills below) instead of trapping it at the boundary.
          wheelBoundaryIndexRef.current = -1
          window.clearTimeout(wheelSnapTimerRef.current)
          return
        }
        event.preventDefault()
        return
      }

      event.preventDefault()

      // Discrete mouse-wheel notches commit a full step (predictable for
      // notch wheels); smaller high-resolution deltas accumulate below.
      if (Math.abs(deltaY) >= WHEEL_NOTCH_MIN_PX) {
        const next = clamp(
          Math.round(wheelTargetRef.current) + direction,
          0,
          LAST_INDEX,
        )
        wheelTargetRef.current = next
        if (next === 0 || next === LAST_INDEX) {
          wheelBoundaryIndexRef.current = next
          wheelBoundaryCommittedAtRef.current = now
        }
        state.target = next
        startLoop()
        scheduleWheelSnap()
        return
      }

      const pxPerIndex = Math.max(metrics.step, 1) * WHEEL_PX_PER_INDEX_RATIO
      const previousTarget = wheelTargetRef.current
      const nextTarget = clamp(
        previousTarget + deltaY / pxPerIndex,
        0,
        LAST_INDEX,
      )
      wheelTargetRef.current = nextTarget

      if (
        (nextTarget === 0 && previousTarget > 0) ||
        (nextTarget === LAST_INDEX && previousTarget < LAST_INDEX)
      ) {
        wheelBoundaryIndexRef.current = Math.round(nextTarget)
        wheelBoundaryCommittedAtRef.current = now
      }

      state.target = nextTarget
      startLoop()
      scheduleWheelSnap()
    }

    const handleWheel = (event: WheelEvent) => {
      if (reducedMotionRef.current) {
        handleWheelStepLocked(event)
      } else {
        handleWheelContinuous(event)
      }
    }

    window.addEventListener("wheel", handleWheel, { passive: false })

    // --------------------------------------------------------------- scroll
    const snapToNearest = () => {
      const metrics = metricsRef.current
      const scrollY = window.scrollY
      const lastStepY = metrics.top + LAST_INDEX * metrics.step
      if (scrollY < metrics.top - 0.5 || scrollY > lastStepY + 0.5) return
      if (draggingRef.current) return

      const raw = clamp(
        (scrollY - metrics.top) / Math.max(metrics.step, 1),
        0,
        LAST_INDEX,
      )
      const nearest = clamp(Math.round(raw), 0, LAST_INDEX)
      const state = springRef.current

      state.vel = 0
      state.target = nearest
      wheelTargetRef.current = nearest
      setActiveState(nearest)
      syncScrollToStep(nearest)
      startLoop()
    }

    const scheduleSnap = () => {
      window.clearTimeout(snapTimerRef.current)
      snapTimerRef.current = window.setTimeout(snapToNearest, SCROLL_SETTLE_MS)
    }

    const handleScroll = () => {
      const metrics = metricsRef.current
      const scrollY = window.scrollY
      const lastStepY = metrics.top + LAST_INDEX * metrics.step
      const inTravel = scrollY >= metrics.top - 1 && scrollY <= lastStepY + 1
      const now = performance.now()

      if (Math.abs(scrollY - lastScrollYRef.current) > 0.5) {
        lastScrollYRef.current = scrollY
        lastScrollMoveAtRef.current = now
      }

      if (now < syncGuardUntilRef.current) return

      if (!inTravel) {
        // Outside the pinned travel: the page is in the Hero or in Help.
        if (scrollY < metrics.top - 1) {
          const state = springRef.current
          if (activeRef.current !== 0 || Math.abs(state.pos - 0) > 0.001) {
            setActiveState(0)
            state.pos = 0
            state.vel = 0
            state.target = 0
            state.settled = true
            stopLoop()
            applyProgress(0)
          }
        } else if (scrollY > lastStepY + 1) {
          const state = springRef.current
          if (activeRef.current !== LAST_INDEX) {
            setActiveState(LAST_INDEX)
            state.pos = LAST_INDEX
            state.vel = 0
            state.target = LAST_INDEX
            state.settled = true
            stopLoop()
            applyProgress(LAST_INDEX)
          }
        }
        return
      }

      // Native scroll inside the pinned range (scrollbar, keyboard, assistive
      // tech) scrubs the stack continuously, then settles on the nearest step.
      const raw = clamp(
        (scrollY - metrics.top) / Math.max(metrics.step, 1),
        0,
        LAST_INDEX,
      )
      const state = springRef.current
      const targetScrollY = Math.round(metrics.top + state.target * metrics.step)
      if (!state.settled && Math.abs(scrollY - targetScrollY) <= 1) {
        return
      }
      stopLoop()
      state.pos = raw
      state.vel = 0
      state.target = raw
      state.settled = true
      applyProgress(raw)
      setActiveState(Math.round(raw))
      scheduleSnap()
    }

    window.addEventListener("scroll", handleScroll, { passive: true })

    // --------------------------------------------------------------- resize
    let resizeRaf = 0
    const handleResize = () => {
      if (resizeRaf) return
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = 0
        window.clearTimeout(snapTimerRef.current)
        measure({ sync: true })
      })
    }

    window.addEventListener("resize", handleResize)
    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(stage)
    resizeObserver.observe(track)

    // ------------------------------------------------------- mouse pointer drag
    let mouseDrag: MouseDragState | null = null

    const handleReelClickCapture = (event: MouseEvent) => {
      if (!suppressClickRef.current) return
      event.preventDefault()
      event.stopPropagation()
      suppressClickRef.current = false
    }

    reel.addEventListener("click", handleReelClickCapture, true)
    const preventNativeDrag = (event: DragEvent) => event.preventDefault()
    reel.addEventListener("dragstart", preventNativeDrag)

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return
      if (draggingRef.current) return
      mouseDrag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originProgress: springRef.current.pos,
        dragging: false,
        ignored: false,
        lastT: performance.now(),
        velocity: 0,
      }
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (!mouseDrag || event.pointerId !== mouseDrag.pointerId) return
      if (mouseDrag.ignored) return

      const dx = event.clientX - mouseDrag.startX
      const dy = event.clientY - mouseDrag.startY

      if (!mouseDrag.dragging) {
        if (Math.abs(dx) < DRAG_START_PX && Math.abs(dy) < DRAG_START_PX) return
        if (Math.abs(dx) > Math.abs(dy)) {
          mouseDrag.ignored = true
          return
        }
        mouseDrag.dragging = true
        mouseDrag.originProgress = springRef.current.pos
        mouseDrag.startY = event.clientY
        mouseDrag.lastT = performance.now()
        mouseDrag.velocity = 0
        draggingRef.current = true
        stage.classList.add("is-dragging")
        try {
          reel.setPointerCapture(mouseDrag.pointerId)
        } catch {
          // ignore unsupported capture
        }
        stopLoop()
      }

      event.preventDefault()

      const now = performance.now()
      const dt = Math.max((now - mouseDrag.lastT) / 1000, 0.001)
      const metrics = metricsRef.current
      const state = springRef.current
      const previous = state.pos
      const next = clamp(
        mouseDrag.originProgress - (event.clientY - mouseDrag.startY) / metrics.stepY,
        -0.06,
        LAST_INDEX + 0.06,
      )

      mouseDrag.velocity = mouseDrag.velocity * 0.65 + ((next - previous) / dt) * 0.35
      mouseDrag.lastT = now

      state.pos = next
      state.target = next
      state.vel = 0
      applyProgress(next)
      setActiveState(Math.round(next))
    }

    const finishMouseDrag = (event: PointerEvent) => {
      if (!mouseDrag || event.pointerId !== mouseDrag.pointerId) return
      const drag = mouseDrag
      mouseDrag = null
      if (!drag.dragging) return

      try {
        if (reel.hasPointerCapture(drag.pointerId)) {
          reel.releasePointerCapture(drag.pointerId)
        }
      } catch {
        // ignore
      }

      const now = performance.now()
      const velocity =
        event.type === "pointercancel" || now - drag.lastT > 120
          ? 0
          : drag.velocity
      releaseDrag(
        velocity,
        event.type === "pointercancel",
        drag.originProgress,
      )
    }

    reel.addEventListener("pointerdown", handlePointerDown)
    window.addEventListener("pointermove", handlePointerMove, { passive: false })
    window.addEventListener("pointerup", finishMouseDrag)
    window.addEventListener("pointercancel", finishMouseDrag)

    // ------------------------------------------------------- image hover
    // Pointer-tracked parallax + subtle perspective tilt on the active
    // card's media. Fully ref/RAF driven (no React re-renders), mouse and
    // fine-pointer only, disabled under reduced motion. Transforms are
    // applied to the inner media/img so they never fight the card
    // transforms written by applyProgress.
    const fineHoverQuery = window.matchMedia(
      "(hover: hover) and (pointer: fine)",
    )
    const hover = {
      raf: 0,
      media: null as HTMLElement | null,
      img: null as HTMLElement | null,
      x: 0,
      y: 0,
      s: 1.001,
      tx: 0,
      ty: 0,
      ts: 1.001,
      last: 0,
    }

    const clearHoverStyles = () => {
      if (hover.media) hover.media.style.transform = ""
      if (hover.img) {
        hover.img.style.transform = ""
        hover.img.style.transition = ""
      }
      hover.media = null
      hover.img = null
    }

    const applyHover = () => {
      if (hover.media) {
        hover.media.style.transform = `perspective(950px) rotateX(${(-hover.y * 3.2).toFixed(3)}deg) rotateY(${(hover.x * 4.2).toFixed(3)}deg) scale(${(1 + (hover.s - 1.001) * 0.35).toFixed(4)})`
      }
      if (hover.img) {
        hover.img.style.transform = `translate3d(${(hover.x * -12).toFixed(2)}px, ${(hover.y * -8).toFixed(2)}px, 0) scale(${hover.s.toFixed(4)})`
      }
    }

    const hoverTick = (now: number) => {
      hover.raf = 0
      const dt = Math.min(Math.max(now - hover.last, 0), 64)
      hover.last = now
      const ease = 1 - Math.exp(-dt / 110)
      hover.x += (hover.tx - hover.x) * ease
      hover.y += (hover.ty - hover.y) * ease
      hover.s += (hover.ts - hover.s) * ease
      const settled =
        Math.abs(hover.tx - hover.x) < 0.002 &&
        Math.abs(hover.ty - hover.y) < 0.002 &&
        Math.abs(hover.ts - hover.s) < 0.002
      if (settled) {
        hover.x = hover.tx
        hover.y = hover.ty
        hover.s = hover.ts
        if (hover.tx === 0 && hover.ty === 0) {
          clearHoverStyles()
        } else {
          applyHover()
        }
        return
      }
      applyHover()
      hover.raf = window.requestAnimationFrame(hoverTick)
    }

    const scheduleHover = () => {
      if (!hover.raf) {
        hover.last = performance.now()
        hover.raf = window.requestAnimationFrame(hoverTick)
      }
    }

    const resetHoverTarget = () => {
      if (!hover.media) return
      hover.tx = 0
      hover.ty = 0
      hover.ts = 1.001
      scheduleHover()
    }

    const handleHoverMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || draggingRef.current) return
      if (!fineHoverQuery.matches || reducedMotionRef.current) return

      const target =
        event.target instanceof Element
          ? event.target.closest(".projects-card-link")
          : null
      if (!target) {
        resetHoverTarget()
        return
      }

      const media = target.querySelector<HTMLElement>(".projects-card-media")
      if (!media) return
      const img = target.querySelector<HTMLElement>(".projects-card-image")

      if (hover.media !== media) {
        clearHoverStyles()
        hover.media = media
        hover.img = img
        hover.x = 0
        hover.y = 0
        hover.s = 1.001
        if (img) img.style.transition = "none"
      }

      const rect = media.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      hover.tx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1)
      hover.ty = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1)
      hover.ts = img ? 1.08 : 1.001
      scheduleHover()
    }

    reel.addEventListener("pointermove", handleHoverMove, { passive: true })
    reel.addEventListener("pointerleave", resetHoverTarget)

    // ------------------------------------------------------------- touch swipe
    let touchDrag: TouchDragState | null = null

    const findTouch = (list: TouchList, id: number) => {
      for (let i = 0; i < list.length; i += 1) {
        const item = list.item(i)
        if (item && item.identifier === id) return item
      }
      return null
    }

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        touchDrag = null
        return
      }

      const target = event.target instanceof Element ? event.target : null
      if (target?.closest("button, .projects-info-link")) {
        touchDrag = null
        return
      }

      const metrics = metricsRef.current
      const scrollY = window.scrollY
      const lastStepY = metrics.top + LAST_INDEX * metrics.step
      if (scrollY < metrics.top - 1 || scrollY > lastStepY + 1) {
        touchDrag = null
        return
      }

      const touch = event.touches.item(0)
      if (!touch) return
      touchDrag = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        originProgress: springRef.current.pos,
        originY: touch.clientY,
        direction: "pending",
        lastT: performance.now(),
        velocity: 0,
      }
    }

    const handleTouchMove = (event: TouchEvent) => {
      if (!touchDrag) return
      const touch = findTouch(event.touches, touchDrag.id)
      if (!touch) return

      const dy = touch.clientY - touchDrag.startY
      const dx = touch.clientX - touchDrag.startX

      if (touchDrag.direction === "ignore" || touchDrag.direction === "exit") {
        return
      }

      if (touchDrag.direction === "pending") {
        if (Math.abs(dy) < SWIPE_DECIDE_PX && Math.abs(dx) < SWIPE_DECIDE_PX) {
          const outward =
            (dy > 0 && activeRef.current <= 0) ||
            (dy < 0 && activeRef.current >= LAST_INDEX)
          if (!outward && event.cancelable) event.preventDefault()
          return
        }

        if (Math.abs(dx) > Math.abs(dy)) {
          touchDrag.direction = "ignore"
          return
        }

        const movingUp = dy < 0
        if (
          (movingUp && activeRef.current >= LAST_INDEX) ||
          (!movingUp && activeRef.current <= 0)
        ) {
          // Swiping outward at either end hands control back to the page.
          touchDrag.direction = "exit"
          return
        }

        touchDrag.direction = "claimed"
        touchDrag.originProgress = springRef.current.pos
        touchDrag.originY = touch.clientY
        touchDrag.lastT = performance.now()
        touchDrag.velocity = 0
        draggingRef.current = true
        stopLoop()
      }

      if (touchDrag.direction !== "claimed") return
      if (event.cancelable) event.preventDefault()

      const now = performance.now()
      const dt = Math.max((now - touchDrag.lastT) / 1000, 0.001)
      const metrics = metricsRef.current
      const state = springRef.current
      const previous = state.pos
      const next = clamp(
        touchDrag.originProgress - (touch.clientY - touchDrag.originY) / metrics.stepY,
        -0.06,
        LAST_INDEX + 0.06,
      )

      touchDrag.velocity = touchDrag.velocity * 0.65 + ((next - previous) / dt) * 0.35
      touchDrag.lastT = now

      state.pos = next
      state.target = next
      state.vel = 0
      applyProgress(next)
      setActiveState(Math.round(next))
    }

    const finishTouchDrag = (event: TouchEvent) => {
      if (!touchDrag) return
      const drag = touchDrag
      touchDrag = null
      if (drag.direction !== "claimed") return

      if (event.cancelable) event.preventDefault()
      const now = performance.now()
      const velocity =
        event.type === "touchcancel" || now - drag.lastT > 120 ? 0 : drag.velocity
      releaseDrag(velocity, event.type === "touchcancel", drag.originProgress)
    }

    stage.addEventListener("touchstart", handleTouchStart, { passive: true })
    stage.addEventListener("touchmove", handleTouchMove, { passive: false })
    stage.addEventListener("touchend", finishTouchDrag, { passive: false })
    stage.addEventListener("touchcancel", finishTouchDrag, { passive: false })

    // --------------------------------------------------------------- cleanup
    return () => {
      motionQuery.removeEventListener("change", handleMotionChange)
      window.removeEventListener("wheel", handleWheel)
      window.removeEventListener("scroll", handleScroll)
      window.removeEventListener("resize", handleResize)
      window.clearTimeout(snapTimerRef.current)
      window.clearTimeout(wheelSnapTimerRef.current)
      window.clearTimeout(wheelUnlockTimerRef.current)
      window.clearTimeout(suppressClickTimerRef.current)
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf)
      resizeObserver.disconnect()
      stopLoop()

      reel.removeEventListener("click", handleReelClickCapture, true)
      reel.removeEventListener("dragstart", preventNativeDrag)
      reel.removeEventListener("pointerdown", handlePointerDown)
      reel.removeEventListener("pointermove", handleHoverMove)
      reel.removeEventListener("pointerleave", resetHoverTarget)
      if (hover.raf) window.cancelAnimationFrame(hover.raf)
      clearHoverStyles()
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", finishMouseDrag)
      window.removeEventListener("pointercancel", finishMouseDrag)

      stage.removeEventListener("touchstart", handleTouchStart)
      stage.removeEventListener("touchmove", handleTouchMove)
      stage.removeEventListener("touchend", finishTouchDrag)
      stage.removeEventListener("touchcancel", finishTouchDrag)

      draggingRef.current = false
      touchDrag = null
      mouseDrag = null
    }
  }, [
    applyProgress,
    goToStep,
    measure,
    scheduleWheelUnlock,
    setActiveState,
    startLoop,
    stopLoop,
    syncScrollToStep,
  ])

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const target = event.target as HTMLElement | null
    if (target?.closest("input, textarea, select, [contenteditable='true']")) return

    let next: number | null = null
    switch (event.key) {
      case "ArrowDown":
      case "PageDown":
        next = activeRef.current + 1
        break
      case "ArrowUp":
      case "PageUp":
        next = activeRef.current - 1
        break
      case "Home":
        next = 0
        break
      case "End":
        next = LAST_INDEX
        break
      default:
        return
    }

    if (next === null) return
    const clamped = clamp(next, 0, LAST_INDEX)
    if (clamped === activeRef.current) return
    event.preventDefault()
    goToStep(clamped)
  }

  const currentProject = projects[Math.min(activeIndex, TOTAL - 1)]!

  return (
    <section
      id="work"
      ref={sectionRef}
      className="projects"
      aria-labelledby="projects-heading"
      onKeyDown={handleKeyDown}
    >
      {/* Track height lives in WorkCarousel.css (--projects-steps): one
          extra step beyond the projects creates the pinned final-screen
          scroll distance that Skills reveals over (see .skills-section). */}
      <div ref={trackRef} className="projects-track">
        <div
          ref={stageRef}
          className="projects-stage"
          role="region"
          aria-roledescription="carousel"
          aria-label="Selected projects"
        >
          <h2 id="projects-heading" className="projects-sr">
            Selected work
          </h2>

          <div className="projects-words" aria-hidden="true">
            {projects.map((project, index) => (
              <span
                key={project.slug}
                ref={(element) => {
                  wordRefs.current[index] = element
                }}
                className="projects-word"
              >
                {project.title}
              </span>
            ))}
          </div>

          <div className="projects-edges" aria-hidden="true" />

          <div className="projects-topbar">
            <p className="projects-eyebrow projects-meta">Selected work</p>
            <p className="projects-counter projects-meta" aria-hidden="true">
              <span className="projects-counter-current">
                {padTwo(activeIndex + 1)}
              </span>
              <span className="projects-counter-sep">/</span>
              <span className="projects-counter-total">{TOTAL_LABEL}</span>
            </p>
          </div>

          <div ref={reelRef} className="projects-reel">
            {projects.map((project, index) => {
              const isActive = index === activeIndex
              const [primaryTag, secondaryTag] = splitCategory(project.category)

              return (
                <article
                  key={project.slug}
                  ref={(element) => {
                    cardRefs.current[index] = element
                  }}
                  className={`projects-card${isActive ? " is-active" : ""}`}
                  aria-hidden={!isActive}
                  inert={!isActive}
                  data-project={project.slug}
                >
                  <span
                    className="projects-bracket projects-bracket--tl"
                    aria-hidden="true"
                  />
                  <span
                    className="projects-bracket projects-bracket--br"
                    aria-hidden="true"
                  />
                  <span
                    className="projects-card-tag projects-card-tag--tl projects-meta"
                    aria-hidden="true"
                  >
                    {primaryTag}
                  </span>
                  {secondaryTag ? (
                    <span
                      className="projects-card-tag projects-card-tag--br projects-meta"
                      aria-hidden="true"
                    >
                      {secondaryTag}
                    </span>
                  ) : null}

                  <CardMedia project={project} index={index} />
                </article>
              )
            })}
          </div>

          <div className="projects-detail">
            <div className="projects-info" aria-label="Project information">
              {projects.map((project, index) => {
                const isActive = index === activeIndex
                const stateClass = isActive
                  ? " is-active"
                  : index < activeIndex
                    ? " is-before"
                    : " is-after"
                const metaLine = [project.date, project.status]
                  .filter(Boolean)
                  .join(" · ")

                return (
                  <article
                    key={project.slug}
                    className={`projects-info-item${stateClass}`}
                    aria-hidden={!isActive}
                    inert={!isActive}
                  >
                    <p className="projects-info-kicker projects-meta">
                      {project.id} — {project.category ?? "Project"}
                    </p>
                    <h3 className="projects-info-title">{project.title}</h3>
                    <p className="projects-info-desc">{project.description}</p>
                    {metaLine ? (
                      <p className="projects-info-date projects-meta">
                        {metaLine}
                      </p>
                    ) : null}
                    {project.link ? (
                      <a
                        className="projects-info-link projects-meta"
                        href={project.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        tabIndex={isActive ? 0 : -1}
                      >
                        <span>Open project</span>
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M4.5 11.5 11.5 4.5M6 4.5h5.5V10" />
                        </svg>
                      </a>
                    ) : null}
                  </article>
                )
              })}
            </div>

            <div className="projects-controls">
              <button
                type="button"
                className="projects-arrow"
                onClick={() => goToStep(activeIndex - 1)}
                disabled={activeIndex <= 0}
                aria-label="Previous project"
              >
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M9.5 3.5 5 8l4.5 4.5" />
                </svg>
                <span>Prev</span>
              </button>
              <button
                type="button"
                className="projects-arrow"
                onClick={() => goToStep(activeIndex + 1)}
                disabled={activeIndex >= LAST_INDEX}
                aria-label="Next project"
              >
                <span>Next</span>
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6.5 3.5 11 8l-4.5 4.5" />
                </svg>
              </button>
            </div>
          </div>

          <nav className="projects-index" aria-label="Project index">
            <ol className="projects-index-list">
              {projects.map((project, index) => {
                const isActive = index === activeIndex
                return (
                  <li key={project.slug}>
                    <button
                      type="button"
                      className={`projects-index-item${isActive ? " is-active" : ""}`}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => goToStep(index)}
                    >
                      <span className="projects-index-name">{project.title}</span>
                      <span className="projects-index-tail" aria-hidden="true">
                        <span className="projects-index-type">
                          {splitCategory(project.category)[0]}
                        </span>
                        <span className="projects-index-bars" />
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </nav>

          <p className="projects-sr" aria-live="polite" aria-atomic="true">
            {`Project ${currentProject.id} of ${TOTAL_LABEL}: ${currentProject.title}, ${currentProject.category ?? "Project"}`}
          </p>
        </div>
      </div>
    </section>
  )
}

type CardMediaProps = {
  project: (typeof projects)[number]
  index: number
}

function CardMedia({ project, index }: CardMediaProps) {
  const image = project.image ? (
    <img
      className="projects-card-image"
      src={project.image.src}
      alt={project.image.alt || `${project.title} project preview`}
      draggable={false}
      loading="eager"
      decoding="async"
      fetchPriority={index === 0 ? "high" : "auto"}
    />
  ) : (
    <span className="projects-card-fallback" aria-hidden="true">
      {project.title}
    </span>
  )

  if (!project.link) {
    return (
      <span className="projects-card-media" aria-label={`${project.title} preview`}>
        {image}
      </span>
    )
  }

  return (
    <a
      className="projects-card-link"
      href={project.link}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${project.title} project (opens in a new tab)`}
      draggable={false}
    >
      <span className="projects-card-media">
        {image}
        <span className="projects-card-open" aria-hidden="true">
          <span className="projects-card-open-label projects-meta">
            Open project
          </span>
          <svg
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4.5 11.5 11.5 4.5M6 4.5h5.5V10" />
          </svg>
        </span>
      </span>
    </a>
  )
}

export default ProjectShowcase
