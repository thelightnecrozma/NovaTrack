// NovaTrack Mods Manager UI — Main-Row Button, Sleek PMLCore-Style Layout, Base-URL & .js Imports, Safe Mode, and AI Mod Adapter
(() => {
    const ADAPT_MOD_ENDPOINT = "https://novatrack-car-design.thelightnecrozma.workers.dev/adapt-mod";
    const SEC_ACK_KEY = "nt_mods_sec_ack_v1";

    function getLoader() {
        return window.polyModLoader || null;
    }

    function parseMetadataFromSource(code, fallbackName, manifestMeta = null) {
        const str = String(code || "");
        const grab = (prop) => {
            const m = str.match(new RegExp(`(?:this\\.${prop}|${prop})\\s*[:=]\\s*["'\`]([^"'\`\\n]{1,60})["'\`]`));
            return m ? m[1].trim() : null;
        };
        const name = manifestMeta?.name || grab("modName") || grab("name") || fallbackName || "Custom Mod";
        const version = manifestMeta?.version || grab("modVersion") || grab("version") || "1.0.0";
        const author = manifestMeta?.author || grab("modAuthor") || grab("author") || "Unknown";
        const modID =
            manifestMeta?.id ||
            grab("modID") ||
            name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") +
                "-" +
                Math.random().toString(36).slice(2, 6);
        return { id: modID, name, version, author };
    }

    async function fetchTextChecked(url, label) {
        let res;
        try {
            res = await fetch(url, { mode: "cors" });
        } catch {
            throw new Error(`CORS or network error fetching ${label} (${url}). Host must allow CORS, or upload the .js file locally.`);
        }
        if (!res.ok) {
            const err = new Error(`HTTP ${res.status} fetching ${label} (${url})`);
            err.status = res.status;
            throw err;
        }
        return await res.text();
    }

    function compareSemverDesc(a, b) {
        const pa = String(a).split(".").map((n) => parseInt(n, 10) || 0);
        const pb = String(b).split(".").map((n) => parseInt(n, 10) || 0);
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const diff = (pb[i] || 0) - (pa[i] || 0);
            if (diff !== 0) return diff;
        }
        return 0;
    }

    async function resolveModFromUrl(rawInput, requestedVersion = "latest") {
        const loader = getLoader();
        const polyVersion = loader?.polyVersion || "0.6.1";
        const cleaned = String(rawInput || "").trim().replace(/\/+$/, "");
        const reqVer = String(requestedVersion || "latest").trim();
        if (!cleaned) throw new Error("Enter a PolyModLoader base URL or .js URL first.");

        const normalizedUrl = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
        let urlObj;
        try {
            urlObj = new URL(normalizedUrl);
        } catch {
            throw new Error("Invalid URL format.");
        }

        const isDirectJs = /\.js$/i.test(urlObj.pathname);
        if (isDirectJs) {
            const code = await fetchTextChecked(normalizedUrl, "mod script");
            if (!code.trim()) throw new Error("Downloaded .js script is empty.");
            const fallbackName = urlObj.pathname.split("/").pop()?.replace(/\.js$/i, "") || "URL Mod";
            return {
                code,
                fallbackName,
                manifestMeta: null,
                resolvedUrl: normalizedUrl,
                entryUrl: normalizedUrl,
                iconSrc: "",
                descriptionUrl: "",
                versionMismatch: false,
                targetPolyVersion: polyVersion,
                dependencies: [],
            };
        }

        // Exact 3-step PolyModLoader base-URL flow:
        // 1. Fetch <base>/manifest.json (name, author, id, latest)
        // 2. Resolve version from requestedVersion or manifest.latest[polyVersion] (falling back to newest with versionMismatch warning)
        // 3. Fetch <base>/<version>/version.json (main, targets, dependencies), icon.png, and <base>/<version>/<main>
        let manifestJson = null;
        try {
            const rawManifest = await fetchTextChecked(`${normalizedUrl}/manifest.json`, "manifest.json");
            manifestJson = JSON.parse(rawManifest);
        } catch (err) {
            if (err && err.message && err.message.includes("CORS")) throw err;
            manifestJson = null;
        }

        if (manifestJson && typeof manifestJson === "object") {
            const pm =
                manifestJson.polymod && typeof manifestJson.polymod === "object"
                    ? manifestJson.polymod
                    : manifestJson;

            let modVersion = typeof pm.version === "string" ? pm.version.trim() : "";
            let versionMismatch = false;
            let targetPolyVersion = polyVersion;
            let versionDir = normalizedUrl;
            let mainEntry = pm.main || manifestJson.main || "";
            let dependencies = Array.isArray(manifestJson.dependencies) ? manifestJson.dependencies : [];

            // Step 2: Resolve version from explicit requestedVersion or manifest.latest map
            const latestMap = manifestJson.latest && typeof manifestJson.latest === "object" ? manifestJson.latest : null;
            if (reqVer && reqVer.toLowerCase() !== "latest") {
                modVersion = reqVer;
                versionDir = `${normalizedUrl}/${modVersion.replace(/^\/+|\/+$/g, "")}`;
            } else if (latestMap && Object.keys(latestMap).length > 0) {
                if (latestMap[polyVersion]) {
                    modVersion = String(latestMap[polyVersion]).trim();
                    targetPolyVersion = polyVersion;
                } else {
                    const availablePolyVersions = Object.keys(latestMap).sort(compareSemverDesc);
                    targetPolyVersion = availablePolyVersions[0];
                    modVersion = String(latestMap[targetPolyVersion]).trim();
                    versionMismatch = true;
                }
                versionDir = `${normalizedUrl}/${modVersion.replace(/^\/+|\/+$/g, "")}`;
            }

            if (versionDir !== normalizedUrl) {
                // Step 3: Fetch <base>/<version>/version.json
                try {
                    const rawVerJson = await fetchTextChecked(`${versionDir}/version.json`, `${modVersion}/version.json`);
                    const verJson = JSON.parse(rawVerJson);
                    if (verJson && typeof verJson === "object") {
                        if (typeof verJson.main === "string" && verJson.main.trim()) {
                            mainEntry = verJson.main.trim();
                        }
                        if (Array.isArray(verJson.dependencies)) {
                            dependencies = verJson.dependencies;
                        }
                    }
                } catch (err) {
                    if (err && err.message && err.message.includes("CORS")) throw err;
                    // Some repos place main.mod.js directly without version.json; default gracefully
                }
            }

            const entryFile = mainEntry || "main.mod.js";
            const entryUrl = new URL(String(entryFile).replace(/^\/+/, ""), `${versionDir}/`).toString();
            const code = await fetchTextChecked(entryUrl, `entry script (${entryFile})`);
            if (!code.trim()) throw new Error(`Entry script "${entryFile}" is empty.`);

            const manifestMeta = {
                id: typeof pm.id === "string" ? pm.id.trim() : null,
                name: typeof pm.name === "string" ? pm.name.trim() : null,
                author: typeof pm.author === "string" ? pm.author.trim() : null,
                version: modVersion || "1.0.0",
            };
            const fallbackName = manifestMeta.name || urlObj.pathname.split("/").filter(Boolean).pop() || "PolyMod";

            return {
                code,
                fallbackName,
                manifestMeta,
                resolvedUrl: normalizedUrl,
                entryUrl,
                iconSrc: `${versionDir}/icon.png`,
                descriptionUrl: `${versionDir}/description.html`,
                versionMismatch,
                targetPolyVersion,
                dependencies,
            };
        }

        // Fallback: try fetching URL directly in case it serves JS without .js extension
        const directText = await fetchTextChecked(normalizedUrl, "mod URL");
        if (/^\s*<(?:!doctype|html)\b/i.test(directText)) {
            throw new Error(
                `Could not find manifest.json at ${normalizedUrl}/manifest.json (received HTML page). Check the base URL or upload the .js file directly.`
            );
        }
        const fallbackName = urlObj.pathname.split("/").filter(Boolean).pop() || "URL Mod";
        return {
            code: directText,
            fallbackName,
            manifestMeta: null,
            resolvedUrl: normalizedUrl,
            entryUrl: normalizedUrl,
            iconSrc: "",
            descriptionUrl: "",
            versionMismatch: false,
            targetPolyVersion: polyVersion,
            dependencies: [],
        };
    }

    function buildPuzzleIcon(extraClass = "nt-mods-main-icon") {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "currentColor");
        svg.setAttribute("aria-hidden", "true");
        svg.classList.add(extraClass);
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
            "d",
            "M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4a2 2 0 0 0-2 2v3.8h1.5a2.7 2.7 0 0 1 0 5.4H2V20a2 2 0 0 0 2 2h3.8v-1.5a2.7 2.7 0 0 1 5.4 0V22H17a2 2 0 0 0 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z"
        );
        svg.appendChild(path);
        return svg;
    }

    const STALE_ADAPT_NOISE_RE =
        /version mismatch|omitted closing code fence|\b(?:wasm|patch_i32|patch_f32|registersimworker\w*|registerphysicsmixin|polytrack_physics|webassembly|physics\s+patch)/i;

    function getEffectiveRuntime(loader, mod) {
        const runtime = loader.getModRuntime(mod.id);
        const staticWasm = loader.scanSourceForWasmPatches(mod.code);
        if (staticWasm && runtime.status !== "blocked") {
            return {
                status: "blocked",
                diagnostics: [{ level: "blocked", message: staticWasm }],
            };
        }
        if (mod.adapted && runtime && Array.isArray(runtime.diagnostics)) {
            const filtered = runtime.diagnostics.filter((d) => {
                if (d.level !== "warning") return true;
                return !STALE_ADAPT_NOISE_RE.test(String(d.message || ""));
            });
            if (filtered.length !== runtime.diagnostics.length) {
                let nextStatus = runtime.status;
                if (nextStatus === "warning" && !filtered.some((d) => d.level === "warning")) {
                    nextStatus = filtered.some((d) => d.level === "error")
                        ? "error"
                        : filtered.some((d) => d.level === "blocked")
                          ? "blocked"
                          : "ready";
                }
                return { ...runtime, status: nextStatus, diagnostics: filtered };
            }
        }
        return runtime;
    }

    function getStatusBadge(mod, runtime) {
        if (!mod.enabled) {
            return { text: "Unloaded", cls: "disabled", needsAdapt: false };
        }
        if (runtime.status === "blocked") {
            return { text: "Blocked: WASM patch", cls: "blocked", needsAdapt: true };
        }
        if (runtime.status === "error") {
            return { text: "Error", cls: "error", needsAdapt: true };
        }
        const missedMixins = runtime?.mixins?.missed || 0;
        if (runtime.status === "warning" || missedMixins > 0) {
            const firstWarn = (runtime.diagnostics || []).find((d) => d.level === "warning");
            if (mod.adapted) {
                const isUnmatched =
                    missedMixins > 0 ||
                    (firstWarn && /target not matched|missing target|mixin/i.test(firstWarn.message));
                return {
                    text: isUnmatched ? "Adapted (unmatched)" : "Adapted (warning)",
                    cls: "warning",
                    needsAdapt: true,
                };
            }
            if (firstWarn && firstWarn.message.includes("Version mismatch")) {
                return { text: `Warning: v${mod.targetPolyVersion || "mismatch"}`, cls: "warning", needsAdapt: true };
            }
            const shortText =
                firstWarn && (firstWarn.message.includes("target not matched") || firstWarn.message.includes("missing target"))
                    ? "Warning: target not matched"
                    : "Warning";
            return { text: shortText, cls: "warning", needsAdapt: true };
        }
        if (mod.versionMismatch && !mod.adapted) {
            return { text: `Warning: v${mod.targetPolyVersion || "mismatch"}`, cls: "warning", needsAdapt: true };
        }
        if (mod.adapted) {
            return { text: "Adapted", cls: "adapted", needsAdapt: false };
        }
        return { text: "Ready", cls: "ready", needsAdapt: false };
    }

    function showAiAdaptConfirm(mod, adaptResult, onConfirmSave) {
        document.getElementById("nt-adapt-confirm-overlay")?.remove();

        const overlay = document.createElement("div");
        overlay.id = "nt-adapt-confirm-overlay";
        overlay.className = "nt-mods-overlay nt-adapt-overlay";

        const modal = document.createElement("div");
        modal.className = "nt-mods-modal nt-adapt-modal";

        const header = document.createElement("div");
        header.className = "nt-mods-header";
        const title = document.createElement("h2");
        title.textContent = `AI Adapt Preview — ${mod.name}`;
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "button nt-totw-close";
        closeBtn.textContent = "×";
        header.appendChild(title);
        header.appendChild(closeBtn);
        modal.appendChild(header);

        const body = document.createElement("div");
        body.className = "nt-adapt-body";

        const summaryLabel = document.createElement("div");
        summaryLabel.className = "nt-adapt-label";
        summaryLabel.textContent = "Changes Summary:";
        body.appendChild(summaryLabel);

        const summaryText = document.createElement("p");
        summaryText.className = "nt-adapt-text";
        summaryText.textContent = adaptResult.changesSummary || "Refactored mod for NovaTrack compatibility.";
        body.appendChild(summaryText);

        if (Array.isArray(adaptResult.warnings) && adaptResult.warnings.length > 0) {
            const warnLabel = document.createElement("div");
            warnLabel.className = "nt-adapt-label warning";
            warnLabel.textContent = "Warnings:";
            body.appendChild(warnLabel);

            const ul = document.createElement("ul");
            ul.className = "nt-adapt-warnings";
            for (const w of adaptResult.warnings) {
                const li = document.createElement("li");
                li.textContent = String(w);
                ul.appendChild(li);
            }
            body.appendChild(ul);
        }

        const note = document.createElement("div");
        note.className = "nt-adapt-note";
        note.textContent = "AI output is never auto-executed. Review above, then save and reload to apply.";
        body.appendChild(note);

        const actions = document.createElement("div");
        actions.className = "nt-adapt-actions";

        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "button";
        cancelBtn.textContent = "Cancel";

        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "button nt-mods-primary";
        saveBtn.textContent = "Save Adapted Mod";

        actions.appendChild(cancelBtn);
        actions.appendChild(saveBtn);
        body.appendChild(actions);

        modal.appendChild(body);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add("nt-modal-open"));

        const close = () => {
            overlay.classList.remove("nt-modal-open");
            setTimeout(() => overlay.remove(), 180);
        };
        closeBtn.addEventListener("click", close);
        cancelBtn.addEventListener("click", close);
        saveBtn.addEventListener("click", () => {
            close();
            onConfirmSave(adaptResult.adaptedCode);
        });
    }

    function getModMonogram(name) {
        const words = String(name || "M").trim().split(/[\s_-]+/).filter(Boolean);
        if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
        return String(name || "M").trim().slice(0, 2).toUpperCase() || "MD";
    }

    function openAddModDialog({ onImportUrl, onImportFile }) {
        document.getElementById("nt-add-mod-overlay")?.remove();

        const overlay = document.createElement("div");
        overlay.id = "nt-add-mod-overlay";
        overlay.className = "nt-mods-overlay nt-adapt-overlay";

        const modal = document.createElement("div");
        modal.className = "nt-mods-modal nt-add-mod-modal";

        const header = document.createElement("div");
        header.className = "nt-mods-header";
        const title = document.createElement("h2");
        title.textContent = "Add Mod";
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "button nt-totw-close";
        closeBtn.textContent = "×";
        header.appendChild(title);
        header.appendChild(closeBtn);
        modal.appendChild(header);

        const body = document.createElement("div");
        body.className = "nt-add-mod-body";

        const urlGroup = document.createElement("div");
        urlGroup.className = "nt-add-mod-field";
        const urlLabel = document.createElement("label");
        urlLabel.textContent = "Mod URL";
        const urlInput = document.createElement("input");
        urlInput.type = "text";
        urlInput.className = "nt-mods-url-input";
        urlInput.placeholder = "https://cdn.polymodloader.com/gh/user/repo/main";
        urlInput.setAttribute("aria-label", "Mod URL");
        urlGroup.appendChild(urlLabel);
        urlGroup.appendChild(urlInput);
        body.appendChild(urlGroup);

        const row2 = document.createElement("div");
        row2.className = "nt-add-mod-row";

        const verGroup = document.createElement("div");
        verGroup.className = "nt-add-mod-field";
        const verLabel = document.createElement("label");
        verLabel.textContent = "Mod Version";
        const verInput = document.createElement("input");
        verInput.type = "text";
        verInput.className = "nt-mods-url-input";
        verInput.value = "latest";
        verInput.placeholder = "latest";
        verInput.setAttribute("aria-label", "Mod Version");
        verGroup.appendChild(verLabel);
        verGroup.appendChild(verInput);

        const autoGroup = document.createElement("div");
        autoGroup.className = "nt-add-mod-field nt-add-mod-auto";
        const autoLabel = document.createElement("label");
        autoLabel.textContent = "Auto Update";
        let autoUpdate = true;
        const autoBtn = document.createElement("button");
        autoBtn.type = "button";
        autoBtn.className = "button nt-mods-small-btn nt-add-auto-btn is-on";
        autoBtn.textContent = "ON";
        autoBtn.addEventListener("click", () => {
            autoUpdate = !autoUpdate;
            autoBtn.textContent = autoUpdate ? "ON" : "OFF";
            autoBtn.classList.toggle("is-on", autoUpdate);
        });
        autoGroup.appendChild(autoLabel);
        autoGroup.appendChild(autoBtn);

        row2.appendChild(verGroup);
        row2.appendChild(autoGroup);
        body.appendChild(row2);

        const localRow = document.createElement("div");
        localRow.className = "nt-add-mod-local-row";
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = ".js,text/javascript,application/javascript";
        fileInput.style.display = "none";
        const uploadBtn = document.createElement("button");
        uploadBtn.type = "button";
        uploadBtn.className = "button nt-mods-small-btn";
        const uploadIcon = document.createElement("img");
        uploadIcon.className = "button-icon";
        uploadIcon.src = "images/load.svg";
        uploadIcon.alt = "";
        const uploadText = document.createElement("span");
        uploadText.textContent = "Or Upload Local .js";
        uploadBtn.appendChild(uploadIcon);
        uploadBtn.appendChild(uploadText);
        uploadBtn.addEventListener("click", () => {
            fileInput.value = "";
            fileInput.click();
        });
        localRow.appendChild(uploadBtn);
        localRow.appendChild(fileInput);
        body.appendChild(localRow);

        const warnBox = document.createElement("div");
        warnBox.className = "nt-add-mod-warn";
        warnBox.textContent = "Only install mods from trusted sources!";
        body.appendChild(warnBox);

        const dialogStatus = document.createElement("div");
        dialogStatus.className = "nt-mods-status hidden";
        body.appendChild(dialogStatus);

        const actions = document.createElement("div");
        actions.className = "nt-adapt-actions";

        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "button nt-mods-small-btn";
        backBtn.textContent = "Back";

        const importBtn = document.createElement("button");
        importBtn.type = "button";
        importBtn.className = "button nt-mods-primary";
        importBtn.textContent = "Import";

        actions.appendChild(backBtn);
        actions.appendChild(importBtn);
        body.appendChild(actions);

        modal.appendChild(body);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => {
            overlay.classList.add("nt-modal-open");
            urlInput.focus();
        });

        let closing = false;
        function closeDialog() {
            if (closing) return;
            closing = true;
            document.removeEventListener("keydown", onEsc);
            overlay.classList.remove("nt-modal-open");
            setTimeout(() => overlay.remove(), 160);
        }
        function onEsc(e) {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeDialog();
            }
        }
        document.addEventListener("keydown", onEsc);
        closeBtn.addEventListener("click", closeDialog);
        backBtn.addEventListener("click", closeDialog);
        overlay.addEventListener("mousedown", (e) => {
            if (e.target === overlay) closeDialog();
        });

        [urlInput, verInput].forEach((inp) => {
            inp.addEventListener("keydown", (e) => {
                e.stopPropagation();
                if (e.key === "Enter") {
                    e.preventDefault();
                    importBtn.click();
                }
            });
            inp.addEventListener("keyup", (e) => e.stopPropagation());
        });

        fileInput.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const code = await file.text();
                if (!code.trim()) {
                    dialogStatus.textContent = "Selected .js file is empty.";
                    dialogStatus.className = "nt-mods-status error";
                    return;
                }
                onImportFile(code, file.name.replace(/\.js$/i, ""));
                closeDialog();
            } catch (err) {
                dialogStatus.textContent = err?.message || "Failed to read .js file.";
                dialogStatus.className = "nt-mods-status error";
            }
        });

        importBtn.addEventListener("click", async () => {
            const rawUrl = urlInput.value.trim();
            if (!rawUrl) {
                dialogStatus.textContent = "Enter a PolyModLoader base URL or .js URL first.";
                dialogStatus.className = "nt-mods-status error";
                return;
            }
            importBtn.disabled = true;
            importBtn.textContent = "Importing...";
            dialogStatus.textContent = "Resolving manifest.json → version.json and downloading mod...";
            dialogStatus.className = "nt-mods-status";
            try {
                const resolved = await resolveModFromUrl(rawUrl, verInput.value.trim() || "latest");
                onImportUrl(resolved, autoUpdate);
                closeDialog();
            } catch (err) {
                dialogStatus.textContent = err?.message || "Failed to import mod from URL.";
                dialogStatus.className = "nt-mods-status error";
            } finally {
                importBtn.disabled = false;
                importBtn.textContent = "Import";
            }
        });
    }

    function openModsManager() {
        const loader = getLoader();
        if (!loader) return;

        document.getElementById("nt-mods-overlay")?.remove();

        let selectedModId = loader.getModsRegistry()[0]?.id || null;
        const expandedIds = new Set();

        const overlay = document.createElement("div");
        overlay.id = "nt-mods-overlay";
        overlay.className = "nt-mods-overlay";

        const modal = document.createElement("div");
        modal.className = "nt-mods-modal nt-mods-two-col";

        const header = document.createElement("div");
        header.className = "nt-mods-header";

        const titleWrap = document.createElement("div");
        titleWrap.className = "nt-mods-title-wrap";
        const title = document.createElement("h2");
        title.textContent = "Mods";
        titleWrap.appendChild(title);

        if (loader.safeMode) {
            const safeBadge = document.createElement("span");
            safeBadge.className = "nt-mod-badge warning";
            safeBadge.textContent = "Safe Mode";
            titleWrap.appendChild(safeBadge);
        }

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "button nt-totw-close";
        closeBtn.textContent = "×";
        closeBtn.title = "Close Mods Manager";

        header.appendChild(titleWrap);
        header.appendChild(closeBtn);
        modal.appendChild(header);

        const body = document.createElement("div");
        body.className = "nt-mods-body";

        let secAck = false;
        try {
            secAck = localStorage.getItem(SEC_ACK_KEY) === "1";
        } catch {}
        if (!secAck) {
            const secBox = document.createElement("div");
            secBox.className = "nt-mods-security";
            const secMsg = document.createElement("span");
            secMsg.textContent =
                "Security Notice: External JS mods run in page context. Only install mods from trusted sources (WASM physics patches are blocked).";
            const ackBtn = document.createElement("button");
            ackBtn.type = "button";
            ackBtn.className = "button nt-mods-small-btn";
            ackBtn.textContent = "Got it";
            ackBtn.addEventListener("click", () => {
                try {
                    localStorage.setItem(SEC_ACK_KEY, "1");
                } catch {}
                secBox.remove();
            });
            secBox.appendChild(secMsg);
            secBox.appendChild(ackBtn);
            body.appendChild(secBox);
        }

        const statusLine = document.createElement("div");
        statusLine.className = "nt-mods-status hidden";
        body.appendChild(statusLine);

        const columns = document.createElement("div");
        columns.className = "nt-mods-columns";

        const availCol = document.createElement("div");
        availCol.className = "nt-mods-col";
        const availHead = document.createElement("div");
        availHead.className = "nt-mods-col-header";
        const availTitle = document.createElement("span");
        availTitle.textContent = "Available";
        const availCount = document.createElement("span");
        availCount.className = "nt-mods-col-count";
        availCount.textContent = "0";
        availHead.appendChild(availTitle);
        availHead.appendChild(availCount);
        const availList = document.createElement("div");
        availList.className = "nt-mods-col-list";
        availCol.appendChild(availHead);
        availCol.appendChild(availList);

        const loadedCol = document.createElement("div");
        loadedCol.className = "nt-mods-col";
        const loadedHead = document.createElement("div");
        loadedHead.className = "nt-mods-col-header";
        const loadedTitle = document.createElement("span");
        loadedTitle.textContent = "Loaded";
        const loadedCount = document.createElement("span");
        loadedCount.className = "nt-mods-col-count";
        loadedCount.textContent = "0";
        loadedHead.appendChild(loadedTitle);
        loadedHead.appendChild(loadedCount);
        const loadedList = document.createElement("div");
        loadedList.className = "nt-mods-col-list";
        loadedCol.appendChild(loadedHead);
        loadedCol.appendChild(loadedList);

        columns.appendChild(availCol);
        columns.appendChild(loadedCol);
        body.appendChild(columns);

        const footer = document.createElement("div");
        footer.className = "nt-mods-footer nt-mods-bottom-bar";

        const leftActions = document.createElement("div");
        leftActions.className = "nt-mods-footer-left";

        const backBtn = document.createElement("button");
        backBtn.type = "button";
        backBtn.className = "button nt-mods-small-btn";
        backBtn.textContent = "Back";

        const addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "button nt-mods-small-btn nt-mods-primary-sm";
        addBtn.textContent = "+ Add";

        const toggleLoadBtn = document.createElement("button");
        toggleLoadBtn.type = "button";
        toggleLoadBtn.className = "button nt-mods-small-btn";
        toggleLoadBtn.textContent = "Load";

        const upBtn = document.createElement("button");
        upBtn.type = "button";
        upBtn.className = "button nt-mods-icon-btn";
        upBtn.textContent = "↑";
        upBtn.title = "Move up in load order";

        const downBtn = document.createElement("button");
        downBtn.type = "button";
        downBtn.className = "button nt-mods-icon-btn";
        downBtn.textContent = "↓";
        downBtn.title = "Move down in load order";

        const adaptBtn = document.createElement("button");
        adaptBtn.type = "button";
        adaptBtn.className = "button nt-mods-small-btn nt-mods-adapt-btn";
        adaptBtn.textContent = "AI Adapt";

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button nt-mods-small-btn nt-mods-danger";
        removeBtn.textContent = "Remove";

        leftActions.appendChild(backBtn);
        leftActions.appendChild(addBtn);
        leftActions.appendChild(toggleLoadBtn);
        leftActions.appendChild(upBtn);
        leftActions.appendChild(downBtn);
        leftActions.appendChild(adaptBtn);
        leftActions.appendChild(removeBtn);

        const rightActions = document.createElement("div");
        rightActions.className = "nt-mods-footer-right";

        const applyBtn = document.createElement("button");
        applyBtn.type = "button";
        applyBtn.className = "button nt-mods-primary";
        applyBtn.textContent = "Apply (Reload)";
        applyBtn.addEventListener("click", () => {
            const url = new URL(window.location.href);
            url.searchParams.delete("safemode");
            window.location.href = url.toString();
        });

        rightActions.appendChild(applyBtn);

        footer.appendChild(leftActions);
        footer.appendChild(rightActions);

        modal.appendChild(body);
        modal.appendChild(footer);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add("nt-modal-open"));

        function setStatus(msg, isError = false) {
            statusLine.textContent = msg;
            statusLine.className = "nt-mods-status" + (isError ? " error" : "");
        }

        function addModEntry(code, fallbackName, sourceType, sourceUrl = "", manifestMeta = null, extra = null) {
            const meta = parseMetadataFromSource(code, fallbackName, manifestMeta);
            const list = loader.getModsRegistry();
            const existingIdx = list.findIndex((m) => m.id === meta.id);
            const entry = {
                id: meta.id,
                name: meta.name,
                version: meta.version,
                author: meta.author,
                sourceType,
                sourceUrl,
                entryUrl: extra?.entryUrl || "",
                iconSrc: extra?.iconSrc || "",
                descriptionUrl: extra?.descriptionUrl || "",
                versionMismatch: Boolean(extra?.versionMismatch),
                targetPolyVersion: extra?.targetPolyVersion || loader.polyVersion || "0.6.1",
                dependencies: Array.isArray(extra?.dependencies) ? extra.dependencies : [],
                autoUpdate: extra?.autoUpdate !== undefined ? Boolean(extra.autoUpdate) : true,
                code,
                enabled: false,
                adapted: false,
                createdAt: Date.now(),
            };
            if (existingIdx >= 0) {
                if (typeof loader.removeAdaptedMod === "function") loader.removeAdaptedMod(list[existingIdx]);
                list[existingIdx] = entry;
            } else {
                list.push(entry);
            }
            loader.saveModsRegistry(list);
            selectedModId = entry.id;

            const wasmBlock = loader.scanSourceForWasmPatches(code);
            if (wasmBlock) {
                setStatus(`Added "${entry.name}" to Available — ${wasmBlock}`, true);
            } else if (entry.versionMismatch) {
                setStatus(
                    `Added "${entry.name}" v${entry.version} to Available (built for PolyTrack ${entry.targetPolyVersion}). Select it and click Load (or AI Adapt).`,
                    false
                );
            } else {
                setStatus(`Added "${entry.name}" v${entry.version} to Available. Click Load, then Apply (Reload).`, false);
            }
            renderColumns();
        }

        addBtn.addEventListener("click", () => {
            openAddModDialog({
                onImportUrl: (resolved, autoUpdate) => {
                    addModEntry(
                        resolved.code,
                        resolved.fallbackName,
                        "url",
                        resolved.resolvedUrl,
                        resolved.manifestMeta,
                        { ...resolved, autoUpdate }
                    );
                },
                onImportFile: (code, fallbackName) => {
                    addModEntry(code, fallbackName, "file");
                },
            });
        });

        function getSelectedContext() {
            const list = loader.getModsRegistry();
            const idx = list.findIndex((m) => m.id === selectedModId);
            if (idx < 0) return { list, idx: -1, mod: null };
            return { list, idx, mod: list[idx] };
        }

        async function runAiAdaptForMod(mod, triggerBtn) {
            if (!mod) return;
            const runtime = getEffectiveRuntime(loader, mod);
            const diagText =
                runtime.diagnostics && runtime.diagnostics.length > 0
                    ? runtime.diagnostics.map((d) => `[${d.level}] ${d.message}`).join("\n")
                    : mod.versionMismatch
                      ? `[warning] Version mismatch: built for PolyTrack ${mod.targetPolyVersion || "other"} (NovaTrack is ${loader.polyVersion || "0.6.1"}).`: "General NovaTrack 0.6.1 compatibility adaptation requested.";

            const origLabel = triggerBtn ? triggerBtn.textContent : "AI Adapt";
            if (triggerBtn) {
                triggerBtn.disabled = true;
                triggerBtn.textContent = "Adapting...";
            }
            adaptBtn.disabled = true;
            setStatus(`Sending "${mod.name}" to AI Adapt...`, false);

            try {
                const res = await fetch(ADAPT_MOD_ENDPOINT, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        modName: mod.name,
                        code: mod.code,
                        diagnostics: diagText,
                    }),
                });
                let data = null;
                try {
                    data = await res.json();
                } catch {}
                if (!res.ok) {
                    const serverErr = data?.error || "";
                    if (
                        /prompt is required/i.test(serverErr) ||
                        res.status === 404 ||
                        res.status === 405
                    ) {
                        throw new Error(
                            `Worker returned "${serverErr || "HTTP " + res.status}" — your Cloudflare Worker does not have the /adapt-mod route deployed yet. Re-paste cloudflare-worker/worker.js into Cloudflare and click Deploy.`
                        );
                    }
                    const reasonSuffix =
                        data?.reason && !serverErr.includes(data.reason)
                            ? ` (${data.reason})`
                            : "";
                    throw new Error((serverErr || `HTTP ${res.status}: AI Adapt failed`) + reasonSuffix);
                }
                const cleanedCode = String(data?.adaptedCode || "")
                    .trim()
                    .replace(/^\`\`\`(?:js|javascript|mjs|ts|json)?\s*\r?\n/i, "")
                    .replace(/\r?\n?\`\`\`\s*$/, "")
                    .trim();
                if (!cleanedCode) {
                    throw new Error("AI Adapt validation failed: adapted code was empty.");
                }
                const sanitizeClientSummary = (rawSum) => {
                    const fallback = "Adapted mod for NovaTrack's PolyMod compatibility shim.";
                    if (typeof rawSum !== "string") return fallback;
                    const s = rawSum.replace(/\`\`\`[\s\S]*?\`\`\`/g, "").replace(/\`\`\`[^\n]*/g, "").trim();
                    if (!s || /^\s*[\{\[]/.test(s) || /"adaptedCode"\s*:/.test(s) || /"changesSummary"\s*:/.test(s)) {
                        try {
                            const parsedObj = JSON.parse(s);
                            if (typeof parsedObj?.changesSummary === "string" && parsedObj.changesSummary.trim()) {
                                return parsedObj.changesSummary.trim();
                            }
                        } catch {}
                        return fallback;
                    }
                    return s;
                };
                const originalHadWasm =
                    /\b(?:PATCH_I32|PATCH_F32|registerPhysicsMixin|registerSimWorker\w*|registerWasm\w*)\b|polytrack_physics\.wasm|\bWebAssembly\.(?:instantiate|compile)/i.test(
                        String(mod.code || "")
                    );
                const filteredWarnings = Array.isArray(data?.warnings)
                    ? data.warnings
                          .map((w) => String(w || "").trim())
                          .filter(Boolean)
                          .filter((w) => !/omitted closing code fence|version mismatch/i.test(w))
                          .filter(
                              (w) =>
                                  originalHadWasm ||
                                  !/\b(?:wasm|patch_i32|patch_f32|registersimworker\w*|registerphysicsmixin|polytrack_physics|webassembly|physics\s+patch)/i.test(
                                      w
                                  )
                          )
                    : [];
                const cleanedData = {
                    ...data,
                    adaptedCode: cleanedCode,
                    changesSummary: sanitizeClientSummary(data?.changesSummary),
                    warnings: filteredWarnings,
                };
                statusLine.classList.add("hidden");
                showAiAdaptConfirm(mod, cleanedData, (adaptedCode) => {
                    if (typeof loader.saveAdaptedMod === "function") {
                        loader.saveAdaptedMod(mod, adaptedCode);
                        loader.setModLoaded(mod.id, true);
                    } else {
                        const updated = loader.getModsRegistry();
                        const i = updated.findIndex((m) => m.id === mod.id);
                        if (i >= 0) {
                            const targetVer = loader.polyVersion || "0.6.1";
                            updated[i] = {
                                ...updated[i],
                                code: adaptedCode,
                                adaptedCode,
                                adapted: true,
                                adaptedFor: targetVer,
                                versionMismatch: false,
                                targetPolyVersion: targetVer,
                                enabled: true,
                            };
                            loader.saveModsRegistry(updated);
                        }
                    }
                    setStatus(`Saved AI-adapted "${mod.name}". Click Apply (Reload) to run the adapted code.`, false);
                    renderColumns();
                });
            } catch (err) {
                setStatus(err?.message || "AI Adapt request failed.", true);
            } finally {
                if (triggerBtn) {
                    triggerBtn.disabled = false;
                    triggerBtn.textContent = origLabel;
                }
                syncActionBar();
            }
        }

        toggleLoadBtn.addEventListener("click", () => {
            const { list, idx, mod } = getSelectedContext();
            if (!mod) return;
            list[idx].enabled = !list[idx].enabled;
            loader.saveModsRegistry(list);
            setStatus(
                `Moved "${mod.name}" to ${list[idx].enabled ? "Loaded" : "Available"}. Click Apply (Reload) to apply.`,
                false
            );
            renderColumns();
        });

        upBtn.addEventListener("click", () => {
            const { list, idx, mod } = getSelectedContext();
            if (!mod || !mod.enabled) return;
            let prevIdx = -1;
            for (let i = idx - 1; i >= 0; i--) {
                if (list[i].enabled) {
                    prevIdx = i;
                    break;
                }
            }
            if (prevIdx >= 0) {
                [list[prevIdx], list[idx]] = [list[idx], list[prevIdx]];
                loader.saveModsRegistry(list);
                renderColumns();
            }
        });

        downBtn.addEventListener("click", () => {
            const { list, idx, mod } = getSelectedContext();
            if (!mod || !mod.enabled) return;
            let nextIdx = -1;
            for (let i = idx + 1; i < list.length; i++) {
                if (list[i].enabled) {
                    nextIdx = i;
                    break;
                }
            }
            if (nextIdx >= 0) {
                [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
                loader.saveModsRegistry(list);
                renderColumns();
            }
        });

        removeBtn.addEventListener("click", () => {
            const { mod } = getSelectedContext();
            if (!mod) return;
            loader.removeMod(mod.id);
            expandedIds.delete(mod.id);
            const remaining = loader.getModsRegistry();
            selectedModId = remaining[0]?.id || null;
            setStatus(`Removed "${mod.name}". Click Apply (Reload) to apply.`, false);
            renderColumns();
        });

        adaptBtn.addEventListener("click", () => {
            const { mod } = getSelectedContext();
            if (mod) runAiAdaptForMod(mod, adaptBtn);
        });

        function syncActionBar() {
            const { list, idx, mod } = getSelectedContext();
            const hasSel = Boolean(mod);
            toggleLoadBtn.disabled = !hasSel;
            removeBtn.disabled = !hasSel;
            adaptBtn.disabled = !hasSel;

            if (!mod) {
                toggleLoadBtn.textContent = "Load";
                upBtn.disabled = true;
                downBtn.disabled = true;
                return;
            }

            toggleLoadBtn.textContent = mod.enabled ? "Unload" : "Load";
            if (mod.enabled) {
                const enabledIndices = list
                    .map((m, i) => (m.enabled ? i : -1))
                    .filter((i) => i >= 0);
                const posInLoaded = enabledIndices.indexOf(idx);
                upBtn.disabled = posInLoaded <= 0;
                downBtn.disabled = posInLoaded < 0 || posInLoaded >= enabledIndices.length - 1;
            } else {
                upBtn.disabled = true;
                downBtn.disabled = true;
            }
        }

        function createModCard(mod, loadedOrderNum) {
            const runtime = getEffectiveRuntime(loader, mod);
            const badge = getStatusBadge(mod, runtime);
            const isSelected = mod.id === selectedModId;
            const isExpanded = expandedIds.has(mod.id);

            const card = document.createElement("div");
            card.className =
                "nt-mod-card" +
                (isSelected ? " selected" : "") +
                (mod.enabled ? " is-loaded" : " is-available");

            const topRow = document.createElement("div");
            topRow.className = "nt-mod-card-top";

            const iconBox = document.createElement("div");
            iconBox.className = "nt-mod-card-icon";
            const monogram = getModMonogram(mod.name);
            if (mod.iconSrc) {
                const img = document.createElement("img");
                img.src = mod.iconSrc;
                img.alt = "";
                img.onerror = () => {
                    img.remove();
                    iconBox.textContent = monogram;
                };
                iconBox.appendChild(img);
            } else {
                iconBox.textContent = monogram;
            }

            const mainInfo = document.createElement("div");
            mainInfo.className = "nt-mod-card-info";

            const nameRow = document.createElement("div");
            nameRow.className = "nt-mod-card-name-row";
            if (loadedOrderNum != null) {
                const orderTag = document.createElement("span");
                orderTag.className = "nt-pml-order";
                orderTag.textContent = `#${loadedOrderNum}`;
                nameRow.appendChild(orderTag);
            }
            const nameEl = document.createElement("span");
            nameEl.className = "nt-mod-card-name";
            nameEl.textContent = mod.name;
            const verEl = document.createElement("span");
            verEl.className = "nt-mod-card-ver";
            verEl.textContent = `v${mod.version}`;
            nameRow.appendChild(nameEl);
            nameRow.appendChild(verEl);

            const subRow = document.createElement("div");
            subRow.className = "nt-mod-card-sub";
            const authorEl = document.createElement("span");
            authorEl.className = "nt-mod-card-author";
            authorEl.textContent = `by ${mod.author || "Unknown"}`;
            const badgeEl = document.createElement("span");
            if (mod.enabled) {
                badgeEl.className = `nt-mod-badge ${badge.cls}`;
                badgeEl.textContent = badge.text;
            } else {
                badgeEl.className = "nt-mod-badge disabled";
                badgeEl.textContent = mod.adapted ? "Adapted" : "Available";
            }
            subRow.appendChild(authorEl);
            subRow.appendChild(badgeEl);

            mainInfo.appendChild(nameRow);
            mainInfo.appendChild(subRow);

            const infoBtn = document.createElement("button");
            infoBtn.type = "button";
            infoBtn.className = "button nt-mod-card-info-btn" + (isExpanded ? " active" : "");
            infoBtn.textContent = "?";
            infoBtn.title = "Show mod details, diagnostics & AI Adapt";
            infoBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                selectedModId = mod.id;
                if (expandedIds.has(mod.id)) expandedIds.delete(mod.id);
                else expandedIds.add(mod.id);
                renderColumns();
            });

            topRow.appendChild(iconBox);
            topRow.appendChild(mainInfo);
            topRow.appendChild(infoBtn);
            card.appendChild(topRow);

            if (isExpanded) {
                const details = document.createElement("div");
                details.className = "nt-mod-card-details";

                const installUrl = String(mod.sourceUrl || mod.entryUrl || "").trim();
                const linkRow = document.createElement("div");
                linkRow.className = "nt-mod-detail-link-row";

                const linkHeader = document.createElement("div");
                linkHeader.className = "nt-mod-detail-link-head";
                const linkLabel = document.createElement("span");
                linkLabel.className = "nt-mod-detail-link-label";
                linkLabel.textContent = "Install Link:";
                linkHeader.appendChild(linkLabel);

                if (installUrl) {
                    const copyBtn = document.createElement("button");
                    copyBtn.type = "button";
                    copyBtn.className = "button nt-mod-copy-link-btn";
                    copyBtn.textContent = "Copy Link";
                    copyBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        const done = () => {
                            copyBtn.textContent = "Copied!";
                            setTimeout(() => {
                                copyBtn.textContent = "Copy Link";
                            }, 1800);
                        };
                        const fallbackCopy = () => {
                            const ta = document.createElement("textarea");
                            ta.value = installUrl;
                            ta.style.position = "fixed";
                            ta.style.opacity = "0";
                            document.body.appendChild(ta);
                            ta.focus();
                            ta.select();
                            try {
                                document.execCommand("copy");
                            } catch {}
                            document.body.removeChild(ta);
                            done();
                        };
                        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
                            navigator.clipboard.writeText(installUrl).then(done).catch(fallbackCopy);
                        } else {
                            fallbackCopy();
                        }
                    });
                    linkHeader.appendChild(copyBtn);
                }
                linkRow.appendChild(linkHeader);

                const urlBox = document.createElement("div");
                urlBox.className = "nt-mod-detail-url" + (installUrl ? "" : " is-local");
                urlBox.textContent = installUrl || "Local / No install URL";
                linkRow.appendChild(urlBox);
                details.appendChild(linkRow);

                const mx = runtime?.mixins;
                const metaParts = [];
                if (mod.adapted) metaParts.push(`Adapted for ${mod.adaptedFor || "0.6.1"}`);
                if (mx && mx.registered > 0) metaParts.push(`Mixins: ${mx.matched} matched, ${mx.missed} missed`);
                if (metaParts.length > 0) {
                    const metaLine = document.createElement("div");
                    metaLine.className = "nt-mod-detail-meta";
                    metaLine.textContent = metaParts.join(" • ");
                    details.appendChild(metaLine);
                }

                if (runtime.diagnostics && runtime.diagnostics.length > 0) {
                    const diagList = document.createElement("div");
                    diagList.className = "nt-mod-detail-diags";
                    for (const d of runtime.diagnostics) {
                        const item = document.createElement("div");
                        item.className = `nt-mod-detail-diag ${d.level}`;
                        item.textContent = d.message;
                        diagList.appendChild(item);
                    }
                    details.appendChild(diagList);
                }

                const detailActions = document.createElement("div");
                detailActions.className = "nt-mod-detail-actions";
                const inlineAdaptBtn = document.createElement("button");
                inlineAdaptBtn.type = "button";
                inlineAdaptBtn.className = "button nt-mods-small-btn nt-mods-adapt-btn";
                inlineAdaptBtn.textContent = mod.adapted ? "Re-run AI Adapt" : "AI Adapt";
                inlineAdaptBtn.addEventListener("click", (e) => {
                    e.stopPropagation();
                    runAiAdaptForMod(mod, inlineAdaptBtn);
                });
                detailActions.appendChild(inlineAdaptBtn);
                details.appendChild(detailActions);

                card.appendChild(details);
            }

            card.addEventListener("click", () => {
                selectedModId = mod.id;
                renderColumns();
            });

            return card;
        }

        function renderColumns() {
            const list = loader.getModsRegistry();
            if (list.length > 0 && !list.some((m) => m.id === selectedModId)) {
                selectedModId = list[0].id;
            } else if (list.length === 0) {
                selectedModId = null;
            }

            const availableMods = list.filter((m) => !m.enabled);
            const loadedMods = list.filter((m) => m.enabled);

            availCount.textContent = String(availableMods.length);
            loadedCount.textContent = String(loadedMods.length);

            availList.innerHTML = "";
            if (availableMods.length === 0) {
                const empty = document.createElement("div");
                empty.className = "nt-mods-empty";
                empty.textContent = 'No unloaded mods. Click "+ Add" to import a mod.';
                availList.appendChild(empty);
            } else {
                availableMods.forEach((mod) => availList.appendChild(createModCard(mod, null)));
            }

            loadedList.innerHTML = "";
            if (loadedMods.length === 0) {
                const empty = document.createElement("div");
                empty.className = "nt-mods-empty";
                empty.textContent = 'No active mods yet. Select a mod and click "Load".';
                loadedList.appendChild(empty);
            } else {
                loadedMods.forEach((mod, i) => loadedList.appendChild(createModCard(mod, i + 1)));
            }

            syncActionBar();
        }

        let closing = false;
        function close() {
            if (closing) return;
            closing = true;
            document.removeEventListener("keydown", onEsc);
            overlay.classList.remove("nt-modal-open");
            setTimeout(() => overlay.remove(), 180);
        }

        function onEsc(e) {
            if (e.key === "Escape") {
                if (document.getElementById("nt-add-mod-overlay") || document.getElementById("nt-adapt-confirm-overlay")) {
                    return;
                }
                e.preventDefault();
                close();
            }
        }
        document.addEventListener("keydown", onEsc);
        closeBtn.addEventListener("click", close);
        backBtn.addEventListener("click", close);
        overlay.addEventListener("mousedown", (e) => {
            if (e.target === overlay) close();
        });

        renderColumns();
    }

    function syncModsButtonSpawn(container, modsBtn) {
        const siblings = Array.from(container.querySelectorAll(":scope > .button-image:not(#nt-mods-main-btn)"));
        if (siblings.length === 0) return;
        const anySpawning = siblings.some((s) => s.classList.contains("button-spawn"));
        if (anySpawning) {
            if (!modsBtn.classList.contains("button-spawn")) {
                const lastSibling = siblings[siblings.length - 1];
                const lastDelaySec = parseFloat(lastSibling?.style?.animationDelay || "0.2") || 0.2;
                modsBtn.style.animationDelay = `${(lastDelaySec + 0.05).toFixed(2)}s`;
                modsBtn.classList.add("button-spawn");
            }
        } else if (modsBtn.classList.contains("button-spawn")) {
            modsBtn.classList.remove("button-spawn");
            modsBtn.style.animationDelay = "";
        }
    }

    // Add "Mods" as a main homescreen button matching Play & Garage
    function ensureMainMenuModsButton() {
        const container = document.querySelector(".menu-ui > .main-buttons-container");
        if (!container) return;
        let btn = container.querySelector("#nt-mods-main-btn");
        if (btn) {
            syncModsButtonSpawn(container, btn);
            return;
        }
        // Wait until native main buttons (Garage, Editor, Settings, Multiplayer, Play) are rendered
        const siblings = container.querySelectorAll(":scope > .button-image");
        if (siblings.length < 2) return;

        btn = document.createElement("button");
        btn.type = "button";
        btn.id = "nt-mods-main-btn";
        btn.className = "button button-image nt-mods-main-btn";
        btn.title = "Open NovaTrack Mods Manager";

        const icon = buildPuzzleIcon("nt-mods-main-icon");
        const label = document.createElement("p");
        label.textContent = "Mods";

        btn.appendChild(icon);
        btn.appendChild(label);
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openModsManager();
        });

        container.appendChild(btn);
        syncModsButtonSpawn(container, btn);
    }

    function ensureSettingsModsButton() {
        const container = document.querySelector(".settings-menu-ui > .container");
        if (!container || container.querySelector("#nt-settings-mods-row")) return;
        if (container.children.length < 3) return;

        const row = document.createElement("div");
        row.id = "nt-settings-mods-row";
        row.className = "setting";

        const label = document.createElement("p");
        label.textContent = "Mods Manager";
        row.appendChild(label);

        const wrap = document.createElement("div");
        wrap.className = "button-wrapper nt-perf-btn-wrapper";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "button nt-perf-btn";
        btn.textContent = "Open Mods";
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openModsManager();
        });
        wrap.appendChild(btn);
        row.appendChild(wrap);

        const changelogHeading = container.querySelector("#nt-changelog-heading");
        container.insertBefore(row, changelogHeading || null);
    }

    function hookUI() {
        try {
            ensureMainMenuModsButton();
            ensureSettingsModsButton();
        } catch {}
    }

    function start() {
        hookUI();
        const target = document.getElementById("ui") || document.body;
        if (!target) return;
        const obs = new MutationObserver(hookUI);
        obs.observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    }

    window.ntOpenModsManager = openModsManager;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
})();
