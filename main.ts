import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
const kv = await Deno.openKv();
const PASSWORD = Deno.env.get("ADMIN_PASSWORD") || "admin"; 
const HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>MF Private Downloader</title>
    <style>
        body { font-family: sans-serif; background: #000; color: #ddd; display: flex; justify-content: center; padding-top: 50px; min-height: 100vh; margin: 0; }
        .box { background: #1a1a1a; padding: 25px; border-radius: 10px; width: 90%; max-width: 500px; border: 1px solid #333; }
        h2 { text-align: center; color: #e50914; margin-top: 0; }
        input { width: 100%; padding: 12px; margin: 10px 0; border-radius: 4px; border: 1px solid #444; background: #333; color: white; box-sizing: border-box; }
        button { width: 100%; padding: 12px; background: #e50914; border: none; border-radius: 4px; color: #fff; font-weight: bold; cursor: pointer; font-size: 16px; margin-top: 10px; }
        button:hover { background: #b20710; }
        button:disabled { background: #555; }
        #resultArea { margin-top: 20px; display: none; background: #222; padding: 15px; border-radius: 4px; border: 1px solid #444; }
        .link { color: #e50914; font-family: monospace; font-size: 13px; margin-bottom: 10px; display: block; text-decoration: none; word-break: break-all; }
        .copy-btn { background: #fff; color: #000; width: auto; padding: 5px 15px; font-size: 12px; }
    </style>
</head>
<body>
    <div class="box">
        <h2>🎬 APK Link Gen</h2>
        <div class="label">MediaFire Link:</div>
        <input type="text" id="mfLink" placeholder="https://mediafire.com/file/...">
        <div class="label">Filename (For Download):</div>
        <input type="text" id="customName" placeholder="movie_name.mp4">
        <button id="genBtn" onclick="createLink()">Generate Download Link</button>
        <div id="resultArea">
            <div style="font-size:12px; color:#888;">Direct Download Link:</div>
            <a href="#" id="outLink" class="link" target="_blank"></a>
            <button class="copy-btn" onclick="copy()">Copy</button>
        </div>
    </div>
    <script>
        async function createLink() {
            const url = document.getElementById('mfLink').value.trim();
            const name = document.getElementById('customName').value.trim();
            const btn = document.getElementById('genBtn');
            if (!url) return alert("Link ထည့်ပါ");
            btn.innerText = "Generating...";
            btn.disabled = true;
            try {
                const res = await fetch("/api/create", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ url, name })
                });
                if (res.status === 401) return location.reload(); 
                if (!res.ok) throw new Error(await res.text());
                const data = await res.json();
                const fullUrl = window.location.origin + "/dl/" + data.id;
                document.getElementById('outLink').innerText = fullUrl;
                document.getElementById('outLink').href = fullUrl;
                document.getElementById('resultArea').style.display = 'block';
            } catch (e) {
                alert("Error: " + e.message);
            } finally {
                btn.innerText = "Generate Download Link";
                btn.disabled = false;
            }
        }
        function copy() {
            const txt = document.getElementById('outLink').innerText;
            navigator.clipboard.writeText(txt).then(() => alert("Copied!"));
        }
    </script>
</body>
</html>
`;
const FAKE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36";
async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const checkAuth = () => {
    const auth = req.headers.get("Authorization");
    if (!auth) return false;
    const [type, creds] = auth.split(" ");
    if (type !== "Basic") return false;
    try {
        const [u, p] = atob(creds).split(":");
        return p === PASSWORD;
    } catch { return false; }
  };
  if (url.pathname === "/") {
    if (!checkAuth()) {
        return new Response("Access Denied", {
            status: 401,
            headers: { "WWW-Authenticate": 'Basic realm="Admin Access"' }
        });
    }
    return new Response(HTML, { headers: { "content-type": "text/html" } });
  }
  if (url.pathname === "/api/create" && req.method === "POST") {
    if (!checkAuth()) {
        return new Response("Unauthorized", { status: 401 });
    }
    try {
      const { url: mfUrl, name } = await req.json();
      if (!mfUrl) return new Response("URL missing", { status: 400 });
      const cleanUrl = mfUrl.split('?')[0];
      const id = Math.random().toString(36).substring(2, 8); 
      await kv.set(["links", id], { mfUrl: cleanUrl, name: name || "video.mp4" });
      return new Response(JSON.stringify({ id }), { headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response("Error", { status: 500 });
    }
  }
  if (url.pathname.startsWith("/dl/")) {
    const id = url.pathname.split("/")[2];
    const entry = await kv.get(["links", id]);
    if (!entry.value) return new Response("Link expired or invalid", { status: 404 });
    const { mfUrl, name } = entry.value as { mfUrl: string, name: string };
    try {
      const pageResp = await fetch(mfUrl, { headers: { "User-Agent": FAKE_UA } });
      const pageHtml = await pageResp.text();
      let directLink = null;
      const regexList = [
        /aria-label="Download file"\s+href="([^"]+)"/,
        /href="([^"]+)"\s+id="downloadButton"/,
        /kNO\s*=\s*"([^"]+)"/
      ];
      for (const reg of regexList) {
        const match = pageHtml.match(reg);
        if (match && match[1]) {
            directLink = match[1];
            break;
        }
      }
      if (!directLink) return new Response("Error: Cannot find download link from MediaFire.", { status: 502 });
      const rangeHeader = req.headers.get("Range");
      const upstreamHeaders = new Headers();
      upstreamHeaders.set("User-Agent", FAKE_UA);
      if (rangeHeader) upstreamHeaders.set("Range", rangeHeader);
      const fileResp = await fetch(directLink, { headers: upstreamHeaders });
      const responseHeaders = new Headers();
      if (fileResp.headers.has("Content-Type")) responseHeaders.set("Content-Type", fileResp.headers.get("Content-Type")!);
      if (fileResp.headers.has("Content-Length")) responseHeaders.set("Content-Length", fileResp.headers.get("Content-Length")!);
      if (fileResp.headers.has("Content-Range")) responseHeaders.set("Content-Range", fileResp.headers.get("Content-Range")!);
      responseHeaders.set("Accept-Ranges", "bytes");
      responseHeaders.set("Access-Control-Allow-Origin", "*");
      responseHeaders.set("Content-Disposition", `attachment; filename="${name}"`);
      return new Response(fileResp.body, {
        status: fileResp.status,
        headers: responseHeaders,
      });
    } catch (e) {
      return new Response("Proxy Error", { status: 500 });
    }
  }
  return new Response("Not Found", { status: 404 });
}
serve(handler);
