const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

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

function findAudioTool(tools) {
  const ranked = tools.map(tool => {
    const text = (tool.name + " " + (tool.description || "")).toLowerCase();
    let score = 0;
    if (/youtube|youtu\.be/.test(text)) score += 5;
    if (/audio|mp3/.test(text)) score += 5;
    if (/download|convert/.test(text)) score += 3;
    if (/video/.test(text)) score += 1;
    if (/transcript|subtitle|caption|search/.test(text)) score -= 8;
    return { tool, score };
  }).sort((a, b) => b.score - a.score);
  return ranked[0]?.score >= 5 ? ranked[0].tool : null;
}

function buildToolArguments(tool, videoUrl) {
  const schema = tool.inputSchema || {};
  const properties = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  const args = {};
  const entries = Object.entries(properties);
  const urlEntry = entries.find(([key]) => /^(url|video_url|youtube_url|link|video_link)$/i.test(key))
    || entries.find(([key]) => /(url|link)/i.test(key));
  const idEntry = entries.find(([key]) => /^(videoid|video_id|youtubeid|youtube_id|id)$/i.test(key));

  const videoId = new URL(videoUrl).searchParams.get("v");
  if (urlEntry) args[urlEntry[0]] = videoUrl;
  else if (idEntry) args[idEntry[0]] = videoId;
  else {
    // Some RapidAPI MCP tools expose an incomplete or nonstandard input schema.
    // Use the common MCP argument name as a compatibility fallback.
    args.videoId = videoId;
  }

  for (const [key, spec] of entries) {
    const lower = key.toLowerCase();
    if (key in args) continue;
    if (/^(format|output_format|audio_format|extension)$/i.test(lower)) args[key] = "mp3";
    else if (/^(quality|audio_quality|bitrate)$/i.test(lower) && spec.type === "string") args[key] = "mid";
    else if (/^(type|media_type|mode|content_type)$/i.test(lower)) args[key] = "audio";
    else if (/^(audio_only|only_audio|extract_audio)$/i.test(lower)) args[key] = true;
    else if (/^(quality|audio_quality|bitrate)$/i.test(lower) && spec.type === "string") args[key] = "best";
  }

  for (const key of required) {
    if (key in args) continue;
    const spec = properties[key] || {};
    const lower = key.toLowerCase();
    if (/format|extension/i.test(lower)) args[key] = "mp3";
    else if (/quality|bitrate/i.test(lower)) args[key] = spec.enum?.includes("mid") ? "mid" : spec.enum?.[0] ?? "mid";
    else if (/type|mode|media/i.test(lower)) args[key] = "audio";
    else if (/audio.?only|extract.?audio/i.test(lower)) args[key] = true;
    else if (spec.type === "boolean") args[key] = false;
    else if (spec.type === "number" || spec.type === "integer") args[key] = spec.enum?.[0] ?? 0;
    else if (spec.enum?.length) {
      args[key] = spec.enum.includes("audio") ? "audio" : spec.enum.includes("mp3") ? "mp3" : spec.enum[0];
    } else if (spec.type === "string") {
      throw new Error("MCP tool requires an unsupported input: " + key);
    }
  }
  return args;
}

function extractResult(result) {
  const urls = [];
  const audioBuffers = [];
  let title = "audio";

  function walk(value, keyHint = "") {
    if (!value) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, keyHint);
      return;
    }
    if (typeof value === "string") {
      if (/^https?:\/\/\S+$/i.test(value.trim()) && /(audio|mp3|download|file|url|link)/i.test(keyHint)) {
        urls.push(value.trim());
      }
      return;
    }
    if (typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      const lower = key.toLowerCase();
      if (/^(title|name|filename|file_name|video_title|videotitle|fulltitle|track_name|tracktitle)$/i.test(lower) && typeof child === "string") {
        title = child.replace(/\.(mp3|m4a|aac|wav)$/i, "");
      }
      if (typeof child === "string" && /^https?:\/\/\S+$/i.test(child.trim()) &&
          /(audio|mp3|download|file|url|link)/i.test(lower)) {
        urls.push(child.trim());
      } else {
        walk(child, lower);
      }
    }
  }

  for (const item of (result.content || [])) {
    if (item.type === "audio" && typeof item.data === "string") {
      audioBuffers.push({ buffer: Buffer.from(item.data, "base64"), mimeType: item.mimeType || "audio/mpeg" });
    } else if (item.type === "resource") {
      const resource = item.resource || {};
      if (resource.blob) audioBuffers.push({
        buffer: Buffer.from(resource.blob, "base64"),
        mimeType: resource.mimeType || "audio/mpeg"
      });
      if (resource.uri) urls.push(resource.uri);
      walk(resource, "resource");
    } else if (item.type === "text" && typeof item.text === "string") {
      const raw = item.text.trim();
      try {
        walk(JSON.parse(raw));
      } catch {
        const markdownLink = raw.match(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/i);
        const plainUrl = raw.match(/https?:\/\/[^\s"'<>]+/i);
        if (markdownLink) urls.push(markdownLink[1]);
        else if (plainUrl) urls.push(plainUrl[0].replace(/[),.;]+$/, ""));
        const titleMatch = raw.match(/(?:title|filename|name)\s*[:=]\s*["']?([^"'\\n]+)/i);
        if (titleMatch) title = titleMatch[1].trim();
      }
    }
  }
  return { urls: [...new Set(urls)], audioBuffers, title };
}

async function getYouTubeTitle(videoId) {
  try {
    const url = "https://www.youtube.com/oembed?format=json&url=" +
      encodeURIComponent("https://www.youtube.com/watch?v=" + videoId);
    const response = await fetch(url);
    if (!response.ok) return "";
    const data = await response.json();
    return typeof data.title === "string" ? data.title : "";
  } catch {
    return "";
  }
}

function isAudioContentType(value) {
  return /^audio\//i.test(value || "") ||
    /application\/octet-stream/i.test(value || "") ||
    /binary\/octet-stream/i.test(value || "");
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

  const apiKey = process.env.RAPIDAPI_MCP_KEY;
  const apiHost = process.env.RAPIDAPI_MCP_HOST;
  if (!apiKey || !apiHost) {
    return res.status(500).json({ error: "MCP converter is not configured." });
  }

  let client;
  try {
    let listed;
    let lastConnectionError;
    // Retry only MCP session setup. Never repeat the conversion call automatically.
    for (let attempt = 0; attempt < 2; attempt++) {
      const sessionClient = new Client({ name: "ytmp3-converter", version: "1.0.0" });
      try {
        const transport = new StreamableHTTPClientTransport(
          new URL("https://mcp.rapidapi.com"),
          { requestInit: { headers: { "x-api-host": apiHost, "x-api-key": apiKey } } }
        );
        await sessionClient.connect(transport);
        listed = await sessionClient.listTools();
        client = sessionClient;
        break;
      } catch (error) {
        lastConnectionError = error;
        await sessionClient.close().catch(() => {});
        if (attempt === 1) throw lastConnectionError;
        await new Promise(resolve => setTimeout(resolve, 350));
      }
    }

    if (!client || !listed) {
      throw lastConnectionError || new Error("Could not establish an MCP session.");
    }
    const tool = findAudioTool(listed.tools || []);
    if (!tool) {
      return res.status(502).json({ error: "No compatible audio downloader tool was found on the MCP server." });
    }

    const result = await client.callTool({
      name: tool.name,
      arguments: buildToolArguments(tool, "https://www.youtube.com/watch?v=" + videoId)
    });

    if (result.isError) {
      const detail = (result.content || []).filter(item => item.type === "text")
        .map(item => item.text).join(" ").slice(0, 500);
      return res.status(502).json({ error: detail || "The MCP conversion tool returned an error." });
    }

    const extracted = extractResult(result);
    let audioBuffer = extracted.audioBuffers.find(item => /^audio\/mpeg|audio\/mp3/i.test(item.mimeType))?.buffer;
    if (!audioBuffer && extracted.audioBuffers.length) audioBuffer = extracted.audioBuffers[0].buffer;

    if (!audioBuffer && extracted.urls.length) {
      const download = await fetch(extracted.urls[0]);
      if (!download.ok || !download.body) {
        return res.status(502).json({ error: "Could not retrieve the audio file returned by MCP." });
      }
      const contentType = download.headers.get("content-type") || "";
      if (!isAudioContentType(contentType)) {
        return res.status(502).json({ error: "MCP did not return an audio-only file." });
      }
      const bytes = await download.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > 120 * 1024 * 1024) {
        return res.status(413).json({ error: "The audio file is empty or too large." });
      }
      audioBuffer = Buffer.from(bytes);
    }

    if (!audioBuffer?.length) {
      return res.status(502).json({ error: "MCP did not return a downloadable audio file." });
    }
    if (audioBuffer.length > 120 * 1024 * 1024) {
      return res.status(413).json({ error: "The audio file is too large." });
    }

    const detectedTitle = extracted.title && extracted.title !== "audio"
      ? extracted.title
      : await getYouTubeTitle(videoId);
    const filename = safeFilename(detectedTitle || "audio") + ".mp3";
    res.statusCode = 200;
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", String(audioBuffer.length));
    res.setHeader("Content-Disposition",
      "attachment; filename=\"audio.mp3\"; filename*=UTF-8''" + encodeURIComponent(filename));
    res.setHeader("X-Audio-Filename", encodeURIComponent(filename));
    res.setHeader("Cache-Control", "no-store");
    return res.end(audioBuffer);
  } catch (error) {
    console.error("MCP converter error:", error);
    if (!res.headersSent) {
      return res.status(502).json({ error: "MCP conversion failed. Check the MCP tool configuration and try again." });
    }
    return res.destroy(error);
  } finally {
    if (client) await client.close().catch(() => {});
  }
};

module.exports.config = { maxDuration: 60 };
