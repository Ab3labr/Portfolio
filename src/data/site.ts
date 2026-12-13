export const navigationItems = [
  { label: "HOME", hash: "#top" },
  { label: "ABOUT", hash: "#about" },
  { label: "WORK", hash: "#work" },
  { label: "CONTACT", hash: "#contact" },
] as const

export const siteMetadata = {
  name: "Abel Abraham",
  title: "Abel Abraham — Product Designer & Product Engineer",
  description:
    "Portfolio of Abel Abraham — combining product design, frontend engineering and AI-assisted development to turn ideas into digital products.",
  canonicalOrigin: "https://abelabraham.vercel.app",
  socialImage: "/og-image.png",
} as const
