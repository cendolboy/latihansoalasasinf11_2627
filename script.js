/**
 * ============================================================================
 * CATATAN PENTING ARSITEKTUR KEAMANAN SISI KLIEN (CLIENT-SIDE LIMITATIONS):
 * ----------------------------------------------------------------------------
 * Pembatasan di sisi klien (memblokir klik kanan, copy-paste, pintasan keyboard,
 * serta deteksi DevTools) hanya berfungsi sebagai lapisan pencegah dasar (deterrent)
 * bagi pengguna awam. Pengguna yang mahir tetap dapat melewati mekanisme ini
 * melalui ekstensi browser, menonaktifkan JavaScript, mencegat lalu lintas jaringan
 * (proxy/Burp Suite), atau membuka DevTools sebelum halaman dimuat.
 *
 * REKOMENDASI PENGAMANAN PRODUKSI (SERVER-SIDE):
 * 1. Jangan pernah mengirimkan properti "kunci" jawaban ke browser klien.
 * 2. Kirim soal satu per satu atau paket tanpa kunci jawaban dari API server.
 * 3. Lakukan pencocokan kunci jawaban dan perhitungan skor sepenuhnya di server.
 * 4. Gunakan autentikasi sesi (JWT/Session) dan catat log aktivitas mencurigakan
 *    ke database server secara real-time.
 * ============================================================================
 */

const STORAGE_KEY = "cbt_exam_no_timer_v1";

// State Aplikasi
let questions = [];
let currentIndex = 0;
let userAnswers = {};
let isExamActive = false;
let violationCount = 0;
let studentName = "";

// Referensi Elemen DOM
const startScreen = document.getElementById("start-screen");
const examScreen = document.getElementById("exam-screen");
const resultScreen = document.getElementById("result-screen");
const headerParticipant = document.getElementById("header-participant");
const activeStudentNameEl = document.getElementById("active-student-name");
const securityBanner = document.getElementById("security-banner");
const violationCountEl = document.getElementById("violation-count");

// ============================================================================
// 1. MODUL KEAMANAN & PEMBATASAN AKSES
// ============================================================================
function initSecurityControls() {
  // 5. Nonaktifkan klik kanan (contextmenu)
  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    registerViolation("Klik kanan dinonaktifkan.");
  });

  // 6. Nonaktifkan copy, cut, paste, dan selectstart
  ["copy", "cut", "paste", "selectstart"].forEach((evt) => {
    document.addEventListener(evt, (e) => {
      if (e.target && e.target.tagName === "INPUT") return;
      e.preventDefault();
      if (evt !== "selectstart") {
        registerViolation(`Aksi ${evt.toUpperCase()} dilarang.`);
      }
    });
  });

  // 7. Nonaktifkan pintasan keyboard umum (F12, Ctrl+U, Ctrl+Shift+I/J/C, Ctrl+S/P/C/V/X)
  document.addEventListener("keydown", (e) => {
    const key = e.key.toLowerCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    const isF12 = e.key === "F12";
    const isDevToolsShortcut = ctrlOrMeta && e.shiftKey && ["i", "j", "c"].includes(key);
    const isRestrictedCtrl = ctrlOrMeta && ["u", "s", "p", "c", "v", "x"].includes(key);

    if (isF12 || isDevToolsShortcut || isRestrictedCtrl) {
      e.preventDefault();
      e.stopPropagation();
      registerViolation("Pintasan keyboard terlarang ditekan.");
    }
  });

  // 8a. Deteksi Developer Tools melalui selisih ukuran layar
  setInterval(() => {
    if (!isExamActive) return;
    const widthDiff = window.outerWidth - window.innerWidth > 160;
    const heightDiff = window.outerHeight - window.innerHeight > 160;
    if (widthDiff || heightDiff) {
      registerViolation("Terindikasi membuka panel Developer Tools.");
    }
  }, 2000);

  // 8b. Deteksi Developer Tools melalui teknik debugger timing
  setInterval(() => {
    if (!isExamActive) return;
    const start = performance.now();
    (function () { return false; })["constructor"]("debugger")();
    const duration = performance.now() - start;
    if (duration > 100) {
      registerViolation("Terdeteksi jeda debugger (DevTools aktif).");
    }
  }, 4000);

  // Deteksi perpindahan tab browser
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && isExamActive) {
      registerViolation("Peserta meninggalkan tab ujian.");
    }
  });
}

function registerViolation(reason) {
  if (!isExamActive) return;
  violationCount++;
  violationCountEl.textContent = violationCount;
  securityBanner.classList.remove("hidden");
  console.warn(`[LOG KEAMANAN #${violationCount}]: ${reason}`);
  saveState();
}

// ============================================================================
// 2. PEMUATAN SOAL (FETCH JSON) & PENYIMPANAN SEMENTARA
// ============================================================================
async function loadQuestions() {
  try {
    const response = await fetch("soal.json");
    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }
    questions = await response.json();
  } catch (error) {
    alert(
      "Gagal memuat soal.json. Pastikan aplikasi dijalankan melalui web server lokal (bukan file://).\nDetail: " +
      error.message
    );
  }
}

function saveState() {
  const state = {
    studentName,
    currentIndex,
    userAnswers,
    violationCount,
    isExamActive
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadSavedState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return false;
  try {
    const state = JSON.parse(raw);
    if (state && state.isExamActive) {
      studentName = state.studentName || "Peserta";
      currentIndex = state.currentIndex || 0;
      userAnswers = state.userAnswers || {};
      violationCount = state.violationCount || 0;
      return true;
    }
  } catch (_) {
    localStorage.removeItem(STORAGE_KEY);
  }
  return false;
}

// ============================================================================
// 3. LOGIKA UJIAN & NAVIGASI SOAL
// ============================================================================
function startExam(isResuming = false) {
  if (!isResuming) {
    const inputName = document.getElementById("student-name").value.trim();
    if (!inputName) {
      alert("Silakan masukkan nama lengkap Anda terlebih dahulu.");
      return;
    }
    studentName = inputName;
    currentIndex = 0;
    userAnswers = {};
    violationCount = 0;
  }

  isExamActive = true;
  startScreen.classList.add("hidden");
  resultScreen.classList.add("hidden");
  examScreen.classList.remove("hidden");

  headerParticipant.classList.remove("hidden");
  activeStudentNameEl.textContent = studentName;

  if (violationCount > 0) {
    violationCountEl.textContent = violationCount;
    securityBanner.classList.remove("hidden");
  }

  renderQuestionGrid();
  renderQuestion(currentIndex);
  saveState();
}

function renderQuestion(index) {
  const q = questions[index];
  if (!q) return;

  document.getElementById("question-number-badge").textContent = `Soal No. ${index + 1} dari ${questions.length}`;
  document.getElementById("question-text").textContent = q.pertanyaan;

  const optionsContainer = document.getElementById("options-container");
  optionsContainer.innerHTML = "";

  Object.entries(q.pilihan).forEach(([key, text]) => {
    const isSelected = userAnswers[q.id] === key;

    const optionDiv = document.createElement("div");
    optionDiv.className = isSelected
      ? "flex items-start gap-3.5 p-4 rounded-xl border-2 border-blue-600 bg-blue-50/80 cursor-pointer transition"
      : "flex items-start gap-3.5 p-4 rounded-xl border-2 border-slate-200 hover:border-blue-400 hover:bg-slate-50 cursor-pointer transition";

    const keySpan = document.createElement("span");
    keySpan.className = isSelected
      ? "w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0"
      : "w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center font-bold text-sm shrink-0";
    keySpan.textContent = key;

    const textSpan = document.createElement("span");
    textSpan.className = isSelected
      ? "text-sm sm:text-base font-semibold text-slate-900 pt-1"
      : "text-sm sm:text-base text-slate-700 pt-1";
    // Menggunakan textContent agar karakter tag HTML (<p>, <h1>, dll) tampil aman sebagai teks
    textSpan.textContent = text;

    optionDiv.appendChild(keySpan);
    optionDiv.appendChild(textSpan);
    optionDiv.addEventListener("click", () => selectAnswer(q.id, key));
    optionsContainer.appendChild(optionDiv);
  });

  // Atur tombol Sebelumnya, Selanjutnya, dan Selesai
  document.getElementById("btn-prev").disabled = index === 0;
  const isLast = index === questions.length - 1;
  document.getElementById("btn-next").classList.toggle("hidden", isLast);
  document.getElementById("btn-finish").classList.toggle("hidden", !isLast);

  renderQuestionGrid();
}

function selectAnswer(questionId, optionKey) {
  userAnswers[questionId] = optionKey;
  saveState();
  renderQuestion(currentIndex);
}

function renderQuestionGrid() {
  const grid = document.getElementById("question-grid");
  grid.innerHTML = "";

  const answeredCount = Object.keys(userAnswers).length;
  document.getElementById("answered-progress").textContent = `${answeredCount}/${questions.length} Dijawab`;

  questions.forEach((q, idx) => {
    const isAnswered = Boolean(userAnswers[q.id]);
    const isActive = idx === currentIndex;

    const btn = document.createElement("button");
    btn.textContent = idx + 1;

    let baseClass = "aspect-square rounded-lg text-sm font-bold flex items-center justify-center transition cursor-pointer ";
    if (isAnswered) {
      baseClass += "bg-emerald-600 text-white border border-emerald-600 ";
    } else {
      baseClass += "bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 ";
    }
    if (isActive) {
      baseClass += "ring-2 ring-offset-1 ring-blue-600 ";
    }

    btn.className = baseClass;
    btn.addEventListener("click", () => {
      currentIndex = idx;
      saveState();
      renderQuestion(currentIndex);
    });

    grid.appendChild(btn);
  });
}

// ============================================================================
// 4. PENYELESAIAN & EVALUASI SKOR
// ============================================================================
function confirmFinish() {
  const answeredCount = Object.keys(userAnswers).length;
  const unanswered = questions.length - answeredCount;
  const msg = unanswered > 0
    ? `Masih ada ${unanswered} soal yang belum dijawab. Yakin ingin mengumpulkan ujian sekarang?`
    : "Apakah Anda yakin ingin mengakhiri dan mengumpulkan ujian?";

  if (confirm(msg)) {
    finishExam();
  }
}

function finishExam() {
  isExamActive = false;
  localStorage.removeItem(STORAGE_KEY);

  examScreen.classList.add("hidden");
  securityBanner.classList.add("hidden");
  resultScreen.classList.remove("hidden");

  let correctCount = 0;
  const reviewContainer = document.getElementById("review-container");
  reviewContainer.innerHTML = "";

  questions.forEach((q, idx) => {
    const chosen = userAnswers[q.id] || null;
    const isCorrect = chosen === q.kunci;
    if (isCorrect) correctCount++;

    const card = document.createElement("div");
    card.className = isCorrect
      ? "p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 border-l-4 border-l-emerald-600 space-y-1.5"
      : "p-4 rounded-xl bg-red-50/50 border border-red-200 border-l-4 border-l-red-600 space-y-1.5";

    const titleEl = document.createElement("p");
    titleEl.className = "font-semibold text-slate-900 text-sm sm:text-base";
    titleEl.textContent = `${idx + 1}. ${q.pertanyaan}`;

    const userAnsEl = document.createElement("p");
    userAnsEl.className = "text-sm text-slate-700";
    userAnsEl.textContent = `Jawaban Anda: ${chosen ? `${chosen}. ${q.pilihan[chosen]}` : "Tidak dijawab"}`;

    const keyAnsEl = document.createElement("p");
    keyAnsEl.className = "text-sm font-semibold text-emerald-700";
    keyAnsEl.textContent = `Kunci Jawaban: ${q.kunci}. ${q.pilihan[q.kunci]}`;

    card.appendChild(titleEl);
    card.appendChild(userAnsEl);
    card.appendChild(keyAnsEl);
    reviewContainer.appendChild(card);
  });

  const score = Math.round((correctCount / questions.length) * 100);
  document.getElementById("result-name").textContent = studentName;
  document.getElementById("final-score").textContent = score;
  document.getElementById("stat-total").textContent = questions.length;
  document.getElementById("stat-correct").textContent = correctCount;
  document.getElementById("stat-wrong").textContent = questions.length - correctCount;
  document.getElementById("stat-violations").textContent = `${violationCount}x`;
}

// ============================================================================
// 5. INISIALISASI EVENT LISTENER
// ============================================================================
document.addEventListener("DOMContentLoaded", async () => {
  initSecurityControls();
  await loadQuestions();

  document.getElementById("btn-start").addEventListener("click", () => startExam(false));
  document.getElementById("btn-prev").addEventListener("click", () => {
    if (currentIndex > 0) {
      currentIndex--;
      saveState();
      renderQuestion(currentIndex);
    }
  });
  document.getElementById("btn-next").addEventListener("click", () => {
    if (currentIndex < questions.length - 1) {
      currentIndex++;
      saveState();
      renderQuestion(currentIndex);
    }
  });
  document.getElementById("btn-finish").addEventListener("click", confirmFinish);
  document.getElementById("btn-submit-sidebar").addEventListener("click", confirmFinish);
  document.getElementById("btn-restart").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  });

  // Lanjutkan sesi otomatis jika halaman tidak sengaja ter-refresh saat ujian berlangsung
  if (questions.length > 0 && loadSavedState()) {
    startExam(true);
  }
});