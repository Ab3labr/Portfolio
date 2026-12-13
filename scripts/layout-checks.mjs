#!/usr/bin/env node
/**
 * Layout regression checks for the portfolio.
 *
 * Drives a headless Chrome instance over the DevTools protocol using Node's
 * built-in WebSocket, so it needs no dependencies and no browser download.
 *
 *   node scripts/layout-checks.mjs [url]
 *
 * Exits non-zero when any check fails. Run it against the dev server.
 */
import { spawn } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { existsSync, readFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

const TARGET_URL = process.argv[2] ?? process.env.CHECK_URL ?? null
const PORT = Number(process.env.CHECK_PORT ?? 9333)
const APP_PORT = Number(process.env.APP_PORT ?? process.env.PORT ?? 0)

const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  path.join(process.env.LOCALAPPDATA ?? "", "Google\\Chrome\\Application\\chrome.exe"),
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]

class Session {
  static async connect(url) {
    const socket = new WebSocket(url)
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true })
      socket.addEventListener("error", () => reject(new Error(`Cannot open ${url}`)), {
        once: true,
      })
    })

    const session = new Session(socket)
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data)
      if (message.id && session.pending.has(message.id)) {
        const { resolve, reject } = session.pending.get(message.id)
        session.pending.delete(message.id)
        if (message.error) reject(new Error(message.error.message))
        else resolve(message.result)
        return
      }
      if (message.method) {
        session.listeners.get(message.method)?.forEach((fn) => fn(message.params))
      }
    })
    return session
  }

  constructor(socket) {
    this.socket = socket
    this.nextId = 0
    this.pending = new Map()
    this.listeners = new Map()
  }

  send(method, params = {}) {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return
        reject(new Error(`CDP ${method} timed out after 20s`))
      }, 20000)
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value) },
        reject: (error) => { clearTimeout(timer); reject(error) },
      })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  on(method, fn) {
    const list = this.listeners.get(method) ?? []
    list.push(fn)
    this.listeners.set(method, list)
  }

  waitFor(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), timeout)
      this.on(method, (params) => {
        clearTimeout(timer)
        resolve(params)
      })
    })
  }

  close() {
    this.socket.close()
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function findPageTarget() {
  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const targets = await response.json()
      const page = targets.find((target) => target.type === "page")
      if (page?.webSocketDebuggerUrl) return page
    } catch {
      // Chrome is still starting.
    }
    await sleep(200)
  }
  throw new Error("Chrome did not expose a page target")
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

/**
 * Every project panel must be exactly as wide as the reel stage. The reel
 * travel is computed from stage.clientWidth, so a panel sized with 100vw
 * (which includes the scrollbar) leaves a sliver of the previous panel
 * visible at the end of the reel.
 */
const frameFitsStage = `(() => {
  const stage = document.querySelector('.project-reel-stage')
  const frames = [...document.querySelectorAll('.project-frame')]
  if (!stage || frames.length === 0) return { ok: false, detail: 'reel not found' }
  const stageWidth = stage.clientWidth
  const widths = frames.map((frame) => Math.round(frame.getBoundingClientRect().width * 10) / 10)
  const overflow = widths.map((width) => Math.round((width - stageWidth) * 10) / 10)
  return {
    ok: widths.every((width) => Math.abs(width - stageWidth) <= 1),
    detail: { stageWidth, widths, overflow },
  }
})()`

/**
 * The reel must move continuously with scroll: no frozen stretches while the
 * pin is engaged, no catch-up jumps, and the same mapping in both directions.
 */
const reelContinuous = `(async () => {
  const reel = document.querySelector('.project-reel')
  const track = document.querySelector('.project-reel-track')
  const stage = document.querySelector('.project-reel-stage')
  if (!reel || !track || !stage) return { ok: false, detail: 'reel not found' }
  document.documentElement.style.scrollBehavior = 'auto'
  const readX = () => {
    const value = getComputedStyle(track).transform
    return !value || value === 'none' ? 0 : new DOMMatrixReadOnly(value).m41
  }
  const top = Math.round(reel.getBoundingClientRect().top + scrollY)
  const span = reel.offsetHeight - innerHeight
  const expected = (track.scrollWidth - stage.clientWidth) / span
  const step = 50
  const sweep = async (from, to) => {
    const direction = Math.sign(to - from)
    const rows = []
    for (let y = from; direction > 0 ? y <= to : y >= to; y += step * direction) {
      window.scrollTo(0, y)
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      rows.push([scrollY, readX()])
    }
    return rows
  }
  const analyse = (rows, direction) => {
    const ratios = []
    let stalls = 0
    let reversals = 0
    let jumps = 0
    const expectedSign = -direction
    for (let i = 1; i < rows.length; i += 1) {
      const dy = rows[i][0] - rows[i - 1][0]
      const dx = rows[i][1] - rows[i - 1][1]
      if (dy === 0) continue
      const ratio = Math.abs(dx / dy)
      ratios.push(ratio)
      if (ratio < 0.02) stalls += 1
      // The track must keep moving the same way the page scrolls: down means
      // the track slides left, up means it slides right.
      if (Math.abs(dx) > 0.01 && Math.sign(dx) !== expectedSign) reversals += 1
      if (ratio > expected * 1.5) jumps += 1
    }
    const sorted = [...ratios].sort((a, b) => a - b)
    return {
      samples: rows.length,
      stalls,
      reversals,
      jumps,
      ratioMin: +(sorted[0] ?? 0).toFixed(3),
      ratioMax: +(sorted[sorted.length - 1] ?? 0).toFixed(3),
    }
  }
  const forward = analyse(await sweep(top, top + span), 1)
  const backward = analyse(await sweep(top + span, top), -1)

  // Entry and exit must be seamless and repeatable: the same scroll offset
  // always yields the same translate, before the pin nothing moves, and past
  // the end nothing overshoots or shifts.
  const sampleAt = async (y) => {
    window.scrollTo(0, y)
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return { y: Math.round(scrollY), x: readX(), stageHeight: stage.offsetHeight, docWidth: document.documentElement.scrollWidth }
  }
  const travel = track.scrollWidth - stage.clientWidth
  const boundary = []
  for (const y of [0, top - 600, top, top + step, top - 600, top, top + span - 1, top + span + 600, top + span]) {
    boundary.push(await sampleAt(Math.max(0, Math.round(y))))
  }
  window.scrollTo(0, 0)
  const near = (a, b) => Math.abs(a - b) <= 1.5
  const beforePin = boundary.slice(0, 3).every((row) => near(row.x, 0))
  const repeatable = near(boundary[2].x, boundary[5].x) && near(boundary[1].x, boundary[4].x)
  const afterPin = boundary.slice(6).every((row) => near(row.x, -travel))
  const noShift = boundary.every((row) => row.stageHeight === stage.offsetHeight)
  const noOverflow = boundary.every((row) => row.docWidth <= innerWidth)

  const tolerance = expected * 0.15
  const smooth = (result) =>
    result.stalls === 0 &&
    result.reversals === 0 &&
    result.jumps === 0 &&
    result.ratioMin >= expected - tolerance &&
    result.ratioMax <= expected + tolerance
  return {
    ok: smooth(forward) && smooth(backward) && beforePin && repeatable && afterPin && noShift && noOverflow,
    detail: { expectedRatio: +expected.toFixed(3), forward, backward, beforePin, repeatable, afterPin, noShift, noOverflow },
  }
})()`

/**
 * The project media must never collide with the caption block beneath it.
 * Short viewports are the stress case.
 */
const mediaClearsCaption = `(() => {
  const frames = [...document.querySelectorAll('.project-frame')]
  const rows = frames.map((frame) => {
    const media = frame.querySelector('.project-media-asset, .media-placeholder')
    const caption = frame.querySelector('.project-panel-heading')
    if (!media || !caption) return null
    const mediaBox = media.getBoundingClientRect()
    const captionBox = caption.getBoundingClientRect()
    return {
      project: frame.querySelector('.project-title')?.textContent?.trim() ?? '?',
      mediaBottom: Math.round(mediaBox.bottom),
      captionTop: Math.round(captionBox.top),
      overlap: Math.round(captionBox.top - mediaBox.bottom),
    }
  }).filter(Boolean)
  if (rows.length === 0) return { ok: false, detail: 'no media/caption pairs' }
  return { ok: rows.every((row) => row.overlap >= 0), detail: rows }
})()`

/**
 * The #about anchor must land where the About composition is legible, not
 * where it has already faded out.
 */
const aboutAnchorShowsAbout = `(() => {
  const layer = document.querySelector('.about-transition-layer')
  const title = document.querySelector('#about-title')
  const copy = document.querySelector('.about-transition-support')
  if (!layer || !title) return { ok: false, detail: 'about layer not found' }
  const box = title.getBoundingClientRect()
  const copyBox = copy?.getBoundingClientRect()
  const opacity = Number(getComputedStyle(layer).opacity)
  const introduction = document.querySelector('.about-transition-introduction')
  const introductionOpacity = introduction ? Number(getComputedStyle(introduction).opacity) : 0
  return {
    ok:
      opacity > 0.99 &&
      introductionOpacity > 0.99 &&
      box.width > 0 &&
      box.top >= 0 &&
      box.bottom <= window.innerHeight &&
      !!copyBox && copyBox.top < window.innerHeight && copyBox.bottom > 0,
    detail: {
      scrollY: Math.round(window.scrollY),
      opacity,
      introductionOpacity,
      titleTop: Math.round(box.top),
      titleBottom: Math.round(box.bottom),
      copyTop: copyBox ? Math.round(copyBox.top) : null,
      viewportHeight: window.innerHeight,
    },
  }
})()`

/**
 * A section signal counts as revealed only when it is both marked visible and
 * actually painted inside its clipping ancestor.
 */
const signalReveals = (label) => `(() => {
  const signals = [...document.querySelectorAll('.section-signal')]
  const signal = signals.find((node) => node.textContent.includes(${JSON.stringify(label)}))
  if (!signal) return { ok: false, detail: 'signal not found' }
  const box = signal.getBoundingClientRect()
  let clip = { top: 0, bottom: window.innerHeight }
  for (let node = signal.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.overflow !== 'visible' || style.overflowY !== 'visible') {
      const rect = node.getBoundingClientRect()
      clip = { top: Math.max(clip.top, rect.top), bottom: Math.min(clip.bottom, rect.bottom) }
    }
  }
  const visibleHeight = Math.max(0, Math.min(box.bottom, clip.bottom) - Math.max(box.top, clip.top))
  return {
    ok: signal.classList.contains('is-visible') && visibleHeight >= box.height - 0.5 && box.height > 0,
    detail: {
      revealed: signal.classList.contains('is-visible'),
      height: Math.round(box.height),
      visibleHeight: Math.round(visibleHeight),
      top: Math.round(box.top),
      clipBottom: Math.round(clip.bottom),
    },
  }
})()`

/**
 * The floating nav must be opaque enough that page content cannot be read
 * through it while scrolling.
 */
const navHidesContent = `(() => {
  const nav = document.querySelector('.floating-nav')
  if (!nav) return { ok: false, detail: 'nav not found' }
  const style = getComputedStyle(nav)
  const alpha = (() => {
    const match = style.backgroundColor.match(/rgba?\\(([^)]+)\\)/)
    if (!match) return 1
    const parts = match[1].split(',').map((part) => Number(part.trim()))
    return parts.length === 4 ? parts[3] : 1
  })()
  const blurs = style.backdropFilter !== 'none' && style.backdropFilter !== ''
  return {
    ok: blurs || alpha >= 0.97,
    detail: { background: style.backgroundColor, alpha, backdropFilter: style.backdropFilter },
  }
})()`

const noHorizontalOverflow = `(() => {
  const width = document.documentElement.scrollWidth
  return {
    ok: width <= window.innerWidth,
    detail: { scrollWidth: width, innerWidth: window.innerWidth },
  }
})()`

/** Below 560px the pins are disabled: About must simply stack and be legible. */
const mobileStacks = `(async () => {
  const deadline = Date.now() + 5000
  while (!document.querySelector('.about-transition-layer')) {
    if (Date.now() >= deadline) return { ok: false, detail: 'Timed out waiting for the about layer to mount' }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  const stage = document.querySelector('.hero-about-stage')
  const transition = document.querySelector('.hero-about-transition')
  const layer = document.querySelector('.about-transition-layer')
  const copy = ['.about-transition-greeting', '.about-transition-introduction', '.about-transition-support', '.about-transition-facts']
    .map((selector) => document.querySelector(selector))
  const opacities = copy.map((node) => (node ? Number(getComputedStyle(node).opacity) : -1))
  const reelStage = document.querySelector('.project-reel-stage')
  const track = document.querySelector('.project-reel-track')
  const stageStyle = getComputedStyle(stage)
  return {
    ok:
      stageStyle.position === 'relative' &&
      Math.abs(parseFloat(stageStyle.height) - transition.offsetHeight) <= 2 &&
      Number(getComputedStyle(layer).opacity) === 1 &&
      opacities.every((value) => value === 1) &&
      getComputedStyle(reelStage).position === 'relative' &&
      getComputedStyle(track).transform === 'none' &&
      document.documentElement.scrollWidth <= innerWidth,
    detail: {
      stagePosition: stageStyle.position,
      stageHeight: stageStyle.height,
      transitionHeight: transition.offsetHeight,
      layerOpacity: Number(getComputedStyle(layer).opacity),
      opacities,
      reelStagePosition: getComputedStyle(reelStage).position,
      trackTransform: getComputedStyle(track).transform,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth,
    },
  }
})()`

/**
 * The About composition must be readable for a meaningful stretch of scroll:
 *   - every piece of copy fully composed for at least 0.6 viewport of scroll,
 *   - the portrait completely still while that copy is readable,
 *   - the composition still opaque when the pin releases (natural handoff),
 *   - the Hero never competes with the About copy.
 */
const aboutReadingInterval = `(async () => {
  const deadline = Date.now() + 5000
  while (!document.querySelector('.hero-about-transition')) {
    if (Date.now() >= deadline) return { ok: false, detail: 'Timed out waiting for .hero-about-transition to mount' }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  const transition = document.querySelector('.hero-about-transition')
  const portrait = document.querySelector('.portrait-card--animated')
  const layer = document.querySelector('.about-transition-layer')
  document.documentElement.style.scrollBehavior = 'auto'
  const distance = transition.offsetHeight - innerHeight
  const steps = 80
  const rows = []
  for (let step = 0; step <= steps; step += 1) {
    window.scrollTo({ top: Math.round((distance * step) / steps), behavior: 'instant' })
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const style = getComputedStyle(transition)
    const box = portrait.getBoundingClientRect()
    rows.push({
      y: Math.round(scrollY),
      hero: Number(style.getPropertyValue('--hero-opacity')),
      greeting: Number(style.getPropertyValue('--greeting-opacity')),
      introduction: Number(style.getPropertyValue('--introduction-opacity')),
      supporting: Number(style.getPropertyValue('--supporting-opacity')),
      about: Number(style.getPropertyValue('--about-opacity')),
      layer: Number(getComputedStyle(layer).opacity),
      rotation: Number(style.getPropertyValue('--portrait-rotation').replace('deg', '')),
      portraitTop: Math.round(box.top),
      portraitLeft: Math.round(box.left),
    })
  }
  window.scrollTo({ top: 0, behavior: 'instant' })

  const copy = (row) => Math.max(row.greeting, row.introduction, row.supporting)
  const readable = rows.filter(
    (row) => row.greeting >= 0.999 && row.introduction >= 0.999 && row.supporting >= 0.999 && row.layer >= 0.999,
  )
  const first = readable[0]
  const last = readable[readable.length - 1]
  const readablePx = first && last ? last.y - first.y : 0
  const drift = readable.length
    ? Math.max(...readable.map((row) => Math.max(
        Math.abs(row.portraitTop - first.portraitTop),
        Math.abs(row.portraitLeft - first.portraitLeft),
      )))
    : 999
  const rotationSettled = readable.every((row) => Math.abs(row.rotation - 180) < 0.5)
  const layerAtRelease = rows[rows.length - 1].layer
  // A viewport where the hero is gone and the About copy is not yet present
  // would read as a blank frame between the two sections.
  const blankSamples = rows.filter(
    (row) => row.hero < 0.05 && copy(row) < 0.05 && row.layer < 0.05,
  ).length
  const competing = rows.filter((row) => row.hero > 0.5 && copy(row) > 0.5).length

  return {
    ok:
      readablePx >= innerHeight * 0.6 &&
      drift <= 2 &&
      rotationSettled &&
      layerAtRelease > 0.99 &&
      blankSamples === 0 &&
      competing === 0,
    detail: {
      scrollDistance: Math.round(distance),
      readablePx: Math.round(readablePx),
      readableViewports: +(readablePx / innerHeight).toFixed(2),
      readableFrom: first ? +(first.y / distance).toFixed(2) : null,
      readableTo: last ? +(last.y / distance).toFixed(2) : null,
      portraitDriftPx: Math.round(drift),
      rotationSettled,
      layerOpacityAtRelease: +layerAtRelease.toFixed(3),
      blankSamples,
      competingSamples: competing,
    },
  }
})()`

/**
 * A section signal must sit inside whatever clips its section, otherwise the
 * reveal animation can never be seen (and can never even fire).
 */
const signalInsideSection = (label) => `(() => {
  const signal = [...document.querySelectorAll('.section-signal')].find((node) => node.textContent.includes(${JSON.stringify(label)}))
  if (!signal) return { ok: false, detail: 'signal not found' }
  const box = signal.getBoundingClientRect()
  let clip = null
  for (let node = signal.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    if (style.overflow !== 'visible' || style.overflowY !== 'visible') {
      clip = node.getBoundingClientRect()
      break
    }
  }
  if (!clip) return { ok: true, detail: 'no clipping ancestor' }
  return {
    ok: box.top >= clip.top - 0.5 && box.bottom <= clip.bottom + 0.5,
    detail: {
      signalTop: Math.round(box.top),
      signalBottom: Math.round(box.bottom),
      clipTop: Math.round(clip.top),
      clipBottom: Math.round(clip.bottom),
      outsideBy: Math.round(box.bottom - clip.bottom),
    },
  }
})()`

/** Character proximity must still respond to pointer movement. */
const proximityResponds = `(() => {
  const chars = [...document.querySelectorAll('.proximity-char')]
  const touched = chars.filter((c) => {
    const v = c.style.getPropertyValue('--proximity')
    return v !== '' && v !== '0'
  })
  return {
    ok: touched.length > 0,
    detail: {
      chars: chars.length,
      touched: touched.length,
      max: Math.max(0, ...chars.map((c) => Number(c.style.getPropertyValue('--proximity') || 0))),
    },
  }
})()`

/** Contact entries: exact order, working external links, consistent structure. */
const contactEntries = `(async () => {
  const deadline = Date.now() + 5000
  while (!document.querySelector('.contact-link')) {
    if (Date.now() >= deadline) return { ok: false, detail: 'Timed out waiting for .contact-link to mount' }
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  const expectedOrder = ['01 — EMAIL', '02 — GITHUB', '03 — LINKEDIN', '04 — BEHANCE']
  const items = [...document.querySelectorAll('.contact-link')].map((anchor) => ({
    label: (anchor.querySelector('.contact-link-label')?.textContent ?? '').replace(/\\s+/g, ' ').trim(),
    href: anchor.href,
    target: anchor.target,
    rel: anchor.rel,
    hasIcon: !!anchor.querySelector('.contact-link-icon svg'),
    hasArrow: !!anchor.querySelector('.contact-link-arrow svg'),
  }))
  const orderOk = items.length === expectedOrder.length && expectedOrder.every((label, i) => items[i]?.label === label)
  const linksOk = items.every((item) => {
    if (!item.hasIcon || !item.hasArrow) return false
    if (item.href.startsWith('mailto:')) return true
    return item.href.startsWith('http') && item.target === '_blank' && /noopener|noreferrer/.test(item.rel)
  })
  const requiredHrefs = [
    'mailto:itsabel08@gmail.com',
    'https://www.linkedin.com/in/abel-abraham-2993b1274/',
    'https://www.behance.net/abelabraham4',
  ]
  const preservedOk = requiredHrefs.every((href) => items.some((item) => item.href === href))
  return {
    ok: orderOk && linksOk && preservedOk,
    detail: { orderOk, linksOk, preservedOk, count: items.length, order: items.map((i) => i.label), items },
  }
})()`

/**
 * The Hero and the About composition must not carry bottom-centre section
 * markers. Only the two mid-page transitions (03 WORK, 04 CONTACT) may remain.
 */
const heroHasNoSectionMarkers = `(async () => {
  const mountDeadline = Date.now() + 5000
  while (!document.querySelector('.hero-about-transition')) {
    if (Date.now() < mountDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 25))
    } else {
      return { ok: false, detail: 'Timed out waiting for .hero-about-transition to mount' }
    }
  }
  const inHero = [...document.querySelectorAll('.hero-about-transition .section-signal')]
  const all = [...document.querySelectorAll('.section-signal')]
  const texts = all.map((node) => node.textContent.replace(/\\s+/g, ' ').trim())
  return {
    ok: inHero.length === 0 && all.length === 2 && !texts.some((text) => /ABOUT|SKILLS/.test(text)),
    detail: { markersInHeroOrAbout: inHero.length, remainingSignals: texts },
  }
})()`

const checks = [
  { name: "reel: panel width matches stage", viewport: [1000, 700], run: frameFitsStage },
  { name: "reel: continuous movement, both directions", viewport: [1000, 700], run: reelContinuous },
  { name: "reel: media clears caption (700px tall)", viewport: [1000, 700], run: mediaClearsCaption },
  { name: "reel: media clears caption (600px tall)", viewport: [1000, 600], run: mediaClearsCaption },
  { name: "reel: media clears caption (1440x900)", viewport: [1440, 900], run: mediaClearsCaption },
  { name: "hero: no section markers in hero or about", viewport: [1000, 700], run: heroHasNoSectionMarkers },
  { name: "signal: 03 WORK is painted inside its section", viewport: [1000, 700], run: signalInsideSection("WORK") },
  { name: "proximity: characters respond to pointer", viewport: [1000, 700], pointerTo: "#hero-title", run: proximityResponds },
  { name: "nav: hides content behind it", viewport: [1000, 700], run: navHidesContent },
  { name: "contact: required order and working external links", viewport: [1000, 700], run: contactEntries },
  { name: "layout: no horizontal overflow (375px)", viewport: [375, 812], run: noHorizontalOverflow },
  { name: "layout: no horizontal overflow (1000px)", viewport: [1000, 700], run: noHorizontalOverflow },
  { name: "about: reading interval is long and stable", viewport: [1000, 700], run: aboutReadingInterval },
  { name: "about: reading interval is long and stable (1902x877)", viewport: [1902, 877], run: aboutReadingInterval },
  { name: "about: reading interval is long and stable (tablet 768x1024)", viewport: [768, 1024], run: aboutReadingInterval },
  { name: "mobile: pins release, about stacks, reel stacks", viewport: [390, 844], run: mobileStacks },
]

/* ------------------------------------------------------------------ */
/* Runner                                                              */
/* ------------------------------------------------------------------ */

const chromePath = CHROME_CANDIDATES.find((candidate) => candidate && existsSync(candidate))
if (!chromePath) {
  console.error("No Chrome binary found. Set CHROME_PATH or install Chrome.")
  process.exit(2)
}

async function waitForApp(url, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // still booting
    }
    await sleep(300)
  }
  throw new Error(`App server did not answer at ${url}`)
}

/** An ephemeral port keeps the harness from colliding with the environment's own dev server. */
function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

/**
 * Guard against attaching to a different app on the requested port: compare the
 * served <title> with this repo's index.html. A silent mismatch would make every
 * DOM check fail for the wrong reason.
 */
async function assertServesThisApp(url) {
  const sourceTitle = /<title>([^<]*)<\/title>/i.exec(
    readFileSync(path.join(process.cwd(), "index.html"), "utf8"),
  )?.[1]
  if (!sourceTitle) return
  const html = await (await fetch(url)).text()
  if (!html.includes(sourceTitle)) {
    throw new Error(
      `Server at ${url} is not this app (expected <title>${sourceTitle}</title>). Refusing to run checks against the wrong page.`,
    )
  }
}

let appServer = null
let appUrl = TARGET_URL
if (!appUrl) {
  const port = APP_PORT || (await findFreePort())
  appUrl = `http://127.0.0.1:${port}/`
  appServer = spawn(
    process.execPath,
    [
      path.join("node_modules", "vite", "bin", "vite.js"),
      "--port",
      String(port),
      "--strictPort",
      "--host",
      "127.0.0.1",
    ],
    { stdio: "ignore" },
  )
  await waitForApp(appUrl)
}
await assertServesThisApp(appUrl)

const profileDir = await mkdtemp(path.join(tmpdir(), "layout-checks-"))
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-timer-throttling",
    "--force-device-scale-factor=1",
    "about:blank",
  ],
  { stdio: "ignore" },
)

const watchdog = setTimeout(() => {
  console.error("\nHarness timed out after 240s.")
  chrome.kill()
  appServer?.kill()
  process.exit(3)
}, 240000)

let session
const failures = []
const pageErrors = []

try {
  const target = await findPageTarget()
  session = await Session.connect(target.webSocketDebuggerUrl)
  await session.send("Page.enable")
  await session.send("Runtime.enable")

  const evaluate = async (expression) => {
    const result = await session.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? "evaluate failed")
    }
    return result.result.value
  }

  session.on("Runtime.exceptionThrown", (params) => {
    pageErrors.push(params.exceptionDetails?.exception?.description ?? "exception")
  })
  session.on("Runtime.consoleAPICalled", (params) => {
    if (params.type === "warning" || params.type === "error") {
      pageErrors.push(
        `${params.type}: ${(params.args ?? []).map((arg) => arg.value ?? arg.description ?? "").join(" ").slice(0, 200)}`,
      )
    }
  })
  session.on("Log.entryAdded", (params) => {
    if (params.entry.level === "error") pageErrors.push(params.entry.text)
  })
  await session.send("Log.enable")

  const setViewport = async (width, height) => {
    await session.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width <= 560,
    })
  }

  const load = async (url) => {
    const loaded = session.waitFor("Page.loadEventFired").catch(() => null)
    await session.send("Page.navigate", { url })
    await loaded
    if (process.env.CHECK_DEBUG === "1") console.error(`    [load] navigated`)
    await evaluate(`Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 3000))]).then(() => true)`)
    await evaluate(`Promise.race([
      Promise.all(
        Array.from(document.images).map((image) => {
          if (image.complete) return true
          return new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true })
            image.addEventListener('error', resolve, { once: true })
          })
        }),
      ),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]).then(() => true)`)
    await sleep(900)
    const state = await evaluate(`({
      url: location.href,
      title: document.title,
      rootChildren: document.getElementById('root')?.childElementCount ?? -1,
      bodyLength: document.body.innerText.length,
      bodyText: document.body.innerText.slice(0, 200).replace(/\\s+/g, ' '),
      scripts: [...document.scripts].length,
    })`)
    if (process.env.CHECK_DEBUG === "1") {
      console.log(`      page state: ${JSON.stringify(state)}`)
    }
  }

  console.log(`\nLayout checks against ${appUrl}\n`)


  if (process.env.CHECK_PROBE === "about") {
    await setViewport(1000, 700)
    await load(appUrl)
    const distance = await evaluate(
      `(() => { const t = document.querySelector('.hero-about-transition'); return t ? t.offsetHeight - innerHeight : 0 })()`,
    )
    console.log(`about scroll distance: ${distance}px`)
    const rows = []
    for (let step = 0; step <= 20; step += 1) {
      const progress = step / 20
      await evaluate(`window.scrollTo(0, ${Math.round(distance * progress)})`)
      await sleep(200)
      rows.push(
        await evaluate(`(() => {
          const t = document.querySelector('.hero-about-transition')
          const cs = getComputedStyle(t)
          const stage = document.querySelector('.hero-about-stage').getBoundingClientRect()
          const portrait = document.querySelector('.portrait-card--animated').getBoundingClientRect()
          const title = document.querySelector('#about-title').getBoundingClientRect()
          const support = document.querySelector('.about-transition-support').getBoundingClientRect()
          const skills = document.querySelector('.skills-section').getBoundingClientRect()
          return {
            p: ${progress.toFixed(2)},
            y: Math.round(scrollY),
            about: Number(cs.getPropertyValue('--about-opacity') || 1),
            intro: Number(cs.getPropertyValue('--introduction-opacity') || 0),
            support: Number(cs.getPropertyValue('--supporting-opacity') || 0),
            portraitTop: Math.round(portrait.top),
            portraitBottom: Math.round(portrait.bottom),
            portraitH: Math.round(portrait.height),
            clipped: portrait.top < stage.top - 0.5 || portrait.bottom > stage.bottom + 0.5,
            titleTop: Math.round(title.top),
            supportBottom: Math.round(support.bottom),
            skillsTop: Math.round(skills.top),
          }
        })()`),
      )
    }
    for (const row of rows) console.log(JSON.stringify(row))
    session.close()
    chrome.kill()
    appServer?.kill()
    process.exit(0)
  }

  if (process.env.CHECK_PROBE === "reel") {
    await setViewport(1000, 700)
    await load(appUrl)
    const geometry = await evaluate(`(() => {
      const track = document.querySelector('.project-reel-track')
      const reel = document.querySelector('.project-reel')
      const stage = document.querySelector('.project-reel-stage')
      if (!track || !reel || !stage) return null
      document.documentElement.style.scrollBehavior = 'auto'
      return {
        reelTop: Math.round(reel.getBoundingClientRect().top + scrollY),
        span: reel.offsetHeight - innerHeight,
        stageHeight: stage.offsetHeight,
        panelWidth: stage.clientWidth,
        horizontalTravel: track.scrollWidth - stage.clientWidth,
        cssScrollDistance: getComputedStyle(reel).getPropertyValue('--reel-scroll-distance').trim(),
      }
    })()`)
    if (!geometry) {
      console.log("reel not found")
      session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
    }
    const sweep = (from, to, step) => evaluate(`(async () => {
      const track = document.querySelector('.project-reel-track')
      const readX = () => {
        const value = getComputedStyle(track).transform
        return !value || value === 'none' ? 0 : new DOMMatrixReadOnly(value).m41
      }
      const rows = []
      for (let y = ${from}; ${step} > 0 ? y <= ${to} : y >= ${to}; y += ${step}) {
        window.scrollTo(0, Math.round(y))
        const start = performance.now()
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        rows.push([scrollY, readX(), performance.now() - start])
      }
      return rows
    })()`)
    const startY = geometry.reelTop
    const endY = geometry.reelTop + geometry.span
    const forward = await sweep(startY, endY, 40)
    const backward = await sweep(endY, startY, -40)

    const analyse = (rows) => {
      const ratios = []
      const staticRuns = []
      let run = 0
      let maxDx = 0
      for (let i = 1; i < rows.length; i += 1) {
        const dy = Math.abs(rows[i][0] - rows[i - 1][0])
        const dx = Math.abs(rows[i][1] - rows[i - 1][1])
        if (dy === 0) continue
        ratios.push(dx / dy)
        maxDx = Math.max(maxDx, dx)
        if (dx < 0.05) run += dy
        else if (run) { staticRuns.push(run); run = 0 }
      }
      if (run) staticRuns.push(run)
      const sorted = [...ratios].sort((a, b) => a - b)
      const dts = rows.slice(1).map((row) => row[2]).sort((a, b) => a - b)
      const pct = (list, p) => list[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0
      return {
        samples: rows.length,
        stalledSamples: ratios.filter((ratio) => ratio < 0.05).length,
        maxDxPerFrame: +maxDx.toFixed(1),
        ratioP05: +pct(sorted, 0.05).toFixed(3),
        ratioP50: +pct(sorted, 0.5).toFixed(3),
        ratioP95: +pct(sorted, 0.95).toFixed(3),
        staticRuns,
        frameMsP50: +pct(dts, 0.5).toFixed(1),
        frameMsP95: +pct(dts, 0.95).toFixed(1),
        frameMsMax: +dts[dts.length - 1].toFixed(1),
      }
    }
    console.log(JSON.stringify({
      ...geometry,
      forward: analyse(forward),
      backward: analyse(backward),
      backwardMonotonic: backward.every((row, i) => i === 0 || row[1] >= backward[i - 1][1] - 0.01),
      ...(process.env.CHECK_FULL === "1" ? { forwardSeries: forward.slice(0, 60) } : {}),
    }, null, 2))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }

  if (process.env.CHECK_PROBE === "pacing") {
    await setViewport(1000, 700)
    await load(appUrl)
    const report = await evaluate(`(async () => {
      const transition = document.querySelector('.hero-about-transition')
      if (!transition) return { error: 'transition not found' }
      const stage = document.querySelector('.hero-about-stage')
      const portrait = document.querySelector('.portrait-card--animated')
      const title = document.querySelector('#about-title')
      const support = document.querySelector('.about-transition-support')
      const greeting = document.querySelector('.about-transition-greeting')
      const skills = document.querySelector('.skills-section')
      document.documentElement.style.scrollBehavior = 'auto'
      const distance = transition.offsetHeight - innerHeight
      const rows = []
      for (let step = 0; step <= 100; step += 1) {
        const y = Math.round((distance * step) / 100)
        window.scrollTo(0, y)
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const style = getComputedStyle(transition)
        const portraitBox = portrait.getBoundingClientRect()
        const titleBox = title.getBoundingClientRect()
        rows.push({
          p: step / 100,
          y,
          hero: +Number(style.getPropertyValue('--hero-opacity')).toFixed(3),
          gre: +Number(style.getPropertyValue('--greeting-opacity')).toFixed(3),
          intro: +Number(style.getPropertyValue('--introduction-opacity')).toFixed(3),
          sup: +Number(style.getPropertyValue('--supporting-opacity')).toFixed(3),
          about: +Number(style.getPropertyValue('--about-opacity')).toFixed(3),
          pRot: +Number(style.getPropertyValue('--portrait-rotation').replace('deg','')).toFixed(1),
          pTop: Math.round(portraitBox.top),
          tTop: Math.round(titleBox.top),
          skillsTop: Math.round(skills.getBoundingClientRect().top),
        })
      }
      const readable = rows.filter((row) => row.intro >= 0.999 && row.sup >= 0.999 && row.gre >= 0.999 && row.about >= 0.999)
      const staticRows = readable.filter((row, i, list) => i === 0 || (row.tTop === list[i-1].tTop && row.pTop === list[i-1].pTop && row.pRot === list[i-1].pRot))
      const windowPx = readable.length ? readable[readable.length - 1].y - readable[0].y : 0
      return {
        distance,
        firstReadable: readable[0] ?? null,
        lastReadable: readable[readable.length - 1] ?? null,
        readableScrollPx: windowPx,
        readableViewportFraction: +(windowPx / innerHeight).toFixed(2),
        staticSamples: staticRows.length,
        fadeOutSamples: rows.filter((row) => row.about < 0.999 && row.about > 0.001).length,
        rows: ${
          process.env.CHECK_FULL === "1"
            ? "rows"
            : "rows.filter((row) => Math.round(row.p * 100) % 5 === 0 || row.p === 0.72 || row.p === 0.9)"
        },
      }
    })()`)
    console.log(JSON.stringify(report, null, 2))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }


  if (process.env.CHECK_PROBE === "shots") {
    const [shotWidth, shotHeight] = (process.env.SHOTS_VIEWPORT ?? "1440x900")
      .split("x")
      .map(Number)
    const outDir = process.env.SHOTS_DIR ?? path.join(tmpdir(), "portfolio-shots")
    const tag = process.env.SHOTS_TAG ?? "run"
    await mkdir(outDir, { recursive: true })
    await setViewport(shotWidth, shotHeight)
    await load(appUrl)

    const targets = await evaluate(`(async () => {
      const transition = document.querySelector('.hero-about-transition')
      const reel = document.querySelector('.project-reel')
      const contact = document.getElementById('contact')
      if (!transition || !reel) return null
      document.documentElement.style.scrollBehavior = 'auto'
      const transitionDistance = transition.offsetHeight - innerHeight
      const reelTop = Math.round(reel.getBoundingClientRect().top + scrollY)
      const reelSpan = reel.offsetHeight - innerHeight
      return {
        names: ['hero', 'depart', 'image', 'about', 'exit', 'reel-start', 'reel-2', 'reel-3', 'reel-end', 'contact'],
        targets: [
          0,
          Math.round(transitionDistance * 0.3),
          Math.round(transitionDistance * 0.55),
          Math.round(transitionDistance * 0.75),
          Math.round(transitionDistance * 0.97),
          reelTop,
          Math.round(reelTop + reelSpan * 0.33),
          Math.round(reelTop + reelSpan * 0.66),
          Math.round(reelTop + reelSpan),
          contact ? Math.round(contact.getBoundingClientRect().top + scrollY) : null,
        ],
        metrics: {
          viewport: [innerWidth, innerHeight],
          transitionDistance,
          reelTop,
          reelSpan,
          documentHeight: document.documentElement.scrollHeight,
        },
      }
    })()`)
    if (!targets) {
      console.log("page not mounted")
      session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
    }

    for (let index = 0; index < targets.names.length; index += 1) {
      const y = targets.targets[index]
      if (y === null) continue
      await evaluate(`window.scrollTo(0, ${y})`)
      await sleep(450)
      const shot = await session.send("Page.captureScreenshot", { format: "png" })
      const file = path.join(outDir, `${tag}-${shotWidth}x${shotHeight}-${targets.names[index]}.png`)
      await writeFile(file, Buffer.from(shot.data, "base64"))
      console.log(file)
    }
    console.log(JSON.stringify(targets.metrics, null, 2))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }


  if (process.env.CHECK_PROBE === "framestats") {
    const [shotWidth, shotHeight] = (process.env.SHOTS_VIEWPORT ?? "1440x900")
      .split("x")
      .map(Number)
    const outDir = process.env.SHOTS_DIR ?? path.join(tmpdir(), "portfolio-shots")
    const tag = process.env.SHOTS_TAG ?? "run"
    await mkdir(outDir, { recursive: true })
    await setViewport(shotWidth, shotHeight)
    await load(appUrl)

    const targets = await evaluate(`(() => {
      const transition = document.querySelector('.hero-about-transition')
      const reel = document.querySelector('.project-reel')
      const contact = document.getElementById('contact')
      if (!transition || !reel) return null
      document.documentElement.style.scrollBehavior = 'auto'
      const pinned = getComputedStyle(document.querySelector('.hero-about-stage')).position === 'sticky'
      const distance = pinned ? transition.offsetHeight - innerHeight : transition.offsetHeight
      const reelTop = Math.round(reel.getBoundingClientRect().top + scrollY)
      const reelSpan = reel.offsetHeight - innerHeight
      return {
        pinned,
        names: pinned
          ? ['hero', 'depart', 'image', 'about', 'exit', 'reel-start', 'reel-2', 'reel-3', 'reel-end', 'contact']
          : ['hero', 'about', 'reel-1', 'reel-2', 'reel-end', 'contact'],
        targets: pinned
          ? [
              0,
              Math.round(distance * 0.3),
              Math.round(distance * 0.55),
              Math.round(distance * 0.75),
              Math.round(distance * 0.97),
              reelTop,
              Math.round(reelTop + reelSpan * 0.33),
              Math.round(reelTop + reelSpan * 0.66),
              Math.round(reelTop + reelSpan),
              contact ? Math.round(contact.getBoundingClientRect().top + scrollY) : null,
            ]
          : [
              0,
              (() => {
                const anchor = document.getElementById('about')
                return anchor ? Math.round(anchor.getBoundingClientRect().top + scrollY) : 0
              })(),
              reelTop,
              Math.round(reelTop + reelSpan * 0.5),
              Math.round(reelTop + reelSpan),
              contact ? Math.round(contact.getBoundingClientRect().top + scrollY) : null,
            ],
      }
    })()`)
    if (!targets) {
      console.log("page not mounted")
      session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
    }

    const stats = []
    for (let index = 0; index < targets.names.length; index += 1) {
      const y = targets.targets[index]
      if (y === null) continue
      await evaluate(`window.scrollTo(0, ${y})`)
      await sleep(500)
      const shot = await session.send("Page.captureScreenshot", { format: "png" })
      await writeFile(
        path.join(outDir, `${tag}-${shotWidth}x${shotHeight}-${targets.names[index]}.png`),
        Buffer.from(shot.data, "base64"),
      )
      const pixels = await evaluate(`(async () => {
        const image = new Image()
        image.src = 'data:image/png;base64,${shot.data}'
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0)
        const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
        const at = (x, y) => {
          const offset = (y * width + x) * 4
          return [data[offset], data[offset + 1], data[offset + 2]]
        }
        const background = at(2, 2)
        const stride = 3
        const bands = [0, 0, 0]
        const totals = [0, 0, 0]
        let dark = 0
        let colored = 0
        let total = 0
        let sum = 0
        let sumSquares = 0
        for (let y = 0; y < height; y += stride) {
          const band = Math.min(2, Math.floor((y / height) * 3))
          for (let x = 0; x < width; x += stride) {
            const [r, g, b] = at(x, y)
            const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
            const chroma = Math.max(r, g, b) - Math.min(r, g, b)
            totals[band] += 1
            total += 1
            sum += luma
            sumSquares += luma * luma
            if (luma < 140) {
              dark += 1
              bands[band] += 1
            }
            if (chroma > 20 && luma < 235) colored += 1
          }
        }
        const mean = sum / total
        return {
          size: [width, height],
          darkRatio: +(dark / total).toFixed(4),
          colorRatio: +(colored / total).toFixed(4),
          lumaStdDev: +Math.sqrt(Math.max(sumSquares / total - mean * mean, 0)).toFixed(1),
          bandDark: bands.map((value, i) => +(value / Math.max(totals[i], 1)).toFixed(4)),
        }
      })()`)
      const facts = await evaluate(`(() => {
        const read = (selector) => {
          const node = document.querySelector(selector)
          if (!node) return null
          const box = node.getBoundingClientRect()
          return {
            opacity: +(Number(getComputedStyle(node).opacity)).toFixed(3),
            visible: box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight,
            top: Math.round(box.top),
          }
        }
        return {
          y: Math.round(scrollY),
          hero: read('.hero-transition-layer'),
          portrait: read('.portrait-card--animated'),
          greeting: read('.about-transition-greeting'),
          title: read('.about-transition-introduction'),
          support: read('.about-transition-support'),
          facts: read('.about-transition-facts'),
          frameOpacity: ['.project-frame'].map((selector) => {
            const node = document.querySelector(selector)
            return node ? +(Number(getComputedStyle(node).opacity)).toFixed(2) : null
          })[0],
          trackX: (() => {
            const value = getComputedStyle(document.querySelector('.project-reel-track')).transform
            return !value || value === 'none' ? 0 : Math.round(new DOMMatrixReadOnly(value).m41)
          })(),
        }
      })()`)
      stats.push({ name: targets.names[index], ...pixels, ...facts })
    }
    for (const row of stats) console.log(JSON.stringify({ viewport: `${shotWidth}x${shotHeight}`, ...row }))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }


  if (process.env.CHECK_PROBE === "smooth") {
    await setViewport(1000, 700)
    await load(appUrl)
    const report = await evaluate(`(async () => {
      const reel = document.querySelector('.project-reel')
      const track = document.querySelector('.project-reel-track')
      document.documentElement.style.scrollBehavior = 'auto'
      const readX = () => {
        const value = getComputedStyle(track).transform
        return !value || value === 'none' ? 0 : new DOMMatrixReadOnly(value).m41
      }
      const top = Math.round(reel.getBoundingClientRect().top + scrollY)
      const span = reel.offsetHeight - innerHeight
      const travel = track.scrollWidth - track.parentElement.clientWidth
      const expectedAt = (y) => -Math.min(Math.max((y - top) / span, 0), 1) * travel
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const run = async (from, to, frames) => {
        window.scrollTo(0, Math.round(from))
        await frame()
        const rows = []
        for (let index = 0; index <= frames; index += 1) {
          window.scrollTo(0, Math.round(from + ((to - from) * index) / frames))
          await frame()
          rows.push([scrollY, readX()])
        }
        return rows
      }
      const analyse = (rows, direction) => {
        let reversals = 0
        let stalls = 0
        let maxDx = 0
        let maxError = 0
        const ratios = []
        for (let i = 1; i < rows.length; i += 1) {
          const dy = rows[i][0] - rows[i - 1][0]
          const dx = rows[i][1] - rows[i - 1][1]
          if (dy === 0) { stalls += 1; continue }
          if (Math.abs(dx) > 0.01 && Math.sign(dx) !== -direction) reversals += 1
          maxDx = Math.max(maxDx, Math.abs(dx))
          ratios.push(Math.abs(dx / dy))
        }
        for (const [y, x] of rows) {
          maxError = Math.max(maxError, Math.abs(x - expectedAt(y)))
        }
        ratios.sort((a, b) => a - b)
        return {
          frames: rows.length,
          stalls,
          reversals,
          maxDxPerFrame: +maxDx.toFixed(2),
          maxErrorPx: +maxError.toFixed(2),
          ratioMin: +(ratios[0] ?? 0).toFixed(3),
          ratioMax: +(ratios[ratios.length - 1] ?? 0).toFixed(3),
          range: [Math.round(rows[0][0]), Math.round(rows[rows.length - 1][0])],
        }
      }
      const start = top + 400
      const end = top + 1600
      const result = {}
      for (const [name, frames] of [['slow', 240], ['normal', 90], ['fast', 20]]) {
        result[name] = {
          forward: analyse(await run(start, end, frames), 1),
          backward: analyse(await run(end, start, frames), -1),
        }
      }
      window.scrollTo(0, 0)
      return result
    })()`)
    console.log(JSON.stringify(report, null, 2))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }

  if (process.env.CHECK_PROBE === "resize") {
    const viewports = [
      [1902, 877],
      [1440, 900],
      [1280, 800],
      [1000, 700],
      [768, 1024],
      [390, 844],
      [1440, 900],
    ]
    await setViewport(1440, 900)
    await load(appUrl)
    const results = []
    for (const [width, height] of viewports) {
      await setViewport(width, height)
      await sleep(900)
      const row = await evaluate(`(async () => {
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        document.documentElement.style.scrollBehavior = 'auto'
        const transition = document.querySelector('.hero-about-transition')
        const stage = document.querySelector('.hero-about-stage')
        const reel = document.querySelector('.project-reel')
        const track = document.querySelector('.project-reel-track')
        const title = document.querySelector('.about-transition-introduction')
        const support = document.querySelector('.about-transition-support')
        const pinned = getComputedStyle(stage).position === 'sticky'
        const distance = transition.offsetHeight - innerHeight
        let reading = null
        if (pinned) {
          window.scrollTo(0, Math.round(distance * 0.72))
          await frame()
          reading = {
            progress: +(-transition.getBoundingClientRect().top / Math.max(distance, 1)).toFixed(3),
            titleOpacity: +Number(getComputedStyle(title).opacity).toFixed(2),
            supportOpacity: +Number(getComputedStyle(support).opacity).toFixed(2),
            rotation: getComputedStyle(transition).getPropertyValue('--portrait-rotation').trim(),
          }
        }
        const reelTop = Math.round(reel.getBoundingClientRect().top + scrollY)
        const span = reel.offsetHeight - innerHeight
        const stacked = getComputedStyle(track).transform === 'none'
        let reelMid = null
        if (!stacked) {
          const travel = track.scrollWidth - reel.querySelector('.project-reel-stage').clientWidth
          window.scrollTo(0, Math.round(reelTop + span * 0.5))
          await frame()
          const value = getComputedStyle(track).transform
          const x = !value || value === 'none' ? 0 : new DOMMatrixReadOnly(value).m41
          reelMid = { x: +x.toFixed(2), expected: +(-travel * 0.5).toFixed(2), error: +Math.abs(x + travel * 0.5).toFixed(2) }
        }
        window.scrollTo(0, 0)
        await frame()
        return {
          viewport: [innerWidth, innerHeight],
          pinned,
          transitionDistance: pinned ? Math.round(distance) : null,
          anchorVar: getComputedStyle(transition).getPropertyValue('--about-anchor-top').trim(),
          reading,
          stacked,
          reelSpan: span,
          reelMid,
          scrollWidth: document.documentElement.scrollWidth,
          overflow: document.documentElement.scrollWidth > innerWidth,
        }
      })()`)
      results.push(row)
    }
    for (const row of results) console.log(JSON.stringify(row))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }

  if (process.env.CHECK_PROBE === "reduced") {
    await setViewport(1440, 900)
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    })
    await load(appUrl)
    const row = await evaluate(`(() => {
      const transition = document.querySelector('.hero-about-transition')
      const stage = document.querySelector('.hero-about-stage')
      const track = document.querySelector('.project-reel-track')
      const reelStage = document.querySelector('.project-reel-stage')
      const copy = ['.about-transition-greeting', '.about-transition-introduction', '.about-transition-support', '.about-transition-facts']
        .map((selector) => +Number(getComputedStyle(document.querySelector(selector)).opacity).toFixed(2))
      return {
        mediaMatches: matchMedia('(prefers-reduced-motion: reduce)').matches,
        transitionHeight: transition.offsetHeight,
        stagePosition: getComputedStyle(stage).position,
        stageHeight: Math.round(stage.getBoundingClientRect().height),
        aboutCopyOpacity: copy,
        reelStagePosition: getComputedStyle(reelStage).position,
        trackTransform: getComputedStyle(track).transform,
        transitionTransform: getComputedStyle(document.querySelector('.about-transition-layer')).transform,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth,
      }
    })()`)
    await session.send("Emulation.setEmulatedMedia", { features: [] })
    console.log(JSON.stringify(row, null, 2))
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }

  if (process.env.CHECK_PROBE === "anchor") {
    await setViewport(1000, 700)
    await load(`${appUrl}?check=${Date.now()}#about`)
    for (const delay of [0, 100, 300, 600, 1000, 1500]) {
      await sleep(delay === 0 ? 0 : 100)
      console.log(JSON.stringify(await evaluate(`(() => {
        const t = document.querySelector('.hero-about-transition')
        const a = document.getElementById('about')
        return {
          afterMs: ${delay},
          scrollY: Math.round(scrollY),
          aboutTop: a ? Math.round(a.getBoundingClientRect().top + scrollY) : null,
          anchorTopVar: t?.style.getPropertyValue('--about-anchor-top') ?? null,
          transitionH: t?.offsetHeight ?? null,
          transitionTop: Math.round(t?.getBoundingClientRect().top ?? 0),
          progress: t ? +(-t.getBoundingClientRect().top / Math.max(t.offsetHeight - innerHeight, 1)).toFixed(3) : null,
          aboutOpacity: t ? t.style.getPropertyValue('--about-opacity') : null,
          scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
        }
      })()`)))
    }
    session.close(); chrome.kill(); appServer?.kill(); process.exit(0)
  }
  if (process.env.CHECK_PROBE === "signals") {
    await setViewport(1000, 700)
    await load(appUrl)
    const info = await evaluate(`(() => {
      const section = document.querySelector('.skills-section')
      const signal = [...document.querySelectorAll('.section-signal')].find((n) => n.textContent.includes('WORK'))
      const rect = signal.getBoundingClientRect()
      const sectionRect = section.getBoundingClientRect()
      return {
        sectionBottom: Math.round(sectionRect.bottom),
        signalTop: Math.round(rect.top),
        signalBottom: Math.round(rect.bottom),
        transform: getComputedStyle(signal).transform,
        sectionOverflow: getComputedStyle(section).overflow,
        signalOffsetBottom: Math.round(sectionRect.bottom - rect.bottom),
        docHeight: document.documentElement.scrollHeight,
      }
    })()`)
    console.log(JSON.stringify(info, null, 2))
    session.close()
    chrome.kill()
    appServer?.kill()
    process.exit(0)
  }

  for (const check of checks) {
    const [width, height] = check.viewport
    await setViewport(width, height)
    const cacheBuster = check.hash ? `?check=${Date.now()}` : ""
    await load(`${appUrl}${cacheBuster}${check.hash ?? ""}`)
    if (!check.hash) {
      // Each check assumes it starts at the top; Chrome otherwise restores the
      // scroll offset left behind by the previous check.
      await evaluate(`window.scrollTo(0, 0)`)
      await sleep(120)
    }

    if (check.pointerTo) {
      // React may mount a few frames after Page.loadEventFired; poll for the
      // target so a slow mount cannot silently skip the pointer dispatch.
      let point = null
      for (let attempt = 0; attempt < 40 && !point; attempt += 1) {
        point = await evaluate(`(() => {
          const node = document.querySelector(${JSON.stringify(check.pointerTo)})
          if (!node) return null
          const rect = node.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) return null
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        })()`)
        if (!point) await sleep(100)
      }
      if (point) {
        await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5, buttons: 0 })
        await sleep(150)
        await session.send("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: Math.round(point.x),
          y: Math.round(point.y),
          buttons: 0,
        })
        await sleep(450)
      }
    }

    if (check.scrollTo) {
      await evaluate(`(() => {
        const nodes = [...document.querySelectorAll('.section-signal')]
        const node = nodes.find((item) => item.textContent.includes(${JSON.stringify(check.scrollTo)}))
        node?.scrollIntoView({ block: 'center' })
        return !!node
      })()`)
      await sleep(900)
    }

    let outcome = await evaluate(check.run)
    if (!outcome.ok && check.retryReload) {
      // Re-run on a fresh navigation; hash scrolling + scroll restoration can race.
      await load(`${appUrl}?check=${Date.now()}${check.hash ?? ""}`)
      await sleep(500)
      outcome = await evaluate(check.run)
    }
    const label = `${outcome.ok ? "PASS" : "FAIL"}  ${check.name}  (${width}x${height})`
    console.log(label)
    if (outcome.ok && process.env.CHECK_DEBUG === "1") {
      console.log(`      ${JSON.stringify(outcome.detail)}`)
    }
    if (!outcome.ok) {
      console.log(`      ${JSON.stringify(outcome.detail)}`)
      failures.push(check.name)
    }
  }
} catch (error) {
  console.error(`\nHarness error: ${error.message}`)
  process.exitCode = 2
} finally {
  clearTimeout(watchdog)
  session?.close()
  chrome.kill()
  appServer?.kill()
  await rm(profileDir, { recursive: true, force: true }).catch(() => {})
}

if (pageErrors.length > 0 && process.env.CHECK_DEBUG === "1") {
  console.log(`\nPage console output:\n  ${pageErrors.slice(0, 10).join("\n  ")}`)
}

if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed.\n`)
  process.exitCode = 1
} else if (process.exitCode !== 2) {
  console.log("\nAll checks passed.\n")
}



















