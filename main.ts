/**
 * main.ts
 * MediaFire VPN Proxy (Streaming Support)
 * Fixes: Range Headers, Buffer Issues, User-Agent blocking
 */

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const kv = await Deno.openKv();

const HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>MF Proxy (VPN Mode)</title>
    <style>
        body { font-family: sans-serif; background: #0f0f0f; color: #eee; display: flex; justify-content: center; padding-top: 50px; min-height: 100vh; margin: 0; }
        .box { background: #1e1e1e; padding: 25px; border-radius: 12px; width: 90%; max-width: 500px; box-shadow: 0 4px 20px rgba(0,0,0,0.6); border: 1px solid #333; }
        h2 { text-align: center; color: #ff9f43; margin-top: 0; }
        input { width: 100%; padding: 12px; margin: 10px 0; border-radius: 6px; border: 1px solid #444; background: #2c2c2c; color: white; box-sizing: border-box; }
        button { width: 100%; padding: 12px; background: #ff9f43; border: none; border-radius: 6px; color: #000; font-weight: bold; cursor: pointer; font-size: 16px; margin-top: 10px; transition: 0.2s; }
        button:hover { background: #ffb773; }
        button:disabled { background: #555; cursor: wait; }
        
        #resultArea { margin-top: 20px; display: none; background: #2c2c2c; padding: 15px; border-radius: 6px; border: 1px solid #444; }
        .label { font-size: 12px; color: #aaa; margin-bottom: 5px; }
        .link { color: #ff9f43; font-family: monospace; font-size: 13px; margin-bottom: 10px; display: block; text-decoration: none; word-break: break-all; }
        .copy-btn { background: #10ac84; margin-top: 5px; color: white; width: auto; padding: 8px 15px; font-size: 13px; }
    </style>
</head>
<body>
    <div class="box">
        <h2>🚀 MF Proxy (VPN Mode)</h2>
        <div class="label">MediaFire Link:</div>
        <input type="text" id="mfLink" placeholder="https://mediafire.com/file/...">
        
        <div class="label">Filename (Optional):</div>
        <input type="text" id="customName" placeholder="video.mp4">
        
        <button id="genBtn" onclick="createLink()">Generate Proxy Link</button>
        
        <div id="resultArea">
            <div class="label">Proxy Link (Hidden IP):</div>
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

            btn.innerText = "Processing...";
            btn.disabled = true;

            try {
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
                btn.innerText = "Generate Proxy Link";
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

// Helper: User Agent အတု (MediaFire Block မမိအောင်)
const FAKE_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // 1. UI Page
  if (url.pathname === "/") {
    return new Response(HTML, { headers: { "content-type": "text/html" } });
  }

  // 2. API Create
  if (url.pathname === "/api/create" && req.method === "POST") {
    try {
      const { url: mfUrl, name } = await req.json();
      if (!mfUrl) return new Response("URL missing", { status: 400 });

      // Clean URL
      const cleanUrl = mfUrl.split('?')[0];
      const id = Math.random().toString(36).substring(2, 8);
      
      await kv.set(["links", id], { mfUrl: cleanUrl, name: name || "video.mp4" });
      return new Response(JSON.stringify({ id }), { headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response("Error", { status: 500 });
    }
  }

  // 3. PROXY HANDLER (Video Streaming Logic)
  if (url.pathname.startsWith("/v/")) {
    const id = url.pathname.split("/")[2];
    const entry = await kv.get(["links", id]);
    
    if (!entry.value) return new Response("Link expired or invalid", { status: 404 });

    const { mfUrl, name } = entry.value as { mfUrl: string, name: string };

    try {
      // Step A: Link Scraping
      // ဒီအဆင့်က MediaFire Page ကိုသွားပြီး Download Link အစစ်ကို ရှာတာပါ
      const pageResp = await fetch(mfUrl, {
        headers: { "User-Agent": FAKE_UA }
      });
      
      const pageHtml = await pageResp.text();
      
      // Regex ပိုစုံအောင် ပြင်ထားပါတယ်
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

      if (!directLink) return new Response("Cannot find download link. MediaFire might be blocking scrape.", { status: 502 });

      // Step B: Streaming with Range Support
      // Browser က Video ကို အပိုင်းလိုက်တောင်းတဲ့ Header (Range) ကို လက်ခံရယူပါတယ်
      const rangeHeader = req.headers.get("Range");
      
      const upstreamHeaders = new Headers();
      upstreamHeaders.set("User-Agent", FAKE_UA);
      if (rangeHeader) {
        upstreamHeaders.set("Range", rangeHeader);
      }

      // MediaFire Link အစစ်ဆီကို Range နဲ့တကွ လှမ်းတောင်းပါမယ်
      const fileResp = await fetch(directLink, { headers: upstreamHeaders });

      // Step C: Response Forwarding
      // MediaFire က ပြန်ပို့လိုက်တဲ့ Header တွေကို User ဆီ ပြန်လွှဲပေးရပါမယ်
      const responseHeaders = new Headers();
      
      // အရေးကြီးသော Header များ
      if (fileResp.headers.has("Content-Type")) responseHeaders.set("Content-Type", fileResp.headers.get("Content-Type")!);
      if (fileResp.headers.has("Content-Length")) responseHeaders.set("Content-Length", fileResp.headers.get("Content-Length")!);
      if (fileResp.headers.has("Content-Range")) responseHeaders.set("Content-Range", fileResp.headers.get("Content-Range")!);
      
      // Seek (ရှေ့ကျော်နောက်ဆုတ်) လုပ်လို့ရအောင်
      responseHeaders.set("Accept-Ranges", "bytes");
      
      // Download name
      responseHeaders.set("Content-Disposition", `inline; filename="${name}"`);
      responseHeaders.set("Access-Control-Allow-Origin", "*");

      // 206 (Partial Content) လား 200 (Full Content) လား status ကို ပြန်ပို့ပေးရမယ်
      return new Response(fileResp.body, {
        status: fileResp.status,
        statusText: fileResp.statusText,
        headers: responseHeaders,
      });

    } catch (e) {
      console.error(e);
      return new Response("Proxy Error: " + e.message, { status: 500 });
    }
  }

  return new Response("Not Found", { status: 404 });
}

serve(handler);
