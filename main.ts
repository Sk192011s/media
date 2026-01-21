/**
 * main.ts
 * MediaFire Proxy with Deno KV (Database) storage.
 */

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

// Deno KV Database ကို ဖွင့်ပါမယ် (Link တွေကို သိမ်းထားဖို့)
const kv = await Deno.openKv();

const HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Permanent MF Proxy</title>
    <style>
        body { font-family: sans-serif; background: #111; color: #eee; display: flex; justify-content: center; padding-top: 50px; min-height: 100vh; margin: 0; }
        .box { background: #222; padding: 25px; border-radius: 10px; width: 90%; max-width: 500px; box-shadow: 0 4px 15px rgba(0,0,0,0.5); }
        h2 { text-align: center; color: #4facfe; margin-top: 0; }
        input { width: 100%; padding: 12px; margin: 10px 0; border-radius: 5px; border: 1px solid #444; background: #333; color: white; box-sizing: border-box; }
        button { width: 100%; padding: 12px; background: #4facfe; border: none; border-radius: 5px; color: #000; font-weight: bold; cursor: pointer; font-size: 16px; margin-top: 10px; }
        button:hover { background: #00f2fe; }
        button:disabled { background: #555; cursor: not-allowed; }
        
        #resultArea { margin-top: 20px; display: none; background: #333; padding: 15px; border-radius: 5px; word-break: break-all; border: 1px solid #444; }
        .label { font-size: 12px; color: #aaa; margin-bottom: 5px; }
        .link { color: #4facfe; font-family: monospace; font-size: 14px; margin-bottom: 10px; display: block; text-decoration: none; }
        .copy-btn { background: #00b894; margin-top: 5px; color: white; width: auto; padding: 8px 15px; font-size: 14px; }
    </style>
</head>
<body>
    <div class="box">
        <h2>🔥 Permanent MF Proxy</h2>
        <div class="label">MediaFire Link:</div>
        <input type="text" id="mfLink" placeholder="https://mediafire.com/file/...">
        
        <div class="label">Filename (Optional):</div>
        <input type="text" id="customName" placeholder="e.g. my_movie.mp4">
        
        <button id="genBtn" onclick="createLink()">Generate Permanent Link</button>
        
        <div id="resultArea">
            <div class="label">Your Permanent Link:</div>
            <a href="#" id="outLink" class="link" target="_blank"></a>
            <button class="copy-btn" onclick="copy()">Copy</button>
        </div>
    </div>

    <script>
        async function createLink() {
            const url = document.getElementById('mfLink').value.trim();
            const name = document.getElementById('customName').value.trim();
            const btn = document.getElementById('genBtn');
            
            if (!url) return alert("Link ထည့်ပါဦး");

            btn.innerText = "Processing...";
            btn.disabled = true;

            try {
                // Server ကို လှမ်းပြောပြီး Database ထဲသိမ်းခိုင်းမယ်
                const res = await fetch("/api/create", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ url, name })
                });

                if (!res.ok) throw new Error(await res.text());

                const data = await res.json();
                const fullUrl = window.location.origin + "/v/" + data.id;

                document.getElementById('outLink').innerText = fullUrl;
                document.getElementById('outLink').href = fullUrl;
                document.getElementById('resultArea').style.display = 'block';
            } catch (e) {
                alert("Error: " + e.message);
            } finally {
                btn.innerText = "Generate Permanent Link";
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

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // 1. Home Page
  if (url.pathname === "/") {
    return new Response(HTML, { headers: { "content-type": "text/html" } });
  }

  // 2. API: Create & Save Link (Generate ခလုတ်နှိပ်ရင် ဒီကိုရောက်မယ်)
  if (url.pathname === "/api/create" && req.method === "POST") {
    try {
      const { url: mfUrl, name } = await req.json();
      if (!mfUrl) return new Response("URL missing", { status: 400 });

      // Random Short ID (6လုံး) ဖန်တီးမယ်
      const id = Math.random().toString(36).substring(2, 8);
      
      // Database ထဲ သိမ်းမယ် ( Key: ["links", id] -> Value: { originalUrl, filename } )
      await kv.set(["links", id], { mfUrl, name: name || "video.mp4" });

      return new Response(JSON.stringify({ id }), { headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response("Error creating link", { status: 500 });
    }
  }

  // 3. Proxy Handler (User က Link ကို နှိပ်ရင် ဒီကိုရောက်မယ်)
  // URL Pattern: /v/xxxxxx
  if (url.pathname.startsWith("/v/")) {
    const id = url.pathname.split("/")[2];
    
    // Database ထဲမှာ အဲ့ဒီ ID ရှိမရှိ ရှာမယ်
    const entry = await kv.get(["links", id]);
    
    if (!entry.value) {
      return new Response("Link not found or invalid ID", { status: 404 });
    }

    const { mfUrl, name } = entry.value as { mfUrl: string, name: string };

    try {
      // --- Step A: MediaFire Page ကို လှမ်းဖတ်မယ် (Scraping) ---
      const pageResp = await fetch(mfUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/115.0.0.0 Safari/537.36" }
      });
      const pageHtml = await pageResp.text();

      // Download Link အစစ်ကို ရှာမယ်
      const match = pageHtml.match(/aria-label="Download file"\s+href="([^"]+)"/) || 
                    pageHtml.match(/href="([^"]+)"\s+id="downloadButton"/);

      if (!match || !match[1]) {
        return new Response("MediaFire Direct Link ရှာမတွေ့ပါ။ ဖိုင်ပျက်နေတာ ဖြစ်နိုင်ပါတယ်။", { status: 500 });
      }

      const directLink = match[1];

      // --- Step B: Streaming (ရေပိုက်သဖွယ် လွှဲပေးခြင်း) ---
      const headers = new Headers();
      // Video ရှေ့ကျော်နောက်ဆုတ်လုပ်ဖို့ Range header ကို forward လုပ်ပေးရမယ်
      const range = req.headers.get("Range");
      if (range) headers.set("Range", range);

      const fileResp = await fetch(directLink, { headers });

      // User ဆီပြန်ပို့မယ့် Header တွေ ပြင်မယ်
      const respHeaders = new Headers(fileResp.headers);
      respHeaders.set("Access-Control-Allow-Origin", "*");
      // Browser မှာ တန်း Download ဖြစ်အောင်
      respHeaders.set("Content-Disposition", `attachment; filename="${name}"`);

      return new Response(fileResp.body, {
        status: fileResp.status,
        headers: respHeaders,
      });

    } catch (e) {
      return new Response("Server Error: " + e.message, { status: 500 });
    }
  }

  return new Response("Not Found", { status: 404 });
}

serve(handler);
