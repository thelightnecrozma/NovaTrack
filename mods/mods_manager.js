// NovaTrack Mods Manager UI — Local .js & URL import, load order, Safe Mode, and AI Mod Adapter
(() => {
    const ADAPT_MOD_ENDPOINT = "https://novatrack-car-design.thelightnecrozma.workers.dev/adapt-mod";
    const SEC_ACK_KEY = "nt_mods_sec_ack_v1";

    function getLoader() {
        return window.polyModLoader || null;
    }

    function parseMetadataFromSource(code, fallbackName) {
        const str = String(code || "");
        const grab = (prop) => {
            const m = str.match(new RegExp(`(?:this\\.${prop}|${prop})\\s*[:=]\\s*["'\`]([^"'\`\\n]{1,60})["'\`]`));
            return m ? m[1].trim() : null;
        };
        const name = grab("modName") || grab("name") || fallbackName || "Custom Mod";
        const version = grab("modVersion") || grab("version") || "1.0.0";
        const author = grab("modAuthor") || grab("author") || "Unknown";
        const modID =
            grab("modID") ||
            name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") +
                "-" +
                Math.random().toString(36).slice(2, 6);
        return { id: modID, name, version, author };
    }

    function buildPuzzleIcon() {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "currentColor");
        svg.setAttribute("aria-hidden", "true");
        svg.classList.add("button-icon", "nt-mods-btn-icon");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
            "d",
            "M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4a2 2 0 0 0-2 2v3.8h1.5a2.7 2.7 0 0 1 0 5.4H2V20a2 2 0 0 0 2 2h3.8v-1.5a2.7 2.7 0 0 1 5.4 0V22H17a2 2 0 0 0 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z"
        );
        svg.appendChild(path);
        return svg;
    }

    function getStatusBadge(mod, runtime) {
        if (!mod.enabled) {
            return { text: "Disabled", cls: "disabled", needsAdapt: false };
        }
        if (runtime.status === "blocked") {
            return { text: "Blocked: WASM patch", cls: "blocked", needsAdapt: true };
        }
        if (runtime.status === "error") {
            return { text: "Error", cls: "error", needsAdapt: true };
        }
        if (runtime.status === "warning") {
            const firstWarn = runtime.diagnostics.find((d) => d.level === "warning");
            const shortText =
                firstWarn && firstWarn.message.includes("missing target")
                    ? "Warning: missing target"
                    : "Warning";
            return { text: shortText, cls: "warning", needsAdapt: true };
        }
        if (mod.adapted) {
            return { text: "AI Adapted", cls: "adapted", needsAdapt: false };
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

        const close = () => overlay.remove();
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

        const overlay = document.createElement("div");
        overlay.id = "nt-mods-overlay";
        overlay.className = "nt-mods-overlay";

        const modal = document.createElement("div");
        modal.className = "nt-mods-modal";

        const header = document.createElement("div");
        header.className = "nt-mods-header";

        const titleWrap = document.createElement("div");
        titleWrap.className = "nt-mods-title-wrap";
        const title = document.createElement("h2");
        title.textContent = "Mods Manager";
        titleWrap.appendChild(title);

        if (loader.safeMode) {
            const safeBadge = document.createElement("span");
            safeBadge.className = "nt-mod-badge warning";
            safeBadge.textContent = "Safe Mode Active";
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

        // One-time security warning
        let secAck = false;
        try {
            secAck = localStorage.getItem(SEC_ACK_KEY) === "1";
        } catch {}
        if (!secAck) {
            const secBox = document.createElement("div");
            secBox.className = "nt-mods-security";
            const secMsg = document.createElement("span");
            secMsg.textContent =
                "Security Notice: External JavaScript mods run in page context. Only install mods from sources you trust. Physics WASM patches are blocked.";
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

        // Import toolbar (Local .js upload + URL import)
        const importRow = document.createElement("div");
        importRow.className = "nt-mods-import-row";

        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = ".js,text/javascript,application/javascript";
        fileInput.style.display = "none";

        const uploadBtn = document.createElement("button");
        uploadBtn.type = "button";
        uploadBtn.className = "button nt-mods-small-btn";
        uploadBtn.innerHTML = '<img class="button-icon" src="images/load.svg" alt=""> ';
        uploadBtn.appendChild(document.createTextNode("Upload .js"));

        const urlInput = document.createElement("input");
        urlInput.type = "text";
        urlInput.className = "nt-mods-url-input";
        urlInput.placeholder = "https://example.com/mod.js";
        urlInput.setAttribute("aria-label", "Mod script URL");
        urlInput.addEventListener("keydown", (e) => e.stopPropagation());
        urlInput.addEventListener("keyup", (e) => e.stopPropagation());

        const urlBtn = document.createElement("button");
        urlBtn.type = "button";
        urlBtn.className = "button nt-mods-small-btn";
        urlBtn.textContent = "Import URL";

        importRow.appendChild(uploadBtn);
        importRow.appendChild(urlInput);
        importRow.appendChild(urlBtn);
        importRow.appendChild(fileInput);
        body.appendChild(importRow);

        const statusLine = document.createElement("div");
        statusLine.className = "nt-mods-status hidden";
        body.appendChild(statusLine);

        const listEl = document.createElement("div");
        listEl.className = "nt-mods-list";
        body.appendChild(listEl);

        // Footer controls
        const footer = document.createElement("div");
        footer.className = "nt-mods-footer";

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
        clearBtn.textContent = "Clear All Mods";
        clearBtn.addEventListener("click", () => {
            if (!window.confirm("Remove all installed mods and reload?")) return;
            loader.saveModsRegistry([]);
            window.location.reload();
        });

        const applyBtn = document.createElement("button");
        applyBtn.type = "button";
        applyBtn.className = "button nt-mods-primary";
        applyBtn.textContent = "Apply (Reload)";
        applyBtn.addEventListener("click", () => {
            const url = new URL(window.location.href);
            url.searchParams.delete("safemode");
            window.location.href = url.toString();
        });

        footer.appendChild(safeBtn);
        footer.appendChild(clearBtn);
        footer.appendChild(applyBtn);

        modal.appendChild(body);
        modal.appendChild(footer);
        overlay.appendChild(modal);
        document.body.appendChild(overlay);

        function setStatus(msg, isError = false) {
            statusLine.textContent = msg;
            statusLine.className = "nt-mods-status" + (isError ? " error" : "");
        }

        function addModEntry(code, fallbackName, sourceType, sourceUrl = "") {
            const meta = parseMetadataFromSource(code, fallbackName);
            const list = loader.getModsRegistry();
            const existingIdx = list.findIndex((m) => m.id === meta.id);
            const entry = {
                id: meta.id,
                name: meta.name,
                version: meta.version,
                author: meta.author,
                sourceType,
                sourceUrl,
                code,
                enabled: true,
                adapted: false,
                createdAt: Date.now(),
            };
            if (existingIdx >= 0) list[existingIdx] = entry;
            else list.push(entry);
            loader.saveModsRegistry(list);

            const wasmBlock = loader.scanSourceForWasmPatches(code);
            if (wasmBlock) {
                setStatus(`Added "${entry.name}" — ${wasmBlock}`, true);
            } else {
                setStatus(`Added "${entry.name}" v${entry.version}. Click Apply (Reload) to activate.`, false);
            }
            renderList();
        }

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
                setStatus("Enter a valid .js URL first.", true);
                return;
            }
            urlBtn.disabled = true;
            setStatus("Downloading mod script...", false);
            try {
                const res = await fetch(rawUrl, { mode: "cors" });
                if (!res.ok) throw new Error(`HTTP ${res.status} downloading mod`);
                const code = await res.text();
                if (!code.trim()) throw new Error("Downloaded script is empty");
                const nameFromUrl = rawUrl.split("/").pop()?.replace(/\.js.*$/i, "") || "URL Mod";
                urlInput.value = "";
                addModEntry(code, nameFromUrl, "url", rawUrl);
            } catch (err) {
                setStatus(
                    `${err?.message || "Failed to fetch URL"} (host must allow CORS, or download and upload the .js file).`,
                    true
                );
            } finally {
                urlBtn.disabled = false;
            }
        });

        async function runAiAdapt(mod, runtime, triggerBtn) {
            triggerBtn.disabled = true;
            const origLabel = triggerBtn.textContent;
            triggerBtn.textContent = "Adapting...";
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
                    const errMsg = data?.error || `HTTP ${res.status}: AI Adapt failed`;
                    throw new Error(errMsg);
                }
                if (!data?.adaptedCode) {
                    throw new Error("AI did not return adapted code.");
                }
                statusLine.classList.add("hidden");
                showAiAdaptConfirm(mod, data, (adaptedCode) => {
                    const list = loader.getModsRegistry();
                    const idx = list.findIndex((m) => m.id === mod.id);
                    if (idx >= 0) {
                        list[idx] = { ...list[idx], code: adaptedCode, adapted: true, enabled: true };
                        loader.saveModsRegistry(list);
                        setStatus(`Saved AI-adapted "${mod.name}". Click Apply (Reload) to run it.`, false);
                        renderList();
                    }
                });
            } catch (err) {
                setStatus(err?.message || "AI Adapt request failed.", true);
            } finally {
                triggerBtn.disabled = false;
                triggerBtn.textContent = origLabel;
            }
        }

        function renderList() {
            const list = loader.getModsRegistry();
            listEl.innerHTML = "";
            if (list.length === 0) {
                const empty = document.createElement("div");
                empty.className = "nt-mods-empty";
                empty.textContent = "No mods installed yet. Upload a .js file or import from a URL above.";
                listEl.appendChild(empty);
                return;
            }

            list.forEach((mod, idx) => {
                const runtime = loader.getModRuntime(mod.id);
                // Also run static WASM check for newly added (not yet reloaded) mods
                const staticWasm = loader.scanSourceForWasmPatches(mod.code);
                const effectiveRuntime =
                    staticWasm && runtime.status !== "blocked"
                        ? {
                              status: "blocked",
                              diagnostics: [{ level: "blocked", message: staticWasm }],
                          }
                        : runtime;
                const badge = getStatusBadge(mod, effectiveRuntime);

                const card = document.createElement("div");
                card.className = "nt-mod-card" + (mod.enabled ? "" : " is-disabled");

                const topRow = document.createElement("div");
                topRow.className = "nt-mod-card-top";

                const info = document.createElement("div");
                info.className = "nt-mod-info";

                const nameRow = document.createElement("div");
                nameRow.className = "nt-mod-name-row";
                const nameEl = document.createElement("span");
                nameEl.className = "nt-mod-name";
                nameEl.textContent = `${mod.name} `;
                const verEl = document.createElement("span");
                verEl.className = "nt-mod-ver";
                verEl.textContent = `v${mod.version} by ${mod.author}`;
                const badgeEl = document.createElement("span");
                badgeEl.className = `nt-mod-badge ${badge.cls}`;
                badgeEl.textContent = badge.text;
                nameRow.appendChild(nameEl);
                nameRow.appendChild(verEl);
                nameRow.appendChild(badgeEl);
                info.appendChild(nameRow);

                if (effectiveRuntime.diagnostics && effectiveRuntime.diagnostics.length > 0) {
                    const diagEl = document.createElement("div");
                    diagEl.className = "nt-mod-diag";
                    diagEl.textContent = effectiveRuntime.diagnostics.map((d) => d.message).join(" • ");
                    info.appendChild(diagEl);
                }

                const controls = document.createElement("div");
                controls.className = "nt-mod-controls";

                const toggleBtn = document.createElement("button");
                toggleBtn.type = "button";
                toggleBtn.className = "button nt-mods-small-btn" + (mod.enabled ? " selected" : "");
                toggleBtn.textContent = mod.enabled ? "Enabled" : "Disabled";
                toggleBtn.addEventListener("click", () => {
                    const updated = loader.getModsRegistry();
                    updated[idx].enabled = !updated[idx].enabled;
                    loader.saveModsRegistry(updated);
                    setStatus("Updated mod state. Click Apply (Reload) to take effect.", false);
                    renderList();
                });

                const upBtn = document.createElement("button");
                upBtn.type = "button";
                upBtn.className = "button nt-mods-icon-btn";
                upBtn.textContent = "↑";
                upBtn.title = "Move up (higher priority)";
                upBtn.disabled = idx === 0;
                upBtn.addEventListener("click", () => {
                    const updated = loader.getModsRegistry();
                    if (idx > 0) {
                        [updated[idx - 1], updated[idx]] = [updated[idx], updated[idx - 1]];
                        loader.saveModsRegistry(updated);
                        renderList();
                    }
                });

                const downBtn = document.createElement("button");
                downBtn.type = "button";
                downBtn.className = "button nt-mods-icon-btn";
                downBtn.textContent = "↓";
                downBtn.title = "Move down (lower priority)";
                downBtn.disabled = idx === list.length - 1;
                downBtn.addEventListener("click", () => {
                    const updated = loader.getModsRegistry();
                    if (idx < updated.length - 1) {
                        [updated[idx], updated[idx + 1]] = [updated[idx + 1], updated[idx]];
                        loader.saveModsRegistry(updated);
                        renderList();
                    }
                });

                controls.appendChild(toggleBtn);
                controls.appendChild(upBtn);
                controls.appendChild(downBtn);

                if (badge.needsAdapt) {
                    const adaptBtn = document.createElement("button");
                    adaptBtn.type = "button";
                    adaptBtn.className = "button nt-mods-small-btn nt-mods-adapt-btn";
                    adaptBtn.textContent = "AI Adapt";
                    adaptBtn.title = "Ask AI to adapt this mod for NovaTrack";
                    adaptBtn.addEventListener("click", () => runAiAdapt(mod, effectiveRuntime, adaptBtn));
                    controls.appendChild(adaptBtn);
                }

                const rmBtn = document.createElement("button");
                rmBtn.type = "button";
                rmBtn.className = "button nt-mods-small-btn nt-mods-danger";
                rmBtn.textContent = "Remove";
                rmBtn.addEventListener("click", () => {
                    const updated = loader.getModsRegistry().filter((m) => m.id !== mod.id);
                    loader.saveModsRegistry(updated);
                    setStatus(`Removed "${mod.name}". Click Apply (Reload) to finish.`, false);
                    renderList();
                });
                controls.appendChild(rmBtn);

                topRow.appendChild(info);
                topRow.appendChild(controls);
                card.appendChild(topRow);
                listEl.appendChild(card);
            });
        }

        function close() {
            document.removeEventListener("keydown", onEsc);
            overlay.remove();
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

    function ensureMenuBarModsButton() {
        const menuUi = document.querySelector(".menu-ui");
        const bar = menuUi?.querySelector(":scope > .button-bar");
        if (!menuUi || !bar || bar.querySelector("#nt-mods-bar-btn")) return;
        const firstRight = bar.querySelector(".right");
        if (!firstRight) return;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.id = "nt-mods-bar-btn";
        btn.className = "button nt-mods-bar-btn";
        btn.title = "Open NovaTrack Mods Manager";
        btn.appendChild(buildPuzzleIcon());
        btn.appendChild(document.createTextNode("Mods"));
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            openModsManager();
        });

        bar.insertBefore(btn, firstRight);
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
            ensureMenuBarModsButton();
            ensureSettingsModsButton();
        } catch {}
    }

    function start() {
        hookUI();
        const target = document.getElementById("ui") || document.body;
        if (!target) return;
        const obs = new MutationObserver(hookUI);
        obs.observe(target, { childList: true, subtree: true });
    }

    window.ntOpenModsManager = openModsManager;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start);
    } else {
        start();
    }
})();
