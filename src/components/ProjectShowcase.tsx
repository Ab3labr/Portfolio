import { useEffect, useRef, useState } from "react";
import vsyncImg from "../assets/projects/vsync-mockup.webp";
import amplyImg from "../assets/projects/amply-mockup.webp";
import vayoauraImg from "../assets/projects/vayoaura-mockup.webp";
import nirvanicaImg from "../assets/projects/nirvanica-mockup.webp";
import "./WorkCarousel.css";

interface ProjectItem {
  index: number;
  title: string;
  tag: string;
  desc: string;
  image: string;
  url: string;
}

const projects: ProjectItem[] = [
  {
    index: 1,
    title: "Vsync",
    tag: "Mobile app · UI/UX",
    desc: "A college companion app: timetable, attendance and campus Wi-Fi in one place.",
    image: vsyncImg,
    url: "#",
  },
  {
    index: 2,
    title: "Amply",
    tag: "Web app · Design & build",
    desc: "Create a listening room in seconds and play music in sync across every connected device.",
    image: amplyImg,
    url: "#",
  },
  {
    index: 3,
    title: "Vayo Aura",
    tag: "Website · UI/UX",
    desc: "A travel site for exploring Southeast Asia, in English and Thai.",
    image: vayoauraImg,
    url: "#",
  },
  {
    index: 4,
    title: "Nirvanica",
    tag: "Website · UI/UX",
    desc: "A Wayanad retreat site covering stays, experiences, dining and gallery.",
    image: nirvanicaImg,
    url: "#",
  },
];

// Motion tuning constants
const LERP_FACTOR = 0.12;
const CURSOR_LERP_FACTOR = 0.2;
const DWELL_EXPONENT = 1.8;
const DESKTOP_TRAVEL_X_VW = 60;
const DESKTOP_TRAVEL_Y_VH = 32;
const DESKTOP_ROTATE_Z_DEG = 5;
const DESKTOP_ROTATE_Y_DEG = 8;
const SCALE_DROP = 0.06;
const MOBILE_TRAVEL_X_VW = 45;
const MOBILE_TRAVEL_Y_VH = 14;
const MOBILE_ROTATE_Z_DEG = 5;
const MOBILE_BREAKPOINT = 768;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function padTwo(n: number): string {
  return String(n).padStart(2, "0");
}

export function ProjectShowcase() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const cursorRef = useRef<HTMLDivElement>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [revealedImages, setRevealedImages] = useState<boolean[]>(() =>
    projects.map(() => false)
  );
  const [visibleTexts, setVisibleTexts] = useState<boolean[]>(() =>
    projects.map(() => false)
  );
  const [cursorHovered, setCursorHovered] = useState(false);
  const [failedImages, setFailedImages] = useState<boolean[]>(() =>
    projects.map(() => false)
  );
  const [mobileIndex, setMobileIndex] = useState(0);
  const isAnimatingRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    console.log(
      "Work carousel resolved image URLs:",
      projects.map((p) => ({ title: p.title, image: p.image }))
    );
  }, []);

  const revealedRef = useRef<boolean[]>(projects.map(() => false));
  const textsRef = useRef<boolean[]>(projects.map(() => false));
  const activeIndexRef = useRef(0);
  const cursorTargetRef = useRef({ x: -100, y: -100, scale: 0.6 });
  const cursorCurrentRef = useRef({ x: -100, y: -100, scale: 0.6 });
  const cursorHoveredRef = useRef(false);

  useEffect(() => {
    cursorHoveredRef.current = cursorHovered;
    cursorTargetRef.current.scale = cursorHovered ? 1 : 0.6;
  }, [cursorHovered]);

  const goToMobileSlide = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= projects.length) return;
    if (isAnimatingRef.current) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (nextIndex > mobileIndex && nextIndex + 1 < projects.length) {
      const preload = new Image();
      preload.src = projects[nextIndex + 1].image;
    }

    setMobileIndex(nextIndex);

    if (!prefersReducedMotion) {
      isAnimatingRef.current = true;
      window.setTimeout(() => {
        isAnimatingRef.current = false;
      }, 500);
    }
  };

  useEffect(() => {
    if (window.innerWidth <= MOBILE_BREAKPOINT) {
      return;
    }
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) {
      setRevealedImages(projects.map(() => true));
      setVisibleTexts(projects.map(() => true));
      return;
    }

    let rafId = 0;
    let currentProgress = 0;
    let targetProgress = 0;

    const updateTargetProgress = () => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const rect = wrapper.getBoundingClientRect();
      const scrollable = wrapper.offsetHeight - window.innerHeight;
      if (scrollable <= 0) {
        targetProgress = 0;
        return;
      }
      const normalized = clamp(-rect.top / scrollable, 0, 1);
      targetProgress = normalized * (projects.length - 1);
    };

    const tick = () => {
      updateTargetProgress();
      currentProgress += (targetProgress - currentProgress) * LERP_FACTOR;

      const isMobile = window.innerWidth < MOBILE_BREAKPOINT;

      let closestIndex = 0;
      let closestDist = Infinity;

      projects.forEach((_, i) => {
        const card = cardRefs.current[i];
        if (!card) return;

        const p = clamp(currentProgress - i, -1.2, 1.2);
        const absP = Math.abs(p);

        if (absP < closestDist) {
          closestDist = absP;
          closestIndex = i;
        }

        const q = Math.sign(p) * Math.pow(absP, DWELL_EXPONENT);
        const scale = 1 - SCALE_DROP * Math.min(Math.abs(q), 1);

        if (isMobile) {
          const tx = q * MOBILE_TRAVEL_X_VW;
          const ty = -q * MOBILE_TRAVEL_Y_VH;
          const rz = q * MOBILE_ROTATE_Z_DEG;
          card.style.transform = `translate3d(calc(-50% + ${tx}vw), calc(-50% + ${ty}vh), 0) rotateZ(${rz}deg) scale(${scale})`;
        } else {
          const tx = q * DESKTOP_TRAVEL_X_VW;
          const ty = -q * DESKTOP_TRAVEL_Y_VH;
          const rz = q * DESKTOP_ROTATE_Z_DEG;
          const ry = q * DESKTOP_ROTATE_Y_DEG;
          card.style.transform = `translate3d(calc(-50% + ${tx}vw), calc(-50% + ${ty}vh), 0) rotateZ(${rz}deg) rotateY(${ry}deg) scale(${scale})`;
        }

        card.style.opacity = String(
          clamp(1 - Math.pow(absP, 1.4) * 0.65, 0.25, 1)
        );
        card.style.zIndex = String(Math.round(100 - absP * 40));

        if (absP < 0.7 && !revealedRef.current[i]) {
          revealedRef.current[i] = true;
          setRevealedImages([...revealedRef.current]);
        }

        const shouldShowText = absP < 0.35;
        if (shouldShowText !== textsRef.current[i]) {
          textsRef.current[i] = shouldShowText;
          setVisibleTexts([...textsRef.current]);
        }
      });

      if (closestIndex !== activeIndexRef.current) {
        activeIndexRef.current = closestIndex;
        setActiveIndex(closestIndex);
      }

      if (cursorRef.current) {
        const cur = cursorCurrentRef.current;
        const tgt = cursorTargetRef.current;
        cur.x += (tgt.x - cur.x) * CURSOR_LERP_FACTOR;
        cur.y += (tgt.y - cur.y) * CURSOR_LERP_FACTOR;
        cur.scale += (tgt.scale - cur.scale) * CURSOR_LERP_FACTOR;
        cursorRef.current.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0) translate(-50%, -50%) scale(${cur.scale})`;
        cursorRef.current.style.opacity = cursorHoveredRef.current ? "1" : "0";
      }

      rafId = requestAnimationFrame(tick);
    };

    const handleMouseMove = (e: MouseEvent) => {
      cursorTargetRef.current.x = e.clientX;
      cursorTargetRef.current.y = e.clientY;
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", handleMouseMove);
    };
  }, []);

  const totalFormatted = padTwo(projects.length);

  return (
    <section id="work" className="work-section" aria-labelledby="work-heading">
      <header className="work-header">
        <h2 id="work-heading" className="work-header-title">
          A few things I&apos;ve built.
        </h2>
        <p className="work-header-desc">
          Selected projects exploring products, interfaces, and digital
          experiences.
        </p>
      </header>

      <div
        ref={wrapperRef}
        className="work-carousel-wrapper"
        style={{ height: `${(projects.length + 1) * 100}vh` }}
      >
        <div className="work-carousel-stage">
          <div className="work-carousel-stage-labels" aria-live="polite">
            <span
              key={`left-${activeIndex}`}
              className="work-carousel-stage-label-item"
            >
              SELECTED PROJECT / {padTwo(projects[activeIndex].index)}
            </span>
            <span
              key={`right-${activeIndex}`}
              className="work-carousel-stage-label-item"
            >
              {padTwo(projects[activeIndex].index)} / {totalFormatted}
            </span>
          </div>

          {projects.map((project, i) => {
            const isActive = i === activeIndex;
            const cardClasses = [
              "work-carousel-card",
              !isActive ? "is-inactive" : "",
              revealedImages[i] ? "is-image-revealed" : "",
              visibleTexts[i] ? "is-text-visible" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <article
                key={project.title}
                ref={(el) => {
                  cardRefs.current[i] = el;
                }}
                className={cardClasses}
                aria-hidden={!isActive}
              >
                <a
                  href={project.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Explore ${project.title}`}
                  className="work-carousel-media-link"
                  tabIndex={isActive ? 0 : -1}
                  onMouseEnter={() => {
                    if (isActive) setCursorHovered(true);
                  }}
                  onMouseLeave={() => setCursorHovered(false)}
                >
                  {failedImages[i] ? (
                    <div className="work-carousel-image-fallback">
                      {project.title}
                    </div>
                  ) : (
                    <img
                      src={project.image}
                      alt={project.title}
                      loading={i === 0 ? "eager" : "lazy"}
                      fetchPriority={i === 0 ? "high" : undefined}
                      className="work-carousel-image"
                      onError={() => {
                        setFailedImages((prev) => {
                          const next = [...prev];
                          next[i] = true;
                          return next;
                        });
                      }}
                    />
                  )}
                  <span className="work-carousel-touch-chip" aria-hidden="true">
                    Explore ↗
                  </span>
                </a>

                <div className="work-carousel-bottom-row">
                  <div className="work-carousel-bottom-left">
                    <h3 className="work-carousel-title">{project.title}</h3>
                    <span className="work-carousel-tag">{project.tag}</span>
                  </div>

                  <div className="work-carousel-bottom-right">
                    <p className="work-carousel-desc">{project.desc}</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      <div
        ref={cursorRef}
        className="work-carousel-cursor-pill"
        aria-hidden="true"
      >
        Explore
      </div>

      <div className="work-mobile-stage">
        <div
          className="work-mobile-viewport"
          onTouchStart={(e) => {
            const touch = e.touches[0];
            touchStartRef.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(e) => {
            if (!touchStartRef.current) return;
            const touch = e.changedTouches[0];
            const dx = touch.clientX - touchStartRef.current.x;
            const dy = touch.clientY - touchStartRef.current.y;
            touchStartRef.current = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
              if (dx < 0) {
                goToMobileSlide(mobileIndex + 1);
              } else {
                goToMobileSlide(mobileIndex - 1);
              }
            }
          }}
        >
          <div
            className="work-mobile-track"
            style={{ transform: `translateX(-${mobileIndex * 100}%)` }}
          >
            {projects.map((project, i) => {
              const isCurrent = i === mobileIndex;
              return (
                <div
                  key={project.title}
                  className="work-mobile-slide"
                  aria-hidden={!isCurrent}
                >
                  <article className="work-mobile-card">
                    <div className="work-mobile-label">
                      SELECTED PROJECT / {padTwo(project.index)}
                    </div>

                    <a
                      href={project.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Explore ${project.title}`}
                      className="work-mobile-media-link"
                      tabIndex={isCurrent ? 0 : -1}
                    >
                      {failedImages[i] ? (
                        <div className="work-carousel-image-fallback">
                          {project.title}
                        </div>
                      ) : (
                        <img
                          src={project.image}
                          alt={project.title}
                          loading={i < 2 ? "eager" : "lazy"}
                          className="work-mobile-image"
                          onError={() => {
                            setFailedImages((prev) => {
                              const next = [...prev];
                              next[i] = true;
                              return next;
                            });
                          }}
                        />
                      )}
                      <span className="work-mobile-chip" aria-hidden="true">
                        Explore ↗
                      </span>
                    </a>

                    <div className="work-mobile-body">
                      <h3 className="work-mobile-title">{project.title}</h3>
                      <span className="work-mobile-tag">{project.tag}</span>
                      <p className="work-mobile-desc">{project.desc}</p>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        </div>

        <div className="work-mobile-controls">
          <button
            type="button"
            aria-label="Previous project"
            className={`work-mobile-arrow${
              mobileIndex === 0 ? " is-hidden" : ""
            }`}
            onClick={() => goToMobileSlide(mobileIndex - 1)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          <span className="work-mobile-counter" aria-live="polite">
            {padTwo(projects[mobileIndex].index)} / {totalFormatted}
          </span>

          <button
            type="button"
            aria-label="Next project"
            className={`work-mobile-arrow${
              mobileIndex === projects.length - 1 ? " is-hidden" : ""
            }`}
            onClick={() => goToMobileSlide(mobileIndex + 1)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>
      </div>
    </section>
  );
}

export default ProjectShowcase;
