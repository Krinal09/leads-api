export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "40px auto", padding: 16 }}>
      <h1>Leads API</h1>
      <p>JSON API for real estate leads. Every request needs an <code>x-api-key</code> header.</p>
      <ul>
        <li><code>POST /api/leads</code></li>
        <li><code>GET /api/leads?status=new&amp;source=instagram&amp;limit=20&amp;cursor=…</code></li>
        <li><code>GET /api/leads/:id</code></li>
        <li><code>PATCH /api/leads/:id</code></li>
      </ul>
      <p>See the README in the repository for examples.</p>
    </main>
  );
}
