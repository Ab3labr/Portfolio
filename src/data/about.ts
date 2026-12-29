export type HeroContent = {
  nameLead: string
  nameAccent: string
  portfolioLabel?: string
  disciplines?: string
  systemLabel?: string
}

export const heroContent: HeroContent = {
  nameLead: "Abel",
  nameAccent: "Abraham",
}

export const portraitFaces = {
  front: {
    src: "/assets/front-image.webp",
    alt: "Abel Abraham in profile wearing glasses",
    placeholderLabel: "FRONT IMAGE",
  },
  back: {
    src: "/assets/back-image.webp",
    alt: "Abel Abraham in profile against a blue background",
    placeholderLabel: "",
  },
} as const
