import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

// UI အပိုင်း (Browser မှာ မြင်ရမည့် မျက်နှာပြင်)
const HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>MF Turbo Streamer</title>
    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #0f172a; color: #fff; display: flex; justify-content: center; align-items: center; min-height: 100vh; margin: 0; }
        .container { background: #1e293b; padding: 2rem; border-radius: 12px; box-shadow: 0 10px 25px rgba(0,0,0,0.5); width: 100%; max-width: 500px; text-align: center; }
        h2 { color: #38bdf8; margin-bottom: 1.5rem; }
        input { width: 100%; padding: 12px; border-radius: 6px; border: 1px solid #334155; background: #0f172a; color: white; font-size: 16px; box-sizing: border-box; margin-bottom: 1rem; }
        input:focus { outline: 2px solid #38bdf8; border-color: transparent; }
        button { background: #38bdf8; color: #0f172a; border: none; padding: 12px 24px; border-radius: 6px; font-weight: bold; cursor: pointer; width: 100%; font-size: 16px; transition: background 0.2s; }
        button:hover { background: #0ea5e9; }
        #result { margin-top: 1.5rem; display: none; background: #334155; padding: 1rem; border-radius: 8px; word-break: break-all; }
        .link-text { color: #a5f3fc; font-family: monospace; font-size: 14px; margin-bottom: 10px; display: block; }
        .copy-btn { background: #22c55e; margin-top: 5px; }
        .info { font-size: 12px; color: #94a3b8; margin-top: 20px; }
    </style>
</head>
<body>
    <div class="container">
        <h2>⚡ Turbo MediaFire Proxy</h2>
        <input type="text" id="mfLink" placeholder="Paste MediaFire Link here...">
        <button onclick="generate()">Generate Direct Link</button>
        
        <div id="result">
            <span class="link-text" id="outLink"></span>
            <button class="copy-btn" onclick="copy()">Copy Link</button>
        </div>
        
        <p class="info">VPN Free • High Speed Streaming • Direct Download</p>
    </div>

    <script>
        function generate() {
            const input = document.getElementById('mfLink').value.trim();
            if (!input) return alert("Link အရင်ထည့်ပါ");
            
            // Clean filename from URL if possible
            let filename = "video.mp4";
            const match = input.match(/\/file\/[^/]+\/(.+?)(\/file)?$/);
            if(match && match[1]) filename = match[1];

            // Construct new clean URL
            const baseUrl = window.location.origin;
            // We append the filename at the end purely for cosmetic/browser handling
            const proxyUrl = baseUrl + "/d/" + encodeURIComponent(input) + "/" + filename;
            
            document.getElementById('outLink').innerText = proxyUrl;
            document.getElementById('result').style.display = 'block';
        }

        function copy() {
            navigator.clipboard.writeText(document.getElementById('outLink').innerText);
            alert("Copied!");
        }
    </script>
</body>
</html>
`;

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // 1. Show UI
  if (url.pathname === "/") {
    return new Response(HTML, { headers: { "content-type": "text/html" } });
  }

  // 2. Stream Handler logic
  // URL Pattern: /d/<Encoded_MF_Link>/<Filename>
  if (url.pathname.startsWith("/d/")) {
    try {
      // Extract the real MediaFire link from our proxy URL
      const pathParts = url.pathname.split("/");
      // pathParts[0] is empty, [1] is 'd', [2] is the encoded URL
      const encodedMfUrl = pathParts[2];
      
      if (!encodedMfUrl) return new Response("Invalid Link", { status: 400 });
      
      const mfUrl = decodeURIComponent(encodedMfUrl);

      // --- Step A: Scraping the Real Link (Fastest Method) ---
      // We mimic a Chrome browser so MediaFire gives us the standard page
      const pageResp = await fetch(mfUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36"
        }
      });
      
      const pageHtml = await pageResp.text();
      
      // Regex to find the direct download link instantly
      const match = pageHtml.match(/aria-label="Download file"\s+href="([^"]+)"/) || 
                    pageHtml.match(/href="([^"]+)"\s+id="downloadButton"/);

      if (!match || !match[1]) {
        return new Response("MediaFire link not found. Link might be broken or private.", { status: 500 });
      }

      const directDownloadLink = match[1];

      // --- Step B: PIPING / STREAMING (The Core Logic) ---
      
      // We forward the specific byte range requested by the video player
      const headers = new Headers();
      const range = req.headers.get("Range");
      if (range) {
        headers.set("Range", range);
      }

      // Fetch the actual file from MediaFire's server
      const mfFileResp = await fetch(directDownloadLink, { 
        headers: headers 
      });

      // Prepare headers for the user
      const respHeaders = new Headers(mfFileResp.headers);

      // 1. Ensure Cross-Origin access for Players
      respHeaders.set("Access-Control-Allow-Origin", "*");
      
      // 2. Force Download in Browser (but Players ignore this and play anyway)
      // Extract filename from the request URL to keep it clean
      let filename = "download.file";
      if (pathParts[3]) filename = decodeURIComponent(pathParts[3]);
      respHeaders.set("Content-Disposition", `attachment; filename="${filename}"`);

      // 3. Return the Stream directly! 
      // We pass 'mfFileResp.body' directly. Deno acts as a pipe.
      // It does NOT download to memory. It flows through.
      return new Response(mfFileResp.body, {
        status: mfFileResp.status,
        headers: respHeaders,
      });

    } catch (e) {
      return new Response(`Error: ${e.message}`, { status: 500 });
    }
  }

  return new Response("Not Found", { status: 404 });
}

serve(handler);
