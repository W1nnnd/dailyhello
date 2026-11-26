// Stands in for a page a later task builds, so every route and its role check can be tried now.
export default function PlaceholderPage({ title }: { title: string }) {
  return (
    <section className="page-head">
      <h1>{title}</h1>
      <p className="subtitle">This page is not built yet</p>
    </section>
  );
}
