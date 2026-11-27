import { Link } from "react-router"
import { Seo } from "../components/Seo"
import { Text } from "../components/primitives"
import { siteMetadata } from "../data/site"

export function NotFoundPage() {
  return (
    <section
      className="project-page section-frame"
      aria-labelledby="not-found-title"
    >
      <Seo title={`Page not found — ${siteMetadata.name}`} path="/404" />
      <div className="section-index">
        <Text className="micro-label">404 / NOT FOUND</Text>
      </div>
      <div className="project-page-header">
        <Text as="h1" className="section-title" id="not-found-title">
          PAGE NOT
          <br />
          <em>FOUND.</em>
        </Text>
        <Link className="micro-label" to="/">
          RETURN HOME
        </Link>
      </div>
    </section>
  )
}
