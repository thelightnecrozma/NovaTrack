// NovaTrack Clean-Room PolyMod Compatibility Shim (no external GPL code copied)
// Implements the core PolyModLoader mod contract: PolyMod base class, numeric MixinType,
// SettingType, preInit/init/postInit/onGameLoad/errorInit lifecycles, Mod Settings,
// Keybinds, Toasts, safe JS mixins with diagnostics, and explicit WASM physics blocking.
(() => {
    const MODS_STORAGE_KEY = "nt_mods_registry_v1";
    const MOD_SETTINGS_KEY = "nt_mod_settings_v1";
    const MOD_BINDS_KEY = "nt_mod_keybinds_v1";

    const MixinType = Object.freeze({
        HEAD: 0,
        TAIL: 1,
        OVERRIDE: 2,
        INSERT: 3,
        CLASSREMOVE: 4,
        REPLACEBETWEEN: 5,
        REMOVEBETWEEN: 6,
        CLASSREPLACE: 7,
        CLASSINSERT: 8,
    });

    const MIXIN_NAMES = Object.freeze({
        0: "HEAD",
        1: "TAIL",
        2: "OVERRIDE",
        3: "INSERT",
        4: "CLASSREMOVE",
        5: "REPLACEBETWEEN",
        6: "REMOVEBETWEEN",
        7: "CLASSREPLACE",
        8: "CLASSINSERT",
    });

    const SettingType = Object.freeze({
        BOOL: "boolean",
        SLIDER: "slider",
        CUSTOM: "custom",
    });

    const WASM_BLOCK_PATTERNS = [
        /\bPATCH_I32\b/i,
        /\bPATCH_F32\b/i,
        /\bregisterPhysicsMixin\b/i,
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
            this.baseUrl = "";
            this.modBaseUrl = "";
            this.savedLatest = false;
            this.initialized = false;
            this.loaded = false;
            this.isLoaded = false;
            this.manifest = null;
            this.offlineMode = false;
            this.touchGameplay = false;
        }
        setLoaded(val) {
            const flag = Boolean(val);
            this.loaded = flag;
            this.isLoaded = flag;
        }
        preInit(_pml) {}
        init(_pml) {}
        postInit() {}
        onGameLoad() {}
        errorInit(_err) {}
    }

    function safeSetProp(obj, prop, val) {
        if (!obj || (typeof obj !== "object" && typeof obj !== "function")) return false;
        try {
            let cur = obj;
            let desc = null;
            while (cur && !desc) {
                desc = Object.getOwnPropertyDescriptor(cur, prop) || null;
                cur = Object.getPrototypeOf(cur);
            }
            if (desc) {
                if ("get" in desc || "set" in desc) {
                    if (typeof desc.set === "function") {
                        obj[prop] = val;
                        return true;
                    }
                    // Getter-only property (e.g. external PolyMod subclass in strict mode) — never throw
                    return false;
                }
                if (desc.writable) {
                    obj[prop] = val;
                    return true;
                }
                return false;
            }
            if (!Object.isExtensible(obj)) return false;
            obj[prop] = val;
            return true;
        } catch {
            return false;
        }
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

    function normalizeMixinType(val) {
        if (typeof val === "number" && val in MIXIN_NAMES) return val;
        if (typeof val === "string") {
            const upper = val.trim().toUpperCase();
            if (upper in MixinType) return MixinType[upper];
        }
        return -1;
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
            this.polyVersion = "0.6.1";
            this.pmlVersion = "0.5.0-novatrack";
            this.safeMode = isSafeMode();
            this.settingValues = loadJson(MOD_SETTINGS_KEY, {});
            this.bindValues = loadJson(MOD_BINDS_KEY, {});
            this.registeredSettings = [];
            this.registeredKeybinds = [];
            this.customClickableButtons = [];
            this.modRuntimeState = new Map(); // id -> { status, diagnostics, instance }
            this._currentModId = null;
            this._toastTimer = null;
            this._presyncSpeedometerModSetting();
            this._setupKeybindListener();
            this._setupSettingsObserver();
        }

        _syncSpeedometerDecimalPlaces(rawVal) {
            const parsed = parseInt(String(rawVal ?? "3"), 10);
            if (!Number.isFinite(parsed)) return false;
            const clamped = Math.max(0, Math.min(6, parsed));
            const valStr = String(clamped);
            try {
                const key = "polytrack_v5_prod_settings";
                const raw = localStorage.getItem(key);
                let arr = [];
                if (raw) {
                    const parsedArr = JSON.parse(raw);
                    if (Array.isArray(parsedArr)) arr = parsedArr;
                }
                const idx = arr.findIndex((item) => Array.isArray(item) && item[0] === "SpeedometerDecimalPlaces");
                if (idx >= 0) arr[idx][1] = valStr;
                else arr.push(["SpeedometerDecimalPlaces", valStr]);
                localStorage.setItem(key, JSON.stringify(arr));
                return true;
            } catch {
                return false;
            }
        }

        _presyncSpeedometerModSetting() {
            if (this.safeMode) return;
            const registry = this.getModsRegistry();
            const hasSpeedoMod = registry.some((m) => {
                if (!m || !m.enabled) return false;
                const src = String(m.adaptedCode || m.code || "");
                return (
                    /speedDecimalPlaces/i.test(src) ||
                    (/\b(?:We|Speedometer)\.prototype\b/i.test(src) && /Math\.trunc|toFixed/i.test(src))
                );
            });
            if (!hasSpeedoMod) return;
            const val = this.settingValues.speedDecimalPlaces ?? "3";
            if (!("speedDecimalPlaces" in this.settingValues)) {
                this.settingValues.speedDecimalPlaces = String(val);
                saveJson(MOD_SETTINGS_KEY, this.settingValues);
            }
            this._syncSpeedometerDecimalPlaces(val);
        }

        // --- Registry & PolyModLoader management API ---
        getModsRegistry() {
            const list = loadJson(MODS_STORAGE_KEY, []);
            return Array.isArray(list) ? list : [];
        }

        saveModsRegistry(list) {
            saveJson(MODS_STORAGE_KEY, Array.isArray(list) ? list : []);
            window.dispatchEvent(new CustomEvent("nt-mods-changed"));
        }

        _adaptedKeysForMod(mod) {
            const keys = [];
            if (!mod || typeof mod !== "object") return keys;
            if (mod.id) keys.push(`id:${String(mod.id).trim().toLowerCase()}`);
            if (mod.sourceUrl) keys.push(`url:${String(mod.sourceUrl).trim().replace(/\/+$/, "").toLowerCase()}`);
            if (mod.entryUrl) keys.push(`entry:${String(mod.entryUrl).trim().toLowerCase()}`);
            return keys;
        }

        getSavedAdaptedRecord(mod) {
            if (!mod || typeof mod !== "object") return null;
            if (mod.adapted && typeof mod.adaptedCode === "string" && mod.adaptedCode.trim()) {
                return {
                    adapted: true,
                    adaptedCode: mod.adaptedCode,
                    adaptedFor: mod.adaptedFor || this.polyVersion,
                };
            }
            const store = loadJson("nt_adapted_mods_v1", {});
            if (store && typeof store === "object") {
                for (const key of this._adaptedKeysForMod(mod)) {
                    const rec = store[key];
                    if (rec && rec.adapted && typeof rec.adaptedCode === "string" && rec.adaptedCode.trim()) {
                        return rec;
                    }
                }
            }
            if (mod.adapted && typeof mod.code === "string" && mod.code.trim()) {
                return {
                    adapted: true,
                    adaptedCode: mod.code,
                    adaptedFor: mod.adaptedFor || this.polyVersion,
                };
            }
            return null;
        }

        saveAdaptedMod(mod, adaptedCode) {
            const cleanCode = String(adaptedCode || "").trim();
            if (!mod || !cleanCode) return false;
            const targetVer = this.polyVersion || "0.6.1";
            const store = loadJson("nt_adapted_mods_v1", {});
            const record = {
                id: mod.id,
                adapted: true,
                adaptedFor: targetVer,
                adaptedCode: cleanCode,
                savedAt: Date.now(),
            };
            for (const key of this._adaptedKeysForMod(mod)) {
                store[key] = record;
            }
            saveJson("nt_adapted_mods_v1", store);

            const list = this.getModsRegistry();
            const idx = list.findIndex((m) => m.id === mod.id);
            if (idx >= 0) {
                list[idx] = {
                    ...list[idx],
                    code: cleanCode,
                    adaptedCode: cleanCode,
                    adapted: true,
                    adaptedFor: targetVer,
                    versionMismatch: false,
                    targetPolyVersion: targetVer,
                    clearedWarnings: true,
                    adaptedAt: record.savedAt,
                };
                this.saveModsRegistry(list);
            }
            this.clearModRuntime(mod.id);
            return true;
        }

        removeAdaptedMod(mod) {
            if (!mod) return;
            const store = loadJson("nt_adapted_mods_v1", {});
            if (!store || typeof store !== "object") return;
            for (const key of this._adaptedKeysForMod(mod)) {
                delete store[key];
            }
            saveJson("nt_adapted_mods_v1", store);
        }

        clearAllAdaptedMods() {
            try {
                localStorage.removeItem("nt_adapted_mods_v1");
            } catch {}
        }

        saveModsToLocalStorage() {
            this.saveModsRegistry(this.getModsRegistry());
        }

        getAllMods() {
            return this.getModsRegistry().map((m) => this.getModRuntime(m.id).instance || m);
        }

        getMod(id) {
            const state = this.modRuntimeState.get(id);
            if (state?.instance) return state.instance;
            return this.getModsRegistry().find((m) => m.id === id) || null;
        }

        setModLoaded(modOrId, state) {
            const id = typeof modOrId === "string" ? modOrId : modOrId?.id || modOrId?.modID;
            if (!id) return false;
            const list = this.getModsRegistry();
            const idx = list.findIndex((m) => m.id === id);
            if (idx < 0) return false;
            list[idx].enabled = Boolean(state);
            this.saveModsRegistry(list);
            return true;
        }

        removeMod(modOrId) {
            const id = typeof modOrId === "string" ? modOrId : modOrId?.id || modOrId?.modID;
            if (!id) return false;
            const existing = this.getModsRegistry().find((m) => m.id === id);
            if (existing) this.removeAdaptedMod(existing);
            const list = this.getModsRegistry().filter((m) => m.id !== id);
            this.saveModsRegistry(list);
            return true;
        }

        reorderMod(modOrId, delta) {
            const id = typeof modOrId === "string" ? modOrId : modOrId?.id || modOrId?.modID;
            if (!id || !delta) return false;
            const list = this.getModsRegistry();
            const idx = list.findIndex((m) => m.id === id);
            const target = idx + delta;
            if (idx < 0 || target < 0 || target >= list.length) return false;
            [list[idx], list[target]] = [list[target], list[idx]];
            this.saveModsRegistry(list);
            return true;
        }

        isVanillaCompatible() {
            for (const mod of this.getModsRegistry()) {
                if (!mod.enabled) continue;
                const inst = this.getModRuntime(mod.id).instance;
                if (inst && inst.touchGameplay) return false;
            }
            return true;
        }

        addCustomClickableButtons(callback) {
            if (typeof callback === "function") {
                this.customClickableButtons.push(callback);
            }
        }

        getModRuntime(modId) {
            return (
                this.modRuntimeState.get(modId) || {
                    status: "disabled",
                    diagnostics: [],
                    instance: null,
                    mixins: { registered: 0, matched: 0, missed: 0, entries: [] },
                }
            );
        }

        clearModRuntime(modId) {
            this.modRuntimeState.set(modId, {
                status: "ready",
                diagnostics: [],
                instance: null,
                mixins: { registered: 0, matched: 0, missed: 0, entries: [] },
            });
            window.dispatchEvent(new CustomEvent("nt-mods-changed"));
        }

        _ensureRuntimeState(modId) {
            const id = modId || this._currentModId || "__global__";
            let state = this.modRuntimeState.get(id);
            if (!state) {
                state = {
                    status: "ready",
                    diagnostics: [],
                    instance: null,
                    mixins: { registered: 0, matched: 0, missed: 0, entries: [] },
                };
                this.modRuntimeState.set(id, state);
            } else if (!state.mixins) {
                state.mixins = { registered: 0, matched: 0, missed: 0, entries: [] };
            }
            return state;
        }

        _recordMixin(modId, methodName, target, mixinName, matched, detail = "") {
            const state = this._ensureRuntimeState(modId);
            state.mixins.registered += 1;
            if (matched) {
                state.mixins.matched += 1;
            } else {
                state.mixins.missed += 1;
            }
            state.mixins.entries.push({
                method: methodName,
                target: String(target || ""),
                type: String(mixinName || ""),
                matched: Boolean(matched),
                detail: String(detail || ""),
            });
        }

        _recordDiag(modId, level, message) {
            const state = this._ensureRuntimeState(modId);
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
        registerSettingCategory(name) {
            const label = String(name || "").trim();
            if (!label) return;
            this._currentSettingCategory = label;
            if (!this.settingCategories) this.settingCategories = [];
            if (!this.settingCategories.includes(label)) {
                this.settingCategories.push(label);
            }
        }

        registerSetting(label, settingId, type = SettingType.BOOL, defaultVal = false, extra = {}) {
            if (!settingId) return;
            if (!(settingId in this.settingValues)) {
                this.settingValues[settingId] = defaultVal;
                saveJson(MOD_SETTINGS_KEY, this.settingValues);
            }
            const existingIdx = this.registeredSettings.findIndex((s) => s.id === settingId);
            const isOptionsArray = Array.isArray(extra);
            const optionsList = isOptionsArray
                ? extra
                : Array.isArray(extra?.options)
                  ? extra.options
                  : null;
            const entry = {
                id: settingId,
                label: label || settingId,
                category: this._currentSettingCategory || "",
                type,
                defaultVal,
                min: !isOptionsArray && extra?.min != null ? extra.min : 0,
                max: !isOptionsArray && extra?.max != null ? extra.max : 100,
                step: !isOptionsArray && extra?.step != null ? extra.step : 1,
                options: optionsList,
                modId: this._currentModId,
            };
            if (existingIdx >= 0) this.registeredSettings[existingIdx] = entry;
            else this.registeredSettings.push(entry);
            if (settingId === "speedDecimalPlaces") {
                this._syncSpeedometerDecimalPlaces(this.getSetting("speedDecimalPlaces") ?? defaultVal ?? "3");
            }
            this._renderModSettingsSection();
        }

        getSetting(settingId) {
            if (settingId in this.settingValues) {
                return this.settingValues[settingId];
            }
            const reg = this.registeredSettings.find((s) => s.id === settingId);
            if (reg) return reg.defaultVal;
            if (settingId === "speedDecimalPlaces") return "3";
            return undefined;
        }

        setSetting(settingId, value) {
            this.settingValues[settingId] = value;
            saveJson(MOD_SETTINGS_KEY, this.settingValues);
            if (settingId === "speedDecimalPlaces") {
                this._syncSpeedometerDecimalPlaces(value);
            }
            window.dispatchEvent(
                new CustomEvent("nt-mod-setting-changed", { detail: { id: settingId, value } })
            );
        }

        _applyReplaceBetween(source, tokenStart, tokenEnd, replacement) {
            if (typeof source !== "string" || typeof tokenStart !== "string" || !tokenStart) {
                return { matched: false, code: source };
            }
            const rep = typeof replacement === "string" ? replacement : "";
            const startIdx = source.indexOf(tokenStart);
            if (startIdx < 0) return { matched: false, code: source };

            // Edge case: when tokenStart === tokenEnd (e.g. "Math.trunc(t)"), replace that single occurrence cleanly.
            if (tokenEnd == null || tokenEnd === "" || tokenStart === tokenEnd) {
                return {
                    matched: true,
                    code: source.slice(0, startIdx) + rep + source.slice(startIdx + tokenStart.length),
                };
            }

            const endStr = String(tokenEnd);
            const endIdx = source.indexOf(endStr, startIdx + tokenStart.length);
            if (endIdx < 0) return { matched: false, code: source };
            return {
                matched: true,
                code: source.slice(0, startIdx) + rep + source.slice(endIdx + endStr.length),
            };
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

        // --- PolyTrack Lookup Helpers ---
        getFromPolyTrack(path) {
            return this.getFromPolyTrackGlobal(path);
        }

        getFromPolyTrackGlobal(path) {
            if (typeof path !== "string" || !path.trim()) return undefined;
            const parts = path.trim().split(".").filter(Boolean);
            for (const root of [window, window.__ntRecordSyncDeps, window.__ntPerfDeps]) {
                if (!root || typeof root !== "object") continue;
                let cur = root;
                let ok = true;
                for (const part of parts) {
                    if (cur != null && part in cur) {
                        cur = cur[part];
                    } else {
                        ok = false;
                        break;
                    }
                }
                if (ok && cur !== undefined) return cur;
            }
            return undefined;
        }

        // --- Safe JS Mixin API (supports all standard PolyModLoader signatures) ---
        registerGlobalMixin(mixinArg, ...rest) {
            return this._handlePmlMixinCall("registerGlobalMixin", "global", mixinArg, rest);
        }

        registerClassMixin(scopeOrPath, pathOrType, mixinArgOrAccessors, func, extra) {
            if (
                typeof scopeOrPath === "string" &&
                (typeof pathOrType === "number" || typeof pathOrType === "string") &&
                typeof func === "function"
            ) {
                return this._applySafeMixin(scopeOrPath, pathOrType, mixinArgOrAccessors, func, extra);
            }
            const target = [scopeOrPath, pathOrType].filter((v) => typeof v === "string" && v.trim()).join(".");
            return this._handlePmlMixinCall("registerClassMixin", target || "class", mixinArgOrAccessors || pathOrType, []);
        }

        registerFuncMixin(path, mixinArgOrType, accessors, func, extra) {
            if (typeof func === "function") {
                return this._applySafeMixin(path, mixinArgOrType, accessors, func, extra);
            }
            return this._handlePmlMixinCall("registerFuncMixin", String(path || "func"), mixinArgOrType, []);
        }

        registerClassWideMixin(path, mixinArg, ...rest) {
            return this._handlePmlMixinCall("registerClassWideMixin", String(path || "classWide"), mixinArg, rest);
        }

        registerChunkMixin(bundleName, mixinArg, ...rest) {
            return this._handlePmlMixinCall("registerChunkMixin", String(bundleName || "chunk"), mixinArg, rest);
        }

        applyChunkMixin(url) {
            this._recordDiag(
                this._currentModId,
                "warning",
                `Warning: target not matched (applyChunkMixin on "${String(url || "")}")`
            );
            return url;
        }

        registerErrorMixin(mixinArg, ...rest) {
            return this._handlePmlMixinCall("registerErrorMixin", "error_screen", mixinArg, rest);
        }

        registerPhysicsMixin() {
            this._recordDiag(
                this._currentModId,
                "blocked",
                "Blocked: registerPhysicsMixin (WASM physics patching) is disabled in NovaTrack."
            );
            return false;
        }

        registerPhysicsLibMixin() {
            this._recordDiag(
                this._currentModId,
                "blocked",
                "Blocked: registerPhysicsLibMixin (WASM physics patching) is disabled in NovaTrack."
            );
            return false;
        }

        registerSimWorkerMixin() {
            this._recordDiag(
                this._currentModId,
                "blocked",
                "Blocked: registerSimWorkerMixin (simulation worker physics patching) is disabled in NovaTrack."
            );
            return false;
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
                "Blocked: Raw WASM byte-offset patching (PATCH_I32 / PATCH_F32) is disabled in NovaTrack."
            );
            return false;
        }

        _handlePmlMixinCall(methodName, targetLabel, mixinArg, rest) {
            const combined = `${targetLabel} ${typeof mixinArg === "string" ? mixinArg : ""}`;
            if (/physics|wasm|simworker|PATCH_I32|PATCH_F32/i.test(combined)) {
                this._recordDiag(
                    this._currentModId,
                    "blocked",
                    `Blocked: Physics/WASM target in ${methodName} ("${targetLabel}") cannot be patched in NovaTrack.`
                );
                return false;
            }
            if (mixinArg && typeof mixinArg === "object") {
                const mType = mixinArg.type ?? mixinArg.mixinType ?? MixinType.INSERT;
                const mFn = mixinArg.func ?? mixinArg.func2 ?? mixinArg.handler;
                const mTarget = mixinArg.target || mixinArg.path || targetLabel;
                if (typeof mFn === "function" && resolveTargetPath(String(mTarget))) {
                    return this._applySafeMixin(String(mTarget), mType, mixinArg.accessors, mFn, mixinArg);
                }
            }
            if (typeof mixinArg === "function" && rest && rest.length === 0 && resolveTargetPath(targetLabel)) {
                return this._applySafeMixin(targetLabel, MixinType.TAIL, [], mixinArg, null);
            }
            if (/\bWe\.prototype(?:\.update)?\b/i.test(targetLabel) || /\bSpeedometer\.prototype(?:\.update)?\b/i.test(targetLabel)) {
                const decimals = this.getSetting("speedDecimalPlaces") ?? "3";
                this._syncSpeedometerDecimalPlaces(decimals);
                console.log(
                    `[NovaTrack Mods] Bridged "${targetLabel}" to NovaTrack 0.6.1 native Speedometer.prototype.update (SpeedometerDecimalPlaces=${decimals}).`
                );
                this._recordMixin(
                    this._currentModId,
                    methodName,
                    targetLabel,
                    "0.6.1-BRIDGE",
                    true,
                    `bridged to native Speedometer.prototype.update (SpeedometerDecimalPlaces=${decimals})`
                );
                return true;
            }
            this._recordMixin(this._currentModId, methodName, targetLabel, "PML", false, "target not found on window");
            this._recordDiag(
                this._currentModId,
                "warning",
                `Warning: target not matched (${methodName} on "${targetLabel}") — try AI Adapt.`
            );
            return false;
        }

        _applySafeMixin(path, rawMixinType, _accessors, func, extra) {
            const pathStr = String(path || "");
            if (/physics|wasm|simworker|PATCH_I32|PATCH_F32/i.test(pathStr)) {
                this._recordMixin(this._currentModId, "mixin", pathStr, "BLOCKED", false, "WASM/physics target");
                this._recordDiag(
                    this._currentModId,
                    "blocked",
                    `Blocked: Physics/WASM target "${pathStr}" cannot be patched in NovaTrack.`
                );
                return false;
            }

            const mixinType = normalizeMixinType(rawMixinType);
            const mixinName = MIXIN_NAMES[mixinType] || String(rawMixinType);

            const resolved = resolveTargetPath(pathStr);
            if (!resolved) {
                if (/\bWe\.prototype(?:\.update)?\b/i.test(pathStr) || /\bSpeedometer\.prototype(?:\.update)?\b/i.test(pathStr)) {
                    console.warn(
                        `[NovaTrack Mods] Speedometer mixin target "${pathStr}" (${mixinName}) missed: ` +
                        `NovaTrack 0.6.1 uses module-scoped "Speedometer.prototype.update" instead of 0.6.2's "We.prototype.update".`
                    );
                }
                this._recordMixin(this._currentModId, "mixin", pathStr, mixinName, false, "not found on window (closed bundle)");
                this._recordDiag(
                    this._currentModId,
                    "warning",
                    `Warning: target not matched ("${pathStr}" via ${mixinName})`
                );
                return false;
            }

            if (mixinType === MixinType.REPLACEBETWEEN && extra && typeof extra === "object") {
                const tokenStart = extra.tokenStart ?? extra.start ?? _accessors;
                const tokenEnd = extra.tokenEnd ?? extra.end ?? tokenStart;
                const replacement = typeof func === "string" ? func : extra.replacement ?? "";
                const origSrc = Function.prototype.toString.call(resolved.original);
                const patched = this._applyReplaceBetween(origSrc, tokenStart, tokenEnd, replacement);
                if (patched.matched) {
                    try {
                        const rebuilt = new Function(`return (${patched.code});`)();
                        if (typeof rebuilt === "function") {
                            resolved.parent[resolved.key] = rebuilt;
                            this._recordMixin(this._currentModId, "mixin", pathStr, "REPLACEBETWEEN", true, "patched");
                            return true;
                        }
                    } catch {}
                }
            }

            if (typeof func !== "function") {
                this._recordMixin(this._currentModId, "mixin", pathStr, mixinName, false, "handler is not a function");
                this._recordDiag(
                    this._currentModId,
                    "warning",
                    `Warning: non-function mixin handler for "${pathStr}" (${mixinName})`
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
                this._recordMixin(modId, "mixin", pathStr, "HEAD", true, "hooked");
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
                this._recordMixin(modId, "mixin", pathStr, "TAIL", true, "hooked");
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
                this._recordMixin(modId, "mixin", pathStr, "OVERRIDE", true, "hooked");
                return true;
            }

            // Source-token rewrite mixins (INSERT, CLASSREMOVE, REPLACEBETWEEN, REMOVEBETWEEN, CLASSREPLACE, CLASSINSERT)
            this._recordMixin(modId, "mixin", pathStr, mixinName, false, "source-token rewrite unsupported on compiled bundle");
            this._recordDiag(
                modId,
                "warning",
                `Warning: target not matched — source-token mixin "${mixinName}" on "${pathStr}" needs adaptation (try AI Adapt).`
            );
            return false;
        }

        // --- Static Check & Safe Instantiation ---
        scanSourceForWasmPatches(code) {
            if (typeof code !== "string") return null;
            for (const re of WASM_BLOCK_PATTERNS) {
                if (re.test(code)) {
                    return `Blocked: WASM physics patch detected (${re.source}).`;
                }
            }
            return null;
        }

        async _instantiateMod(mod, adaptedRecord = null) {
            const savedAdapted = adaptedRecord || this.getSavedAdaptedRecord(mod);
            const useAdapted = Boolean(savedAdapted && savedAdapted.adaptedCode);

            if (useAdapted) {
                console.log(`[NovaTrack Mods] Loading ${mod.name} from ADAPTED code (adaptedFor: ${savedAdapted.adaptedFor || this.polyVersion})`);
            } else if (mod.entryUrl) {
                console.log(`[NovaTrack Mods] Loading ${mod.name} from REMOTE code (${mod.entryUrl})`);
                try {
                    const modImport = await import(/* webpackIgnore: true */ mod.entryUrl);
                    const exported = modImport?.polyMod || modImport?.default || null;
                    if (typeof exported === "function") return new exported();
                    if (exported && typeof exported === "object") return exported;
                } catch {
                    // Fall back to executing the stored source code below
                }
            } else {
                console.log(`[NovaTrack Mods] Loading ${mod.name} from LOCAL code`);
            }

            // Execute saved adaptedCode (when adapted) or fallback stored source code
            const rawCode = String(useAdapted ? savedAdapted.adaptedCode : mod.code || "");
            const namedExportMatch = rawCode.match(/\bexport\s*\{\s*([^}]+)\}/);
            let exportedVarName = null;
            if (namedExportMatch) {
                const parts = namedExportMatch[1].split(",").map((s) => s.trim()).filter(Boolean);
                for (const part of parts) {
                    const aliasMatch = part.match(/^([A-Za-z_$][\w$]*)\s+as\s+(polyMod|default)$/);
                    if (aliasMatch) {
                        exportedVarName = aliasMatch[1];
                        break;
                    }
                    if (part === "polyMod") {
                        exportedVarName = "polyMod";
                        break;
                    }
                }
            }
            const hasPolyModExport =
                Boolean(exportedVarName) ||
                /\bexport\s+(?:const|let|var)\s+polyMod\b/.test(rawCode) ||
                /\b(?:const|let|var)\s+polyMod\b/.test(rawCode);
            let transformed = rawCode
                .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?/gm, "")
                .replace(/^\s*import\s+["'][^"']+["'];?/gm, "")
                .replace(/\bexport\s*\{[^}]*\}\s*;?/g, "")
                .replace(/\bexport\s+default\s+/g, "return ")
                // Rewrite all `export let/const/var polyMod` and bare `let/const polyMod` to `var polyMod`
                // so duplicate declarations in strict mode never throw "Cannot declare a let variable twice: 'polyMod'".
                .replace(/\b(?:export\s+)?(?:const|let|var)\s+polyMod\b/g, "var polyMod")
                .replace(/\bexport\s+(class|function|const|let|var)\s+/g, "$1 ");

            if (hasPolyModExport) {
                const targetVar = exportedVarName || "polyMod";
                transformed += `\nreturn typeof ${targetVar} !== 'undefined' ? ${targetVar} : null;`;
            }

            const loader = this;
            const modId = mod.id;
            const modLabel = mod.name || mod.id || "Custom Mod";
            const loggedRuntimeErrors = new Set();

            const reportGuardedError = (sourceLabel, err) => {
                const msg = err?.message || String(err);
                const key = `${sourceLabel}:${msg}`;
                if (loggedRuntimeErrors.has(key)) return;
                loggedRuntimeErrors.add(key);
                console.warn(`[NovaTrack Mods] Guarded runtime error in "${modLabel}" (${sourceLabel}): ${msg}`);
                loader._recordDiag(modId, "warning", `Guarded runtime error (${sourceLabel}): ${msg}`);
            };

            const guardCallback = (fn, sourceLabel) => {
                if (typeof fn !== "function") return fn;
                return function (...args) {
                    try {
                        return fn.apply(this, args);
                    } catch (err) {
                        reportGuardedError(sourceLabel, err);
                        return undefined;
                    }
                };
            };

            const NativeMO = typeof MutationObserver === "function" ? MutationObserver : null;
            const SafeMutationObserver = NativeMO
                ? class SafeMutationObserver extends NativeMO {
                      constructor(cb) {
                          super(guardCallback(cb, "MutationObserver"));
                      }
                      observe(target, options) {
                          if (typeof Node !== "undefined" && target instanceof Node) {
                              return super.observe(target, options);
                          }
                          // Guard against null/unmounted HUD targets during mod init: defer cleanly to #ui or document.body
                          const attachFallback = () => {
                              const fallback =
                                  (typeof document !== "undefined" &&
                                      (document.getElementById("ui") || document.body || document.documentElement)) ||
                                  null;
                              if (fallback && typeof Node !== "undefined" && fallback instanceof Node) {
                                  try {
                                      super.observe(fallback, options || { childList: true, subtree: true });
                                  } catch {}
                              }
                          };
                          if (typeof document !== "undefined" && document.readyState === "loading") {
                              document.addEventListener("DOMContentLoaded", attachFallback, { once: true });
                          } else {
                              attachFallback();
                          }
                      }
                  }
                : undefined;

            const safeRAF =
                typeof requestAnimationFrame === "function"
                    ? (cb) => requestAnimationFrame(guardCallback(cb, "requestAnimationFrame"))
                    : undefined;
            const safeSetInterval =
                typeof setInterval === "function"
                    ? (cb, ms, ...args) =>
                          setInterval(typeof cb === "function" ? guardCallback(cb, "setInterval") : cb, ms, ...args)
                    : undefined;
            const safeSetTimeout =
                typeof setTimeout === "function"
                    ? (cb, ms, ...args) =>
                          setTimeout(typeof cb === "function" ? guardCallback(cb, "setTimeout") : cb, ms, ...args)
                    : undefined;

            const factory = new Function(
                "PolyMod",
                "MixinType",
                "SettingType",
                "polyModLoader",
                "MutationObserver",
                "requestAnimationFrame",
                "setInterval",
                "setTimeout",
                `"use strict";\nreturn (function () {\n${transformed}\n})();`
            );
            const result = factory(
                PolyMod,
                MixinType,
                SettingType,
                this,
                SafeMutationObserver,
                safeRAF,
                safeSetInterval,
                safeSetTimeout
            );
            if (typeof result === "function") return new result();
            if (result && typeof result === "object") return result;
            return null;
        }

        async loadEnabledMods() {
            const registry = this.getModsRegistry();
            if (this.safeMode) {
                for (const mod of registry) {
                    this.modRuntimeState.set(mod.id, {
                        status: "disabled",
                        diagnostics: [{ level: "warning", message: "Skipped (Safe Mode active)" }],
                        instance: null,
                        mixins: { registered: 0, matched: 0, missed: 0, entries: [] },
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
                        mixins: { registered: 0, matched: 0, missed: 0, entries: [] },
                    });
                    continue;
                }

                this.modRuntimeState.set(mod.id, {
                    status: "ready",
                    diagnostics: [],
                    instance: null,
                    mixins: { registered: 0, matched: 0, missed: 0, entries: [] },
                });

                const adaptedRecord = this.getSavedAdaptedRecord(mod);
                const isAdaptedForCurrent =
                    Boolean(adaptedRecord) || Boolean(mod.adapted) || mod.adaptedFor === this.polyVersion;

                if (mod.versionMismatch && !isAdaptedForCurrent) {
                    this._recordDiag(
                        mod.id,
                        "warning",
                        `Version mismatch: built for PolyTrack ${mod.targetPolyVersion || "other"} (NovaTrack is ${this.polyVersion}).`
                    );
                }

                const effectiveCode = adaptedRecord ? adaptedRecord.adaptedCode : mod.code;
                const wasmBlockMsg = this.scanSourceForWasmPatches(effectiveCode);
                if (wasmBlockMsg) {
                    this._recordDiag(mod.id, "blocked", wasmBlockMsg);
                    continue;
                }

                this._currentModId = mod.id;
                try {
                    const inst = await this._instantiateMod(mod, adaptedRecord);
                    if (inst) {
                        if (mod.iconSrc && !inst.iconSrc) safeSetProp(inst, "iconSrc", mod.iconSrc);
                        if (mod.sourceUrl) {
                            if (!inst.modBaseUrl) safeSetProp(inst, "modBaseUrl", mod.sourceUrl);
                            if (!inst.baseUrl) safeSetProp(inst, "baseUrl", mod.sourceUrl);
                        }
                        const state = this.modRuntimeState.get(mod.id);
                        state.instance = inst;

                        if (typeof inst.preInit === "function") {
                            await inst.preInit(this);
                        }
                        if (typeof inst.init === "function") {
                            await inst.init(this);
                        }
                        if (typeof inst.setLoaded === "function") {
                            try {
                                inst.setLoaded(true);
                            } catch {}
                        }
                        safeSetProp(inst, "initialized", true);
                        safeSetProp(inst, "loaded", true);
                        safeSetProp(inst, "isLoaded", true);
                        loadedInstances.push({ mod, inst });
                    }
                } catch (err) {
                    this._recordDiag(mod.id, "error", `Init error: ${err?.message || String(err)}`);
                    try {
                        const inst = this.getModRuntime(mod.id).instance;
                        if (inst && typeof inst.errorInit === "function") inst.errorInit(err);
                    } catch {}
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
                        await inst.postInit();
                    }
                } catch (err) {
                    this._recordDiag(mod.id, "error", `postInit error: ${err?.message || String(err)}`);
                    try {
                        if (typeof inst.errorInit === "function") inst.errorInit(err);
                    } catch {}
                } finally {
                    this._currentModId = null;
                }
            }

            // Log clear console diagnostics for loaded/adapted mods and mixin targets
            if (registry.some((m) => m.enabled)) {
                try {
                    const logGroup = console.groupCollapsed || console.log;
                    logGroup.call(
                        console,
                        `[NovaTrack Mods] Loaded ${loadedInstances.length}/${registry.filter((m) => m.enabled).length} enabled mod(s) on PolyTrack ${this.polyVersion}`
                    );
                    for (const mod of registry) {
                        if (!mod.enabled) continue;
                        const rt = this.getModRuntime(mod.id);
                        const mx = rt.mixins || { registered: 0, matched: 0, missed: 0, entries: [] };
                        const tag = mod.adapted ? "[AI Adapted]" : "[Original]";
                        console.log(
                            `  • ${mod.name} v${mod.version} ${tag} — status: ${rt.status} | mixins: ${mx.matched} matched, ${mx.missed} missed (${mx.registered} total)`
                        );
                        for (const entry of mx.entries) {
                            const icon = entry.matched ? "MATCHED" : "MISSED";
                            console.log(
                                `      [${icon}] ${entry.method}(${entry.target}) [${entry.type}]${entry.detail ? " — " + entry.detail : ""}`
                            );
                        }
                        for (const d of rt.diagnostics || []) {
                            console.log(`      [${d.level.toUpperCase()}] ${d.message}`);
                        }
                    }
                    if (console.groupEnd) console.groupEnd();
                } catch {}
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
                if (!target || (typeof Node !== "undefined" && !(target instanceof Node))) return;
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
                } else if (s.type === SettingType.CUSTOM && Array.isArray(s.options) && s.options.length > 0) {
                    const wrap = document.createElement("div");
                    wrap.className = "button-wrapper nt-perf-btn-wrapper";
                    const cur = this.getSetting(s.id) ?? s.defaultVal;
                    const btns = [];
                    for (const opt of s.options) {
                        const optVal = opt && typeof opt === "object" ? opt.value : opt;
                        const optLabel = opt && typeof opt === "object" ? opt.title ?? opt.label ?? String(optVal) : String(opt);
                        const btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = "button nt-perf-btn" + (String(cur) === String(optVal) ? " selected" : "");
                        btn.textContent = optLabel;
                        btn.addEventListener("click", (e) => {
                            e.stopPropagation();
                            this.setSetting(s.id, optVal);
                            btns.forEach((b) => b.classList.remove("selected"));
                            btn.classList.add("selected");
                        });
                        btns.push(btn);
                        wrap.appendChild(btn);
                    }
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
    window.ActivePolyModLoader = loader;
    globalThis.PolyMod = PolyMod;
    globalThis.MixinType = MixinType;
    globalThis.SettingType = SettingType;
    globalThis.polyModLoader = loader;
    globalThis.ActivePolyModLoader = loader;

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => loader.loadEnabledMods());
    } else {
        loader.loadEnabledMods();
    }
})();
