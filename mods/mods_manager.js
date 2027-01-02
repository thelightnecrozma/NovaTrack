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

    async function resolveModFromUrl(rawInput) {
        const loader = getLoader();
        const polyVersion = loader?.polyVersion || "0.6.1";
        const cleaned = String(rawInput || "").trim().replace(/\/+$/, "");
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
        // 2. Resolve version from manifest.latest[polyVersion] (falling back to newest with versionMismatch warning)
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

            // Step 2: Resolve version from manifest.latest map
            const latestMap = manifestJson.latest && typeof manifestJson.latest === "object" ? manifestJson.latest : null;
            if (latestMap && Object.keys(latestMap).length > 0) {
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

    function openModsManager() {
        const loader = getLoader();
        if (!loader) return;

        document.getElementById("nt-mods-overlay")?.remove();

        let selectedModId = loader.getModsRegistry()[0]?.id || null;

        const overlay = document.createElement("div");
        overlay.id = "nt-mods-overlay";
        overlay.className = "nt-mods-overlay";

        const modal = document.createElement("div");
        modal.className = "nt-mods-modal";

        // Header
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

        // Compact one-time security notice
        let secAck = false;
        try {
            secAck = localStorage.getItem(SEC_ACK_KEY) === "1";
        } catch {}
        if (!secAck) {
            const secBox = document.createElement("div");
            secBox.className = "nt-mods-security";
            const secMsg = document.createElement("span");
            secMsg.textContent =
                "Security Notice: External JS mods run in page context. Only add mods from trusted sources (WASM physics patches are blocked).";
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

        // Collapsible Add Mod bar (Base URL or local .js upload)
        const addDrawer = document.createElement("div");
        addDrawer.className = "nt-mods-import-row hidden";

        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = ".js,text/javascript,application/javascript";
        fileInput.style.display = "none";

        const urlInput = document.createElement("input");
        urlInput.type = "text";
        urlInput.className = "nt-mods-url-input";
        urlInput.placeholder = "https://cdn.polymodloader.com/gh/user/repo/main";
        urlInput.setAttribute("aria-label", "PolyModLoader base URL or .js URL");
        urlInput.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") {
                e.preventDefault();
                urlBtn.click();
            }
        });
        urlInput.addEventListener("keyup", (e) => e.stopPropagation());

        const urlBtn = document.createElement("button");
        urlBtn.type = "button";
        urlBtn.className = "button nt-mods-small-btn nt-mods-primary-sm";
        urlBtn.textContent = "Import URL";

        const uploadBtn = document.createElement("button");
        uploadBtn.type = "button";
        uploadBtn.className = "button nt-mods-small-btn";
        uploadBtn.innerHTML = '<img class="button-icon" src="images/load.svg" alt=""> ';
        uploadBtn.appendChild(document.createTextNode("Local .js"));

        addDrawer.appendChild(urlInput);
        addDrawer.appendChild(urlBtn);
        addDrawer.appendChild(uploadBtn);
        addDrawer.appendChild(fileInput);

        // Sleek PMLCore-style Action Bar (wired to selected mod)
        const actionBar = document.createElement("div");
        actionBar.className = "nt-pml-action-bar";

        const addToggleBtn = document.createElement("button");
        addToggleBtn.type = "button";
        addToggleBtn.className = "button nt-mods-small-btn";
        addToggleBtn.textContent = "+ Add";

        const toggleLoadBtn = document.createElement("button");
        toggleLoadBtn.type = "button";
        toggleLoadBtn.className = "button nt-mods-small-btn";
        toggleLoadBtn.textContent = "Unload";

        const upBtn = document.createElement("button");
        upBtn.type = "button";
        upBtn.className = "button nt-mods-icon-btn";
        upBtn.textContent = "↑";
        upBtn.title = "Increase priority (move up)";

        const downBtn = document.createElement("button");
        downBtn.type = "button";
        downBtn.className = "button nt-mods-icon-btn";
        downBtn.textContent = "↓";
        downBtn.title = "Decrease priority (move down)";

        const adaptBtn = document.createElement("button");
        adaptBtn.type = "button";
        adaptBtn.className = "button nt-mods-small-btn nt-mods-adapt-btn hidden";
        adaptBtn.textContent = "AI Adapt";

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "button nt-mods-small-btn nt-mods-danger";
        removeBtn.textContent = "Remove";

        actionBar.appendChild(addToggleBtn);
        actionBar.appendChild(toggleLoadBtn);
        actionBar.appendChild(upBtn);
        actionBar.appendChild(downBtn);
        actionBar.appendChild(adaptBtn);
        actionBar.appendChild(removeBtn);

        body.appendChild(actionBar);
        body.appendChild(addDrawer);

        const statusLine = document.createElement("div");
        statusLine.className = "nt-mods-status hidden";
        body.appendChild(statusLine);

        // Clean scrollable list of installed mods
        const listEl = document.createElement("div");
        listEl.className = "nt-pml-list";
        body.appendChild(listEl);

        // Selected mod detail/info strip
        const infoStrip = document.createElement("div");
        infoStrip.className = "nt-pml-info-strip hidden";
        body.appendChild(infoStrip);

        // Compact Footer
        const footer = document.createElement("div");
        footer.className = "nt-mods-footer";

        const leftFooter = document.createElement("div");
        leftFooter.className = "nt-mods-footer-left";

        const safeBtn = document.createElement("button");
        safeBtn.type = "button";
        safeBtn.className = "button nt-mods-small-btn";
        safeBtn.textContent = loader.safeMode ? "Exit Safe Mode" : "Safe Mode";
        safeBtn.addEventListener("click", () => {
            const url = new URL(window.location.href);
            if (loader.safeMode) url.searchParams.delete("safemode");
            else url.searchParams.set("safemode", "1");
            window.location.href = url.toString();
        });

        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "button nt-mods-small-btn nt-mods-danger";
        clearBtn.textContent = "Clear All";
        clearBtn.addEventListener("click", () => {
            if (!window.confirm("Remove all installed mods and reload?")) return;
            loader.saveModsRegistry([]);
            window.location.reload();
        });

        leftFooter.appendChild(safeBtn);
        leftFooter.appendChild(clearBtn);

        const applyBtn = document.createElement("button");
        applyBtn.type = "button";
        applyBtn.className = "button nt-mods-primary";
        applyBtn.textContent = "Apply (Reload)";
        applyBtn.addEventListener("click", () => {
            const url = new URL(window.location.href);
            url.searchParams.delete("safemode");
            window.location.href = url.toString();
        });

        footer.appendChild(leftFooter);
        footer.appendChild(applyBtn);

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
                code,
                enabled: true,
                adapted: false,
                createdAt: Date.now(),
            };
            if (existingIdx >= 0) list[existingIdx] = entry;
            else list.push(entry);
            loader.saveModsRegistry(list);
            selectedModId = entry.id;

            const wasmBlock = loader.scanSourceForWasmPatches(code);
            if (wasmBlock) {
                setStatus(`Added "${entry.name}" — ${wasmBlock}`, true);
            } else if (entry.versionMismatch) {
                setStatus(
                    `Added "${entry.name}" v${entry.version} (built for PolyTrack ${entry.targetPolyVersion}; version mismatch warning). Click Apply (Reload) to activate.`,
                    false
                );
            } else {
                setStatus(`Added "${entry.name}" v${entry.version}. Click Apply (Reload) to activate.`, false);
            }
            addDrawer.classList.add("hidden");
            addToggleBtn.classList.remove("selected");
            renderList();
        }

        addToggleBtn.addEventListener("click", () => {
            const isHidden = addDrawer.classList.toggle("hidden");
            addToggleBtn.classList.toggle("selected", !isHidden);
            if (!isHidden) setTimeout(() => urlInput.focus(), 0);
        });

        uploadBtn.addEventListener("click", () => {
            fileInput.value = "";
            fileInput.click();
        });

        fileInput.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const code = await file.text();
                if (!code.trim()) {
                    setStatus("Selected .js file is empty.", true);
                    return;
                }
                addModEntry(code, file.name.replace(/\.js$/i, ""), "file");
            } catch (err) {
                setStatus(err?.message || "Failed to read .js file.", true);
            }
        });

        urlBtn.addEventListener("click", async () => {
            const rawUrl = urlInput.value.trim();
            if (!rawUrl) {
                setStatus("Enter a PolyModLoader base URL or .js URL first.", true);
                return;
            }
            urlBtn.disabled = true;
            setStatus("Resolving manifest.json → version.json and downloading mod...", false);
            try {
                const resolved = await resolveModFromUrl(rawUrl);
                urlInput.value = "";
                addModEntry(
                    resolved.code,
                    resolved.fallbackName,
                    "url",
                    resolved.resolvedUrl,
                    resolved.manifestMeta,
                    resolved
                );
            } catch (err) {
                setStatus(err?.message || "Failed to import mod from URL.", true);
            } finally {
                urlBtn.disabled = false;
            }
        });

        function getSelectedContext() {
            const list = loader.getModsRegistry();
            const idx = list.findIndex((m) => m.id === selectedModId);
            if (idx < 0) return { list, idx: -1, mod: null };
            return { list, idx, mod: list[idx] };
        }

        toggleLoadBtn.addEventListener("click", () => {
            const { list, idx, mod } = getSelectedContext();
            if (!mod) return;
            list[idx].enabled = !list[idx].enabled;
            loader.saveModsRegistry(list);
            setStatus(
                `${list[idx].enabled ? "Enabled" : "Disabled"} "${mod.name}". Click Apply (Reload) to apply.`,
                false
            );
            renderList();
        });

        upBtn.addEventListener("click", () => {
            const { list, idx } = getSelectedContext();
            if (idx > 0) {
                [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
                loader.saveModsRegistry(list);
                renderList();
            }
        });

        downBtn.addEventListener("click", () => {
            const { list, idx } = getSelectedContext();
            if (idx >= 0 && idx < list.length - 1) {
                [list[idx], list[idx + 1]] = [list[idx + 1], list[idx]];
                loader.saveModsRegistry(list);
                renderList();
            }
        });

        removeBtn.addEventListener("click", () => {
            const { list, idx, mod } = getSelectedContext();
            if (!mod) return;
            const updated = list.filter((m) => m.id !== mod.id);
            loader.saveModsRegistry(updated);
            selectedModId = updated[Math.min(idx, updated.length - 1)]?.id || null;
            setStatus(`Removed "${mod.name}". Click Apply (Reload) to finish.`, false);
            renderList();
        });

        adaptBtn.addEventListener("click", async () => {
            const { mod } = getSelectedContext();
            if (!mod) return;
            const runtime = getEffectiveRuntime(loader, mod);
            adaptBtn.disabled = true;
            const origLabel = adaptBtn.textContent;
            adaptBtn.textContent = "Adapting...";
            setStatus(`Asking AI to adapt "${mod.name}" for NovaTrack...`, false);
            try {
                const diagText = runtime.diagnostics.map((d) => `[${d.level}] ${d.message}`).join("\n");
                const res = await fetch(ADAPT_MOD_ENDPOINT, {
                    method: "POST",
                    mode: "cors",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        modName: mod.name,
                        code: mod.code,
                        diagnostics: diagText || "Compatibility warning or missing target.",
                    }),
                });
                const rawText = await res.text();
                let data = null;
                try {
                    data = rawText ? JSON.parse(rawText) : null;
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
                    .replace(/^```(?:js|javascript|mjs|ts|json)?\s*\r?\n/i, "")
                    .replace(/\r?\n?```\s*$/, "")
                    .trim();
                if (!cleanedCode) {
                    throw new Error("AI Adapt validation failed: adapted code was empty.");
                }
                const sanitizeClientSummary = (rawSum) => {
                    const fallback = "Adapted mod for NovaTrack's PolyMod compatibility shim.";
                    if (typeof rawSum !== "string") return fallback;
                    const s = rawSum.replace(/```[\s\S]*?```/g, "").replace(/```[^\n]*/g, "").trim();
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
                    const updated = loader.getModsRegistry();
                    const i = updated.findIndex((m) => m.id === mod.id);
                    if (i >= 0) {
                        const targetVer = loader.polyVersion || "0.6.1";
                        updated[i] = {
                            ...updated[i],
                            code: adaptedCode,
                            adapted: true,
                            adaptedFor: targetVer,
                            versionMismatch: false,
                            targetPolyVersion: targetVer,
                            enabled: true,
                        };
                        loader.saveModsRegistry(updated);
                        if (typeof loader.clearModRuntime === "function") {
                            loader.clearModRuntime(mod.id);
                        }
                        setStatus(`Saved AI-adapted "${mod.name}". Click Apply (Reload) to run it.`, false);
                        renderList();
                    }
                });
            } catch (err) {
                setStatus(err?.message || "AI Adapt request failed.", true);
            } finally {
                adaptBtn.disabled = false;
                adaptBtn.textContent = origLabel;
            }
        });

        function syncActionBar() {
            const { list, idx, mod } = getSelectedContext();
            const hasSel = Boolean(mod);
            toggleLoadBtn.disabled = !hasSel;
            removeBtn.disabled = !hasSel;
            upBtn.disabled = !hasSel || idx <= 0;
            downBtn.disabled = !hasSel || idx >= list.length - 1;

            if (!mod) {
                toggleLoadBtn.textContent = "Load / Unload";
                adaptBtn.classList.add("hidden");
                infoStrip.classList.add("hidden");
                return;
            }

            const runtime = getEffectiveRuntime(loader, mod);
            const badge = getStatusBadge(mod, runtime);
            toggleLoadBtn.textContent = mod.enabled ? "Unload" : "Load";
            adaptBtn.classList.toggle("hidden", !badge.needsAdapt);

            infoStrip.innerHTML = "";
            infoStrip.classList.remove("hidden");

            const metaLine = document.createElement("div");
            metaLine.className = "nt-pml-info-meta";
            const srcLabel = mod.sourceUrl ? mod.sourceUrl : "Local .js file";
            const mx = runtime?.mixins;
            const mxSuffix =
                mx && mx.registered > 0
                    ? ` • Mixins: ${mx.matched} matched, ${mx.missed} missed`
                    : "";
            metaLine.textContent = `${mod.name} v${mod.version} by ${mod.author} • ${srcLabel}${mxSuffix}`;
            infoStrip.appendChild(metaLine);

            if (runtime.diagnostics && runtime.diagnostics.length > 0) {
                const diagLine = document.createElement("div");
                diagLine.className = "nt-pml-info-diag";
                diagLine.textContent = runtime.diagnostics.map((d) => d.message).join(" • ");
                infoStrip.appendChild(diagLine);
            }
        }

        function renderList() {
            const list = loader.getModsRegistry();
            if (list.length > 0 && !list.some((m) => m.id === selectedModId)) {
                selectedModId = list[0].id;
            } else if (list.length === 0) {
                selectedModId = null;
            }

            listEl.innerHTML = "";
            if (list.length === 0) {
                const empty = document.createElement("div");
                empty.className = "nt-mods-empty";
                empty.textContent = 'No mods installed. Click "+ Add" to import a PolyModLoader base URL or local .js file.';
                listEl.appendChild(empty);
                syncActionBar();
                return;
            }

            list.forEach((mod, idx) => {
                const runtime = getEffectiveRuntime(loader, mod);
                const badge = getStatusBadge(mod, runtime);
                const isSelected = mod.id === selectedModId;

                const row = document.createElement("button");
                row.type = "button";
                row.className =
                    "nt-pml-row" +
                    (isSelected ? " selected" : "") +
                    (mod.enabled ? "" : " is-disabled");

                const left = document.createElement("div");
                left.className = "nt-pml-row-left";
                const order = document.createElement("span");
                order.className = "nt-pml-order";
                order.textContent = `#${idx + 1}`;
                const nameEl = document.createElement("span");
                nameEl.className = "nt-pml-row-name";
                nameEl.textContent = mod.name;
                const verEl = document.createElement("span");
                verEl.className = "nt-pml-row-ver";
                verEl.textContent = `v${mod.version}`;
                left.appendChild(order);
                left.appendChild(nameEl);
                left.appendChild(verEl);

                const badgeEl = document.createElement("span");
                badgeEl.className = `nt-mod-badge ${badge.cls}`;
                badgeEl.textContent = badge.text;

                row.appendChild(left);
                row.appendChild(badgeEl);

                row.addEventListener("click", () => {
                    selectedModId = mod.id;
                    renderList();
                });

                listEl.appendChild(row);
            });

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
                e.preventDefault();
                close();
            }
        }
        document.addEventListener("keydown", onEsc);
        closeBtn.addEventListener("click", close);
        overlay.addEventListener("mousedown", (e) => {
            if (e.target === overlay) close();
        });

        renderList();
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
