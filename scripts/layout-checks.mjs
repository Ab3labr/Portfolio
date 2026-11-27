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
import { mkdtemp, rm } from "node:fs/promises"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const TARGET_URL = process.argv[2] ?? process.env.CHECK_URL ?? null
const PORT = Number(process.env.CHECK_PORT ?? 9333)
const APP_PORT = Number(process.env.APP_PORT ?? 8443)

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

/**
 * The About sequence must keep moving. A long stretch of scroll where nothing
 * on screen changes reads as a dead zone before Skills arrives.
 */
const aboutKeepsMoving = `(async () => {
  const transition = document.querySelector('.hero-about-transition')
  if (!transition) return { ok: false, detail: 'about transition not found' }
  const distance = transition.offsetHeight - innerHeight
  document.documentElement.style.scrollBehavior = 'auto'
  const frames = 40
  const signatures = []
  for (let step = 0; step <= frames; step += 1) {
    window.scrollTo({ top: Math.round((distance * step) / frames), behavior: 'instant' })
    await new Promise((resolve) => setTimeout(resolve, 60))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const style = getComputedStyle(transition)
    const portrait = document.querySelector('.portrait-card--animated').getBoundingClientRect()
    signatures.push([
      Math.round(portrait.top),
      style.getPropertyValue('--hero-opacity').trim(),
      style.getPropertyValue('--hero-offset').trim(),
      style.getPropertyValue('--hero-meta-offset').trim(),
      style.getPropertyValue('--portrait-rotation').trim(),
      style.getPropertyValue('--portrait-x').trim(),
      style.getPropertyValue('--portrait-y').trim(),
      Math.round(portrait.top),
      Math.round(portrait.left),
      style.getPropertyValue('--about-opacity').trim(),
      style.getPropertyValue('--introduction-opacity').trim(),
      style.getPropertyValue('--supporting-opacity').trim(),
      style.getPropertyValue('--greeting-opacity').trim(),
    ].join('|'))
  }
  let longest = 0
  let runStart = 0
  for (let index = 1; index <= signatures.length; index += 1) {
    if (index === signatures.length || signatures[index] !== signatures[runStart]) {
      longest = Math.max(longest, ((index - 1 - runStart) / frames) * distance)
      runStart = index
    }
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  return {
    ok: longest < 150,
    detail: { scrollDistance: Math.round(distance), longestStaticRunPx: Math.round(longest) },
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
const contactEntries = `(() => {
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
  const linksOk = items.every((item) => item.target === '_blank' && /noopener|noreferrer/.test(item.rel) && item.hasIcon && item.hasArrow && item.href.startsWith('http'))
  const requiredHrefs = [
    'https://mail.google.com/mail/?view=cm&fs=1&to=itsabel08%40gmail.com',
    'https://www.linkedin.com/in/abel-abraham-2993b1274/',
    'https://www.behance.net/abelabraham4',
  ]
  const preservedOk = requiredHrefs.every((href) => items.some((item) => item.href === href))
  return {
    ok: orderOk && linksOk && preservedOk,
    detail: { orderOk, linksOk, preservedOk, count: items.length, order: items.map((i) => i.label), items },
  }
})()`

const checks = [
  { name: "reel: panel width matches stage", viewport: [1000, 700], run: frameFitsStage },
  { name: "reel: media clears caption (700px tall)", viewport: [1000, 700], run: mediaClearsCaption },
  { name: "reel: media clears caption (600px tall)", viewport: [1000, 600], run: mediaClearsCaption },
  { name: "reel: media clears caption (1440x900)", viewport: [1440, 900], run: mediaClearsCaption },
  { name: "signal: 01 ABOUT reveals at rest", viewport: [1000, 700], run: signalReveals("ABOUT") },
  { name: "signal: 03 WORK is painted inside its section", viewport: [1000, 700], run: signalInsideSection("WORK") },
  { name: "proximity: characters respond to pointer", viewport: [1000, 700], pointerTo: "#hero-title", run: proximityResponds },
  { name: "nav: hides content behind it", viewport: [1000, 700], run: navHidesContent },
  { name: "contact: required order and working external links", viewport: [1000, 700], run: contactEntries },
  { name: "layout: no horizontal overflow (375px)", viewport: [375, 812], run: noHorizontalOverflow },
  { name: "layout: no horizontal overflow (1000px)", viewport: [1000, 700], run: noHorizontalOverflow },
  { name: "about: sequence keeps moving", viewport: [1000, 700], run: aboutKeepsMoving },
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

let appServer = null
let appUrl = TARGET_URL
if (!appUrl) {
  appUrl = `http://127.0.0.1:${APP_PORT}/`
  appServer = spawn(
    process.execPath,
    [
      path.join("node_modules", "vite", "bin", "vite.js"),
      "--port",
      String(APP_PORT),
      "--strictPort",
      "--host",
      "127.0.0.1",
    ],
    { stdio: "ignore" },
  )
  await waitForApp(appUrl)
}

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

    if (check.pointerTo) {
      const point = await evaluate(`(() => {
        const node = document.querySelector(${JSON.stringify(check.pointerTo)})
        if (!node) return null
        const rect = node.getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })()`)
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


















