export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const videoId = typeof req.body?.videoId === "string" ? req.body.videoId : "";
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: "Invalid YouTube video ID." });
  }

  const apiKey = process.env.RAPIDAPI_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "Converter API is not configured." });
  }

  try {
    const endpoint = new URL("https://youtube-mp3-2025.p.rapidapi.com/v1/social/youtube/audio");
    endpoint.searchParams.set("id", videoId);
    endpoint.searchParams.set("quality", "128kbps");

    const upstream = await fetch(endpoint, {
      method: "GET",
      headers: {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": "youtube-mp3-2025.p.rapidapi.com"
      }
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: data.message || "The conversion service returned an error." });
    }
    if (typeof data.link !== "string" || !/^https?:\/\//i.test(data.link)) {
      return res.status(502).json({ error: data.message || "No downloadable audio link was returned." });
    }

    return res.status(200).json({ title: data.title || "audio", link: data.link });
  } catch {
    return res.status(502).json({ error: "Could not reach the conversion service." });
  }
}
