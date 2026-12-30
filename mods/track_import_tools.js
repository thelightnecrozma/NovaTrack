// NovaTrack Track Import Tools — .txt file upload & pastes.dev link auto-import
(() => {
    const WORKER_PASTE_ENDPOINT = "https://novatrack-car-design.thelightnecrozma.workers.dev/fetch-paste";
    const PASTE_URL_REGEX = /https?:\/\/(?:api\.)?pastes\.dev\/([A-Za-z0-9_-]{3,64})/i;
    const TRACK_CODE_REGEX = /^(?:PolyTrack\d|CWCTrack\d|v\d)[A-Za-z0-9+/=_-]{12,}$/;

    let toastTimer = null;

    function showImportToast(message, isError = false) {
        let toast = document.getElementById("nt-import-toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "nt-import-toast";
            toast.className = "nt-import-toast hidden";
            toast.setAttribute("role", "status");
            toast.setAttribute("aria-live", "polite");
            document.body.appendChild(toast);
        }
        if (toastTimer) {
            clearTimeout(toastTimer);
            toastTimer = null;
        }
        toast.textContent = message;
        toast.classList.remove("hidden", "fading", "error");
        if (isError) toast.classList.add("error");

        toastTimer = setTimeout(() => {
            toast.classList.add("fading");
            toastTimer = setTimeout(() => {
                toast.classList.add("hidden");
                toast.classList.remove("fading", "error");
            }, 300);
        }, 3400);
    }

    function extractTrackCodes(rawText) {
        if (typeof rawText !== "string") return [];
        const tokens = rawText
            .split(/\s+/)
            .map((t) => t.trim().replace(/^["'`(<[]+|["'`>)\],.;]+$/g, ""))
            .filter((t) => t.length > 0);

        const matched = tokens.filter((t) => TRACK_CODE_REGEX.test(t));
        if (matched.length > 0) return matched;

        // Fallback: if parser helper is available, test any long non-URL token
        const parseFn = window.__ntRecordSyncDeps?.parseTrackExport;
        if (typeof parseFn === "function") {
            const parsed = [];
            for (const tok of tokens) {
                if (tok.length < 16 || /^https?:\/\//i.test(tok)) continue;
                try {
                    if (parseFn(tok) != null) parsed.push(tok);
                } catch {
                    // Ignore invalid token
                }
            }
            if (parsed.length > 0) return parsed;
        }

        return [];
    }

    function findImportControls(dialog) {
        const bar = dialog.querySelector(":scope > .box > .bar");
        const textarea = dialog.querySelector(":scope > .box > textarea");
        if (!bar || !textarea) return null;
        const importBtn = Array.from(bar.querySelectorAll(":scope > button.button")).find((btn) => {
            const img = btn.querySelector("img");
            return img && img.getAttribute("src")?.includes("images/import.svg");
        });
        if (!importBtn) return null; // Export dialog, not Import dialog
        return { bar, textarea, importBtn };
    }

    function enhanceImportDialog(dialog) {
        if (!dialog || dialog.dataset.ntImportEnhanced === "1") return;
        const controls = findImportControls(dialog);
        if (!controls) return;
        dialog.dataset.ntImportEnhanced = "1";

        const { bar, textarea, importBtn } = controls;
        textarea.placeholder = "Paste track code(s), a pastes.dev link, or upload a .txt file...";

        // 1. Upload .txt File button + DOM-attached hidden input (iPadOS Safari safe)
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.accept = ".txt,text/plain";
        fileInput.style.display = "none";

        const uploadBtn = document.createElement("button");
        uploadBtn.type = "button";
        uploadBtn.className = "button nt-import-tool-btn";
        uploadBtn.title = "Upload a .txt file (e.g. Discord message.txt) containing track code(s)";
        uploadBtn.innerHTML = '<img class="button-icon" src="images/load.svg" alt=""> ';
        uploadBtn.appendChild(document.createTextNode("Upload .txt"));

        // 2. Fetch pastes.dev Link button
        const linkBtn = document.createElement("button");
        linkBtn.type = "button";
        linkBtn.className = "button nt-import-tool-btn";
        linkBtn.title = "Fetch track code(s) from a pastes.dev link";
        linkBtn.innerHTML =
            '<svg class="button-icon nt-import-link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg> ';
        linkBtn.appendChild(document.createTextNode("Fetch Link"));

        function submitCodes(codes, sourceLabel) {
            if (!codes || codes.length === 0) {
                showImportToast("No valid track code found.", true);
                return;
            }
            textarea.value = codes.join("\n");
            const countLabel = `${codes.length} ${codes.length === 1 ? "track" : "tracks"}`;
            showImportToast(`Importing ${countLabel} from ${sourceLabel}...`, false);
            importBtn.click();
        }

        uploadBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            fileInput.value = "";
            fileInput.click();
        });

        fileInput.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            try {
                const raw = await file.text();
                const codes = extractTrackCodes(raw);
                submitCodes(codes, file.name || ".txt file");
            } catch (err) {
                showImportToast(err?.message || "Failed to read .txt file.", true);
            }
        });

        let fetchingPaste = false;

        async function fetchAndImportPaste(rawUrl) {
            if (fetchingPaste) return;
            const match = (rawUrl || "").trim().match(PASTE_URL_REGEX);
            if (!match) {
                showImportToast("Paste a valid https://pastes.dev/<id> link first.", true);
                return;
            }
            const cleanUrl = match[0];
            fetchingPaste = true;
            linkBtn.disabled = true;
            showImportToast("Fetching track from pastes.dev...", false);

            try {
                const res = await fetch(
                    `${WORKER_PASTE_ENDPOINT}?url=${encodeURIComponent(cleanUrl)}`,
                    { method: "GET", mode: "cors" }
                );
                const rawBody = await res.text();
                let data = null;
                try {
                    data = rawBody ? JSON.parse(rawBody) : null;
                } catch {
                    data = null;
                }

                if (!res.ok) {
                    const errMsg =
                        (data && typeof data.error === "string" && data.error) ||
                        `HTTP ${res.status}: Failed to fetch paste`;
                    throw new Error(errMsg);
                }

                const pasteText = typeof data?.text === "string" ? data.text : "";
                const codes = extractTrackCodes(pasteText);
                submitCodes(codes, "pastes.dev");
            } catch (err) {
                showImportToast(err?.message || "Could not fetch pastes.dev link.", true);
            } finally {
                fetchingPaste = false;
                linkBtn.disabled = false;
            }
        }

        linkBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const existing = textarea.value.trim();
            if (PASTE_URL_REGEX.test(existing)) {
                fetchAndImportPaste(existing);
                return;
            }
            const entered = window.prompt("Enter a pastes.dev link (e.g. https://pastes.dev/abc123):");
            if (entered && entered.trim()) {
                textarea.value = entered.trim();
                fetchAndImportPaste(entered.trim());
            }
        });

        // Auto-detect pastes.dev URLs when pasted into the import textarea
        textarea.addEventListener("paste", (e) => {
            const pasted = e.clipboardData?.getData("text") || "";
            if (PASTE_URL_REGEX.test(pasted.trim()) && pasted.trim().split(/\s+/).length === 1) {
                setTimeout(() => {
                    if (dialog.isConnected && PASTE_URL_REGEX.test(textarea.value.trim())) {
                        fetchAndImportPaste(textarea.value.trim());
                    }
                }, 40);
            }
        });

        bar.insertBefore(uploadBtn, importBtn);
        bar.insertBefore(linkBtn, importBtn);
        bar.appendChild(fileInput);
    }

    function scan() {
        const dialogs = document.querySelectorAll(".track-export-ui");
        for (const dialog of dialogs) {
            enhanceImportDialog(dialog);
        }
    }

    function startObserver() {
        try {
            scan();
        } catch {
            // Keep observer resilient
        }
        const target = document.getElementById("ui") || document.body;
        if (!target) return;
        const observer = new MutationObserver(() => {
            try {
                scan();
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
