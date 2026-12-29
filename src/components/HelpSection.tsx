import { useEffect, useRef } from "react"

const services = [
  {
    number: "01",
    title: "Web Design",
    description:
      "Designing thoughtful digital experiences, from visual direction and interfaces to interactions and responsive layouts.",
  },
  {
    number: "02",
    title: "Product Development",
    description:
      "Building functional digital products and translating interface designs into responsive, interactive experiences.",
  },
] as const

export function HelpSection() {
  const sectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const section = sectionRef.current
    if (!section) return

    const reveal = () => section.classList.add("is-visible")

    if (
      !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      reveal()
      return
    }

    const observer = new IntersectionObserver(
      (entries, currentObserver) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return
          reveal()
          currentObserver.unobserve(entry.target)
        })
      },
      { rootMargin: "-8% 0px 0px", threshold: 0.12 },
    )

    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  return (
    <section
      ref={sectionRef}
      id="help"
      className="help-section"
      aria-labelledby="help-title"
    >
      <div className="help-inner">
        <header className="help-header">
          <h2 id="help-title" className="help-title">
            How can I help you?
          </h2>
          <span className="help-rule" aria-hidden="true" />
        </header>

        <div className="help-grid">
          {services.map((service) => (
            <article className="help-item" key={service.number}>
              <p className="help-number">{service.number}</p>
              <h3 className="help-heading">
                <span className="help-heading-mask">
                  <span className="help-heading-reveal">
                    {service.title}
                  </span>
                </span>
              </h3>
              <p className="help-desc">{service.description}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export default HelpSection
