// NovaTrack Automatic Personal-Best Record Sync on Account Import
(() => {
    const BATCH_SIZE = 4;
    const BATCH_DELAY_MS = 180;
    const DONE_HIDE_DELAY_MS = 3600;

    let activeRunId = 0;
    let hideTimer = null;

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function ensureToast() {
        let toast = document.getElementById("nt-record-sync-toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "nt-record-sync-toast";
            toast.className = "nt-record-sync-toast hidden";
            toast.setAttribute("role", "status");
            toast.setAttribute("aria-live", "polite");

            const text = document.createElement("div");
            text.className = "nt-record-sync-text";
            toast.appendChild(text);

            const barTrack = document.createElement("div");
            barTrack.className = "nt-record-sync-bar";
            const barFill = document.createElement("div");
            barFill.className = "nt-record-sync-bar-fill";
            barTrack.appendChild(barFill);
            toast.appendChild(barTrack);

            document.body.appendChild(toast);
        }
        return toast;
    }

    function showToast(message, progressFraction, isDone = false) {
        const toast = ensureToast();
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        const textEl = toast.querySelector(".nt-record-sync-text");
        const fillEl = toast.querySelector(".nt-record-sync-bar-fill");
        if (textEl) textEl.textContent = message;
        if (fillEl) {
            const pct = Math.max(0, Math.min(100, Math.round(progressFraction * 100)));
            fillEl.style.width = `${pct}%`;
        }
        toast.classList.remove("hidden", "fading");
        toast.classList.toggle("done", isDone);

        if (isDone) {
            hideTimer = setTimeout(() => {
                toast.classList.add("fading");
                hideTimer = setTimeout(() => {
                    toast.classList.add("hidden");
                    toast.classList.remove("fading", "done");
                }, 320);
            }, DONE_HIDE_DELAY_MS);
        }
    }

    function collectBuiltInTrackIds(trackManager) {
        const seen = new Set();
        const ids = [];
        try {
            trackManager.forEachOfficialTrack((id) => {
                if (id && !seen.has(id)) {
                    seen.add(id);
                    ids.push(id);
                }
            });
        } catch (err) {
            console.warn("NovaTrack record sync: failed to list official tracks", err);
        }
        try {
            trackManager.forEachCommunityTrack((id) => {
                if (id && !seen.has(id)) {
                    seen.add(id);
                    ids.push(id);
                }
            });
        } catch (err) {
            console.warn("NovaTrack record sync: failed to list community tracks", err);
        }
        return ids;
    }

    async function syncSingleTrack(deps, slotIdx, expectedToken, tokenHash, trackId) {
        const { networkManager, profileManager, recordManager } = deps;
        // Abort if the slot changed mid-sync
        const currentProfile = profileManager.getUserProfile(slotIdx);
        if (!currentProfile || currentProfile.token !== expectedToken) return false;

        try {
            const entry = await networkManager.getLeaderboardUserEntry(tokenHash, trackId, true);
            if (!entry || !entry.time) return false;

            // Safeguard: never overwrite a faster local personal best with a slower one
            const existingTime = recordManager.getRecordTime(slotIdx, trackId);
            if (existingTime != null && !entry.time.lessThan(existingTime)) {
                return false;
            }

            // Re-verify profile didn't change while fetching
            const stillProfile = profileManager.getUserProfile(slotIdx);
            if (!stillProfile || stillProfile.token !== expectedToken) return false;

            const result = await recordManager.syncRecord(slotIdx, trackId, entry);
            return result === "Download";
        } catch {
            // Skip individual track failures gracefully
            return false;
        }
    }

    async function ntSyncImportedAccountRecords(slotIdx) {
        const deps = window.__ntRecordSyncDeps;
        if (!deps) return;

        const { trackManager, profileManager } = deps;
        const profile = profileManager.getUserProfile(slotIdx);
        if (!profile || !profile.tokenHash) return;

        const trackIds = collectBuiltInTrackIds(trackManager);
        if (trackIds.length === 0) return;

        const runId = ++activeRunId;
        const total = trackIds.length;
        let completed = 0;
        let syncedCount = 0;

        showToast(`Syncing records... 0/${total}`, 0, false);

        for (let i = 0; i < total; i += BATCH_SIZE) {
            if (runId !== activeRunId) return;
            const currentProfile = profileManager.getUserProfile(slotIdx);
            if (!currentProfile || currentProfile.token !== profile.token) return;

            const batch = trackIds.slice(i, i + BATCH_SIZE);
            const results = await Promise.all(
                batch.map((trackId) =>
                    syncSingleTrack(deps, slotIdx, profile.token, profile.tokenHash, trackId)
                )
            );

            if (runId !== activeRunId) return;

            for (const downloaded of results) {
                if (downloaded) syncedCount++;
            }
            completed += batch.length;
            showToast(`Syncing records... ${completed}/${total}`, completed / total, false);

            if (i + BATCH_SIZE < total) {
                await sleep(BATCH_DELAY_MS);
            }
        }

        if (runId !== activeRunId) return;

        const summary =
            syncedCount > 0
                ? `Synced ${syncedCount} ${syncedCount === 1 ? "record" : "records"}`
                : "Records up to date";
        showToast(summary, 1, true);
    }

    window.ntSyncImportedAccountRecords = ntSyncImportedAccountRecords;
})();
