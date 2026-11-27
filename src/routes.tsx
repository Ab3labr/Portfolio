import { createBrowserRouter } from "react-router"
import { RootLayout } from "./layouts/RootLayout"

export const router = createBrowserRouter([
  {
    path: "/",
    Component: RootLayout,
    HydrateFallback: () => null,
    children: [
      {
        index: true,
        lazy: async () => {
          const { HomePage } = await import("./pages/HomePage")
          return { Component: HomePage }
        },
      },
      {
        path: "*",
        lazy: async () => {
          const { NotFoundPage } = await import("./pages/NotFoundPage")
          return { Component: NotFoundPage }
        },
      },
    ],
  },
])
