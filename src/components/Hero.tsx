import { useEffect, useRef, type CSSProperties } from "react"
import { requestSharedScrollFrame, subscribeToScrollFrame } from "./scrollFrame"

const clamp = (value: number) => Math.min(Math.max(value, 0), 1)

const rangeProgress = (progress: number, start: number, end: number) => {
  const linear = clamp((progress - start) / (end - start))
  return linear * linear * (3 - 2 * linear)
}

export function Hero() {
  const sectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const section = sectionRef.current
    if (!section) return

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)")

    const setStaticState = () => {
      section.style.setProperty("--hero-exit", "0")
      section.style.setProperty("--hero-darken", "0")
    }

    const updateTransition = () => {
      if (reducedMotion.matches) {
        setStaticState()
        return
      }

      const bounds = section.getBoundingClientRect()
      // The section is sticky-pinned while Projects reveals over it, so
      // bounds.top stays 0 during the transition; drive progress from
      // scrollY relative to the section's own height instead.
      const progress = clamp(window.scrollY / Math.max(bounds.height, 1))

      section.style.setProperty(
        "--hero-exit",
        String(rangeProgress(progress, 0.02, 0.82)),
      )
      section.style.setProperty(
        "--hero-darken",
        String(rangeProgress(progress, 0, 0.9)),
      )
    }

    const resizeObserver = new ResizeObserver(() => {
      requestSharedScrollFrame()
    })
    resizeObserver.observe(section)

    const handleMotionChange = () => {
      setStaticState()
      requestSharedScrollFrame()
    }

    const unsubscribeScroll = subscribeToScrollFrame(updateTransition)
    reducedMotion.addEventListener("change", handleMotionChange)
    window.addEventListener("resize", requestSharedScrollFrame)

    return () => {
      resizeObserver.disconnect()
      unsubscribeScroll()
      reducedMotion.removeEventListener("change", handleMotionChange)
      window.removeEventListener("resize", requestSharedScrollFrame)
    }
  }, [])

  const currentDate = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  })

  return (
    <section
      className="hero-section"
      id="top"
      aria-labelledby="hero-title"
      ref={sectionRef}
      style={{
        "--hero-exit": 0,
        "--hero-darken": 0,
      } as CSSProperties}
    >
      <div className="hero-stage">
        <div className="hero-transition-layer">
          <div className="hero-mountain-bg" aria-hidden="true" />

          {/* Exit animation applies to this content wrapper only, so the
              mountain background stays full-bleed at a constant scale. */}
          <div className="hero-exit-content">
          {/* Top-left brand symbol */}
          <div className="hero-brand-mark" aria-hidden="true">
            <img
              className="hero-brand-symbol"
              src="/assets/abel-symbol.svg"
              alt=""
              draggable={false}
              decoding="async"
            />
          </div>

          <article className="hero-postcard">
            {/* Postcard background with warm aged cream surface */}
            <img
              className="hero-postcard-bg"
              src="/assets/hero-postcard.png"
              alt=""
              aria-hidden="true"
              loading="eager"
              decoding="async"
            />
            <div className="hero-postcard-inner">
              <img
                className="hero-postcard-artwork"
                src="/assets/hero-postcard-artwork.png"
                alt=""
                aria-hidden="true"
                loading="eager"
                decoding="async"
                draggable={false}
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
                  <path
                    d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 65.4036 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                    transform="translate(5, 5)"
                    stroke="rgba(15, 23, 42, 0.36)"
                    strokeWidth="4.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 65.4036 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                    transform="translate(3, 2)"
                    stroke="#27272a"
                    strokeWidth="4.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M25.5 23V58.5C25.5 65.4036 19.9036 71 13 71C6.09644 71 0.5 58.5V16.5C0.5 8.49187 6.99187 2 15 2C23.0081 2 29.5 8.49187 29.5 16.5V54.5C29.5 59.1944 25.6944 63 21 63C16.3056 63 12.5 59.1944 12.5 54.5V23"
                    transform="translate(3, 2)"
                    stroke="url(#paperclip-silver-outer)"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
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
            </div>
          </article>
          </div>
        </div>
      </div>
    </section>
  )
}

export default Hero