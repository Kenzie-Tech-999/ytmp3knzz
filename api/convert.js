module.exports = async function handler(req, res) {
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
    const form = new FormData();
    form.append("url", `https://www.youtube.com/watch?v=${videoId}`);

    const upstream = await fetch("https://youtube-to-mp3-converter-2026.p.rapidapi.com/output.php", {
      method: "POST",
      headers: {
        "x-rapidapi-key": apiKey,
        "x-rapidapi-host": "youtube-to-mp3-converter-2026.p.rapidapi.com"
      },
      body: form
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: data.message || data.error || "The conversion service returned an error." });
    }

    const audio = Array.isArray(data.medias)
      ? data.medias.find(item =>
          item &&
          String(item.type || "").toLowerCase() === "audio" &&
          typeof item.download_url === "string" &&
          /^https?:\/\//i.test(item.download_url)
        )
      : null;

    if (!audio) {
      return res.status(502).json({ error: "The service did not return an audio-only download." });
    }

    return res.status(200).json({
      title: data.title || "audio",
      link: audio.download_url,
      mimeType: audio.mime_type || audio.mimeType || "audio/mp4"
    });
  } catch {
    return res.status(502).json({ error: "Could not reach the conversion service." });
  }
};
