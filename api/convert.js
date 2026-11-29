const { spawn } = require("node:child_process");
const { createWriteStream } = require("node:fs");
const { mkdtemp, rm } = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const { Readable } = require("node:stream");
const { randomUUID } = require("node:crypto");
const ffmpegPath = require("ffmpeg-static");

function safeFilename(value) {
  const cleaned = String(value || "audio")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 150);
  return cleaned || "audio";
}

function sendError(res, status, message) {
  if (!res.headersSent) return res.status(status).json({ error: message });
  res.destroy(new Error(message));
}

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
  if (!ffmpegPath) {
    return res.status(500).json({ error: "MP3 conversion is unavailable on this deployment." });
  }

  let tempDir;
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
      return res.status(upstream.status).json({
        error: data.message || data.error || "The conversion service returned an error."
      });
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
      return res.status(502).json({ error: "The service did not return an audio-only source." });
    }

    const sourceResponse = await fetch(audio.download_url);
    if (!sourceResponse.ok || !sourceResponse.body) {
      return res.status(502).json({ error: "Could not retrieve the audio source." });
    }

    const declaredSize = Number(sourceResponse.headers.get("content-length") || 0);
    const maxBytes = 120 * 1024 * 1024;
    if (declaredSize > maxBytes) {
      return res.status(413).json({ error: "The audio file is too large to convert here." });
    }

    tempDir = await mkdtemp(path.join(os.tmpdir(), "ytmp3-"));
    const inputPath = path.join(tempDir, `${randomUUID()}.m4a`);
    let received = 0;
    const limiter = new (require("node:stream").Transform)({
      transform(chunk, encoding, callback) {
        received += chunk.length;
        if (received > maxBytes) return callback(new Error("Audio source exceeds the size limit."));
        callback(null, chunk);
      }
    });

    await pipeline(Readable.fromWeb(sourceResponse.body), limiter, createWriteStream(inputPath));

    const filename = `${safeFilename(data.title)}.mp3`;
    const encodedFilename = encodeURIComponent(filename);
    const ffmpeg = spawn(ffmpegPath, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", inputPath,
      "-vn", "-map", "0:a:0",
      "-codec:a", "libmp3lame",
      "-b:a", "192k",
      "-f", "mp3",
      "pipe:1"
    ], { stdio: ["ignore", "pipe", "pipe"] });

    let stderr = "";
    ffmpeg.stderr.on("data", chunk => {
      if (stderr.length < 8000) stderr += chunk.toString();
    });

    res.statusCode = 200;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Disposition", `attachment; filename="audio.mp3"; filename*=UTF-8''${encodedFilename}`);
    res.setHeader("X-Audio-Filename", encodedFilename);
    res.setHeader("Cache-Control", "no-store");
    ffmpeg.stdout.pipe(res);

    const [code] = await new Promise((resolve, reject) => {
      ffmpeg.once("error", reject);
      ffmpeg.once("close", (exitCode, signal) => resolve([exitCode, signal]));
      res.once("close", () => {
        if (!res.writableEnded) ffmpeg.kill("SIGTERM");
      });
    });

    if (code !== 0) {
      if (!res.destroyed) res.destroy(new Error(stderr || "MP3 conversion failed."));
      return;
    }
  } catch (error) {
    if (!res.headersSent) {
      const message = error?.message?.includes("size limit")
        ? "The audio file is too large to convert here."
        : "MP3 conversion failed. Please try again.";
      return sendError(res, error?.message?.includes("size limit") ? 413 : 502, message);
    }
    if (!res.destroyed) res.destroy(error);
  } finally {
    if (tempDir) await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
};

module.exports.config = { maxDuration: 60 };
