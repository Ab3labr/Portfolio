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
import { Reveal } from "./Reveal"
import { Text } from "./primitives"
import TechText from "./TechText"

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

export function SkillsSection() {
  const trackRef = useRef<HTMLDivElement>(null)
  const sequenceRef = useRef<HTMLUListElement>(null)
  const [sequenceCount, setSequenceCount] = useState(2)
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

  useLayoutEffect(() => {
    const track = trackRef.current
    const sequence = sequenceRef.current
    if (!track || !sequence) return

    const updateMarquee = () => {
      const sequenceWidth = sequence.getBoundingClientRect().width
      const containerWidth = track.parentElement?.getBoundingClientRect().width ?? 0
      if (!sequenceWidth || !containerWidth) return

      track.style.setProperty("--skills-marquee-distance", `${sequenceWidth}px`)
      const nextSequenceCount = Math.max(2, Math.ceil(containerWidth / sequenceWidth) + 1)
      setSequenceCount((currentCount) =>
        currentCount === nextSequenceCount ? currentCount : nextSequenceCount,
      )
    }

    const resizeObserver = new ResizeObserver(updateMarquee)
    resizeObserver.observe(sequence)
    if (track.parentElement) resizeObserver.observe(track.parentElement)
    updateMarquee()

    return () => resizeObserver.disconnect()
  }, [])

  return (
    <section
      className="skills-section"
      id="skills"
      aria-labelledby="skills-title"
    >
      <div className="skills-inner">
        <Reveal className="skills-heading">
          <div>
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
          <Text className="skills-intro">
            From first sketch to working screen, this is what I use to get there.
          </Text>
        </Reveal>

        <div className="skills-categories">
          {skillCategories.map((category, index) => (
            <Reveal
              className="skills-category-reveal"
              delay={index * 90}
              key={category.title}
            >
              <article className="skills-category">
                <Text as="h3" className="skills-category-title">
                  {category.title}
                </Text>
                <Text className="skills-category-items">
                  {category.skills.join(" · ")}
                </Text>
              </article>
            </Reveal>
          ))}
        </div>

        <Reveal className="skills-marquee">
          <div className="skills-marquee-track" ref={trackRef}>
            {Array.from({ length: sequenceCount }, (_, copy) => (
              <ul
                className="skills-marquee-group"
                key={copy}
                ref={copy === 0 ? sequenceRef : undefined}
                aria-label={copy === 0 ? "Featured technologies" : undefined}
                aria-hidden={copy !== 0}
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
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  )
}