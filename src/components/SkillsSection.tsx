import { useEffect, useLayoutEffect, useState } from "react"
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
        </Reveal>
      </div>
    </section>
  )
}