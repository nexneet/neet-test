
        import { initializeApp } from "https://www.gstatic.com/firebasejs/9.17.1/firebase-app.js";
        import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/9.17.1/firebase-auth.js";
        import { getFirestore, doc, setDoc, getDoc, deleteDoc, getDocs, collection, query, where, runTransaction, serverTimestamp, arrayUnion, arrayRemove } from "https://www.gstatic.com/firebasejs/9.17.1/firebase-firestore.js";

        const APP_RELEASE = Object.freeze({
            version: 'v2.0.0',
            summary: 'Major update: a no-signup 10-question preview, richer NCERT question-format examples and FAQs, and refreshed landing and policy pages.'
        });
        const FUTURE_DOCTOR_RANKS = Object.freeze([
            { threshold: 0, title: 'NEET Aspirant' },
            { threshold: 250, title: 'White Coat Rookie' },
            { threshold: 750, title: 'MBBS Fresher' },
            { threshold: 1500, title: 'Ward Explorer' },
            { threshold: 3000, title: 'Intern' },
            { threshold: 5500, title: 'Junior Resident (JR)' },
            { threshold: 9000, title: 'Senior Resident (SR)' },
            { threshold: 14000, title: 'Consultant' },
            { threshold: 20000, title: 'Neurosurgeon / HOD' }
        ]);
        const FUTURE_DOCTOR_THEMES = Object.freeze([
            { id: 'default', label: 'Default' },
            { id: 'scrubs-green', label: 'Scrubs Green' },
            { id: 'ot-midnight', label: 'OT Midnight' }
        ]);

        // --- FIREBASE CONFIG ---
        const firebaseConfig = {
            apiKey: "AIzaSyDf_kq42OfdI1C5jH_-1bOklMs27OecNts",
            authDomain: "neet-81b48.firebaseapp.com",
            projectId: "neet-81b48",
            storageBucket: "neet-81b48.firebasestorage.app",
            messagingSenderId: "628660354571",
            appId: "1:628660354571:web:06f90a5bf122ee27a5910e",
            measurementId: "G-PF497QCE68"
        };

        const fbApp = initializeApp(firebaseConfig);
        const auth = getAuth(fbApp);
        const db = getFirestore(fbApp);

        const CLOUDINARY_CONFIG = {
            cloudName: 'dnfyxbuc2',
            apiKey: '937764771869751',
            apiSecret: 'LNFMCp7SLfVP3rWHSv22A_dDObE'
        };

        // --- GLOBAL APP OBJECT ---
        window.app = {
            pageRoute: document.body.dataset.appPage || 'index',
            tests: [],
            questions: [],
            selectedTest: null,
            userProgress: { totalXp: 0, cleanAttempts: 0, unlockedThemes: ['default'] },
            neetProfile: {},
            visibilityChangeHandler: null,
            distractionTrackingActive: false,
            pendingVisibilityWarning: false,
            state: {
                userEmail: '',
                userDisplayName: '',
                userDOB: '',
                userMobile: '',
                userClass: '',
                userPhotoUrl: '',
                profileComplete: false,
                currentIndex: 0,
                testId: null,
                responses: {}, // { index: { option: null, status: 'not-visited' } }
                questionTimesSec: {},
                activeQuestionStartedAt: null,
                testStartedAt: null,
                tabSwitches: 0,
                tabSwitchTrackingAvailable: false,
                timeLeft: 180 * 60,
                imageScale: 0.5,
                questionFontSize: 18,
                isSubmitted: false,
                offlineTestPhase: 'idle',
                currentView: 'landing-page'
            },
            timerId: null,
            imageRenderToken: 0,
            pendingResultData: null,
            _testsLoadPromise: null,
            testStatusFilter: 'all',
            activeTestFilters: {},
            flashcards: [],
            flashcardsLoaded: false,
            flashcardsLoading: false,
            flashcardFilters: { subject: 'all', chapter: 'all' },
            solvedCorrectIds: [],
            wrongQueueIds: [],
            trapSpotterSolvedIds: [],
            trapSpotterRetryId: null,
            trapSpotterFilters: { subject: 'all', chapter: 'all' },
            historySection: 'tests',
            doubtHistoryView: 'open',
            currentFlashcardId: null,
            currentFlashcardStartedAt: null,
            flashcardRetryId: null,
            lastFlashcardChallenge: null,
            currentResultData: null,
            mistakeQuiz: null,
            trapSpotterSession: null,
            isResumingTest: false,
            offlineSyncInProgress: false,
            sessionSaveInProgress: null,
            referralCollectionLoading: false,

            async init() {
                this.updateAppReleaseInfo();
                this.bindEvents();
                this.setupUnloadListener();
                this.capturePendingReferral();
                this.updateConnectivityStatus();
                window.addEventListener('online', () => {
                    this.updateConnectivityStatus();
                    if (!this.handleTestConnectivityChange()) void this.syncOfflineData();
                });
                window.addEventListener('offline', () => {
                    this.updateConnectivityStatus();
                    this.handleTestConnectivityChange();
                });
                window.addEventListener('hashchange', () => this.handleHashChange());
                await new Promise(resolve => {
                    let unsubscribe = () => { };
                    unsubscribe = onAuthStateChanged(auth, async user => {
                        unsubscribe();
                        try {
                            if (user) await this.restoreAuthenticatedUser(user);
                            else if (this.pageRoute === 'index') this.showPage('landing-page', false);
                            else window.location.replace('index.html');
                        } catch (error) {
                            console.error('Failed to restore signed-in user:', error);
                            if (this.pageRoute === 'index') this.showPage('landing-page', false);
                            else window.location.replace('index.html');
                        } finally {
                            resolve();
                        }
                    }, error => {
                        console.error('Unable to check signed-in user:', error);
                        if (this.pageRoute === 'index') this.showPage('landing-page', false);
                        else window.location.replace('index.html');
                        resolve();
                    });
                });
                if (this.pageRoute === 'dashboard') await this.loadTests();
                await this.initializeAppPage();
            },

            async initializeAppPage() {
                if (!this.state.userEmail) {
                    if (this.pageRoute !== 'index') return;
                    const requestedView = new URLSearchParams(window.location.search).get('view') ||
                        window.location.hash.slice(1).toLowerCase();
                    if (requestedView === 'login' || requestedView === 'signup') {
                        this.openLogin(requestedView);
                    } else {
                        this.showPage('landing-page', false);
                    }
                    return;
                }

                if (!this.state.profileComplete) {
                    if (this.pageRoute === 'index') this.showPage('profile-page', false);
                    else this.navigateToAppPage('profile-page', true);
                    return;
                }

                if (this.pageRoute === 'index') {
                    const requestedView = new URLSearchParams(window.location.search).get('view') ||
                        window.location.hash.slice(1).toLowerCase();
                    if (requestedView === 'profile') {
                        this.openEditProfile();
                    } else if (requestedView === 'login') {
                        this.openLogin('login');
                    } else if (requestedView === 'signup') {
                        this.openLogin('signup');
                    } else {
                        this.showPage('test-selector-page');
                    }
                    return;
                }

                if (this.pageRoute === 'dashboard') {
                    const dashboardRoutes = {
                        mistakes: 'mistake-quiz-page',
                        flashcards: 'flashcards-page',
                        traps: 'trap-spotter-page',
                        history: 'history-page',
                        doubts: 'doubts-page',
                        referrals: 'referrals-page'
                    };
                    const view = dashboardRoutes[window.location.hash.slice(1).toLowerCase()] || 'test-selector-page';
                    this.state.currentView = 'test-selector-page';
                    this.showPage(view, false);
                    return;
                }

                await this.initializeTestPage();
            },

            async initializeTestPage() {
                const page = this.pageRoute;
                const params = new URLSearchParams(window.location.search);
                const testId = params.get('testId') || this.state.testId;
                if (!testId) {
                    this.navigateToAppPage('test-selector-page', true);
                    return;
                }

                let test = this.tests.find(item => item.id === testId);
                if (!test && !navigator.onLine) {
                    this.tests = await this.readCachedTests();
                    test = this.tests.find(item => item.id === testId);
                }
                if (!test && navigator.onLine) test = await this.loadTestById(testId);
                if (!test) {
                    this.notify('This test is no longer available.', 'info');
                    this.navigateToAppPage('test-selector-page', true);
                    return;
                }

                this.selectedTest = {
                    ...test,
                    imageFolder: this.normalizeStorageFolder(test.imageFolder || test.imagePath || test.id || '')
                };
                this.questions = Array.isArray(test.questions) ? test.questions : [];
                const email = this.state.userEmail;
                let savedState = null;
                const savedSession = localStorage.getItem(`neet_state_${email}_${testId}`);
                if (savedSession) {
                    try {
                        const parsedSession = JSON.parse(savedSession);
                        savedState = parsedSession?.state || parsedSession;
                    } catch (error) {
                        console.error('Could not restore the saved test session:', error);
                    }
                }

                if (savedState && typeof savedState === 'object') {
                    const profileState = {
                        userEmail: this.state.userEmail,
                        userDisplayName: this.state.userDisplayName,
                        userDOB: this.state.userDOB,
                        userMobile: this.state.userMobile,
                        userClass: this.state.userClass,
                        userPhotoUrl: this.state.userPhotoUrl,
                        profileComplete: this.state.profileComplete
                    };
                    this.state = { ...this.state, ...savedState, ...profileState, testId };
                    this.restoreSessionFromState();
                } else if (page === 'instructions') {
                    this.setupTestFromDefinition(this.selectedTest);
                } else if (page !== 'result') {
                    this.navigateToAppPage('instructions-page', true);
                    return;
                }

                this.subjectRanges = this.getSubjectRanges();
                const pendingResult = this.getPendingResult(email, testId);
                let savedResult = pendingResult;
                if (!savedResult && navigator.onLine && page !== 'result' && !this.state.isSubmitted) {
                    try {
                        savedResult = await this.fetchResult(email, testId);
                    } catch (error) {
                        console.warn('Could not verify whether this test has been completed:', error);
                        if (!savedState) {
                            this.notifyError(error, 'Could not verify this test attempt. Open it again from your dashboard.');
                            this.navigateToAppPage('test-selector-page', true);
                            return;
                        }
                    }
                }

                if (page !== 'result' && (savedResult || this.state.isSubmitted)) {
                    if (savedResult) this.cacheResultForPage(savedResult);
                    this.navigateToAppPage('result-page', true);
                    return;
                }

                if (page === 'instructions') {
                    this.state.currentView = 'instructions-page';
                    this.showPage('instructions-page', false);
                    return;
                }

                if (page === 'test') {
                    if (!savedState || savedState.offlineTestPhase === 'waiting' && !savedState.testStartedAt) {
                        this.navigateToAppPage('instructions-page', true);
                        return;
                    }
                    this.state.currentView = 'instructions-page';
                    this.isResumingTest = true;
                    this.startTest(true);
                    return;
                }

                let resultRoute = null;
                const routeKey = this.resultRouteKey(email, testId);
                const cachedRoute = localStorage.getItem(routeKey);
                if (cachedRoute) {
                    try {
                        resultRoute = JSON.parse(cachedRoute);
                    } catch (error) {
                        console.error('Could not restore the result page data:', error);
                        localStorage.removeItem(routeKey);
                    }
                }
                let resultData = resultRoute?.resultData || pendingResult || savedResult || null;
                if (!resultData && navigator.onLine) {
                    try {
                        resultData = await this.fetchResult(email, testId);
                    } catch (error) {
                        console.error('Could not load the saved test result:', error);
                        this.notifyError(error, 'Could not load the saved result for this test.');
                        return;
                    }
                }
                if (!resultData) {
                    this.notify('No saved result was found for this test.', 'info');
                    this.navigateToAppPage('test-selector-page', true);
                    return;
                }
                this.state.testId = testId;
                this.state.isSubmitted = true;
                this.state.offlineTestPhase = 'submitting';
                this.state.currentView = 'result-page';
                this.state.responses = resultData.responses || this.state.responses;
                await this.showResultAnalytics(
                    resultData,
                    resultRoute?.saveFailed === true,
                    resultRoute?.saveErrorMessage ? new Error(resultRoute.saveErrorMessage) : null,
                    resultRoute?.showSubmissionProgress === true
                );
            },

            updateAppReleaseInfo() {
                document.querySelectorAll('[data-app-version]').forEach(element => {
                    element.textContent = APP_RELEASE.version;
                });
                document.querySelectorAll('[data-app-release-summary]').forEach(element => {
                    element.textContent = APP_RELEASE.summary;
                });
            },

            testCacheDatabaseName: 'neet_test_cache_v1',
            pendingReferralKey: 'neet_pending_referral_code',

            openTestCacheDatabase() {
                return new Promise((resolve, reject) => {
                    const request = indexedDB.open(this.testCacheDatabaseName, 1);
                    request.onupgradeneeded = () => {
                        if (!request.result.objectStoreNames.contains('tests')) {
                            request.result.createObjectStore('tests', { keyPath: 'id' });
                        }
                    };
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error || new Error('Could not open the offline test cache.'));
                    request.onblocked = () => reject(new Error('The offline test cache is blocked by another tab.'));
                });
            },

            async cacheTests(tests) {
                let database;
                try {
                    database = await this.openTestCacheDatabase();
                    await new Promise((resolve, reject) => {
                        const transaction = database.transaction('tests', 'readwrite');
                        const store = transaction.objectStore('tests');
                        store.clear();
                        tests.forEach(test => store.put(test));
                        transaction.oncomplete = resolve;
                        transaction.onerror = () => reject(transaction.error || new Error('Could not save offline test data.'));
                        transaction.onabort = () => reject(transaction.error || new Error('Offline test cache update was aborted.'));
                    });
                } catch (error) {
                    console.warn('Could not cache test definitions for offline use:', error);
                } finally {
                    if (database) database.close();
                }
            },

            async readCachedTests() {
                let database;
                try {
                    database = await this.openTestCacheDatabase();
                    const cached = await new Promise((resolve, reject) => {
                        const transaction = database.transaction('tests', 'readonly');
                        const request = transaction.objectStore('tests').getAll();
                        request.onsuccess = () => resolve(request.result);
                        request.onerror = () => reject(request.error || new Error('Could not read offline test data.'));
                    });
                    return Array.isArray(cached) ? cached.filter(test =>
                        test && typeof test.id === 'string' && Array.isArray(test.questions)
                    ) : [];
                } catch (error) {
                    console.error('Could not read cached test definitions:', error);
                    return [];
                } finally {
                    if (database) database.close();
                }
            },

            capturePendingReferral() {
                const code = new URLSearchParams(window.location.search).get('ref');
                if (code && /^[A-Z0-9]{6,8}$/i.test(code)) {
                    localStorage.setItem(this.pendingReferralKey, code.toUpperCase());
                }
            },

            updateConnectivityStatus() {
                const status = document.getElementById('connectivity-status');
                if (!status) return;
                const online = navigator.onLine;
                status.textContent = online ? 'Online' : 'Offline · saved on this device';
                status.classList.toggle('offline', !online);
            },

            showOfflineTestGate(visible, title, message) {
                const gate = document.getElementById('offline-test-gate');
                if (!gate) return;
                gate.classList.toggle('hidden', !visible);
                const titleElement = document.getElementById('offline-test-gate-title');
                const messageElement = document.getElementById('offline-test-gate-message');
                if (titleElement && title) titleElement.textContent = title;
                if (messageElement && message) messageElement.textContent = message;
            },

            canSolveTest() {
                return this.state.currentView === 'test-interface'
                    && this.state.offlineTestPhase === 'active'
                    && !this.state.isSubmitted;
            },

            handleTestConnectivityChange() {
                if (this.state.isSubmitted || this.state.currentView !== 'test-interface') return false;
                if (this.state.offlineTestPhase === 'waiting') {
                    this.state.offlineTestPhase = Number(this.state.timeLeft) > 0 ? 'active' : 'awaiting-submit';
                    if (!Number.isFinite(Number(this.state.activeQuestionStartedAt)) ||
                        Number(this.state.activeQuestionStartedAt) <= 0) {
                        this.state.activeQuestionStartedAt = this.state.offlineTestPhase === 'active' ? Date.now() : null;
                    }
                    void this.saveToLocal();
                }

                if (this.state.offlineTestPhase === 'active') {
                    this.showOfflineTestGate(false);
                    this.startTimer();
                    if (!navigator.onLine) void this.saveToLocal();
                    return false;
                }

                if (this.state.offlineTestPhase === 'awaiting-submit') {
                    if (!navigator.onLine) {
                        this.showOfflineTestGate(
                            true,
                            'Time is up',
                            'Your test time has ended. Reconnect to submit your saved attempt.'
                        );
                        void this.saveToLocal();
                        return false;
                    }
                    if (!auth.currentUser) {
                        this.showOfflineTestGate(
                            true,
                            'Sign-in required',
                            'Your test is saved. Sign in again to submit your attempt.'
                        );
                        return true;
                    }
                    this.showOfflineTestGate(false);
                    this.state.offlineTestPhase = 'submitting';
                    void this.submitTest();
                    return true;
                }
                return false;
            },

            async syncOfflineData() {
                if (!navigator.onLine || !auth.currentUser || this.offlineSyncInProgress) return;
                this.offlineSyncInProgress = true;
                try {
                    if (this.state.currentView === 'test-interface' && !this.state.isSubmitted) {
                        await this.saveSessionToFirebase();
                    }
                    const pendingResults = new Map();
                    if (this.pendingResultData?.uid === auth.currentUser.uid) {
                        pendingResults.set(this.pendingResultData.testId, this.pendingResultData);
                    }
                    for (let index = 0; index < localStorage.length; index++) {
                        const key = localStorage.key(index);
                        if (!key || !key.startsWith('neet_pending_result_')) continue;
                        let result;
                        try {
                            result = JSON.parse(localStorage.getItem(key) || 'null');
                        } catch (error) {
                            console.error('Could not read a pending offline result:', error);
                            continue;
                        }
                        if (result && result.uid === auth.currentUser.uid) pendingResults.set(result.testId, result);
                    }
                    for (const result of pendingResults.values()) {
                        try {
                            await this.withTimeout(
                                this.persistResult(result),
                                10000,
                                'Offline result upload timed out.'
                            );
                            this.notify('Your offline test result was uploaded.', 'success');
                            if (this.currentResultData?.testId === result.testId) {
                                this.updateSubmissionProgress(100, 'Your result has been saved on the server.', 'complete');
                                document.getElementById('retry-result-save')?.remove();
                            }
                        } catch (error) {
                            console.warn('Offline result upload is still pending:', error);
                            this.notifyError(error, 'A saved test result could not sync yet. It remains saved on this device.');
                            continue;
                        }
                        try {
                            await this.deleteSessionForTest(result.email, result.testId);
                            localStorage.removeItem(`neet_state_${result.email}_${result.testId}`);
                        } catch (error) {
                            console.warn('Result uploaded, but saved session cleanup failed:', error);
                        }
                    }
                } finally {
                    this.offlineSyncInProgress = false;
                }
            },

            generateQuestions() {
                const sections = ['physics', 'chemistry', 'biology'];
                let id = 0;
                sections.forEach((sec, sectionIndex) => {
                    const count = sec === 'biology' ? 90 : 45;
                    for (let i = 1; i <= count; i++) {
                        this.questions.push({
                            id: id,
                            subject: sec,
                            text: `Question ${i}: A particle moves such that its position is given by x = at<sup>2</sup> - bt<sup>3</sup>. What is the acceleration at time t?`,
                            options: ["2a - 6bt", "2a - 4bt", "a - bt", "Zero"],
                            correct: 0
                        });
                        this.state.responses[id] = { option: null, status: 'not-visited' };
                        id++;
                    }
                });
            },

            bindEvents() {
                this.attachTabEvents();
                document.addEventListener('keydown', event => this.handleKeyboardShortcuts(event));
                document.addEventListener('click', event => {
                    const menu = document.getElementById('dashboard-profile-menu');
                    const toggle = document.getElementById('dashboard-profile-toggle');
                    if (menu && toggle && !menu.classList.contains('hidden') &&
                        !menu.contains(event.target) && !toggle.contains(event.target)) {
                        this.closeProfileMenu();
                    }
                });
                const testSearch = document.getElementById('test-search');
                if (testSearch) {
                    testSearch.addEventListener('input', () => this.filterTestSelector());
                }
                const categoryFilters = document.getElementById('test-category-filters');
                if (categoryFilters) {
                    categoryFilters.addEventListener('click', event => {
                        const target = event.target;
                        if (!target || !target.closest) return;
                        const clearButton = target.closest('[data-clear-category-filters]');
                        if (clearButton) {
                            this.clearTestCategoryFilters();
                            return;
                        }
                        const filterButton = target.closest('[data-category-filter]');
                        if (filterButton) {
                            this.toggleTestCategoryFilter(filterButton.dataset.category, filterButton.dataset.value);
                        }
                    });
                }
                const photoInput = document.getElementById('profile-photo-input');
                if (photoInput) {
                    photoInput.addEventListener('change', (event) => this.previewProfilePhoto(event.target.files && event.target.files[0]));
                }
            },

            getFriendlyErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
                const code = typeof error === 'object' && error ? String(error.code || '') : '';
                const message = typeof error === 'string' ? error : String(error?.message || '');
                const raw = `${code} ${message}`.toLowerCase();
                if (raw.includes('auth/invalid-email')) return 'Please enter a valid email address without spaces.';
                if (raw.includes('auth/email-already-in-use')) return 'An account with this email already exists. Try logging in instead.';
                if (raw.includes('auth/weak-password')) return 'Password should be at least 6 characters.';
                if (raw.includes('auth/wrong-password') || raw.includes('auth/invalid-credential')) {
                    return 'Incorrect email or password.';
                }
                if (raw.includes('auth/user-not-found')) return 'Incorrect email or password.';
                if (raw.includes('auth/network-request-failed') || raw.includes('failed to fetch') || raw.includes('network error')) {
                    return 'Connection issue. Check your internet connection and try again.';
                }
                if (raw.includes('permission-denied')) return 'You do not have permission to complete that action.';
                if (raw.includes('unavailable')) return 'The service is temporarily unavailable. Please try again shortly.';
                if (raw.includes('auth/') || raw.includes('firebase:') || raw.includes('firestore:')) return fallback;
                return message || fallback;
            },

            notify(message, type = 'info') {
                const region = document.getElementById('app-toast-region');
                if (!region) return;
                const toastType = ['success', 'error', 'info'].includes(type) ? type : 'info';
                const toast = document.createElement('div');
                toast.className = `app-toast ${toastType}`;
                toast.setAttribute('role', toastType === 'error' ? 'alert' : 'status');
                const text = document.createElement('div');
                text.className = 'app-toast-message';
                text.textContent = this.getFriendlyErrorMessage(message, typeof message === 'string' ? message : undefined);
                const close = document.createElement('button');
                close.className = 'app-toast-close';
                close.type = 'button';
                close.setAttribute('aria-label', 'Dismiss notification');
                close.textContent = '×';
                close.onclick = () => toast.remove();
                toast.append(text, close);
                region.appendChild(toast);
                window.setTimeout(() => toast.remove(), toastType === 'error' ? 6500 : 4200);
                return toast;
            },

            notifyError(error, fallback) {
                this.notify(this.getFriendlyErrorMessage(error, fallback), 'error');
            },

            isEditableTarget(target) {
                return !!target && (target.isContentEditable ||
                    (target.matches && target.matches('input, textarea, select, [contenteditable="true"]')));
            },

            handleKeyboardShortcuts(event) {
                const modal = document.getElementById('app-confirm-modal');
                const modalOpen = modal && !modal.classList.contains('hidden');
                if (modalOpen) {
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        this.closeConfirmModal();
                    } else if (event.key === 'Enter' && !(event.target.closest && event.target.closest('button'))) {
                        event.preventDefault();
                        this.confirmModalAction();
                    }
                    return;
                }
                if (event.key === 'Escape' && this.closeProfileMenu(true)) return;

                const loginPage = document.getElementById('login-page');
                const onLoginPage = loginPage && !loginPage.classList.contains('hidden');
                if (event.key === 'Enter' && onLoginPage && event.target.matches && event.target.matches('input')) {
                    if (!document.getElementById('signup-box').classList.contains('hidden') &&
                        ['signup-email', 'signup-pass', 'signup-pass-confirm'].includes(event.target.id)) {
                        event.preventDefault();
                        this.signUp();
                    } else if (!document.getElementById('login-form').classList.contains('hidden') &&
                        ['login-email', 'login-pass'].includes(event.target.id)) {
                        event.preventDefault();
                        this.login();
                    }
                    return;
                }

                const testInterface = document.getElementById('test-interface');
                if (!testInterface || testInterface.classList.contains('hidden') || this.isEditableTarget(event.target)) return;
                if (!this.canSolveTest()) return;
                if (event.key === 'Enter' && event.target.closest && event.target.closest('button')) return;

                const key = event.key.toLowerCase();
                if (event.key === 'ArrowRight') {
                    event.preventDefault();
                    this.navigate(1);
                } else if (event.key === 'ArrowLeft' || event.key === 'Backspace') {
                    event.preventDefault();
                    this.navigate(-1);
                } else if (event.key === 'Enter') {
                    event.preventDefault();
                    this.saveAndNext();
                } else if (key === 'r') {
                    event.preventDefault();
                    this.markForReview();
                } else if (key === 'x') {
                    event.preventDefault();
                    this.clearResponse();
                } else {
                    const optionIndex = /^[1-4]$/.test(event.key)
                        ? Number(event.key) - 1
                        : ({ a: 0, b: 1, c: 2, d: 3 })[key];
                    if (optionIndex !== undefined && this.questions[this.state.currentIndex]?.options?.length > optionIndex) {
                        event.preventDefault();
                        this.selectOption(optionIndex);
                    }
                }
            },

            openConfirmModal({ title, message, confirmText = 'Confirm', summary = null, onConfirm }) {
                const modal = document.getElementById('app-confirm-modal');
                this.modalPreviousFocus = document.activeElement;
                document.getElementById('confirm-title').textContent = title;
                document.getElementById('confirm-message').textContent = message;
                document.getElementById('confirm-action-button').textContent = confirmText;
                const summaryPanel = document.getElementById('confirm-summary');
                summaryPanel.classList.toggle('hidden', !summary);
                if (summary) {
                    document.getElementById('confirm-total').textContent = summary.total;
                    document.getElementById('confirm-answered').textContent = summary.answered;
                    document.getElementById('confirm-unanswered').textContent = summary.unanswered;
                    document.getElementById('confirm-review').textContent = summary.review;
                }
                this.pendingConfirmation = onConfirm;
                modal.classList.remove('hidden');
                document.getElementById('confirm-action-button').focus();
            },

            closeConfirmModal() {
                const modal = document.getElementById('app-confirm-modal');
                if (!modal || modal.classList.contains('hidden')) return;
                modal.classList.add('hidden');
                this.pendingConfirmation = null;
                if (this.modalPreviousFocus && this.modalPreviousFocus.focus) this.modalPreviousFocus.focus();
            },

            confirmModalAction() {
                const action = this.pendingConfirmation;
                this.closeConfirmModal();
                if (typeof action === 'function') action();
            },

            getSubmitSummary() {
                const responses = Object.values(this.state.responses || {});
                const answered = responses.filter(response => response && response.option !== null && response.option !== undefined).length;
                const markedForReview = responses.filter(response => response &&
                    (response.status === 'review' || response.status === 'answered-review')).length;
                return {
                    total: this.questions.length,
                    answered,
                    unanswered: Math.max(0, this.questions.length - answered),
                    review: markedForReview
                };
            },

            attachTabEvents() {
                document.querySelectorAll('.tab').forEach(tab => {
                    tab.onclick = (e) => {
                        const target = e.target.dataset.range;
                        const range = this.getSubjectRange(target);
                        if (range && range.start !== this.state.currentIndex) {
                            this.accrueActiveQuestionTime();
                            this.markVisited(this.state.currentIndex);
                            this.state.currentIndex = range.start;
                            this.state.activeQuestionStartedAt = Date.now();
                            this.renderQuestion();
                        }
                    };
                });
            },

            getSubjectRange(subject) {
                if (!subject || !this.subjectRanges) return null;
                return this.subjectRanges.find(r => r.subject === subject.toLowerCase()) || null;
            },

            getSubjectRanges() {
                const ranges = [];
                const lookup = {};
                this.questions.forEach((q, idx) => {
                    const subject = (q.subject || 'unknown').toLowerCase();
                    if (!lookup[subject]) {
                        lookup[subject] = { subject, start: idx, count: 0 };
                        ranges.push(lookup[subject]);
                    }
                    lookup[subject].count++;
                });
                return ranges;
            },

            renderSubjectTabs() {
                const tabs = document.getElementById('subject-tabs');
                if (!tabs) return;
                this.subjectRanges = this.getSubjectRanges();
                if (!this.subjectRanges.length) return;
                tabs.innerHTML = this.subjectRanges.map(range => {
                    const label = range.subject.charAt(0).toUpperCase() + range.subject.slice(1);
                    return `<div class="tab" data-range="${range.subject}">${label} (${range.count})</div>`;
                }).join('');
                this.attachTabEvents();
                this.syncTabs();
            },

            async loadTests() {
                if (!this._testsLoadPromise) {
                    this._testsLoadPromise = (async () => {
                        try {
                            if (!navigator.onLine) {
                                this.tests = await this.readCachedTests();
                                if (!this.tests.length && this.state.userEmail) {
                                    this.notify('No test definitions are saved on this device yet. Reconnect before starting an attempt.', 'info');
                                }
                                return;
                            }
                            const testsSnap = await getDocs(collection(db, "tests"));
                            const testsById = new Map();
                            testsSnap.forEach(docSnap => {
                                testsById.set(docSnap.id, { ...docSnap.data(), id: docSnap.id });
                            });
                            this.tests = Array.from(testsById.values());
                            await this.cacheTests(this.tests);
                        } catch (error) {
                            console.error('Failed to load tests:', error);
                            this.tests = await this.readCachedTests();
                            if (!this.tests.length) {
                                if (this.state.userEmail) {
                                    this.notifyError(error, 'Tests could not be loaded. Please try again.');
                                }
                            } else {
                                this.notify('Using saved test definitions. Results will sync when you reconnect.', 'info');
                            }
                        }
                    })();
                }
                const loadPromise = this._testsLoadPromise;
                await loadPromise;
                if (this._testsLoadPromise === loadPromise) this._testsLoadPromise = null;
                await this.renderTestSelector(true);
            },

            isTestVisible(test) {
                if (!test) return false;
                if (test.status === 'expired' || test.isExpired) return false;
                const expiryValue = test.expiryDate || test.expireAt || test.endDate || test.expiredAt || test.deadline;
                if (!expiryValue) return true;
                const expiryTime = new Date(expiryValue).getTime();
                if (Number.isNaN(expiryTime)) return true;
                return expiryTime > Date.now();
            },

            formatTestFacet(value) {
                if (Array.isArray(value)) {
                    return value.map(item => this.formatTestFacet(item)).filter(Boolean).join(', ');
                }
                if (typeof value === 'string' || typeof value === 'number') {
                    return String(value).trim();
                }
                return '';
            },

            normalizeTestCategoryValues(value, splitText = false) {
                const values = Array.isArray(value)
                    ? value.flatMap(item => this.normalizeTestCategoryValues(item, splitText))
                    : value === undefined || value === null
                        ? []
                        : splitText && typeof value === 'string'
                            ? value.split(/[,\n;]/)
                            : [value];
                return Array.from(new Set(values
                    .map(item => String(item).trim().toLowerCase())
                    .filter(Boolean)));
            },

            getTestCategoryValues(test, category) {
                if (!test) return [];
                if (category === 'subjects') {
                    const selected = this.normalizeTestCategoryValues(test.subjects || test.sections);
                    return selected.length
                        ? selected
                        : this.normalizeTestCategoryValues((test.questions || []).map(question => question.subject));
                }
                if (category === 'targetClasses') {
                    return this.normalizeTestCategoryValues(test.targetClasses || test.classes, true);
                }
                if (category === 'testScopes') {
                    return this.normalizeTestCategoryValues(test.testScopes || test.scopes);
                }
                if (category === 'duration') {
                    const timeLimit = Number(test.timeLimit) || 180;
                    if (timeLimit <= 30) return ['quick'];
                    if (timeLimit <= 60) return ['short'];
                    if (timeLimit <= 180) return ['standard'];
                    return ['extended'];
                }
                if (category === 'questionSets') {
                    return this.normalizeTestCategoryValues(test.questionSets || test.questionTypes);
                }
                if (category === 'sources') {
                    return this.normalizeTestCategoryValues(test.sources || test.sourceTypes)
                        .map(source => source === 'ncert-based' ? 'ncert-only' : source);
                }
                if (category === 'difficulty') {
                    return this.normalizeTestCategoryValues(test.difficulty);
                }
                if (category === 'chapters') {
                    const chapters = this.normalizeTestCategoryValues(test.chapters, true);
                    return chapters.length ? chapters : this.normalizeTestCategoryValues(test.syllabus, true);
                }
                if (category === 'tags') {
                    return this.normalizeTestCategoryValues([
                        ...(Array.isArray(test.tags) ? test.tags : [test.tags]),
                        test.tag
                    ], true);
                }
                if (category === 'syllabus') {
                    return this.normalizeTestCategoryValues(test.chapters, true).length
                        ? []
                        : this.normalizeTestCategoryValues(test.syllabus, true);
                }
                return [];
            },

            formatTestCategoryLabel(category, value) {
                const labels = {
                    subjects: { physics: 'Physics', chemistry: 'Chemistry', biology: 'Biology' },
                    targetClasses: { 'class-11': 'Class 11', 'class-12': 'Class 12', dropper: 'Dropper' },
                    testScopes: {
                        'full-syllabus': 'Full syllabus',
                        'part-syllabus': 'Part syllabus',
                        'minor-test': 'Minor test',
                        'rapid-revision': 'Rapid revision'
                    },
                    questionSets: {
                        'assertion-reason-only': 'Assertion–Reason only',
                        'match-only': 'Match only',
                        'statement-based': 'Statement based',
                        'passage-based': 'Passage based',
                        'subject-specific': 'Subject-specific',
                        'numerical-practice': 'Numerical practice',
                        'diagram-practice': 'Diagram practice'
                    },
                    duration: {
                        quick: 'Quick · 30 min or less',
                        short: 'Short · 31–60 min',
                        standard: 'Standard · 61–180 min',
                        extended: 'Extended · over 180 min'
                    },
                    sources: { 'ncert-only': 'NCERT only', 'pyq-based': 'PYQ based' },
                    difficulty: { easy: 'Easy', moderate: 'Moderate', difficult: 'Difficult' }
                };
                const knownLabel = labels[category]?.[value];
                if (knownLabel) return knownLabel;
                return value.replace(/(^|[\s_-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toUpperCase()}`);
            },

            getCategoryIcon(category, value = '') {
                if (category === 'subjects') {
                    const icons = {
                        physics: 'fa-bolt',
                        chemistry: 'fa-flask',
                        biology: 'fa-dna'
                    };
                    return icons[String(value).toLowerCase()] || 'fa-book-open';
                }
                const icons = {
                    targetClasses: 'fa-graduation-cap',
                    testScopes: 'fa-list-check',
                    duration: 'fa-clock',
                    questionSets: 'fa-circle-question',
                    sources: 'fa-book',
                    difficulty: 'fa-gauge-high',
                    chapters: 'fa-bookmark',
                    tags: 'fa-tag',
                    syllabus: 'fa-scroll'
                };
                return icons[category] || 'fa-filter';
            },

            renderTestCategoryFilters(tests) {
                const container = document.getElementById('test-category-filters');
                if (!container) return;
                const groups = [
                    ['subjects', 'Subject'],
                    ['targetClasses', 'Class'],
                    ['testScopes', 'Length / scope'],
                    ['duration', 'Duration'],
                    ['questionSets', 'Question set'],
                    ['sources', 'Source'],
                    ['difficulty', 'Difficulty'],
                    ['chapters', 'Chapter'],
                    ['tags', 'Tag'],
                    ['syllabus', 'Syllabus']
                ];
                const available = groups.map(([key, label]) => {
                    const values = new Set(tests.flatMap(test => this.getTestCategoryValues(test, key)));
                    return { key, label, values: Array.from(values).sort() };
                }).filter(group => group.values.length);

                container.replaceChildren();
                container.hidden = !available.length;
                if (!available.length) return;

                const selectedCount = available.reduce((count, group) =>
                    count + (this.activeTestFilters[group.key] || []).length, 0);
                const summary = document.createElement('summary');
                summary.className = 'category-filter-summary';
                const summaryTitle = document.createElement('span');
                summaryTitle.className = 'category-filter-summary-title';
                const filterIcon = document.createElement('i');
                filterIcon.className = 'fa fa-sliders';
                const title = document.createElement('span');
                title.className = 'category-filter-title';
                title.textContent = 'Quick filters';
                summaryTitle.append(filterIcon, title);
                const summaryActions = document.createElement('span');
                summaryActions.className = 'category-filter-summary-actions';
                const count = document.createElement('span');
                count.className = 'category-filter-count';
                count.textContent = String(selectedCount);
                const chevron = document.createElement('i');
                chevron.className = 'fa fa-chevron-down category-filter-chevron';
                summaryActions.append(count, chevron);
                summary.append(summaryTitle, summaryActions);
                container.appendChild(summary);

                const content = document.createElement('div');
                content.className = 'category-filter-content';
                const toolbar = document.createElement('div');
                toolbar.className = 'category-filter-toolbar';
                const clearButton = document.createElement('button');
                clearButton.className = 'category-filter-clear';
                clearButton.type = 'button';
                clearButton.dataset.clearCategoryFilters = '';
                clearButton.textContent = 'Clear categories';
                clearButton.hidden = !Object.values(this.activeTestFilters).some(values => values.length);
                toolbar.append(clearButton);
                content.appendChild(toolbar);

                available.forEach(group => {
                    const row = document.createElement('details');
                    row.className = 'category-filter-group';
                    row.dataset.categoryFilterGroup = group.key;
                    const groupSummary = document.createElement('summary');
                    const label = document.createElement('span');
                    label.className = 'category-filter-group-name';
                    const groupIcon = document.createElement('i');
                    groupIcon.className = `fa ${this.getCategoryIcon(group.key)}`;
                    const labelText = document.createElement('span');
                    labelText.className = 'category-filter-label';
                    labelText.textContent = group.label;
                    label.append(groupIcon, labelText);
                    const selectedCountInGroup = (this.activeTestFilters[group.key] || []).length;
                    const groupCount = document.createElement('span');
                    groupCount.className = 'category-filter-count';
                    groupCount.textContent = String(selectedCountInGroup);
                    const groupChevron = document.createElement('i');
                    groupChevron.className = 'fa fa-chevron-down category-filter-chevron';
                    groupSummary.append(label, groupCount, groupChevron);
                    const chips = document.createElement('div');
                    chips.className = 'category-filter-chips';
                    group.values.forEach(value => {
                        const selected = (this.activeTestFilters[group.key] || []).includes(value);
                        const chip = document.createElement('button');
                        chip.className = `category-filter-chip${selected ? ' active' : ''}`;
                        chip.type = 'button';
                        chip.dataset.categoryFilter = '';
                        chip.dataset.category = group.key;
                        chip.dataset.value = value;
                        chip.setAttribute('aria-pressed', String(selected));
                        const icon = document.createElement('i');
                        icon.className = `fa ${this.getCategoryIcon(group.key, value)}`;
                        icon.setAttribute('aria-hidden', 'true');
                        const text = document.createElement('span');
                        text.textContent = this.formatTestCategoryLabel(group.key, value);
                        chip.append(icon, text);
                        chips.appendChild(chip);
                    });
                    row.append(groupSummary, chips);
                    content.appendChild(row);
                });
                container.appendChild(content);
            },

            toggleTestCategoryFilter(category, value) {
                const selected = new Set(this.activeTestFilters[category] || []);
                if (selected.has(value)) selected.delete(value);
                else selected.add(value);
                if (selected.size) this.activeTestFilters[category] = Array.from(selected);
                else delete this.activeTestFilters[category];

                document.querySelectorAll('#test-category-filters [data-category-filter]').forEach(button => {
                    const isSelected = (this.activeTestFilters[button.dataset.category] || []).includes(button.dataset.value);
                    button.classList.toggle('active', isSelected);
                    button.setAttribute('aria-pressed', String(isSelected));
                });
                const clearButton = document.querySelector('[data-clear-category-filters]');
                if (clearButton) clearButton.hidden = !Object.values(this.activeTestFilters).some(values => values.length);
                const activeCount = Object.values(this.activeTestFilters).reduce((count, values) => count + values.length, 0);
                const panelCount = document.querySelector('#test-category-filters > summary .category-filter-count');
                if (panelCount) panelCount.textContent = String(activeCount);
                document.querySelectorAll('[data-category-filter-group]').forEach(group => {
                    const countElement = group.querySelector(':scope > summary .category-filter-count');
                    if (countElement) {
                        countElement.textContent = String((this.activeTestFilters[group.dataset.categoryFilterGroup] || []).length);
                    }
                });
                this.filterTestSelector();
            },

            clearTestCategoryFilters() {
                this.activeTestFilters = {};
                document.querySelectorAll('#test-category-filters [data-category-filter]').forEach(button => {
                    button.classList.remove('active');
                    button.setAttribute('aria-pressed', 'false');
                });
                const clearButton = document.querySelector('[data-clear-category-filters]');
                if (clearButton) clearButton.hidden = true;
                const panelCount = document.querySelector('#test-category-filters > summary .category-filter-count');
                if (panelCount) panelCount.textContent = '0';
                document.querySelectorAll('[data-category-filter-group]').forEach(group => {
                    const countElement = group.querySelector(':scope > summary .category-filter-count');
                    if (countElement) countElement.textContent = '0';
                });
                this.filterTestSelector();
            },

            filterTestSelector() {
                const list = document.getElementById('test-selector-list');
                const search = document.getElementById('test-search');
                if (!list || !search) return;

                const queryText = search.value.trim().toLowerCase();
                const cards = Array.from(list.querySelectorAll('.test-card'));
                const testsById = new Map(this.tests.map(test => [test.id, test]));
                const activeFilters = Object.entries(this.activeTestFilters)
                    .filter(([, values]) => values.length);
                const selectedSubjects = this.activeTestFilters.subjects || [];
                cards.sort((a, b) => {
                    if (selectedSubjects.length === 1) {
                        const selectedSubject = selectedSubjects[0];
                        const priority = card => {
                            const subjects = this.getTestCategoryValues(testsById.get(card.dataset.testId), 'subjects');
                            if (!subjects.includes(selectedSubject)) return 2;
                            return subjects.length === 1 ? 0 : 1;
                        };
                        const subjectPriority = priority(a) - priority(b);
                        if (subjectPriority) return subjectPriority;
                    }
                    return Number(a.dataset.defaultOrder) - Number(b.dataset.defaultOrder);
                });
                cards.forEach(card => list.appendChild(card));
                let visibleCount = 0;
                cards.forEach(card => {
                    const matchesSearch = !queryText || (card.dataset.search || '').includes(queryText);
                    const matchesStatus = this.testStatusFilter === 'all' || card.dataset.status === this.testStatusFilter;
                    const test = testsById.get(card.dataset.testId);
                    const matchesCategories = activeFilters.every(([category, values]) => {
                        const testValues = this.getTestCategoryValues(test, category);
                        return values.some(value => testValues.includes(value));
                    });
                    const matches = matchesSearch && matchesStatus && matchesCategories;
                    card.classList.toggle('hidden', !matches);
                    if (matches) visibleCount++;
                });

                let emptyMessage = list.querySelector('.test-search-empty');
                if (cards.length && !visibleCount) {
                    if (!emptyMessage) {
                        emptyMessage = this.createTestEmptyState('No tests in this category yet');
                        list.appendChild(emptyMessage);
                    }
                } else if (emptyMessage && cards.length) {
                    emptyMessage.remove();
                }
            },

            createTestEmptyState(message) {
                const emptyState = document.createElement('div');
                emptyState.className = 'test-search-empty';
                const icon = document.createElement('i');
                icon.className = 'fa fa-folder-open';
                icon.setAttribute('aria-hidden', 'true');
                const heading = document.createElement('strong');
                heading.textContent = message;
                const detail = document.createElement('span');
                detail.textContent = 'Try another filter, or clear your search to see all available tests.';
                const showAllButton = document.createElement('button');
                showAllButton.className = 'btn btn-ghost';
                showAllButton.type = 'button';
                showAllButton.textContent = 'Show All Tests';
                showAllButton.onclick = () => this.showAllTests();
                emptyState.append(icon, heading, detail, showAllButton);
                return emptyState;
            },

            showAllTests() {
                const search = document.getElementById('test-search');
                if (search) search.value = '';
                this.clearTestCategoryFilters();
                this.filterTestStatus('all');
            },

            filterTestStatus(status) {
                const validStatuses = ['all', 'new', 'in-progress', 'completed'];
                if (!validStatuses.includes(status)) return;
                this.testStatusFilter = status;
                document.querySelectorAll('.dashboard-filter').forEach(button => {
                    const isActive = button.dataset.statusFilter === status;
                    button.classList.toggle('active', isActive);
                    button.setAttribute('aria-pressed', String(isActive));
                });
                this.filterTestSelector();
            },

            updateDashboardFilterCounts(counts) {
                Object.entries(counts).forEach(([status, count]) => {
                    const element = document.getElementById(`test-count-${status}`);
                    if (element) element.textContent = String(count);
                });
                const completedCount = document.getElementById('dashboard-completed-count');
                if (completedCount && counts.completed !== undefined) {
                    completedCount.textContent = String(counts.completed);
                }
            },

            updateInstructionMeta(test) {
                const description = document.getElementById('selected-test-meta');
                const syllabus = document.getElementById('selected-test-syllabus');
                if (description) {
                    description.innerText = test?.description || 'Review the instructions before starting.';
                }
                if (syllabus) {
                    const syllabusText = this.formatTestFacet(test?.syllabus);
                    syllabus.textContent = syllabusText ? `Syllabus: ${syllabusText}` : '';
                    syllabus.classList.toggle('hidden', !syllabusText);
                }
            },

            async renderTestSelector(skipLoad = false) {
                const list = document.getElementById('test-selector-list');
                if (!list) return;
                if (!skipLoad && this.tests.length === 0) {
                    await this.loadTests();
                    return;
                }
                list.innerHTML = '';
                this.updateDashboardHeader();

                const visibleTests = this.tests.filter(test => this.isTestVisible(test));
                this.renderTestCategoryFilters(visibleTests);
                if (!visibleTests.length) {
                    this.updateDashboardFilterCounts({ all: 0, new: 0, 'in-progress': 0, completed: 0 });
                    list.appendChild(this.createTestEmptyState('No tests in this category yet'));
                    return;
                }

                visibleTests.sort((a, b) => (a.order || 0) - (b.order || 0));
                const statuses = await Promise.all(visibleTests.map(async (test) => {
                    if (!this.state.userEmail) {
                        return { test, hasResult: false, hasSession: false, hasPendingResult: false };
                    }
                    const hasLocalSession = !!localStorage.getItem(`neet_state_${this.state.userEmail}_${test.id}`);
                    const hasLocalPendingResult = !!this.getPendingResult(this.state.userEmail, test.id);
                    if (!navigator.onLine) {
                        return {
                            test,
                            hasResult: false,
                            hasSession: hasLocalSession,
                            hasPendingResult: hasLocalPendingResult
                        };
                    }
                    const [resultDoc, sessionDoc] = await Promise.all([
                        this.fetchResult(this.state.userEmail, test.id),
                        this.fetchSession(`${this.state.userEmail}_${test.id}`)
                    ]);
                    let hasResult = !!resultDoc;
                    const pendingResult = !hasResult
                        ? this.getPendingResult(this.state.userEmail, test.id)
                        : null;
                    if (pendingResult) {
                        try {
                            await this.withTimeout(
                                this.persistResult(pendingResult),
                                10000,
                                'Pending result upload timed out.'
                            );
                            hasResult = true;
                            try {
                                await this.deleteSessionForTest(this.state.userEmail, test.id);
                                localStorage.removeItem(`neet_state_${this.state.userEmail}_${test.id}`);
                            } catch (error) {
                                console.warn('Pending result uploaded, but saved session cleanup failed:', error);
                            }
                        } catch (error) {
                            console.warn('Pending result could not be uploaded yet:', error);
                        }
                    }
                    return {
                        test,
                        hasResult,
                        hasSession: !!sessionDoc,
                        hasPendingResult: !!pendingResult && !hasResult
                    };
                }));

                list.innerHTML = '';
                const counts = { all: statuses.length, new: 0, 'in-progress': 0, completed: 0 };
                statuses.forEach(({ hasResult, hasSession, hasPendingResult }) => {
                    if (hasResult) counts.completed++;
                    else if (hasSession || hasPendingResult) counts['in-progress']++;
                    else counts.new++;
                });
                this.updateDashboardFilterCounts(counts);

                statuses.forEach(({ test, hasResult, hasSession, hasPendingResult }, index) => {
                    const card = document.createElement('div');
                    card.className = 'test-card';
                    card.dataset.testId = String(test.id);
                    card.dataset.defaultOrder = String(index);
                    const actionLabel = hasResult ? 'View Result' : hasPendingResult ? 'Retry Save' : hasSession ? 'Resume' : 'Start';
                    const titleText = test.title || 'Untitled Test';
                    const tagText = this.formatTestFacet(this.getTestCategoryValues(test, 'tags')
                        .map(value => this.formatTestCategoryLabel('tags', value)));
                    const syllabusValues = Array.from(new Set([
                        ...this.getTestCategoryValues(test, 'chapters'),
                        ...this.getTestCategoryValues(test, 'syllabus')
                    ]));
                    const syllabusText = this.formatTestFacet(syllabusValues
                        .map(value => this.formatTestCategoryLabel('chapters', value)));
                    const statusText = hasResult ? 'Completed' : hasPendingResult ? 'Submission Pending' : hasSession ? 'In Progress' : 'New';
                    const statusClass = hasResult ? 'completed' : hasPendingResult || hasSession ? 'in-progress' : 'new';
                    const questionCount = test.questions?.length || test.questionCount || 0;
                    const subjectValues = this.getTestCategoryValues(test, 'subjects');
                    const subjectNames = subjectValues.length
                        ? subjectValues.map(subject => this.formatTestCategoryLabel('subjects', subject)).join(', ')
                        : 'N/A';
                    const subjectScopeLabel = subjectValues.length === 1
                        ? `${this.formatTestCategoryLabel('subjects', subjectValues[0])}-only test`
                        : subjectValues.length > 1 ? 'Mixed-subject test' : '';

                    const categorySearch = [
                        'subjects', 'targetClasses', 'testScopes', 'duration', 'questionSets',
                        'sources', 'difficulty', 'chapters', 'tags'
                    ].flatMap(category => this.getTestCategoryValues(test, category)
                        .map(value => this.formatTestCategoryLabel(category, value)))
                        .join(' ');
                    card.dataset.search = [titleText, test.description || '', tagText, syllabusText, categorySearch].join(' ').toLowerCase();
                    card.dataset.status = statusClass;

                    const details = document.createElement('div');
                    details.className = 'test-card-details';
                    const statusRow = document.createElement('div');
                    statusRow.className = 'test-status-row';
                    const statusBadge = document.createElement('span');
                    statusBadge.className = `test-status ${statusClass}`;
                    const statusIcon = document.createElement('i');
                    statusIcon.className = `fa ${hasResult ? 'fa-circle-check' : hasSession || hasPendingResult ? 'fa-pause-circle' : 'fa-circle-plus'}`;
                    statusIcon.setAttribute('aria-hidden', 'true');
                    statusIcon.style.marginRight = '6px';
                    statusBadge.textContent = statusText;
                    statusBadge.prepend(statusIcon);
                    statusRow.appendChild(statusBadge);
                    if (test.isSample === true) {
                        const sampleBadge = document.createElement('span');
                        sampleBadge.className = 'test-status sample';
                        const sampleIcon = document.createElement('i');
                        sampleIcon.className = 'fa fa-star';
                        sampleIcon.setAttribute('aria-hidden', 'true');
                        sampleIcon.style.marginRight = '6px';
                        sampleBadge.textContent = 'Sample';
                        sampleBadge.prepend(sampleIcon);
                        statusRow.appendChild(sampleBadge);
                    }
                    const title = document.createElement('h3');
                    title.className = 'test-card-title';
                    title.textContent = titleText;
                    const description = document.createElement('div');
                    description.className = 'test-card-description';
                    description.textContent = test.description || 'No description available.';
                    const meta = document.createElement('div');
                    meta.className = 'test-card-meta';
                    [
                        ['fa-list-ol', `Questions: ${questionCount}`],
                        ['fa-clock', `Duration: ${test.timeLimit || 180} min`],
                        ['fa-book-open', `Subjects: ${subjectNames}`]
                    ].forEach(([iconClass, label]) => {
                        const badge = document.createElement('span');
                        badge.className = 'test-meta-badge';
                        const icon = document.createElement('i');
                        icon.className = `fa ${iconClass}`;
                        icon.setAttribute('aria-hidden', 'true');
                        badge.append(icon, document.createTextNode(label));
                        meta.appendChild(badge);
                    });
                    details.append(statusRow, title, description, meta);

                    if (tagText || syllabusText || subjectScopeLabel) {
                        const tags = document.createElement('div');
                        tags.className = 'test-tags';
                        if (subjectScopeLabel) {
                            const subjectScope = document.createElement('span');
                            subjectScope.className = 'test-tag';
                            subjectScope.textContent = subjectScopeLabel;
                            tags.appendChild(subjectScope);
                        }
                        if (tagText) {
                            const tag = document.createElement('span');
                            tag.className = 'test-tag';
                            tag.textContent = `Tag: ${tagText}`;
                            tags.appendChild(tag);
                        }
                        if (syllabusText) {
                            const syllabus = document.createElement('span');
                            syllabus.className = 'test-tag';
                            syllabus.textContent = `Syllabus: ${syllabusText}`;
                            tags.appendChild(syllabus);
                        }
                        details.appendChild(tags);
                    }

                    const actions = document.createElement('div');
                    actions.className = 'test-card-actions';
                    const selectButton = document.createElement('button');
                    selectButton.className = 'btn btn-primary';
                    selectButton.textContent = actionLabel;
                    selectButton.onclick = () => hasPendingResult
                        ? this.retryPendingResult(this.state.userEmail, test.id, true)
                        : hasSession && !hasResult
                            ? this.resumeTest(test.id)
                            : this.selectTest(test.id);
                    actions.appendChild(selectButton);
                    card.append(details, actions);
                    list.appendChild(card);
                });
                this.filterTestSelector();
            },

            async startMistakeRetry(preferredMistakeId = null) {
                const user = auth.currentUser;
                if (!user?.email) {
                    this.notify('Log in to load your saved mistakes.', 'info');
                    return;
                }
                try {
                    if (!this.tests.length) await this.loadTests();
                    const email = user.email.trim().toLowerCase();
                    const profileSnapshot = await getDoc(doc(db, 'students', email));
                    const profile = profileSnapshot.exists() ? profileSnapshot.data() : {};
                    const completedIds = new Set([
                        ...(Array.isArray(profile.mistakeHistory) ? profile.mistakeHistory : []),
                        ...this.readPracticeHistory('mistakes').map(entry => entry.id)
                    ].filter(id => typeof id === 'string'));
                    const savedMistakes = Array.isArray(profile.mistakes)
                        ? profile.mistakes.filter(id => typeof id === 'string' && !completedIds.has(id))
                        : [];
                    if (!savedMistakes.length) {
                        if (completedIds.size) {
                            this.notify('No active mistakes remain. Previously corrected questions are in Mistake History.', 'success');
                            this.historySection = 'mistakes';
                            this.showPage('history-page');
                            return;
                        }
                        this.notify('Your Mistake Vault is empty. Incorrect and unanswered mock-test questions will appear here.', 'info');
                        return;
                    }

                    const mistakeIds = new Set(savedMistakes.filter(id => typeof id === 'string'));
                    const seenMistakeIds = new Set();
                    const items = [];
                    this.tests.forEach(test => {
                        (Array.isArray(test.questions) ? test.questions : []).forEach((question, questionIndex) => {
                            const id = this.mistakeQuestionId(test.id, question, questionIndex);
                            if (mistakeIds.has(id) && !seenMistakeIds.has(id)) {
                                seenMistakeIds.add(id);
                                items.push({ id, question, test, questionIndex });
                            }
                        });
                    });
                    if (!items.length) {
                        this.notify('Saved mistake questions are not available in the currently loaded tests.', 'info');
                        return;
                    }

                    if (preferredMistakeId) {
                        items.sort((left, right) => Number(right.id === preferredMistakeId) - Number(left.id === preferredMistakeId));
                    }
                    this.mistakeQuiz = { items, index: 0, selectedOption: null, checked: false, correct: 0 };
                    this.showPage('mistake-quiz-page');
                    this.renderMistakeQuizQuestion();
                } catch (error) {
                    console.error('Could not load the Mistake Vault:', error);
                    this.notifyError(error, 'Could not load your saved mistakes. Reconnect and try again.');
                }
            },

            renderMistakeQuizQuestion() {
                const quiz = this.mistakeQuiz;
                const content = document.getElementById('mistake-quiz-content');
                if (!content || !quiz) return;
                const item = quiz.items[quiz.index];
                if (!item) {
                    const allCorrected = quiz.correct === quiz.items.length;
                    content.innerHTML = `
                        <div style="text-align:center;">
                            <h2 class="page-title">Mistake review complete</h2>
                            <p class="page-subtitle">${quiz.correct} correct out of ${quiz.items.length} questions.</p>
                            <p class="page-subtitle">Correctly answered questions moved to Mistake History and will not repeat in your practice queue.</p>
                            <button id="mistake-quiz-again" class="btn btn-primary" type="button">${allCorrected ? 'View Mistake History' : 'Retry Remaining Mistakes'}</button>
                        </div>`;
                    content.querySelector('#mistake-quiz-again').addEventListener('click', () => {
                        if (allCorrected) {
                                this.historySection = 'mistakes';
                            this.showPage('history-page');
                        } else {
                            void this.startMistakeRetry();
                        }
                    });
                    return;
                }

                const question = item.question;
                content.innerHTML = `
                    <div class="page-subtitle">Question ${quiz.index + 1} of ${quiz.items.length} · ${item.test.title || 'Mock test'}</div>
                    <div id="mistake-quiz-question" style="margin-top:14px;">${this.getQuestionContentMarkup(question)}</div>
                    <div id="mistake-quiz-image"></div>
                    <div id="mistake-quiz-options"></div>
                    <div id="mistake-quiz-feedback" class="page-subtitle" role="status" style="margin-top:14px;"></div>
                    <div id="mistake-quiz-solution" hidden style="margin-top:12px;padding:14px;border-radius:10px;background:#f4f9ff;"></div>
                    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px;">
                        <button id="mistake-quiz-action" class="btn btn-primary" type="button">${quiz.checked ? 'Next question' : 'Check answer'}</button>
                    </div>`;

                const imageSources = this.getDoubtQuestionImageSources(question, item.test, item.questionIndex);
                if (imageSources.length) {
                    const image = document.createElement('img');
                    image.alt = `Question ${item.questionIndex + 1} figure`;
                    image.className = 'question-image';
                    image.style.maxWidth = '100%';
                    document.getElementById('mistake-quiz-image').appendChild(image);
                    this.setImageSourceFallback(image, imageSources);
                }

                const options = document.getElementById('mistake-quiz-options');
                (Array.isArray(question.options) ? question.options : []).forEach((option, optionIndex) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'mistake-quiz-option';
                    button.classList.toggle('selected', quiz.selectedOption === optionIndex);
                    button.classList.toggle('correct', quiz.checked && optionIndex === question.correct);
                    button.classList.toggle('incorrect', quiz.checked && quiz.selectedOption === optionIndex && !quiz.wasCorrect);
                    button.disabled = quiz.checked;
                    button.setAttribute('aria-pressed', String(quiz.selectedOption === optionIndex));
                    const optionText = typeof option === 'string' ? option : String(option?.text || '');
                    button.textContent = `${optionIndex + 1}. ${optionText}`;
                    button.addEventListener('click', () => {
                        quiz.selectedOption = optionIndex;
                        this.renderMistakeQuizQuestion();
                    });
                    options.appendChild(button);
                    const optionImage = typeof option === 'object' && option
                        ? option.image || option.img || option.imageUrl
                        : '';
                    const optionImageSources = this.getStorageImageCandidates(optionImage, item.test);
                    if (optionImageSources.length) {
                        const image = document.createElement('img');
                        image.alt = `Option ${optionIndex + 1} figure`;
                        image.className = 'option-image';
                        image.style.maxWidth = 'min(100%, 320px)';
                        button.appendChild(image);
                        this.setImageSourceFallback(image, optionImageSources);
                    }
                });
                this.renderMath(document.getElementById('mistake-quiz-question'));
                this.renderMath(options);
                if (quiz.checked) {
                    const feedback = document.getElementById('mistake-quiz-feedback');
                    feedback.textContent = quiz.wasCorrect ? 'Correct!' : `Not quite. Correct answer: ${Number(question.correct) + 1}.`;
                    const solution = document.getElementById('mistake-quiz-solution');
                    if (question.explanation || question.ncert_ref) {
                        solution.hidden = false;
                        if (question.explanation) {
                            const explanation = document.createElement('p');
                            explanation.textContent = String(question.explanation);
                            solution.appendChild(explanation);
                        }
                        if (question.ncert_ref) {
                            const reference = document.createElement('p');
                            reference.style.marginTop = '8px';
                            reference.textContent = `NCERT reference: ${String(question.ncert_ref)}`;
                            solution.appendChild(reference);
                        }
                        this.renderMath(solution);
                    }
                }
                const actionButton = document.getElementById('mistake-quiz-action');
                actionButton.addEventListener('click', async () => {
                    if (quiz.checked) {
                        quiz.index++;
                        quiz.selectedOption = null;
                        quiz.checked = false;
                    } else if (quiz.selectedOption === null) {
                        this.notify('Choose an answer before checking it.', 'info');
                        return;
                    } else {
                        quiz.wasCorrect = quiz.selectedOption === question.correct;
                        quiz.checked = true;
                        if (quiz.wasCorrect) {
                            quiz.correct++;
                            actionButton.disabled = true;
                            await this.completeMistakeRetry(item.id);
                        }
                    }
                    this.renderMistakeQuizQuestion();
                });
            },

            async completeMistakeRetry(mistakeId) {
                this.recordPracticeHistory('mistakes', mistakeId);
                const user = auth.currentUser;
                if (!user?.email) {
                    this.notify("Your correction is saved in this device's Mistake History. Sign in to sync it.", 'info');
                    return;
                }
                try {
                    await setDoc(doc(db, 'students', user.email.toLowerCase()), {
                        mistakes: arrayRemove(mistakeId),
                        mistakeHistory: arrayUnion(mistakeId)
                    }, { merge: true });
                } catch (error) {
                    console.error('Could not sync the corrected mistake:', error);
                    this.notifyError(error, 'The question is in local history, but could not be removed from your synced Mistake Vault.');
                }
            },

            async retryMistakeFromHistory(mistakeId) {
                const user = auth.currentUser;
                if (!user?.email) {
                    this.notify('Sign in before retrying a completed mistake.', 'info');
                    return;
                }
                try {
                    await setDoc(doc(db, 'students', user.email.toLowerCase()), {
                        mistakes: arrayUnion(mistakeId),
                        mistakeHistory: arrayRemove(mistakeId)
                    }, { merge: true });
                    this.removePracticeHistory('mistakes', mistakeId);
                    await this.startMistakeRetry(mistakeId);
                } catch (error) {
                    console.error('Could not reopen the mistake for practice:', error);
                    this.notifyError(error, 'Could not move this question back to your Mistake Vault.');
                }
            },

            async returnFromMistakeRetry() {
                this.mistakeQuiz = null;
                this.showPage('test-selector-page');
                await this.renderTestSelector();
            },

            async selectTest(testId) {
                const test = this.tests.find(t => t.id === testId);
                if (!test) return;
                this.isResumingTest = false;
                this.selectedTest = test;
                let existingResult = null;
                try {
                    existingResult = await this.fetchResult(this.state.userEmail, testId);
                } catch (error) {
                    console.warn('Could not check the saved test result:', error);
                    if (navigator.onLine) {
                        this.notifyError(error, 'Could not verify whether this test was already completed.');
                        return;
                    }
                    this.notify('You are offline. Test completion status cannot be verified until you reconnect.', 'info');
                }
                if (existingResult) {
                    this.questions = Array.isArray(test.questions) ? test.questions : [];
                    this.state.testId = testId;
                    this.state.isSubmitted = true;
                    await this.showResultAnalytics({ ...existingResult, testId });
                    return;
                }
                this.setupTestFromDefinition(test);
                this.showPage('instructions-page');
            },

            async resumeTest(testId) {
                const email = this.state.userEmail || document.getElementById('login-email').value;
                if (!email) {
                    this.notify('Please log in first to resume a test.', 'info');
                    return;
                }
                let session = null;
                const localSession = localStorage.getItem(`neet_state_${email}_${testId}`);
                if (localSession) {
                    try {
                        session = { state: JSON.parse(localSession) };
                    } catch (error) {
                        console.error('Could not restore the locally saved test session:', error);
                    }
                }
                if (!session) {
                    try {
                        session = await this.fetchSession(`${email}_${testId}`);
                    } catch (error) {
                        this.notifyError(error, 'Could not load the saved test session. Reconnect and try again.');
                        return;
                    }
                }
                if (!session || !session.state) {
                    this.notify('No saved session was found for this test. Start a new attempt.', 'info');
                    return;
                }
                const test = this.tests.find(t => t.id === testId);
                if (!test) return;
                this.selectedTest = test;
                this.selectedTest.imageFolder = this.normalizeStorageFolder(test.imageFolder || test.imagePath || test.id || '');
                const profileState = {
                    userEmail: this.state.userEmail,
                    userDisplayName: this.state.userDisplayName,
                    userDOB: this.state.userDOB,
                    userMobile: this.state.userMobile,
                    userClass: this.state.userClass,
                    userPhotoUrl: this.state.userPhotoUrl,
                    profileComplete: this.state.profileComplete
                };
                this.state = { ...this.state, ...session.state, ...profileState };
                this.state.userEmail = email;
                this.state.testId = testId;
                if (this.state.isSubmitted) {
                    let savedResult = this.getPendingResult(email, testId);
                    if (!savedResult) {
                        try {
                            savedResult = JSON.parse(localStorage.getItem(this.resultRouteKey(email, testId)) || 'null')?.resultData || null;
                        } catch (error) {
                            console.error('Could not restore the cached result:', error);
                        }
                    }
                    if (!savedResult && navigator.onLine) {
                        try {
                            savedResult = await this.fetchResult(email, testId);
                        } catch (error) {
                            this.notifyError(error, 'Could not load the saved result for this submitted test.');
                            return;
                        }
                    }
                    if (savedResult) {
                        this.questions = Array.isArray(test.questions) ? test.questions : [];
                        await this.showResultAnalytics({ ...savedResult, email, testId });
                        return;
                    }
                    this.notify('This attempt was already submitted. Open its saved result from the dashboard.', 'info');
                    return;
                }
                this.state.offlineTestPhase = Number(this.state.timeLeft) > 0 ? 'active' : 'awaiting-submit';
                this.isResumingTest = true;
                this.questions = Array.isArray(test.questions) ? test.questions : [];
                this.restoreSessionFromState();
                this.showPage('instructions-page');
            },

            setupTestFromDefinition(test) {
                this.questions = Array.isArray(test.questions) ? test.questions : [];
                this.isResumingTest = false;
                this.state.currentIndex = 0;
                this.state.responses = {};
                this.state.questionTimesSec = {};
                this.state.activeQuestionStartedAt = null;
                this.state.testStartedAt = null;
                this.state.tabSwitches = 0;
                this.state.tabSwitchTrackingAvailable = true;
                this.state.timeLeft = (test.timeLimit || 180) * 60;
                this.state.imageScale = 0.5;
                this.state.isSubmitted = false;
                this.state.offlineTestPhase = 'waiting';
                this.state.testId = test.id;
                this.selectedTest.imageFolder = this.normalizeStorageFolder(test.imageFolder || test.imagePath || test.id || '');
                this.selectedTest.sections = this.getSubjectRanges().map(r => r.subject.charAt(0).toUpperCase() + r.subject.slice(1));
                this.subjectRanges = this.getSubjectRanges();
                this.state.responses = this.questions.reduce((acc, q, idx) => {
                    acc[idx] = { option: null, status: 'not-visited', confidence: '', choiceTimeline: '' };
                    return acc;
                }, {});
                const title = document.getElementById('selected-test-title');
                if (title) title.innerText = test.title || 'Test Instructions';
                this.updateInstructionMeta(test);
                this.renderSubjectTabs();
            },

            restoreSessionFromState() {
                if (!this.state.questionTimesSec || typeof this.state.questionTimesSec !== 'object') {
                    this.state.questionTimesSec = {};
                }
                Object.entries(this.state.responses || {}).forEach(([index, response]) => {
                    if (response && Number.isFinite(Number(response.timeSpentSec)) &&
                        !Object.prototype.hasOwnProperty.call(this.state.questionTimesSec, index)) {
                        this.state.questionTimesSec[index] = Math.max(0, Number(response.timeSpentSec));
                    }
                });
                const activeStartedAt = Number(this.state.activeQuestionStartedAt);
                this.state.activeQuestionStartedAt = Number.isFinite(activeStartedAt) && activeStartedAt > 0
                    ? activeStartedAt
                    : null;
                const title = document.getElementById('selected-test-title');
                if (title) title.innerText = this.selectedTest?.title || 'Test Instructions';
                this.updateInstructionMeta(this.selectedTest);
                this.subjectRanges = this.getSubjectRanges();
                this.renderSubjectTabs();
            },

            async fetchSession(sessionId) {
                const sessionRef = doc(db, "sessions", sessionId);
                const sessionSnap = await getDoc(sessionRef);
                return sessionSnap.exists() ? sessionSnap.data() : null;
            },

            async fetchResult(email, testId) {
                if (!testId) return null;
                const resultRef = doc(db, "results", this.resultDocumentId(email, testId));
                const resultSnap = await getDoc(resultRef);
                return resultSnap.exists() ? resultSnap.data() : null;
            },

            resultDocumentId(email, testId) {
                return `${String(email || '').trim().toLowerCase()}_${testId}`;
            },

            pendingResultKey(email, testId) {
                return `neet_pending_result_${String(email || '').trim().toLowerCase()}_${testId}`;
            },

            getPendingResult(email, testId) {
                const pending = localStorage.getItem(this.pendingResultKey(email, testId));
                if (!pending) {
                    return this.pendingResultData?.email === email && this.pendingResultData?.testId === testId
                        ? this.pendingResultData
                        : null;
                }
                try {
                    return JSON.parse(pending);
                } catch (error) {
                    console.error('Could not read the saved pending result:', error);
                    localStorage.removeItem(this.pendingResultKey(email, testId));
                    return null;
                }
            },

            async persistResult(resultData) {
                const user = auth.currentUser;
                if (!user) throw new Error('You must be signed in to save a test result.');
                const email = String(user.email || resultData.email || '').trim().toLowerCase();
                if (!email) throw new Error('A signed-in email is required to save a test result.');
                const { mistakeIds = [], ...savedResultData } = resultData;
                const award = this.calculateTestXp(resultData);
                const resultRef = doc(db, 'results', this.resultDocumentId(email, resultData.testId));
                const profileRef = doc(db, 'students', email);
                const uniqueMistakeIds = Array.isArray(mistakeIds)
                    ? Array.from(new Set(mistakeIds.filter(id => typeof id === 'string' && id)))
                    : [];
                const progressResult = await runTransaction(db, async transaction => {
                    const resultSnapshot = await transaction.get(resultRef);
                    const profileSnapshot = await transaction.get(profileRef);
                    const previousResult = resultSnapshot.exists() ? resultSnapshot.data() : {};
                    const awardAlreadyApplied = previousResult.xpAwarded === true;
                    const currentProgress = this.normalizeUserProgress(
                        profileSnapshot.exists() ? profileSnapshot.data() : {}
                    );
                    const nextXp = currentProgress.totalXp + (awardAlreadyApplied ? 0 : award.xpEarned);
                    const nextCleanAttempts = currentProgress.cleanAttempts +
                        (!awardAlreadyApplied && award.cleanAttempt ? 1 : 0);
                    const unlockedThemes = new Set(currentProgress.unlockedThemes);
                    if (nextXp >= 750) unlockedThemes.add('scrubs-green');
                    if (nextXp >= 3000) unlockedThemes.add('ot-midnight');
                    const nextProgress = this.normalizeUserProgress({
                        totalXp: nextXp,
                        cleanAttempts: nextCleanAttempts,
                        unlockedThemes: Array.from(unlockedThemes)
                    });
                    const resultWithOwner = {
                        ...savedResultData,
                        email,
                        uid: user.uid,
                        baseXp: award.baseXp,
                        slotBonus: award.slotBonus,
                        cleanAttemptBonus: award.cleanAttemptBonus,
                        xpEarned: award.xpEarned,
                        xpAwarded: true
                    };
                    const profileUpdate = {
                        totalXp: nextProgress.totalXp,
                        cleanAttempts: nextProgress.cleanAttempts,
                        unlockedThemes: nextProgress.unlockedThemes
                    };
                    if (uniqueMistakeIds.length) {
                        profileUpdate.mistakes = arrayUnion(...uniqueMistakeIds);
                        if (!awardAlreadyApplied) {
                            profileUpdate.mistakeHistory = arrayRemove(...uniqueMistakeIds);
                        }
                    }
                    transaction.set(profileRef, profileUpdate, { merge: true });
                    transaction.set(resultRef, resultWithOwner);
                    return { progress: nextProgress, result: resultWithOwner, clearMistakeHistory: !awardAlreadyApplied };
                });
                this.setUserProgress(progressResult.progress);
                if (progressResult.clearMistakeHistory) {
                    this.removePracticeHistory('mistakes', uniqueMistakeIds);
                }
                if (this.pendingResultData?.email === resultData.email && this.pendingResultData?.testId === resultData.testId) {
                    this.pendingResultData = null;
                }
                try {
                    localStorage.removeItem(this.pendingResultKey(resultData.email, resultData.testId));
                } catch (error) {
                    console.warn('Could not remove the uploaded pending result from local storage:', error);
                }
            },

            async retryPendingResult(email, testId, refreshDashboard = false) {
                const pendingResult = this.getPendingResult(email, testId);
                if (!pendingResult) {
                    this.notify('No pending result was found to retry.', 'error');
                    return;
                }
                if (!navigator.onLine) {
                    if (!refreshDashboard) {
                        this.updateSubmissionProgress(90, 'Your result is saved on this device. Reconnect to upload it.', 'pending');
                    }
                    this.notify('Reconnect to the internet before retrying the result upload.', 'info');
                    return;
                }
                if (!refreshDashboard) {
                    this.updateSubmissionProgress(75, 'Retrying the server upload...', 'pending');
                }
                try {
                    await this.withTimeout(
                        this.persistResult(pendingResult),
                        10000,
                        'Result upload timed out.'
                    );
                    if (!refreshDashboard) {
                        this.updateSubmissionProgress(100, 'Your result is saved on the server.', 'complete');
                    }
                    try {
                        await this.deleteSessionForTest(email, testId);
                        localStorage.removeItem(`neet_state_${email}_${testId}`);
                    } catch (error) {
                        console.warn('Result uploaded, but saved session cleanup failed:', error);
                    }
                    this.notify('Your result was saved to the server.', 'success');
                    const retryButton = document.getElementById('retry-result-save');
                    if (retryButton) retryButton.remove();
                    if (refreshDashboard) await this.renderTestSelector();
                } catch (error) {
                    console.error('Failed to retry saving the result:', error);
                    if (!refreshDashboard) {
                        const errorCode = error?.code ? ` (${error.code})` : '';
                        this.updateSubmissionProgress(90, `Upload is still pending${errorCode}. Your locally saved result is ready to retry.`, 'pending');
                    }
                    const errorDetail = document.getElementById('result-save-error');
                    if (errorDetail) {
                        errorDetail.textContent = `Latest upload error: ${error?.code || error?.message || 'Unknown Firebase error'}`;
                    }
                    this.notifyError(error, 'The result is still waiting to upload. Please try again when connected.');
                }
            },

            async loadTestById(testId) {
                try {
                    const testRef = doc(db, "tests", testId);
                    const testSnap = await getDoc(testRef);
                    if (testSnap.exists()) {
                        return { id: testId, ...testSnap.data() };
                    }
                } catch (e) {
                    console.error('Failed to load test definition:', e);
                }
                return null;
            },

            async saveSessionToFirebase() {
                if (!this.state.userEmail || !this.state.testId || this.state.isSubmitted ||
                    this.state.offlineTestPhase === 'submitting' || !navigator.onLine) return;
                if (this.sessionSaveInProgress) return this.sessionSaveInProgress;
                const sessionId = `${this.state.userEmail}_${this.state.testId}`;
                const sessionRef = doc(db, "sessions", sessionId);
                const sessionData = {
                    email: this.state.userEmail,
                    testId: this.state.testId,
                    state: this.state,
                    lastSaved: new Date().toISOString()
                };
                this.sessionSaveInProgress = (async () => {
                    try {
                        await this.withTimeout(
                            setDoc(sessionRef, sessionData),
                            5000,
                            'Session save timed out.'
                        );
                    } catch (e) {
                        console.warn('Could not save session to Firebase:', e);
                    } finally {
                        this.sessionSaveInProgress = null;
                    }
                })();
                return this.sessionSaveInProgress;
            },

            async deleteSessionFromFirebase() {
                if (!this.state.userEmail || !this.state.testId) return;
                try {
                    await this.deleteSessionForTest(this.state.userEmail, this.state.testId);
                } catch (e) {
                    console.warn('Could not delete Firebase session', e);
                }
            },

            async deleteSessionForTest(email, testId) {
                await deleteDoc(doc(db, "sessions", `${email}_${testId}`));
            },

            computeSubjectMarks(responses) {
                const subjectScores = { physics: 0, chemistry: 0, biology: 0 };
                Object.entries(responses || {}).forEach(([index, resp]) => {
                    const q = this.questions[Number(index)];
                    const subj = (q?.subject || '').trim().toLowerCase();
                    if (!q || !subjectScores.hasOwnProperty(subj)) return;
                    if (resp.option === null || resp.option === undefined) return;
                    if (resp.option === q.correct) subjectScores[subj] += 4;
                    else subjectScores[subj] -= 1;
                });
                return subjectScores;
            },

            async withTimeout(promise, timeoutMs, message) {
                let timeoutId;
                try {
                    return await Promise.race([
                        promise,
                        new Promise((_, reject) => {
                            timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
                        })
                    ]);
                } finally {
                    clearTimeout(timeoutId);
                }
            },

            async ensureRankingData(resultData) {
                if (typeof resultData.rank === 'number' && typeof resultData.percentile === 'number' && typeof resultData.totalParticipants === 'number') {
                    return resultData;
                }
                const testId = resultData.testId || this.state.testId;
                if (!testId || !resultData.email) return resultData;
                const fresh = await this.fetchResult(resultData.email, testId);
                if (fresh) {
                    ['rank', 'percentile', 'totalParticipants', 'physicsMarks', 'chemistryMarks', 'biologyMarks']
                        .forEach(key => {
                            if (fresh[key] !== undefined) resultData[key] = fresh[key];
                        });
                }
                return resultData;
            },

            async getPeerComparisonStats() {
                return [];
            },

            renderPeerComparison(categories) {
                const container = document.getElementById('peer-comparison');
                if (!container) return;
                if (!categories.length) {
                    container.innerHTML = '<div class="peer-comparison-error" role="status">Peer comparisons are unavailable while student results are kept private.</div>';
                    return;
                }

                const participantCount = categories[0].participantCount;
                const colors = {
                    you: '#4f46e5',
                    average: '#059669',
                    topper: '#d97706'
                };
                const formatScore = value => Number.isInteger(value) ? String(value) : value.toFixed(1);
                const legend = [
                    ['Your score', colors.you],
                    ['Average', colors.average],
                    ['Topper', colors.topper]
                ].map(([label, color]) => `
                    <span><i class="peer-comparison-dot" style="--comparison-color:${color}" aria-hidden="true"></i>${label}</span>
                `).join('');

                const cards = categories.map(category => {
                    const values = [
                        { label: 'Your score', value: category.yourScore, color: colors.you },
                        { label: 'Average', value: category.average, color: colors.average },
                        { label: 'Topper', value: category.topper, color: colors.topper }
                    ];
                    const lowerBound = Math.min(0, ...values.map(item => item.value));
                    const upperBound = Math.max(category.maximum, 0, ...values.map(item => item.value));
                    const range = upperBound - lowerBound || 1;
                    const zeroPosition = ((0 - lowerBound) / range) * 100;
                    return `
                        <article class="peer-comparison-card">
                            <h4>${category.label} <span style="font-size:12px; color:var(--muted); font-weight:500;">/ ${category.maximum} marks</span></h4>
                            ${values.map(item => {
                        const valuePosition = ((item.value - lowerBound) / range) * 100;
                        const left = Math.min(zeroPosition, valuePosition);
                        const width = Math.abs(valuePosition - zeroPosition);
                        return `
                                    <div class="peer-comparison-row">
                                        <div class="peer-comparison-row-label">
                                            <span>${item.label}</span>
                                            <strong>${formatScore(item.value)} / ${category.maximum}</strong>
                                        </div>
                                        <div class="peer-comparison-track" aria-hidden="true">
                                            <span class="peer-comparison-zero" style="left:${zeroPosition}%"></span>
                                            <span class="peer-comparison-bar" style="--comparison-color:${item.color}; left:${left}%; width:${width}%"></span>
                                        </div>
                                    </div>
                                `;
                    }).join('')}
                        </article>
                    `;
                }).join('');

                container.innerHTML = `
                    <div class="peer-comparison-heading">
                        <div>
                            <h3 id="peer-comparison-title">Your score vs all students</h3>
                            <p>Compared with ${participantCount} submitted ${participantCount === 1 ? 'result' : 'results'} for this test.</p>
                        </div>
                        <div class="peer-comparison-legend" aria-label="Chart legend">${legend}</div>
                    </div>
                    <div class="peer-comparison-grid">${cards}</div>
                `;
            },

            normalizeUserProgress(profile = {}) {
                const totalXp = Number(profile.totalXp);
                const cleanAttempts = Number(profile.cleanAttempts);
                const normalizedXp = Number.isFinite(totalXp) ? Math.max(0, Math.floor(totalXp)) : 0;
                const storedThemes = Array.isArray(profile.unlockedThemes) ? profile.unlockedThemes : [];
                const unlockedThemes = ['default', ...storedThemes.filter(theme =>
                    FUTURE_DOCTOR_THEMES.some(option => option.id === theme) && theme !== 'default'
                )];
                if (normalizedXp >= 750) unlockedThemes.push('scrubs-green');
                if (normalizedXp >= 3000) unlockedThemes.push('ot-midnight');
                return {
                    totalXp: normalizedXp,
                    cleanAttempts: Number.isFinite(cleanAttempts) ? Math.max(0, Math.floor(cleanAttempts)) : 0,
                    unlockedThemes: Array.from(new Set(unlockedThemes))
                };
            },

            setUserProgress(profile) {
                this.userProgress = this.normalizeUserProgress(profile);
                this.renderRankProgressCard();
                this.renderThemeSwitcher();
            },

            getThemeStorageKey() {
                const userKey = auth.currentUser?.uid || this.state.userEmail || 'guest';
                return `neet_theme_${userKey}`;
            },

            applyTheme(themeId) {
                const theme = FUTURE_DOCTOR_THEMES.find(option => option.id === themeId);
                document.body.dataset.theme = theme ? theme.id : 'default';
            },

            renderThemeSwitcher() {
                const selector = document.getElementById('dashboard-theme-switcher');
                if (!selector) return;
                const unlocked = this.userProgress?.unlockedThemes || ['default'];
                const options = FUTURE_DOCTOR_THEMES.filter(theme => unlocked.includes(theme.id));
                selector.replaceChildren(...options.map(theme => {
                    const option = document.createElement('option');
                    option.value = theme.id;
                    option.textContent = theme.label;
                    return option;
                }));
                const activeTheme = options.some(theme => theme.id === document.body.dataset.theme)
                    ? document.body.dataset.theme
                    : 'default';
                selector.value = activeTheme;
            },

            restoreThemePreference() {
                let savedTheme = 'default';
                try {
                    savedTheme = localStorage.getItem(this.getThemeStorageKey()) || 'default';
                } catch (error) {
                    console.warn('Could not restore the saved theme preference:', error);
                }
                const unlocked = this.userProgress?.unlockedThemes || ['default'];
                this.applyTheme(unlocked.includes(savedTheme) ? savedTheme : 'default');
                this.renderThemeSwitcher();
            },

            selectTheme(themeId) {
                const theme = FUTURE_DOCTOR_THEMES.find(option => option.id === themeId);
                if (!theme || !this.userProgress.unlockedThemes.includes(themeId)) {
                    this.notify('That theme is not unlocked yet.', 'info');
                    this.renderThemeSwitcher();
                    return;
                }
                this.applyTheme(themeId);
                try {
                    localStorage.setItem(this.getThemeStorageKey(), themeId);
                } catch (error) {
                    console.error('Could not save the selected theme:', error);
                    this.notifyError(error, 'The theme changed, but could not be saved on this device.');
                }
                this.renderThemeSwitcher();
            },

            getCurrentRank(totalXp = this.userProgress.totalXp) {
                const xp = Math.max(0, Number(totalXp) || 0);
                let index = FUTURE_DOCTOR_RANKS.length - 1;
                while (index > 0 && xp < FUTURE_DOCTOR_RANKS[index].threshold) index--;
                const current = FUTURE_DOCTOR_RANKS[index];
                const next = FUTURE_DOCTOR_RANKS[index + 1] || null;
                const xpIntoRank = xp - current.threshold;
                const rankSpan = next ? next.threshold - current.threshold : 0;
                return {
                    current,
                    next,
                    progress: next && rankSpan > 0 ? Math.min(100, Math.round((xpIntoRank / rankSpan) * 100)) : 100,
                    remaining: next ? Math.max(0, next.threshold - xp) : 0
                };
            },

            renderRankProgressCard() {
                const card = document.getElementById('rank-progress-card');
                if (!card) return;
                const progress = this.getCurrentRank();
                const xp = this.userProgress?.totalXp || 0;
                card.innerHTML = `
                    <div class="rank-progress-header">
                        <div>
                            <div class="rank-progress-kicker">Future Doctor · Current Rank</div>
                            <h3 class="rank-progress-title">${progress.current.title}</h3>
                        </div>
                        <div class="rank-progress-xp">${xp.toLocaleString()} XP</div>
                    </div>
                    <div class="rank-progress-track" role="progressbar" aria-label="Progress to next rank"
                        aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.progress}">
                        <div class="rank-progress-fill" style="width:${progress.progress}%"></div>
                    </div>
                    <p class="rank-progress-next">${progress.next
                        ? `${progress.remaining.toLocaleString()} XP to ${progress.next.title}`
                        : 'Highest rank unlocked.'}</p>
                `;
            },

            isRealNeetSlot(startedAt) {
                const timestamp = typeof startedAt === 'number' ? startedAt : Date.parse(startedAt);
                if (!Number.isFinite(timestamp) || timestamp <= 0) return false;
                const started = new Date(timestamp);
                const minuteOfDay = started.getHours() * 60 + started.getMinutes();
                return minuteOfDay >= 14 * 60 && minuteOfDay <= 17 * 60 + 20;
            },

            calculateTestXp(resultData) {
                const responses = resultData.responses && typeof resultData.responses === 'object'
                    ? Object.values(resultData.responses)
                    : [];
                const responseAttempts = responses.filter(response =>
                    response && response.option !== null && response.option !== undefined
                ).length;
                const attempted = Number.isFinite(Number(resultData.attemptedCount))
                    ? Math.max(0, Math.floor(Number(resultData.attemptedCount)))
                    : responseAttempts;
                const correct = Number.isFinite(Number(resultData.correct))
                    ? Math.max(0, Math.floor(Number(resultData.correct)))
                    : 0;
                const slotBonus = resultData.slotBonus === true || this.isRealNeetSlot(resultData.testStartedAt);
                const tabSwitches = Number(resultData.tabSwitches);
                const cleanAttempt = resultData.tabSwitchTrackingAvailable !== false &&
                    Number.isInteger(tabSwitches) && tabSwitches === 0;
                const baseXp = 5 * attempted + 2 * correct;
                const slotAdjustedXp = Math.round(baseXp * (slotBonus ? 1.5 : 1));
                const cleanAttemptBonus = cleanAttempt ? 25 : 0;
                return {
                    baseXp,
                    slotBonus,
                    cleanAttemptBonus,
                    xpEarned: slotAdjustedXp + cleanAttemptBonus,
                    cleanAttempt
                };
            },

            getMaxWarnings(questionCount = this.questions.length) {
                if (questionCount <= 20) return 2;
                if (questionCount <= 90) return 3;
                return 5;
            },

            startDistractionShield() {
                this.endDistractionShield(false);
                const warningLimit = this.getMaxWarnings();
                this.pendingVisibilityWarning = false;
                if (!Number.isInteger(Number(this.state.tabSwitches)) || Number(this.state.tabSwitches) < 0) {
                    this.state.tabSwitches = 0;
                } else {
                    this.state.tabSwitches = Number(this.state.tabSwitches);
                }
                this.visibilityChangeHandler = () => {
                    if (!this.distractionTrackingActive || this.state.currentView !== 'test-interface') return;
                    if (document.hidden) {
                        this.state.tabSwitches += 1;
                        this.pendingVisibilityWarning = true;
                        void this.saveToLocal().catch(error => {
                            console.error('Could not save the distraction warning count:', error);
                            this.notifyError(error, 'Your screen-leave count could not be saved to the test session.');
                        });
                        return;
                    }
                    if (this.pendingVisibilityWarning) {
                        this.pendingVisibilityWarning = false;
                        this.notify(
                            `Exam Hall Alert: You left the test screen (${this.state.tabSwitches} / ${warningLimit} warnings).`,
                            'info'
                        );
                    }
                };
                document.addEventListener('visibilitychange', this.visibilityChangeHandler);
                this.distractionTrackingActive = true;
            },

            endDistractionShield(exitFullscreen = true) {
                if (this.visibilityChangeHandler) {
                    document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
                    this.visibilityChangeHandler = null;
                }
                this.distractionTrackingActive = false;
                this.pendingVisibilityWarning = false;
                if (exitFullscreen && document.fullscreenElement && document.exitFullscreen) {
                    try {
                        Promise.resolve(document.exitFullscreen()).catch(error => {
                            console.info('Could not exit fullscreen after leaving the test:', error);
                        });
                    } catch (error) {
                        console.info('Could not exit fullscreen after leaving the test:', error);
                    }
                }
            },

            requestTestFullscreen() {
                const request = document.documentElement?.requestFullscreen;
                if (!request) return;
                try {
                    Promise.resolve(request.call(document.documentElement)).catch(error => {
                        console.info('Fullscreen is unavailable in this browser:', error);
                    });
                } catch (error) {
                    console.info('Fullscreen is unavailable in this browser:', error);
                }
            },

            toggleTestFullscreen() {
                if (this.state.currentView !== 'test-interface') return;
                if (document.fullscreenElement && document.exitFullscreen) {
                    Promise.resolve(document.exitFullscreen()).catch(error => {
                        console.info('Could not exit fullscreen:', error);
                    });
                } else {
                    this.requestTestFullscreen();
                }
            },

            async restoreAuthenticatedUser(user) {
                const email = (user.email || '').trim().toLowerCase();
                if (!email) throw new Error('The signed-in account does not have an email address.');

                this.state.userEmail = email;
                this.state.userDisplayName = email.split('@')[0];
                this.state.profileComplete = false;
                this.neetProfile = {};
                this.setUserProgress({});
                try {
                    const profileSnap = await getDoc(doc(db, 'students', email));
                    if (profileSnap.exists()) {
                        const profile = profileSnap.data();
                        this.setUserProgress(profile);
                        this.neetProfile = profile.neetProfile && typeof profile.neetProfile === 'object' &&
                            !Array.isArray(profile.neetProfile) ? { ...profile.neetProfile } : {};
                        this.state.userDisplayName = profile.name || profile.fullName || this.state.userDisplayName;
                        this.state.userDOB = profile.dob || '';
                        this.state.userMobile = profile.mobile || '';
                        this.state.userClass = profile.className || '';
                        this.state.userPhotoUrl = profile.photoUrl || '';
                        this.state.profileComplete = !!(
                            this.state.userDisplayName &&
                            this.state.userDOB &&
                            this.state.userMobile &&
                            this.state.userClass
                        );
                    }
                } catch (error) {
                    console.warn('Could not restore profile data:', error);
                }
                this.restoreThemePreference();
                this.updateDisplayedUserName();
            },

            async login() {
                const email = document.getElementById('login-email').value.trim().toLowerCase();
                const pass = document.getElementById('login-pass').value;

                try {
                    await signInWithEmailAndPassword(auth, email, pass);
                } catch (e) {
                    this.notifyError(e, 'We could not sign you in. Check your email and password and try again.');
                    return;
                }

                this.resetUserState(true, 'login-page');
                this.state.userEmail = email;
                this.state.userDisplayName = email.split('@')[0];
                this.state.profileComplete = false;
                this.neetProfile = {};
                this.setUserProgress({});
                try {
                    const profileSnap = await getDoc(doc(db, 'students', email));
                    if (profileSnap.exists()) {
                        const profile = profileSnap.data();
                        this.setUserProgress(profile);
                        this.neetProfile = profile.neetProfile && typeof profile.neetProfile === 'object' &&
                            !Array.isArray(profile.neetProfile) ? { ...profile.neetProfile } : {};
                        this.state.userDisplayName = profile.name || profile.fullName || email.split('@')[0];
                        this.state.userDOB = profile.dob || '';
                        this.state.userMobile = profile.mobile || '';
                        this.state.userClass = profile.className || '';
                        this.state.userPhotoUrl = profile.photoUrl || '';
                        this.state.profileComplete = !!(
                            profile.name || profile.fullName
                        ) && !!profile.dob && !!profile.mobile && !!profile.className;
                    }
                } catch (e) {
                    console.warn('Could not load profile data', e);
                }
                this.restoreThemePreference();
                this.updateDisplayedUserName();
                if (this.state.profileComplete) {
                    this.showPage('test-selector-page');
                    await this.renderTestSelector();
                } else {
                    this.showPage('profile-page');
                }
            },

            async resume() {
                // No explicit resume action required. Login handles resuming.
            },

            openLogin(mode = 'login') {
                if (this.pageRoute !== 'index') {
                    const targetUrl = new URL('index.html', window.location.href);
                    targetUrl.hash = mode === 'signup' ? 'signup' : 'login';
                    window.location.assign(targetUrl.href);
                    return;
                }
                this.setAuthMode(mode);
                this.showPage('login-page');
            },

            setAuthMode(mode) {
                const isSignUp = mode === 'signup';
                document.getElementById('login-form').classList.toggle('hidden', isSignUp);
                document.getElementById('signup-box').classList.toggle('hidden', !isSignUp);
                document.getElementById('login-mode-tab').classList.toggle('active', !isSignUp);
                document.getElementById('signup-mode-tab').classList.toggle('active', isSignUp);
                document.getElementById('login-mode-tab').setAttribute('aria-selected', String(!isSignUp));
                document.getElementById('signup-mode-tab').setAttribute('aria-selected', String(isSignUp));
                document.getElementById('auth-title').innerText = isSignUp ? 'Create your account' : 'Welcome back';
                document.getElementById('auth-subtitle').innerText = isSignUp
                    ? 'Create an account to begin your NEET UG 2027 practice.'
                    : 'Sign in to access your mock tests and results.';
            },

            showSignUp() {
                this.openLogin('signup');
            },

            hideSignUp() {
                this.openLogin('login');
            },

            showLanding() {
                if (this.pageRoute !== 'index') {
                    this.navigateToAppPage('landing-page');
                    return;
                }
                this.setAuthMode('login');
                this.showPage('landing-page');
            },

            resetUserState(clearInputs, view) {
                clearInterval(this.timerId);
                this.timerId = null;
                this.endDistractionShield();
                for (let index = localStorage.length - 1; index >= 0; index--) {
                    const key = localStorage.key(index);
                    if (key && key.startsWith('neet_state_')) {
                        localStorage.removeItem(key);
                    }
                }

                this.state = {
                    userEmail: '',
                    userDisplayName: '',
                    userDOB: '',
                    userMobile: '',
                    userClass: '',
                    userPhotoUrl: '',
                    profileComplete: false,
                    currentIndex: 0,
                    testId: null,
                    responses: {},
                    questionTimesSec: {},
                    activeQuestionStartedAt: null,
                    testStartedAt: null,
                    tabSwitches: 0,
                    tabSwitchTrackingAvailable: false,
                    timeLeft: 180 * 60,
                    imageScale: 0.5,
                    questionFontSize: 18,
                    isSubmitted: false,
                    offlineTestPhase: 'idle',
                    currentView: view || this.state.currentView || 'landing-page'
                };
                this.neetProfile = {};
                this.isResumingTest = false;
                this.questions = [];
                this.selectedTest = null;
                this.flashcardsLoaded = false;
                this.flashcardsLoading = false;
                this.solvedCorrectIds = [];
                this.wrongQueueIds = [];
                this.flashcardRetryId = null;
                this.trapSpotterSolvedIds = [];
                this.trapSpotterRetryId = null;
                this.trapSpotterSession = null;
                this.mistakeQuiz = null;
                this.historySection = 'tests';
                this.doubtHistoryView = 'open';
                this.userProgress = this.normalizeUserProgress({});
                this.applyTheme('default');
                this.renderRankProgressCard();
                this.renderThemeSwitcher();
                this.testStatusFilter = 'all';
                this.activeTestFilters = {};
                this.flashcardFilters = { subject: 'all', chapter: 'all' };
                this.trapSpotterFilters = { subject: 'all', chapter: 'all' };
                this.subjectRanges = [];
                this.imagePendingLoads = 0;
                this.imageHasLoaded = false;
                this.imageRenderToken += 1;
                this.setZoomPanelVisibility(false);

                const previewCard = document.getElementById('profile-preview-card');
                if (previewCard) {
                    previewCard.innerHTML = `<div class="profile-img" style="width: 120px; height: 120px;"><i class="fa fa-user" style="font-size: 56px; color: #bbb;"></i></div><div style="text-align:center; color: var(--muted);"><div style="font-weight: 700; color: var(--navy);">Upload profile photo</div><div style="font-size: 13px; margin-top: 6px;">Your photo will appear on your test dashboard and exam screen.</div></div>`;
                }
                const profileTitle = document.getElementById('profile-page-title');
                const profileSubtitle = document.getElementById('profile-page-subtitle');
                const profileSaveButton = document.getElementById('profile-save-button');
                const neetProfileSection = document.getElementById('profile-neet-details');
                const profileProgressSection = document.getElementById('profile-progress-section');
                if (neetProfileSection) neetProfileSection.hidden = true;
                if (profileProgressSection) profileProgressSection.hidden = true;
                if (profileTitle) profileTitle.textContent = 'Create your student profile';
                if (profileSubtitle) profileSubtitle.textContent = 'Tell us a little about yourself before you begin your mock tests.';
                if (profileSaveButton) profileSaveButton.textContent = 'Save Profile & Continue';

                if (clearInputs) {
                    ['login-email', 'login-pass', 'signup-email', 'signup-pass', 'signup-pass-confirm',
                        'profile-name', 'profile-dob', 'profile-mobile', 'profile-photo-input',
                        'profile-neet-target-year', 'profile-neet-coaching', 'profile-neet-state-city',
                        'profile-neet-dream-college-name', 'profile-neet-leaderboard-alias',
                        'profile-neet-referral-other'].forEach(id => {
                            const input = document.getElementById(id);
                            if (input) input.value = '';
                        });
                    document.querySelectorAll('#profile-neet-details select').forEach(select => {
                        select.selectedIndex = 0;
                    });
                    const loginPassword = document.getElementById('login-pass');
                    if (loginPassword) loginPassword.type = 'password';
                    const passwordToggle = document.querySelector('.auth-password-toggle');
                    if (passwordToggle) {
                        passwordToggle.setAttribute('aria-label', 'Show password');
                        passwordToggle.innerHTML = '<i class="fa fa-eye"></i>';
                    }
                    const profileClass = document.getElementById('profile-class');
                    if (profileClass) profileClass.selectedIndex = 0;
                    const testSearch = document.getElementById('test-search');
                    if (testSearch) testSearch.value = '';
                    document.querySelectorAll('.dashboard-filter').forEach(button => {
                        const isAllFilter = button.dataset.statusFilter === 'all';
                        button.classList.toggle('active', isAllFilter);
                        button.setAttribute('aria-pressed', String(isAllFilter));
                    });
                    const timer = document.getElementById('timer');
                    if (timer) {
                        timer.innerText = '03:00:00';
                        timer.classList.remove('timer-warning', 'timer-critical');
                    }
                }
                this.updateDisplayedUserName();
            },

            async logout() {
                clearInterval(this.timerId);
                this.timerId = null;
                let signOutError = null;
                try {
                    await signOut(auth);
                } catch (error) {
                    signOutError = error;
                    console.error('Firebase sign out failed:', error);
                }
                this.resetUserState(true, 'landing-page');
                if (this.pageRoute === 'index') {
                    this.setAuthMode('login');
                    this.showPage('landing-page');
                } else {
                    this.navigateToAppPage('landing-page', true);
                }
                if (signOutError) {
                    this.notifyError(signOutError, 'Could not fully sign out. Please try again.');
                }
            },

            async signUp() {
                const email = document.getElementById('signup-email').value.trim().toLowerCase();
                const pass = document.getElementById('signup-pass').value;
                const confirm = document.getElementById('signup-pass-confirm').value;

                if (!email || !pass || !confirm) {
                    this.notify('Please fill in all sign-up fields.', 'error');
                    return;
                }
                if (pass !== confirm) {
                    this.notify('Passwords do not match.', 'error');
                    return;
                }
                try {
                    await createUserWithEmailAndPassword(auth, email, pass);
                    const normalizedEmail = email;
                    this.resetUserState(true, 'profile-page');
                    this.state.userEmail = normalizedEmail;
                    this.state.userDisplayName = normalizedEmail.split('@')[0];
                    this.state.profileComplete = false;
                    try {
                        await this.linkReferralForCurrentUser();
                    } catch (referralError) {
                        console.error('Account created, but referral attribution could not be saved:', referralError);
                        localStorage.removeItem(this.pendingReferralKey);
                        this.notify('Your account was created, but the referral could not be recorded.', 'info');
                    }
                    this.updateDisplayedUserName();
                    this.showPage('profile-page');
                    this.notify('Your account is ready. Complete your student profile to continue.', 'success');
                } catch (e) {
                    this.notifyError(e, 'Unable to create your account. Please try again.');
                }
            },

            previewProfilePhoto(file) {
                const previewCard = document.getElementById('profile-preview-card');
                if (!file || !previewCard) return;
                const reader = new FileReader();
                reader.onload = (event) => {
                    previewCard.innerHTML = `<img src="${event.target.result}" alt="Profile preview" /><div style="text-align:center; color: var(--muted);"><div style="font-weight: 700; color: var(--navy);">Profile photo ready</div><div style="font-size: 13px; margin-top: 6px;">This photo will appear on your test dashboard and exam screen.</div></div>`;
                };
                reader.readAsDataURL(file);
            },

            async saveProfile() {
                const name = document.getElementById('profile-name').value.trim();
                const dob = document.getElementById('profile-dob').value;
                const mobile = document.getElementById('profile-mobile').value.trim();
                const className = document.getElementById('profile-class').value;
                const photoInput = document.getElementById('profile-photo-input');
                if (!name || !dob || !mobile || !className) {
                    this.notify('Please fill in all profile fields before continuing.', 'error');
                    return;
                }
                let photoUrl = this.state.userPhotoUrl || '';
                if (photoInput?.files?.[0]) {
                    try {
                        const file = photoInput.files[0];
                        const publicId = `student_${Date.now()}_${file.name.replace(/\.[^.]+$/, '')}`;
                        const uploadResult = await this.uploadFileToCloudinary(file, publicId, 'Student_Images');
                        photoUrl = uploadResult.secure_url || uploadResult.url || '';
                    } catch (e) {
                        console.error('Profile photo upload failed', e);
                        this.notifyError(e, 'Profile photo upload failed. Please try again.');
                        return;
                    }
                }
                const neetProfileSection = document.getElementById('profile-neet-details');
                const neetProfile = neetProfileSection && !neetProfileSection.hidden
                    ? {
                        targetYear: document.getElementById('profile-neet-target-year').value.trim(),
                        preparationMode: document.getElementById('profile-neet-preparation-mode').value,
                        coachingInstitute: document.getElementById('profile-neet-coaching').value.trim(),
                        currentStage: document.getElementById('profile-neet-stage').value,
                        stateCity: document.getElementById('profile-neet-state-city').value.trim(),
                        targetScore: document.getElementById('profile-neet-target-score').value,
                        dailyStudyHours: document.getElementById('profile-neet-study-hours').value,
                        weakestSubject: document.getElementById('profile-neet-weakest-subject').value,
                        preferredTestLength: document.getElementById('profile-neet-test-length').value,
                        board: document.getElementById('profile-neet-board').value,
                        dreamCollegeCategory: document.getElementById('profile-neet-dream-college').value,
                        dreamCollegeName: document.getElementById('profile-neet-dream-college-name').value.trim(),
                        leaderboardAlias: document.getElementById('profile-neet-leaderboard-alias').value.trim(),
                        referralSource: document.getElementById('profile-neet-referral-source').value,
                        referralSourceOther: document.getElementById('profile-neet-referral-other').value.trim()
                    }
                    : this.neetProfile;
                const profileData = {
                    name,
                    dob,
                    mobile,
                    className,
                    photoUrl,
                    email: this.state.userEmail,
                    totalXp: this.userProgress.totalXp,
                    cleanAttempts: this.userProgress.cleanAttempts,
                    unlockedThemes: this.userProgress.unlockedThemes,
                    neetProfile
                };
                await setDoc(doc(db, 'students', this.state.userEmail), profileData, { merge: true });
                this.neetProfile = neetProfile;
                this.state.userDisplayName = name;
                this.state.userDOB = dob;
                this.state.userMobile = mobile;
                this.state.userClass = className;
                this.state.profileComplete = true;
                this.state.userPhotoUrl = photoUrl;
                this.updateDisplayedUserName();
                await this.returnToTests();
            },

            updateDisplayedUserName() {
                const displayName = this.state.userDisplayName || this.state.userEmail || 'Student';
                const sidebarName = document.getElementById('student-name');
                const headerName = document.getElementById('header-user-name');
                if (sidebarName) sidebarName.innerText = displayName;
                if (headerName) headerName.innerText = displayName;
                this.updateDashboardHeader();
            },

            updateDashboardHeader() {
                const name = this.state.userDisplayName || 'Student';
                const greetingName = document.getElementById('dashboard-greeting-name');
                const targetClass = document.getElementById('dashboard-target-class');
                const avatar = document.getElementById('dashboard-avatar');
                if (greetingName) greetingName.textContent = name;
                if (targetClass) targetClass.textContent = this.state.userClass || 'Not set';
                if (!avatar) return;

                avatar.replaceChildren();
                if (this.state.userPhotoUrl) {
                    const image = document.createElement('img');
                    image.src = this.state.userPhotoUrl;
                    image.alt = 'Profile photo';
                    image.onerror = () => {
                        const icon = document.createElement('i');
                        icon.className = 'fa fa-user';
                        icon.setAttribute('aria-hidden', 'true');
                        avatar.replaceChildren(icon);
                    };
                    avatar.appendChild(image);
                } else {
                    const icon = document.createElement('i');
                    icon.className = 'fa fa-user';
                    icon.setAttribute('aria-hidden', 'true');
                    avatar.appendChild(icon);
                }
            },

            toggleProfileMenu() {
                const menu = document.getElementById('dashboard-profile-menu');
                const toggle = document.getElementById('dashboard-profile-toggle');
                if (!menu || !toggle) return;
                const shouldOpen = menu.classList.contains('hidden');
                menu.classList.toggle('hidden', !shouldOpen);
                toggle.setAttribute('aria-expanded', String(shouldOpen));
                if (shouldOpen) {
                    const firstItem = menu.querySelector('[role="menuitem"]');
                    if (firstItem) firstItem.focus();
                }
            },

            closeProfileMenu(restoreFocus = false) {
                const menu = document.getElementById('dashboard-profile-menu');
                const toggle = document.getElementById('dashboard-profile-toggle');
                if (!menu || menu.classList.contains('hidden')) return false;
                menu.classList.add('hidden');
                if (toggle) {
                    toggle.setAttribute('aria-expanded', 'false');
                    if (restoreFocus) toggle.focus();
                }
                return true;
            },

            openEditProfile() {
                this.closeProfileMenu();
                if (this.pageRoute !== 'index') {
                    this.navigateToAppPage('profile-page');
                    return;
                }
                document.getElementById('profile-page-title').textContent = 'Edit your student profile';
                document.getElementById('profile-page-subtitle').textContent =
                    'Update your saved details and profile photo whenever you need to.';
                document.getElementById('profile-save-button').textContent = 'Save Changes';
                document.getElementById('profile-name').value = this.state.userDisplayName || '';
                document.getElementById('profile-dob').value = this.state.userDOB || '';
                document.getElementById('profile-mobile').value = this.state.userMobile || '';
                document.getElementById('profile-class').value = this.state.userClass || '';
                const neetProfile = this.neetProfile || {};
                const optionalProfileFields = {
                    'profile-neet-target-year': 'targetYear',
                    'profile-neet-preparation-mode': 'preparationMode',
                    'profile-neet-coaching': 'coachingInstitute',
                    'profile-neet-stage': 'currentStage',
                    'profile-neet-state-city': 'stateCity',
                    'profile-neet-target-score': 'targetScore',
                    'profile-neet-study-hours': 'dailyStudyHours',
                    'profile-neet-weakest-subject': 'weakestSubject',
                    'profile-neet-test-length': 'preferredTestLength',
                    'profile-neet-board': 'board',
                    'profile-neet-dream-college': 'dreamCollegeCategory',
                    'profile-neet-dream-college-name': 'dreamCollegeName',
                    'profile-neet-leaderboard-alias': 'leaderboardAlias',
                    'profile-neet-referral-source': 'referralSource',
                    'profile-neet-referral-other': 'referralSourceOther'
                };
                Object.entries(optionalProfileFields).forEach(([id, field]) => {
                    const input = document.getElementById(id);
                    if (input) input.value = neetProfile[field] || '';
                });
                document.getElementById('profile-neet-details').hidden = false;
                document.getElementById('profile-progress-section').hidden = false;
                this.updateProfilePreview();
                this.showPage('profile-page');
            },

            updateProfilePreview(fileUrl = '') {
                const preview = document.getElementById('profile-preview-card');
                if (!preview) return;
                preview.replaceChildren();
                const photoUrl = fileUrl || this.state.userPhotoUrl;
                if (photoUrl) {
                    const image = document.createElement('img');
                    image.src = photoUrl;
                    image.alt = 'Current profile photo';
                    preview.appendChild(image);
                } else {
                    const avatar = document.createElement('div');
                    avatar.className = 'profile-img';
                    avatar.style.cssText = 'width:120px;height:120px;';
                    avatar.textContent = (this.state.userDisplayName || this.state.userEmail || 'S').charAt(0).toUpperCase();
                    preview.appendChild(avatar);
                }
                const caption = document.createElement('div');
                caption.style.cssText = 'text-align:center;color:var(--muted);';
                const title = document.createElement('div');
                title.style.cssText = 'font-weight:700;color:var(--navy);';
                title.textContent = photoUrl ? 'Current profile photo' : 'Add a profile photo';
                const hint = document.createElement('div');
                hint.style.cssText = 'font-size:13px;margin-top:6px;';
                hint.textContent = 'Your photo will appear on your test dashboard and exam screen.';
                caption.append(title, hint);
                preview.appendChild(caption);
            },

            backToDashboard() {
                if (!this.state.profileComplete) {
                    this.notify('Complete your student profile before opening the dashboard.', 'info');
                    return;
                }
                return this.returnToTests();
            },

            goBack() {
                if (this.state.currentView === 'profile-page') {
                    return this.logout();
                } else if (this.state.currentView === 'instructions-page') {
                    this.showPage('test-selector-page');
                } else if (this.state.currentView === 'test-interface') {
                    this.openConfirmModal({
                        title: 'Leave this test?',
                        message: 'Your current answers are saved locally. Are you sure you want to leave the exam?',
                        confirmText: 'Leave Test',
                        onConfirm: async () => {
                            this.accrueActiveQuestionTime();
                            this.state.activeQuestionStartedAt = null;
                            clearInterval(this.timerId);
                            this.timerId = null;
                            await this.saveToLocal();
                            this.showPage('instructions-page');
                        }
                    });
                } else if (this.state.currentView === 'result-page') {
                    return this.returnToTests();
                } else {
                    this.showPage('test-selector-page');
                }
            },

            exitToProfile() {
                if (this.state.isSubmitted) return this.returnToTests();
                this.openConfirmModal({
                    title: 'Return to tests?',
                    message: 'Your current attempt is still in progress. Its answers will be saved before returning to your tests.',
                    confirmText: 'Back to Tests',
                    onConfirm: () => this.returnToTests(true)
                });
            },

            async returnToTests(saveProgress = false) {
                clearInterval(this.timerId);
                this.timerId = null;
                if (saveProgress && !this.state.isSubmitted) {
                    this.accrueActiveQuestionTime();
                    this.state.activeQuestionStartedAt = null;
                    await this.saveToLocal();
                }
                this.showPage('test-selector-page');
                await this.renderTestSelector();
            },

            quitTest() {
                this.openConfirmModal({
                    title: 'Quit this test?',
                    message: 'Your answers and remaining time will be saved so you can resume this attempt later.',
                    confirmText: 'Quit Test',
                    onConfirm: () => this.returnToTests(true)
                });
            },

            routeFileForView(pageId) {
                if (['landing-page', 'login-page', 'profile-page'].includes(pageId)) return 'index';
                if (['instructions-page'].includes(pageId)) return 'instructions';
                if (['test-interface'].includes(pageId)) return 'test';
                if (['result-page'].includes(pageId)) return 'result';
                return 'dashboard';
            },

            navigateToAppPage(pageId, replace = false) {
                const fileByRoute = {
                    index: 'index.html',
                    dashboard: 'dashboard.html',
                    instructions: 'instructions.html',
                    test: 'test.html',
                    result: 'result.html'
                };
                const hashByPage = {
                    'landing-page': 'landing',
                    'login-page': 'login',
                    'profile-page': 'profile',
                    'test-selector-page': 'dashboard',
                    'mistake-quiz-page': 'mistakes',
                    'instructions-page': 'instructions',
                    'test-interface': 'test',
                    'result-page': 'result',
                    'flashcards-page': 'flashcards',
                    'trap-spotter-page': 'traps',
                    'history-page': 'history',
                    'doubts-page': 'doubts',
                    'referrals-page': 'referrals'
                };
                const targetRoute = this.routeFileForView(pageId);
                const targetUrl = new URL(fileByRoute[targetRoute], window.location.href);
                if (['instructions', 'test', 'result'].includes(targetRoute) && this.state.testId) {
                    targetUrl.searchParams.set('testId', this.state.testId);
                }
                targetUrl.hash = hashByPage[pageId] || '';
                if (replace) window.location.replace(targetUrl.href);
                else window.location.assign(targetUrl.href);
                return true;
            },

            resultRouteKey(email, testId) {
                return `${this.pendingResultKey(email, testId)}_route`;
            },

            cacheResultForPage(resultData, saveFailed = false, saveError = null, showSubmissionProgress = false) {
                try {
                    localStorage.setItem(this.resultRouteKey(resultData.email, resultData.testId), JSON.stringify({
                        resultData,
                        saveFailed,
                        saveErrorMessage: saveError?.code || saveError?.message || '',
                        showSubmissionProgress
                    }));
                } catch (error) {
                    console.error('Could not cache result details for the result page:', error);
                    this.notifyError(error, 'The result page could not preserve all details during navigation.');
                }
            },

            showPage(pageId, syncHash = true) {
                if (this.state.currentView === 'test-interface' && pageId !== 'test-interface') {
                    this.endDistractionShield();
                }
                const targetRoute = this.routeFileForView(pageId);
                if (targetRoute !== this.pageRoute) {
                    this.state.currentView = pageId;
                    if (this.state.userEmail && this.state.testId) {
                        try {
                            localStorage.setItem(
                                `neet_state_${this.state.userEmail}_${this.state.testId}`,
                                JSON.stringify(this.state)
                            );
                        } catch (error) {
                            console.error('Could not preserve the current test state before navigation:', error);
                            this.notifyError(error, 'The current test state could not be saved before navigation.');
                        }
                    }
                    return this.navigateToAppPage(pageId);
                }
                const pages = ['landing-page', 'login-page', 'profile-page', 'test-selector-page', 'mistake-quiz-page', 'instructions-page', 'test-interface', 'result-page', 'flashcards-page', 'trap-spotter-page', 'history-page', 'doubts-page', 'referrals-page'];
                pages.forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.classList.toggle('hidden', id !== pageId);
                });
                if (pageId !== 'test-selector-page') this.closeProfileMenu();
                this.state.currentView = pageId;
                if (pageId === 'test-interface' && !navigator.onLine) {
                    this.handleTestConnectivityChange();
                }
                if (pageId === 'flashcards-page') void this.loadFlashcards();
                if (pageId === 'trap-spotter-page' && !this.trapSpotterSession) this.startTrapSpotter();
                if (pageId === 'history-page') void this.showHistorySection(this.historySection || 'tests');
                if (pageId === 'doubts-page') void this.loadMyDoubts();
                if (pageId === 'referrals-page') void this.loadReferrals();
                const nav = document.getElementById('app-bottom-nav');
                const navVisible = this.state.profileComplete &&
                    ['test-selector-page', 'result-page', 'flashcards-page', 'trap-spotter-page', 'history-page', 'doubts-page', 'referrals-page'].includes(pageId);
                if (nav) {
                    nav.classList.toggle('visible', navVisible);
                    nav.querySelectorAll('[data-app-tab]').forEach(button => {
                        const activePage = pageId === 'result-page' ? 'history-page' : pageId;
                        button.classList.toggle('active', button.dataset.appTab === activePage);
                        button.setAttribute('aria-current', button.dataset.appTab === activePage ? 'page' : 'false');
                    });
                }

                const pageHashes = {
                    'landing-page': 'landing',
                    'login-page': 'login',
                    'profile-page': 'profile',
                    'test-selector-page': 'dashboard',
                    'mistake-quiz-page': 'mistakes',
                    'instructions-page': 'instructions',
                    'test-interface': 'test',
                    'result-page': 'result',
                    'flashcards-page': 'flashcards',
                    'trap-spotter-page': 'traps',
                    'history-page': 'history',
                    'doubts-page': 'doubts',
                    'referrals-page': 'referrals'
                };
                const nextHash = pageHashes[pageId];
                if (syncHash && nextHash && window.location.hash !== `#${nextHash}`) {
                    window.location.hash = nextHash;
                }
            },

            handleHashChange() {
                const routes = {
                    landing: 'landing-page',
                    'landing-page': 'landing-page',
                    login: 'login-page',
                    profile: 'profile-page',
                    dashboard: 'test-selector-page',
                    mistakes: 'mistake-quiz-page',
                    instructions: 'instructions-page',
                    test: 'test-interface',
                    result: 'result-page',
                    flashcards: 'flashcards-page',
                    traps: 'trap-spotter-page',
                    history: 'history-page',
                    doubts: 'doubts-page',
                    referrals: 'referrals-page'
                };
                const requestedPage = routes[window.location.hash.slice(1).toLowerCase()];
                let pageId = requestedPage || (this.state.userEmail
                    ? (this.state.profileComplete ? 'test-selector-page' : 'profile-page')
                    : 'landing-page');

                if (!this.state.userEmail && !['landing-page', 'login-page'].includes(pageId)) {
                    pageId = 'landing-page';
                } else if (this.state.userEmail && !this.state.profileComplete && pageId !== 'profile-page') {
                    pageId = 'profile-page';
                } else if (this.state.userEmail && ['landing-page', 'login-page'].includes(pageId)) {
                    pageId = this.state.profileComplete ? 'test-selector-page' : 'profile-page';
                } else if (this.state.userEmail && this.state.profileComplete && pageId === 'profile-page') {
                    if (this.pageRoute !== 'index') {
                        this.navigateToAppPage('profile-page');
                        return;
                    }
                    this.openEditProfile();
                    return;
                } else if (pageId === 'mistake-quiz-page') {
                    if (this.mistakeQuiz) {
                        this.showPage(pageId, false);
                    } else {
                        void this.startMistakeRetry();
                    }
                    return;
                } else if (this.state.userEmail && ['instructions-page', 'test-interface', 'result-page'].includes(pageId)) {
                    if (!this.selectedTest) {
                        const testId = new URLSearchParams(window.location.search).get('testId');
                        if (!testId) {
                            pageId = 'test-selector-page';
                        } else {
                            void this.initializeTestPage();
                            return;
                        }
                    }
                }

                if (this.routeFileForView(pageId) !== this.pageRoute) {
                    this.showPage(pageId, false);
                    return;
                }
                this.showPage(pageId, false);
                const pageHashes = {
                    'landing-page': 'landing',
                    'login-page': 'login',
                    'profile-page': 'profile',
                    'test-selector-page': 'dashboard',
                    'mistake-quiz-page': 'mistakes',
                    'instructions-page': 'instructions',
                    'test-interface': 'test',
                    'result-page': 'result',
                    'flashcards-page': 'flashcards',
                    'trap-spotter-page': 'traps',
                    'history-page': 'history',
                    'doubts-page': 'doubts',
                    'referrals-page': 'referrals'
                };
                const expectedHash = `#${pageHashes[pageId]}`;
                if (window.location.hash !== expectedHash) {
                    window.history.replaceState(null, '', expectedHash);
                }
            },

            navigateAppTab(pageId) {
                if (!this.state.userEmail || !this.state.profileComplete) {
                    this.openLogin('login');
                    return;
                }
                if (!['test-selector-page', 'flashcards-page', 'trap-spotter-page', 'history-page', 'doubts-page', 'referrals-page'].includes(pageId)) return;
                this.showPage(pageId);
            },

            generateReferralCode() {
                const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
                const maxByte = 256 - (256 % alphabet.length);
                let code = '';
                while (code.length < 8) {
                    const bytes = new Uint8Array(8);
                    crypto.getRandomValues(bytes);
                    for (const byte of bytes) {
                        if (byte < maxByte) code += alphabet[byte % alphabet.length];
                        if (code.length === 8) break;
                    }
                    if (code.length === 8 && (!/[A-Z]/.test(code) || !/\d/.test(code))) code = '';
                }
                return code;
            },

            async ensureReferralCode() {
                const user = auth.currentUser;
                if (!user || !user.email) throw new Error('Sign in before opening referrals.');
                const profileRef = doc(db, 'students', user.email.toLowerCase());
                const profileSnap = await getDoc(profileRef);
                const savedCode = profileSnap.exists() ? profileSnap.data().referralCode : '';
                if (typeof savedCode === 'string' && /^[A-Z0-9]{6,8}$/.test(savedCode)) {
                    const savedCodeSnap = await getDoc(doc(db, 'referralCodes', savedCode));
                    if (savedCodeSnap.exists() && savedCodeSnap.data().uid === user.uid) return savedCode;
                }

                for (let attempt = 0; attempt < 5; attempt++) {
                    const code = this.generateReferralCode();
                    const codeRef = doc(db, 'referralCodes', code);
                    try {
                        await runTransaction(db, async transaction => {
                            const codeSnap = await transaction.get(codeRef);
                            if (codeSnap.exists()) throw new Error('Referral code collision.');
                            transaction.set(codeRef, {
                                code,
                                uid: user.uid,
                                createdAt: serverTimestamp()
                            });
                            transaction.set(profileRef, { referralCode: code }, { merge: true });
                        });
                        return code;
                    } catch (error) {
                        if (error?.message !== 'Referral code collision.') throw error;
                    }
                }
                throw new Error('Could not generate an available referral code. Please try again.');
            },

            async linkReferralForCurrentUser() {
                const code = localStorage.getItem(this.pendingReferralKey);
                const user = auth.currentUser;
                if (!code || !user) return;
                if (!/^[A-Z0-9]{6,8}$/.test(code)) {
                    localStorage.removeItem(this.pendingReferralKey);
                    return;
                }
                const referralRef = doc(db, 'referrals', user.uid);
                const existingReferral = await getDoc(referralRef);
                if (existingReferral.exists()) {
                    localStorage.removeItem(this.pendingReferralKey);
                    return;
                }
                const codeSnap = await getDoc(doc(db, 'referralCodes', code));
                if (!codeSnap.exists()) {
                    localStorage.removeItem(this.pendingReferralKey);
                    this.notify('This referral code is not valid.', 'info');
                    return;
                }
                if (codeSnap.data().uid === user.uid) {
                    localStorage.removeItem(this.pendingReferralKey);
                    this.notify('You cannot use your own referral code.', 'info');
                    return;
                }
                await setDoc(referralRef, {
                    referralCode: code,
                    referrerUid: codeSnap.data().uid,
                    refereeUid: user.uid,
                    createdAt: serverTimestamp()
                });
                localStorage.removeItem(this.pendingReferralKey);
            },

            async loadReferrals() {
                if (this.referralCollectionLoading) return;
                this.referralCollectionLoading = true;
                const ownStatus = document.getElementById('referral-own-status');
                const count = document.getElementById('referral-count');
                const list = document.getElementById('referral-list');
                const referredByStatus = document.getElementById('referred-by-status');
                if (ownStatus) ownStatus.textContent = 'Loading your referral code…';
                if (count) count.textContent = 'Loading referrals…';
                if (list) list.replaceChildren();
                try {
                    const code = await this.ensureReferralCode();
                    const codeLabel = document.getElementById('referral-code');
                    const linkInput = document.getElementById('referral-link');
                    if (codeLabel) codeLabel.textContent = code;
                    if (linkInput) {
                        const link = new URL(window.location.href);
                        link.searchParams.set('ref', code);
                        link.hash = 'login';
                        linkInput.value = link.toString();
                    }
                    if (ownStatus) ownStatus.textContent = 'Your code is ready to share.';

                    const user = auth.currentUser;
                    const referrals = await getDocs(query(
                        collection(db, 'referrals'),
                        where('referrerUid', '==', user.uid)
                    ));
                    if (count) count.textContent = `${referrals.size} ${referrals.size === 1 ? 'student has' : 'students have'} joined with your link.`;
                    referrals.forEach(referral => {
                        const item = document.createElement('div');
                        item.className = 'referral-list-item';
                        const label = document.createElement('span');
                        label.textContent = 'Referred student';
                        const date = document.createElement('span');
                        const createdAt = referral.data().createdAt;
                        date.textContent = createdAt?.toDate
                            ? createdAt.toDate().toLocaleDateString()
                            : 'Date unavailable';
                        item.append(label, date);
                        list.appendChild(item);
                    });
                    const referredBy = await getDoc(doc(db, 'referrals', user.uid));
                    if (referredByStatus) {
                        referredByStatus.textContent = referredBy.exists()
                            ? `You joined using referral code ${referredBy.data().referralCode}.`
                            : 'No referral code was used when your account was created.';
                    }
                } catch (error) {
                    console.error('Could not load referral information:', error);
                    if (ownStatus) ownStatus.textContent = 'Referral information is unavailable. Reconnect and try again.';
                    if (count) count.textContent = 'Referral information could not be loaded.';
                    if (referredByStatus) referredByStatus.textContent = 'Referral information could not be loaded.';
                    this.notifyError(error, 'Could not load your referral information.');
                } finally {
                    this.referralCollectionLoading = false;
                }
            },

            async copyReferralCode() {
                const code = document.getElementById('referral-code')?.textContent?.trim();
                if (!code || !/^[A-Z0-9]{6,8}$/.test(code)) {
                    this.notify('Your referral code is not ready yet.', 'info');
                    return;
                }
                await this.copyToClipboard(code);
            },

            async copyReferralLink() {
                const link = document.getElementById('referral-link')?.value;
                if (!link) {
                    this.notify('Your referral link is not ready yet.', 'info');
                    return;
                }
                await this.copyToClipboard(link);
            },

            async copyToClipboard(value) {
                try {
                    if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(value);
                    } else {
                        const field = document.createElement('textarea');
                        field.value = value;
                        field.setAttribute('readonly', '');
                        field.style.position = 'fixed';
                        field.style.opacity = '0';
                        document.body.appendChild(field);
                        field.select();
                        const copied = document.execCommand('copy');
                        field.remove();
                        if (!copied) throw new Error('Clipboard access is unavailable.');
                    }
                    this.notify('Copied to clipboard.', 'success');
                } catch (error) {
                    this.notifyError(error, 'Could not copy to clipboard. Please copy it manually.');
                }
            },

            flashcardProgressKey(kind) {
                return `neet_flashcards_${auth.currentUser?.uid || 'guest'}_${kind}`;
            },

            practiceHistoryKey(kind) {
                const userKey = auth.currentUser?.uid || this.state.userEmail || 'guest';
                return `neet_activity_history_${userKey}_${kind}`;
            },

            readPracticeHistory(kind) {
                try {
                    const saved = JSON.parse(localStorage.getItem(this.practiceHistoryKey(kind)) || '[]');
                    if (!Array.isArray(saved)) return [];
                    return saved.map(entry => typeof entry === 'string'
                        ? { id: entry, completedAt: '' }
                        : entry && typeof entry.id === 'string'
                            ? { id: entry.id, completedAt: String(entry.completedAt || '') }
                            : null
                    ).filter(Boolean);
                } catch (error) {
                    console.warn(`Could not restore ${kind} practice history:`, error);
                    return [];
                }
            },

            recordPracticeHistory(kind, id) {
                if (!id) return false;
                const entries = this.readPracticeHistory(kind).filter(entry => entry.id !== id);
                entries.unshift({ id, completedAt: new Date().toISOString() });
                try {
                    localStorage.setItem(this.practiceHistoryKey(kind), JSON.stringify(entries));
                    return true;
                } catch (error) {
                    console.error(`Could not save ${kind} practice history:`, error);
                    this.notifyError(error, 'Your answer was correct, but its history could not be saved on this device.');
                    return false;
                }
            },

            removePracticeHistory(kind, ids) {
                const idsToRemove = new Set((Array.isArray(ids) ? ids : [ids]).filter(id => typeof id === 'string'));
                const entries = this.readPracticeHistory(kind).filter(entry => !idsToRemove.has(entry.id));
                try {
                    localStorage.setItem(this.practiceHistoryKey(kind), JSON.stringify(entries));
                    return true;
                } catch (error) {
                    console.error(`Could not update ${kind} practice history:`, error);
                    this.notifyError(error, 'The practice history could not be updated on this device.');
                    return false;
                }
            },

            loadFlashcardProgress() {
                const readIds = kind => {
                    try {
                        const value = JSON.parse(localStorage.getItem(this.flashcardProgressKey(kind)) || '[]');
                        return Array.isArray(value) ? value.map(String) : [];
                    } catch (error) {
                        console.warn(`Could not restore ${kind} flashcard progress:`, error);
                        return [];
                    }
                };
                this.solvedCorrectIds = Array.from(new Set([
                    ...readIds('solved'),
                    ...this.readPracticeHistory('flashcards').map(entry => entry.id)
                ]));
                this.wrongQueueIds = readIds('wrong');
            },

            saveFlashcardProgress() {
                try {
                    localStorage.setItem(this.flashcardProgressKey('solved'), JSON.stringify(this.solvedCorrectIds));
                    localStorage.setItem(this.flashcardProgressKey('wrong'), JSON.stringify(this.wrongQueueIds));
                } catch (error) {
                    console.error('Could not save flashcard progress:', error);
                    this.notifyError(error, 'Your answer was checked, but progress could not be saved on this device.');
                }
            },

            async loadFlashcards(force = false) {
                const progress = document.getElementById('flashcard-progress');
                const content = document.getElementById('flashcard-content');
                if (!progress || !content) return;
                if (this.flashcardsLoading) return;
                if (this.flashcardsLoaded && !force) return;
                content.replaceChildren();
                progress.textContent = 'Loading flashcards…';
                document.getElementById('next-flashcard-button').hidden = true;
                this.loadFlashcardProgress();
                this.flashcardsLoading = true;
                try {
                    await this.ensureFlashcardsLoaded(force);
                    this.populatePracticeFilterSelects(
                        'flashcard-subject-filter',
                        'flashcard-chapter-filter',
                        this.flashcards,
                        this.flashcardFilters
                    );
                    this.showNextFlashcard();
                } catch (error) {
                    console.error('Could not load flashcards:', error);
                    progress.textContent = 'Could not load flashcards. Check your connection and try again.';
                    this.notifyError(error, 'Could not load flashcards.');
                } finally {
                    this.flashcardsLoading = false;
                }
            },

            async ensureFlashcardsLoaded(force = false) {
                if (this.flashcardsLoaded && !force) return;
                const snapshot = await getDocs(collection(db, 'flashcards'));
                this.flashcards = snapshot.docs.map(item => ({ id: item.id, ...item.data() }))
                    .filter(item => typeof (item.question || item.text) === 'string' &&
                        Array.isArray(item.options) && Number.isInteger(item.correct));
                this.flashcardsLoaded = true;
            },

            populatePracticeFilterSelects(subjectId, chapterId, records, filters) {
                const subjectSelect = document.getElementById(subjectId);
                const chapterSelect = document.getElementById(chapterId);
                if (!subjectSelect || !chapterSelect) return;

                const subjects = Array.from(new Set(records.map(card => String(card.subject || '').trim()).filter(Boolean)))
                    .sort((left, right) => left.localeCompare(right));
                const selectedSubject = subjects.includes(filters.subject) ? filters.subject : 'all';
                subjectSelect.replaceChildren(new Option('All subjects', 'all'));
                subjects.forEach(subject => subjectSelect.appendChild(new Option(
                    subject.charAt(0).toUpperCase() + subject.slice(1),
                    subject
                )));
                subjectSelect.value = selectedSubject;

                const availableChapters = Array.from(new Set(records
                    .filter(card => selectedSubject === 'all' || String(card.subject || '').trim() === selectedSubject)
                    .map(card => String(card.chapter || card.topic || 'Uncategorized').trim() || 'Uncategorized')))
                    .sort((left, right) => left.localeCompare(right));
                const selectedChapter = availableChapters.includes(filters.chapter) ? filters.chapter : 'all';
                chapterSelect.replaceChildren(new Option('All chapters', 'all'));
                availableChapters.forEach(chapter => chapterSelect.appendChild(new Option(chapter, chapter)));
                chapterSelect.value = selectedChapter;
                filters.subject = selectedSubject;
                filters.chapter = selectedChapter;
            },

            updateFlashcardFilters() {
                const subjectSelect = document.getElementById('flashcard-subject-filter');
                const chapterSelect = document.getElementById('flashcard-chapter-filter');
                if (!subjectSelect || !chapterSelect) return;
                this.flashcardFilters.subject = subjectSelect.value;
                this.flashcardFilters.chapter = chapterSelect.value;
                this.populatePracticeFilterSelects(
                    'flashcard-subject-filter',
                    'flashcard-chapter-filter',
                    this.flashcards,
                    this.flashcardFilters
                );
                this.currentFlashcardId = null;
                this.flashcardRetryId = null;
                this.showNextFlashcard();
            },

            getFilteredFlashcards() {
                return this.flashcards.filter(card => {
                    const chapter = String(card.chapter || card.topic || '').trim() || 'Uncategorized';
                    return (this.flashcardFilters.subject === 'all' ||
                        String(card.subject || '').trim() === this.flashcardFilters.subject) &&
                        (this.flashcardFilters.chapter === 'all' || chapter === this.flashcardFilters.chapter);
                });
            },

            showNextFlashcard() {
                const progress = document.getElementById('flashcard-progress');
                const content = document.getElementById('flashcard-content');
                const nextButton = document.getElementById('next-flashcard-button');
                if (!progress || !content || !nextButton) return;
                const mastered = new Set(this.solvedCorrectIds);
                const filteredCards = this.getFilteredFlashcards();
                const available = filteredCards.filter(card => !mastered.has(card.id));
                if (!available.length) {
                    this.currentFlashcardId = null;
                    this.currentFlashcardStartedAt = null;
                    progress.textContent = filteredCards.length
                        ? `You have mastered all ${filteredCards.length} flashcards in this selection.`
                        : (this.flashcards.length
                            ? 'No flashcards match these filters.'
                            : 'No flashcards available yet.');
                    content.replaceChildren();
                    nextButton.hidden = true;
                    document.getElementById('share-flashcard-challenge').hidden = true;
                    return;
                }
                const pendingWrong = this.wrongQueueIds.filter(id => available.some(card => card.id === id));
                let pool = pendingWrong
                    .filter(id => id !== this.currentFlashcardId)
                    .map(id => available.find(card => card.id === id));
                if (!pool.length) {
                    pool = available.filter(card => card.id !== this.currentFlashcardId &&
                        !this.wrongQueueIds.includes(card.id));
                }
                if (!pool.length) pool = available.filter(card => card.id !== this.currentFlashcardId);
                if (!pool.length) pool = available;
                const requestedCard = available.find(card => card.id === this.flashcardRetryId);
                const card = requestedCard || pool[Math.floor(Math.random() * pool.length)];
                this.flashcardRetryId = null;
                this.currentFlashcardId = card.id;
                this.currentFlashcardStartedAt = Date.now();
                this.lastFlashcardChallenge = null;
                const masteredInSelection = filteredCards.filter(item => mastered.has(item.id)).length;
                const wrongInSelection = this.wrongQueueIds.filter(id => filteredCards.some(item => item.id === id)).length;
                progress.textContent = `${masteredInSelection} mastered · ${wrongInSelection} to revisit`;
                content.replaceChildren();

                const heading = document.createElement('h2');
                heading.className = 'page-title';
                heading.textContent = card.chapter || card.topic || card.subject || 'Flashcard';
                const question = document.createElement('div');
                question.className = 'question-text';
                question.style.margin = '18px 0';
                question.textContent = card.question || card.text;
                content.append(heading, question);
                this.renderMath(question);
                const imagePath = card.image || card.img || card.imageUrl || '';
                if (imagePath) {
                    const imageUrl = this.getStorageImageUrl(String(imagePath));
                    if (imageUrl) {
                        const image = document.createElement('img');
                        image.src = imageUrl;
                        image.alt = 'Flashcard question';
                        image.loading = 'lazy';
                        image.style.cssText = 'display:block;max-width:100%;margin:12px auto;border-radius:8px;';
                        content.appendChild(image);
                    }
                }
                const options = document.createElement('div');
                options.id = 'flashcard-options';
                card.options.forEach((option, index) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'flashcard-option';
                    const optionText = typeof option === 'string' ? option : (option?.text || '');
                    const label = document.createElement('span');
                    label.textContent = `${index + 1}. ${optionText}`;
                    button.appendChild(label);
                    const optionImagePath = typeof option === 'object' && option ? option.image : '';
                    if (optionImagePath) {
                        const optionImageUrl = this.getStorageImageUrl(String(optionImagePath));
                        if (optionImageUrl) {
                            const image = document.createElement('img');
                            image.src = optionImageUrl;
                            image.alt = `Image for option ${index + 1}`;
                            image.loading = 'lazy';
                            image.className = 'flashcard-option-image';
                            button.appendChild(image);
                        }
                    }
                    button.addEventListener('click', () => this.answerFlashcard(index));
                    options.appendChild(button);
                });
                content.appendChild(options);
                nextButton.hidden = true;
                document.getElementById('share-flashcard-challenge').hidden = true;
            },

            answerFlashcard(selectedIndex) {
                const card = this.flashcards.find(item => item.id === this.currentFlashcardId);
                const options = document.getElementById('flashcard-options');
                if (!card || !options || options.dataset.answered === 'true') return;
                options.dataset.answered = 'true';
                const isCorrect = selectedIndex === card.correct;
                options.querySelectorAll('button').forEach((button, index) => {
                    button.disabled = true;
                    if (index === card.correct) button.classList.add('correct');
                    else if (index === selectedIndex) button.classList.add('incorrect');
                });
                if (isCorrect) {
                    if (!this.solvedCorrectIds.includes(card.id)) this.solvedCorrectIds.push(card.id);
                    this.wrongQueueIds = this.wrongQueueIds.filter(id => id !== card.id);
                    this.recordPracticeHistory('flashcards', card.id);
                } else if (!this.wrongQueueIds.includes(card.id)) {
                    this.wrongQueueIds.push(card.id);
                }
                this.saveFlashcardProgress();
                const durationSec = Math.max(1, Math.round((Date.now() - (this.currentFlashcardStartedAt || Date.now())) / 1000));
                const practiceStreak = this.recordPracticeActivity();
                this.lastFlashcardChallenge = {
                    score: isCorrect ? 1 : 0,
                    total: 1,
                    subject: card.subject || card.topic || 'Daily practice',
                    durationSec,
                    practiceStreak
                };
                const explanation = document.createElement('div');
                explanation.className = 'doubt-explanation';
                explanation.textContent = card.explanation
                    ? `${isCorrect ? 'Correct!' : 'Not quite.'} ${card.explanation}`
                    : (isCorrect ? 'Correct!' : 'Not quite. Review the highlighted correct answer.');
                document.getElementById('flashcard-content').appendChild(explanation);
                this.renderMath(explanation);
                const filteredCards = this.getFilteredFlashcards();
                const solvedInSelection = filteredCards.filter(item => this.solvedCorrectIds.includes(item.id)).length;
                const wrongInSelection = this.wrongQueueIds.filter(id => filteredCards.some(item => item.id === id)).length;
                document.getElementById('flashcard-progress').textContent =
                    `${solvedInSelection} mastered · ${wrongInSelection} to revisit`;
                document.getElementById('next-flashcard-button').hidden = false;
                document.getElementById('share-flashcard-challenge').hidden = false;
            },

            async loadFlashcardHistory(container) {
                await this.ensureFlashcardsLoaded();
                this.loadFlashcardProgress();
                const historyEntries = this.readPracticeHistory('flashcards');
                const entryById = new Map(historyEntries.map(entry => [entry.id, entry]));
                this.solvedCorrectIds.forEach(id => {
                    if (!entryById.has(id)) entryById.set(id, { id, completedAt: '' });
                });
                const cardsById = new Map(this.flashcards.map(card => [card.id, card]));
                const entries = Array.from(entryById.values())
                    .map(entry => ({ ...entry, card: cardsById.get(entry.id) }))
                    .filter(entry => entry.card)
                    .sort((left, right) => right.completedAt.localeCompare(left.completedAt));
                this.renderPracticeHistoryCards(container, entries, {
                    emptyMessage: 'Correctly answered flashcards will appear here.',
                    title: entry => entry.card.topic || entry.card.subject || 'Flashcard',
                    description: entry => entry.card.question || entry.card.text || 'Question unavailable.',
                    actionText: 'Practice again',
                    onAction: entry => this.retryMasteredFlashcard(entry.id)
                });
            },

            retryMasteredFlashcard(cardId) {
                this.loadFlashcardProgress();
                this.solvedCorrectIds = this.solvedCorrectIds.filter(id => id !== cardId);
                this.saveFlashcardProgress();
                this.removePracticeHistory('flashcards', cardId);
                this.flashcardRetryId = cardId;
                this.currentFlashcardId = null;
                this.showPage('flashcards-page');
                this.showNextFlashcard();
            },

            normalizeTrapSpotterQuestion(question, test, questionIndex) {
                const trap = question?.trap_spotter || question?.trapSpotter;
                if (!trap || typeof trap !== 'object' || Array.isArray(trap)) return null;
                const statement = typeof trap.statement === 'string' ? trap.statement.trim() : '';
                if (!statement) return null;
                const words = statement.split(/\s+/);
                const noError = trap.no_error === true || trap.noError === true;
                const wrongWord = typeof (trap.wrong_word ?? trap.wrongWord) === 'string'
                    ? String(trap.wrong_word ?? trap.wrongWord).trim()
                    : '';
                const configuredIndex = trap.wrong_word_index ?? trap.wrongWordIndex;
                let wrongWordIndex = null;
                const normalizeWord = value => String(value)
                    .normalize('NFKC')
                    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
                    .toLowerCase();

                if (noError) {
                    if (wrongWord || Number.isInteger(configuredIndex)) return null;
                } else if (Number.isInteger(configuredIndex) &&
                    configuredIndex >= 0 && configuredIndex < words.length) {
                    wrongWordIndex = configuredIndex;
                    if (wrongWord && normalizeWord(words[wrongWordIndex]) !== normalizeWord(wrongWord)) return null;
                } else if (wrongWord) {
                    const target = normalizeWord(wrongWord);
                    const matches = words.reduce((indices, word, index) => {
                        if (normalizeWord(word) === target) indices.push(index);
                        return indices;
                    }, []);
                    if (matches.length !== 1) return null;
                    [wrongWordIndex] = matches;
                } else {
                    return null;
                }

                return {
                    id: `${String(test.id)}::${questionIndex}`,
                    subject: String(question.subject || 'biology'),
                    chapter: String(question.chapter || question.topic || 'Uncategorized').trim() || 'Uncategorized',
                    testTitle: String(test.title || 'Mock test'),
                    statement,
                    words,
                    wrongWordIndex,
                    wrongWord: wrongWordIndex === null ? '' : words[wrongWordIndex],
                    correctWord: typeof (trap.correct_word ?? trap.correctWord) === 'string'
                        ? String(trap.correct_word ?? trap.correctWord).trim()
                        : '',
                    noError
                };
            },

            getTrapSpotterCards() {
                return this.tests.flatMap(test => {
                    if (!Array.isArray(test.questions)) return [];
                    return test.questions.map((question, index) =>
                        this.normalizeTrapSpotterQuestion(question, test, index)
                    ).filter(Boolean);
                });
            },

            shufflePracticeCards(cards) {
                const shuffled = [...cards];
                for (let index = shuffled.length - 1; index > 0; index--) {
                    const swapIndex = Math.floor(Math.random() * (index + 1));
                    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
                }
                return shuffled;
            },

            updateTrapSpotterFilters() {
                const subjectSelect = document.getElementById('trap-spotter-subject-filter');
                const chapterSelect = document.getElementById('trap-spotter-chapter-filter');
                if (!subjectSelect || !chapterSelect) return;
                this.trapSpotterFilters.subject = subjectSelect.value;
                this.trapSpotterFilters.chapter = chapterSelect.value;
                this.startTrapSpotter();
            },

            trapSpotterProgressKey() {
                return `neet_trapspotter_${auth.currentUser?.uid || this.state.userEmail || 'guest'}_solved`;
            },

            loadTrapSpotterProgress() {
                try {
                    const saved = JSON.parse(localStorage.getItem(this.trapSpotterProgressKey()) || '[]');
                    this.trapSpotterSolvedIds = Array.from(new Set([
                        ...(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []),
                        ...this.readPracticeHistory('trapspotter').map(entry => entry.id)
                    ]));
                } catch (error) {
                    console.warn('Could not restore Trap Spotter progress:', error);
                    this.trapSpotterSolvedIds = [];
                }
            },

            saveTrapSpotterProgress() {
                try {
                    localStorage.setItem(this.trapSpotterProgressKey(), JSON.stringify(this.trapSpotterSolvedIds));
                } catch (error) {
                    console.error('Could not save Trap Spotter progress:', error);
                    this.notifyError(error, 'Your answer was correct, but Trap Spotter progress could not be saved.');
                }
            },

            startTrapSpotter() {
                this.loadTrapSpotterProgress();
                const allCards = this.getTrapSpotterCards();
                this.populatePracticeFilterSelects(
                    'trap-spotter-subject-filter',
                    'trap-spotter-chapter-filter',
                    allCards,
                    this.trapSpotterFilters
                );
                const filteredCards = allCards.filter(card =>
                    (this.trapSpotterFilters.subject === 'all' ||
                        card.subject === this.trapSpotterFilters.subject) &&
                    (this.trapSpotterFilters.chapter === 'all' ||
                        card.chapter === this.trapSpotterFilters.chapter)
                );
                const masteredIds = new Set(this.trapSpotterSolvedIds);
                const retryCard = filteredCards.find(card => card.id === this.trapSpotterRetryId);
                const unmasteredCards = filteredCards.filter(card => !masteredIds.has(card.id));
                const cards = this.shufflePracticeCards(unmasteredCards.filter(card => card.id !== retryCard?.id));
                if (retryCard && !masteredIds.has(retryCard.id)) cards.unshift(retryCard);
                this.trapSpotterRetryId = null;
                this.trapSpotterSession = {
                    cards,
                    totalCards: filteredCards.length,
                    index: 0,
                    correct: 0,
                    streak: 0,
                    answered: false,
                    complete: false
                };
                this.renderTrapSpotterCard();
            },

            renderTrapSpotterCard() {
                const session = this.trapSpotterSession;
                const progress = document.getElementById('trap-spotter-progress');
                const content = document.getElementById('trap-spotter-content');
                const noErrorButton = document.getElementById('trap-spotter-no-error');
                const nextButton = document.getElementById('trap-spotter-next');
                const feedback = document.getElementById('trap-spotter-feedback');
                if (!session || !progress || !content || !noErrorButton || !nextButton || !feedback) return;
                content.replaceChildren();
                feedback.hidden = true;
                feedback.textContent = '';
                noErrorButton.hidden = true;
                noErrorButton.disabled = false;
                noErrorButton.classList.remove('correct', 'incorrect');
                nextButton.hidden = true;

                if (!session.cards.length) {
                    progress.textContent = session.totalCards
                        ? `You have mastered all ${session.totalCards} Trap Spotter statements.`
                        : 'No Trap Spotter statements are available yet.';
                    const message = document.createElement('p');
                    message.className = 'page-subtitle';
                    message.textContent = session.totalCards
                        ? 'Review completed statements in Trap Spotter History, or choose one there to practice again.'
                        : 'Add optional trap_spotter statement data to questions in an uploaded mock test. See Format.txt for the JSON shape.';
                    content.appendChild(message);
                    return;
                }

                if (session.complete) {
                    progress.textContent = `Drill complete · ${session.correct} of ${session.cards.length} correct`;
                    const summary = document.createElement('h2');
                    summary.className = 'page-title';
                    summary.textContent = `You spotted ${session.correct}/${session.cards.length} traps`;
                    content.appendChild(summary);
                    return;
                }

                const card = session.cards[session.index];
                progress.textContent = `Statement ${session.index + 1}/${session.cards.length} · ${session.correct} correct · ${session.streak} streak`;
                const source = document.createElement('p');
                source.className = 'page-subtitle';
                source.textContent = `${card.subject} · ${card.testTitle}`;
                const statement = document.createElement('p');
                statement.className = 'trap-spotter-statement';
                statement.setAttribute('aria-label', 'Tap the incorrect word in this statement');
                let wordIndex = 0;
                card.statement.split(/(\s+)/).forEach(part => {
                    if (/^\s+$/.test(part)) {
                        statement.appendChild(document.createTextNode(part));
                        return;
                    }
                    const currentWordIndex = wordIndex++;
                    const word = document.createElement('button');
                    word.type = 'button';
                    word.className = 'trap-spotter-word';
                    word.textContent = part;
                    word.setAttribute('aria-label', `Select word ${currentWordIndex + 1}: ${part}`);
                    word.disabled = session.answered;
                    word.addEventListener('click', () => this.answerTrapSpotter(currentWordIndex));
                    statement.appendChild(word);
                });
                content.append(source, statement);
                noErrorButton.hidden = session.answered;
                nextButton.hidden = !session.answered;
            },

            answerTrapSpotter(selectedWordIndex) {
                const session = this.trapSpotterSession;
                const card = session?.cards?.[session.index];
                if (!session || !card || session.answered || session.complete) return;
                const isCorrect = card.noError
                    ? selectedWordIndex === null
                    : selectedWordIndex === card.wrongWordIndex;
                session.answered = true;
                session.correct += isCorrect ? 1 : 0;
                session.streak = isCorrect ? session.streak + 1 : 0;
                if (isCorrect) {
                    if (!this.trapSpotterSolvedIds.includes(card.id)) this.trapSpotterSolvedIds.push(card.id);
                    this.saveTrapSpotterProgress();
                    this.recordPracticeHistory('trapspotter', card.id);
                }
                const statement = document.querySelector('.trap-spotter-statement');
                statement?.querySelectorAll('.trap-spotter-word').forEach((word, index) => {
                    word.disabled = true;
                    if (index === selectedWordIndex) word.classList.add(isCorrect ? 'correct' : 'incorrect');
                    if (!card.noError && index === card.wrongWordIndex) word.classList.add('target');
                });
                const noErrorButton = document.getElementById('trap-spotter-no-error');
                noErrorButton.disabled = true;
                if (selectedWordIndex === null) noErrorButton.classList.add(isCorrect ? 'correct' : 'incorrect');

                const progress = document.getElementById('trap-spotter-progress');
                progress.textContent = `Statement ${session.index + 1}/${session.cards.length} · ${session.correct} correct · ${session.streak} streak`;
                noErrorButton.hidden = true;
                document.getElementById('trap-spotter-next').hidden = false;
                const feedback = document.getElementById('trap-spotter-feedback');
                feedback.textContent = card.noError
                    ? (isCorrect
                        ? 'Correct — there is no error in this statement.'
                        : 'Not quite — there is no incorrect word in this statement.')
                    : `${isCorrect ? 'Correct' : 'Not quite'} — "${card.wrongWord}" is the swapped word.${card.correctWord ? ` It should be "${card.correctWord}".` : ''}`;
                feedback.hidden = false;
            },

            nextTrapSpotter() {
                const session = this.trapSpotterSession;
                if (!session || !session.answered || session.complete) return;
                if (session.index + 1 >= session.cards.length) {
                    session.complete = true;
                } else {
                    session.index++;
                    session.answered = false;
                }
                this.renderTrapSpotterCard();
            },

            loadTrapSpotterHistory(container) {
                this.loadTrapSpotterProgress();
                const historyEntries = this.readPracticeHistory('trapspotter');
                const entryById = new Map(historyEntries.map(entry => [entry.id, entry]));
                this.trapSpotterSolvedIds.forEach(id => {
                    if (!entryById.has(id)) entryById.set(id, { id, completedAt: '' });
                });
                const cardsById = new Map(this.getTrapSpotterCards().map(card => [card.id, card]));
                const entries = Array.from(entryById.values())
                    .map(entry => ({ ...entry, card: cardsById.get(entry.id) }))
                    .filter(entry => entry.card)
                    .sort((left, right) => right.completedAt.localeCompare(left.completedAt));
                this.renderPracticeHistoryCards(container, entries, {
                    emptyMessage: 'Correctly spotted Trap Spotter statements will appear here.',
                    title: entry => `${entry.card.subject} · ${entry.card.testTitle}`,
                    description: entry => entry.card.statement,
                    actionText: 'Practice again',
                    onAction: entry => this.retryTrapSpotterHistory(entry.id)
                });
            },

            retryTrapSpotterHistory(cardId) {
                this.loadTrapSpotterProgress();
                this.trapSpotterSolvedIds = this.trapSpotterSolvedIds.filter(id => id !== cardId);
                this.saveTrapSpotterProgress();
                this.removePracticeHistory('trapspotter', cardId);
                this.trapSpotterRetryId = cardId;
                this.trapSpotterSession = null;
                this.showPage('trap-spotter-page');
            },

            renderPracticeHistoryCards(container, entries, config) {
                container.replaceChildren();
                if (!entries.length) {
                    const empty = document.createElement('div');
                    empty.className = 'card';
                    empty.textContent = config.emptyMessage;
                    container.appendChild(empty);
                    return;
                }
                entries.forEach(entry => {
                    const card = document.createElement('article');
                    card.className = 'test-card';
                    const title = document.createElement('h2');
                    title.className = 'test-card-title';
                    title.textContent = config.title(entry);
                    const description = document.createElement('p');
                    description.className = 'page-subtitle';
                    description.textContent = config.description(entry);
                    const completedAt = document.createElement('p');
                    completedAt.className = 'page-subtitle';
                    completedAt.textContent = entry.completedAt
                        ? `Correctly completed ${new Date(entry.completedAt).toLocaleString()}`
                        : 'Correctly completed';
                    const action = document.createElement('button');
                    action.type = 'button';
                    action.className = 'btn btn-ghost';
                    action.textContent = config.actionText;
                    action.addEventListener('click', () => void config.onAction(entry));
                    card.append(title, description, completedAt, action);
                    container.appendChild(card);
                });
            },

            async showHistorySection(section) {
                const containers = {
                    tests: 'history-list',
                    flashcards: 'flashcard-history-list',
                    mistakes: 'mistake-history-list',
                    trapspotter: 'trap-spotter-history-list'
                };
                this.historySection = containers[section] ? section : 'tests';
                Object.entries(containers).forEach(([key, id]) => {
                    const container = document.getElementById(id);
                    if (container) container.hidden = key !== this.historySection;
                    const button = document.querySelector(`[data-history-section="${key}"]`);
                    if (button) {
                        button.classList.toggle('active', key === this.historySection);
                        button.setAttribute('aria-pressed', String(key === this.historySection));
                    }
                });
                if (this.historySection === 'tests') {
                    await this.loadResultHistory();
                    return;
                }
                const container = document.getElementById(containers[this.historySection]);
                if (!container) return;
                try {
                    if (this.historySection === 'flashcards') await this.loadFlashcardHistory(container);
                    else if (this.historySection === 'mistakes') await this.loadMistakeHistory(container);
                    else this.loadTrapSpotterHistory(container);
                } catch (error) {
                    console.error(`Could not load ${this.historySection} history:`, error);
                    container.replaceChildren();
                    const message = document.createElement('div');
                    message.className = 'card';
                    message.textContent = 'Could not load this practice history. Please try again.';
                    container.appendChild(message);
                    this.notifyError(error, 'Could not load practice history.');
                }
            },

            async loadMistakeHistory(container) {
                const user = auth.currentUser;
                if (!user?.email) {
                    this.renderPracticeHistoryCards(container, [], {
                        emptyMessage: 'Sign in to view corrected mistakes.',
                        title: () => '',
                        description: () => '',
                        actionText: 'Practice again',
                        onAction: () => {}
                    });
                    return;
                }
                const profileSnapshot = await getDoc(doc(db, 'students', user.email.toLowerCase()));
                const profile = profileSnapshot.exists() ? profileSnapshot.data() : {};
                const entriesById = new Map(this.readPracticeHistory('mistakes').map(entry => [entry.id, entry]));
                (Array.isArray(profile.mistakeHistory) ? profile.mistakeHistory : []).forEach(id => {
                    if (typeof id === 'string' && !entriesById.has(id)) {
                        entriesById.set(id, { id, completedAt: '' });
                    }
                });
                const questionsById = new Map();
                this.tests.forEach(test => {
                    (Array.isArray(test.questions) ? test.questions : []).forEach((question, index) => {
                        questionsById.set(this.mistakeQuestionId(test.id, question, index), { test, question, index });
                    });
                });
                const entries = Array.from(entriesById.values())
                    .map(entry => ({ ...entry, item: questionsById.get(entry.id) }))
                    .filter(entry => entry.item)
                    .sort((left, right) => right.completedAt.localeCompare(left.completedAt));
                this.renderPracticeHistoryCards(container, entries, {
                    emptyMessage: 'Questions you answer correctly in Mistake Retry will appear here.',
                    title: entry => `${entry.item.test.title || 'Mock test'} · Question ${entry.item.index + 1}`,
                    description: entry => {
                        const content = entry.item.question.question ||
                            entry.item.question.text ||
                            entry.item.question.statement ||
                            'Question unavailable.';
                        return typeof content === 'string' ? content : 'Question content is available in the test.';
                    },
                    actionText: 'Retry this question',
                    onAction: entry => this.retryMistakeFromHistory(entry.id)
                });
            },

            async loadResultHistory() {
                const list = document.getElementById('history-list');
                if (!list) return;
                list.replaceChildren();
                const loading = document.createElement('div');
                loading.className = 'card';
                loading.textContent = 'Loading your test history…';
                list.appendChild(loading);
                try {
                    const [resultSnapshot, sessionSnapshot] = await Promise.all([
                        getDocs(query(collection(db, 'results'), where('email', '==', this.state.userEmail))),
                        getDocs(query(collection(db, 'sessions'), where('email', '==', this.state.userEmail)))
                    ]);
                    const results = resultSnapshot.docs.map(item => ({ id: item.id, ...item.data() }))
                        .sort((left, right) => String(right.timestamp || '').localeCompare(String(left.timestamp || '')));
                    const completedTestIds = new Set(results.map(result => String(result.testId || '')));
                    const pausedSessions = sessionSnapshot.docs
                        .map(item => ({ id: item.id, ...item.data() }))
                        .filter(session => {
                            const testId = String(session.testId || '');
                            return testId && !completedTestIds.has(testId) && !session.state?.isSubmitted;
                        })
                        .sort((left, right) => String(right.lastSaved || '').localeCompare(String(left.lastSaved || '')));
                    list.replaceChildren();
                    if (!results.length && !pausedSessions.length) {
                        const empty = document.createElement('div');
                        empty.className = 'card';
                        empty.textContent = 'No test history yet. Paused and completed tests will appear here.';
                        list.appendChild(empty);
                        return;
                    }

                    pausedSessions.forEach(session => {
                        const card = document.createElement('article');
                        card.className = 'test-card';
                        const title = document.createElement('h2');
                        title.className = 'test-card-title';
                        title.textContent = this.tests.find(test => test.id === session.testId)?.title || session.testId || 'Paused test';
                        const status = document.createElement('p');
                        status.className = 'page-subtitle';
                        status.textContent = `Paused · Last saved ${session.lastSaved ? new Date(session.lastSaved).toLocaleString() : 'time unavailable'}`;
                        const resume = document.createElement('button');
                        resume.className = 'btn btn-primary';
                        resume.type = 'button';
                        resume.textContent = 'Resume test';
                        resume.addEventListener('click', () => void this.resumeTest(session.testId));
                        card.append(title, status, resume);
                        list.appendChild(card);
                    });

                    results.forEach(result => {
                        const card = document.createElement('article');
                        card.className = 'test-card';
                        const title = document.createElement('h2');
                        title.className = 'test-card-title';
                        title.textContent = this.tests.find(test => test.id === result.testId)?.title || result.testId || 'Completed test';
                        const score = document.createElement('p');
                        score.className = 'page-subtitle';
                        score.textContent = `Score ${Number(result.score) || 0} · ${Number(result.correct) || 0} correct · ${result.timestamp ? new Date(result.timestamp).toLocaleString() : 'Date unavailable'}`;
                        const open = document.createElement('button');
                        open.className = 'btn btn-primary';
                        open.type = 'button';
                        open.textContent = 'Review result';
                        open.addEventListener('click', () => void this.openHistoricalResult(result));
                        card.append(title, score, open);
                        list.appendChild(card);
                    });
                } catch (error) {
                    console.error('Could not load result history:', error);
                    list.replaceChildren();
                    const message = document.createElement('div');
                    message.className = 'card';
                    message.textContent = 'Could not load your result history. Please try again.';
                    list.appendChild(message);
                    this.notifyError(error, 'Could not load result history.');
                }
            },

            async openHistoricalResult(result) {
                try {
                    let test = this.tests.find(item => item.id === result.testId);
                    if (!test) {
                        const snapshot = await getDoc(doc(db, 'tests', result.testId));
                        if (snapshot.exists()) test = { id: snapshot.id, ...snapshot.data() };
                    }
                    if (!test || !Array.isArray(test.questions)) {
                        throw new Error('The question set for this historical result is unavailable.');
                    }
                    this.selectedTest = test;
                    this.questions = test.questions;
                    this.state.testId = result.testId;
                    this.state.responses = result.responses || {};
                    this.state.questionTimesSec = result.questionTimesSec || {};
                    this.state.currentIndex = 0;
                    this.state.isSubmitted = true;
                    await this.showResultAnalytics(result);
                } catch (error) {
                    console.error('Could not open historical result:', error);
                    this.notifyError(error, 'Could not open this result.');
                }
            },

            toggleMobileTools(forceOpen) {
                const testInterface = document.getElementById('test-interface');
                const toggle = document.getElementById('mobile-tools-toggle');
                const label = document.getElementById('mobile-tools-toggle-label');
                if (!testInterface || !toggle) return;

                const isOpen = typeof forceOpen === 'boolean'
                    ? forceOpen
                    : !testInterface.classList.contains('mobile-tools-open');
                testInterface.classList.toggle('mobile-tools-open', isOpen);
                toggle.setAttribute('aria-expanded', String(isOpen));
                toggle.setAttribute('aria-label', isOpen
                    ? 'Hide question palette, Submit, and Quit controls'
                    : 'Show question palette, Submit, and Quit controls');
                if (label) label.textContent = isOpen ? 'Hide palette' : 'Palette';
            },

            startTest(isResume = false) {
                if (!this.selectedTest) {
                    this.notify('Please select a test first.', 'info');
                    return;
                }
                const resumingAttempt = isResume || this.isResumingTest;
                if (!resumingAttempt && !document.getElementById('accept-check').checked) {
                    this.notify('Please accept the instructions before starting.', 'info');
                    return;
                }
                this.isResumingTest = false;
                const existingStartTime = Number(this.state.testStartedAt);
                if (!resumingAttempt) {
                    this.state.testStartedAt = Date.now();
                    this.state.tabSwitches = 0;
                    this.state.tabSwitchTrackingAvailable = true;
                } else {
                    this.state.testStartedAt = Number.isFinite(existingStartTime) && existingStartTime > 0
                        ? existingStartTime
                        : null;
                    if (typeof this.state.tabSwitchTrackingAvailable !== 'boolean') {
                        this.state.tabSwitchTrackingAvailable = Number.isInteger(Number(this.state.tabSwitches)) &&
                            Number(this.state.tabSwitches) >= 0;
                    }
                    if (!Number.isInteger(Number(this.state.tabSwitches)) || Number(this.state.tabSwitches) < 0) {
                        this.state.tabSwitches = 0;
                    } else {
                        this.state.tabSwitches = Number(this.state.tabSwitches);
                    }
                }
                this.state.offlineTestPhase = Number(this.state.timeLeft) > 0 ? 'active' : 'awaiting-submit';
                this.state.activeQuestionStartedAt = this.state.offlineTestPhase === 'active' ? Date.now() : null;
                this.requestTestFullscreen();
                if (this.pageRoute !== 'test') {
                    this.showPage('test-interface');
                    return;
                }
                this.toggleMobileTools(false);
                this.showPage('test-interface');
                this.startDistractionShield();
                this.initPalette();
                this.renderQuestion();
                this.updateTimerDisplay();
                if (this.state.offlineTestPhase === 'active') {
                    this.showOfflineTestGate(false);
                    this.startTimer();
                } else {
                    this.showOfflineTestGate(false);
                    this.handleTestConnectivityChange();
                }
                void this.saveToLocal();
            },

            initPalette() {
                const grid = document.getElementById('palette-grid');
                grid.innerHTML = '';
                const count = this.questions.length;
                for (let i = 0; i < count; i++) {
                    const div = document.createElement('div');
                    div.id = `pal-${i}`;
                    const status = this.state.responses[i]?.status || 'not-visited';
                    div.className = `q-num status-${status}`;
                    if (i === this.state.currentIndex) div.classList.add('current');
                    div.innerText = i + 1;
                    div.onclick = () => {
                        if (!this.canSolveTest()) return;
                        if (i !== this.state.currentIndex) {
                            this.accrueActiveQuestionTime();
                            this.markVisited(this.state.currentIndex);
                            this.state.currentIndex = i;
                            this.state.activeQuestionStartedAt = Date.now();
                        }
                        this.renderQuestion();
                    };
                    grid.appendChild(div);
                }
                this.updateLegend();
            },

            getStorageImageUrl(path) {
                const value = (path || '').trim();
                if (!value) return '';
                if (this.isCloudinaryUrl(value)) return value;
                if (/^(https?:|data:|blob:)/i.test(value)) return value;
                if (/^gs:/i.test(value)) return '';
                if (this.isLocalFilePath(value)) return '';
                return this.getCloudinaryUrl(value);
            },

            getQuestionType(q) {
                const supportedTypes = ['direct', 'assertion-reason', 'match', 'statement', 'passage', 'diagram', 'equation', 'numerical', 'scenario'];
                const explicitType = String(q?.type || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
                if (supportedTypes.includes(explicitType)) return explicitType;

                const text = String(q?.text || q?.question || '');
                const hasAssertion = !!(q?.assertion || q?.assertionText) || /assertion(?:\s*\(\s*a\s*\))?\s*[:.)-]/i.test(text);
                const hasReason = !!(q?.reason || q?.reasonText) || /reason(?:\s*\(\s*r\s*\))?\s*[:.)-]/i.test(text);
                if (hasAssertion && hasReason) return 'assertion-reason';

                const columnA = q?.columnA ?? q?.list1 ?? q?.leftColumn;
                const columnB = q?.columnB ?? q?.list2 ?? q?.rightColumn;
                const hasColumns = columnA !== undefined && columnB !== undefined;
                if (hasColumns || /(?:list\s*[-–]?\s*i{1,2}|column\s*a|match the following)/i.test(text)) return 'match';

                if (Array.isArray(q?.statements || q?.statementList) || /\bstatement\s+(?:[ivxlcdm]+|\d+)\b/i.test(text)) return 'statement';
                return 'direct';
            },

            getQuestionText(q) {
                return String(q?.question || q?.text || q?.equation || q?.expression || q?.scenario || '');
            },

            formatQuestionField(value) {
                if (value === undefined || value === null) return '';
                if (Array.isArray(value)) return value.map(item => this.formatQuestionField(item)).filter(Boolean).join('<br>');
                if (typeof value === 'object') {
                    if (value.text || value.content || value.value || value.statement) {
                        return this.formatQuestionField(value.text || value.content || value.value || value.statement);
                    }
                    return Object.entries(value).map(([label, item]) =>
                        `<div><strong>${label}:</strong> ${this.formatQuestionField(item)}</div>`
                    ).join('');
                }
                return String(value);
            },

            getStatementEntries(q, text) {
                const statementEntries = q?.statements || q?.statementList;
                if (Array.isArray(statementEntries)) {
                    return statementEntries.map((item, index) => {
                        const fallbackLabel = ['I', 'II', 'III', 'IV', 'V'][index] || String(index + 1);
                        if (item && typeof item === 'object') {
                            return {
                                label: item.label || `Statement ${fallbackLabel}`,
                                text: this.formatQuestionField(item.text || item.statement || item.content || '')
                            };
                        }
                        const statement = String(item || '');
                        const labeled = statement.match(/^\s*Statement\s+([ivxlcdm]+|\d+)\b\s*[:.)-]?\s*([\s\S]*)$/i);
                        return labeled
                            ? { label: `Statement ${labeled[1].toUpperCase()}`, text: labeled[2] }
                            : { label: `Statement ${fallbackLabel}`, text: statement };
                    });
                }

                const entries = [];
                const matcher = /Statement\s+([ivxlcdm]+|\d+)\b\s*[:.)-]?\s*([\s\S]*?)(?=\s*Statement\s+(?:[ivxlcdm]+|\d+)\b|$)/gi;
                let match;
                while ((match = matcher.exec(text)) !== null) {
                    entries.push({ label: `Statement ${match[1].toUpperCase()}`, text: match[2].trim() });
                }
                return entries;
            },

            getColumnItems(value) {
                if (Array.isArray(value)) {
                    return value.map(item => {
                        if (item && typeof item === 'object') return this.formatQuestionField(item.text || item.label || item.value || '');
                        return String(item ?? '');
                    }).filter(item => item.trim());
                }
                if (value && typeof value === 'object') {
                    return Object.values(value).map(item => this.formatQuestionField(item)).filter(item => item.trim());
                }
                if (value === undefined || value === null || value === '') return [];
                return String(value)
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/<\/(?:p|li|div)>/gi, '\n')
                    .split(/\r?\n/)
                    .map(item => item.trim().replace(/^(?:[-*]\s*|\([IVXLCDM]+\)[.)]?\s*|\(\d+\)[.)]?\s*|\([A-D]\)[.)]?\s*|[A-D][.)]\s*|(?:[IVXLCDM]+|\d+)[.)]\s*)/i, ''))
                    .filter(Boolean);
            },

            getPlainMatchText(value) {
                return String(value === undefined || value === null ? '' : value)
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/<\/(?:p|li|div|tr|td|th|h[1-6])>/gi, '\n')
                    .replace(/<[^>]*>/g, ' ')
                    .replace(/&nbsp;/gi, ' ')
                    .replace(/&amp;/gi, '&')
                    .split(/\r?\n/)
                    .map(line => line.replace(/[ \t]+/g, ' ').trim())
                    .filter(Boolean)
                    .join('\n');
            },

            getCleanMatchItems(value) {
                if (Array.isArray(value)) {
                    return value.map(item => this.getCleanMatchItems(item)).flat();
                }
                if (value && typeof value === 'object') {
                    const itemText = value.text || value.label || value.value || value.content;
                    return itemText !== undefined
                        ? this.getCleanMatchItems(itemText)
                        : Object.values(value).map(item => this.getCleanMatchItems(item)).flat();
                }
                const plainText = this.getPlainMatchText(value);
                if (!plainText) return [];
                const directive = /(?:^|\s)(?:choose\b|select\b|which\s+of\s+the\s+following\b|the\s+correct\s+(?:answer|option)\b|answer\s+choices\b|match\s+(?:the\s+following|with|to)\b|figure\b|diagram\b|image\b|caption\b|note\s*:)/i;
                const directiveMatch = directive.exec(plainText);
                const content = directiveMatch ? plainText.slice(0, directiveMatch.index).trim() : plainText;
                const itemLines = content.split(/\s+(?=(?:\([ivxlcdm]+\)|\([a-d]\)|\(\d+\)|[ivxlcdm]+[.)]|[a-d][.)]|\d+[.)])\s+)/i);
                return itemLines.flatMap(line => this.getColumnItems(line))
                    .map(item => item.trim())
                    .filter(item => item && !/^(?:with\b|match\b|choose\b|select\b|which\b|figure\b|fig\.?\b|diagram\b|image\b|caption\b|note\b)/i.test(item))
                    .slice(0, 30);
            },

            getMatchColumns(q, text) {
                const plainText = this.getPlainMatchText(text);
                const listARegex = /(?:List\s*[-–]?\s*I\b|Column\s*A\b)\s*[:：-]?\s*/i;
                const listBRegex = /(?:List\s*[-–]?\s*II\b|Column\s*B\b)\s*[:：-]?\s*/i;
                const listAMatch = listARegex.exec(plainText);
                const listBMatch = listBRegex.exec(plainText);
                const columnAValue = q?.columnA ?? q?.list1 ?? q?.leftColumn;
                const columnBValue = q?.columnB ?? q?.list2 ?? q?.rightColumn;
                let parsedA = '';
                let parsedB = '';
                if (listAMatch && listBMatch && listBMatch.index > listAMatch.index) {
                    parsedA = plainText.slice(listAMatch.index + listAMatch[0].length, listBMatch.index);
                    parsedB = plainText.slice(listBMatch.index + listBMatch[0].length);
                }
                const columnA = this.getCleanMatchItems(columnAValue !== undefined ? columnAValue : parsedA);
                const columnB = this.getCleanMatchItems(columnBValue !== undefined ? columnBValue : parsedB);
                return { columnA, columnB };
            },

            getQuestionContentMarkup(q) {
                const text = this.getQuestionText(q);
                const type = this.getQuestionType(q);
                const makePrompt = value => value ? `<div class="question-text">${value}</div>` : '';

                if (type === 'assertion-reason') {
                    const assertionMatch = text.match(/Assertion(?:\s*\(\s*A\s*\))?\s*[:.)-]\s*([\s\S]*?)(?=Reason(?:\s*\(\s*R\s*\))?\s*[:.)-]|$)/i);
                    const reasonMatch = text.match(/Reason(?:\s*\(\s*R\s*\))?\s*[:.)-]\s*([\s\S]*)$/i);
                    const assertion = this.formatQuestionField(q.assertion || q.assertionText || (assertionMatch && assertionMatch[1].replace(/^\s*<\/[^>]+>\s*/, '').trim()));
                    const reason = this.formatQuestionField(q.reason || q.reasonText || (reasonMatch && reasonMatch[1].replace(/^\s*<\/[^>]+>\s*/, '').trim()));
                    const firstLabel = text.search(/(?:Assertion(?:\s*\(\s*A\s*\))?|Reason(?:\s*\(\s*R\s*\))?)\s*[:.)-]/i);
                    const prompt = q.prompt || (firstLabel >= 0 ? text.slice(0, firstLabel).trim() : '');
                    const blocks = assertion || reason
                        ? `<div class="neet-ar-box">
                            ${assertion ? `<div class="neet-ar-item"><span class="neet-ar-label">Assertion (A)</span><div>${assertion}</div></div>` : ''}
                            ${reason ? `<div class="neet-ar-item"><span class="neet-ar-label">Reason (R)</span><div>${reason}</div></div>` : ''}
                        </div>`
                        : makePrompt(text);
                    return `${makePrompt(prompt)}${blocks}`;
                }

                if (type === 'match') {
                    const columns = this.getMatchColumns(q, text);
                    if (!columns.columnA.length || !columns.columnB.length) {
                        return makePrompt(q.prompt || text);
                    }
                    const firstList = text.search(/(?:List\s*[-–]?\s*I\b|Column\s*A\b)\s*[:：-]?/i);
                    const prompt = q.prompt || (firstList >= 0 ? text.slice(0, firstList).trim() : text);
                    const rows = Math.max(columns.columnA.length, columns.columnB.length);
                    const tableRows = Array.from({ length: rows }, (_, index) =>
                        `<tr><td>${columns.columnA[index] || ''}</td><td>${columns.columnB[index] || ''}</td></tr>`
                    ).join('');
                    return `${makePrompt(prompt)}
                        <div class="neet-match-wrap">
                            <table class="neet-match-table">
                                <thead><tr><th>List-I / Column A</th><th>List-II / Column B</th></tr></thead>
                                <tbody>${tableRows}</tbody>
                            </table>
                        </div>`;
                }

                if (type === 'statement') {
                    const statements = this.getStatementEntries(q, text);
                    const firstStatement = text.search(/\bStatement\s+(?:[ivxlcdm]+|\d+)\b/i);
                    const prompt = q.prompt || (firstStatement >= 0 ? text.slice(0, firstStatement).trim() : text);
                    const list = statements.length
                        ? `<ol class="neet-stmt-list">${statements.map(item => `<li><span class="neet-stmt-label">${item.label}</span><div>${item.text}</div></li>`).join('')}</ol>`
                        : '';
                    return `${makePrompt(prompt)}${list}`;
                }

                if (type === 'passage') {
                    const passage = this.formatQuestionField(q.passage || q.comprehension || q.paragraph || q.data || q.context || '');
                    const passageMarkup = passage
                        ? `<div class="neet-passage-box"><div class="neet-passage-title">Passage / Data</div><div>${passage}</div></div>`
                        : '';
                    return `${passageMarkup}${makePrompt(text)}`;
                }

                return makePrompt(text);
            },

            getCloudinaryUrl(path) {
                const normalized = (path || '').replace(/^\/+/, '').replace(/\\/g, '/').split('/').map(encodeURIComponent).join('/');
                return `https://res.cloudinary.com/${CLOUDINARY_CONFIG.cloudName}/image/upload/${normalized}`;
            },

            getQuestionImagePath(test, subject, imageNumber) {
                const imageFolder = this.normalizeStorageFolder(test?.imageFolder || test?.imagePath || test?.id || '');
                const normalizedSubject = String(subject || '').toLowerCase();
                if (!imageFolder || !normalizedSubject) return '';
                const folderIncludesSubject = imageFolder.toLowerCase() === normalizedSubject ||
                    imageFolder.toLowerCase().endsWith(`/${normalizedSubject}`);
                const folder = folderIncludesSubject ? imageFolder : `${imageFolder}/${normalizedSubject}`;
                return `${folder}/q${imageNumber}`;
            },

            getQuestionImageMarkup(qIndex, renderToken = this.state.currentView === 'test-interface' ? this.imageRenderToken : -1) {
                const q = this.questions[qIndex];
                if (!q) return '';
                const width = Math.max(20, Math.min(100, Math.round(this.state.imageScale * 100)));
                const explicitImage = q.image || q.img || q.imageUrl || '';
                let srcCandidates = explicitImage
                    ? this.getStorageImageCandidates(explicitImage, this.selectedTest)
                    : [];
                if (!srcCandidates.length && q.hasImage === true && this.selectedTest?.imageFolder && q.subject) {
                    const imagePath = this.getQuestionImagePath(this.selectedTest, q.subject, qIndex + 1);
                    srcCandidates = this.getStorageImageCandidates(imagePath, this.selectedTest);
                }
                if (!srcCandidates.length) return '';
                this.imagePendingLoads += 1;
                const srcAttr = srcCandidates.map(src => src.replace(/"/g, '&quot;')).join('||');
                return `<img class="question-image" src="${srcCandidates[0]}" alt="Question ${qIndex + 1} figure" style="width:${width}%;display:none" data-render-token="${renderToken}" data-src-index="0" data-srcs="${srcAttr}" onload="app.handleImageLoaded(true,false,${renderToken},this)" onerror="app.tryNextImageSrc(this)">`;
            },

            getOptionImageMarkup(qIndex, optIndex, renderToken = this.state.currentView === 'test-interface' ? this.imageRenderToken : -1) {
                const q = this.questions[qIndex];
                const option = q?.options?.[optIndex];
                const width = Math.max(20, Math.min(100, Math.round(this.state.imageScale * 100)));
                let src = option?.image || option?.img || option?.imageUrl || '';
                const srcCandidates = src ? this.getStorageImageCandidates(src) : [];
                if (!srcCandidates.length) return '';
                this.imagePendingLoads += 1;
                const srcAttr = srcCandidates.map(s => s.replace(/"/g, '&quot;')).join('||');
                return `<img class="option-image" src="${srcCandidates[0]}" alt="Question ${qIndex + 1} option ${optIndex + 1}" style="width:${width}%;display:none" data-render-token="${renderToken}" data-src-index="0" data-srcs="${srcAttr}" onerror="app.tryNextImageSrc(this)" onload="app.handleImageLoaded(true,false,${renderToken},this)">`;
            },

            renderQuestion() {
                const q = this.questions[this.state.currentIndex];
                const resp = this.state.responses[this.state.currentIndex];
                if (!q || !resp) return;
                if (this.state.activeQuestionStartedAt === null || this.state.activeQuestionStartedAt === undefined ||
                    !Number.isFinite(Number(this.state.activeQuestionStartedAt)) || Number(this.state.activeQuestionStartedAt) <= 0) {
                    this.state.activeQuestionStartedAt = Date.now();
                }
                if (!Number.isFinite(this.state.questionFontSize)) this.state.questionFontSize = 18;

                document.getElementById('display-q-num').innerText = `Question No. ${this.state.currentIndex + 1}`;
                const label = document.getElementById('image-size-label');
                if (label) {
                    label.innerText = `${Math.round(this.state.imageScale * 100)}%`;
                }
                this.imageRenderToken += 1;
                const renderToken = this.imageRenderToken;
                this.imageHasLoaded = false;
                this.imagePendingLoads = 0;
                this.setZoomPanelVisibility(false);

                let html = this.getQuestionContentMarkup(q);
                const questionImageMarkup = this.getQuestionImageMarkup(this.state.currentIndex, renderToken);
                if (questionImageMarkup) html += questionImageMarkup;

                q.options.forEach((opt, idx) => {
                    const active = resp.option === idx ? 'selected' : '';
                    const optionImageMarkup = this.getOptionImageMarkup(this.state.currentIndex, idx, renderToken);
                    html += `
                        <label class="option ${active}">
                            <input type="radio" name="opt" ${resp.option === idx ? 'checked' : ''} onchange="app.selectOption(${idx})">
                            <span class="option-text">${idx + 1}. ${opt.text || opt}</span>
                            ${optionImageMarkup}
                        </label>`;
                });
                const confidenceLevels = [
                    ['sure', 'Sure'],
                    ['half', '50-50'],
                    ['guess', 'Guess']
                ];
                html += `
                    <div class="confidence-selector" role="group" aria-label="How confident are you in this answer?">
                        <span class="confidence-selector-label">Confidence</span>
                        ${confidenceLevels.map(([value, label]) => `
                            <button class="confidence-button" type="button" data-confidence="${value}"
                                aria-pressed="${resp.confidence === value}"
                                onclick="app.setQuestionConfidence('${value}')">${label}</button>
                        `).join('')}
                    </div>`;
                const questionArea = document.getElementById('question-area');
                questionArea.style.setProperty('--question-font-size', `${this.state.questionFontSize}px`);
                questionArea.innerHTML = html;
                this.renderMath(questionArea);

                this.updatePaletteUI(this.state.currentIndex);
                this.syncTabs();
                this.saveToLocal();
            },

            adjustQuestionFontSize(delta) {
                const currentSize = Number(this.state.questionFontSize) || 18;
                this.state.questionFontSize = Math.max(14, Math.min(30, currentSize + delta));
                const questionArea = document.getElementById('question-area');
                if (questionArea) {
                    questionArea.style.setProperty('--question-font-size', `${this.state.questionFontSize}px`);
                }
                this.saveToLocal();
            },

            selectOption(idx) {
                if (!this.canSolveTest()) return;
                const resp = this.state.responses[this.state.currentIndex];
                const options = this.questions[this.state.currentIndex]?.options;
                if (!resp || !Array.isArray(options) || idx < 0 || idx >= options.length) return;
                this.appendChoiceTimeline(resp, idx, this.state.currentIndex);
                resp.option = idx;
                resp.status = 'answered';
                this.updatePaletteUI(this.state.currentIndex);
                this.saveToLocal();

                const optionEls = document.querySelectorAll('#question-area .option');
                optionEls.forEach((optionEl, optionIndex) => {
                    const input = optionEl.querySelector('input');
                    if (optionIndex === idx) {
                        optionEl.classList.add('selected');
                        if (input) input.checked = true;
                    } else {
                        optionEl.classList.remove('selected');
                        if (input) input.checked = false;
                    }
                });
            },

            appendChoiceTimeline(response, option, questionIndex) {
                const history = String(response.choiceTimeline || '')
                    .split(',')
                    .filter(entry => /^(?:-|\d+)@\d+$/.test(entry));
                history.push(`${option === null ? '-' : option}@${this.getQuestionElapsedSeconds(questionIndex)}`);
                response.choiceTimeline = history.join(',');
            },

            getQuestionElapsedSeconds(index) {
                const stored = Number(this.state.questionTimesSec?.[index]);
                const elapsedBeforeVisit = Number.isFinite(stored) ? Math.max(0, stored) : 0;
                const startedAt = Number(this.state.activeQuestionStartedAt);
                const activeElapsed = index === this.state.currentIndex && Number.isFinite(startedAt) && startedAt > 0
                    ? Math.max(0, (Date.now() - startedAt) / 1000)
                    : 0;
                return Math.floor(elapsedBeforeVisit + activeElapsed);
            },

            setQuestionConfidence(level) {
                if (!this.canSolveTest()) return;
                const allowedLevels = ['sure', 'half', 'guess'];
                const response = this.state.responses[this.state.currentIndex];
                if (!response || !allowedLevels.includes(level)) return;
                response.confidence = response.confidence === level ? '' : level;
                document.querySelectorAll('#question-area .confidence-button').forEach(button => {
                    button.setAttribute('aria-pressed', String(button.dataset.confidence === response.confidence));
                });
                this.saveToLocal();
            },

            saveAndNext() {
                if (!this.canSolveTest()) return;
                const resp = this.state.responses[this.state.currentIndex];
                resp.status = (resp.option !== null) ? 'answered' : 'not-answered';
                this.updatePaletteUI(this.state.currentIndex);
                if (this.state.currentIndex === this.questions.length - 1) {
                    this.openConfirmModal({
                        title: 'Submit this test?',
                        message: 'You are on the final question. Submit your answers now?',
                        confirmText: 'Submit Test',
                        onConfirm: () => this.submitTrigger()
                    });
                    return;
                }
                this.navigate(1);
            },

            markForReview() {
                if (!this.canSolveTest()) return;
                const resp = this.state.responses[this.state.currentIndex];
                resp.status = (resp.option !== null) ? 'answered-review' : 'review';
                this.updatePaletteUI(this.state.currentIndex);
                this.navigate(1);
            },

            clearResponse() {
                if (!this.canSolveTest()) return;
                const response = this.state.responses[this.state.currentIndex];
                if (response.option !== null && response.option !== undefined) {
                    this.appendChoiceTimeline(response, null, this.state.currentIndex);
                }
                response.option = null;
                response.status = 'not-answered';
                this.updatePaletteUI(this.state.currentIndex);
                this.saveToLocal();
                this.renderQuestion();
            },

            updatePaletteUI(idx) {
                document.querySelectorAll('.q-num.current').forEach(el => el.classList.remove('current'));
                const el = document.getElementById(`pal-${idx}`);
                if (el) {
                    el.className = `q-num status-${this.state.responses[idx].status} current`;
                }
                this.updateLegend();
            },

            updateLegend() {
                const counts = { 'not-visited': 0, 'not-answered': 0, 'answered': 0, 'review': 0, 'answered-review': 0 };
                Object.values(this.state.responses).forEach(r => counts[r.status]++);

                const legendBoxes = document.querySelectorAll('.legend-item .q-num');
                legendBoxes[0].innerText = counts['not-visited'];
                legendBoxes[1].innerText = counts['not-answered'];
                legendBoxes[2].innerText = counts['answered'];
                legendBoxes[3].innerText = counts['review'];
                legendBoxes[4].innerText = counts['answered-review'];
            },

            navigate(step) {
                if (!this.canSolveTest()) return;
                const nextIndex = Math.min(this.questions.length - 1, Math.max(0, this.state.currentIndex + step));
                if (nextIndex !== this.state.currentIndex) {
                    this.accrueActiveQuestionTime();
                    this.markVisited(this.state.currentIndex);
                    this.state.currentIndex = nextIndex;
                    this.state.activeQuestionStartedAt = Date.now();
                }
                this.renderQuestion();
            },

            accrueActiveQuestionTime() {
                if (this.state.activeQuestionStartedAt === null || this.state.activeQuestionStartedAt === undefined) return;
                const startedAt = Number(this.state.activeQuestionStartedAt);
                const index = this.state.currentIndex;
                if (!Number.isFinite(startedAt) || startedAt <= 0 || !Number.isInteger(index)) return;
                const elapsedSec = Math.max(0, (Date.now() - startedAt) / 1000);
                const previousTime = Number(this.state.questionTimesSec?.[index]);
                const existing = Number.isFinite(previousTime) ? Math.max(0, previousTime) : 0;
                this.state.questionTimesSec = this.state.questionTimesSec || {};
                this.state.questionTimesSec[index] = existing + elapsedSec;
                if (this.state.responses[index]) {
                    this.state.responses[index].timeSpentSec = this.state.questionTimesSec[index];
                }
                this.state.activeQuestionStartedAt = Date.now();
            },

            markVisited(idx) {
                const resp = this.state.responses[idx];
                if (resp && resp.status === 'not-visited') {
                    resp.status = 'not-answered';
                    this.updatePaletteUI(idx);
                }
            },

            syncTabs() {
                const idx = this.state.currentIndex;
                const tabs = document.querySelectorAll('.tab');
                tabs.forEach(t => t.classList.remove('active'));
                const currentSubject = this.questions[idx]?.subject?.toLowerCase();
                const activeTab = Array.from(tabs).find(t => t.dataset.range === currentSubject);
                if (activeTab) {
                    activeTab.classList.add('active');
                } else if (tabs[0]) {
                    tabs[0].classList.add('active');
                }
            },

            updateTimerDisplay() {
                const timer = document.getElementById('timer');
                if (!timer) return;
                const remaining = Math.max(0, Number(this.state.timeLeft) || 0);
                const h = Math.floor(remaining / 3600);
                const m = Math.floor((remaining % 3600) / 60);
                const s = remaining % 60;
                timer.innerText = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
                timer.classList.toggle('timer-critical', remaining < 5 * 60);
                timer.classList.toggle('timer-warning', remaining >= 5 * 60 && remaining < 15 * 60);
            },

            startTimer() {
                if (this.state.offlineTestPhase !== 'active' || this.state.isSubmitted) return;
                clearInterval(this.timerId);
                this.updateTimerDisplay();
                this.timerId = setInterval(() => {
                    const timeBeforeTick = Number(this.state.timeLeft) || 0;
                    if (timeBeforeTick > 0) this.state.timeLeft = timeBeforeTick - 1;
                    if (this.state.timeLeft > 0 && this.state.timeLeft % 5 === 0) this.saveToLocal();
                    this.updateTimerDisplay();

                    const testTimerExpired = timeBeforeTick > 0 && this.state.timeLeft <= 0;
                    if (testTimerExpired && !this.state.isSubmitted) {
                        this.accrueActiveQuestionTime();
                        this.state.activeQuestionStartedAt = null;
                        this.state.offlineTestPhase = 'awaiting-submit';
                        clearInterval(this.timerId);
                        this.timerId = null;
                        if (navigator.onLine) {
                            this.handleTestConnectivityChange();
                        } else {
                            this.showOfflineTestGate(
                                true,
                                'Time is up',
                                'Your test is saved on this device. Reconnect to submit your attempt.'
                            );
                            void this.saveToLocal();
                            this.notify('Time is up. Your saved test will submit when you reconnect.', 'info');
                        }
                    }
                }, 1000);
            },

            adjustImageScale(delta) {
                const newScale = Math.max(0.2, Math.min(1, this.state.imageScale + delta));
                this.state.imageScale = newScale;
                const label = document.getElementById('image-size-label');
                if (label) label.innerText = `${Math.round(newScale * 100)}%`;
                this.saveToLocal();
                this.renderQuestion();
            },

            handleImageLoaded(isLoaded, finalFailure = false, renderToken = this.imageRenderToken, imageElement = null) {
                if (isLoaded && imageElement) {
                    imageElement.style.display = '';
                    if (imageElement.classList.contains('option-image')) {
                        const option = imageElement.closest('.option');
                        if (option) option.classList.add('has-image');
                    }
                }
                if (Number(renderToken) !== this.imageRenderToken || this.state.currentView !== 'test-interface') return;
                if (finalFailure) {
                    this.imagePendingLoads = Math.max(0, this.imagePendingLoads - 1);
                    if (!this.imageHasLoaded && this.imagePendingLoads === 0) {
                        this.setZoomPanelVisibility(false);
                    }
                    return;
                }
                if (isLoaded) this.imageHasLoaded = true;
                this.imagePendingLoads = Math.max(0, this.imagePendingLoads - 1);
                if (this.imageHasLoaded) {
                    this.setZoomPanelVisibility(true);
                } else if (this.imagePendingLoads === 0) {
                    this.setZoomPanelVisibility(false);
                }
            },

            setZoomPanelVisibility(visible) {
                const panel = document.getElementById('image-zoom-panel');
                if (panel) panel.classList.toggle('hidden', !visible);
            },

            setupUnloadListener() {
                window.addEventListener('beforeunload', () => {
                    if (!this.state.isSubmitted && this.state.userEmail && this.state.testId) {
                        this.accrueActiveQuestionTime();
                        this.state.activeQuestionStartedAt = null;
                        localStorage.setItem(`neet_state_${this.state.userEmail}_${this.state.testId}`, JSON.stringify(this.state));
                        void this.saveSessionToFirebase();
                    }
                });
            },

            saveToLocal() {
                if (!this.state.userEmail || !this.state.testId) return;
                localStorage.setItem(`neet_state_${this.state.userEmail}_${this.state.testId}`, JSON.stringify(this.state));
                return this.saveSessionToFirebase();
            },

            submitTrigger() {
                if (this.state.offlineTestPhase !== 'active') {
                    if (this.state.offlineTestPhase === 'awaiting-submit') {
                        this.handleTestConnectivityChange();
                    } else {
                        this.notify('The test is already being submitted or has ended.', 'info');
                    }
                    return;
                }
                if (!navigator.onLine) {
                    this.notify('Reconnect to the internet to submit the test.', 'info');
                    void this.saveToLocal();
                    return;
                }
                this.accrueActiveQuestionTime();
                this.state.activeQuestionStartedAt = null;
                clearInterval(this.timerId);
                this.timerId = null;
                this.state.offlineTestPhase = 'submitting';
                this.showOfflineTestGate(false);
                void this.submitTest();
            },

            updateSubmissionProgress(percent, message, status = 'in-progress') {
                const container = document.getElementById('submission-progress');
                const track = container?.querySelector('[role="progressbar"]');
                const bar = document.getElementById('submission-progress-bar');
                const statusLabel = document.getElementById('submission-progress-label');
                const percentLabel = document.getElementById('submission-progress-percent');
                const messageLabel = document.getElementById('submission-progress-message');
                if (!container || !track || !bar || !statusLabel || !percentLabel || !messageLabel) return;

                const boundedPercent = Math.max(0, Math.min(100, Math.round(percent)));
                container.classList.remove('hidden', 'complete', 'pending');
                if (status === 'complete' || status === 'pending') container.classList.add(status);
                statusLabel.textContent = status === 'complete'
                    ? 'Submission complete'
                    : status === 'pending' ? 'Upload pending' : 'Submitting test';
                bar.style.width = `${boundedPercent}%`;
                track.setAttribute('aria-valuenow', String(boundedPercent));
                track.setAttribute('aria-valuetext', message);
                percentLabel.textContent = `${boundedPercent}%`;
                messageLabel.textContent = message;
            },

            mistakeQuestionId(testId, question, index) {
                const questionId = question?.question_id ?? question?.questionId ?? question?.id ?? index;
                return `${String(testId)}::${String(questionId)}`;
            },

            collectMistakeIds(responses) {
                return this.questions.reduce((mistakes, question, index) => {
                    const option = responses?.[index]?.option;
                    if (option === null || option === undefined || option !== question.correct) {
                        mistakes.push(this.mistakeQuestionId(this.state.testId, question, index));
                    }
                    return mistakes;
                }, []);
            },

            async submitTest() {
                if (this.state.isSubmitted) return;
                if (this.state.offlineTestPhase !== 'submitting' || !navigator.onLine) {
                    this.state.offlineTestPhase = navigator.onLine ? 'active' : 'awaiting-submit';
                    if (!navigator.onLine) {
                        this.showOfflineTestGate(
                            true,
                            'Reconnect to submit',
                            'Your test is saved on this device. Reconnect to submit your attempt.'
                        );
                        void this.saveToLocal();
                    }
                    this.notify('Reconnect to the internet to submit your test.', 'info');
                    return;
                }
                if (!auth.currentUser) {
                    this.state.offlineTestPhase = 'awaiting-submit';
                    this.showOfflineTestGate(
                        true,
                        'Sign-in required',
                        'Your test is saved. Sign in again to submit your attempt.'
                    );
                    void this.saveToLocal();
                    this.notify('Your sign-in session has expired. Log in again before submitting.', 'error');
                    return;
                }
                this.accrueActiveQuestionTime();
                clearInterval(this.timerId);
                const confirmationModal = document.getElementById('app-confirm-modal');
                if (confirmationModal && !confirmationModal.classList.contains('hidden')) {
                    this.closeConfirmModal();
                }
                this.state.isSubmitted = true;
                this.state.offlineTestPhase = 'submitting';
                this.endDistractionShield();
                try {
                    localStorage.setItem(
                        `neet_state_${this.state.userEmail}_${this.state.testId}`,
                        JSON.stringify(this.state)
                    );
                } catch (error) {
                    console.error('Could not preserve the submitted test state:', error);
                    this.notifyError(error, 'The submitted state could not be saved on this device.');
                }
                const practiceStreak = this.recordPracticeActivity();
                this.currentResultData = null;
                this.updateSubmissionProgress(10, 'Preparing your answers...');

                let score = 0, correct = 0, incorrect = 0;
                this.questions.forEach((q, i) => {
                    const r = this.state.responses[i];
                    if (r && r.option !== null && r.option !== undefined) {
                        if (r.option === q.correct) { score += 4; correct++; }
                        else { score -= 1; incorrect++; }
                    }
                });

                const subjectMarks = this.computeSubjectMarks(this.state.responses);
                const timeLimitSec = Math.max(0, Number(this.selectedTest?.timeLimit) || 0) * 60;
                const attemptedCount = correct + incorrect;
                const xpAward = this.calculateTestXp({
                    attemptedCount,
                    correct,
                    testStartedAt: this.state.testStartedAt,
                    tabSwitches: this.state.tabSwitches,
                    tabSwitchTrackingAvailable: this.state.tabSwitchTrackingAvailable
                });
                const finalData = {
                    email: this.state.userEmail,
                    testId: this.state.testId,
                    uid: auth.currentUser.uid,
                    score, correct, incorrect,
                    attemptedCount,
                    timeLeft: this.state.timeLeft,
                    totalTimeTakenSec: Math.max(0, timeLimitSec - Math.max(0, Number(this.state.timeLeft) || 0)),
                    questionTimesSec: { ...(this.state.questionTimesSec || {}) },
                    testStartedAt: this.state.testStartedAt,
                    tabSwitches: this.state.tabSwitches,
                    tabSwitchTrackingAvailable: this.state.tabSwitchTrackingAvailable,
                    baseXp: xpAward.baseXp,
                    slotBonus: xpAward.slotBonus,
                    cleanAttemptBonus: xpAward.cleanAttemptBonus,
                    xpEarned: xpAward.xpEarned,
                    timestamp: new Date().toISOString(),
                    practiceStreak,
                    responses: this.state.responses,
                    mistakeIds: this.collectMistakeIds(this.state.responses),
                    physicsMarks: subjectMarks.physics,
                    chemistryMarks: subjectMarks.chemistry,
                    biologyMarks: subjectMarks.biology
                };

                this.pendingResultData = finalData;
                let localCopySaved = false;
                try {
                    localStorage.setItem(this.pendingResultKey(finalData.email, finalData.testId), JSON.stringify(finalData));
                    localCopySaved = true;
                } catch (error) {
                    console.error('Could not cache the pending result locally:', error);
                }

                let saveFailed = false;
                let saveError = null;
                if (!navigator.onLine) {
                    saveFailed = true;
                    saveError = new Error('You are offline. The result is saved locally and will upload when you reconnect.');
                    this.updateSubmissionProgress(
                        90,
                        localCopySaved
                            ? 'You are offline. Your result is saved locally and will upload when you reconnect.'
                            : 'You are offline. Your result is retained for retry in this session.',
                        'pending'
                    );
                } else {
                    this.updateSubmissionProgress(65, 'Uploading your result to the server...');
                    try {
                        await this.withTimeout(
                            this.persistResult(finalData),
                            10000,
                            'Result upload timed out. Your result remains saved locally for retry.'
                        );
                        this.updateSubmissionProgress(100, 'Your result has been saved on the server.', 'complete');
                    } catch (error) {
                        saveFailed = true;
                        saveError = error;
                        console.error('Failed to save the result or its Mistake Vault entries:', error);
                        this.updateSubmissionProgress(
                            90,
                            localCopySaved
                                ? 'Server upload failed. Your result is saved locally and ready to retry.'
                                : 'Server upload failed. Your result is retained for retry in this session.',
                            'pending'
                        );
                    }
                }

                if (!saveFailed) {
                    try {
                        await this.withTimeout(
                            this.deleteSessionFromFirebase(),
                            4000,
                            'Session cleanup timed out.'
                        );
                    } catch (error) {
                        console.warn('Result saved, but session cleanup did not complete:', error);
                    }
                    localStorage.removeItem(`neet_state_${this.state.userEmail}_${this.state.testId}`);
                }
                await this.showResultAnalytics(finalData, saveFailed, saveError, true);
            },

            formatDuration(value) {
                const parsedSeconds = Number(value);
                const totalSeconds = Math.max(0, Number.isFinite(parsedSeconds) ? Math.round(parsedSeconds) : 0);
                const hours = Math.floor(totalSeconds / 3600);
                const minutes = Math.floor((totalSeconds % 3600) / 60);
                const seconds = totalSeconds % 60;
                if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
                if (minutes > 0) return `${minutes}m ${seconds}s`;
                return `${seconds}s`;
            },

            localDateKey(date) {
                return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
            },

            practiceStreakKey() {
                return `neet_practice_streak_${auth.currentUser?.uid || 'guest'}`;
            },

            getPracticeStreak() {
                try {
                    const saved = JSON.parse(localStorage.getItem(this.practiceStreakKey()) || 'null');
                    if (!saved || typeof saved !== 'object' || !saved.lastActivityDate) return 0;
                    const today = this.localDateKey(new Date());
                    const yesterday = new Date();
                    yesterday.setDate(yesterday.getDate() - 1);
                    if (![today, this.localDateKey(yesterday)].includes(saved.lastActivityDate)) return 0;
                    return Math.max(0, Number(saved.days) || 0);
                } catch (error) {
                    console.warn('Could not read the practice streak:', error);
                    return 0;
                }
            },

            recordPracticeActivity() {
                const today = this.localDateKey(new Date());
                const yesterday = new Date();
                yesterday.setDate(yesterday.getDate() - 1);
                let saved = null;
                try {
                    saved = JSON.parse(localStorage.getItem(this.practiceStreakKey()) || 'null');
                } catch (error) {
                    console.warn('Could not restore the previous practice streak:', error);
                }
                if (saved?.lastActivityDate === today) return Math.max(1, Number(saved.days) || 0);
                const days = saved?.lastActivityDate === this.localDateKey(yesterday)
                    ? Math.max(0, Number(saved.days) || 0) + 1
                    : 1;
                try {
                    localStorage.setItem(this.practiceStreakKey(), JSON.stringify({ lastActivityDate: today, days }));
                } catch (error) {
                    console.error('Could not save the practice streak:', error);
                    this.notifyError(error, 'Your practice was recorded, but the streak could not be saved on this device.');
                    return this.getPracticeStreak();
                }
                return days;
            },

            getAppShareUrl() {
                if (!['http:', 'https:'].includes(window.location.protocol)) return '';
                return `${window.location.origin}${window.location.pathname}`;
            },

            shareWhatsAppChallenge(text) {
                const appUrl = this.getAppShareUrl();
                const message = `${text}${appUrl ? `\n${appUrl}` : ''}`;
                const shareUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
                window.open(shareUrl, '_blank', 'noopener,noreferrer');
            },

            formatChallengeDuration(seconds) {
                const duration = Math.max(1, Math.round(Number(seconds) || 0));
                if (duration < 60) return `${duration} sec${duration === 1 ? '' : 's'}`;
                const minutes = Math.max(1, Math.round(duration / 60));
                return `${minutes} min${minutes === 1 ? '' : 's'}`;
            },

            shareTestChallenge() {
                const result = this.currentResultData;
                if (!result) {
                    this.notify('Submit a test before sharing a challenge.', 'info');
                    return;
                }
                const subjects = Array.from(new Set(this.questions
                    .map(question => String(question.subject || '').toLowerCase())
                    .filter(Boolean)));
                const subject = subjects.length === 1
                    ? `${subjects[0].charAt(0).toUpperCase()}${subjects[0].slice(1)}`
                    : 'NEET';
                const configuredDuration = Math.max(0, Number(this.selectedTest?.timeLimit) || 0) * 60;
                const duration = Number.isFinite(Number(result.totalTimeTakenSec))
                    ? Number(result.totalTimeTakenSec)
                    : Math.max(0, configuredDuration - (Number(result.timeLeft) || 0));
                const score = Math.max(0, Number(result.correct) || 0);
                const total = this.questions.length;
                this.shareWhatsAppChallenge(
                    `I scored ${score}/${total} in ${subject} in ${this.formatChallengeDuration(duration)} on NexNEET — beat my score!`
                );
            },

            shareFlashcardChallenge() {
                const challenge = this.lastFlashcardChallenge;
                if (!challenge) {
                    this.notify('Answer a flashcard before sharing a challenge.', 'info');
                    return;
                }
                const subject = String(challenge.subject).charAt(0).toUpperCase() + String(challenge.subject).slice(1);
                this.shareWhatsAppChallenge(
                    `I scored ${challenge.score}/${challenge.total} in ${subject} daily practice in ${this.formatChallengeDuration(challenge.durationSec)} on NexNEET — beat my score!`
                );
            },

            updateScoreCard({ correct, total, rank, accuracy, streak, time }) {
                const fields = {
                    'score-card-test': this.selectedTest?.title || 'NEET Practice Test',
                    'score-card-score': `${correct}/${total}`,
                    'score-card-rank': rank || 'N/A',
                    'score-card-accuracy': `${accuracy}%`,
                    'score-card-streak': `${streak} day${streak === 1 ? '' : 's'}`,
                    'score-card-time': time || '—'
                };
                Object.entries(fields).forEach(([id, value]) => {
                    const element = document.getElementById(id);
                    if (element) element.textContent = String(value);
                });
            },

            renderStaminaCurve(responses) {
                const container = document.getElementById('stamina-curve-content');
                if (!container) return;
                const total = this.questions.length;
                if (total < 9) {
                    container.className = 'stamina-placeholder';
                    container.textContent = 'Take a 9+ question test to unlock your Stamina Curve.';
                    return;
                }
                const boundaries = [0, Math.ceil(total / 3), Math.ceil((total * 2) / 3), total];
                const phases = [
                    { label: 'Start', from: boundaries[0], to: boundaries[1] },
                    { label: 'Middle', from: boundaries[1], to: boundaries[2] },
                    { label: 'End', from: boundaries[2], to: boundaries[3] }
                ];
                container.className = '';
                container.innerHTML = `<div class="stamina-phases">${phases.map(phase => {
                    let attempted = 0;
                    let correct = 0;
                    for (let index = phase.from; index < phase.to; index++) {
                        const option = responses[index]?.option;
                        if (option === null || option === undefined) continue;
                        attempted++;
                        if (option === this.questions[index]?.correct) correct++;
                    }
                    const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;
                    const questionRange = `Q${phase.from + 1}–${phase.to}`;
                    return `
                        <div class="stamina-phase">
                            <span class="stamina-phase-label">${phase.label} <span class="stamina-phase-range">${questionRange}</span></span>
                            <div class="stamina-track" role="progressbar" aria-label="${phase.label} phase accuracy"
                                aria-valuemin="0" aria-valuemax="100" aria-valuenow="${accuracy}">
                                <div class="stamina-fill" style="width:${accuracy}%"></div>
                            </div>
                            <strong>${accuracy}%</strong>
                        </div>
                    `;
                }).join('')}</div>`;
            },

            renderAttemptStatusBadges(resultData) {
                const container = document.getElementById('attempt-status-badges');
                if (!container) return;
                const badges = [];
                const tabSwitches = Number(resultData.tabSwitches);
                if (Number.isInteger(tabSwitches) && tabSwitches >= 0) {
                    if (tabSwitches > 0) {
                        badges.push(`<span class="attempt-status-badge warning">Left screen ${tabSwitches} time(s)</span>`);
                    } else if (resultData.tabSwitchTrackingAvailable !== false) {
                        badges.push('<span class="attempt-status-badge clean">Clean Attempt ✓ (+25 XP)</span>');
                    }
                }
                const slotBonus = resultData.slotBonus === true || this.isRealNeetSlot(resultData.testStartedAt);
                if (slotBonus) {
                    badges.push('<span class="attempt-status-badge slot">Real NEET Slot (2–5:20 PM) · XP ×1.5</span>');
                }
                const xpEarned = Number(resultData.xpEarned);
                if (Number.isFinite(xpEarned) && xpEarned > 0) {
                    badges.push(`<span class="attempt-status-badge xp">+${Math.floor(xpEarned).toLocaleString()} XP earned</span>`);
                }
                container.innerHTML = badges.join('');
            },

            async loadHtml2Canvas() {
                if (typeof window.html2canvas === 'function') return window.html2canvas;
                await new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
                    script.onload = resolve;
                    script.onerror = () => reject(new Error('Could not load the score-card image exporter.'));
                    document.head.appendChild(script);
                });
                if (typeof window.html2canvas !== 'function') {
                    throw new Error('The score-card image exporter did not initialize.');
                }
                return window.html2canvas;
            },

            async downloadScoreCard() {
                if (!this.currentResultData) {
                    this.notify('Submit a test before downloading a score card.', 'info');
                    return;
                }
                try {
                    const capture = await this.loadHtml2Canvas();
                    if (document.fonts?.ready) await document.fonts.ready;
                    const scoreCard = document.getElementById('score-card-export');
                    if (!scoreCard) throw new Error('The score card is not available.');
                    const canvas = await capture(scoreCard, {
                        backgroundColor: '#18283e',
                        scale: 2,
                        useCORS: true,
                        onclone: clonedDocument => {
                            const clonedCard = clonedDocument.getElementById('score-card-export');
                            if (clonedCard) {
                                clonedCard.style.left = '0';
                                clonedCard.style.top = '0';
                                clonedCard.style.position = 'static';
                                clonedCard.style.zIndex = 'auto';
                            }
                        }
                    });
                    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                    if (!blob) throw new Error('The score-card image could not be created.');
                    const downloadUrl = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = downloadUrl;
                    link.download = `nexneet-score-card-${new Date().toISOString().slice(0, 10)}.png`;
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
                    this.notify('Your score card was downloaded.', 'success');
                } catch (error) {
                    console.error('Could not download the score card:', error);
                    this.notifyError(error, 'Could not download the score card. Check your connection and try again.');
                }
            },

            renderNegativeMarkingSummary(correctCount, incorrectCount, score) {
                const container = document.getElementById('negative-marking-summary');
                if (!container) return;
                const responses = this.currentResultData?.responses || this.state.responses;
                const tags = this.currentResultData?.reviewTags || {};
                const guessedCount = this.questions.reduce((count, question, index) => {
                    const response = responses?.[index];
                    return count + (response && response.option !== null && response.option !== undefined &&
                        response.option !== question.correct && tags[index] === 'Guessed' ? 1 : 0);
                }, 0);
                const totalMarks = this.questions.length * 4;
                container.innerHTML = `
                    <h3 style="margin-bottom:10px;">Negative-marking reality check</h3>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;">
                        <div><span>Actual score</span><br><strong>${score}</strong></div>
                        <div><span>Score without negative marking</span><br><strong>${correctCount * 4}/${totalMarks}</strong></div>
                        <div><span>Marks deducted for wrong answers</span><br><strong>${incorrectCount}</strong></div>
                        <div><span>Marks lost on answers tagged as guesses</span><br><strong id="tagged-guess-penalty">${guessedCount}</strong></div>
                    </div>
                    <p class="page-subtitle" style="margin-top:10px;">Tag incorrect answers as “Guessed” in Question Review to see the guess-specific penalty.</p>
                `;
            },

            renderConfidenceCalibration(responses) {
                const container = document.getElementById('confidence-calibration');
                if (!container) return;
                const levels = [
                    { id: 'sure', label: 'Sure' },
                    { id: 'half', label: '50-50' },
                    { id: 'guess', label: 'Guess' }
                ];
                const stats = Object.fromEntries(levels.map(level => [
                    level.id,
                    { correct: 0, incorrect: 0, unanswered: 0, netMarks: 0 }
                ]));

                this.questions.forEach((question, index) => {
                    const response = responses?.[index];
                    const confidence = response?.confidence;
                    if (!Object.prototype.hasOwnProperty.call(stats, confidence)) return;
                    const option = response.option;
                    if (option === null || option === undefined) {
                        stats[confidence].unanswered++;
                    } else if (option === question.correct) {
                        stats[confidence].correct++;
                        stats[confidence].netMarks += 4;
                    } else {
                        stats[confidence].incorrect++;
                        stats[confidence].netMarks -= 1;
                    }
                });

                const sureWrongQuestions = this.questions.reduce((indices, question, index) => {
                    const response = responses?.[index];
                    if (response?.confidence === 'sure' && response.option !== null &&
                        response.option !== undefined && response.option !== question.correct) {
                        indices.push(index + 1);
                    }
                    return indices;
                }, []);
                const sureWrong = sureWrongQuestions.length;
                const ratedCount = levels.reduce((count, level) => {
                    const group = stats[level.id];
                    return count + group.correct + group.incorrect + group.unanswered;
                }, 0);
                container.innerHTML = `
                    <h3 style="margin-bottom:8px;">Calibration Score</h3>
                    <p class="page-subtitle" style="margin-bottom:14px;">Accuracy and net marks use answered questions with a confidence rating (+4 correct, -1 incorrect).</p>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;">
                        ${levels.map(level => {
                            const group = stats[level.id];
                            const attempts = group.correct + group.incorrect;
                            const accuracy = attempts ? `${Math.round(group.correct / attempts * 100)}%` : '—';
                            const netMarks = group.netMarks > 0 ? `+${group.netMarks}` : String(group.netMarks);
                            return `
                                <div style="padding:14px;border:1px solid var(--border);border-radius:10px;">
                                    <strong>${level.label}</strong>
                                    <div style="margin-top:7px;">Right ${group.correct} / ${attempts} · ${accuracy}</div>
                                    <div>Net marks: <strong>${netMarks}</strong></div>
                                    ${group.unanswered ? `<div class="page-subtitle">${group.unanswered} skipped with this rating</div>` : ''}
                                </div>`;
                        }).join('')}
                    </div>
                    <p class="page-subtitle" style="margin-top:12px;">
                        ${!ratedCount
                            ? 'No confidence ratings were recorded during this attempt.'
                            : sureWrong
                                ? `${sureWrong} Sure-rated question${sureWrong === 1 ? ' was' : 's were'} incorrect (Q${sureWrongQuestions.join(', Q')})—review those traps.`
                                : 'No Sure-rated answers were incorrect.'}
                    </p>
                `;
            },

            getChoiceTimelineEntries(value) {
                if (typeof value !== 'string') return [];
                return value.split(',').reduce((entries, entry) => {
                    const match = entry.match(/^(-|\d+)@(\d+)$/);
                    if (!match) return entries;
                    const option = match[1] === '-' ? null : Number(match[1]);
                    const elapsedSec = Number(match[2]);
                    if ((option === null || (Number.isSafeInteger(option) && option >= 0)) &&
                        Number.isSafeInteger(elapsedSec)) {
                        entries.push({ option, elapsedSec });
                    }
                    return entries;
                }, []);
            },

            renderChoiceTimeline(response, question) {
                const entries = this.getChoiceTimelineEntries(response?.choiceTimeline);
                const changes = [];
                let previous = null;
                entries.forEach(entry => {
                    if (previous && entry.option !== previous.option) {
                        const optionLabel = option => option >= 0 && option < 26
                            ? String.fromCharCode(65 + option)
                            : `Option ${option + 1}`;
                        const describe = option => option === null
                            ? 'No answer (Skipped)'
                            : `${optionLabel(option)} (${option === question.correct ? 'Right' : 'Wrong'})`;
                        changes.push(`Changed from ${describe(previous.option)} → ${describe(entry.option)} after ${this.formatDuration(entry.elapsedSec - previous.elapsedSec)}`);
                    }
                    if (!previous || entry.option !== previous.option) previous = entry;
                });
                if (!changes.length) return '';
                return `<div class="review-choice-timeline" aria-label="Answer change timeline">
                    ${changes.map(change => `<div class="review-choice-timeline-item">⚠️ ${change}</div>`).join('')}
                </div>`;
            },

            renderReviewTagSummary() {
                const container = document.getElementById('review-tag-summary');
                if (!container) return;
                const tags = ['Concept Gap', 'Silly Mistake', 'Time Pressure', 'Guessed'];
                const responses = this.currentResultData?.responses || this.state.responses;
                const reviewTags = this.currentResultData?.reviewTags || {};
                const incorrectCount = this.questions.reduce((count, question, index) => {
                    const response = responses?.[index];
                    return count + (response && response.option !== null && response.option !== undefined &&
                        response.option !== question.correct ? 1 : 0);
                }, 0);
                const counts = Object.fromEntries(tags.map(tag => [tag, 0]));
                this.questions.forEach((question, index) => {
                    const response = responses?.[index];
                    const tag = reviewTags[index];
                    if (response && response.option !== null && response.option !== undefined &&
                        response.option !== question.correct && Object.prototype.hasOwnProperty.call(counts, tag)) {
                        counts[tag]++;
                    }
                });
                const taggedCount = Object.values(counts).reduce((sum, count) => sum + count, 0);
                container.innerHTML = `
                    <h3 style="margin-bottom:8px;">Why were answers missed?</h3>
                    <p class="page-subtitle" style="margin-bottom:12px;">Tag incorrect answers in the review below. ${taggedCount} of ${incorrectCount} incorrect answers tagged.</p>
                    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;">
                        ${tags.map(tag => `
                            <div>
                                <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:5px;">
                                    <span>${tag}</span><strong>${counts[tag]}</strong>
                                </div>
                                <div class="review-tag-bar"><span style="width:${incorrectCount ? Math.round(counts[tag] / incorrectCount * 100) : 0}%;"></span></div>
                            </div>
                        `).join('')}
                    </div>
                `;
            },

            setMistakeReviewTag(index, tag) {
                const allowedTags = ['Concept Gap', 'Silly Mistake', 'Time Pressure', 'Guessed'];
                const question = this.questions[index];
                const responses = this.currentResultData?.responses || this.state.responses;
                const response = responses?.[index];
                if (!allowedTags.includes(tag) || !question || !response ||
                    response.option === null || response.option === undefined || response.option === question.correct) return;
                if (!this.currentResultData) this.currentResultData = {};
                if (!this.currentResultData.reviewTags || typeof this.currentResultData.reviewTags !== 'object') {
                    this.currentResultData.reviewTags = {};
                }
                this.currentResultData.reviewTags[index] = tag;
                this.showQuestionReview(index, responses);
                this.renderReviewTagSummary();
                this.renderNegativeMarkingSummary(
                    Number(this.currentResultData.correct) || 0,
                    Number(this.currentResultData.incorrect) || 0,
                    Number(this.currentResultData.score) || 0
                );
                void this.saveMistakeReviewTags();
            },

            async saveMistakeReviewTags() {
                const resultData = this.currentResultData;
                if (!resultData?.email || !resultData?.testId) return;
                const reviewTags = { ...(resultData.reviewTags || {}) };
                const pending = this.pendingResultData;
                if (pending?.email === resultData.email && pending?.testId === resultData.testId) {
                    pending.reviewTags = reviewTags;
                    try {
                        localStorage.setItem(this.pendingResultKey(resultData.email, resultData.testId), JSON.stringify(pending));
                    } catch (error) {
                        console.error('Could not save mistake tags with the pending result:', error);
                        this.notifyError(error, 'Mistake tags could not be saved on this device.');
                    }
                    return;
                }
                if (!navigator.onLine) {
                    this.notify('Reconnect to save this mistake tag to your result.', 'info');
                    return;
                }
                try {
                    await setDoc(doc(db, 'results', this.resultDocumentId(resultData.email, resultData.testId)), {
                        reviewTags
                    }, { merge: true });
                } catch (error) {
                    console.error('Could not save mistake tags to the result:', error);
                    this.notifyError(error, 'Mistake tags could not be saved. They remain visible in this review.');
                }
            },

            async showResultAnalytics(resultData, saveFailed = false, saveError = null, showSubmissionProgress = false) {
                resultData = {
                    ...resultData,
                    email: resultData.email || this.state.userEmail,
                    testId: resultData.testId || this.state.testId
                };
                this.currentResultData = resultData;
                if (this.pageRoute !== 'result') {
                    this.state.testId = resultData.testId || this.state.testId;
                    this.state.isSubmitted = true;
                    this.cacheResultForPage(resultData, saveFailed, saveError, showSubmissionProgress);
                    this.showPage('result-page');
                    return;
                }
                if (showSubmissionProgress) {
                    this.updateSubmissionProgress(
                        saveFailed ? 90 : 100,
                        saveFailed ? 'Your result is saved locally and ready to retry.' : 'Your result has been saved on the server.',
                        saveFailed ? 'pending' : 'complete'
                    );
                }
                if (!resultData.reviewTags || typeof resultData.reviewTags !== 'object') resultData.reviewTags = {};
                if (saveFailed) {
                    resultData = { ...resultData, rank: 'N/A', totalParticipants: 'N/A' };
                } else {
                    try {
                        resultData = await this.withTimeout(
                            this.ensureRankingData(resultData),
                            4000,
                            'Result ranking calculation timed out.'
                        );
                    } catch (error) {
                        console.warn('Ranking details are unavailable:', error);
                        resultData = { ...resultData, rank: 'N/A', totalParticipants: 'N/A' };
                    }
                }
                const totalQuestions = this.questions.length;
                const score = Number.isFinite(Number(resultData.score)) ? Number(resultData.score) : 0;
                const correctCount = Number.isFinite(Number(resultData.correct)) ? Math.max(0, Number(resultData.correct)) : 0;
                const incorrectCount = Number.isFinite(Number(resultData.incorrect)) ? Math.max(0, Number(resultData.incorrect)) : 0;
                const unanswered = Math.max(0, totalQuestions - correctCount - incorrectCount);
                const totalMarks = totalQuestions * 4;
                const responses = resultData.responses || this.state.responses;
                const attemptedCount = this.questions.reduce((count, _, index) => {
                    const option = responses[index]?.option;
                    return count + (option !== null && option !== undefined ? 1 : 0);
                }, 0);
                const percent = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;
                const rawTimeLeft = Number(resultData.timeLeft);
                const timeLeftSec = Math.max(0, Number.isFinite(rawTimeLeft) ? rawTimeLeft : 0);
                const configuredDurationValue = Number(this.selectedTest?.timeLimit);
                const configuredDuration = Math.max(0, Number.isFinite(configuredDurationValue) ? configuredDurationValue : 0) * 60;
                const rawTotalTimeTaken = Number(resultData.totalTimeTakenSec);
                const totalTimeTakenSec = Number.isFinite(rawTotalTimeTaken)
                    ? Math.max(0, rawTotalTimeTaken)
                    : Math.max(0, configuredDuration - timeLeftSec);
                const time = this.formatDuration(timeLeftSec);
                const timeTaken = this.formatDuration(totalTimeTakenSec);
                const overallAvgSec = attemptedCount > 0 ? totalTimeTakenSec / attemptedCount : null;
                const questionTimes = resultData.questionTimesSec && typeof resultData.questionTimesSec === 'object'
                    ? resultData.questionTimesSec
                    : Object.fromEntries(Object.entries(responses).filter(([, response]) =>
                        response && Number.isFinite(Number(response.timeSpentSec))
                    ).map(([index, response]) => [index, response.timeSpentSec]));
                const rank = resultData.rank || 'N/A';
                const totalParticipants = resultData.totalParticipants || 'N/A';
                const rankLabel = totalParticipants === 'N/A' ? rank : `${rank}/${totalParticipants}`;
                const percentile = typeof resultData.percentile === 'number' ? `${resultData.percentile}%` : 'N/A';
                const practiceStreak = Number.isFinite(Number(resultData.practiceStreak))
                    ? Math.max(0, Number(resultData.practiceStreak))
                    : this.getPracticeStreak();

                this.showPage('result-page');
                this.updateScoreCard({
                    correct: correctCount,
                    total: totalQuestions,
                    rank: rankLabel,
                    accuracy: percent,
                    streak: practiceStreak,
                    time: timeTaken
                });

                document.getElementById('result-details').innerHTML = `
                    <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                        <h4 style="margin:0 0 8px 0;">Score</h4>
                        <strong style="font-size: 28px;">${score}/${totalMarks}</strong>
                    </div>
                    <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                        <h4 style="margin:0 0 8px 0;">Accuracy</h4>
                        <strong style="font-size: 28px;">${percent}%</strong>
                    </div>
                    <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                        <h4 style="margin:0 0 8px 0;">Rank</h4>
                        <strong style="font-size: 28px;">${rankLabel}</strong>
                    </div>
                    <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                        <h4 style="margin:0 0 8px 0;">Percentile</h4>
                        <strong style="font-size: 28px;">${percentile}</strong>
                    </div>
                    <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                        <h4 style="margin:0 0 8px 0;">Time Left</h4>
                        <strong style="font-size: 28px;">${time}</strong>
                    </div>
                    <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                        <h4 style="margin:0 0 8px 0;">Time Spent</h4>
                        <strong style="font-size: 24px;">${timeTaken}</strong>
                    </div>
                `;
                this.renderAttemptStatusBadges(resultData);
                this.renderStaminaCurve(responses);

                document.getElementById('analytics-grid').innerHTML = `
                    <div style="padding:18px; background:#eef5ff; border-radius:10px; border:1px solid #d5e5fb;">
                        <h5 style="margin:0 0 10px 0;">Overall average speed</h5>
                        <strong style="font-size:22px;">${overallAvgSec === null ? '—' : `${Math.round(overallAvgSec)}s / Q`}</strong>
                        <div style="font-size:13px; margin-top:6px; color:#526176;">${overallAvgSec === null ? 'No questions attempted' : `${overallAvgSec > 0 ? `${(60 / overallAvgSec).toFixed(1)} Q / min` : '— Q / min'} · ${timeTaken} spent / ${time} left`}</div>
                    </div>
                    <div style="padding:18px; background:#fff6f4; border-radius:10px; border:1px solid #f5d7d4;">
                        <h5 style="margin:0 0 10px 0;">Correct</h5>
                        <strong style="font-size: 22px; color: var(--success);">${correctCount}</strong>
                    </div>
                    <div style="padding:18px; background:#fff6f4; border-radius:10px; border:1px solid #f5d7d4;">
                        <h5 style="margin:0 0 10px 0;">Incorrect</h5>
                        <strong style="font-size: 22px; color: var(--danger);">${incorrectCount}</strong>
                    </div>
                    <div style="padding:18px; background:#fff6f4; border-radius:10px; border:1px solid #f5d7d4;">
                        <h5 style="margin:0 0 10px 0;">Unanswered</h5>
                        <strong style="font-size: 22px; color: #333;">${unanswered}</strong>
                    </div>
                    <div style="padding:18px; background:#fff6f4; border-radius:10px; border:1px solid #f5d7d4;">
                        <h5 style="margin:0 0 10px 0;">Submitted</h5>
                        <strong style="font-size: 22px;">${new Date(resultData.timestamp).toLocaleString()}</strong>
                    </div>
                `;
                this.renderNegativeMarkingSummary(correctCount, incorrectCount, score);
                this.renderConfidenceCalibration(responses);

                const subjectStats = {
                    physics: { correct: 0, incorrect: 0, unanswered: 0, marks: 0, totalMarks: 0, attempted: 0, total: 0, timeSec: 0 },
                    chemistry: { correct: 0, incorrect: 0, unanswered: 0, marks: 0, totalMarks: 0, attempted: 0, total: 0, timeSec: 0 },
                    biology: { correct: 0, incorrect: 0, unanswered: 0, marks: 0, totalMarks: 0, attempted: 0, total: 0, timeSec: 0 }
                };
                this.questions.forEach((q, i) => {
                    const subject = String(q.subject || '').toLowerCase();
                    if (!subjectStats[subject]) return;
                    const resp = responses[i];
                    const status = !resp || resp.option === null || resp.option === undefined
                        ? 'unanswered'
                        : resp.option === q.correct ? 'correct' : 'incorrect';
                    subjectStats[subject][status]++;
                    subjectStats[subject].total++;
                    if (status !== 'unanswered') subjectStats[subject].attempted++;
                    if (status === 'correct') subjectStats[subject].marks += 4;
                    if (status === 'incorrect') subjectStats[subject].marks -= 1;
                    subjectStats[subject].totalMarks += 4;
                    const spent = Number(questionTimes?.[i]);
                    if (Number.isFinite(spent) && spent > 0) subjectStats[subject].timeSec += spent;
                });
                document.getElementById('subject-summary').innerHTML = Object.entries(subjectStats).map(([subject, stats]) => {
                    const label = subject.charAt(0).toUpperCase() + subject.slice(1);
                    const hasSubjectTiming = this.questions.some((question, index) =>
                        String(question.subject || '').toLowerCase() === subject &&
                        Object.prototype.hasOwnProperty.call(questionTimes, index) &&
                        Number.isFinite(Number(questionTimes[index]))
                    );
                    const subjectTime = hasSubjectTiming ? this.formatDuration(stats.timeSec) : '—';
                    const subjectAvg = hasSubjectTiming && stats.attempted > 0
                        ? `${Math.round(stats.timeSec / stats.attempted)}s / Q`
                        : '—';
                    return `
                        <div style="background:#f4f9ff; padding:18px; border-radius:10px;">
                            <h5 style="margin:0 0 10px 0;">${label}</h5>
                            <div style="font-size:14px; margin-bottom:8px;">Time taken: <strong>${subjectTime}</strong></div>
                            <div style="font-size:14px; margin-bottom:8px;">Avg speed / question: <strong>${subjectAvg}</strong></div>
                            <div style="font-size:14px; margin-bottom:10px;">Attempted / total: <strong>${stats.attempted} / ${stats.total}</strong></div>
                            <div style="font-size: 14px; margin-bottom: 10px;">Score: <strong>${stats.marks}</strong> / ${stats.totalMarks}</div>
                            <div style="display:grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px;">
                                <div style="background:#e8f4ff; padding:12px; border-radius:10px; font-size:14px;">Correct<br><strong>${stats.correct}</strong></div>
                                <div style="background:#fde2e2; padding:12px; border-radius:10px; font-size:14px;">Incorrect<br><strong>${stats.incorrect}</strong></div>
                                <div style="background:#f0e7ff; padding:12px; border-radius:10px; font-size:14px;">Unanswered<br><strong>${stats.unanswered}</strong></div>
                            </div>
                        </div>
                    `;
                }).join('');

                const comparisonContainer = document.getElementById('peer-comparison');
                comparisonContainer.innerHTML = '<div class="peer-comparison-error" role="status">Loading comparison with students who submitted this test…</div>';

                const reviewChips = this.questions.map((q, i) => {
                    const resp = responses[i];
                    const status = !resp || resp.option === null || resp.option === undefined
                        ? 'unanswered'
                        : resp.option === q.correct ? 'correct' : 'incorrect';
                    return `<span class="review-chip ${status}" data-q-review="${i}">${i + 1}</span>`;
                }).join('');
                const reviewControls = document.getElementById('review-controls');
                reviewControls.innerHTML = reviewChips;
                reviewControls.querySelectorAll('.review-chip').forEach(el => {
                    el.addEventListener('click', () => this.showQuestionReview(Number(el.dataset.qReview), responses));
                });
                this.showQuestionReview(this.state.currentIndex, responses);
                this.renderReviewTagSummary();

                document.getElementById('breakdown-bars').innerHTML = `
                    <div style="font-size: 14px; margin-bottom: 6px;">Correct Answers</div>
                    <div class="analytics-bar"><div class="analytics-progress" style="width: ${totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0}%; background: var(--success);"></div></div>
                    <div style="font-size: 14px; margin-bottom: 6px;">Incorrect Answers</div>
                    <div class="analytics-bar"><div class="analytics-progress" style="width: ${totalQuestions > 0 ? Math.round((incorrectCount / totalQuestions) * 100) : 0}%; background: var(--danger);"></div></div>
                    <div style="font-size: 14px; margin-bottom: 6px;">Unanswered</div>
                    <div class="analytics-bar"><div class="analytics-progress" style="width: ${totalQuestions > 0 ? Math.round((unanswered / totalQuestions) * 100) : 0}%; background: #8e44ad;"></div></div>
                `;

                if (saveFailed) {
                    document.getElementById('result-details').innerHTML += `
                        <div style="grid-column: 1 / -1; min-width:0; background:#fff3cd; padding:18px; border-radius:10px; border:1px solid #ffeeba; margin-top:12px; overflow-wrap:anywhere;">
                            <strong>Note:</strong> The result or its Mistake Vault updates are still pending. Retry the upload before leaving this page.
                            <div id="result-save-error" style="margin-top:8px; font-size:12px; overflow-wrap:anywhere;"></div>
                            <button id="retry-result-save" class="btn btn-primary" type="button" style="margin:12px 0 0;">Retry saving result</button>
                        </div>
                    `;
                    const errorDetail = document.getElementById('result-save-error');
                    errorDetail.textContent = saveError?.code || saveError?.message
                        ? `Firebase error: ${saveError.code || saveError.message}`
                        : '';
                    document.getElementById('retry-result-save').addEventListener('click', () =>
                        this.retryPendingResult(resultData.email, resultData.testId)
                    );
                }

                try {
                    const comparison = await this.withTimeout(
                        this.getPeerComparisonStats(resultData),
                        4000,
                        'Student comparison timed out.'
                    );
                    this.renderPeerComparison(comparison);
                } catch (comparisonError) {
                    console.warn('Unable to load peer score comparison:', comparisonError);
                    comparisonContainer.innerHTML = '<div class="peer-comparison-error" role="status">Student comparison is unavailable right now. Your result is still available.</div>';
                }
            },

            showQuestionReview(index, responses = null) {
                const q = this.questions[index];
                if (!q) return;
                const resp = responses ? responses[index] : this.state.responses[index];
                if (!resp) return;
                const isUnanswered = resp.option === null || resp.option === undefined;
                const status = isUnanswered ? 'Unanswered' : resp.option === q.correct ? 'Correct' : 'Incorrect';
                const statusColor = isUnanswered ? '#5a2c82' : resp.option === q.correct ? '#116530' : '#a81d1d';
                const getOptionText = (option) => {
                    if (option === null || option === undefined) return '';
                    return typeof option === 'string' ? option : (option.text || '');
                };
                const chosenText = resp.option === null ? 'No answer selected' : `${resp.option + 1}. ${getOptionText(q.options[resp.option])}`;
                const correctText = `${q.correct + 1}. ${getOptionText(q.options[q.correct])}`;
                const reviewTags = this.currentResultData?.reviewTags || {};
                const selectedReviewTag = reviewTags[index] || '';
                const questionImage = this.getQuestionImageMarkup(index);
                const questionContent = this.getQuestionContentMarkup(q);
                const confidenceLabel = {
                    sure: 'Sure',
                    half: '50-50',
                    guess: 'Guess'
                }[resp.confidence] || '';
                const choiceTimeline = this.renderChoiceTimeline(resp, q);
                const questionTimes = this.currentResultData?.questionTimesSec ||
                    Object.fromEntries(Object.entries(this.currentResultData?.responses || {}).filter(([, response]) =>
                        response && Number.isFinite(Number(response.timeSpentSec))
                    ).map(([questionIndex, response]) => [questionIndex, response.timeSpentSec]));
                const questionTime = Object.prototype.hasOwnProperty.call(questionTimes, index)
                    ? this.formatDuration(questionTimes[index])
                    : '—';

                document.querySelectorAll('.review-chip.active').forEach(el => el.classList.remove('active'));
                const activeChip = document.querySelector(`#pal-${index}`) || null;
                const reviewChip = document.querySelectorAll('.review-chip')[index];
                if (reviewChip) reviewChip.classList.add('active');

                const optionsHtml = q.options.map((opt, idx) => {
                    const getOptionText = (option) => {
                        if (option === null || option === undefined) return '';
                        return typeof option === 'string' ? option : (option.text || '');
                    };
                    const isSelected = resp.option === idx;
                    const isCorrect = q.correct === idx;
                    const border = isCorrect ? '2px solid var(--success)' : '1px solid #ddd';
                    const bg = isSelected ? '#eef7ff' : '#fff';
                    const marker = isCorrect ? '✓' : isSelected ? '✗' : '';
                    return `<div style="background:${bg}; border:${border}; border-radius:8px; padding:10px; margin-bottom:8px;">
                                <div style="display:flex; justify-content:space-between; align-items:center;">
                                    <span class="option-text">${idx + 1}. ${getOptionText(opt)}</span>
                                    <strong style="color:${isCorrect ? '#27ae60' : isSelected ? '#e74c3c' : '#666'};">${marker}</strong>
                                </div>
                                ${this.getOptionImageMarkup(index, idx)}
                            </div>`;
                }).join('');

                const reviewDetail = document.getElementById('review-detail');
                reviewDetail.style.setProperty('--question-font-size', `${Number(this.state.questionFontSize) || 18}px`);
                reviewDetail.innerHTML = `
                    <div style="background:#fff; padding:22px; border-radius: 14px; border:1px solid #e3e8f1;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:18px; gap:12px; flex-wrap:wrap;">
                            <div>
                                <div style="font-size:16px; font-weight:700; margin-bottom:8px;">Question ${index + 1} — ${(q.subject || 'Unknown').toUpperCase()}</div>
                                <span class="pill">Time: ${questionTime}</span>
                                ${confidenceLabel ? `<span class="pill">Confidence: ${confidenceLabel}</span>` : ''}
                                <div class="review-question-content">${questionContent}</div>
                            </div>
                            <div style="text-align:right;">
                                <div style="font-size:12px; color:#777; text-transform:uppercase; letter-spacing:0.08em;">Status</div>
                                <div style="font-weight:700; color:${statusColor};">${status}</div>
                            </div>
                        </div>
                        ${questionImage}
                        ${choiceTimeline}
                        <div>${optionsHtml}</div>
                        <div style="display:grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 18px;">
                            <div style="background:#f4f9ff; padding:14px; border-radius:12px;">
                                <div style="font-size:13px; color:#555; margin-bottom:6px;">Correct Answer</div>
                                <div style="font-weight:700;">${correctText}</div>
                            </div>
                        </div>
                        ${!isUnanswered && resp.option !== q.correct ? `
                            <div style="margin-top:14px;">
                                <div style="font-size:13px;font-weight:700;margin-bottom:8px;">Why did you miss it?</div>
                                <div style="display:flex;flex-wrap:wrap;gap:8px;">
                                    ${['Concept Gap', 'Silly Mistake', 'Time Pressure', 'Guessed'].map(tag =>
                                        `<button class="btn btn-ghost review-tag-button" type="button" data-review-tag="${tag}" aria-pressed="${selectedReviewTag === tag}">${tag}</button>`
                                    ).join('')}
                                </div>
                            </div>` : ''}
                        <div id="review-solution" style="margin-top:14px;"></div>
                        ${isUnanswered || resp.option !== q.correct ? `
                            <button class="btn btn-ghost" type="button" style="margin-top:14px;" onclick="app.requestDoubt(${index})">Ask Doubt / Request Explanation</button>
                            <div id="doubt-request-form" class="doubt-explanation" hidden>
                                <label for="doubt-student-message">What specifically is confusing? (optional)</label>
                                <textarea id="doubt-student-message" maxlength="1000" rows="4" placeholder="Write your specific question for the admin..."></textarea>
                                <button class="btn btn-primary" type="button" style="margin-top:10px;" onclick="app.submitDoubt(${index})">Submit Doubt</button>
                            </div>` : ''}
                        <div id="doubt-review-section" class="doubt-explanation" aria-live="polite" hidden></div>
                    </div>
                `;
                reviewDetail.querySelectorAll('.review-tag-button').forEach(button => {
                    button.addEventListener('click', () => this.setMistakeReviewTag(index, button.dataset.reviewTag));
                });
                const solution = document.getElementById('review-solution');
                if (typeof q.explanation === 'string' && q.explanation.trim()) {
                    const explanation = document.createElement('p');
                    explanation.textContent = q.explanation;
                    solution.appendChild(explanation);
                }
                if (typeof q.ncert_ref === 'string' && q.ncert_ref.trim()) {
                    const reference = document.createElement('p');
                    reference.style.marginTop = '8px';
                    reference.textContent = `NCERT reference: ${q.ncert_ref}`;
                    solution.appendChild(reference);
                }
                solution.hidden = solution.childElementCount === 0;
                this.renderMath(reviewDetail);
                void this.loadQuestionDoubt(index);
            },

            doubtDocumentId(testId, questionIndex, uid = auth.currentUser?.uid) {
                return `${encodeURIComponent(String(uid || ''))}__${encodeURIComponent(String(testId || ''))}__q${questionIndex}`;
            },

            legacyDoubtDocumentId(testId, questionIndex) {
                return `${encodeURIComponent(String(testId || ''))}__q${questionIndex}`;
            },

            async loadQuestionDoubt(questionIndex) {
                const section = document.getElementById('doubt-review-section');
                if (!section) return;
                section.dataset.questionIndex = String(questionIndex);
                const testId = String(this.state.testId || '');
                const doubtKey = `${testId}|${questionIndex}`;
                section.dataset.doubtKey = doubtKey;
                section.hidden = false;
                section.textContent = 'Checking your doubt request…';
                try {
                    let snapshot = await getDoc(doc(db, 'doubts', this.doubtDocumentId(testId, questionIndex)));
                    if (!snapshot.exists()) {
                        snapshot = await getDoc(doc(db, 'doubts', this.legacyDoubtDocumentId(testId, questionIndex)));
                    }
                    if (!section.isConnected || section.dataset.doubtKey !== doubtKey) return;
                    section.replaceChildren();
                    if (!snapshot.exists()) {
                        section.hidden = true;
                        return;
                    }
                    const doubt = snapshot.data();
                    if (doubt.status !== 'approved' || !doubt.officialExplanation) {
                        section.textContent = doubt.status === 'pending'
                            ? `Your doubt is pending review.${doubt.studentMessage ? ` Message: ${doubt.studentMessage}` : ''}`
                            : doubt.status === 'rejected' ? 'Your doubt request was reviewed.' : '';
                        return;
                    }

                    const heading = document.createElement('strong');
                    heading.textContent = 'Official explanation';
                    section.appendChild(heading);
                    const explanation = doubt.officialExplanation;
                    if (explanation.text) {
                        const text = document.createElement('div');
                        text.textContent = String(explanation.text);
                        section.appendChild(text);
                        this.renderMath(section);
                    }
                    if (explanation.link && /^https:\/\/\S+$/i.test(String(explanation.link))) {
                        const link = document.createElement('a');
                        link.href = explanation.link;
                        link.target = '_blank';
                        link.rel = 'noopener noreferrer';
                        link.textContent = 'Open explanation link';
                        section.appendChild(link);
                    }
                    if (explanation.image && /^https:\/\/\S+$/i.test(String(explanation.image))) {
                        const image = document.createElement('img');
                        image.src = explanation.image;
                        image.alt = 'Official question explanation';
                        image.loading = 'lazy';
                        image.style.cssText = 'display:block;max-width:100%;margin-top:10px;border-radius:8px;';
                        section.appendChild(image);
                    }
                } catch (error) {
                    console.error('Could not load question explanation:', error);
                    section.textContent = 'Could not load the explanation right now.';
                }
            },

            async requestDoubt(questionIndex) {
                const question = this.questions[questionIndex];
                const response = this.currentResultData?.responses?.[questionIndex] || this.state.responses[questionIndex];
                if (!question || (response && response.option !== null && response.option !== undefined && response.option === question.correct)) {
                    this.notify('Doubts can be requested for unanswered or incorrect questions.', 'info');
                    return;
                }
                if (!auth.currentUser || !this.state.testId) {
                    this.notify('Sign in and open a submitted test result before requesting an explanation.', 'error');
                    return;
                }
                const form = document.getElementById('doubt-request-form');
                const message = document.getElementById('doubt-student-message');
                if (!form || !message) return;
                try {
                    const snapshot = await getDoc(doc(db, 'doubts', this.doubtDocumentId(this.state.testId, questionIndex)));
                    if (snapshot.exists() && snapshot.data().status !== 'pending') {
                        this.notify('This doubt has already been reviewed. Check My Doubts in your profile.', 'info');
                        return;
                    }
                    message.value = snapshot.exists() ? String(snapshot.data().studentMessage || '') : '';
                    form.hidden = false;
                    message.focus();
                } catch (error) {
                    console.error('Could not open doubt request form:', error);
                    this.notifyError(error, 'Could not open the doubt request form.');
                }
            },

            async submitDoubt(questionIndex) {
                const question = this.questions[questionIndex];
                const messageInput = document.getElementById('doubt-student-message');
                if (!question || !messageInput || !auth.currentUser || !this.state.testId) {
                    this.notify('Sign in and open a submitted test result before requesting an explanation.', 'error');
                    return;
                }
                const testId = this.state.testId;
                const user = auth.currentUser;
                const studentMessage = messageInput.value.trim();
                const doubtRef = doc(db, 'doubts', this.doubtDocumentId(testId, questionIndex, user.uid));
                try {
                    const accepted = await runTransaction(db, async transaction => {
                        const snapshot = await transaction.get(doubtRef);
                        if (!snapshot.exists()) {
                            transaction.set(doubtRef, {
                                uid: user.uid,
                                email: user.email || this.state.userEmail,
                                testId,
                                questionIndex,
                                studentMessage,
                                status: 'pending',
                                requestCount: 1,
                                createdAt: serverTimestamp(),
                                updatedAt: serverTimestamp()
                            });
                            return true;
                        }
                        if (snapshot.data().status !== 'pending') return false;
                        transaction.update(doubtRef, {
                            studentMessage,
                            updatedAt: serverTimestamp()
                        });
                        return true;
                    });
                    if (!accepted) {
                        this.notify('This doubt has already been reviewed. Check My Doubts in your profile.', 'info');
                    } else {
                        document.getElementById('doubt-request-form').hidden = true;
                        this.notify('Your doubt was recorded. You can track it in My Doubts in your profile.', 'success');
                    }
                    await this.loadQuestionDoubt(questionIndex);
                } catch (error) {
                    console.error('Could not submit doubt:', error);
                    this.notifyError(error, 'Could not submit your doubt.');
                }
            },

            async loadMyDoubts(view = this.doubtHistoryView) {
                const status = document.getElementById('my-doubts-status');
                const list = document.getElementById('my-doubts-list');
                if (!status || !list) return;
                this.doubtHistoryView = view === 'resolved' ? 'resolved' : 'open';
                document.querySelectorAll('[data-doubt-view]').forEach(button => {
                    const active = button.dataset.doubtView === this.doubtHistoryView;
                    button.classList.toggle('active', active);
                    button.setAttribute('aria-pressed', String(active));
                });
                list.replaceChildren();
                if (!auth.currentUser) {
                    status.textContent = 'Sign in to view your doubt requests.';
                    status.dataset.type = 'error';
                    return;
                }
                status.textContent = 'Loading your doubts…';
                status.dataset.type = 'info';
                try {
                    const snapshot = await getDocs(query(collection(db, 'doubts'), where('uid', '==', auth.currentUser.uid)));
                    const allDoubts = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
                    const doubts = allDoubts.filter(doubt => this.doubtHistoryView === 'resolved'
                        ? doubt.status === 'resolved'
                        : doubt.status !== 'resolved');
                    const testIds = Array.from(new Set(doubts.map(item => item.testId).filter(Boolean)));
                    const tests = await Promise.all(testIds.map(async testId => {
                        const testSnapshot = await getDoc(doc(db, 'tests', testId));
                        return [testId, testSnapshot.exists() ? { ...testSnapshot.data(), id: testId } : null];
                    }));
                    const testsById = new Map(tests);
                    doubts.sort((left, right) => {
                        const leftDate = left.status === 'resolved' ? left.updatedAt : left.createdAt;
                        const rightDate = right.status === 'resolved' ? right.updatedAt : right.createdAt;
                        return (rightDate?.toMillis?.() || 0) - (leftDate?.toMillis?.() || 0);
                    });
                    if (!doubts.length) {
                        status.textContent = this.doubtHistoryView === 'resolved'
                            ? 'Resolved doubts will appear here.'
                            : allDoubts.length
                                ? 'No open doubts. Your completed requests are in Resolved history.'
                                : 'You have not submitted any doubts yet.';
                        status.dataset.type = 'success';
                        return;
                    }
                    doubts.forEach(doubt => {
                        const test = testsById.get(doubt.testId);
                        const question = test?.questions?.[Number(doubt.questionIndex)];
                        const card = document.createElement('article');
                        card.className = 'test-card';
                        const title = document.createElement('h3');
                        title.className = 'test-card-title';
                        title.textContent = `${test?.title || doubt.testId} · Question ${Number(doubt.questionIndex) + 1}`;
                        const state = document.createElement('span');
                        state.className = 'pill';
                        state.textContent = doubt.status === 'resolved'
                            ? 'Resolved'
                            : doubt.status === 'approved' ? 'Answered' : doubt.status === 'rejected' ? 'Reviewed' : 'Pending';
                        const questionText = document.createElement('p');
                        questionText.textContent = question?.question || question?.text || 'Question content is unavailable.';
                        card.append(title, state, questionText);
                        if (doubt.status !== 'resolved') {
                            const resolveButton = document.createElement('button');
                            resolveButton.type = 'button';
                            resolveButton.className = 'btn btn-ghost';
                            resolveButton.textContent = 'Mark as resolved';
                            resolveButton.addEventListener('click', () => void this.resolveMyDoubt(doubt.id));
                            card.appendChild(resolveButton);
                        }
                        const questionImageSources = this.getDoubtQuestionImageSources(question, test, Number(doubt.questionIndex));
                        if (questionImageSources.length) {
                            const image = document.createElement('img');
                            image.alt = `Question ${Number(doubt.questionIndex) + 1} image`;
                            image.loading = 'lazy';
                            image.style.cssText = 'display:block;max-width:100%;max-height:320px;margin:8px 0;border-radius:8px;';
                            this.setImageSourceFallback(image, questionImageSources);
                            card.appendChild(image);
                        }
                        if (Array.isArray(question?.options)) {
                            const options = document.createElement('ol');
                            question.options.forEach(option => {
                                const item = document.createElement('li');
                                item.textContent = typeof option === 'string' ? option : String(option?.text || '');
                                const optionImagePath = option && typeof option === 'object'
                                    ? option.image || option.img || option.imageUrl || ''
                                    : '';
                                const optionImageSources = this.getStorageImageCandidates(optionImagePath, test);
                                if (optionImageSources.length) {
                                    const image = document.createElement('img');
                                    image.alt = `Question ${Number(doubt.questionIndex) + 1} option image`;
                                    image.loading = 'lazy';
                                    image.style.cssText = 'display:block;max-width:100%;max-height:240px;margin:6px 0;border-radius:8px;';
                                    this.setImageSourceFallback(image, optionImageSources);
                                    item.appendChild(image);
                                }
                                options.appendChild(item);
                            });
                            card.appendChild(options);
                        }
                        if (doubt.studentMessage) {
                            const message = document.createElement('p');
                            message.textContent = `Your question: ${doubt.studentMessage}`;
                            card.appendChild(message);
                        }
                        if (doubt.status === 'approved' && doubt.officialExplanation) {
                            const explanation = document.createElement('p');
                            explanation.textContent = doubt.officialExplanation.text || 'Your doubt has been answered.';
                            card.appendChild(explanation);
                            if (doubt.officialExplanation.link && /^https:\/\/\S+$/i.test(doubt.officialExplanation.link)) {
                                const link = document.createElement('a');
                                link.href = doubt.officialExplanation.link;
                                link.target = '_blank';
                                link.rel = 'noopener noreferrer';
                                link.textContent = 'Open explanation link';
                                card.appendChild(link);
                            }
                            if (doubt.officialExplanation.image && /^https:\/\/\S+$/i.test(doubt.officialExplanation.image)) {
                                const image = document.createElement('img');
                                image.src = doubt.officialExplanation.image;
                                image.alt = 'Official explanation';
                                image.loading = 'lazy';
                                image.style.cssText = 'max-width:100%;margin-top:10px;border-radius:8px;';
                                card.appendChild(image);
                            }
                        }
                        list.appendChild(card);
                    });
                    this.renderMath(list);
                    status.textContent = `${doubts.length} ${this.doubtHistoryView === 'resolved' ? 'resolved' : 'open'} doubt${doubts.length === 1 ? '' : 's'}.`;
                    status.dataset.type = 'success';
                } catch (error) {
                    console.error('Could not load your doubts:', error);
                    status.textContent = `Could not load your doubts: ${error.message || 'Firestore request failed.'}`;
                    status.dataset.type = 'error';
                }
            },

            async resolveMyDoubt(doubtId) {
                if (!auth.currentUser) {
                    this.notify('Sign in before resolving a doubt.', 'info');
                    return;
                }
                try {
                    await setDoc(doc(db, 'doubts', doubtId), {
                        status: 'resolved',
                        updatedAt: serverTimestamp()
                    }, { merge: true });
                    this.notify('Doubt moved to Resolved history.', 'success');
                    await this.loadMyDoubts('open');
                } catch (error) {
                    console.error('Could not resolve the doubt:', error);
                    this.notifyError(error, 'Could not move this doubt to resolved history.');
                }
            },

            normalizeStorageFolder(path) {
                if (!path) return '';
                const trimmed = path.toString().trim();
                if (this.isLocalFilePath(trimmed)) return '';
                let normalized = trimmed;
                try {
                    const url = new URL(trimmed);
                    if (url.pathname) {
                        const uploadIndex = url.pathname.indexOf('/image/upload/');
                        if (uploadIndex >= 0) {
                            normalized = url.pathname.slice(uploadIndex + '/image/upload/'.length);
                        } else {
                            normalized = url.pathname;
                        }
                    }
                } catch (e) {
                    normalized = trimmed;
                }
                normalized = normalized.replace(/\\/g, '/').replace(/^\/*/, '').replace(/\/$/, '');
                normalized = normalized.replace(/^v\d+\//, '');
                const parts = normalized.split('/');
                if (parts.length > 1 && /\.[a-z0-9]+$/i.test(parts[parts.length - 1])) {
                    parts.pop();
                    normalized = parts.join('/');
                }
                return normalized.replace(/^\/*/, '').replace(/\/$/, '');
            },

            isCloudinaryUrl(path) {
                const normalized = (path || '').toString().trim().toLowerCase();
                return normalized.startsWith(`https://res.cloudinary.com/${CLOUDINARY_CONFIG.cloudName.toLowerCase()}/image/upload/`) || normalized.startsWith('gs://');
            },

            isLocalFilePath(path) {
                return /^[a-zA-Z]:[\\/]/.test(path) || /^file:\/\//i.test(path);
            },

            getDoubtQuestionImageSources(question, test, questionIndex) {
                const explicitImage = question?.image || question?.img || question?.imageUrl || '';
                if (explicitImage) return this.getStorageImageCandidates(explicitImage, test);
                const imageFolder = test?.imageFolder || test?.imagePath || test?.id;
                if (question?.hasImage === true && imageFolder && question.subject) {
                    return this.getStorageImageCandidates(
                        this.getQuestionImagePath(test, question.subject, questionIndex + 1),
                        test
                    );
                }
                return [];
            },

            setImageSourceFallback(image, sources) {
                let sourceIndex = 0;
                image.addEventListener('error', () => {
                    sourceIndex++;
                    if (sources[sourceIndex]) {
                        image.src = sources[sourceIndex];
                        return;
                    }
                    const fallback = document.createElement('span');
                    fallback.textContent = 'Image could not be loaded.';
                    fallback.setAttribute('role', 'status');
                    image.replaceWith(fallback);
                });
                image.src = sources[0];
            },

            getStorageImageCandidates(basePath, test = this.selectedTest) {
                if (!basePath) return [];
                const cleanBase = basePath.toString().trim().replace(/\/*$/, '');
                if (!cleanBase) return [];
                if (this.isLocalFilePath(cleanBase)) return [];
                if (/^(https?:|data:|blob:)/i.test(cleanBase)) {
                    return [this.getStorageImageUrl(cleanBase)].filter(Boolean);
                }
                if (/^gs:/i.test(cleanBase)) return [];
                const imageKey = cleanBase.replace(/\.(?:png|jpe?g|webp)$/i, '');
                const candidates = [];
                const uploadedImageUrl = test?.imageUrls?.[imageKey] || test?.imageUrls?.[cleanBase];
                if (typeof uploadedImageUrl === 'string' && uploadedImageUrl) candidates.push(uploadedImageUrl);
                if (/\.[a-z0-9]+$/i.test(cleanBase)) {
                    candidates.push(this.getStorageImageUrl(cleanBase));
                    return Array.from(new Set(candidates.filter(src => !!src)));
                }
                ['png', 'jpg', 'jpeg', 'webp'].forEach(ext => {
                    candidates.push(this.getStorageImageUrl(`${cleanBase}.${ext}`));
                });
                return Array.from(new Set(candidates.filter(src => !!src)));
            },

            tryNextImageSrc(img) {
                const candidates = (img.dataset.srcs || '').split('||').filter(Boolean);
                const nextIndex = Number(img.dataset.srcIndex || 0) + 1;
                if (candidates[nextIndex]) {
                    img.dataset.srcIndex = String(nextIndex);
                    img.src = candidates[nextIndex];
                    return;
                }
                const renderToken = img.dataset.renderToken;
                const option = img.closest('.option');
                img.remove();
                if (option) option.classList.remove('has-image');
                this.handleImageLoaded(false, true, renderToken);
            },

            renderMath(targetElement = null) {
                const area = targetElement || document.getElementById('question-area');
                if (!area) return;
                if (!window.renderMathInElement) {
                    setTimeout(() => this.renderMath(targetElement), 150);
                    return;
                }
                try {
                    renderMathInElement(area, {
                        delimiters: [
                            { left: '$$', right: '$$', display: true },
                            { left: '\\[', right: '\\]', display: true },
                            { left: '\\(', right: '\\)', display: false },
                            { left: '$', right: '$', display: false }
                        ],
                        throwOnError: false
                    });
                } catch (e) {
                    console.warn('KaTeX render error', e);
                }
            },

            async createCloudinarySignature(params) {
                const sorted = Object.keys(params).sort().map(key => `${key}=${params[key]}`).join('&');
                const message = `${sorted}${CLOUDINARY_CONFIG.apiSecret}`;
                const encoder = new TextEncoder();
                const data = encoder.encode(message);
                const hashBuffer = await crypto.subtle.digest('SHA-1', data);
                const hashArray = Array.from(new Uint8Array(hashBuffer));
                return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
            },

            async uploadFileToCloudinary(file, publicId, folder) {
                const timestamp = Math.floor(Date.now() / 1000);
                const paramsToSign = {
                    folder,
                    public_id: publicId,
                    timestamp
                };
                const signature = await this.createCloudinarySignature(paramsToSign);
                const formData = new FormData();
                formData.append('file', file);
                formData.append('api_key', CLOUDINARY_CONFIG.apiKey);
                formData.append('timestamp', String(timestamp));
                formData.append('signature', signature);
                formData.append('folder', folder);
                formData.append('public_id', publicId);

                const response = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CONFIG.cloudName}/image/upload`, {
                    method: 'POST',
                    body: formData
                });
                if (!response.ok) {
                    const body = await response.text();
                    throw new Error(`Cloudinary upload failed: ${body}`);
                }
                return response.json();
            }

        };

        // Run App
        app.init();
    