import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  siAcode,
  siClaudecode,
  siCss,
  siFigma,
  siGit,
  siHtml5,
  siJavascript,
  siPython,
  siReact,
  siTypescript,
} from "simple-icons"
import { featuredSkills, skillCategories } from "../data/skills"
import { Text } from "./primitives"
import { subscribeToScrollFrame } from "./scrollFrame"
import TechText from "./TechText"
import LogoLoop, { type LogoItem } from "./LogoLoop"

const skillsTitleText = "Things I work with."

const skillIconPaths: Record<(typeof featuredSkills)[number], string> = {
  Figma: siFigma.path,
  React: siReact.path,
  TypeScript: siTypescript.path,
  JavaScript: siJavascript.path,
  Python: siPython.path,
  HTML5: siHtml5.path,
  CSS3: siCss.path,
  Git: siGit.path,
  "VS Code": siAcode.path,
  "Claude Code": siClaudecode.path,
}

const skillLogos: LogoItem[] = featuredSkills.map((skill) => ({
  ariaLabel: skill,
  node: (
    <>
      <svg
        className="skills-marquee-icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path d={skillIconPaths[skill]} />
      </svg>
      <span className="sr-only">{skill}</span>
    </>
  ),
}))

export function SkillsSection() {
  const sectionRef = useRef<HTMLElement>(null)
  const [titleFontSize, setTitleFontSize] = useState(72)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)

  // TechText renders glyphs on canvas at an explicit pixel size, so track the
  // heading's computed size across the existing responsive breakpoints.
  useLayoutEffect(() => {
    const updateTitleFontSize = () => {
      const title = document.getElementById("skills-title")
      if (!title) return
      const size = Number.parseFloat(getComputedStyle(title).fontSize)
      if (Number.isFinite(size) && size > 0) {
        setTitleFontSize((current) => (current === size ? current : size))
      }
    }
    updateTitleFontSize()
    window.addEventListener("resize", updateTitleFontSize, { passive: true })
    return () => window.removeEventListener("resize", updateTitleFontSize)
  }, [])

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    const updatePreference = () => setPrefersReducedMotion(query.matches)
    updatePreference()
    query.addEventListener("change", updatePreference)
    return () => query.removeEventListener("change", updatePreference)
  }, [])

  // Scroll-linked progressive reveal: each .skill-reveal element fades/rises
  // as its top travels from 90% to ~56% of viewport height (staggered by
  // index), driven by the shared scroll-frame subscription and written
  // straight to the DOM — no React re-renders, fully reversible. Elements
  // carry no hidden CSS state, so content is visible if this never runs.
  useEffect(() => {
    const section = sectionRef.current
    if (!section) return

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)")
    let unsubscribe: (() => void) | null = null
    let targets: HTMLElement[] = []

    const clearStyles = () => {
      targets.forEach((el) => {
        el.style.opacity = ""
        el.style.transform = ""
      })
    }

    const update = () => {
      if (motionQuery.matches) return
      const viewportHeight = window.innerHeight
      const range = viewportHeight * 0.34
      targets.forEach((el, index) => {
        const top = el.getBoundingClientRect().top
        const start = viewportHeight * 0.9 - index * 26
        const linear = Math.min(Math.max((start - top) / range, 0), 1)
        const progress = linear * linear * (3 - 2 * linear)
        el.style.opacity = (0.08 + 0.92 * progress).toFixed(3)
        el.style.transform = `translate3d(0, ${((1 - progress) * 14).toFixed(2)}px, 0)`
      })
    }

    const apply = () => {
      targets = [...section.querySelectorAll<HTMLElement>(".skill-reveal")]
      if (motionQuery.matches) {
        clearStyles()
        unsubscribe?.()
        unsubscribe = null
        return
      }
      if (!unsubscribe) {
        unsubscribe = subscribeToScrollFrame(update)
      }
      update()
    }

    apply()
    const handleMotionChange = () => apply()
    motionQuery.addEventListener("change", handleMotionChange)
    window.addEventListener("resize", update, { passive: true })

    return () => {
      motionQuery.removeEventListener("change", handleMotionChange)
      window.removeEventListener("resize", update)
      unsubscribe?.()
      clearStyles()
    }
  }, [])

  return (
    <section
      ref={sectionRef}
      className="skills-section"
      id="skills"
      aria-labelledby="skills-title"
    >
      <div className="skills-inner">
        <div className="skills-heading">
          <div className="skill-reveal">
            <Text className="micro-label skills-kicker">SKILLS / PRACTICE</Text>
            <Text as="h2" className="skills-title" id="skills-title">
              {prefersReducedMotion ? (
                skillsTitleText
              ) : (
                <>
                  <span className="sr-only">{skillsTitleText}</span>
                  <span className="skills-techtext">
                    <TechText
                      text={skillsTitleText}
                      fontFamily='"DM Sans", "Helvetica Neue", sans-serif'
                      fontWeight={400}
                      fontSize={titleFontSize}
                      letterSpacing={0}
                      color="currentColor"
                      accentColor="currentColor"
                      align="left"
                      reach={200}
                      softness={0.8}
                      strokeWidth={1.25}
                      dashLength={4}
                      dashGap={3}
                      labels={false}
                      specks={0}
                      guides={false}
                      selection={false}
                      draggable={false}
                      clickKick={true}
                      bounce={0.12}
                      sweep={false}
                      intro="none"
                      reveal="area"
                    />
                  </span>
                </>
              )}
            </Text>
          </div>
          <Text className="skills-intro skill-reveal">
            From first sketch to working screen, this is what I use to get there.
          </Text>
        </div>

        <div className="skills-categories">
          {skillCategories.map((category) => (
            <article className="skills-category skill-reveal" key={category.title}>
              <Text as="h3" className="skills-category-title">
                {category.title}
              </Text>
              <Text className="skills-category-items">
                {category.skills.join(" · ")}
              </Text>
            </article>
          ))}
        </div>

        <div className="skills-marquee skill-reveal">
          {prefersReducedMotion ? (
            <ul
              className="skills-marquee-static"
              aria-label="Featured technologies"
            >
              {featuredSkills.map((skill) => (
                <li className="skills-marquee-item" key={skill}>
                  <span className="skills-marquee-label">{skill}</span>
                  <svg
                    className="skills-marquee-icon"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                    focusable="false"
                  >
                    <path d={skillIconPaths[skill]} />
                  </svg>
                </li>
              ))}
            </ul>
          ) : (
            <LogoLoop
              logos={skillLogos}
              speed={40}
              direction="left"
              logoHeight={40}
              gap={38}
              pauseOnHover
              fadeOut={false}
              scaleOnHover={false}
              intro={false}
              draggable
              ariaLabel="Featured technologies"
              style={{ color: "var(--muted)" }}
            />
          )}
        </div>
      </div>
    </section>
  )
}