// NovaTrack Clean-Room PolyMod Compatibility Shim (no external code copied)
// Provides PolyMod base class, lifecycle hooks, Mod Settings, Keybinds, Popups/Toasts,
// safe JS mixins with diagnostics, and explicit WASM physics patch blocking.
(() => {
    const MODS_STORAGE_KEY = "nt_mods_registry_v1";
    const MOD_SETTINGS_KEY = "nt_mod_settings_v1";
    const MOD_BINDS_KEY = "nt_mod_keybinds_v1";

    const MixinType = Object.freeze({
        HEAD: "HEAD",
        TAIL: "TAIL",
        OVERRIDE: "OVERRIDE",
        INSERT: "INSERT",
        REPLACEBETWEEN: "REPLACEBETWEEN",
        REMOVEBETWEEN: "REMOVEBETWEEN",
    });

    const SettingType = Object.freeze({
        BOOL: "boolean",
        SLIDER: "slider",
        CUSTOM: "custom",
    });

    const WASM_BLOCK_PATTERNS = [
        /\bPATCH_I32\b/i,
        /\bregisterSimWorker/i,
        /\bregisterWasm/i,
        /polytrack_physics\.wasm/i,
        /\bWebAssembly\.(?:instantiate|compile)/i,
    ];

    class PolyMod {
        constructor() {
            this.modID = "unknown-mod";
            this.modName = "Unnamed Mod";
            this.modVersion = "1.0.0";
            this.modAuthor = "Unknown";
            this.modDescription = "";
            this.iconSrc = "";
            this.touchGameplay = false;
        }
        init(_pml) {}
        postInit() {}
        onGameLoad() {}
    }

    function loadJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            return parsed != null ? parsed : fallback;
        } catch {
            return fallback;
        }
    }

    function saveJson(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            // Ignore storage quota errors
        }
    }

    function isSafeMode() {
        try {
            const params = new URLSearchParams(window.location.search);
            return params.get("safemode") === "1" || params.get("safemode") === "true";
        } catch {
            return false;
        }
    }

    function resolveTargetPath(pathStr) {
        if (typeof pathStr !== "string" || !pathStr.trim()) return null;
        const parts = pathStr.trim().split(".").filter(Boolean);
        let obj = window;
        for (let i = 0; i < parts.length - 1; i++) {
            if (obj == null || typeof obj !== "object") return null;
            obj = obj[parts[i]];
        }
        const key = parts[parts.length - 1];
        if (obj == null || typeof obj[key] !== "function") return null;
        return { parent: obj, key, original: obj[key] };
    }

    class NovaModLoader {
        constructor() {
            this.safeMode = isSafeMode();
            this.settingValues = loadJson(MOD_SETTINGS_KEY, {});
            this.bindValues = loadJson(MOD_BINDS_KEY, {});
            this.registeredSettings = [];
            this.registeredKeybinds = [];
            this.modRuntimeState = new Map(); // id -> { status, diagnostics, instance, adapted }
            this._currentModId = null;
            this._toastTimer = null;
            this._setupKeybindListener();
            this._setupSettingsObserver();
        }

        getModsRegistry() {
            const list = loadJson(MODS_STORAGE_KEY, []);
            return Array.isArray(list) ? list : [];
        }

        saveModsRegistry(list) {
            saveJson(MODS_STORAGE_KEY, Array.isArray(list) ? list : []);
            window.dispatchEvent(new CustomEvent("nt-mods-changed"));
        }

        getModRuntime(modId) {
            return (
                this.modRuntimeState.get(modId) || {
                    status: "disabled",
                    diagnostics: [],
                    instance: null,
                }
            );
        }

        _recordDiag(modId, level, message) {
            const id = modId || this._currentModId || "__global__";
            let state = this.modRuntimeState.get(id);
            if (!state) {
                state = { status: "ready", diagnostics: [], instance: null };
                this.modRuntimeState.set(id, state);
            }
            state.diagnostics.push({ level, message });
            if (level === "blocked") {
                state.status = "blocked";
            } else if (level === "error" && state.status !== "blocked") {
                state.status = "error";
            } else if (level === "warning" && state.status === "ready") {
                state.status = "warning";
            }
        }

        // --- Settings API ---
        registerSettingCategory(_name) {
            // Categories are grouped cleanly under "Mod Settings"
        }

        registerSetting(label, settingId, type = SettingType.BOOL, defaultVal = false, extra = {}) {
            if (!settingId) return;
            if (!(settingId in this.settingValues)) {
                this.settingValues[settingId] = defaultVal;
                saveJson(MOD_SETTINGS_KEY, this.settingValues);
            }
            const existingIdx = this.registeredSettings.findIndex((s) => s.id === settingId);
            const entry = {
                id: settingId,
                label: label || settingId,
                type,
                defaultVal,
                min: extra?.min ?? 0,
                max: extra?.max ?? 100,
                step: extra?.step ?? 1,
                modId: this._currentModId,
            };
            if (existingIdx >= 0) {
                this.registeredSettings[existingIdx] = entry;
            } else {
                this.registeredSettings.push(entry);
            }
            this._renderModSettingsSection();
        }

        getSetting(settingId) {
            return this.settingValues[settingId];
        }

        setSetting(settingId, value) {
            this.settingValues[settingId] = value;
            saveJson(MOD_SETTINGS_KEY, this.settingValues);
            window.dispatchEvent(
                new CustomEvent("nt-mod-setting-changed", { detail: { id: settingId, value } })
            );
        }

        // --- Keybinds API ---
        registerBindCategory(_name) {}

        registerKeybind(name, id, eventType, defaultKey, secondKey, callback) {
            if (!id) return;
            const keyCode = this.bindValues[id] || defaultKey || "";
            const entry = {
                id,
                name: name || id,
                eventType: eventType || "keydown",
                key: keyCode,
                secondKey: secondKey || null,
                callback: typeof callback === "function" ? callback : null,
                modId: this._currentModId,
            };
            const idx = this.registeredKeybinds.findIndex((b) => b.id === id);
            if (idx >= 0) this.registeredKeybinds[idx] = entry;
            else this.registeredKeybinds.push(entry);
        }

        _setupKeybindListener() {
            window.addEventListener("keydown", (e) => {
                const tag = e.target?.tagName;
                if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
                for (const bind of this.registeredKeybinds) {
                    if (!bind.callback) continue;
                    if (e.code === bind.key || e.key === bind.key || (bind.secondKey && e.code === bind.secondKey)) {
                        try {
                            bind.callback(e);
                        } catch (err) {
                            this._recordDiag(bind.modId, "error", `Keybind "${bind.name}" error: ${err?.message || err}`);
                        }
                    }
                }
            });
        }

        // --- Popups & Toasts API ---
        showToast(message, isError = false) {
            let toast = document.getElementById("nt-mod-toast");
            if (!toast) {
                toast = document.createElement("div");
                toast.id = "nt-mod-toast";
                toast.className = "nt-import-toast hidden";
                toast.setAttribute("role", "status");
                toast.setAttribute("aria-live", "polite");
                document.body.appendChild(toast);
            }
            if (this._toastTimer) clearTimeout(this._toastTimer);
            toast.textContent = String(message || "");
            toast.classList.remove("hidden", "fading", "error");
            if (isError) toast.classList.add("error");
            this._toastTimer = setTimeout(() => {
                toast.classList.add("fading");
                this._toastTimer = setTimeout(() => {
                    toast.classList.add("hidden");
                    toast.classList.remove("fading", "error");
                }, 260);
            }, 3400);
        }

        showPopup(title, message) {
            this.showToast(title ? `${title}: ${message}` : message, false);
        }

        // --- Safe JS Mixin API ---
        registerClassMixin(path, mixinType, accessors, func, extra) {
            return this._applySafeMixin(path, mixinType, accessors, func, extra);
        }

        registerFuncMixin(path, mixinType, accessors, func, extra) {
            return this._applySafeMixin(path, mixinType, accessors, func, extra);
        }

        registerSimWorkerClassMixin() {
            this._recordDiag(
                this._currentModId,
                "blocked",
                "Blocked: WASM physics/simulation worker patching is disabled in NovaTrack."
            );
            return false;
        }

        registerWasmPatch() {
            this._recordDiag(
                this._currentModId,
                "blocked",
                "Blocked: Raw WASM byte-offset patching (PATCH_I32) is disabled in NovaTrack."
            );
            return false;
        }

        _applySafeMixin(path, mixinType, _accessors, func, _extra) {
            const pathStr = String(path || "");
            if (/physics|wasm|simworker|PATCH_I32/i.test(pathStr)) {
                this._recordDiag(
                    this._currentModId,
                    "blocked",
                    `Blocked: Physics/WASM target "${pathStr}" cannot be patched in NovaTrack.`
                );
                return false;
            }

            const resolved = resolveTargetPath(pathStr);
            if (!resolved) {
                this._recordDiag(
                    this._currentModId,
                    "warning",
                    `Warning: missing target "${pathStr}" (${mixinType || "MIXIN"})`
                );
                return false;
            }

            if (typeof func !== "function") {
                this._recordDiag(
                    this._currentModId,
                    "warning",
                    `Warning: non-function mixin handler for "${pathStr}" (${mixinType || "MIXIN"})`
                );
                return false;
            }

            const { parent, key, original } = resolved;
            const modId = this._currentModId;
            const loader = this;

            if (mixinType === MixinType.HEAD) {
                parent[key] = function (...args) {
                    try {
                        func.apply(this, args);
                    } catch (err) {
                        loader._recordDiag(modId, "error", `HEAD mixin error on "${pathStr}": ${err?.message || err}`);
                    }
                    return original.apply(this, args);
                };
                return true;
            }

            if (mixinType === MixinType.TAIL) {
                parent[key] = function (...args) {
                    const ret = original.apply(this, args);
                    try {
                        func.apply(this, args);
                    } catch (err) {
                        loader._recordDiag(modId, "error", `TAIL mixin error on "${pathStr}": ${err?.message || err}`);
                    }
                    return ret;
                };
                return true;
            }

            if (mixinType === MixinType.OVERRIDE) {
                parent[key] = function (...args) {
                    try {
                        return func.apply(this, args);
                    } catch (err) {
                        loader._recordDiag(modId, "error", `OVERRIDE mixin error on "${pathStr}": ${err?.message || err}`);
                        return original.apply(this, args);
                    }
                };
                return true;
            }

            // Token-level source rewrite mixins (INSERT, REPLACEBETWEEN, REMOVEBETWEEN)
            // cannot safely rewrite minified/bundled closures at runtime — report a clear diagnostic
            this._recordDiag(
                modId,
                "warning",
                `Warning: source-token mixin "${mixinType}" on "${pathStr}" needs adaptation (try AI Adapt).`
            );
            return false;
        }

        // --- Static Check & Safe Execution ---
        scanSourceForWasmPatches(code) {
            if (typeof code !== "string") return null;
            for (const re of WASM_BLOCK_PATTERNS) {
                if (re.test(code)) {
                    return `Blocked: WASM physics patch detected (${re.source}).`;
                }
            }
            return null;
        }

        _instantiateMod(code) {
            // Strip ES module import/export syntax lightly so standard PolyMod files run cleanly
            let transformed = String(code || "")
                .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?/gm, "")
                .replace(/\bexport\s+default\s+/g, "return ")
                .replace(/\bexport\s+(class|function|const|let|var)\s+/g, "$1 ");

            const factory = new Function(
                "PolyMod",
                "MixinType",
                "SettingType",
                "polyModLoader",
                `"use strict";\n${transformed}`
            );
            const result = factory(PolyMod, MixinType, SettingType, this);
            if (typeof result === "function") {
                return new result();
            }
            if (result && typeof result === "object") {
                return result;
            }
            return null;
        }

        loadEnabledMods() {
            const registry = this.getModsRegistry();
            if (this.safeMode) {
                for (const mod of registry) {
                    this.modRuntimeState.set(mod.id, {
                        status: "disabled",
                        diagnostics: [{ level: "warning", message: "Skipped (Safe Mode active)" }],
                        instance: null,
                    });
                }
                if (registry.length > 0) {
                    setTimeout(() => {
                        this.showToast("Safe Mode active — user mods paused.", false);
                    }, 400);
                }
                return;
            }

            const loadedInstances = [];

            for (const mod of registry) {
                if (!mod.enabled) {
                    this.modRuntimeState.set(mod.id, {
                        status: "disabled",
                        diagnostics: [],
                        instance: null,
                    });
                    continue;
                }

                this.modRuntimeState.set(mod.id, {
                    status: "ready",
                    diagnostics: [],
                    instance: null,
                });

                const wasmBlockMsg = this.scanSourceForWasmPatches(mod.code);
                if (wasmBlockMsg) {
                    this._recordDiag(mod.id, "blocked", wasmBlockMsg);
                    continue;
                }

                this._currentModId = mod.id;
                try {
                    const inst = this._instantiateMod(mod.code);
                    if (inst) {
                        const state = this.modRuntimeState.get(mod.id);
                        state.instance = inst;
                        if (typeof inst.init === "function") {
                            inst.init(this);
                        }
                        loadedInstances.push({ mod, inst });
                    }
                } catch (err) {
                    this._recordDiag(mod.id, "error", `Init error: ${err?.message || String(err)}`);
                } finally {
                    this._currentModId = null;
                }
            }

            // postInit lifecycle
            for (const { mod, inst } of loadedInstances) {
                if (this.getModRuntime(mod.id).status === "blocked") continue;
                this._currentModId = mod.id;
                try {
                    if (typeof inst.postInit === "function") {
                        inst.postInit();
                    }
                } catch (err) {
                    this._recordDiag(mod.id, "error", `postInit error: ${err?.message || String(err)}`);
                } finally {
                    this._currentModId = null;
                }
            }

            // onGameLoad lifecycle
            const runOnGameLoad = () => {
                for (const { mod, inst } of loadedInstances) {
                    if (this.getModRuntime(mod.id).status === "blocked") continue;
                    this._currentModId = mod.id;
                    try {
                        if (typeof inst.onGameLoad === "function") {
                            inst.onGameLoad();
                        }
                    } catch (err) {
                        this._recordDiag(mod.id, "error", `onGameLoad error: ${err?.message || String(err)}`);
                    } finally {
                        this._currentModId = null;
                    }
                }
                window.dispatchEvent(new CustomEvent("nt-mods-changed"));
            };

            if (document.readyState === "complete") {
                setTimeout(runOnGameLoad, 0);
            } else {
                window.addEventListener("load", runOnGameLoad, { once: true });
            }
        }

        // --- Render Registered Mod Settings inside NovaTrack Settings ---
        _setupSettingsObserver() {
            const start = () => {
                this._renderModSettingsSection();
                const target = document.getElementById("ui") || document.body;
                if (!target) return;
                const obs = new MutationObserver(() => {
                    try {
                        this._renderModSettingsSection();
                    } catch {}
                });
                obs.observe(target, { childList: true, subtree: true });
            };
            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", start);
            } else {
                start();
            }
        }

        _renderModSettingsSection() {
            if (this.registeredSettings.length === 0) return;
            const container = document.querySelector(".settings-menu-ui > .container");
            if (!container || container.querySelector("#nt-mod-settings-heading")) return;
            if (container.children.length < 3) return;

            const heading = document.createElement("h2");
            heading.id = "nt-mod-settings-heading";
            heading.textContent = "Mod Settings";

            const changelogHeading = container.querySelector("#nt-changelog-heading");
            const insertBeforeEl = changelogHeading || null;
            container.insertBefore(heading, insertBeforeEl);

            for (const s of this.registeredSettings) {
                const row = document.createElement("div");
                row.className = "setting";

                const label = document.createElement("p");
                label.textContent = s.label;
                row.appendChild(label);

                if (s.type === SettingType.SLIDER) {
                    const wrap = document.createElement("div");
                    wrap.className = "button-wrapper nt-mod-slider-wrap";
                    const slider = document.createElement("input");
                    slider.type = "range";
                    slider.min = String(s.min);
                    slider.max = String(s.max);
                    slider.step = String(s.step);
                    slider.value = String(this.getSetting(s.id) ?? s.defaultVal);
                    const readout = document.createElement("span");
                    readout.className = "nt-mod-slider-val";
                    readout.textContent = slider.value;
                    slider.addEventListener("input", () => {
                        readout.textContent = slider.value;
                        this.setSetting(s.id, Number(slider.value));
                    });
                    wrap.appendChild(slider);
                    wrap.appendChild(readout);
                    row.appendChild(wrap);
                } else {
                    const wrap = document.createElement("div");
                    wrap.className = "button-wrapper nt-perf-btn-wrapper";
                    const cur = Boolean(this.getSetting(s.id));
                    const offBtn = document.createElement("button");
                    offBtn.type = "button";
                    offBtn.className = "button nt-perf-btn" + (!cur ? " selected" : "");
                    offBtn.textContent = "Off";
                    const onBtn = document.createElement("button");
                    onBtn.type = "button";
                    onBtn.className = "button nt-perf-btn" + (cur ? " selected" : "");
                    onBtn.textContent = "On";
                    offBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        this.setSetting(s.id, false);
                        offBtn.classList.add("selected");
                        onBtn.classList.remove("selected");
                    });
                    onBtn.addEventListener("click", (e) => {
                        e.stopPropagation();
                        this.setSetting(s.id, true);
                        onBtn.classList.add("selected");
                        offBtn.classList.remove("selected");
                    });
                    wrap.appendChild(offBtn);
                    wrap.appendChild(onBtn);
                    row.appendChild(wrap);
                }

                container.insertBefore(row, insertBeforeEl);
            }
        }
    }

    const loader = new NovaModLoader();
    window.PolyMod = PolyMod;
    window.MixinType = MixinType;
    window.SettingType = SettingType;
    window.polyModLoader = loader;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => loader.loadEnabledMods());
    } else {
        loader.loadEnabledMods();
    }
})();
