// NovaTrack Track of the Week (TOTW) — Map Chooser Spotlight
(() => {
    const TOTW_DATA_URL = "data/totw.json";
    const ENV_NAMES = { 0: "Summer", 1: "Winter", 2: "Desert" };

    function formatTime(timeObj) {
        if (!timeObj) return null;
        if (typeof timeObj.toFormattedString === "function") {
            try {
                return timeObj.toFormattedString();
            } catch {
                // fallback below
            }
        }
        const frames =
            typeof timeObj.frames === "number"
                ? timeObj.frames
                : typeof timeObj.numberOfFrames === "number"
                ? timeObj.numberOfFrames
                : null;
        if (frames == null) return null;
        const totalMs = Math.round((frames / 1000) * 1000);
        const mins = Math.floor(totalMs / 60000);
        const secs = Math.floor((totalMs % 60000) / 1000);
        const ms = totalMs % 1000;
        const secStr = mins > 0 ? String(secs).padStart(2, "0") : String(secs);
        const msStr = String(ms).padStart(3, "0");
        return mins > 0 ? `${mins}:${secStr}.${msStr}` : `${secStr}.${msStr}s`;
    }

    function buildTrophyIcon() {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "currentColor");
        svg.setAttribute("aria-hidden", "true");
        svg.classList.add("button-icon", "nt-totw-btn-icon");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
            "d",
            "M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0 0 11 15.9V19H7v2h10v-2h-4v-3.1a5.01 5.01 0 0 0 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"
        );
        svg.appendChild(path);
        return svg;
    }

    async function loadTotwBundle() {
        const res = await fetch(TOTW_DATA_URL, { cache: "no-cache" });
        if (!res.ok) {
            throw new Error(`Could not load TOTW config (HTTP ${res.status})`);
        }
        const meta = await res.json();
        let rawTrackCode = typeof meta?.trackCode === "string" ? meta.trackCode.trim() : "";

        if (!rawTrackCode && typeof meta?.trackUrl === "string" && meta.trackUrl.trim()) {
            const trackRes = await fetch(meta.trackUrl.trim(), { cache: "no-cache" });
            if (!trackRes.ok) {
                throw new Error(`Could not load TOTW track file (HTTP ${trackRes.status})`);
            }
            rawTrackCode = (await trackRes.text()).trim();
        }

        if (!rawTrackCode) {
            throw new Error("TOTW config is missing both trackUrl and trackCode.");
        }

        const parseFn = window.__ntRecordSyncDeps?.parseTrackExport;
        if (typeof parseFn !== "function") {
            throw new Error("Track parser not ready yet. Please try again.");
        }

        const parsed = parseFn(rawTrackCode);
        if (!parsed || !parsed.trackData) {
            throw new Error("TOTW track code could not be parsed.");
        }

        const trackData = parsed.trackData;
        const trackMetadata = parsed.trackMetadata || {
            name: meta.name || "Track of the Week",
            author: meta.author || "Community",
            lastModified: null,
        };
        const trackId = trackData.getId();
        const generatedThumb = trackData.createThumbnail();

        return {
            week: meta.week || "This Week",
            name: meta.name || trackMetadata.name || "Track of the Week",
            author: meta.author || trackMetadata.author || "Community",
            environment: meta.environment || ENV_NAMES[trackData.environment] || "Summer",
            description: meta.description || "",
            category: meta.category === "custom" ? "custom" : "community",
            thumbnailUrl: meta.thumbnail || null,
            generatedThumb,
            trackId,
            trackData,
            trackMetadata,
        };
    }

    async function resolvePersonalBest(trackId) {
        const deps = window.__ntRecordSyncDeps;
        if (!deps) return null;
        const { profileManager, recordManager, networkManager } = deps;
        const slot = profileManager.profileSlot;
        const profile = profileManager.getCurrentUserProfile?.() || profileManager.getUserProfile(slot);
        let localTime = recordManager.getRecordTime(slot, trackId);

        if (profile?.tokenHash && networkManager?.getLeaderboardUserEntry) {
            try {
                const entry = await networkManager.getLeaderboardUserEntry(profile.tokenHash, trackId, true);
                if (entry?.time) {
                    if (!localTime || entry.time.lessThan(localTime)) {
                        localTime = entry.time;
                        recordManager.syncRecord(slot, trackId, entry).catch(() => {});
                    }
                    return { time: localTime, position: entry.position };
                }
            } catch {
                // Offline or unreachable leaderboard — fall back to local PB
            }
        }

        return localTime ? { time: localTime, position: null } : null;
    }

    function openTotwOverlay(mapChooser) {
        document.getElementById("nt-totw-overlay")?.remove();

        const overlay = document.createElement("div");
        overlay.id = "nt-totw-overlay";
        overlay.className = "nt-totw-overlay";

        const modal = document.createElement("div");
        modal.className = "nt-totw-modal";

        const header = document.createElement("div");
        header.className = "nt-totw-header";

        const titleWrap = document.createElement("div");
        titleWrap.className = "nt-totw-title-wrap";
        const badge = document.createElement("span");
        badge.className = "nt-totw-badge";
        badge.textContent = "TRACK OF THE WEEK";
        const weekEl = document.createElement("span");
        weekEl.className = "nt-totw-week";
        weekEl.textContent = "Loading...";
        titleWrap.appendChild(badge);
        titleWrap.appendChild(weekEl);

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "button nt-totw-close";
        closeBtn.textContent = "×";
        closeBtn.title = "Close";
        closeBtn.setAttribute("aria-label", "Close Track of the Week");

        header.appendChild(titleWrap);
        header.appendChild(closeBtn);
        modal.appendChild(header);

        const content = document.createElement("div");
        content.className = "nt-totw-content";
        modal.appendChild(content);

        overlay.appendChild(modal);
        mapChooser.appendChild(overlay);

        function close() {
            document.removeEventListener("keydown", onKeyDown);
            overlay.remove();
        }

        function onKeyDown(e) {
            if (e.key === "Escape") {
                e.stopPropagation();
                e.preventDefault();
                close();
            }
        }
        document.addEventListener("keydown", onKeyDown);
        closeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            close();
        });
        overlay.addEventListener("mousedown", (e) => {
            if (e.target === overlay) close();
        });

        async function render() {
            content.innerHTML = '<div class="nt-totw-loading">Loading Track of the Week...</div>';
            try {
                const totw = await loadTotwBundle();
                if (!overlay.isConnected) return;
                weekEl.textContent = totw.week;

                content.innerHTML = "";

                const card = document.createElement("div");
                card.className = "nt-totw-card";

                const previewWrap = document.createElement("div");
                previewWrap.className = "nt-totw-preview";
                if (totw.thumbnailUrl) {
                    const img = document.createElement("img");
                    img.src = totw.thumbnailUrl;
                    img.alt = totw.name;
                    previewWrap.appendChild(img);
                } else if (totw.generatedThumb) {
                    previewWrap.appendChild(totw.generatedThumb);
                }
                card.appendChild(previewWrap);

                const info = document.createElement("div");
                info.className = "nt-totw-info";

                const nameEl = document.createElement("h3");
                nameEl.className = "nt-totw-name";
                nameEl.textContent = totw.name;
                info.appendChild(nameEl);

                const metaLine = document.createElement("div");
                metaLine.className = "nt-totw-meta";
                metaLine.textContent = `By ${totw.author} • ${totw.environment}`;
                info.appendChild(metaLine);

                if (totw.description) {
                    const descEl = document.createElement("p");
                    descEl.className = "nt-totw-desc";
                    descEl.textContent = totw.description;
                    info.appendChild(descEl);
                }

                const pbEl = document.createElement("div");
                pbEl.className = "nt-totw-pb";
                pbEl.textContent = "Personal Best: Checking...";
                info.appendChild(pbEl);

                const actions = document.createElement("div");
                actions.className = "nt-totw-actions";

                const playBtn = document.createElement("button");
                playBtn.type = "button";
                playBtn.className = "button nt-totw-play";
                playBtn.innerHTML = '<img class="button-icon" src="images/play.svg" alt=""> ';
                playBtn.appendChild(document.createTextNode("Play Track"));
                playBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    const launch = window.__ntMapChooserLaunch;
                    if (typeof launch !== "function") {
                        pbEl.textContent = "Track launcher is not ready. Try reopening the Map Chooser.";
                        return;
                    }
                    close();
                    const thumb = totw.thumbnailUrl || totw.generatedThumb;
                    launch(
                        totw.trackMetadata,
                        totw.trackData.environment,
                        () => Promise.resolve(totw.trackData),
                        totw.category,
                        totw.trackId,
                        thumb
                    );
                });

                actions.appendChild(playBtn);
                info.appendChild(actions);
                card.appendChild(info);
                content.appendChild(card);

                const pb = await resolvePersonalBest(totw.trackId);
                if (!overlay.isConnected) return;
                if (pb && pb.time) {
                    const formatted = formatTime(pb.time) || "Recorded";
                    const rankText = pb.position != null ? ` (Rank #${pb.position})` : "";
                    pbEl.textContent = `Personal Best: ${formatted}${rankText}`;
                    pbEl.classList.add("has-pb");
                } else {
                    pbEl.textContent = "Personal Best: No time set yet";
                }
            } catch (err) {
                if (!overlay.isConnected) return;
                weekEl.textContent = "Unavailable";
                content.innerHTML = "";
                const errBox = document.createElement("div");
                errBox.className = "nt-totw-error";
                errBox.textContent = err?.message || "Could not load Track of the Week.";
                const retryBtn = document.createElement("button");
                retryBtn.type = "button";
                retryBtn.className = "button nt-totw-retry";
                retryBtn.textContent = "Retry";
                retryBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    render();
                });
                content.appendChild(errBox);
                content.appendChild(retryBtn);
            }
        }

        render();
    }

    function ensureTotwButton() {
        const mapChooser = document.querySelector(".track-selection-ui");
        if (!mapChooser) return;
        const bar = mapChooser.querySelector(":scope > .bar");
        if (!bar || bar.querySelector("#nt-totw-bar-btn")) return;

        const btn = document.createElement("button");
        btn.id = "nt-totw-bar-btn";
        btn.type = "button";
        btn.className = "button nt-totw-bar-btn";
        btn.title = "Track of the Week";
        btn.appendChild(buildTrophyIcon());
        btn.appendChild(document.createTextNode(" TOTW"));

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openTotwOverlay(mapChooser);
        });

        const importBtn = bar.querySelector(".import-button");
        if (importBtn) {
            bar.insertBefore(btn, importBtn);
        } else {
            bar.appendChild(btn);
        }
    }

    function startObserver() {
        try {
            ensureTotwButton();
        } catch {
            // Keep observer resilient
        }
        const target = document.getElementById("ui") || document.body;
        if (!target) return;
        const observer = new MutationObserver(() => {
            try {
                ensureTotwButton();
            } catch {
                // Keep observer resilient
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startObserver);
    } else {
        startObserver();
    }
})();
