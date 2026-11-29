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

form.addEventListener("submit", (event) => {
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
  processing.hidden = false;
  resultPanel.hidden = true;
  document.getElementById("status-title").textContent = "Link checked";
  document.getElementById("status-copy").textContent = "The interface is ready. A permitted audio-conversion service still needs to be connected.";
  processing.querySelector(".loader-ring").style.display = "none";
  showToast("Link format looks good.");
});

themeToggle.addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]').content = next === "dark" ? "#141218" : "#f5f2fa";
  themeToggle.setAttribute("aria-label", next === "dark" ? "Switch to light theme" : "Switch to dark theme");
});
