/* =========================================================
   ALON HISTORYVERSE 24
   FILE: login.js
   VERSION: 2.0.0

   COMMON LOGIN FOUNDATION
   MARKETPLACE API AUTHENTICATION
   SESSION VERIFICATION
   MULTI-DEVICE SESSION SUPPORT
   LOCATION
   LOGOUT

   IMPORTANT:
   - Existing API and database are not modified.
   - Existing token keys are preserved.
   - No other module token is overwritten.
   ========================================================= */

(() => {
    "use strict";

    if (window.__ALON_LOGIN_INITIALIZED__) {
        return;
    }

    window.__ALON_LOGIN_INITIALIZED__ = true;

    /* =====================================================
       1. EXISTING MARKETPLACE API
       ===================================================== */

    const API_BASE_URL =
        "https://alon-historyverse-marketplace-api.bthecnoguru.workers.dev";

    const API_ENDPOINTS = {
        login: "/api/auth/login",
        session: "/api/auth/session",
        logout: "/api/auth/logout"
    };

    /* =====================================================
       2. EXISTING CORE TOKEN KEYS
       DO NOT RENAME OR MERGE MODULE TOKENS
       ===================================================== */

    const KEYS = {
        user: "ALON_AUTH_USER",
        session: "ALON_AUTH_SESSION",
        token: "ALON_AUTH_TOKEN",
        location: "ALON_USER_LOCATION"
    };

    /* =====================================================
       3. HTML ELEMENTS
       ===================================================== */

    const $ = id => document.getElementById(id);

    const el = {
        form: $("loginForm"),
        formArea: $("loginFormArea"),

        country: $("country"),
        countryPreview: $("countryPreview"),

        mobile: $("mobile"),
        email: $("email"),
        password: $("password"),

        passwordToggle: $("passwordToggle"),

        login: $("loginBtn"),
        clear: $("clearBtn"),

        locationBtn: $("locationBtn"),
        locationStatus: $("locationStatus"),
        locationDetails: $("locationDetails"),

        message: $("loginMessage"),

        userBox: $("userBox"),

        logout: $("logoutBtn"),

        displayUserId: $("displayUserId"),
        displayEmail: $("displayEmail"),
        displayMobile: $("displayMobile"),
        displayCountry: $("displayCountry"),
        displayLocation: $("displayLocation")
    };

    /* =====================================================
       4. APPLICATION STATE
       ===================================================== */

    let busy = false;
    let sessionVerified = false;
    let currentLocation = null;

    /* =====================================================
       5. SAFE LOCAL STORAGE
       ===================================================== */

    function storageGet(key) {
        try {
            return localStorage.getItem(key);
        } catch (error) {
            console.error("[ALON LOGIN] Storage read failed:", error);
            return null;
        }
    }

    function storageSet(key, value) {
        try {
            localStorage.setItem(key, value);
            return true;
        } catch (error) {
            console.error("[ALON LOGIN] Storage write failed:", error);
            showMessage(
                "Browser storage उपलब्ध नहीं है। Browser settings जाँचें।"
            );
            return false;
        }
    }

    function storageRemove(key) {
        try {
            localStorage.removeItem(key);
            return true;
        } catch (error) {
            console.error("[ALON LOGIN] Storage remove failed:", error);
            return false;
        }
    }

    function readUser() {
        try {
            return JSON.parse(storageGet(KEYS.user) || "null");
        } catch (error) {
            return null;
        }
    }

    function getToken() {
        return storageGet(KEYS.token) || "";
    }

    function readSavedLocation() {
        try {
            return JSON.parse(storageGet(KEYS.location) || "null");
        } catch (error) {
            return null;
        }
    }

    /* =====================================================
       6. MESSAGE HANDLING
       ===================================================== */

    function showMessage(message) {
        if (!el.message) {
            console.log("[ALON LOGIN]", message);
            return;
        }

        el.message.textContent = String(message);
        el.message.classList.add("show");
    }

    function hideMessage() {
        if (!el.message) return;

        el.message.textContent = "";
        el.message.classList.remove("show");
    }

    /* =====================================================
       7. COUNTRY DATABASE
       Uses existing window.ALON_COUNTRIES
       Format:
       [flag, country name, calling code, ISO code]
       ===================================================== */

    function getCountries() {
        return Array.isArray(window.ALON_COUNTRIES)
            ? window.ALON_COUNTRIES
            : [];
    }

    function loadCountries() {
        if (!el.country) return;

        const countries = getCountries();

        if (!countries.length) {
            showMessage(
                "Country list नहीं मिली। HTML में ALON_COUNTRIES जाँचें।"
            );
            return;
        }

        const existingValue = el.country.value;

        el.country.replaceChildren();

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Select Country / देश चुनें";

        el.country.appendChild(placeholder);

        countries.forEach(item => {
            if (!Array.isArray(item) || item.length < 4) {
                return;
            }

            const option = document.createElement("option");

            option.value = String(item[3]);

            option.textContent =
                `${item[0]} ${item[1]} (${item[2]})`;

            option.dataset.flag = String(item[0]);
            option.dataset.name = String(item[1]);
            option.dataset.code = String(item[2]);

            el.country.appendChild(option);
        });

        if (existingValue) {
            el.country.value = existingValue;
        }
    }

    function selectedCountry() {
        if (!el.country) return null;

        const code = el.country.value;

        if (!code) return null;

        return getCountries().find(item => {
            return String(item[3]) === String(code);
        }) || null;
    }

    function updateCountryPreview() {
        if (!el.countryPreview) return;

        const country = selectedCountry();

        el.countryPreview.textContent = country
            ? `${country[0]} ${country[1]} • Calling Code ${country[2]}`
            : "Select your country";
    }

    el.country?.addEventListener("change", updateCountryPreview);

    /* =====================================================
       8. RESTORE EXISTING PROFILE DETAILS
       ===================================================== */

    function restoreProfileDetails() {
        const user = readUser();

        if (!user) return;

        if (el.mobile && user.mobile) {
            el.mobile.value = user.mobile;
        }

        if (el.country && user.country && user.country.code) {
            el.country.value = user.country.code;
        }

        updateCountryPreview();
    }

    /* =====================================================
       9. PASSWORD SHOW / HIDE
       ===================================================== */

    el.passwordToggle?.addEventListener("click", () => {
        if (!el.password) return;

        const shouldShow = el.password.type === "password";

        el.password.type = shouldShow ? "text" : "password";

        el.passwordToggle.textContent =
            shouldShow ? "🙈" : "👁";

        el.passwordToggle.setAttribute(
            "aria-label",
            shouldShow ? "Hide password" : "Show password"
        );
    });

    /* =====================================================
       10. API REQUEST HANDLER
       ===================================================== */

    async function apiRequest(path, options = {}, authenticated = false) {
        const headers = new Headers(options.headers || {});

        headers.set("Accept", "application/json");

        if (options.body && !headers.has("Content-Type")) {
            headers.set("Content-Type", "application/json");
        }

        if (authenticated) {
            const token = getToken();

            if (!token) {
                const error = new Error(
                    "Session token नहीं मिला। दोबारा Login करें।"
                );

                error.status = 401;
                throw error;
            }

            headers.set("Authorization", `Bearer ${token}`);
        }

        let response;

        try {
            response = await fetch(
                `${API_BASE_URL}${path}`,
                {
                    ...options,
                    headers,
                    cache: "no-store",
                    credentials: "omit"
                }
            );
        } catch (error) {
            console.error("[ALON LOGIN] Network error:", error);

            throw new Error(
                "API से कनेक्शन नहीं हो पाया। Internet, Worker और CORS जाँचें।"
            );
        }

        let data;

        try {
            data = await response.json();
        } catch (error) {
            throw new Error(
                `API का JSON response सही नहीं है। HTTP ${response.status}`
            );
        }

        if (!response.ok || data.ok === false) {
            const apiError = new Error(
                data.message ||
                data.error ||
                `API request failed. HTTP ${response.status}`
            );

            apiError.status = response.status;
            apiError.code = data.code || "";

            throw apiError;
        }

        return data;
    }

    /* =====================================================
       11. FORM VALIDATION
       Marketplace login API requires email and password.
       Country and mobile are optional profile details.
       ===================================================== */

    function validateForm() {
        const email = el.email?.value.trim() || "";
        const password = el.password?.value || "";

        const mobile =
            (el.mobile?.value || "").replace(/\D/g, "");

        if (!email) {
            showMessage("अपना Email Address दर्ज करें।");
            el.email?.focus();
            return false;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            showMessage("सही Email Address दर्ज करें।");
            el.email?.focus();
            return false;
        }

        if (!password) {
            showMessage("अपना Password दर्ज करें।");
            el.password?.focus();
            return false;
        }

        if (mobile && (mobile.length < 6 || mobile.length > 15)) {
            showMessage("सही Mobile Number दर्ज करें।");
            el.mobile?.focus();
            return false;
        }

        return true;
    }

    /* =====================================================
       12. BUILD USER PROFILE
       API user ID and email are authoritative.
       ===================================================== */

    function buildUser(apiUser, previous = null) {
        if (
            !apiUser ||
            !apiUser.id ||
            !apiUser.email
        ) {
            throw new Error(
                "API response में valid User ID या Email नहीं मिला।"
            );
        }

        const email = String(apiUser.email)
            .trim()
            .toLowerCase();

        const sameUser =
            previous &&
            String(previous.email || "")
                .trim()
                .toLowerCase() === email;

        const countryItem = selectedCountry();

        let country = null;

        if (countryItem) {
            country = {
                name: countryItem[1],
                flag: countryItem[0],
                callingCode: countryItem[2],
                code: countryItem[3]
            };
        } else if (sameUser && previous.country) {
            country = previous.country;
        }

        let mobile = "";

        if (el.mobile?.value.trim()) {
            mobile = el.mobile.value.replace(/\D/g, "");
        } else if (sameUser) {
            mobile = previous.mobile || "";
        }

        let location = null;

        if (currentLocation) {
            location = currentLocation;
        } else if (sameUser && previous.location) {
            location = previous.location;
        } else {
            location = readSavedLocation();
        }

        return {
            id: apiUser.id,
            userId: apiUser.id,

            email: email,

            displayName:
                apiUser.displayName ||
                email.split("@")[0],

            mobile: mobile,

            country: country,

            location: location,

            createdAt: apiUser.createdAt || null,

            loggedInAt: new Date().toISOString()
        };
    }

    /* =====================================================
       13. SAVE AUTHENTICATED SESSION
       Only core login keys are written.
       Other module token keys remain untouched.
       ===================================================== */

    function saveSession(apiUser, token) {
        if (!token || typeof token !== "string") {
            throw new Error(
                "API ने valid session token नहीं भेजा।"
            );
        }

        const user = buildUser(apiUser, readUser());

        const userSaved = storageSet(
            KEYS.user,
            JSON.stringify(user)
        );

        if (!userSaved) {
            throw new Error(
                "User details browser storage में save नहीं हो सकीं।"
            );
        }

        const tokenSaved = storageSet(
            KEYS.token,
            token
        );

        if (!tokenSaved) {
            throw new Error(
                "Session token browser storage में save नहीं हुआ।"
            );
        }

        storageSet(KEYS.session, "true");

        sessionVerified = true;

        displayUser(user);

        return user;
    }

    /* =====================================================
       14. DISPLAY USER DETAILS
       ===================================================== */

    function setText(element, value, fallback = "Not available") {
        if (!element) return;

        element.textContent =
            value === null ||
            value === undefined ||
            value === ""
                ? fallback
                : String(value);
    }

    function displayUser(user) {
        if (!user) return;

        if (el.formArea) {
            el.formArea.style.display = "none";
        }

        if (el.userBox) {
            el.userBox.classList.add("show");
        }

        setText(
            el.displayUserId,
            user.userId || user.id
        );

        setText(
            el.displayEmail,
            user.email
        );

        const country = user.country || {};

        const mobileText =
            `${country.callingCode || ""} ${user.mobile || ""}`.trim();

        setText(
            el.displayMobile,
            mobileText
        );

        const countryText =
            `${country.flag || ""} ${country.name || ""}`.trim();

        setText(
            el.displayCountry,
            countryText
        );

        const location = user.location;

        if (
            location &&
            Number.isFinite(Number(location.latitude)) &&
            Number.isFinite(Number(location.longitude))
        ) {
            setText(
                el.displayLocation,
                `${location.latitude}, ${location.longitude}`
            );
        } else {
            setText(
                el.displayLocation,
                "Not available"
            );
        }
    }

    /* =====================================================
       15. LOGIN
       POST /api/auth/login
       ===================================================== */

    async function loginUser() {
        if (busy) return;

        hideMessage();

        if (!validateForm()) return;

        busy = true;

        if (el.login) {
            el.login.disabled = true;
            el.login.textContent = "Connecting to API...";
        }

        try {
            const result = await apiRequest(
                API_ENDPOINTS.login,
                {
                    method: "POST",

                    body: JSON.stringify({
                        email: el.email.value
                            .trim()
                            .toLowerCase(),

                        password: el.password.value
                    })
                }
            );

            if (!result.user || !result.token) {
                throw new Error(
                    "Login response अधूरा है। User या Token नहीं मिला।"
                );
            }

            saveSession(
                result.user,
                result.token
            );

            showMessage(
                "Login successful. आपका API session सुरक्षित रूप से save हो गया।"
            );

        } catch (error) {
            sessionVerified = false;

            console.error("[ALON LOGIN] Login failed:", error);

            showMessage(
                `Login नहीं हुआ: ${error.message}`
            );

        } finally {
            busy = false;

            if (el.login) {
                el.login.disabled = false;
                el.login.textContent = "🔐 Login / लॉगिन";
            }
        }
    }

    /* =====================================================
       16. SESSION VERIFICATION
       GET /api/auth/session
       ===================================================== */

    async function verifySession() {
        const token = getToken();

        if (!token) {
            sessionVerified = false;

            if (el.userBox) {
                el.userBox.classList.remove("show");
            }

            if (el.formArea) {
                el.formArea.style.display = "block";
            }

            return false;
        }

        try {
            const result = await apiRequest(
                API_ENDPOINTS.session,
                {
                    method: "GET"
                },
                true
            );

            if (!result.user) {
                throw new Error(
                    "Session response में User details नहीं मिलीं।"
                );
            }

            const user = buildUser(
                result.user,
                readUser()
            );

            storageSet(
                KEYS.user,
                JSON.stringify(user)
            );

            storageSet(
                KEYS.session,
                "true"
            );

            sessionVerified = true;

            displayUser(user);

            return true;

        } catch (error) {
            console.error(
                "[ALON LOGIN] Session verification failed:",
                error
            );

            if (error.status === 401) {
                clearLocalSession();

                showMessage(
                    "आपका Login Session समाप्त हो गया है। फिर से Login करें।"
                );

            } else {
                sessionVerified = false;

                if (el.userBox) {
                    el.userBox.classList.remove("show");
                }

                if (el.formArea) {
                    el.formArea.style.display = "block";
                }

                showMessage(
                    `Session verify नहीं हुआ: ${error.message}`
                );
            }

            return false;
        }
    }

    /* =====================================================
       17. CLEAR LOCAL CORE SESSION
       Does not clear other module token keys.
       ===================================================== */

    function clearLocalSession() {
        storageRemove(KEYS.token);
        storageRemove(KEYS.session);
        storageRemove(KEYS.user);

        sessionVerified = false;

        if (el.userBox) {
            el.userBox.classList.remove("show");
        }

        if (el.formArea) {
            el.formArea.style.display = "block";
        }
    }

    /* =====================================================
       18. LOGOUT
       POST /api/auth/logout

       Only the current Marketplace bearer token is revoked.
       Other device sessions are not intentionally removed.
       ===================================================== */

    async function logoutUser() {
        if (busy) return;

        busy = true;

        if (el.logout) {
            el.logout.disabled = true;
        }

        try {
            if (getToken()) {
                await apiRequest(
                    API_ENDPOINTS.logout,
                    {
                        method: "POST"
                    },
                    true
                );
            }

            clearLocalSession();

            showMessage(
                "Logout successful."
            );

        } catch (error) {
            console.error(
                "[ALON LOGIN] Logout failed:",
                error
            );

            showMessage(
                `Server logout confirm नहीं हुआ: ${error.message}`
            );

        } finally {
            busy = false;

            if (el.logout) {
                el.logout.disabled = false;
            }
        }
    }

    /* =====================================================
       19. LIVE LOCATION
       ===================================================== */

    function detectLocation() {
        hideMessage();

        if (!navigator.geolocation) {
            if (el.locationStatus) {
                el.locationStatus.textContent =
                    "आपके Browser में Location सुविधा उपलब्ध नहीं है।";
            }

            return;
        }

        if (el.locationStatus) {
            el.locationStatus.textContent =
                "Location detect हो रही है...";
        }

        if (el.locationDetails) {
            el.locationDetails.textContent =
                "कृपया Location permission दें।";
        }

        navigator.geolocation.getCurrentPosition(
            position => {
                currentLocation = {
                    latitude: Number(
                        position.coords.latitude.toFixed(6)
                    ),

                    longitude: Number(
                        position.coords.longitude.toFixed(6)
                    ),

                    accuracy: Math.round(
                        position.coords.accuracy
                    ),

                    timestamp: new Date().toISOString()
                };

                storageSet(
                    KEYS.location,
                    JSON.stringify(currentLocation)
                );

                if (el.locationStatus) {
                    el.locationStatus.textContent =
                        "Live location detected.";
                }

                if (el.locationDetails) {
                    el.locationDetails.textContent =
                        `Latitude: ${currentLocation.latitude} | ` +
                        `Longitude: ${currentLocation.longitude} | ` +
                        `Accuracy: approximately ${currentLocation.accuracy} m`;
                }

            },

            error => {
                currentLocation = null;

                let message =
                    "Location detect नहीं हो पाई।";

                if (error.code === 1) {
                    message =
                        "Location permission denied.";
                } else if (error.code === 2) {
                    message =
                        "Location उपलब्ध नहीं है।";
                } else if (error.code === 3) {
                    message =
                        "Location request का समय समाप्त हो गया।";
                }

                if (el.locationStatus) {
                    el.locationStatus.textContent = message;
                }

                if (el.locationDetails) {
                    el.locationDetails.textContent =
                        "Browser settings में Location permission जाँचें।";
                }
            },

            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 0
            }
        );
    }

    /* =====================================================
       20. CLEAR FORM
       Does not log out the user.
       ===================================================== */

    function clearForm() {
        if (busy) return;

        if (el.email) {
            el.email.value = "";
        }

        if (el.password) {
            el.password.value = "";
        }

        if (el.mobile) {
            el.mobile.value = "";
        }

        if (el.country) {
            el.country.value = "";
        }

        updateCountryPreview();

        currentLocation = null;

        if (el.locationStatus) {
            el.locationStatus.textContent =
                "Location not detected";
        }

        if (el.locationDetails) {
            el.locationDetails.textContent =
                "Your browser will ask for location permission.";
        }

        hideMessage();
    }

    /* =====================================================
       21. FORM SUBMISSION
       IMPORTANT:
       The approved HTML contains an older submit handler
       which calls loginBtn.click().
       Capture this submit first and stop that old handler.
       This prevents duplicate Login API requests.
       ===================================================== */

    if (el.form) {
        el.form.addEventListener(
            "submit",
            event => {
                event.preventDefault();
                event.stopImmediatePropagation();

                loginUser();
            },
            true
        );
    }

    /* =====================================================
       22. BUTTON EVENTS
       Login uses the FORM submit event only.
       Do not add a second Login button click handler.
       ===================================================== */

    el.logout?.addEventListener(
        "click",
        logoutUser
    );

    el.clear?.addEventListener(
        "click",
        clearForm
    );

    el.locationBtn?.addEventListener(
        "click",
        detectLocation
    );

    /* =====================================================
       23. PUBLIC AUTH HELPER
       Existing module scripts may use this interface.
       ===================================================== */

    window.ALON_AUTH = {
        getUser: readUser,

        getUserId() {
            const user = readUser();

            return user
                ? user.userId || user.id || null
                : null;
        },

        getToken,

        isLoggedIn() {
            return (
                sessionVerified &&
                storageGet(KEYS.session) === "true" &&
                Boolean(getToken())
            );
        },

        verifySession,

        logout: logoutUser
    };

    /* =====================================================
       24. INITIALIZATION
       ===================================================== */

    function initializeLogin() {
        loadCountries();

        restoreProfileDetails();

        // Mobile and Country are optional profile details.
        // The existing API login endpoint authenticates email
        // and password only.
        if (el.country) {
            el.country.required = false;
        }

        if (el.mobile) {
            el.mobile.required = false;
        }

        verifySession();
    }

    initializeLogin();

})();
