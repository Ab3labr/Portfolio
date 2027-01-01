import { Contact } from "../components/Contact"
import { HelpSection } from "../components/HelpSection"
import { Hero } from "../components/Hero"
import { ProjectShowcase } from "../components/ProjectShowcase"
import { SkillsSection } from "../components/SkillsSection"
import { Seo } from "../components/Seo"

export function HomePage() {
  return (
    <>
      <Seo />
      <div className="hero-pin-wrap">
        <Hero />
      </div>
      <ProjectShowcase />
      <SkillsSection />
      <HelpSection />
      <Contact />
    </>
  )
}
