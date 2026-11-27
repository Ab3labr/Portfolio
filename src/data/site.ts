export const navigationItems = [
  { label: "HOME", hash: "#top" },
  { label: "ABOUT", hash: "#about" },
  { label: "WORK", hash: "#work" },
  { label: "CONTACT", hash: "#contact" },
] as const

export const siteMetadata = {
  name: "Abel Abraham",
  title: "Abel Abraham — Product & Digital Portfolio",
  description:
    "A portfolio of product design, digital experiences, and technology projects.",
  canonicalOrigin: "https://abelabraham.vercel.app",
  socialImage: "/og-image.png",
} as const
