// Stands in for a page a later task builds, so every route and its role check can be tried now.
export default function PlaceholderPage({ title }: { title: string }) {
  return (
    <header className="title-row">
      <h1>{title}</h1>
      <p className="sub">This page is not built yet</p>
    </header>
  );
}
