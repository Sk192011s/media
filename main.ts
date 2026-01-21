import { serve } from "https://deno.land/std@0.177.0/http/server.ts";

const HTML = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>MF Direct Downloader</title>
    <style>
        body { font-family: sans-serif; max-width: 600px; margin: 2rem auto; padding: 1rem; background: #f0f2f5; }
        .card { background: white; padding: 2rem; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
        h2 { text-align: center; color: #1a73e8; margin-top: 0; }
        input { width: 100%; padding: 12px; margin: 10px 0; border: 2px solid #ddd; border-radius: 8px; box-sizing: border-box; font-size: 16px; }
        button { width: 100%; padding: 12px; background: #1a73e8; color: white; border: none; border-radius: 8px; font-size: 16px; font-weight: bold; cursor: pointer; transition: 0.2s; }
        button:hover { background: #1557b0; }
        #result { margin-top: 20px; display: none; background: #e8f0fe; padding: 15px; border-radius: 8px; word-break: break-all; }
        .label { font-size: 12px; color: #5f6368; font-weight: bold; text-transform: uppercase; letter-spacing: 0.5px; }
    </style>
</head>
<body>
    <div class="card">
        <h2>MediaFire Bypass & Force Download</h2>
        <input type="text" id="mfLink" placeholder="Paste MediaFire Link (e.g., https://mediafire.com/file/...)">
        <button onclick="generateLink()">Get Direct Link</button>
        
        <div id="result">
            <div class="label">Generated Proxy Link:</div>
            <div id="outLink" style="color: #1a73e8; margin: 10px 0;"></div>
            <button onclick="copyLink()" style="background: #34a853;">Copy Link</button>
        </div>
        <p style="font-size: 12px; color: #666; margin-top: 15px; text-align: center;">
            Supports: VPN Bypass | Video Seeking | Force Download
        </p>
    </div>

    <script>
        function generateLink() {
            const input = document.getElementById('mfLink').value.trim();
            if (!input) return alert("Please enter a link");
            
            // Build the proxy URL
            const baseUrl = window.location.origin;
            const proxyUrl = baseUrl + "/stream?url=" + encodeURIComponent(input);
            
            document.getElementById('outLink').innerText = proxyUrl;
            document.getElementById('result').style.display = 'block';
        }

        function copyLink() {
            const linkText = document.getElementById('outLink').innerText;
            navigator.clipboard.writeText(linkText).then(() => alert("Copied!"));
        }
    </script>
</body>
</html>
`;

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // 1. Home Page UI
  if (url.pathname === "/") {
    return new Response(HTML, { headers: { "content-type": "text/html" } });
  }

  // 2. Stream Handler (This does the magic)
  if (url.pathname === "/stream") {
    const mfUrl = url.searchParams.get("url");
    if (!mfUrl) return new Response("Missing URL", { status: 400 });

    try {
      // Step A: Fetch the MediaFire Page content to find the REAL link
      // We fake a User-Agent so MediaFire thinks we are a real browser
      const pageResp = await fetch(mfUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
        }
      });
      const pageText = await pageResp.text();

      // Step B: Regex Scraper to find the direct download link
      // MediaFire usually puts the link in 'href' with id="downloadButton"
      // We try two common patterns to be safe.
      let match = pageText.match(/href="([^"]+)"\s+id="downloadButton"/);
      
      // If first pattern fails, try the reverse order
      if (!match) {
        match = pageText.match(/id="downloadButton"\s+href="([^"]+)"/);
      }
      
      // If still not found, try searching by aria-label (another common pattern)
      if (!match) {
        match = pageText.match(/aria-label="Download file"\s+href="([^"]+)"/);
      }

      if (!match || !match[1]) {
        return new Response("Error: Cannot find download button on MediaFire page. Link might be broken or password protected.", { status: 500 });
      }

      const directLink = match[1]; // This is the actual file link (e.g., https://download123.mediafire.com/...)

      // Step C: Stream the actual file with Range support
      const rangeHeader = req.headers.get("Range");
      const headers = new Headers();
      // Important: Forward the Range header to allow video seeking (rewind/forward)
      if (rangeHeader) {
        headers.set("Range", rangeHeader);
      }
      
      const fileResp = await fetch(directLink, { headers });

      // Step D: Prepare headers for the User
      const responseHeaders = new Headers(fileResp.headers);
      
      // FORCE DOWNLOAD LOGIC
      // Check if we can grab the filename from the URL to name it properly
      let filename = "video.mp4";
      const nameMatch = mfUrl.match(/\/file\/[^/]+\/([^/]+)/);
      if (nameMatch && nameMatch[1]) {
          filename = nameMatch[1];
      }
      // 'attachment' tells the browser to download instead of play
      responseHeaders.set("Content-Disposition", `attachment; filename="${filename}"`);
      
      // Allow Cross-Origin for players
      responseHeaders.set("Access-Control-Allow-Origin", "*");

      // Return the stream
      return new Response(fileResp.body, {
        status: fileResp.status,
        headers: responseHeaders,
      });

    } catch (err) {
      return new Response(`Server Error: ${err.message}`, { status: 500 });
    }
  }

  return new Response("Not Found", { status: 404 });
}

serve(handler);
