import { useEffect, useRef, useState, type CSSProperties } from "react"
import {
  requestSharedScrollFrame,
  subscribeToScrollFrame,
} from "./scrollFrame"

const clamp = (value: number) => Math.min(Math.max(value, 0), 1)

const rangeProgress = (progress: number, start: number, end: number) => {
  const linear = clamp((progress - start) / (end - start))
  return linear * linear * (3 - 2 * linear)
}

type HeroNameLineProps = {
  text: string
  startIndex?: number
  className?: string
}

function HeroNameLine({
  text,
  startIndex = 0,
  className = "",
}: HeroNameLineProps) {
  return (
    <span className={className} aria-hidden="true">
      {Array.from(text).map((character, index) => (
        <span
          className="hero-name-char proximity-char"
          data-proximity-char=""
          style={{ "--char-index": startIndex + index } as CSSProperties}
          key={`${character}-${index}`}
        >
          {character}
        </span>
      ))}
    </span>
  )
}

function AboutProximityText({ text }: { text: string }) {
  return (
    <>
      {Array.from(text).map((character, index) =>
        character === " " ? (
          " "
        ) : (
          <span
            className="about-proximity-char proximity-char"
            data-proximity-char=""
            aria-hidden="true"
            key={`${character}-${index}`}
          >
            {character}
          </span>
        ),
      )}
    </>
  )
}

export function HeroAboutTransition() {
  const transitionRef = useRef<HTMLDivElement>(null)
  const portraitRef = useRef<HTMLDivElement>(null)
  const [formattedDate, setFormattedDate] = useState("")

  useEffect(() => {
    setFormattedDate(
      new Date().toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
      }),
    )
  }, [])

  useEffect(() => {
    const transition = transitionRef.current
    const portrait = portraitRef.current
    if (!transition || !portrait) return

    const staticLayout = window.matchMedia(
      "(max-width: 560px), (prefers-reduced-motion: reduce)",
    )
    let scrollDistance = 1
    let portraitStartX = 0
    let portraitStartY = 0

    const updateTransition = () => {
      if (staticLayout.matches) return

      const bounds = transition.getBoundingClientRect()
      const progress = clamp(-bounds.top / scrollDistance)
      // Phases, in scroll order:
      //   A  0.04-0.38  hero leaves (copy lifts, fades)
      //   B  0.06-0.46  portrait travels into place and flips, settled by 0.46
      //   C  0.48-0.66  the About copy arrives in three discrete beats
      //   D  0.66-0.86  stable reading interval: nothing moves
      //   E  0.86-1.00  composition lifts before the pin releases
      const heroExit = rangeProgress(progress, 0.04, 0.3)
      const metadataExit = rangeProgress(progress, 0.02, 0.24)
      const heroFade = rangeProgress(progress, 0.14, 0.38)
      const portraitMove = rangeProgress(progress, 0.06, 0.46)
      const portraitFlip = rangeProgress(progress, 0.18, 0.38)
      const greetingEnter = rangeProgress(progress, 0.48, 0.54)
      const introductionEnter = rangeProgress(progress, 0.54, 0.6)
      const supportingEnter = rangeProgress(progress, 0.6, 0.66)
      const aboutDepart = rangeProgress(progress, 0.86, 1)
      const viewportHeight = window.innerHeight

      transition.style.setProperty(
        "--hero-offset",
        `${-heroExit * viewportHeight * 0.72}px`,
      )
      transition.style.setProperty(
        "--hero-meta-offset",
        `${-metadataExit * viewportHeight * 0.22}px`,
      )
      transition.style.setProperty("--hero-opacity", `${1 - heroFade}`)
      transition.style.setProperty(
        "--portrait-x",
        `${portraitStartX * (1 - portraitMove)}px`,
      )
      transition.style.setProperty(
        "--portrait-y",
        `${portraitStartY * (1 - portraitMove)}px`,
      )
      transition.style.setProperty(
        "--portrait-rotation",
        `${portraitFlip * 180}deg`,
      )
      transition.style.setProperty(
        "--portrait-opacity",
        `${rangeProgress(progress, 0.08, 0.24)}`,
      )
      transition.style.setProperty(
        "--greeting-opacity",
        `${greetingEnter}`,
      )
      transition.style.setProperty(
        "--introduction-opacity",
        `${introductionEnter}`,
      )
      transition.style.setProperty(
        "--supporting-opacity",
        `${supportingEnter}`,
      )
      transition.style.setProperty(
        "--about-offset",
        `${(1 - introductionEnter) * 16}px`,
      )
      transition.style.setProperty(
        "--about-layer-offset",
        `${-aboutDepart * viewportHeight * 0.05}px`,
      )
    }

    const measure = () => {
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const portraitWidth = portrait.offsetWidth
      const portraitHeight = portrait.offsetHeight
      const initialRight =
        viewportWidth <= 800 ? Math.max(20, viewportWidth * 0.04) : viewportWidth * 0.06
      const initialTop = viewportWidth <= 800 ? viewportHeight * 0.18 : viewportHeight * 0.12

      scrollDistance = Math.max(
        transition.offsetHeight - viewportHeight,
        1,
      )
      // Land the #about anchor inside the stable reading interval
      // (0.66-0.86), not on the exit.
      transition.style.setProperty(
        "--about-anchor-top",
        `${Math.round(scrollDistance * 0.72)}px`,
      )
      portraitStartX =
        viewportWidth - initialRight - portraitWidth / 2 - viewportWidth / 2
      portraitStartY =
        initialTop + portraitHeight / 2 - viewportHeight / 2
      requestSharedScrollFrame()
    }

    const resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(transition)
    resizeObserver.observe(portrait)
    const unsubscribeScroll = subscribeToScrollFrame(updateTransition)
    window.addEventListener("resize", measure)
    staticLayout.addEventListener("change", measure)
    measure()

    return () => {
      resizeObserver.disconnect()
      unsubscribeScroll()
      window.removeEventListener("resize", measure)
      staticLayout.removeEventListener("change", measure)
    }
  }, [])

  return (
    <>
    <div
      className="hero-about-transition"
      id="top"
      ref={transitionRef}
      style={
        {
          "--hero-offset": "0px",
          "--hero-meta-offset": "0px",
          "--hero-opacity": 1,
          "--portrait-x": "0px",
          "--portrait-y": "0px",
          "--portrait-rotation": "0deg",
          "--portrait-opacity": 0,
          "--greeting-opacity": 0,
          "--introduction-opacity": 0,
          "--supporting-opacity": 0,
          "--about-offset": "16px",
          "--about-layer-offset": "0px",
          "--about-opacity": 1,
        } as CSSProperties
      }
    >
      <span className="about-scroll-anchor" id="about" aria-hidden="true" />

      <div className="hero-about-stage">
        <section
          className="hero-transition-layer"
          aria-labelledby="hero-title"
        >
          <div className="hero-mountain-bg" aria-hidden="true" />
          <div className="hero-mountain-overlay" aria-hidden="true" />

          <span className="hero-wordmark">ABEL.</span>

          <article className="hero-postcard">
            <img
              className="hero-postcard-bg"
              src="/assets/hero-postcard.png"
              alt=""
              aria-hidden="true"
              loading="eager"
              decoding="async"
            />
            <div className="hero-postcard-left">
              <p className="hero-postcard-greeting">Hello! I&apos;m</p>
              <p className="hero-postcard-name">Abel Abraham</p>
              <p className="hero-postcard-role">Designer &amp; Developer</p>
            </div>

            <div className="hero-postcard-photo-wrap">
              <svg
                className="hero-paperclip"
                viewBox="0 0 36 82"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient
                    id="paperclip-silver-outer"
                    x1="4"
                    y1="2"
                    x2="32"
                    y2="80"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop offset="0%" stopColor="#f8fafc" />
                    <stop offset="22%" stopColor="#94a3b8" />
                    <stop offset="48%" stopColor="#e2e8f0" />
                    <stop offset="72%" stopColor="#64748b" />
                    <stop offset="100%" stopColor="#cbd5e1" />
                  </linearGradient>
                  <linearGradient
                    id="paperclip-silver-inner"
                    x1="10"
                    y1="14"
                    x2="26"
                    y2="68"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop offset="0%" stopColor="#64748b" />
                    <stop offset="35%" stopColor="#e2e8f0" />
                    <stop offset="70%" stopColor="#94a3b8" />
                    <stop offset="100%" stopColor="#f1f5f9" />
                  </linearGradient>
                </defs>
                {/* Contact shadow on photograph */}
                <path
                  d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 65.4036 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                  transform="translate(5, 5)"
                  stroke="rgba(15, 23, 42, 0.36)"
                  strokeWidth="4.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Dark metallic outer edge */}
                <path
                  d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 65.4036 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                  transform="translate(3, 2)"
                  stroke="#27272a"
                  strokeWidth="4.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Main metallic wire body */}
                <path
                  d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 65.4036 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                  transform="translate(3, 2)"
                  stroke="url(#paperclip-silver-outer)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Specular highlight along wire */}
                <path
                  d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 65.4036 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                  transform="translate(2.6, 1.6)"
                  stroke="url(#paperclip-silver-inner)"
                  strokeWidth="1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.9"
                />
              </svg>
              <img
                className="hero-postcard-photo"
                src="/assets/hero-portrait.jpg"
                alt="Portrait of Abel Abraham"
                loading="eager"
                decoding="async"
              />
            </div>

            <div className="hero-postcard-title-wrap">
              <h1 className="hero-postcard-title" id="hero-title">
                Portfolio
              </h1>
              <span className="hero-postcard-edition">VOL_01</span>
            </div>

            <img
              className="hero-postcard-stamp"
              src="/assets/hero-stamp.png"
              alt="Vintage 15 paise India tiger postage stamp"
              loading="eager"
              decoding="async"
            />
          </article>
        </section>

      </div>
    </div>
    <section
      className="manifesto-transition-layer"
      aria-labelledby="manifesto-title"
    >
      <div className="manifesto-bg-word" aria-hidden="true">
        DESIGN × ENGINEERING
      </div>

      <div className="manifesto-content">
        <p className="manifesto-eyebrow">DESIGN × ENGINEERING</p>

        <h2 className="manifesto-statement" id="manifesto-title">
          &ldquo;Everything is just taste and numbers.&rdquo;
        </h2>

        <p className="manifesto-supporting">
          I work between how a product feels and how it works.
        </p>

        <div className="manifesto-rule" aria-hidden="true" />

        <div className="manifesto-pillars">
          <div className="manifesto-pillar">
            <span className="manifesto-pillar-label">01 — DESIGN</span>
            <p className="manifesto-pillar-desc">
              Interfaces, interactions and product thinking.
            </p>
          </div>
          <div className="manifesto-pillar">
            <span className="manifesto-pillar-label">02 — ENGINEERING</span>
            <p className="manifesto-pillar-desc">
              Frontend development and bringing ideas to life.
            </p>
          </div>
        </div>
      </div>
    </section>
    </>
  )
}

