

/**
 * ============================================================
 * ALON HISTORYVERSE 24
 * BOOK TREE AUTH BRIDGE
 * File: book-tree-auth.js
 * Creator: Baba Thecno Guru
 * Version: 1.0.0
 *
 * Uses the existing root firebase.js.
 * Independent from Marketplace login.js.
 * ============================================================
 */

(function () {
    "use strict";

    if (window.ALON_BOOK_TREE_AUTH) {
        console.warn("Book Tree Auth is already loaded.");
        return;
    }

    const API_BASE =
        "https://alon-historyverse-24-book-tree-api.bthecnoguru.workers.dev";

    const STYLE_ID = "alon-book-tree-auth-style";
    const PANEL_ID = "alon-book-tree-auth-panel";

    let firebase = null;
    let currentUser = null;
    let initialized = false;
    let initPromise = null;

    function getFirebase() {
        return window.ALON_FIREBASE || null;
    }

    function getElement(id) {
        return document.getElementById(id);
    }

    function escapeHTML(value) {
        return String(value == null ? "" : value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }

    function addStyles() {
        if (getElement(STYLE_ID)) return;

        const style = document.createElement("style");
        style.id = STYLE_ID;

        style.textContent = `
            #${PANEL_ID} {
                background: #05080f;
                color: #f0d27a;
                border: 1px solid #d7b35a;
                border-radius: 12px;
                padding: 16px;
                margin: 16px 0;
                font-family: Arial, sans-serif;
            }

            #${PANEL_ID} * {
                box-sizing: border-box;
            }

            #${PANEL_ID} .bt-auth-title {
                font-size: 19px;
                font-weight: 700;
                margin-bottom: 12px;
            }

            #${PANEL_ID} .bt-auth-input {
                width: 100%;
                display: block;
                padding: 12px;
                margin: 9px 0;
                border-radius: 7px;
                border: 1px solid #777;
                background: #fff;
                color: #111;
                font-size: 15px;
            }

            #${PANEL_ID} .bt-auth-button {
                border: 0;
                border-radius: 7px;
                padding: 11px 16px;
                margin: 7px 5px 5px 0;
                background: #d7b35a;
                color: #05080f;
                font-weight: 700;
                cursor: pointer;
            }

            #${PANEL_ID} .bt-auth-button:disabled {
                opacity: .6;
                cursor: not-allowed;
            }

            #${PANEL_ID} .bt-auth-status {
                margin-top: 10px;
                font-size: 14px;
                line-height: 1.5;
                overflow-wrap: anywhere;
            }

            #${PANEL_ID} .bt-auth-user {
                color: #fff;
                margin: 8px 0;
                overflow-wrap: anywhere;
            }
        `;

        document.head.appendChild(style);
    }

    function getPanel() {
        let panel = getElement(PANEL_ID);

        if (panel) return panel;

        addStyles();

        panel = document.createElement("section");
        panel.id = PANEL_ID;

        panel.innerHTML = `
            <div class="bt-auth-title">
                📚 Book Manager Login
            </div>

            <div id="btAuthForm">
                <input
                    id="btAuthEmail"
                    class="bt-auth-input"
                    type="email"
                    autocomplete="username"
                    placeholder="Registered Email"
                    required
                >

                <input
                    id="btAuthPassword"
                    class="bt-auth-input"
                    type="password"
                    autocomplete="current-password"
                    placeholder="Password"
                    required
                >

                <button
                    type="button"
                    id="btAuthLogin"
                    class="bt-auth-button"
                >
                    Login
                </button>
            </div>

            <div id="btAuthAccount" hidden>
                <div id="btAuthUser" class="bt-auth-user"></div>

                <button
                    type="button"
                    id="btAuthLogout"
                    class="bt-auth-button"
                >
                    Logout
                </button>
            </div>

            <div
                id="btAuthStatus"
                class="bt-auth-status"
                role="status"
                aria-live="polite"
            >
                Checking Firebase connection...
            </div>
        `;

        const heading = document.querySelector("h1");

        if (heading && heading.parentNode) {
            heading.parentNode.insertBefore(panel, heading);
        } else {
            document.body.insertBefore(
                panel,
                document.body.firstChild
            );
        }

        panel.querySelector("#btAuthLogin")
            .addEventListener("click", handleLogin);

        panel.querySelector("#btAuthLogout")
            .addEventListener("click", handleLogout);

        return panel;
    }

    function setStatus(message, isError) {
        const status = getElement("btAuthStatus");
        if (!status) return;

        status.textContent = message;
        status.style.color = isError ? "#ff8b8b" : "#f0d27a";
    }

    function renderAuthState(user) {
        currentUser = user || null;

        const form = getElement("btAuthForm");
        const account = getElement("btAuthAccount");
        const userLabel = getElement("btAuthUser");

        if (!form || !account) return;

        if (currentUser) {
            form.hidden = true;
            account.hidden = false;

            userLabel.textContent =
                "Logged in: " +
                (currentUser.email || currentUser.uid);

            setStatus(
                "Firebase Login successful. Book Tree authentication is ready.",
                false
            );
        } else {
            form.hidden = false;
            account.hidden = true;

            setStatus(
                initialized
                    ? "Please login to use Book Manager."
                    : "Waiting for Firebase...",
                false
            );
        }

        window.dispatchEvent(
            new CustomEvent("alon:book-tree-auth-change", {
                detail: {
                    authenticated: Boolean(currentUser),
                    user: currentUser
                }
            })
        );
    }

    async function handleLogin() {
        if (!firebase || !firebase.isReady()) {
            setStatus("Firebase is not ready. Please wait.", true);
            return;
        }

        const email = getElement("btAuthEmail").value.trim();
        const password = getElement("btAuthPassword").value;
        const button = getElement("btAuthLogin");

        if (!email || !password) {
            setStatus("Please enter email and password.", true);
            return;
        }

        button.disabled = true;
        setStatus("Logging in...", false);

        try {
            await firebase.signInWithEmail(email, password);

            const user = firebase.getCurrentUser();

            if (!user) {
                throw new Error(
                    "Login response received, but user is not available yet."
                );
            }

            renderAuthState(user);

            getElement("btAuthPassword").value = "";

        } catch (error) {
            const message =
                firebase.getFriendlyError
                    ? firebase.getFriendlyError(error)
                    : error.message;

            setStatus(message || "Login failed.", true);

        } finally {
            button.disabled = false;
        }
    }

    async function handleLogout() {
        if (!firebase) return;

        const button = getElement("btAuthLogout");
        button.disabled = true;

        try {
            await firebase.signOut();
            renderAuthState(null);
            setStatus("You have been logged out.", false);

        } catch (error) {
            const message =
                firebase.getFriendlyError
                    ? firebase.getFriendlyError(error)
                    : error.message;

            setStatus(message || "Logout failed.", true);

        } finally {
            button.disabled = false;
        }
    }

    async function waitForFirebase() {
        for (let attempt = 0; attempt < 100; attempt++) {
            firebase = getFirebase();

            if (firebase) return firebase;

            await new Promise(function (resolve) {
                setTimeout(resolve, 100);
            });
        }

        throw new Error(
            "firebase.js was not loaded. Check its script path and loading order."
        );
    }

    async function initialize() {
        if (initPromise) return initPromise;

        initPromise = (async function () {
            getPanel();

            try {
                firebase = await waitForFirebase();

                if (!firebase.isReady()) {
                    await firebase.initialize();
                }

                if (!firebase.isReady()) {
                    throw new Error(
                        firebase.state && firebase.state.error
                            ? firebase.state.error
                            : "Firebase initialization failed."
                    );
                }

                initialized = true;

                renderAuthState(
                    firebase.getCurrentUser()
                );

                firebase.onAuthStateChanged(function (user) {
                    renderAuthState(user);
                });

                window.addEventListener(
                    "alon:firebase-auth-change",
                    function (event) {
                        const detail = event.detail || {};
                        renderAuthState(detail.user || null);
                    }
                );

                setStatus(
                    "Firebase connected. Login when ready.",
                    false
                );

                return true;

            } catch (error) {
                setStatus(
                    error.message || "Firebase connection failed.",
                    true
                );

                console.error(
                    "Book Tree Auth initialization error:",
                    error
                );

                return false;
            }
        })();

        return initPromise;
    }

    async function getIdToken(forceRefresh) {
        if (!firebase || !firebase.isReady()) {
            throw new Error("Firebase is not ready.");
        }

        const user = firebase.getCurrentUser();

        if (!user) {
            throw new Error("Please login first.");
        }

        return firebase.refreshIdToken(forceRefresh === true);
    }

    async function request(path, options) {
        const settings = options || {};

        const token = await getIdToken(false);

        const headers = new Headers(settings.headers || {});

        headers.set("Authorization", "Bearer " + token);

        if (
            settings.body &&
            !headers.has("Content-Type")
        ) {
            headers.set("Content-Type", "application/json");
        }

        const cleanPath = String(path || "").replace(/^\/+/, "");

        const response = await fetch(
            API_BASE + "/" + cleanPath,
            {
                ...settings,
                headers: headers
            }
        );

        const raw = await response.text();

        let data;

        try {
            data = raw ? JSON.parse(raw) : {};
        } catch (error) {
            data = {
                success: false,
                message: raw || "Invalid API response."
            };
        }

        if (!response.ok || data.success === false) {
            throw new Error(
                data.message ||
                data.error ||
                ("Book Tree API error: HTTP " + response.status)
            );
        }

        return data;
    }

    window.ALON_BOOK_TREE_AUTH = {
        version: "1.0.0",
        apiBase: API_BASE,

        initialize: initialize,

        isReady: function () {
            return initialized && Boolean(firebase && firebase.isReady());
        },

        isLoggedIn: function () {
            return Boolean(
                firebase &&
                firebase.isReady() &&
                firebase.isLoggedIn()
            );
        },

        getCurrentUser: function () {
            return currentUser;
        },

        getIdToken: getIdToken,

        request: request
    };

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            initialize,
            { once: true }
        );
    } else {
        initialize();
    }

})();
