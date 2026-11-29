const form = document.getElementById("convert-form");
const userUrl = document.getElementById("user-url");
const pasteButton = document.getElementById("paste-button");
const themeToggle = document.getElementById("theme-toggle");
const toast = document.getElementById("toast");
const processing = document.getElementById("processing");
const resultPanel = document.getElementById("result-panel");
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function getVideoId(value) {
  try {
    const url = new URL(value.trim());
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || null;
    if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
      if (url.pathname === "/watch") return url.searchParams.get("v");
      const parts = url.pathname.split("/").filter(Boolean);
      if (["shorts", "embed", "live"].includes(parts[0])) return parts[1] || null;
    }
  } catch {}
  return null;
}

function downloadAudio(result) {
  const link = document.createElement("a");
  link.href = result.link;
  const extension = (result.mimeType || "").toLowerCase() === "audio/mpeg" ? "mp3" : "m4a";
  link.download = `${result.title || "audio"}.${extension}`;
  link.rel = "noopener noreferrer";
  link.className = "primary-button download-button";
  link.textContent = "Download Audio";
  resultPanel.appendChild(link);
}

pasteButton.addEventListener("click", async () => {
  try {
    const value = await navigator.clipboard.readText();
    if (!value) return showToast("Clipboard is empty.");
    userUrl.value = value.trim();
    userUrl.focus();
    showToast("Link pasted.");
  } catch {
    userUrl.focus();
    showToast("Clipboard access is unavailable. Paste with Ctrl + V.");
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const value = userUrl.value.trim();
  if (!value) {
    userUrl.focus();
    return showToast("Paste a link first.");
  }

  const videoId = getVideoId(value);
  if (!videoId) {
    userUrl.focus();
    return showToast("That link doesn't look like a supported YouTube URL.");
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  processing.hidden = false;
  resultPanel.hidden = true;
  resultPanel.replaceChildren();
  processing.querySelector(".loader-ring").style.display = "";
  document.getElementById("status-title").textContent = "Preparing your audio";
  document.getElementById("status-copy").textContent = "Contacting the conversion service…";

  try {
    const response = await fetch("/api/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoId })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Conversion failed. Please try again.");
    if (!data.link) throw new Error("The service did not return an audio link.");

    processing.hidden = true;
    const title = document.createElement("strong");
    title.textContent = data.title || "Your audio is ready";
    const copy = document.createElement("p");
    copy.textContent = "Your audio is ready. Press the button below to download it.";
    resultPanel.append(title, copy);
    downloadAudio(data);
    resultPanel.hidden = false;
    showToast("Your audio is ready to download.");
  } catch (error) {
    processing.hidden = true;
    showToast(error.message || "Something went wrong.");
  } finally {
    submitButton.disabled = false;
  }
});

themeToggle.addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]').content = next === "dark" ? "#141218" : "#f5f2fa";
  themeToggle.setAttribute("aria-label", next === "dark" ? "Switch to light theme" : "Switch to dark theme");
});
