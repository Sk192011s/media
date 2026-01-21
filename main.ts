// main.ts

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>MediaFire Proxy Generator</title>
    <style>
        body { font-family: sans-serif; max-width: 600px; margin: 2rem auto; padding: 0 1rem; background: #f4f4f9; }
        h1 { text-align: center; color: #333; }
        .card { background: white; padding: 2rem; border-radius: 8px; box-shadow: 0 2px 5px rgba(0,0,0,0.1); }
        input { width: 100%; padding: 10px; margin-bottom: 10px; border: 1px solid #ddd; border-radius: 4px; box-sizing: border-box; }
        button { width: 100%; padding: 10px; background: #007bff; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 16px; }
        button:hover { background: #0056b3; }
        #result { margin-top: 20px; word-break: break-all; display: none; }
        .copy-btn { background: #28a745; margin-top: 5px; }
        .note { font-size: 0.85rem; color: #666; margin-top: 15px; }
    </style>
</head>
<body>
    <div class="card">
        <h1>MediaFire Link Proxy</h1>
        <input type="text" id="mfLink" placeholder="Paste MediaFire Link here (e.g., https://mediafire.com/file/...)">
        <button onclick="generateLink()">Generate Proxy Link</button>
        
        <div id="result">
            <p><strong>Generated Link:</strong></p>
            <div id="outLink" style="color: #007bff; margin-bottom: 10px;"></div>
            <button class="copy-btn" onclick="copyLink()">Copy Link</button>
        </div>
        <div class="note">
            <p>Features:</p>
            <ul>
                <li>Bypasses VPN requirements via Deno Proxy.</li>
                <li>Supports Video Seeking (Range Requests).</li>
                <li>Forces Download in Browser.</li>
            </ul>
        </div>
    </div>

    <script>
        function generateLink() {
            const input = document.getElementById('mfLink').value.trim();
            if (!input) return alert("Please enter a link");
            
            // Current domain url
            const baseUrl = window.location.origin;
            const proxyUrl = baseUrl + "/proxy?url=" + encodeURIComponent(input);
            
            document.getElementById('outLink').innerText = proxyUrl;
            document.getElementById('result').style.display = 'block';
        }

        function copyLink() {
            const linkText = document.getElementById('outLink').innerText;
            navigator.clipboard.writeText(linkText).then(() => {
                alert("Copied to clipboard!");
            });
        }
    </script>
</body>
</html>
`;

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // 1. Show UI if access root
  if (url.pathname === "/") {
    return new Response(HTML, {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  // 2. Proxy Handler
  if (url.pathname === "/proxy") {
    const targetUrl = url.searchParams.get("url");
    if (!targetUrl) return new Response("Missing URL parameter", { status: 400 });

    try {
      // Step A: Fetch the MediaFire Page to scrape the direct link
      const mfPageResp = await fetch(targetUrl, {
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
        }
      });
      const mfHtml = await mfPageResp.text();

      // Simple regex to find the download button link
      // MediaFire usually puts it in an anchor with aria-label="Download file" or id="downloadButton"
      const match = mfHtml.match(/href="([^"]+)"\s+id="downloadButton"/);
      
      if (!match || !match[1]) {
        return new Response("Could not find direct download link. MediaFire layout might have changed or file is deleted.", { status: 500 });
      }

      const directLink = match[1];

      // Step B: Stream the actual file
      // Verify Range header for video seeking
      const rangeHeader = req.headers.get("Range");
      const headers = new Headers();
      if (rangeHeader) {
        headers.set("Range", rangeHeader);
      }

      const fileResp = await fetch(directLink, { headers });

      // Step C: Prepare Response Headers
      const respHeaders = new Headers(fileResp.headers);
      
      // Force Download Logic: Set Content-Disposition to attachment
      // Try to get filename from original url or default
      let filename = "download.file";
      const nameMatch = targetUrl.match(/\/file\/[^/]+\/(.+?)(\/file)?$/);
      if (nameMatch && nameMatch[1]) {
          filename = nameMatch[1];
      }
      respHeaders.set("Content-Disposition", `attachment; filename="${filename}"`);
      
      // Handle CORS
      respHeaders.set("Access-Control-Allow-Origin", "*");

      return new Response(fileResp.body, {
        status: fileResp.status,
        headers: respHeaders,
      });

    } catch (e) {
      return new Response(`Error: ${e.message}`, { status: 500 });
    }
  }

  return new Response("Not Found", { status: 404 });
}

serve(handler);
