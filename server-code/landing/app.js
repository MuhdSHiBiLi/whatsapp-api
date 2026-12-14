const COUNCIL_PORTAL_URL = "https://studentscouncil2k26.ssfkondottydivision.site";
const EVENT_STATUS_URL = `${COUNCIL_PORTAL_URL}/api/council/event-status`;
const FALLBACK_EVENT_ISO = "2026-12-11T18:00:00+05:30";

let targetIso = FALLBACK_EVENT_ISO;
let serverOffsetMs = 0;

function pad2(n) {
  return String(Math.max(0, n)).padStart(2, "0");
}

function updateCountdown() {
  const daysEl = document.getElementById("cd-days");
  const hoursEl = document.getElementById("cd-hours");
  const minsEl = document.getElementById("cd-mins");
  const secsEl = document.getElementById("cd-secs");
  const statusEl = document.getElementById("cd-status");
  if (!daysEl || !hoursEl || !minsEl || !secsEl) return;

  const targetMs = new Date(targetIso).getTime();
  const nowMs = Date.now() + serverOffsetMs;
  const diff = Math.max(0, targetMs - nowMs);

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const mins = Math.floor((diff / (1000 * 60)) % 60);
  const secs = Math.floor((diff / 1000) % 60);

  daysEl.textContent = pad2(days);
  hoursEl.textContent = pad2(hours);
  minsEl.textContent = pad2(mins);
  secsEl.textContent = pad2(secs);

  if (statusEl) {
    statusEl.textContent =
      diff <= 0 ? "The Programme Has Begun!" : "Registration Open";
  }
}

async function syncEventStatus() {
  try {
    const res = await fetch(EVENT_STATUS_URL);
    if (!res.ok) return;
    const data = await res.json();
    const ev = data && data.event;
    if (!ev) return;

    if (ev.eventIso) targetIso = ev.eventIso;
    if (ev.serverNowIso) {
      serverOffsetMs = Date.parse(ev.serverNowIso) - Date.now();
    }

    const metaEl = document.getElementById("event-meta-label");
    const venueEl = document.getElementById("modal-venue-name");
      const modalDateEl = document.getElementById("modal-date-time");
      if (ev.eventIso) {
        const d = new Date(ev.eventIso);
          const shortDateLabel = new Intl.DateTimeFormat("en-US", {
            timeZone: "Asia/Kolkata",
            month: "short",
            day: "numeric",
            year: "numeric",
          }).format(d);
          const fullDateLabel = new Intl.DateTimeFormat("en-US", {
            timeZone: "Asia/Kolkata",
            month: "long",
            day: "numeric",
            year: "numeric",
          }).format(d);
          const timeLabel = new Intl.DateTimeFormat("en-US", {
            timeZone: "Asia/Kolkata",
            hour: "numeric",
            minute: "2-digit",
            hour12: true,
          }).format(d);
          if(metaEl) {
            metaEl.textContent = `${shortDateLabel} · ${timeLabel} · ${ev.venue || "Morayur"}`;
          }
      if(modalDateEl) {
            modalDateEl.textContent = `${fullDateLabel} · ${timeLabel} IST`;
          }
        }
    if (venueEl && ev.venue) {
          venueEl.textContent = ev.venue;
        }
        updateCountdown();
      } catch {
        // Static fallback remains active if API is unreachable locally
      }
    }

    function openModal(id) {
      const modal = document.getElementById(id);
      if (!modal) return;
      modal.classList.add("open");
      document.body.style.overflow = "hidden";
    }

    function closeModal(modal) {
      if (!modal) return;
      modal.classList.remove("open");
      document.body.style.overflow = "";
    }

    document.addEventListener("DOMContentLoaded", () => {
      updateCountdown();
      setInterval(updateCountdown, 1000);
      syncEventStatus();

      document.querySelectorAll("[data-modal-open]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openModal(btn.getAttribute("data-modal-open"));
        });
      });

      document.querySelectorAll("[data-modal-close]").forEach((btn) => {
        btn.addEventListener("click", () => {
          closeModal(btn.closest(".modal-backdrop"));
        });
      });

      document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
        backdrop.addEventListener("click", (e) => {
          if (e.target === backdrop) closeModal(backdrop);
        });
      });

      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          document
            .querySelectorAll(".modal-backdrop.open")
            .forEach((m) => closeModal(m));
        }
      });
    });
