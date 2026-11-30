// FM Observatory web configuration. When served by the Rust backend itself
// (cargo run --release -- serve) the API is same-origin, so this stays empty.
// For a deployed frontend (e.g. Vercel) that has no backend of its own, either
// set a public URL here (a Cloudflare tunnel, a box, any host running
// `fm serve`) or leave it empty and point this browser at a backend with the
// dashboard's "API endpoint" field or `?api=https://your-api.example`.
//
// Do not commit a tunnel URL here: quick tunnels expire, and a stale one makes
// the whole dashboard unreachable while looking like a broken site.
window.FM_API_BASE = '';
