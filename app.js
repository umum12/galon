/* ███ 1. INTI: konstanta, state, util, cache, sesi, toast, jam ███ */
/* ── CONSTANTS ───────────────── */
const APP_NAME      = 'Galon App';   /* nama aplikasi TETAP (tidak ada pengaturan di UI; server tidak mengubahnya) */
const CACHE_KEY     = 'galon_v2';
const LONG_PRESS_MS = 500;
const MAX_BACKDATE_DAYS = 14;  /* 2 minggu — harus sama dengan BACKDATE_MAX_DAYS di Code.gs */

const HARI_ID  = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const HARI_SHORT_ID = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
const BULAN_ID = ['','Januari','Februari','Maret','April','Mei','Juni',
                  'Juli','Agustus','September','Oktober','November','Desember'];
const BULAN_SHORT_ID = ['','Jan','Feb','Mar','Apr','Mei','Jun',
                  'Jul','Ags','Sep','Okt','Nov','Des'];
const ROLE_LABEL = { petugas: 'FACILITY SUPPORT', admin: 'ADMIN', demo: 'DEMO' };

/* ── STATE ───────────────────── */
const S = {
  token: null, user: null, expiresAt: 0,
  stock: 0, warning: 20, danger: 10,
  appName: APP_NAME, status: 'safe',
  recent: [], month: { masuk: 0, keluar: 0 }, monthLabel: '—',
  mode: 'AMBIL', qty: 0,
  photos: [], photoTarget: 0,   /* foto invoice yang dipilih: [{dataUrl, name}], maks. 2; photoTarget = slot yang sedang dipilih */
  lastActivity: Date.now(),
  submitState: 'idle',
  pendingDelete: null,
  pendingEdit: null,
  ann: [],   /* running text */
  syncing: false, syncError: false, lastSync: 0,       /* status sinkron data */
  flash: '',                                           /* kunci transaksi yang disorot sebentar */
  txCustom: false,            /* true = user memilih tanggal/jam sendiri */
};

/* Kunci perangkat tepercaya (TIDAK dihapus saat logout) dan selisih jam perangkat↔server.
   Semua logika tanggal ("hari ini", batas mundur) memakai nowS() = waktu menurut zona server, bukan zona perangkat. */
S.deviceKey = (function () { try { return localStorage.getItem('galon_dev') || ''; } catch (_) { return ''; } })();
S.skewMs = 0;
function nowS() { return new Date(Date.now() + (S.skewMs || 0)); }
function setServerSkew(str) {   /* 'yyyy-MM-dd HH:mm:ss' (zona skrip) → selisih terhadap jam perangkat, dibulatkan ke menit */
  const m = String(str || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return;
  const wall = new Date(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6]).getTime();
  S.skewMs = Math.round((wall - Date.now()) / 60000) * 60000;
}
/* Draf formulir: bila sesi habis mendadak, jumlah + catatan dipulihkan setelah login ulang (≤15 menit, pengguna sama). Foto tidak disimpan. */
const DRAFT_KEY = 'galon_draft', DRAFT_TTL_MS = 15 * 60 * 1000;
function saveDraft() {
  try {
    const note = E.noteInput.value.trim();
    if (!S.user || S.user.role === 'demo' || (S.qty < 1 && !note)) return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ kode: S.user.kode, mode: S.mode, qty: S.qty, note, t: Date.now() }));
  } catch (_) {}
}
function restoreDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY); if (!raw) return;
    localStorage.removeItem(DRAFT_KEY);
    const d = JSON.parse(raw);
    if (!d || !S.user || S.user.role === 'demo' || d.kode !== S.user.kode || Date.now() - d.t > DRAFT_TTL_MS) return;
    setMode(d.mode === 'DATANG' ? 'DATANG' : 'AMBIL');
    S.qty = Math.max(0, Math.min(999, parseInt(d.qty, 10) || 0)); E.qtyInput.value = S.qty;
    E.noteInput.value = String(d.note || '').substring(0, 200);
    updateSubmitText();
    toast(d.mode === 'DATANG' ? 'Draf dipulihkan. Foto invoice perlu diambil ulang.' : 'Draf dipulihkan. Periksa lalu kirim.', 'ok', 4500);
  } catch (_) {}
}

/* Monthly table state */
const MT = { year: 0, month: 0, loading: false, seq: 0, tab: 'table', stats: null, error: '' };
const MT_ZMIN = 0.4, MT_ZMAX = 2, MT_ZKEY = 'galon_mtzoom';
MT.zoom = (function () { try { const v = parseFloat(localStorage.getItem(MT_ZKEY)); return (v >= MT_ZMIN && v <= MT_ZMAX) ? v : 1; } catch (_) { return 1; } })();   /* ukuran tabel terakhir dipakai */

/* ── DOM REFS ────────────────── */
const $ = id => document.getElementById(id);
const E = {
  loginView: $('loginView'), mainView: $('mainView'),
  codeInput: $('codeInput'), loginBtn: $('loginBtn'), loginError: $('loginError'),
  stockCard: $('stockCard'), scAppName: $('scAppName'), scClock: $('scClock'),
  menuModal: $('menuModal'),
  refreshBtn: $('refreshBtn'), adminBtn: $('adminBtn'), logoutBtn: $('logoutBtn'), fxBtn: $('fxBtn'), fxIcon: $('fxIcon'), fxLabel: $('fxLabel'),
  stockNumber: $('stockNumber'), stockStatusPill: $('stockStatusPill'), stockStatusText: $('stockStatusText'),
  statMasuk: $('statMasuk'), statKeluar: $('statKeluar'),
  statMasukLabel: $('statMasukLabel'), statKeluarLabel: $('statKeluarLabel'),
  formCard: $('formCard'), resetFormBtn: $('resetFormBtn'), demoNotice: $('demoNotice'), modeBanner: $('modeBanner'), modeBannerIc: $('modeBannerIc'), modeBannerText: $('modeBannerText'),
  scUnit: $('scUnit'), stockStatusIcon: $('stockStatusIcon'), menuAvatar: $('menuAvatar'), menuNama: $('menuNama'), menuRole: $('menuRole'),
  scSync: $('scSync'), scSyncDot: $('scSyncDot'), scSyncLabel: $('scSyncLabel'),
  timeNowView: $('timeNowView'), timeEditView: $('timeEditView'),
  timeEditBtn: $('timeEditBtn'), timeResetBtn: $('timeResetBtn'),
  txDateInput: $('txDateInput'), txTimeInput: $('txTimeInput'),
  modeAmbilBtn: $('modeAmbilBtn'), modeDatangBtn: $('modeDatangBtn'),
  qtyInput: $('qtyInput'), minusBtn: $('minusBtn'), plusBtn: $('plusBtn'),
  noteInput: $('noteInput'),
  photoSection: $('photoSection'), photoGrid: $('photoGrid'), photoBoxes: [$('photoBox0'), $('photoBox1')], photoThumbs: [$('photoThumb0'), $('photoThumb1')], photoRemoves: [$('photoRemove0'), $('photoRemove1')],
  photoInputCamera: $('photoInputCamera'), photoInputGallery: $('photoInputGallery'),
  photoCameraBtn: $('photoCameraBtn'), photoGalleryBtn: $('photoGalleryBtn'),
  submitBtn: $('submitBtn'),
  navStatistik: $('navStatistik'), navSaya: $('navSaya'), navInput: $('navInput'), navRiwayat: $('navRiwayat'), navTabel: $('navTabel'),
  menuBtn: $('menuBtn'), scNama: $('scNama'), scRole: $('scRole'), scAvatar: $('scAvatar'), historyTitle: $('historyTitle'),
  txList: $('txList'), pickerModal: $('pickerModal'), photoPickerCancelBtn: $('photoPickerCancelBtn'),
  historyModal: $('historyModal'), historyCloseBtn: $('historyCloseBtn'), historyExportBtn: $('historyExportBtn'), invoicePrint: $('invoicePrint'), historySub: $('historySub'),
  historyScroll: $('historyScroll'), historyLoading: $('historyLoading'),
  historyList: $('historyList'), historyEmpty: $('historyEmpty'), historyMore: $('historyMore'), historyFilters: $('historyFilters'),
  hfMonth: $('hfMonth'), hfYear: $('hfYear'), hfDateBtn: $('hfDateBtn'), hfDateLabel: $('hfDateLabel'), hfDateEdit: $('hfDateEdit'), hfDateInput: $('hfDateInput'), hfDateClear: $('hfDateClear'),
  adminModal: $('adminModal'),
  correctStockInput: $('correctStockInput'), correctNoteInput: $('correctNoteInput'),
  correctStockBtn: $('correctStockBtn'),
  closeAdminBtn: $('closeAdminBtn'),
  reloadConfigBtn: $('reloadConfigBtn'), reloadTxBtn: $('reloadTxBtn'), reloadAllBtn: $('reloadAllBtn'),
  adminStockInfo: $('adminStockInfo'),
  deleteModal: $('deleteModal'),
  deleteNama: $('deleteNama'), deleteMeta: $('deleteMeta'),
  deleteStockPreview: $('deleteStockPreview'),
  confirmDeleteBtn: $('confirmDeleteBtn'), cancelDeleteBtn: $('cancelDeleteBtn'),
  openEditBtn: $('openEditBtn'),
  editModal: $('editModal'), editNama: $('editNama'), editMeta: $('editMeta'),
  editQtyInput: $('editQtyInput'), editMinusBtn: $('editMinusBtn'), editPlusBtn: $('editPlusBtn'),
  editNoteInput: $('editNoteInput'), editDateInput: $('editDateInput'), editTimeInput: $('editTimeInput'),
  editCloseBtn: $('editCloseBtn'), editStockPreview: $('editStockPreview'), saveEditBtn: $('saveEditBtn'), cancelEditBtn: $('cancelEditBtn'),
  monthlyModal: $('monthlyModal'),
  mtPickerScreen: $('mtPickerScreen'), mtPickerCloseBtn: $('mtPickerCloseBtn'),
  mtMonthSel: $('mtMonthSel'), mtYearSel: $('mtYearSel'), mtRenderBtn: $('mtRenderBtn'),
  mtReportScreen: $('mtReportScreen'),
  mtTitle: $('mtTitle'), mtPrevBtn: $('mtPrevBtn'), mtNextBtn: $('mtNextBtn'),
  mtCloseBtn: $('mtCloseBtn'), mtInfo: $('mtInfo'),
  mtLoading: $('mtLoading'), mtWrap: $('mtWrap'), mtKoreksiNotes: $('mtKoreksiNotes'),
  mtMeta: $('mtMeta'), mtPickerHeading: $('mtPickerHeading'), mtRenderLabel: $('mtRenderLabel'), mtRenderIc: $('mtRenderIc'), mtStats: $('mtStats'),
  mtExportPdfBtn: $('mtExportPdfBtn'), mtExportExcelBtn: $('mtExportExcelBtn'),
  mtZoom: $('mtZoom'), mtZoomOut: $('mtZoomOut'), mtZoomIn: $('mtZoomIn'), mtZoomVal: $('mtZoomVal'), mtZoomFit: $('mtZoomFit'),
  mtPrintTitle: $('mtPrintTitle'),
  confirmModal: $('confirmModal'), confirmTitle: $('confirmTitle'), confirmMessage: $('confirmMessage'),
  confirmYesBtn: $('confirmYesBtn'), confirmNoBtn: $('confirmNoBtn'),
  toast: $('toast'), lightbox: $('lightbox'),
};

/* ── UTILITY ─────────────────── */
function esc(t) {
  return String(t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
/* Ikon Material Symbols (font dari Google Fonts CDN) */
function ic(name, cls) { return `<span class="ms${cls ? ' ' + cls : ''}" aria-hidden="true">${name}</span>`; }

/* Bilah muat linear di dasar tombol — pengganti spinner. */
function loadingBar() { return '<span class="btn-lp" aria-hidden="true"></span>'; }

/* Ikon baru ditampilkan setelah font siap (mencegah teks "arrow_downward" muncul sesaat). */
(function () {
  const root = document.documentElement, ready = () => root.classList.add('icons-ready');
  if (document.fonts && document.fonts.load) document.fonts.load('24px "Material Symbols Rounded"', 'check').then(ready, () => {});
  else ready();
})();

/* ── SPLASH: bilah muat bergerak (cepat di awal, melambat mendekati 92%) lalu penuh saat selesai ── */
const Splash = {
  el: $('splash'), bar: $('splashBar'), txt: $('splashText'), timers: [],
  _clear() { this.timers.forEach(clearTimeout); this.timers = []; },
  show(text, steps) {
    this._clear();
    this.el.classList.remove('hide');
    this.bar.style.transition = 'none'; this.bar.style.width = '0%'; void this.bar.offsetWidth;
    this.bar.style.transition = 'width 9s cubic-bezier(.08,.75,.2,1)'; this.bar.style.width = '92%';
    this.txt.textContent = text || 'Memuat…';
    (steps || []).forEach(([ms, t]) => this.timers.push(setTimeout(() => { this.txt.textContent = t; }, ms)));
  },
  finish(fast) {
    this._clear();
    this.bar.style.transition = `width ${fast ? .15 : .25}s ease-out`; this.bar.style.width = '100%';
    this.timers.push(setTimeout(() => this.el.classList.add('hide'), fast ? 180 : 320));
  },
  cancel() { this._clear(); this.el.classList.add('hide'); }
};

/* ── SUARA & GETARAN ─────────────────
   Nada disintesis lewat Web Audio (tanpa berkas audio) + Vibration API. Pengguna bisa mematikannya di menu Akun (tersimpan di perangkat).
   Catatan platform: iPhone tidak mendukung getaran lewat web; suara mengikuti tombol senyap. Sebelum ketukan pertama browser memblokir
   suara/getaran, jadi isyarat "masuk" saat aplikasi terbuka otomatis hanya terdengar bila sudah ada ketukan. */
const FX_KEY = 'galon_fx';
const FX = { on: true, ctx: null };
try { FX.on = localStorage.getItem(FX_KEY) !== '0'; } catch (_) {}
/* [frekuensi Hz, mulai (dtk), durasi (dtk), jenis gelombang] */
const FX_CUES = {
  plus:    { v: 8,  n: [[880, 0, .045]] },
  minus:   { v: 8,  n: [[620, 0, .045]] },
  tap:     { v: 18, n: [[520, 0, .07]] },
  warn:    { v: [70, 50, 70],    n: [[330, 0, .11, 'square'], [330, .16, .11, 'square']] },
  success: { v: [30, 50, 30],    n: [[660, 0, .09], [880, .1, .09], [1320, .2, .18]] },
  fail:    { v: [140, 60, 140],  n: [[300, 0, .16, 'sawtooth'], [210, .19, .26, 'sawtooth']] },
  welcome: { v: 20, n: [[523, 0, .09], [784, .1, .16]] },
};
function buzz(v) { if (FX.on && navigator.vibrate) { try { navigator.vibrate(v); } catch (_) {} } }
function fxCtx() {
  if (!FX.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; try { FX.ctx = new AC(); } catch (_) { return null; } }
  if (FX.ctx.state === 'suspended') { try { FX.ctx.resume().catch(() => {}); } catch (_) {} }
  return FX.ctx;
}
function fx(name) {
  if (!FX.on) return;
  const c = FX_CUES[name]; if (!c) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;   /* belum ada ketukan: browser memblokir */
  buzz(c.v);
  try {
    const ac = fxCtx(); if (!ac) return;
    const t0 = ac.currentTime + 0.02;
    c.n.forEach(([f, at, dur, type]) => {
      const o = ac.createOscillator(), g = ac.createGain(), s = t0 + at, vol = (type === 'square' || type === 'sawtooth') ? .07 : .16;
      o.type = type || 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(vol, s + .008); g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
      o.connect(g); g.connect(ac.destination); o.start(s); o.stop(s + dur + .02);
    });
  } catch (_) {}
}
function renderFx() {
  E.fxLabel.textContent = 'Suara & Getaran: ' + (FX.on ? 'Aktif' : 'Mati');
  E.fxIcon.textContent  = FX.on ? 'volume_up' : 'volume_off';
}
function toggleFx() {
  FX.on = !FX.on;
  try { localStorage.setItem(FX_KEY, FX.on ? '1' : '0'); } catch (_) {}
  renderFx(); if (FX.on) fx('plus');   /* contoh bunyi saat dinyalakan */
}

/* ── WAKTU TRANSAKSI (tanggal/jam kejadian) ─ */
function pad2(n) { return String(n).padStart(2,'0'); }
function toISODate(d) { return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`; }
function toHHMM(d)    { return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
function formatDicatat(ts) {  /* 'yyyy-MM-dd HH:mm:ss' → '03 Okt 14:20' */
  const m = String(ts||'').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[3]} ${BULAN_SHORT_ID[Number(m[2])]} ${m[4]}:${m[5]}` : '';
}

function formatTanggalPendek(raw) {  /* 'yyyy-MM-dd' → 'Sen, 05 Okt 2026' */
  const m = String(raw||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '—';
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  return `${HARI_SHORT_ID[new Date(y, mo-1, d).getDay()]}, ${pad2(d)} ${BULAN_SHORT_ID[mo]} ${y}`;
}

/* ── MENU OVERFLOW (Refresh / Admin / Logout) ─ */
function openMenu()  { E.menuModal.classList.remove('hidden'); }
function closeMenu() { E.menuModal.classList.add('hidden'); }

/* ── NAVBAR BAWAH: Statistik · Riwayat Saya · Input · Riwayat Lengkap · Tabel. Selain Input = lembar penuh di atas halaman Input.
   Statistik dan Tabel memakai laporan bulanan yang sama (data snapshot s.d. kemarin); mengetuk yang lain mengganti tampilannya. Akun: tombol di pojok kanan header. ── */
const NAV_MAP = { statistik:'navStatistik', saya:'navSaya', input:'navInput', riwayat:'navRiwayat', tabel:'navTabel' };
function setNav(name) {
  S.nav = name;
  Object.keys(NAV_MAP).forEach(k => {
    const b = E[NAV_MAP[k]], on = (k === name);
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
}
function navReset(name) { if (S.nav === name) setNav('input'); }   /* lembar ditutup → kembali ke Input */
function goNav(name) {
  setActivity();
  const isReport = (name === 'statistik' || name === 'tabel'), view = name === 'statistik' ? 'stats' : 'table';
  if (isReport && !E.monthlyModal.classList.contains('hidden')) {   /* laporan sudah terbuka */
    closeMenu(); closeHistory();
    if (MT.tab === view) { closeMonthlyTable(); setNav('input'); return; }   /* ketuk yang aktif = tutup */
    switchReportView(view); return;
  }
  const again = (S.nav === name && name !== 'input');   /* ketuk menu yang sedang aktif = tutup */
  closeMenu(); closeHistory(); closeMonthlyTable();
  setNav('input');
  if (again) return;
  if (name === 'input') { window.scrollTo({ top:0, behavior:'smooth' }); return; }
  if (name === 'saya') openHistory(true);
  else if (name === 'riwayat') openHistory(false);
  else if (isReport) openMonthlyTable(view);
}

/* ── CONFIRM MODAL (generik) ─── */
let _confirmCallback = null;
function showConfirm(title, message, onYes) {
  E.confirmTitle.textContent = title;
  E.confirmMessage.textContent = message;
  _confirmCallback = onYes;
  E.confirmModal.classList.remove('hidden');
}
function hideConfirm() { E.confirmModal.classList.add('hidden'); _confirmCallback = null; }
function formatTanggalID(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  let y, m, d;
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) { [,y,m,d] = iso.map(Number); }
  else { const dt = new Date(s); if (isNaN(dt.getTime())) return s; y=dt.getFullYear(); m=dt.getMonth()+1; d=dt.getDate(); }
  const js = new Date(y, m-1, d);
  return `${HARI_ID[js.getDay()]}, ${d} - ${BULAN_ID[m]||m} - ${y}`;
}

/* ── CACHE ───────────────────── */
function saveCache() {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ token:S.token, user:S.user, expiresAt:S.expiresAt, lastActivity:S.lastActivity, stock:S.stock, warning:S.warning, danger:S.danger, status:S.status, recent:S.recent, month:S.month, monthLabel:S.monthLabel, ann:S.ann, lastSync:S.lastSync, skewMs:S.skewMs })); } catch(_) {}
}
function loadCache()  { try { const r=localStorage.getItem(CACHE_KEY); return r?JSON.parse(r):null; } catch(_){return null;} }
function clearCache() { try { localStorage.removeItem(CACHE_KEY); } catch(_){} }

/* ── SESSION ─────────────────── */
let _actSaved = 0;
function setActivity() { S.lastActivity = Date.now(); if (S.lastActivity - _actSaved > 2000) { _actSaved = S.lastActivity; saveCache(); } }   /* tulis localStorage maks. tiap 2 dtk */
/* ── SESI PERSISTEN ─────────────────
   Kode akses disimpan di perangkat sampai pengguna menekan Keluar. Saat aplikasi dibuka, dan kapan pun sesi server
   habis, aplikasi masuk ulang diam-diam dengan kode itu (server sekaligus memeriksa kode masih dikenal & aktif). */
const AUTH_KEY = 'galon_auth';
function saveAuth(code) { try { localStorage.setItem(AUTH_KEY, JSON.stringify({ code: String(code) })); } catch (_) {} }
function loadAuth()     { try { const o = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); return (o && o.code) ? o : null; } catch (_) { return null; } }
function clearAuth()    { try { localStorage.removeItem(AUTH_KEY); } catch (_) {} }

/* Masuk ulang memakai kode tersimpan. cb(ok, fatal, pesan): fatal = server MENOLAK kode (tidak dikenal / nonaktif); bukan fatal = koneksi gagal. */
function silentLogin(code, cb) {
  google.script.run
    .withSuccessHandler(res => {
      if (!res || !res.ok) { cb(false, true, (res && res.message) || 'Login gagal.'); return; }
      S.token = res.token; S.user = res.user; S.expiresAt = res.expiresAt; S.lastActivity = Date.now();
      applyData(res);   /* login membawa data dashboard; applyData juga menyimpan cache */
      cb(true);
    })
    .withFailureHandler(err => cb(false, false, (err && err.message) || 'Koneksi gagal.'))
    .login(code, S.deviceKey || '');
}

/* Dipanggil saat server menjawab SESSION_EXPIRED. Pulihkan sesi diam-diam; retry (opsional) dijalankan ulang HANYA untuk aksi baca.
   Aksi tulis (kirim/edit/hapus) tidak diulang otomatis agar tidak tersimpan dua kali: pengguna cukup mengetuk lagi, isian tetap utuh. */
let _recovering = false;
function onSessionExpired(retry, quiet) {
  const auth = loadAuth();
  if (!auth) { doLogout(true); return; }   /* tanpa kode tersimpan: perilaku lama */
  if (_recovering) return;
  if (retry && S.retryAt && Date.now() - S.retryAt < 20000) { toast('Sesi tidak valid. Coba lagi sebentar lagi.', 'err'); return; }   /* cegah putaran tak berujung: ulang otomatis paling sering sekali per 20 detik */
  _recovering = true;
  silentLogin(auth.code, (ok, fatal, msg) => {
    _recovering = false;
    if (ok) { if (retry) { S.retryAt = Date.now(); retry(); } else if (!quiet) toast('Sesi diperbarui. Silakan ulangi.', 'ok'); return; }
    if (fatal) { doLogout(true); setLoginError(msg); return; }
    toast(msg, 'err');
  });
}

/* ── VIEWS ───────────────────── */
function showView(v) {
  E.loginView.classList.toggle('hidden', v !== 'login');
  E.mainView.classList.toggle('hidden',  v !== 'main');
  if (v === 'main') setNav('input');
}

/* ── TOAST ───────────────────── */
let _tT = null;
function toast(msg, type='', ms) {
  if (_tT) clearTimeout(_tT);
  E.toast.innerHTML = ic(type==='ok' ? 'check_circle' : type==='err' ? 'error' : 'info', 'ms-20') + `<span class="toast-msg">${esc(msg)}</span>`;
  E.toast.className = 'toast show'+(type==='ok'?' ok':type==='err'?' err':'');
  _tT = setTimeout(() => E.toast.classList.remove('show'), ms || (type==='err' ? 4500 : 2800));
}

/* ── CLOCK ───────────────────── */
let _lastDay = '';
function updateClock() {
  const now = nowS();
  const dayKey = toISODate(now);
  if (_lastDay && dayKey !== _lastDay && S.token) renderRecent();   /* lewat tengah malam: Hari Ini/Kemarin bergeser */
  _lastDay = dayKey;
  const hari = HARI_ID[now.getDay()];
  const tgl  = now.getDate();
  const bln  = BULAN_SHORT_ID[now.getMonth()+1];
  const thn  = now.getFullYear();
  const hh   = String(now.getHours()).padStart(2,'0');
  const mm   = String(now.getMinutes()).padStart(2,'0');
  const ss   = String(now.getSeconds()).padStart(2,'0');
  E.scClock.textContent = `${hari}, ${tgl} ${bln} ${thn} | ${hh}:${mm}:${ss}`;
}
setInterval(updateClock, 1000);

/* ███ 2. STOK & RIWAYAT: render, tekan-tahan, hapus, edit ███ */
/* ── TINGKAT STOK (6 warna, ambang tetap; dihitung di klien dari jumlah galon) ──
   ≥24 Aman · 16–23 Menipis · 8–15 Waspada · 1–7 Darurat · 0 Habis · <0 Stok Minus */
const STOCK_LEVELS = {
  safe:   { key:'safe',   label:'AMAN',       icon:'verified_user', unit:'Galon Tersisa' },
  low:    { key:'low',    label:'MENIPIS',    icon:'trending_down', unit:'Galon Tersisa' },
  alert:  { key:'alert',  label:'WASPADA',    icon:'warning',       unit:'Galon Tersisa' },
  danger: { key:'danger', label:'DARURAT',    icon:'crisis_alert',  unit:'Galon Tersisa' },
  empty:  { key:'empty',  label:'HABIS',      icon:'block',         unit:'Galon Habis' },
  minus:  { key:'minus',  label:'STOK MINUS', icon:'remove_circle', unit:'Galon Minus · Cek Pencatatan' },
};
function stockLevel(n) {
  n = Math.trunc(Number(n)) || 0;
  if (n < 0)   return 'minus';
  if (n === 0) return 'empty';
  if (n <= 7)  return 'danger';
  if (n <= 15) return 'alert';
  if (n <= 23) return 'low';
  return 'safe';
}
/* Label bulan di chip Ambil/Datang: tampil penuh ("Desember 2026"); bila tidak muat di layar sempit, jadi singkatan ("Des 2026"). */
function shortMonthLabel(lbl) {
  const m = String(lbl).match(/^(\S+)\s+(\d{4})$/), i = m ? BULAN_ID.indexOf(m[1]) : -1;
  return i > 0 ? `${BULAN_SHORT_ID[i]} ${m[2]}` : lbl;
}
function fitStatLabels() {
  [E.statMasukLabel, E.statKeluarLabel].forEach(el => {
    el.textContent = S.monthLabel;
    if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) el.textContent = shortMonthLabel(S.monthLabel);
  });
}
/* ── RENDER: STOCK ───────────── */
function renderStock(animate=false) {
  document.title = APP_NAME;
  E.scAppName.textContent = APP_NAME;
  if (S.user) {
    const role  = S.user.role || 'petugas';
    const label = ROLE_LABEL[role] || role.toUpperCase();
    E.scAvatar.textContent = E.menuAvatar.textContent = String(S.user.nama || '?').trim().charAt(0).toUpperCase();
    E.scNama.textContent = S.user.nama; E.scRole.textContent = label;
    E.menuNama.textContent = S.user.nama; E.menuRole.textContent = label;
    const isDemo = role === 'demo', isAdmin = role === 'admin';
    E.adminBtn.classList.remove('hidden');   /* Panel Admin terbuka untuk semua role; fitur khusus admin dikunci di dalamnya */
    E.demoNotice.classList.toggle('hidden', !isDemo);
    E.navSaya.classList.toggle('hidden', isDemo);   /* demo tidak punya transaksi */
    if (isDemo) {
      E.submitBtn.disabled = true;
      E.submitBtn.innerHTML = ic('lock','ms-20') + 'Mode Demo';
      E.submitBtn.setAttribute('data-state','idle');
      E.submitBtn.setAttribute('data-mode', S.mode);
    }
  }
  const prev = parseInt(E.stockNumber.textContent, 10);
  E.stockNumber.textContent = S.stock;
  if (animate && !isNaN(prev) && prev !== S.stock) {
    E.stockNumber.classList.remove('pop');
    void E.stockNumber.offsetWidth;
    E.stockNumber.classList.add('pop');
  }
  const lv = STOCK_LEVELS[stockLevel(S.stock)];
  E.stockCard.className = `stock-card ${lv.key}`;
  E.stockStatusText.textContent = lv.label;
  E.stockStatusIcon.textContent = lv.icon;
  E.scUnit.textContent = lv.unit;
  E.statMasuk.textContent  = S.month.masuk;
  E.statKeluar.textContent = S.month.keluar;
  fitStatLabels();
  E.adminStockInfo.textContent  = `${S.stock} galon`;
  updateSubmitText();
}

/* ── RENDER: RIWAYAT ─────────── */
/* Kartu satu transaksi:
   baris 1 = nama + jam (di sampingnya) · ⋯   |   baris 2 = lencana berikon · jumlah   |   keterangan (kotak sendiri)
   |   kaki = "dicatat/diedit …" (kiri) · chip Foto (kanan).
   Lencana: JENIS · BARU (hari ini) · SUSULAN (waktu kejadian ≠ waktu input) · EDIT (pernah diedit). */
const TX_LABEL = { AMBIL: ['Ambil', 'output'], DATANG: ['Datang', 'add_circle'], KOREKSI: ['Koreksi', 'tune'] };
const MODE_ICON = { AMBIL: 'output', DATANG: 'add_circle' };   /* Ambil = galon keluar · Datang = galon ditambah */
function formatWaktuFull(ts) {  /* 'yyyy-MM-dd HH:mm:ss' → 'Jumat, 4 Des 2026 • 13:06' */
  const m = String(ts||'').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return '—';
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  return `${HARI_ID[new Date(y, mo-1, d).getDay()]}, ${d} ${BULAN_SHORT_ID[mo]} ${y} • ${m[4]}:${m[5]}`;
}
function txPill(cls, icon, label) { return `<span class="tx-pill ${cls}">${ic(icon, 'ms-16')}${label}</span>`; }
/* Foto transaksi: 1–2 tautan (klien lama/cache lama hanya punya photoUrl). Hanya http(s) — tolak javascript:/data:. */
function txPhotos(tx) {
  const list = Array.isArray(tx.photoUrls) && tx.photoUrls.length ? tx.photoUrls : (tx.photoUrl ? [tx.photoUrl] : []);
  return list.map(String).filter(u => /^https?:\/\//i.test(u)).slice(0, 2);
}
/* Alamat gambar kecil dari tautan Drive (butuh berkas dibagikan "siapa pun dengan tautan"); selain Drive → tanpa thumbnail. */
function driveThumb(url, w) {
  const m = String(url).match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,})/) || String(url).match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w${w || 200}` : '';
}
const TXOPEN = new Set();   /* kartu yang sedang terbuka (bertahan saat daftar digambar ulang) */
function txKey(tx) { return tx.id || `${tx.timestamp}|${tx.kode}`; }
function dayLabelUpper(raw) {   /* 'yyyy-MM-dd' → 'KAMIS, 03 DES' (hari lengkap + bulan singkat, kapital) */
  const m = String(raw||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '—';
  const mo = Number(m[2]), d = Number(m[3]);
  return `${HARI_ID[new Date(Number(m[1]), mo-1, d).getDay()]}, ${pad2(d)} ${BULAN_SHORT_ID[mo]}`.toUpperCase();
}
function shortDay(raw) {   /* 'yyyy-MM-dd' → 'Sen, 05 Okt' */
  const m = String(raw||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '—';
  const mo = Number(m[2]), d = Number(m[3]);
  return `${HARI_SHORT_ID[new Date(Number(m[1]), mo-1, d).getDay()]}, ${pad2(d)} ${BULAN_SHORT_ID[mo]}`;
}
/* Gambar thumbnail baru dimuat saat kartu pertama kali dibuka (hemat data untuk daftar panjang). */
function loadTxImgs(div) { div.querySelectorAll('img[data-src]').forEach(im => { im.src = im.dataset.src; im.removeAttribute('data-src'); }); }

/* Kartu transaksi ringkas + dapat dibuka (chip "v"):
   KEPALA  = nama + jam (+ ikon penanda) | lencana jenis · jumlah · chip panah
   DETAIL  = lencana BARU/SUSULAN/EDIT + tombol Kelola | catatan | foto invoice (ketuk = perbesar) | dicatat/diedit */
function buildTxItem(tx, colorClass, mine, bubble) {
  const isAmbil=tx.jenis==='AMBIL', isKoreksi=tx.jenis==='KOREKSI';
  const pillClass = isKoreksi?'koreksi':isAmbil?'ambil':'datang';
  const qtyClass  = isKoreksi?(tx.qty>0?'plus':tx.qty<0?'minus':'neutral'):isAmbil?'minus':'plus';
  const sign      = isAmbil?'−':isKoreksi?(tx.qty>0?'+':tx.qty<0?'−':''):'+';
  const lab = TX_LABEL[tx.jenis] || [tx.jenis, 'receipt_long'];
  const key = txKey(tx), open = TXOPEN.has(key), photos = txPhotos(tx);
  const hhmm = tx.time ? tx.time.substring(0,5) : '—';

  const extra = (tx.isNew    ? txPill('baru',    'auto_awesome',       'Baru')    : '') +
                (tx.susulan  ? txPill('susulan', 'history_toggle_off', 'Susulan') : '') +
                (tx.editedAt ? txPill('edit',    'edit',               'Edit')    : '');
  const topHtml = extra ? `<div class="tx-d-top"><span class="tx-pills">${extra}</span></div>` : '';
  /* Pengganti tombol Kelola: strip kuning kecil di dasar kartu (hanya bila kartu boleh dikelola) */
  const hintHtml = canManageTx(tx) ? `<div class="tx-d-hint">${ic('touch_app','ms-16')}<span>tekan dan tahan untuk hapus / edit transaksi</span></div>` : '';
  const noteHtml = tx.note ? `<div class="tx-note-box">${ic('chat','ms-20')}<span class="tx-note-text">${esc(tx.note)}</span></div>` : '';
  const photoHtml = photos.length ? '<div class="tx-d-photos"><div class="tx-d-label">Foto Invoice</div><div class="tx-thumbs">' + photos.map((u, i) => {
    const th = driveThumb(u, 240), lbl = 'Perbesar foto invoice' + (photos.length > 1 ? ' ' + (i + 1) : '');
    return `<button type="button" class="tx-thumb" data-url="${esc(u)}" aria-label="${lbl}">${th ? `<img data-src="${esc(th)}" alt="" decoding="async">` : ic('photo_camera','ms-20')}</button>`;
  }).join('') + '</div></div>' : '';
  /* Waktu dicatat & diedit: dua baris terpisah, masing-masing berikon */
  const timesHtml = '<div class="tx-times">' +
    `<div class="tx-trow">${ic('check_circle','ms-18')}<span><b>dicatat :</b> ${esc(formatWaktuFull(tx.timestamp))}</span></div>` +
    (tx.editedAt ? `<div class="tx-trow edit">${ic('edit_note','ms-18')}<span><b>diedit :</b> ${esc(formatWaktuFull(tx.editedAt))}</span></div>` : '') + '</div>';

  const flags = (tx.note ? ic('chat','ms-16') : '') + (photos.length ? ic('photo_camera','ms-16') : '') +
                (tx.susulan ? ic('history_toggle_off','ms-16') : '') + (tx.editedAt ? ic('edit','ms-16') : '');
  /* Mode "Riwayat Saya": nama selalu milik sendiri, jadi yang tampil hari + tanggal. */
  const nameHtml = mine ? esc(dayLabelUpper(tx.date)) : esc(tx.nama||tx.kode);

  const div = document.createElement('div');
  const flashCls = (S.flash && S.flash === `${tx.timestamp}|${tx.kode}`) ? ' tx-flash' : '';
  /* Kartu milik akun yang sedang login (Input & Riwayat Lengkap): centang biru + nama merah (stok berkurang) / hijau (stok bertambah).
   Akun lain dan Riwayat Saya (mine) tetap tampilan normal. */
  const isOwn = !mine && S.user && String(tx.kode||'').toUpperCase() === String(S.user.kode||'').toUpperCase();
  const ownCls = !isOwn ? '' : (isAmbil || (isKoreksi && tx.qty < 0)) ? ' own-red' : (tx.jenis==='DATANG' || (isKoreksi && tx.qty > 0)) ? ' own-green' : '';
  const nameCls = 'tx-nama' + (mine ? ' tx-nama-date' : '') + ownCls;
  const ownCk = isOwn ? '<span class="ms fill tx-own-ck" role="img" aria-label="Transaksi Anda">verified</span>' : '';
  div.className = `tx-item ${colorClass} t-${pillClass}${open ? ' open' : ''}${flashCls}`;
  div.dataset.key = key;   /* untuk menemukan kartu saat edit/hapus diproses */
  if (flashCls && S.flashAt) div.style.animationDelay = '-' + Math.max(0, Date.now() - S.flashAt) + 'ms';   /* digambar ulang di tengah sorotan: lanjutkan, jangan ulang dari awal */
  div.innerHTML = `
    <div class="tx-head" role="button" tabindex="0" aria-expanded="${open}">
      <div class="tx-who"><span class="${nameCls}">${nameHtml}${ownCk}</span><span class="tx-meta"><span class="tx-time">${esc(hhmm)}</span>${flags ? `<span class="tx-flags" aria-hidden="true">${flags}</span>` : ''}</span></div>
      <div class="tx-right">${txPill(pillClass, lab[1], esc(lab[0]))}<span class="tx-qty ${qtyClass}">${sign}${Math.abs(tx.qty)}</span><span class="tx-chev" aria-hidden="true">${ic('expand_more')}</span></div>
    </div>
    <div class="tx-detail"><div class="tx-detail-in"><div class="tx-dbody">${topHtml}${noteHtml}${photoHtml}${timesHtml}</div>${hintHtml}</div></div>`;

  const head = div.querySelector('.tx-head');
  const toggle = () => {
    if (div._lp && Date.now() - div._lp < 900) return;   /* tekan-tahan baru saja membuka menu kelola */
    const on = div.classList.toggle('open');
    head.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) { TXOPEN.add(key); loadTxImgs(div); } else TXOPEN.delete(key);
    setActivity();
  };
  head.addEventListener('click', toggle);
  head.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  if (open) loadTxImgs(div);
  div.querySelectorAll('.tx-thumb img').forEach(img => img.addEventListener('error', () => { img.parentNode.innerHTML = ic('photo_camera','ms-20'); }, { once: true }));   /* thumbnail gagal dimuat (mis. berkas tidak dibagikan) → ikon */
  div.querySelectorAll('.tx-thumb').forEach(b => b.addEventListener('click', () => { if (div._lp && Date.now() - div._lp < 900) return; setActivity(); openLightbox(b.dataset.url); }));
  setupLongPress(div, tx);   /* tekan-tahan di mana saja pada kartu = menu Kelola Transaksi */
  if (bubble) {   /* kartu yang baru disimpan: bubble komik di atasnya */
    const wrap = document.createElement('div');
    wrap.className = 'tx-hlwrap';
    wrap.appendChild(buildBubble());
    wrap.appendChild(div);
    return wrap;
  }
  return div;
}

/* Bubble komik di atas kartu yang baru disimpan: muncul bersama sorotan, hilang sendiri setelah 10 detik atau lewat tombol X. */
const BUBBLE_TEXT = 'Ketuk kartu untuk detail, edit & hapus data lama di Riwayat Lengkap';
const BUBBLE_MS = 10000;   /* bubble & sorotan kuning sama-sama 10 detik */
function buildBubble() {
  const b = document.createElement('div');
  b.className = 'tx-bubble';
  b.setAttribute('role', 'status');
  b.style.animationDelay = '-' + Math.max(0, Date.now() - (S.bubbleAt || Date.now())) + 'ms';   /* sisa umur bila digambar ulang */
  const t = document.createElement('span'); t.className = 'tx-bubble-text'; t.textContent = BUBBLE_TEXT;
  const x = document.createElement('button'); x.type = 'button'; x.className = 'tx-bubble-x'; x.setAttribute('aria-label', 'Tutup petunjuk');
  x.innerHTML = ic('close', 'ms-18');
  x.addEventListener('click', ev => { ev.stopPropagation(); dismissBubble(); });
  b.appendChild(t); b.appendChild(x);
  return b;
}
function startBubble(key) {
  if (!key) return;
  S.bubbleKey = key; S.bubbleAt = Date.now();
  setTimeout(() => {   /* animasi CSS sudah memudar di akhir durasi; cukup bersihkan */
    if (S.bubbleKey !== key) return;
    S.bubbleKey = ''; document.querySelectorAll('.tx-bubble').forEach(b => b.remove());
  }, BUBBLE_MS);
}
function dismissBubble() {   /* tombol X */
  S.bubbleKey = '';
  document.querySelectorAll('.tx-bubble').forEach(b => { b.classList.add('closing'); setTimeout(() => b.remove(), 230); });
}

/* Daftar bertanggal: header per hari + warna bergantian per hari. Dipakai kartu Riwayat & Riwayat Lengkap. */
function renderTxList(container, items, mine) {
  container.innerHTML = '';
  const dayColors = ['tx-day-a','tx-day-b','tx-day-c','tx-day-d'];
  let lastDate = null, dayColorIdx = -1;
  items.forEach(tx => {
    const txDate = String(tx.date||'').substring(0,10);
    if (txDate !== lastDate) {
      lastDate = txDate;
      dayColorIdx = (dayColorIdx + 1) % dayColors.length;
      if (mine) { /* tiap kartu sudah memuat tanggal sendiri → tanpa header */ }
      else {
      const hdr = document.createElement('div');
      hdr.className = 'tx-date-hdr';
      hdr.innerHTML = ic('calendar_today','ms-20') + '<span>' + esc(formatTanggalID(txDate)) + '</span>';
      container.appendChild(hdr);
      }
    }
    container.appendChild(buildTxItem(tx, dayColors[dayColorIdx], mine));
  });
}

/* Kartu dashboard: transaksi HARI INI (berlencana BARU) dan KEMARIN, menurut tanggal kejadian (waktu perangkat).
   Yang lebih lama ada di Riwayat Lengkap. Server mengirim RECENT_SERVER_LIMIT transaksi terbaru. */
const RECENT_SERVER_LIMIT = 30;   /* sama dengan TX_RECENT_LIMIT di Code.gs */
function renderRecent() {
  const now = nowS();
  const today = toISODate(now), yest = toISODate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const all = S.recent || [];
  const groups = [
    { title: 'Transaksi Hari Ini', empty: 'Belum ada transaksi hari ini.', isNew: true,  items: all.filter(t => String(t.date).substring(0,10) === today) },
    { title: 'Transaksi Kemarin',  empty: 'Tidak ada transaksi kemarin.',  isNew: false, items: all.filter(t => String(t.date).substring(0,10) === yest) },
  ];
  E.txList.innerHTML = '';
  groups.forEach(g => {
    const sec = document.createElement('div');
    sec.className = 'tx-group';
    sec.innerHTML = `<div class="tx-group-hdr"><span class="tx-group-title">${g.title}</span><span class="tx-group-count">${g.items.length}</span></div>`;
    if (!g.items.length) {
      sec.insertAdjacentHTML('beforeend', `<div class="tx-group-empty">${g.empty}</div>`);
    } else {
      g.items.forEach(tx => sec.appendChild(buildTxItem(g.isNew ? Object.assign({}, tx, { isNew: true }) : tx, 'tx-day-a', undefined, !!S.bubbleKey && S.bubbleKey === `${tx.timestamp}|${tx.kode}`)));
    }
    E.txList.appendChild(sec);
  });
  const oldest = all.length ? String(all[all.length - 1].date).substring(0,10) : '';
  if (all.length >= RECENT_SERVER_LIMIT && oldest >= yest) {
    E.txList.insertAdjacentHTML('beforeend', '<div class="tx-group-empty">Daftar dibatasi ' + RECENT_SERVER_LIMIT + ' transaksi terbaru — lihat selengkapnya di Riwayat Lengkap.</div>');
  }
}

/* ── LONG PRESS ──────────────── */
function setupLongPress(el, tx) {
  let timer=null, startX=0, startY=0;
  function onStart(x,y) {
    startX=x; startY=y;
    el.classList.add('pressing');
    timer = setTimeout(() => { timer=null; el.classList.remove('pressing'); el._lp = Date.now(); buzz(30); handleLongPress(tx); }, LONG_PRESS_MS);
  }
  function onCancel() { if(timer){clearTimeout(timer);timer=null;} el.classList.remove('pressing'); }
  el.addEventListener('touchstart', e=>{const t=e.touches[0];onStart(t.clientX,t.clientY);},{passive:true});
  el.addEventListener('touchmove',  e=>{const t=e.touches[0];if(Math.abs(t.clientX-startX)>10||Math.abs(t.clientY-startY)>10)onCancel();},{passive:true});
  el.addEventListener('touchend',    onCancel);
  el.addEventListener('touchcancel', onCancel);
  el.addEventListener('mousedown', e=>onStart(e.clientX,e.clientY));
  el.addEventListener('mouseup',   onCancel);
  el.addEventListener('mouseleave',onCancel);
  el.addEventListener('contextmenu',e=>e.preventDefault());
}
/* Boleh dikelola (edit/hapus)? Aturan sama dengan handleLongPress & server: demo tidak, KOREKSI tidak,
   petugas hanya miliknya, admin semua. Dipakai untuk menampilkan tombol ⋯. */
function canManageTx(tx) {
  if (!S.user || S.user.role === 'demo' || tx.jenis === 'KOREKSI') return false;
  return S.user.role === 'admin' || S.user.kode === tx.kode;
}
function handleLongPress(tx) {
  if (!S.user) return;
  const role = S.user.role;
  if (role==='demo') { toast('Mode demo — tidak dapat menghapus.','err'); return; }
  if (tx.jenis==='KOREKSI') { toast('Transaksi KOREKSI tidak dapat dihapus.','err'); return; }
  if (role==='petugas' && S.user.kode!==tx.kode) { toast('Hanya bisa menghapus transaksi sendiri.','err'); return; }
  openDeleteModal(tx);
}

/* ── DELETE MODAL ────────────── */
function openDeleteModal(tx) {
  S.pendingDelete = tx;
  const isAmbil = tx.jenis==='AMBIL';
  const delta = isAmbil?tx.qty:-tx.qty;
  E.deleteNama.textContent = tx.nama||tx.kode;
  E.deleteMeta.innerHTML = `<span class="tx-pill ${isAmbil?'ambil':'datang'}" style="font-size:10px;">${esc(tx.jenis)}</span> ${esc(tx.time?tx.time.substring(0,5):'—')} &nbsp;·&nbsp; ${Math.abs(tx.qty)} galon`;
  E.deleteStockPreview.textContent = `Jika dihapus, stok: ${S.stock} → ${S.stock+delta}`;
  E.confirmDeleteBtn.disabled=false; E.confirmDeleteBtn.innerHTML=ic('delete','ms-20')+'Hapus Transaksi';
  E.deleteModal.classList.remove('hidden');
}
function closeDeleteModal() { E.deleteModal.classList.add('hidden'); S.pendingDelete=null; }
/* Kartu yang sedang dikelola: denyut kuning + overlay status di dalam kartu (semua salinan kartu, mis. di Input dan Riwayat). */
function txCards(tx) { const k = txKey(tx); return Array.from(document.querySelectorAll('.tx-item')).filter(el => el.dataset.key === k); }
function setCardBusy(tx, kind) {   /* kind: 'edit' | 'delete' */
  const cards = txCards(tx), del = kind === 'delete';
  cards.forEach(el => {
    el.classList.add('tx-busy');
    Array.from(el.children).filter(c => c.classList.contains('tx-overlay')).forEach(c => c.remove());
    const ov = document.createElement('div');
    ov.className = 'tx-overlay ' + kind; ov.setAttribute('role', 'status');
    ov.innerHTML = ic(del ? 'delete' : 'edit', 'ms-28') + `<span class="tx-ov-text">${del ? 'Sedang menghapus transaksi...' : 'Sedang mengedit transaksi...'}</span>`;
    el.appendChild(ov);
  });
  const root = isHistoryOpen() ? E.historyList : E.txList;
  const vis = cards.find(el => root.contains(el)) || cards[0];
  if (vis) vis.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function clearCardBusy(tx) {
  txCards(tx).forEach(el => {
    el.classList.remove('tx-busy');
    Array.from(el.children).filter(c => c.classList.contains('tx-overlay')).forEach(c => c.remove());
  });
}
function leaveCards(tx, done) {   /* kartu menyusut keluar, lalu daftar digambar ulang */
  const cards = txCards(tx);
  if (!cards.length) { done(); return; }
  cards.forEach(el => { el.style.setProperty('--h', el.offsetHeight + 'px'); el.classList.remove('tx-busy'); el.classList.add('tx-leaving'); });
  setTimeout(done, 420);
}

function doDeleteTransaction() {
  if (!S.pendingDelete) return;
  const tx = S.pendingDelete;
  closeDeleteModal();            /* modal langsung tertutup */
  setCardBusy(tx, 'delete');     /* kartu berdenyut kuning + "Sedang menghapus transaksi..." */
  google.script.run
    .withSuccessHandler(res => {
      if (res && res.message==='SESSION_EXPIRED') { clearCardBusy(tx); onSessionExpired(); return; }
      if (!res||!res.ok) { clearCardBusy(tx); toast((res&&res.message)||'Gagal menghapus.','err'); return; }
      leaveCards(tx, () => {
        applyData(res); toast(res.message||'Transaksi dihapus.','ok'); setActivity();
        if (isHistoryOpen()) fetchFullHistory(true);
      });
    })
    .withFailureHandler(err => { clearCardBusy(tx); toast((err&&err.message)||'Gagal menghapus.','err'); })
    .deleteTransaction(S.token, tx.timestamp, tx.kode, tx.id || '');
}

/* ── EDIT MODAL ──────────────── */
function openEditModal(tx) {
  S.pendingEdit = tx;
  const isAmbil = tx.jenis==='AMBIL';
  const now = nowS();
  const minAllowed = toISODate(new Date(now.getTime() - MAX_BACKDATE_DAYS*86400000));
  E.editNama.textContent = tx.nama||tx.kode;
  E.editMeta.innerHTML = `<span class="tx-pill ${isAmbil?'ambil':'datang'}" style="font-size:10px;">${esc(tx.jenis)}</span> ${isAmbil?'Ambil galon':'Galon datang'} &nbsp;·&nbsp; jenis tidak bisa diubah`;
  E.editQtyInput.value  = tx.qty;
  E.editNoteInput.value = tx.note || '';
  E.editDateInput.min   = tx.date < minAllowed ? tx.date : minAllowed;  /* tanggal asli tetap valid */
  E.editDateInput.max   = toISODate(now);
  E.editDateInput.value = tx.date;
  E.editTimeInput.value = String(tx.time||'').substring(0,5);
  E.saveEditBtn.disabled = false; E.saveEditBtn.textContent = 'Simpan Perubahan';
  updateEditPreview();
  E.editModal.classList.remove('hidden');
}
function closeEditModal() { E.editModal.classList.add('hidden'); S.pendingEdit = null; }
function readEditQty() {
  const v = parseInt(E.editQtyInput.value, 10);
  return (Number.isInteger(v) && v >= 1) ? Math.min(999, v) : 0;
}
function updateEditPreview() {
  const tx = S.pendingEdit; if (!tx) return;
  const q = readEditQty();
  if (!q) { E.editStockPreview.textContent = 'Jumlah minimal 1'; return; }
  const delta = (tx.jenis==='AMBIL' ? -1 : 1) * (q - tx.qty);
  E.editStockPreview.textContent = delta === 0
    ? `Stok tetap: ${S.stock}`
    : `Stok akan berubah: ${S.stock} → ${S.stock+delta}`;
}
function stepEditQty(d) {
  const q = readEditQty() || 1, n = Math.max(1, Math.min(999, q + d));
  E.editQtyInput.value = n; if (n !== q) fx(d > 0 ? 'plus' : 'minus');
  updateEditPreview(); setActivity();
}
function checkWhenRange(date, time) {
  const now = nowS();
  if (date > toISODate(now)) return 'Tanggal tidak boleh di masa depan.';
  if (date < toISODate(new Date(now.getTime() - MAX_BACKDATE_DAYS*86400000))) return `Maksimal mundur ${MAX_BACKDATE_DAYS} hari.`;
  if (date === toISODate(now) && time > toHHMM(now)) return 'Jam tidak boleh di masa depan.';
  return '';
}
function doEditTransaction() {
  const tx = S.pendingEdit; if (!tx) return;
  if (isDemo()) { toast('Mode demo — tidak dapat mengedit.','err'); return; }
  const qty = readEditQty();
  if (!qty) { toast('Jumlah harus lebih dari 0.','err'); return; }
  const note = E.editNoteInput.value.trim();
  const date = E.editDateInput.value, time = E.editTimeInput.value;
  if (!date || !time) { toast('Tanggal dan jam harus diisi.','err'); return; }

  /* Tanggal/jam yang tidak diubah tidak dicek batas mundur (agar qty transaksi lama tetap bisa diedit). */
  const whenChanged = date !== tx.date || time !== String(tx.time||'').substring(0,5);
  if (whenChanged) { const err = checkWhenRange(date, time); if (err) { toast(err,'err'); return; } }
  if (qty === tx.qty && note === (tx.note||'') && !whenChanged) { toast('Tidak ada perubahan.'); return; }

  closeEditModal();              /* modal langsung tertutup */
  setCardBusy(tx, 'edit');       /* kartu berdenyut kuning + "Sedang mengedit transaksi..." */
  const reopen = () => {         /* gagal: buka lagi dengan isian yang sama agar tidak perlu mengetik ulang */
    openEditModal(tx);
    E.editQtyInput.value = qty; E.editNoteInput.value = note; E.editDateInput.value = date; E.editTimeInput.value = time;
    updateEditPreview();
  };
  google.script.run
    .withSuccessHandler(res => {
      clearCardBusy(tx);
      if (!res || !res.ok) {
        if (res && res.message==='SESSION_EXPIRED') { onSessionExpired(); return; }
        toast((res&&res.message)||'Gagal menyimpan.','err'); reopen(); return;
      }
      flashTx(`${tx.timestamp}|${tx.kode}`); applyData(res); clearFlashLater(); toast(res.message||'Transaksi diperbarui.','ok'); setActivity();
      if (isHistoryOpen()) fetchFullHistory(true);
    })
    .withFailureHandler(err => { clearCardBusy(tx); toast((err&&err.message)||'Gagal menyimpan.','err'); reopen(); })
    .editTransaction({ token:S.token, id:tx.id || '', timestamp:tx.timestamp, kode:tx.kode, qty, note, txDate:date, txTime:time });
}

/* ███ 3. LAPORAN BULANAN: tabel, ekspor CSV/PDF ███ */
/* ── MONTHLY TABLE ═══════════════════════════════════════════════ */

const MT_YEAR_MIN = 2025, MT_YEAR_MAX = 2028;   /* pilihan tahun di dropdown */

function buildMonthlySelects() {
  if (E.mtMonthSel.options.length) return;   /* cukup sekali */
  for (let m = 1; m <= 12; m++) E.mtMonthSel.add(new Option(BULAN_ID[m], m));
  for (let y = MT_YEAR_MIN; y <= MT_YEAR_MAX; y++) E.mtYearSel.add(new Option(y, y));
}

function openMonthlyTable(view) {
  const now = nowS();
  MT.year  = Math.min(MT_YEAR_MAX, Math.max(MT_YEAR_MIN, now.getFullYear()));
  MT.month = now.getMonth() + 1;
  MT.stats = null; MT.tab = view === 'stats' ? 'stats' : 'table';
  buildMonthlySelects();
  E.mtMonthSel.value = String(MT.month);
  E.mtYearSel.value  = String(MT.year);
  E.monthlyModal.classList.remove('hidden');
  setNav(MT.tab === 'stats' ? 'statistik' : 'tabel');
  updatePickerTexts();
  showPickerScreen();
}
function closeMonthlyTable() { E.monthlyModal.classList.add('hidden'); navReset('statistik'); navReset('tabel'); }

/* Teks kartu pemilih bulan mengikuti tampilan yang dipilih lewat navbar. */
function updatePickerTexts() {
  const st = MT.tab === 'stats';
  E.mtPickerHeading.textContent = st ? 'Statistik Bulanan' : 'Tabel Bulanan';
  E.mtRenderLabel.textContent   = st ? 'Tampilkan Statistik' : 'Tampilkan Tabel';
  E.mtRenderIc.textContent      = st ? 'insights' : 'table_view';
}

function showPickerScreen() {
  E.monthlyModal.classList.add('mt-picking');      /* kartu kecil di tengah */
  E.mtPickerScreen.classList.remove('hidden');
  E.mtReportScreen.classList.add('hidden');
}
function showReportScreen() {
  E.monthlyModal.classList.remove('mt-picking');   /* kembali ke lembar penuh */
  E.mtPickerScreen.classList.add('hidden');
  E.mtReportScreen.classList.remove('hidden');
}

/* Panah ‹ › di header laporan: dibatasi Jan MT_YEAR_MIN … Des MT_YEAR_MAX. */
function updateMtNavBounds(prevBtn, nextBtn) {
  prevBtn.disabled = (MT.year === MT_YEAR_MIN && MT.month === 1);
  nextBtn.disabled = (MT.year === MT_YEAR_MAX && MT.month === 12);
}
function stepReportMonth(delta) {
  let m = MT.month + delta, y = MT.year;
  if (m < 1) { m = 12; y--; } else if (m > 12) { m = 1; y++; }
  if (y < MT_YEAR_MIN || y > MT_YEAR_MAX) return;
  MT.year = y; MT.month = m;
  loadMonthView();
}
function renderFromPicker() {
  MT.month = parseInt(E.mtMonthSel.value, 10);
  MT.year  = parseInt(E.mtYearSel.value, 10);
  loadMonthView();
}

/* Layar laporan: judul bulan + batas panah. Dipakai alur Tabel dan Statistik. */
function prepareReport() {
  showReportScreen();
  E.mtTitle.textContent = `${BULAN_ID[MT.month]} ${MT.year}`;
  updateMtNavBounds(E.mtPrevBtn, E.mtNextBtn);
}
function loadMonthView() { loadReport(); }

/* Label tabel (sesuai desain lembar Excel); ubah di sini bila perlu. */
const TBL_TITLE = 'GALON VIT', TBL_GRP_STAFF = 'PETUGAS VIT', TBL_GRP_ALL = 'UMUM';

/* Tabel bulanan bergaya lembar Excel: HARI · TGL · <petugas> · JAM · (+) · (−) · SISA · (±).
   Kolom petugas = jumlah ambil per orang; (−) = total ambil hari itu (merah tebal); JAM dan (+) berfill hijau bila ada galon datang.
   Sabtu/Minggu berlatar merah muda. Dapat digeser ke samping; kolom TGL tetap menempel di kiri. */
function renderMonthlyTable(data) {

  const { rows, totals, users, openingStock, monthName, year, koreksiList } = data;

  E.mtPrintTitle.textContent = `Tabel Galon — ${monthName} ${year}`;

  /* Info bar */
  const koreksiInfoHtml = totals.koreksi !== 0
    ? `<span>Koreksi: <span class="${totals.koreksi>0?'hi':'lo'}">${totals.koreksi>0?'+':''}${totals.koreksi}</span></span>`
    : '';
  E.mtInfo.innerHTML =
    `<span>Sisa Awal: <span class="bl">${openingStock}</span></span>` +
    `<span>Masuk: <span class="hi">${totals.masuk}</span></span>` +
    `<span>Keluar: <span class="lo">${totals.keluar}</span></span>` +
    koreksiInfoHtml +
    `<span>Sisa Akhir: <span class="bl">${totals.sisakAkhir}</span></span>`;
  E.mtInfo.classList.remove('hidden');

  if (!rows.length) {   /* bulan berjalan tanggal 1 / bulan depan: belum ada hari yang tercakup snapshot */
    E.mtWrap.innerHTML = '<div class="st-empty">Belum ada data untuk bulan ini (data sampai akhir kemarin).</div>';
    E.mtWrap.classList.remove('hidden'); renderKoreksiNotes([]);
    return;
  }

  const U = users.length, segL = 2 + Math.ceil(U / 2), segM = Math.floor(U / 2) + 2;   /* lebar pita judul: kiri · tengah · kanan (3 kolom terakhir) */
  let h = '<table class="mt-xl">';

  /* Kepala: pita judul + dua baris judul kolom */
  h += '<thead>';
  h += `<tr class="x-r1"><th class="x-t x-bl" colspan="${segL}">${esc(TBL_TITLE)}</th><th class="x-t" colspan="${segM}">${esc(String(monthName).toUpperCase())}</th><th class="x-t x-br" colspan="3">${esc(year)}</th></tr>`;
  h += '<tr class="x-r2"><th class="x-h x-bl x-hari" rowspan="2">HARI</th><th class="x-h x-tgl" rowspan="2">TGL</th>';
  users.forEach(u => { h += `<th class="x-h" rowspan="2">${esc(u)}</th>`; });
  h += `<th class="x-h" colspan="2">${esc(TBL_GRP_STAFF)}</th><th class="x-h" colspan="2">${esc(TBL_GRP_ALL)}</th><th class="x-h x-br" rowspan="2">( ± )</th></tr>`;
  h += '<tr class="x-r3"><th class="x-h">JAM</th><th class="x-h">( + )</th><th class="x-h">( − )</th><th class="x-h">SISA</th></tr>';
  h += '</thead><tbody>';

  /* Sisa awal bulan */
  h += '<tr class="x-open"><td class="x-bl x-hari"></td><td class="x-tgl">Sisa Awal</td>';
  users.forEach(() => { h += '<td></td>'; });
  h += `<td></td><td></td><td></td><td class="x-sisa">${openingStock}</td><td class="x-br"></td></tr>`;

  /* Baris per hari (nol dibiarkan kosong seperti lembar Excel) */
  rows.forEach(row => {
    h += `<tr${row.isWeekend ? ' class="x-we"' : ''}>`;
    h += `<td class="x-bl x-hari">${esc(row.hari)}</td><td class="x-tgl">${esc(row.tgl)}</td>`;
    users.forEach(u => { const v = row.users[u] || 0; h += v > 0 ? `<td class="x-u">${v}</td>` : '<td></td>'; });
    if (row.masuk > 0) h += `<td class="x-dat">${(row.jam || []).map(esc).join('<br>')}</td><td class="x-dat">${row.masuk}</td>`;
    else               h += '<td></td><td></td>';
    h += row.keluar > 0 ? `<td class="x-k">${row.keluar}</td>` : '<td></td>';
    h += `<td class="x-sisa">${row.sisa}</td>`;
    h += row.koreksi > 0 ? `<td class="x-br x-kp">+${row.koreksi}</td>`
       : row.koreksi < 0 ? `<td class="x-br x-km">${row.koreksi}</td>` : '<td class="x-br"></td>';
    h += '</tr>';
  });
  h += '</tbody>';

  /* Total */
  h += '<tfoot><tr><td class="x-bl x-tot" colspan="2">TOTAL</td>';
  users.forEach(u => { h += `<td>${totals.users[u] || 0}</td>`; });
  h += `<td></td><td>${totals.masuk}</td><td class="x-k">${totals.keluar}</td><td class="x-sisa">${totals.sisakAkhir}</td>`;
  h += totals.koreksi > 0 ? `<td class="x-br x-kp">+${totals.koreksi}</td>` : totals.koreksi < 0 ? `<td class="x-br x-km">${totals.koreksi}</td>` : '<td class="x-br"></td>';
  h += '</tr></tfoot></table>';

  E.mtWrap.innerHTML = h;
  E.mtWrap.classList.remove('hidden');
  setMtZoom(MT.zoom);   /* terapkan ukuran tabel yang dipilih */

  /* Scroll ke atas */
  E.mtWrap.scrollTop = 0;
  E.mtWrap.scrollLeft = 0;

  /* Catatan Koreksi Stok (stock opname) — terbaru di atas */
  renderKoreksiNotes(koreksiList || []);
}

/* ── UKURAN TABEL: perkecil / perbesar / pas layar (tombol, cubit dua jari, Ctrl+roda). Memakai CSS zoom, jadi kepala,
   kolom TGL, dan baris TOTAL yang menempel tetap sejajar. Pilihan ukuran diingat di perangkat. ── */
function mtTableEl() { return E.mtWrap.querySelector('.mt-xl'); }
function setMtZoom(z) {
  z = Math.max(MT_ZMIN, Math.min(MT_ZMAX, Math.round(z * 100) / 100));
  MT.zoom = z;
  const t = mtTableEl(); if (t) t.style.zoom = z;
  E.mtZoomVal.textContent = Math.round(z * 100) + '%';
  E.mtZoomOut.disabled = z <= MT_ZMIN; E.mtZoomIn.disabled = z >= MT_ZMAX;
  try { localStorage.setItem(MT_ZKEY, String(z)); } catch (_) {}
}
function setMtZoomKeep(z) {   /* ubah ukuran dengan menjaga bagian tengah tampilan tetap di tempat */
  const w = E.mtWrap;
  if (!w.scrollWidth || !w.scrollHeight) { setMtZoom(z); return; }
  const cx = (w.scrollLeft + w.clientWidth / 2) / w.scrollWidth, cy = (w.scrollTop + w.clientHeight / 2) / w.scrollHeight;
  setMtZoom(z);
  w.scrollLeft = cx * w.scrollWidth - w.clientWidth / 2;
  w.scrollTop  = cy * w.scrollHeight - w.clientHeight / 2;
}
function mtStepZoom(f) { setActivity(); setMtZoomKeep(MT.zoom * f); }
function mtFitZoom() {   /* seluruh lebar tabel muat di layar tanpa geser samping */
  setActivity();
  const t = mtTableEl(); if (!t) return;
  const prevZoom = t.style.zoom, prevMin = t.style.minWidth;
  t.style.zoom = 1; t.style.minWidth = '0';
  const natural = t.offsetWidth, avail = E.mtWrap.clientWidth;
  t.style.minWidth = prevMin; t.style.zoom = prevZoom;
  if (!natural || !avail) return;
  setMtZoom(Math.min(1, Math.floor(avail / natural * 100) / 100));
  E.mtWrap.scrollLeft = 0;
}
function bindTableZoom() {
  E.mtZoomOut.addEventListener('click', () => mtStepZoom(1 / 1.15));
  E.mtZoomIn.addEventListener('click',  () => mtStepZoom(1.15));
  E.mtZoomVal.addEventListener('click', () => { setActivity(); setMtZoomKeep(1); });
  E.mtZoomFit.addEventListener('click', mtFitZoom);
  const dist = ev => Math.hypot(ev.touches[0].clientX - ev.touches[1].clientX, ev.touches[0].clientY - ev.touches[1].clientY);
  let pz = null;
  E.mtWrap.addEventListener('touchstart', ev => { if (ev.touches.length === 2) pz = { d: dist(ev), z: MT.zoom }; }, { passive: true });
  E.mtWrap.addEventListener('touchmove',  ev => { if (pz && ev.touches.length === 2 && pz.d) setMtZoomKeep(pz.z * dist(ev) / pz.d); }, { passive: true });
  E.mtWrap.addEventListener('touchend',   ev => { if (ev.touches.length < 2) pz = null; }, { passive: true });
  E.mtWrap.addEventListener('wheel', ev => { if (!ev.ctrlKey) return; ev.preventDefault(); setMtZoomKeep(MT.zoom * (ev.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
}

function renderKoreksiNotes(koreksiList) {
  if (!koreksiList.length) {
    E.mtKoreksiNotes.classList.add('hidden');
    E.mtKoreksiNotes.innerHTML = '';
    return;
  }
  let h = `<div class="mt-koreksi-notes-title">${ic('edit_note','ms-18')}Catatan Koreksi Stok (${koreksiList.length})</div>`;
  koreksiList.forEach(k => {
    const isPlus  = k.delta > 0;
    const sign    = isPlus ? '+' : '';
    const dclass  = isPlus ? 'plus' : 'minus';
    h += `
      <div class="mt-koreksi-note-item">
        <div class="mt-koreksi-note-row1">
          <span class="mt-koreksi-note-meta">${esc(k.tgl)} · ${esc(k.time?k.time.substring(0,5):'—')} · ${esc(k.nama)}</span>
          <span class="mt-koreksi-note-delta ${dclass}">${sign}${k.delta}</span>
        </div>
        <div class="mt-koreksi-note-text">${esc(k.note || '—')}</div>
      </div>`;
  });
  E.mtKoreksiNotes.innerHTML = h;
  E.mtKoreksiNotes.classList.remove('hidden');
}

/* ═══ STATISTIK BULANAN (tab "Statistik") — dihitung di klien dari data tabel bulan yang sama ═══ */
const monthMatches = d => !!d && d.year === MT.year && d.month === MT.month;

/* Snapshot (kolom ringkas) → bentuk data tabel + statistik. Baris: [keluar, masuk, koreksi, sisa, ...jumlah per petugas urut data.users]. */
function snapshotToData(res) {
  const d = res.data, yy = String(d.year).slice(-2), users = d.users;
  if (!Array.isArray(users)) { const e = new Error('Server belum diperbarui'); e.outdated = true; throw e; }   /* backend lama: tanpa kolom per petugas */
  const tglOf = (dateStr) => { const p = dateStr.split('-'); return `${p[2]}-${BULAN_SHORT_ID[Number(p[1])]}-${yy}`; };
  return {
    year: d.year, month: d.month, monthName: BULAN_ID[d.month], days: d.days, el: d.el, openingStock: d.openingStock, users,
    totals: d.totals, koreksiCount: d.koreksiCount, koreksiTruncated: !!d.koreksiTruncated,
    rows: d.rows.map((a, i) => {
      const day = i + 1, dow = new Date(d.year, d.month - 1, day).getDay(), u = {};
      users.forEach((k, j) => { u[k] = a[4 + j] || 0; });
      return { hari: HARI_SHORT_ID[dow], tgl: `${pad2(day)}-${BULAN_SHORT_ID[d.month]}-${yy}`, date: `${d.year}-${pad2(d.month)}-${pad2(day)}`,
               isWeekend: dow === 0 || dow === 6, users: u, keluar: a[0], masuk: a[1], koreksi: a[2], sisa: a[3], jam: (d.jam && d.jam[i]) ? String(d.jam[i]).split(',') : [] };
    }),
    koreksiList: (d.koreksi || []).map(k => ({ date: k[0], tgl: tglOf(k[0]), time: k[1], nama: k[2], delta: k[3], note: k[4] })),
  };
}
function setStatsFromResponse(res) {
  const hist = {};
  (res.history || []).forEach(h => { hist[`${h.y}-${h.m}`] = { keluar: h.keluar, masuk: h.masuk, days: h.days }; });
  MT.stats = { data: snapshotToData(res), meta: res.meta || {}, hist };
}

const OUTDATED_MSG = 'Server belum diperbarui (format data lama), sehingga kolom petugas dan catatan koreksi tidak tersedia. Salin Code.gs dan Logic.gs terbaru ke Apps Script, buat versi baru pada deployment, lalu buka laporan lagi.';
function reportError(e, fallback) { return (e && e.outdated) ? OUTDATED_MSG : fallback; }

/* Tabel dan Statistik memakai SATU sumber: snapshot harian (data s.d. akhir kemarin, diperbarui otomatis tiap tengah malam). */
function loadReport() {
  const seq = ++MT.seq;
  MT.stats = null; MT.error = ''; MT.loading = true; prepareReport();
  E.mtWrap.innerHTML = ''; E.mtStats.innerHTML = '';   /* buang pesan galat / isi bulan sebelumnya */
  applyView();
  google.script.run
    .withSuccessHandler(res => {
      if (seq !== MT.seq) return;   /* jawaban basi */
      MT.loading = false;
      if (!res || !res.ok) {
        if (res && res.message === 'SESSION_EXPIRED') { onSessionExpired(() => loadReport()); return; }
        MT.error = (res && res.message) || 'Gagal memuat laporan.'; applyView(); toast(MT.error, 'err'); return;
      }
      try { setStatsFromResponse(res); } catch (e) { MT.error = reportError(e, 'Respons laporan tidak valid.'); applyView(); toast(e.outdated ? 'Server belum diperbarui.' : MT.error, 'err'); return; }
      applyView();
    })
    .withFailureHandler(err => { if (seq !== MT.seq) return; MT.loading = false; MT.error = (err && err.message) || 'Gagal memuat laporan.'; applyView(); toast(MT.error, 'err'); })
    .getStatsSnapshot(S.token, MT.year, MT.month);
}

/* Tampilkan Tabel atau Statistik dari data yang sudah dimuat (tanpa panggilan baru bila bulannya sama). */
function applyView() {
  const table = MT.tab !== 'stats', has = !!MT.stats && monthMatches(MT.stats.data) && !MT.loading;
  if (MT.error && !MT.stats && !MT.loading) {   /* gagal / server lama: tampilkan alasannya di area laporan, bukan layar kosong */
    E.mtLoading.classList.add('hidden'); E.mtMeta.classList.add('hidden'); E.mtInfo.classList.add('hidden'); E.mtZoom.classList.add('hidden'); E.mtKoreksiNotes.classList.add('hidden');
    const box = table ? E.mtWrap : E.mtStats, other = table ? E.mtStats : E.mtWrap;
    other.classList.add('hidden'); box.classList.remove('hidden');
    box.innerHTML = `<div class="st-empty err" role="alert">${esc(MT.error)}</div>`;
    return;
  }
  E.mtLoading.classList.toggle('hidden', !MT.loading);
  E.mtMeta.classList.toggle('hidden', !has);
  E.mtWrap.classList.toggle('hidden', !(has && table));
  E.mtInfo.classList.toggle('hidden', !(has && table));
  E.mtZoom.classList.toggle('hidden', !(has && table));
  E.mtStats.classList.toggle('hidden', !(has && !table));
  if (!has || !table) E.mtKoreksiNotes.classList.add('hidden');
  if (!has) return;
  E.mtPrintTitle.textContent = `${table ? 'Tabel' : 'Statistik'} Galon — ${MT.stats.data.monthName} ${MT.stats.data.year}`;
  renderMeta();
  if (table) renderMonthlyTable(MT.stats.data); else renderStats();
}
function switchReportView(view) {
  MT.tab = view; setNav(view === 'stats' ? 'statistik' : 'tabel'); updatePickerTexts();
  if (!E.mtReportScreen.classList.contains('hidden')) {   /* laporan sedang tampil: ganti tampilan; bulan lain → muat */
    if (MT.stats && monthMatches(MT.stats.data)) applyView(); else loadReport();
  }
}

/* Label sumber data + (admin) tombol perbarui — sama untuk Tabel dan Statistik. */
function renderMeta() {
  const meta = (MT.stats && MT.stats.meta) || {}, isAdmin = canRefreshStats();
  E.mtMeta.innerHTML = `<div class="st-meta"><span>Data hingga akhir <b>${esc(meta.through ? formatTanggalPendek(meta.through) : '—')}</b> · diperbarui ${esc(formatDicatat(meta.builtAt) || '—')}</span>` +
    (isAdmin ? `<button type="button" class="st-refresh" id="stRefreshBtn">${ic('refresh','ms-18')}Perbarui</button>` : '') + '</div>';
  const rb = E.mtMeta.querySelector('#stRefreshBtn'); if (rb) rb.addEventListener('click', () => doRefreshStats(rb));
}

/* Admin: paksa pembaruan snapshot sekarang (transaksi/koreksi hari ini baru masuk setelah pembaruan). */
function doRefreshStats(btn) {
  if (!canRefreshStats()) return;
  const seq = ++MT.seq;
  btn.disabled = true; btn.innerHTML = loadingBar() + 'Memperbarui…';
  google.script.run
    .withSuccessHandler(res => {
      if (seq !== MT.seq) return;
      if (!res || !res.ok) {
        if (res && res.message === 'SESSION_EXPIRED') { onSessionExpired(); renderMeta(); return; }
        toast((res && res.message) || 'Gagal memperbarui.', 'err'); renderMeta(); return;
      }
      try { setStatsFromResponse(res); } catch (e) { toast(e.outdated ? 'Server belum diperbarui.' : 'Respons laporan tidak valid.', 'err'); renderMeta(); return; }
      applyView(); toast(res.message || 'Data diperbarui.', 'ok'); setActivity();
    })
    .withFailureHandler(err => { if (seq !== MT.seq) return; toast((err && err.message) || 'Gagal memperbarui.', 'err'); renderMeta(); })
    .refreshStatsNow(S.token, MT.year, MT.month);
}

const LV_SOLID = { safe:'#006e2d', low:'#7c5e00', alert:'#b04a00', danger:'#ba1a1a', empty:'#5b5c66', minus:'#4a148c' };
const LV_BAND  = { safe:'#c4f2cd', low:'#fff1a6', alert:'#ffd8b0', danger:'#ffdad6', empty:'#dcdce2', minus:'#dcc6f2' };

function fmtN(x, d) {
  if (!isFinite(x)) return '—';
  return Number.isInteger(x) ? String(x) : x.toLocaleString('id-ID', { maximumFractionDigits: d === undefined ? 1 : d });
}
function niceMax(v) {
  if (v <= 5) return 5;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}
function daysElapsed(year, month, n, now) {
  const cy = now.getFullYear(), cm = now.getMonth() + 1;
  if (year > cy || (year === cy && month > cm)) return 0;
  if (year === cy && month === cm) return Math.min(n, now.getDate());
  return n;
}
/* Fungsi murni: angka statistik satu bulan. `el` = jumlah hari berjalan (bulan berjalan: sampai hari ini; lampau: semua hari). */
function computeMonthStats(data, now) {
  const rows = data.rows || [], n = data.days || rows.length;
  const el = data.el !== undefined ? data.el : daysElapsed(data.year, data.month, n, now), rs = rows.slice(0, el);
  const keluar = data.totals.keluar, masuk = data.totals.masuk;
  let busiest = null, low = null;
  rs.forEach(r => {
    if (r.keluar > 0 && (!busiest || r.keluar > busiest.keluar)) busiest = r;
    if (!low || r.sisa < low.sisa) low = r;
  });
  const last = el ? rs[el - 1].sisa : data.openingStock;
  const ma = rs.map((_, i) => { const w = rs.slice(Math.max(0, i - 6), i + 1); return w.reduce((s, r) => s + r.keluar, 0) / w.length; });
  const wd = [0,0,0,0,0,0,0], wc = [0,0,0,0,0,0,0];
  rs.forEach(r => { const p = r.date.split('-').map(Number); const dow = new Date(p[0], p[1]-1, p[2]).getDay(); wd[dow] += r.keluar; wc[dow]++; });
  const last7 = rs.slice(-7);
  return {
    n, el, keluar, masuk, opening: data.openingStock, last, net: last - data.openingStock,
    avg: el ? keluar / el : 0, busiest, low,
    zeroDays: rs.filter(r => r.keluar === 0).length,
    ma, avg7: last7.length ? last7.reduce((s, r) => s + r.keluar, 0) / last7.length : 0,
    weekday: [1,2,3,4,5,6,0].map(dow => ({ dow, label: HARI_SHORT_ID[dow], avg: wc[dow] ? wd[dow] / wc[dow] : 0, n: wc[dow] })),
    users: Object.keys(data.totals.users || {}).map(k => ({ kode: k, qty: data.totals.users[k] || 0 })).sort((a, b) => b.qty - a.qty),
    koreksi: data.totals.koreksi || 0, koreksiCount: data.koreksiCount !== undefined ? data.koreksiCount : (data.koreksiList || []).length,
  };
}
function prevMonths(y, m, count) {
  const out = [];
  for (let i = 1; i <= count; i++) { let mm = m - i, yy = y; while (mm < 1) { mm += 12; yy--; } if (yy < MT_YEAR_MIN) break; out.push([yy, mm]); }
  return out;
}
const mkey = (y, m) => `${y}-${m}`;

function svgAxis(W, H, ml, mr, mt, mb, maxV, n, stepX, labelEvery) {
  let s = '';
  [0, .5, 1].forEach(f => {
    const y = mt + (H - mt - mb) * (1 - f);
    s += `<line x1="${ml}" x2="${W - mr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="st-grid"/>` +
         `<text x="${ml - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end" class="st-tick">${fmtN(maxV * f)}</text>`;
  });
  for (let i = 0; i < n; i++) if (i === 0 || (i + 1) % labelEvery === 0)
    s += `<text x="${(ml + stepX * i + stepX / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="st-tick">${i + 1}</text>`;
  return s;
}
function chartDaily(data, st) {
  const W = 340, H = 190, ml = 28, mr = 6, mt = 10, mb = 22, n = st.n, pw = W - ml - mr, sx = pw / n, ph = H - mt - mb;
  const maxV = niceMax(Math.max(1, ...data.rows.slice(0, st.el).map(r => Math.max(r.keluar, r.masuk)), ...st.ma));
  const Y = v => mt + ph * (1 - v / maxV);
  let s = svgAxis(W, H, ml, mr, mt, mb, maxV, n, sx, 5);
  data.rows.forEach((r, i) => {
    if (i >= st.el) return;
    const x = ml + sx * i, bw = Math.max(1.6, sx * .38);
    if (r.keluar > 0) s += `<rect class="bar-k" x="${(x + sx * .08).toFixed(1)}" y="${Y(r.keluar).toFixed(1)}" width="${bw.toFixed(1)}" height="${(ph * r.keluar / maxV).toFixed(1)}" rx="1"><title>${r.hari} ${r.tgl}: ambil ${r.keluar}</title></rect>`;
    if (r.masuk > 0)  s += `<rect class="bar-m" x="${(x + sx * .08 + bw + .6).toFixed(1)}" y="${Y(r.masuk).toFixed(1)}" width="${bw.toFixed(1)}" height="${(ph * r.masuk / maxV).toFixed(1)}" rx="1"><title>${r.hari} ${r.tgl}: datang ${r.masuk}</title></rect>`;
  });
  if (st.ma.length > 1) s += `<polyline class="st-ma" fill="none" points="${st.ma.map((v, i) => `${(ml + sx * i + sx / 2).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
  return { svg: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik harian: total ambil ${st.keluar}, total datang ${st.masuk}">${s}</svg>`,
           legend: '<span class="lg k">Ambil</span><span class="lg m">Datang</span><span class="lg ma">Rata-rata 7 hari</span>' };
}
function chartStock(data, st) {
  const W = 340, H = 190, ml = 28, mr = 6, mt = 10, mb = 22, n = st.n, pw = W - ml - mr, sx = pw / n, ph = H - mt - mb;
  const vals = data.rows.slice(0, st.el).map(r => r.sisa).concat([data.openingStock]);
  const hi = niceMax(Math.max(30, ...vals)), lo = Math.min(0, ...vals);
  const Y = v => mt + ph * (1 - (v - lo) / (hi - lo));
  let s = '';
  [['safe', 24, hi], ['low', 16, 24], ['alert', 8, 16], ['danger', 1, 8], ['empty', 0, 1], ['minus', lo, 0]].forEach(b => {
    const top = Math.min(b[2], hi), bot = Math.max(b[1], lo);
    if (top > bot) s += `<rect x="${ml}" y="${Y(top).toFixed(1)}" width="${pw}" height="${(Y(bot) - Y(top)).toFixed(1)}" fill="${LV_BAND[b[0]]}"/>`;
  });
  [lo < 0 ? lo : null, 0, 8, 16, 24, hi].filter((v, i, a) => v !== null && a.indexOf(v) === i && v <= hi).forEach(v =>
    s += `<line x1="${ml}" x2="${W - mr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="st-grid"/><text x="${ml - 4}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" class="st-tick">${fmtN(v)}</text>`);
  for (let i = 0; i < n; i++) if (i === 0 || (i + 1) % 5 === 0) s += `<text x="${(ml + sx * i + sx / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="st-tick">${i + 1}</text>`;
  const pts = data.rows.slice(0, st.el).map((r, i) => [ml + sx * i + sx / 2, Y(r.sisa), r]);
  if (pts.length > 1) s += `<polyline class="st-line" fill="none" points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`;
  pts.forEach(p => s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" fill="${LV_SOLID[stockLevel(p[2].sisa)]}"><title>${p[2].hari} ${p[2].tgl}: sisa ${p[2].sisa}</title></circle>`);
  return { svg: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik sisa stok harian; terendah ${st.low ? st.low.sisa : '-'}, akhir ${st.last}">${s}</svg>`,
           legend: ['safe','low','alert','danger','empty','minus'].map(k => `<span class="lg lv" style="--c:${LV_SOLID[k]}">${STOCK_LEVELS[k].label.charAt(0) + STOCK_LEVELS[k].label.slice(1).toLowerCase()}</span>`).join('') };
}
function chartUsers(st) {
  const tot = st.users.reduce((s, u) => s + u.qty, 0);
  if (!tot) return '<div class="st-empty">Belum ada pengambilan bulan ini.</div>';
  const rowH = 26, W = 340, H = st.users.length * rowH + 4, ml = 46, maxQ = st.users[0].qty;
  let s = '';
  st.users.forEach((u, i) => {
    const y = 2 + i * rowH, w = Math.max(2, (W - ml - 78) * u.qty / maxQ);
    s += `<text x="${ml - 6}" y="${y + 15}" text-anchor="end" class="st-tick b">${esc(u.kode)}</text>` +
         `<rect class="bar-k" x="${ml}" y="${y + 3}" width="${w.toFixed(1)}" height="16" rx="4"><title>${esc(u.kode)}: ${u.qty}</title></rect>` +
         `<text x="${(ml + w + 6).toFixed(1)}" y="${y + 15}" class="st-tick b">${u.qty} · ${Math.round(u.qty * 100 / tot)}%</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pengambilan per petugas">${s}</svg>`;
}
function chartWeekday(st) {
  const W = 340, H = 150, ml = 8, mr = 8, mt = 18, mb = 22, pw = W - ml - mr, sx = pw / 7, ph = H - mt - mb;
  const maxA = Math.max(...st.weekday.map(d => d.avg));
  if (!maxA) return '<div class="st-empty">Belum ada pengambilan bulan ini.</div>';
  let s = '';
  st.weekday.forEach((d, i) => {
    const h = ph * d.avg / maxA, x = ml + sx * i + sx * .18, w = sx * .64, top = d.avg === maxA;
    s += `<rect class="${top ? 'bar-p' : 'bar-pl'}" x="${x.toFixed(1)}" y="${(mt + ph - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4"><title>${d.label}: rata-rata ${fmtN(d.avg)} (${d.n} hari)</title></rect>` +
         `<text x="${(x + w / 2).toFixed(1)}" y="${(mt + ph - h - 4).toFixed(1)}" text-anchor="middle" class="st-tick b">${fmtN(d.avg)}</text>` +
         `<text x="${(x + w / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="st-tick">${d.label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Rata-rata pengambilan per hari dalam seminggu">${s}</svg>`;
}
function trendSeries(st) {
  const cur = { y: MT.year, m: MT.month, keluar: st.keluar, masuk: st.masuk, cur: true };
  const list = prevMonths(MT.year, MT.month, 5).reverse().map(p => { const c = MT.stats && MT.stats.hist[mkey(p[0], p[1])]; return { y: p[0], m: p[1], keluar: c ? c.keluar : null, masuk: c ? c.masuk : null }; });
  return list.concat([cur]);
}
function chartTrend(st) {
  const ser = trendSeries(st), W = 340, H = 170, ml = 8, mr = 8, mt = 16, mb = 22, pw = W - ml - mr, g = pw / ser.length, ph = H - mt - mb;
  const maxV = niceMax(Math.max(1, ...ser.map(x => Math.max(x.keluar || 0, x.masuk || 0))));
  let s = '';
  ser.forEach((x, i) => {
    const gx = ml + g * i + g * .1, bw = g * .38;
    [['k', x.keluar, 0], ['m', x.masuk, bw + 1]].forEach(b => {
      if (b[1] === null) { s += `<rect class="bar-na" x="${(gx + b[2]).toFixed(1)}" y="${(mt + ph - 4).toFixed(1)}" width="${bw.toFixed(1)}" height="4" rx="2"/>`; return; }
      const h = ph * b[1] / maxV;
      s += `<rect class="bar-${b[0]}" x="${(gx + b[2]).toFixed(1)}" y="${(mt + ph - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2"><title>${BULAN_SHORT_ID[x.m]} ${x.y}: ${b[0] === 'k' ? 'ambil' : 'datang'} ${b[1]}</title></rect>` +
           `<text x="${(gx + b[2] + bw / 2).toFixed(1)}" y="${(mt + ph - h - 3).toFixed(1)}" text-anchor="middle" class="st-tick s">${b[1]}</text>`;
    });
    s += `<text x="${(ml + g * i + g / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="st-tick${x.cur ? ' b' : ''}">${BULAN_SHORT_ID[x.m]}${x.cur ? '*' : ''}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tren ambil dan datang 6 bulan terakhir">${s}</svg>`;
}

function deltaTag(cur, prev) {
  if (prev === null || prev === undefined || !isFinite(prev)) return '';
  if (prev === 0) return cur === 0 ? '<span class="st-delta flat">sama</span>' : '<span class="st-delta up">baru</span>';
  const p = Math.round((cur - prev) * 100 / prev);
  return p === 0 ? '<span class="st-delta flat">≈ sama</span>' : `<span class="st-delta ${p > 0 ? 'up' : 'down'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%</span>`;
}
function tglLabel(r) { return r ? `${r.hari}, ${r.tgl}` : '—'; }

function renderStats() {
  const SS = MT.stats; if (!SS) return;
  const data = SS.data, meta = SS.meta || {};
  const now = nowS(), st = computeMonthStats(data, now), pm = prevMonths(data.year, data.month, 1)[0], prev = pm ? SS.hist[mkey(pm[0], pm[1])] : null;
  const avg7 = typeof meta.avg7 === 'number' ? meta.avg7 : st.avg7;   /* dari snapshot: 7 hari kalender terakhir s.d. kemarin */
  const prevAvg = prev && prev.days ? prev.keluar / prev.days : null;
  const isCur = now.getFullYear() === data.year && now.getMonth() + 1 === data.month;
  let h = '';
  if (isCur) {   /* perkiraan: stok sekarang ÷ rata-rata ambil 7 hari terakhir */
    const lv = STOCK_LEVELS[stockLevel(S.stock)];
    let big, sub;
    if (S.stock <= 0) { big = 'Stok habis'; sub = 'Catat kedatangan atau lakukan koreksi stok.'; }
    else if (avg7 <= 0) { big = '—'; sub = `Stok ${S.stock} galon · belum ada pengambilan dalam 7 hari terakhir.`; }
    else {
      const days = Math.floor(S.stock / avg7), when = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
      big = `≈ ${days} hari`; sub = `Stok ${S.stock} galon · rata-rata ambil ${fmtN(avg7)}/hari (7 hari terakhir s.d. kemarin) · sekitar ${formatTanggalPendek(toISODate(when))}`;
    }
    h += `<div class="st-runway ${lv.key}">${ic('hourglass_bottom','ms-28')}<div><div class="st-lbl">Perkiraan stok cukup</div><div class="st-big">${esc(big)}</div><div class="st-sub">${esc(sub)}</div></div></div>`;
  }
  const lowLv = st.low ? stockLevel(st.low.sisa) : 'safe';
  const netIc = st.net > 0 ? 'trending_up' : st.net < 0 ? 'trending_down' : 'trending_flat';
  h += '<div class="st-grid-cards">' +
    `<div class="st-card"><div class="st-lbl">${ic('logout','ms-18')}Total Ambil</div><div class="st-val minus">${st.keluar}</div><div class="st-sub">${prev ? 'Bulan lalu: ' + prev.keluar : '&nbsp;'}</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic('login','ms-18')}Total Datang</div><div class="st-val plus">${st.masuk}</div><div class="st-sub">${prev ? 'Bulan lalu: ' + prev.masuk : '&nbsp;'}</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic('speed','ms-18')}Rata-rata Ambil/hari</div><div class="st-val">${fmtN(st.avg)}</div><div class="st-sub">${st.el} hari berjalan ${prevAvg !== null ? deltaTag(st.avg, prevAvg) : ''}</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic('bolt','ms-18')}Ambil Tersibuk</div><div class="st-val minus">${st.busiest ? st.busiest.keluar : '—'}</div><div class="st-sub">${esc(tglLabel(st.busiest))}</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic('trending_down','ms-18')}Stok Terendah</div><div class="st-val" style="color:${LV_SOLID[lowLv]}">${st.low ? st.low.sisa : '—'}</div><div class="st-sub">${esc(tglLabel(st.low))}</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic(netIc,'ms-18')}Selisih Stok</div><div class="st-val ${st.net > 0 ? 'plus' : st.net < 0 ? 'minus' : ''}">${st.net > 0 ? '+' : ''}${st.net}</div><div class="st-sub">${st.opening} → ${st.last}</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic('event_available','ms-18')}Hari Tanpa Ambil</div><div class="st-val">${st.zeroDays}</div><div class="st-sub">dari ${st.el} hari berjalan</div></div>` +
    `<div class="st-card"><div class="st-lbl">${ic('tune','ms-18')}Koreksi Stok</div><div class="st-val ${st.koreksi > 0 ? 'plus' : st.koreksi < 0 ? 'minus' : ''}">${st.koreksi > 0 ? '+' : ''}${st.koreksi}</div><div class="st-sub">${st.koreksiCount} kali koreksi</div></div>` +
    '</div>';
  const d = chartDaily(data, st), sk = chartStock(data, st);
  h += `<figure class="st-chart"><figcaption>Ambil &amp; Datang per Hari</figcaption>${d.svg}<div class="st-legend">${d.legend}</div></figure>`;
  h += `<figure class="st-chart"><figcaption>Sisa Stok Harian</figcaption>${sk.svg}<div class="st-legend">${sk.legend}</div></figure>`;
  h += `<figure class="st-chart"><figcaption>Ambil per Petugas</figcaption>${chartUsers(st)}</figure>`;
  h += `<figure class="st-chart"><figcaption>Pola Ambil per Hari dalam Seminggu <small>(rata-rata)</small></figcaption>${chartWeekday(st)}</figure>`;
  h += `<figure class="st-chart"><figcaption>Tren 6 Bulan</figcaption>${chartTrend(st)}<div class="st-legend"><span class="lg k">Ambil</span><span class="lg m">Datang</span></div>` +
       `<div class="st-note">* bulan yang sedang dilihat</div></figure>`;
  h += '<div class="st-note foot">Statistik memakai data sampai akhir hari kemarin dan diperbarui otomatis tiap tengah malam; transaksi hari ini baru masuk setelah itu (tab Tabel selalu terkini). "Per hari" memakai hari yang sudah berjalan; perkiraan stok bersifat kasar.</div>';
  E.mtStats.innerHTML = h;
}


/* ── EXPORT: CSV (dibuka sebagai Excel) ──────────────────────── */
function exportMonthlyCsv() {
  const data = MT.stats && MT.stats.data;
  if (!data || !monthMatches(data)) { toast('Data belum siap.', 'err'); return; }
  const { rows, totals, users, openingStock, monthName, year, koreksiList } = data;

  const sep   = ';';
  const lines = [];
  lines.push(`Tabel Galon - ${monthName} ${year}`);
  if (MT.stats.meta && MT.stats.meta.through) lines.push(`Data hingga akhir ${MT.stats.meta.through}`);
  lines.push('');
  lines.push(['Hari', 'Tanggal', ...users, '(-)', '(+)', 'Sisa', '(±)'].join(sep));
  lines.push(['', 'Sisa Awal', ...users.map(() => ''), '', '', openingStock, ''].join(sep));

  rows.forEach(row => {
    lines.push([
      row.hari, row.tgl,
      ...users.map(u => row.users[u] || 0),
      row.keluar, row.masuk, row.sisa, row.koreksi,
    ].join(sep));
  });

  lines.push([
    'TOTAL', '',
    ...users.map(u => totals.users[u] || 0),
    totals.keluar, totals.masuk, totals.sisakAkhir, totals.koreksi,
  ].join(sep));

  if (koreksiList && koreksiList.length) {
    lines.push('');
    lines.push('Catatan Koreksi Stok (Stock Opname)');
    lines.push(['Tanggal', 'Jam', 'Oleh', 'Selisih', 'Catatan'].join(sep));
    koreksiList.forEach(k => {
      lines.push([
        k.tgl, k.time ? k.time.substring(0,5) : '',
        k.nama, (k.delta>0?'+':'')+k.delta,
        String(k.note||'').replace(/;/g, ','),
      ].join(sep));
    });
  }

  const csvContent = '\uFEFF' + lines.join('\r\n'); /* BOM → teks Indonesia aman di Excel */
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  saveBlobFile(blob, `Galon_${monthName}_${year}.csv`).then(r => {
    if (r !== 'cancel') toast(r === 'share' ? 'CSV siap disimpan/dibagikan.' : 'CSV berhasil diunduh.', 'ok');
  });
}
/* Simpan berkas: iOS (aplikasi terpasang) sering memblokir unduhan blob → pakai lembar Bagikan; selain itu unduhan biasa. */
async function saveBlobFile(blob, filename) {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  try {
    const file = new File([blob], filename, { type: blob.type });
    if (ios && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return 'share'; }
  } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'download';
}

/* ── EXPORT: PDF (via dialog print bawaan browser) ───────────── */
function exportMonthlyPdf() {
  invCleanup();   /* jangan sampai dokumen invoice ikut tercetak */
  if (!MT.stats || !monthMatches(MT.stats.data)) { toast('Data belum siap.', 'err'); return; }
  document.body.classList.add('mt-printing');
  toast('Di dialog cetak, pilih "Simpan sebagai PDF".', '', 5000);
  window.print();
}
window.addEventListener('afterprint', () => { document.body.classList.remove('mt-printing'); invCleanup(); });

/* ███ 4. RIWAYAT LENGKAP & RIWAYAT SAYA ███ */
/* ── RIWAYAT LENGKAP & RIWAYAT SAYA — dibaca PER BULAN (dropdown bulan + tahun), edit/hapus lewat ⋯ atau tekan & tahan ──
   Satu modal, dua mode: mine=false → semua orang; mine=true → hanya milik pengguna (disaring di server).
   Server mengirim satu bulan penuh; filter jenis (Semua/Ambil/Datang) dan pencarian tanggal dikerjakan di klien tanpa panggilan baru. */
const HIST_PAGE = 100;   /* kartu yang digambar sekaligus; sisanya lewat tombol "Tampilkan lagi" (menjaga performa HP) */
const HIST = { loading: false, items: [], mine: false, seq: 0, year: 0, month: 0, type: 'ALL', date: '', shown: HIST_PAGE };   /* seq: hanya jawaban permintaan TERAKHIR yang dipakai */
const HIST_OUTDATED_MSG = 'Server belum diperbarui (riwayat per bulan belum tersedia). Terapkan Logic.gs terbaru lalu buat versi baru pada deployment.';

function isHistoryOpen() { return !E.historyModal.classList.contains('hidden'); }

/* Tahun: dari MT_YEAR_MIN sampai tahun berjalan (otomatis bertambah tiap tahun), terbaru di atas. */
function buildHistorySelects() {
  const maxY = Math.max(nowS().getFullYear(), MT_YEAR_MIN);
  if (!E.hfMonth.options.length) for (let m = 1; m <= 12; m++) E.hfMonth.add(new Option(BULAN_ID[m], m));
  E.hfYear.innerHTML = '';
  for (let y = maxY; y >= MT_YEAR_MIN; y--) E.hfYear.add(new Option(y, y));
  E.hfDateInput.min = `${MT_YEAR_MIN}-01-01`; E.hfDateInput.max = toISODate(nowS());
}
/* Samakan tampilan kontrol dengan state HIST. */
function syncHistoryFilters() {
  E.hfMonth.value = String(HIST.month); E.hfYear.value = String(HIST.year);
  E.historyFilters.querySelectorAll('.hf-chip[data-type]').forEach(b => {
    const on = b.dataset.type === HIST.type;
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const d = HIST.date;
  E.hfDateLabel.textContent = d ? `${d.substring(8, 10)} ${BULAN_SHORT_ID[Number(d.substring(5, 7))]}` : 'Tanggal';
  E.hfDateBtn.classList.toggle('active', !!d);
  E.hfDateInput.value = d;
}

function openHistory(mine) {
  setActivity();
  HIST.mine = mine === true;
  HIST.items = [];
  const now = nowS();
  HIST.year = now.getFullYear(); HIST.month = now.getMonth() + 1; HIST.type = 'ALL'; HIST.date = ''; HIST.shown = HIST_PAGE;   /* selalu mulai dari bulan ini, tanpa filter */
  buildHistorySelects(); syncHistoryFilters(); E.hfDateEdit.classList.add('hidden');
  E.historyTitle.innerHTML = HIST.mine ? ic('person') + 'Riwayat Saya' : ic('history') + 'Riwayat Lengkap';
  E.historyScroll.scrollTop = 0;
  E.historyModal.classList.remove('hidden');
  setNav(HIST.mine ? 'saya' : 'riwayat');
  fetchFullHistory(false);
}
function closeHistory() { E.historyModal.classList.add('hidden'); navReset(HIST.mine ? 'saya' : 'riwayat'); }

/* Ganti bulan/tahun lewat dropdown → muat bulan itu. Filter tanggal dibuang bila tanggalnya di bulan lain. */
function onHistoryMonthChange() {
  HIST.month = parseInt(E.hfMonth.value, 10); HIST.year = parseInt(E.hfYear.value, 10);
  if (HIST.date && HIST.date.substring(0, 7) !== `${HIST.year}-${pad2(HIST.month)}`) HIST.date = '';
  HIST.shown = HIST_PAGE; syncHistoryFilters(); E.historyScroll.scrollTop = 0; setActivity();
  fetchFullHistory(false);
}
function setHistoryType(type) {
  HIST.type = type; HIST.shown = HIST_PAGE; syncHistoryFilters(); E.historyScroll.scrollTop = 0; setActivity();
  renderHistory();
}
/* Cari tanggal tertentu: di bulan yang sedang dibuka → hanya menyaring; di bulan lain → pindah bulan lalu menyaring. */
function onHistoryDate() {
  const d = E.hfDateInput.value;
  HIST.shown = HIST_PAGE; setActivity();
  if (d) {
    const y = Number(d.substring(0, 4)), m = Number(d.substring(5, 7));
    if (![...E.hfYear.options].some(o => Number(o.value) === y)) { toast(`Tanggal di luar jangkauan (mulai ${MT_YEAR_MIN}).`, 'err'); E.hfDateInput.value = HIST.date; return; }
    HIST.date = d;
    if (y !== HIST.year || m !== HIST.month) { HIST.year = y; HIST.month = m; syncHistoryFilters(); E.historyScroll.scrollTop = 0; fetchFullHistory(false); return; }
  } else HIST.date = '';
  syncHistoryFilters(); E.historyScroll.scrollTop = 0; renderHistory();
}
function clearHistoryDate() {
  HIST.date = ''; HIST.shown = HIST_PAGE; E.hfDateEdit.classList.add('hidden'); syncHistoryFilters(); setActivity(); renderHistory();
}
function toggleHistoryDateEdit() {
  const open = E.hfDateEdit.classList.toggle('hidden') === false;
  if (open) { try { E.hfDateInput.showPicker(); } catch (_) {} }
  setActivity();
}

/* keepScroll=true: dipanggil setelah edit/hapus — daftar disegarkan tanpa loncat ke atas. */
function fetchFullHistory(keepScroll) {
  const seq = ++HIST.seq, y = HIST.year, m = HIST.month;
  HIST.loading = true;
  if (!keepScroll) {
    E.historyLoading.classList.remove('hidden');
    E.historyList.classList.add('hidden');
    E.historyEmpty.classList.add('hidden');
    E.historyMore.classList.add('hidden');
  }
  google.script.run
    .withSuccessHandler(res => {
      if (seq !== HIST.seq) return;   /* jawaban basi (bulan/mode/permintaan sudah berganti) */
      HIST.loading = false;
      E.historyLoading.classList.add('hidden');
      if (!res || !res.ok) {
        if (res && res.message === 'SESSION_EXPIRED') { onSessionExpired(() => fetchFullHistory(keepScroll)); return; }
        toast((res && res.message) || 'Gagal memuat riwayat.','err'); return;
      }
      if (res.year !== y || res.month !== m) { toast(HIST_OUTDATED_MSG, 'err', 6000); return; }   /* backend lama mengabaikan bulan */
      HIST.items = res.items || [];
      renderHistory();
    })
    .withFailureHandler(err => {
      if (seq !== HIST.seq) return;
      HIST.loading = false;
      E.historyLoading.classList.add('hidden');
      toast((err && err.message) || 'Gagal memuat riwayat.','err');
    })
    .getTransactionHistory(S.token, HIST.mine, y, m);
}

/* Daftar yang tampil = data bulan terpilih disaring jenis + tanggal. */
function filteredHistory() {
  return HIST.items.filter(t => (HIST.type === 'ALL' || t.jenis === HIST.type) && (!HIST.date || String(t.date).substring(0, 10) === HIST.date));
}
function renderHistory() {
  const all = HIST.items, items = filteredHistory(), label = `${BULAN_ID[HIST.month]} ${HIST.year}`;
  let ambil = 0, datang = 0;
  items.forEach(t => { if (t.jenis === 'AMBIL') ambil += t.qty; else if (t.jenis === 'DATANG') datang += t.qty; });
  E.historySub.innerHTML = `<div class="hs-bar"><span class="hs-i"><b>${items.length}</b>${items.length !== all.length ? ' / ' + all.length : ''} Transaksi</span><span class="hs-sep"></span>` +
    `<span class="hs-i ambil"><i></i>Ambil: <b>${ambil}</b></span><span class="hs-sep"></span><span class="hs-i datang"><i></i>Datang: <b>${datang}</b></span></div>`;
  E.historyEmpty.textContent = all.length ? 'Tidak ada transaksi yang cocok dengan filter.'
    : HIST.mine ? `Belum ada transaksi Anda pada ${label}.` : `Tidak ada transaksi pada ${label}.`;
  if (!items.length) {
    E.historyList.classList.add('hidden');
    E.historyMore.classList.add('hidden');
    E.historyEmpty.classList.remove('hidden');
    return;
  }
  E.historyEmpty.classList.add('hidden');
  const top = E.historyScroll.scrollTop, rest = items.length - HIST.shown;
  renderTxList(E.historyList, items.slice(0, HIST.shown), HIST.mine);
  E.historyList.classList.remove('hidden');
  E.historyMore.classList.toggle('hidden', rest <= 0);
  if (rest > 0) E.historyMore.textContent = `Tampilkan lagi (sisa ${rest})`;
  E.historyScroll.scrollTop = top;
}

/* ── LIGHTBOX FOTO INVOICE: perbesar/perkecil (tombol / roda mouse), geser saat diperbesar ── */
const LB = { el: $('lightbox'), view: $('lbView'), img: $('lbImg'), pct: $('lbPct'), open: $('lbOpen'), z: 1, x: 0, y: 0, drag: null, moved: false };
function lbApply(dragging) {
  LB.img.style.transition = dragging ? 'none' : 'transform .12s ease-out';
  LB.img.style.transform = `translate(${LB.x}px, ${LB.y}px) scale(${LB.z})`;
  LB.pct.textContent = Math.round(LB.z * 100) + '%';
  LB.view.classList.toggle('zoomed', LB.z > 1);
}
function lbZoom(d) { LB.z = Math.min(4, Math.max(1, LB.z + d)); if (LB.z === 1) { LB.x = 0; LB.y = 0; } lbApply(false); }
function lbReset() { LB.z = 1; LB.x = 0; LB.y = 0; lbApply(false); }
function openLightbox(url) {
  LB.img.onerror = () => toast('Foto tidak dapat dimuat. Coba "Buka foto asli".', 'err');
  LB.img.src = driveThumb(url, 1600) || url;
  LB.open.href = url;
  lbReset();
  LB.el.classList.remove('hidden');
}
function closeLightbox() { LB.el.classList.add('hidden'); LB.img.removeAttribute('src'); }

/* ── EXPORT PDF INVOICE BULANAN (dari Riwayat) ───────────────────────────
   Dokumen cetak dibangun dari bulan yang sedang dibuka di Riwayat, mengikuti filter yang aktif (jenis / tanggal):
   daftar transaksi (tanggal-jam, jenis, nama, jumlah; foto invoice dirender untuk Datang) + ringkasan total Datang & Ambil bulan itu.
   Pola sama dengan export Tabel: dialog cetak browser → "Simpan sebagai PDF". Foto dimuat dulu agar pasti ikut tercetak. */
const INV_PHOTO_W = 1000;   /* lebar foto di PDF (px) */

function invPreload(urls, ms) {
  return Promise.all(urls.map(u => new Promise(res => {
    const im = new Image(), to = setTimeout(() => res(false), ms);
    im.onload  = () => { clearTimeout(to); res(true); };
    im.onerror = () => { clearTimeout(to); res(false); };
    im.src = u;
  })));
}
/* Dipanggil setelah dialog cetak ditutup (afterprint) dan sebelum export lain. */
function invCleanup() {
  if (!document.documentElement.classList.contains('inv-printing')) return;
  document.documentElement.classList.remove('inv-printing');
  E.invoicePrint.innerHTML = '';
  if (S.invTitle !== undefined) { document.title = S.invTitle; S.invTitle = undefined; }
}
function invDate(d) { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]} ${BULAN_SHORT_ID[Number(m[2])]} ${m[1]}` : '—'; }

/* list: transaksi yang dicetak (lama → baru); ok: {alamatFoto: berhasilDimuat} */
function buildInvoiceHtml(list, ok) {
  const sum = { DATANG: { q: 0, n: 0 }, AMBIL: { q: 0, n: 0 } };
  HIST.items.forEach(t => { if (sum[t.jenis]) { sum[t.jenis].q += Number(t.qty) || 0; sum[t.jenis].n++; } });   /* ringkasan = SELURUH bulan, bukan hanya yang difilter */
  const period = `${BULAN_ID[HIST.month]} ${HIST.year}`, now = nowS();
  const scope = [HIST.type === 'ALL' ? 'Semua transaksi' : HIST.type === 'AMBIL' ? 'Hanya Ambil' : 'Hanya Datang'];
  if (HIST.date) scope.push('Tanggal ' + invDate(HIST.date));
  const who = HIST.mine && S.user ? `Transaksi milik ${S.user.nama}` : 'Semua petugas';

  const rows = list.map(t => {
    const isA = t.jenis === 'AMBIL', isD = t.jenis === 'DATANG', q = Number(t.qty) || 0;
    const cls = isD ? 'datang' : isA ? 'ambil' : 'koreksi', label = (TX_LABEL[t.jenis] || [t.jenis])[0];
    const sign = isA ? '−' : isD ? '+' : (q > 0 ? '+' : q < 0 ? '−' : ''), qc = isA ? 'minus' : isD ? 'plus' : (q > 0 ? 'plus' : q < 0 ? 'minus' : '');
    let photos = '';
    if (isD) {
      const us = txPhotos(t);
      if (!us.length) photos = '<div class="inv-nophoto">Tanpa foto invoice</div>';
      else photos = '<div class="inv-photos">' + [0, 1].map(i => {   /* selalu TEPAT 2 frame: foto 1 di kiri, foto 2 di kanan; bila hanya 1 foto, frame kanan kosong (border tetap) */
        const u = us[i];
        if (!u) return '<figure class="inv-photo"><div class="inv-frame"></div><figcaption>&nbsp;</figcaption></figure>';
        const th = driveThumb(u, INV_PHOTO_W);
        const inner = (th && ok[th]) ? `<img src="${esc(th)}" alt="Foto invoice ${i + 1}">` : '<span class="inv-fail">Foto tidak dapat dimuat</span>';
        return `<figure class="inv-photo"><div class="inv-frame">${inner}</div><figcaption>Foto ${i + 1}</figcaption></figure>`;
      }).join('') + '</div>';
    }
    return `<div class="inv-tx"><div class="inv-main">` +
      `<span class="inv-c-date">${esc(invDate(t.date))} · ${esc(String(t.time || '').substring(0, 5) || '—')}</span>` +
      `<span class="inv-c-kind inv-kind ${cls}">${esc(label)}</span>` +
      `<span class="inv-c-name">${esc(t.nama || t.kode)}</span>` +
      `<span class="inv-c-qty ${qc}">${sign}${Math.abs(q)}</span></div>${photos}</div>`;
  }).join('');

  return '<div class="inv-doc">' +
    `<header class="inv-head"><div class="inv-brand">${esc(APP_NAME)}</div><h1>Laporan Invoice Galon</h1><div class="inv-period">${esc(period)}</div>` +
    `<div class="inv-meta">${esc(who)} · Daftar: ${esc(scope.join(' · '))}</div></header>` +
    '<section class="inv-summary">' +
      `<div class="inv-sum datang"><span>Total Datang</span><b>${sum.DATANG.q}</b><small>galon · ${sum.DATANG.n} transaksi</small></div>` +
      `<div class="inv-sum ambil"><span>Total Ambil</span><b>${sum.AMBIL.q}</b><small>galon · ${sum.AMBIL.n} transaksi</small></div>` +
    '</section>' +
    `<section class="inv-list"><h2>Daftar Transaksi <small>(${list.length} transaksi)</small></h2>` +
      '<div class="inv-cols"><span class="inv-c-date">Tanggal · Jam</span><span class="inv-c-kind">Jenis</span><span class="inv-c-name">Nama</span><span class="inv-c-qty">Jumlah</span></div>' +
      rows + '</section>' +
    `<footer class="inv-foot">Dicetak dari ${esc(APP_NAME)} · ${esc(invDate(toISODate(now)))} ${esc(toHHMM(now))}</footer></div>`;
}

async function exportInvoicePdf() {
  if (S.exporting) return;
  if (HIST.loading) { toast('Tunggu data selesai dimuat.'); return; }
  const shown = filteredHistory();
  if (!shown.length) { toast('Tidak ada transaksi untuk di-export.', 'err'); return; }
  invCleanup(); setActivity();
  S.exporting = true; E.historyExportBtn.disabled = true;
  toast('Menyiapkan PDF…', '', 10000);
  try {
    const list = shown.slice().reverse();   /* lama → baru */
    const urls = [];
    list.forEach(t => { if (t.jenis === 'DATANG') txPhotos(t).forEach(u => { const th = driveThumb(u, INV_PHOTO_W); if (th && !urls.includes(th)) urls.push(th); }); });
    const res = await invPreload(urls, 25000), ok = {};
    urls.forEach((u, i) => { ok[u] = res[i]; });
    E.invoicePrint.innerHTML = buildInvoiceHtml(list, ok);
    const bad = res.filter(r => !r).length;
    toast(bad ? `${bad} foto tidak dapat dimuat (periksa pembagian berkas di Drive). Di dialog cetak, pilih "Simpan sebagai PDF".`
              : 'Di dialog cetak, pilih "Simpan sebagai PDF".', bad ? 'err' : '', 6000);
    S.invTitle = document.title;
    document.title = `Invoice Galon ${BULAN_ID[HIST.month]} ${HIST.year}`;   /* nama berkas PDF bawaan */
    document.documentElement.classList.add('inv-printing');
    window.print();
  } finally {
    S.exporting = false; E.historyExportBtn.disabled = false;
  }
}

/* ███ 5. AKSI: submit, login, dashboard, simpan, admin, sinkron ███ */
/* ── SUBMIT STATE MACHINE ────── */
function isDemo() { return S.user && S.user.role==='demo'; }
function isAdminUser() { return !!(S.user && S.user.role==='admin'); }   /* hanya admin: koreksi stok & running text */
function canRefreshStats() { return !!(S.user && (S.user.role==='admin' || S.user.role==='petugas')); }   /* tombol Perbarui statistik/tabel */
/* Warna form mengikuti mode (Ambil = merah, Datang = hijau); aktif penuh setelah jumlah >= 1. */
function syncFormTheme() {
  const datang = S.mode === 'DATANG';
  E.formCard.setAttribute('data-mode', datang ? 'DATANG' : 'AMBIL');
  E.formCard.classList.toggle('has-qty', Number.isInteger(S.qty) && S.qty >= 1);
  /* Header + navbar aplikasi ikut berwarna (merah redup = Ambil, hijau redup = Datang) mulai Qty 1; Qty 0 = netral. */
  const on = Number.isInteger(S.qty) && S.qty >= 1;
  document.body.classList.toggle('theme-ambil', on && !datang);
  document.body.classList.toggle('theme-datang', on && datang);
  E.modeBannerIc.textContent = MODE_ICON[datang ? 'DATANG' : 'AMBIL'];
  E.modeBannerText.textContent = datang ? 'Stok datang' : 'Pengambilan galon';
}
function updateSubmitText() {
  syncFormTheme();
  E.submitBtn.classList.toggle('need-qty', !isDemo() && !(Number.isInteger(S.qty) && S.qty >= 1));
  if (S.submitState !== 'idle') return;
  if (isDemo()) { E.submitBtn.disabled=true; E.submitBtn.innerHTML=ic('lock','ms-20')+'Mode Demo'; E.submitBtn.setAttribute('data-mode',S.mode); E.submitBtn.setAttribute('data-state','idle'); return; }
  const qtyValid = Number.isInteger(S.qty) && S.qty >= 1;
  E.submitBtn.disabled = !qtyValid;
  E.submitBtn.setAttribute('data-mode', S.mode);
  E.submitBtn.setAttribute('data-state','idle');
  if (!qtyValid) { E.submitBtn.textContent = 'Jumlah minimal 1'; return; }
  const after = S.mode==='AMBIL'?S.stock-S.qty:S.stock+S.qty;
  const arrow = S.mode==='AMBIL'?'↓':'↑';
  E.submitBtn.innerHTML = ic(MODE_ICON[S.mode],'ms-20') + `<span>${S.mode==='AMBIL' ? 'Ambil Galon' : 'Tambah Galon'} · ${S.stock} ${arrow} ${after}</span>`;
}
function setSubmitState(state) {
  S.submitState = state;
  if (state==='idle') {
    clearInterval(SUB.timer); SUB.timer = null;
    E.formCard.classList.remove('busy');
    E.submitBtn.setAttribute('data-state','idle');
    updateSubmitText();
  } else if (state==='submitting') {
    /* Terkunci selama proses: tombol biru + animasi + teks; sisa form tidak bisa disentuh. */
    E.formCard.classList.add('busy');
    E.submitBtn.disabled=true; E.submitBtn.setAttribute('data-state','submitting');
    E.submitBtn.innerHTML = '<span class="submit-prog" id="submitProg" aria-hidden="true"></span><span class="submit-prog-inner"><span class="btn-ring" aria-hidden="true"></span><span id="submitPct"></span></span>';
    submitProgressStart();
  }
}
/* Progres kirim: bar oranye mengisi tombol + persen. Naik cepat lalu melambat (maks 92%) sampai server menjawab, lalu 100%. */
const SUB = { timer: null, pct: 0 };
function submitProgressSet(p) {
  SUB.pct = p;
  const bar = document.getElementById('submitProg'), tx = document.getElementById('submitPct');
  if (bar) bar.style.width = p + '%';
  if (tx)  tx.textContent = (p >= 91.9 && p < 100) ? 'Mohon tunggu...'   /* tertahan di 92%: server masih bekerja */
    : (S.mode === 'AMBIL' ? 'Mengurangi stok' : 'Menambah stok') + '... ' + Math.round(p) + '%';
}
function submitProgressStart() {
  clearInterval(SUB.timer); submitProgressSet(0);
  SUB.timer = setInterval(() => { submitProgressSet(Math.min(92, SUB.pct + Math.max(.35, (92 - SUB.pct) * .045))); }, 80);
}
/* success=true: tampilkan 100% sebentar lalu lanjut; gagal: langsung lanjut. */
function submitProgressEnd(success, done) {
  clearInterval(SUB.timer); SUB.timer = null;
  if (!success) { done(); return; }
  submitProgressSet(100); setTimeout(done, 280);
}
/* Reset jumlah + catatan (mode, waktu, dan foto tidak diubah). */
function doResetForm() {
  if (S.submitState === 'submitting') return;
  S.qty = 0; E.qtyInput.value = 0; E.noteInput.value = '';
  updateSubmitText(); setActivity(); toast('Jumlah dan catatan direset.');
}
function handleSubmitTap() {
  if (isDemo()) { toast('Mode demo — tidak dapat menyimpan.','err'); return; }
  setActivity();
  if (S.submitState==='submitting') return;   /* cegah klik berulang selama proses */
  if (!Number.isInteger(S.qty)||S.qty<1) { fx('warn'); toast('Jumlah harus lebih dari 0.','err'); return; }
  if (S.mode==='DATANG'&&!S.photos.length) { fx('warn'); toast('Foto invoice belum diambil.','err'); return; }
  const w = readTxWhen();
  if (w.error) { fx('warn'); toast(w.error,'err'); return; }

  /* Tanpa dialog konfirmasi: data langsung diproses. */
  fx('tap');
  setSubmitState('submitting');
  doSaveTransaction();
}

/* ── MODE ────────────────────── */
function setMode(mode) {
  if (S.submitState==='submitting') return;   /* jangan ganti mode saat penyimpanan berjalan */
  S.mode=mode; clearPhotos();
  E.modeAmbilBtn.classList.toggle('active', mode!=='DATANG');
  E.modeDatangBtn.classList.toggle('active', mode==='DATANG');
  E.photoSection.classList.toggle('hidden', mode!=='DATANG');
  S.qty=0; E.qtyInput.value=0; resetTxWhen(); setSubmitState('idle'); setActivity();
}
/* Pilih sumber foto invoice: dialog di tengah layar dengan latar blur (seperti referensi). */
function openPhotoPicker(slot) {
  S.photoTarget = slot || 0;
  $('pickerTitle').textContent = S.photoTarget ? 'Pilih Sumber Foto Invoice ke-2' : 'Pilih Sumber Foto Invoice';
  E.pickerModal.classList.remove('hidden');
}
function closePhotoPicker() { E.pickerModal.classList.add('hidden'); }
function clearPhotos() { S.photos = []; E.photoInputCamera.value = ''; E.photoInputGallery.value = ''; renderPhotoThumb(); }
/* Dua slot: slot pertama selalu tampil; slot ke-2 muncul setelah foto pertama ada (opsional). Hapus foto pertama → foto ke-2 naik. */
function renderPhotoThumb() {
  const ph = S.photos;
  E.photoGrid.classList.toggle('two', ph.length >= 1);
  for (let k = 0; k < 2; k++) {
    const thumb = E.photoThumbs[k], rm = E.photoRemoves[k], has = !!ph[k];
    E.photoBoxes[k].classList.toggle('hidden', k > ph.length);
    if (has) {
      thumb.innerHTML = `<img src="${ph[k].dataUrl}" alt="Invoice ${k + 1}">`;
      thumb.classList.add('has-photo'); rm.classList.remove('hidden');
    } else {
      thumb.innerHTML = k === 0 ? ic('receipt_long','ms-28') + '<span>Tap untuk pilih foto invoice — dari kamera atau galeri</span>'
                                : ic('add','ms-28') + '<span>Foto ke-2 (opsional)</span>';
      thumb.classList.remove('has-photo'); rm.classList.add('hidden');
    }
  }
}

/* ── WAKTU TRANSAKSI ─────────── */
function openTxWhenEdit() {
  const now = nowS();
  E.txDateInput.min   = toISODate(new Date(now.getTime() - MAX_BACKDATE_DAYS*86400000));
  E.txDateInput.max   = toISODate(now);
  E.txDateInput.value = toISODate(now);
  E.txTimeInput.value = toHHMM(now);
  S.txCustom = true;
  E.timeNowView.classList.add('hidden');
  E.timeEditView.classList.remove('hidden');
  setActivity();
}
function resetTxWhen() {
  S.txCustom = false;
  E.txDateInput.value = ''; E.txTimeInput.value = '';
  E.timeEditView.classList.add('hidden');
  E.timeNowView.classList.remove('hidden');
}
/* Validasi tanggal/jam pilihan user (server memvalidasi ulang). */
function readTxWhen() {
  if (!S.txCustom) return { custom:false };
  const date = E.txDateInput.value, time = E.txTimeInput.value;
  if (!date || !time) return { error:'Tanggal dan jam harus diisi.' };
  const now = nowS();
  if (date > toISODate(now)) return { error:'Tanggal tidak boleh di masa depan.' };
  if (date < toISODate(new Date(now.getTime() - MAX_BACKDATE_DAYS*86400000))) return { error:`Maksimal mundur ${MAX_BACKDATE_DAYS} hari.` };
  if (date === toISODate(now) && time > toHHMM(now)) return { error:'Jam tidak boleh di masa depan.' };
  return { custom:true, date, time };
}

/* ── APPLY DATA ──────────────── */
function applyData(res) {
  const prev=S.stock;
  if(res.serverTime!==undefined) setServerSkew(res.serverTime);
  if(res.stock!==undefined)  S.stock  =Number(res.stock);
  if(res.warning!==undefined)S.warning=Number(res.warning);
  if(res.danger!==undefined) S.danger =Number(res.danger);
  if(res.status!==undefined) S.status =res.status;
  if(res.recent!==undefined) S.recent =res.recent;
  if(res.month!==undefined)  S.month  =res.month;
  if(res.monthLabel!==undefined) S.monthLabel=res.monthLabel;
  if(res.user!==undefined)   S.user   =res.user;
  if(res.announcements!==undefined)      S.ann = res.announcements;
  if(res.stock!==undefined)              { S.lastSync = Date.now(); S.syncError = false; }   /* respons berisi stok = data segar */
  renderStock(prev!==S.stock); renderRecent(); renderAnnouncements(); renderRunningTextAdmin(); renderSync(); saveCache();
}

/* ── LOGIN / LOGOUT ──────────── */
function doLogin() {
  const code=E.codeInput.value.trim(); setLoginError('');
  if(!code){setLoginError('Kode akses harus diisi.');return;}
  E.loginBtn.disabled=true;
  Splash.show('Memverifikasi kode akses…', [[1600,'Memuat data stok…'],[6000,'Masih memuat, mohon tunggu…']]);
  google.script.run
    .withSuccessHandler(res=>{
      E.loginBtn.disabled=false;
      if(!res||!res.ok){Splash.cancel();setLoginError((res&&res.message)||'Login gagal.');return;}
      S.token=res.token; S.user=res.user; S.expiresAt=res.expiresAt; S.lastActivity=Date.now(); saveCache(); saveAuth(code);
      if (res.deviceKey) { S.deviceKey = res.deviceKey; try { localStorage.setItem('galon_dev', res.deviceKey); } catch (_) {} }
      showView('main'); setMode('AMBIL');
      if (res.stock !== undefined) applyData(res); else loadDashboard(false);   /* login sudah membawa data dashboard */
      Splash.finish();   /* bilah penuh lalu splash memudar, menu utama sudah siap di belakangnya */
      toast(`Masuk sebagai ${res.user.kode}`,'ok'); fx('welcome');
      restoreDraft();
    })
    .withFailureHandler(err=>{ E.loginBtn.disabled=false; Splash.cancel(); setLoginError((err&&err.message)||'Koneksi gagal.'); })
    .login(code, S.deviceKey || '');
}
function setLoginError(msg) { E.loginError.textContent=msg; E.loginError.classList.toggle('hidden',!msg); }
function doLogout(fromIdle=false) {
  if(fromIdle) saveDraft();   /* sesi habis mendadak: jangan hilangkan isian */
  if(S.token) google.script.run.logout(S.token);
  clearCache(); clearAuth();
  Object.assign(S,{token:null,user:null,expiresAt:0,stock:0,recent:[],month:{masuk:0,keluar:0},monthLabel:'—',qty:1,photos:[],pendingDelete:null,ann:[],syncing:false,syncError:false,lastSync:0,flash:''});
  showView('login'); E.codeInput.value=''; setLoginError('');
  if(fromIdle) toast('Sesi berakhir. Silakan masuk lagi.');
}

/* ── DASHBOARD ───────────────── */
function loadDashboard(silent=false) {
  if(!S.token || S.syncing) return;
  S.syncing = true; S.syncError = false; renderSync();
  if(!silent){E.refreshBtn.classList.add('spinning');E.refreshBtn.disabled=true;}
  google.script.run
    .withSuccessHandler(res=>{
      S.syncing = false;
      if(!silent){E.refreshBtn.classList.remove('spinning');E.refreshBtn.disabled=false;}
      if(!res||!res.ok){
        if(res&&res.message==='SESSION_EXPIRED'){onSessionExpired(null,true);return;}
        S.syncError = true; renderSync();
        if(!silent)toast((res&&res.message)||'Gagal memuat.','err');
        return;
      }
      applyData(res); if(!silent)toast('Data diperbarui','ok'); setActivity();
    })
    .withFailureHandler(err=>{
      S.syncing = false; S.syncError = true; renderSync();
      if(!silent){E.refreshBtn.classList.remove('spinning');E.refreshBtn.disabled=false;toast((err&&err.message)||'Gagal memuat.','err');}
    })
    .getDashboardData(S.token);
}

/* ── SINKRON, JUMLAH CEPAT, SOROT ── */
const AUTO_REFRESH_MIN_MS = 30 * 1000;   /* jeda minimal antar pembaruan otomatis */

function renderSync() {
  if (!E.scSyncDot || !E.scSyncLabel) return;   /* kapsul "Diperbarui" diganti kapsul JumlahGalon (hardcode) */
  const busy = S.syncing, err = !busy && S.syncError;
  E.scSyncDot.classList.toggle('sync-busy', busy);
  E.scSyncDot.classList.toggle('sync-err', err);
  E.scSyncLabel.classList.toggle('err', err);
  E.scSyncLabel.textContent = busy ? 'Memperbarui…'
    : err ? 'Gagal memperbarui · ketuk untuk ulangi'
    : S.lastSync ? `Diperbarui ${toHHMM(new Date(S.lastSync))} ↻`
    : 'Ketuk untuk memperbarui ↻';
}

/* Aplikasi kembali tampil (buka HP / pindah dari aplikasi lain): segarkan diam-diam bila data >30 detik. */
function maybeAutoRefresh() {
  if (!S.token || S.syncing) return;
  if (Date.now() - S.lastSync < AUTO_REFRESH_MIN_MS) return;
  loadDashboard(true);
}

/* Transaksi milik sendiri terbaru = yang baru saja disimpan (waktu input terbesar). */
function newestOwnTxKey(list, jenis) {   /* hanya milik user ini (kode sama), dan jenis yang baru disimpan bila diketahui */
  const mine = (list || []).filter(t => S.user && t.kode === S.user.kode && (!jenis || t.jenis === jenis));
  if (!mine.length) return '';
  const t = mine.reduce((a, b) => String(b.timestamp) > String(a.timestamp) ? b : a);
  return `${t.timestamp}|${t.kode}`;
}
function flashTx(key) { S.flash = key || ''; S.flashAt = key ? Date.now() : 0; if (key) buzz(40); }
/* Setelah transaksi tersimpan: gulir ke "Transaksi Hari Ini" (atau ke kartunya bila jatuh di grup lain); kartu baru berdenyut lewat .tx-flash. */
/* Gulir ke kartu milik user (di tengah layar agar bubble di atasnya terlihat). Dicek ulang ±1 detik karena tata letak bisa bergeser
   (keyboard menutup, tombol kembali normal, gambar dimuat) dan menggagalkan gulir halus; berhenti bila user menyentuh/menggulir sendiri. */
let _scrollTok = 0;
function scrollToNewTx() {
  const tok = ++_scrollTok;
  let stopped = false;
  const stop = () => { stopped = true; }, evs = ['touchstart', 'wheel', 'keydown', 'mousedown'];
  evs.forEach(t => window.addEventListener(t, stop, { passive: true }));
  const inView = el => {
    const r = el.getBoundingClientRect(), room = window.innerHeight - 70;
    return r.top >= 60 && (r.bottom <= room || r.height > room - 120);
  };
  const go = smooth => {
    if (stopped || tok !== _scrollTok) return;
    const target = E.txList.querySelector('.tx-flash') || E.txList.querySelector('.tx-group');
    if (target && !inView(target)) target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
  };
  requestAnimationFrame(() => go(true));
  setTimeout(() => go(true), 500);
  setTimeout(() => go(false), 1100);
  setTimeout(() => evs.forEach(t => window.removeEventListener(t, stop)), 1300);
}
function clearFlashLater() {   /* sorotan kuning berlangsung 10 detik (animasi CSS), lalu kelas dilepas → kartu kembali normal */
  if (!S.flash) return;
  const key = S.flash;
  setTimeout(() => {
    if (S.flash !== key) return;
    S.flash = ''; S.flashAt = 0;
    document.querySelectorAll('.tx-flash').forEach(el => el.classList.remove('tx-flash'));
  }, 10200);
}

/* ── SAVE TX ─────────────────── */
function doSaveTransaction() {
  const mode = S.mode, qty = S.qty, photosSent = mode==='DATANG' ? S.photos.length : 0;
  google.script.run
    .withSuccessHandler(res=>{
      submitProgressEnd(!!(res&&res.ok), ()=>{
        setSubmitState('idle');   /* tombol kembali normal, berhasil maupun gagal */
        if(res&&res.message==='SESSION_EXPIRED'){onSessionExpired();return;}
        if(!res||!res.ok){fx('fail');toast('Gagal menyimpan: '+((res&&res.message)||'tidak ada respons dari server.'),'err',4500);return;}
        E.noteInput.value=''; clearPhotos();
        S.qty=0; E.qtyInput.value=0; resetTxWhen(); { const fk = newestOwnTxKey(res.recent, mode); flashTx(fk); startBubble(fk); } applyData(res); clearFlashLater(); scrollToNewTx(); fx('success');
        const sisa = Number(res.stock);
        toast(`${mode==='AMBIL'?'Ambil':'Galon datang'} ${qty} galon tersimpan. Sisa stok: ${sisa}${sisa<0?' (minus, cek pencatatan)':''}.`,'ok',4000);
        if(photosSent===2&&res.photos!==2) toast('Server belum diperbarui: hanya foto pertama yang tersimpan. Terapkan Logic.gs terbaru.','err',7000);   /* backend lama mengabaikan foto ke-2 */
        setActivity();
      });
    })
    .withFailureHandler(err=>{ submitProgressEnd(false, ()=>{ setSubmitState('idle'); fx('fail'); toast('Gagal menyimpan: '+((err&&err.message)||'koneksi bermasalah.'),'err',4500); }); })
    .saveTransaction({token:S.token,type:mode,qty:qty,note:E.noteInput.value.trim(),photoDataUrl:mode==='DATANG'&&S.photos[0]?S.photos[0].dataUrl:'',photoName:S.photos[0]?S.photos[0].name:'',photoDataUrl2:mode==='DATANG'&&S.photos[1]?S.photos[1].dataUrl:'',photoName2:S.photos[1]?S.photos[1].name:'',txDate:S.txCustom?E.txDateInput.value:'',txTime:S.txCustom?E.txTimeInput.value:''});
}

/* ── IMAGE COMPRESS ──────────── */
function compressImage(file,maxW=1280,q=0.72) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('File tidak bisa dibaca.'));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error('Gambar tidak valid.'));
      img.onload=()=>{
        let w=img.width,h=img.height;
        if(w>maxW){h=Math.round(h*maxW/w);w=maxW;}
        const cv=document.createElement('canvas');cv.width=w;cv.height=h;
        cv.getContext('2d').drawImage(img,0,0,w,h);
        resolve(cv.toDataURL('image/jpeg',q));
      };
      img.src=reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ── ADMIN ───────────────────── */
function openAdmin() {
  const demo=isDemo(), locked=!isAdminUser();   /* locked = demo & petugas: koreksi stok + running text dikunci */
  E.correctStockInput.value=''; E.correctNoteInput.value='';
  E.correctStockInput.disabled=locked; E.correctNoteInput.disabled=locked;
  E.correctStockBtn.disabled=locked;
  E.correctStockBtn.innerHTML=demo?ic('lock','ms-20')+'Mode Demo':locked?ic('lock','ms-20')+'Khusus Admin':'Simpan Koreksi';
  [E.reloadConfigBtn,E.reloadTxBtn,E.reloadAllBtn].forEach(b=>{ b.disabled=demo; });   /* petugas boleh Reload; demo tidak */
  $('adminLockNote').classList.toggle('hidden', !(S.user && S.user.role==='petugas'));
  onAdminOpenAnnouncements(demo);
  E.adminModal.classList.remove('hidden');
}
function closeAdmin() { E.adminModal.classList.add('hidden'); }
function doCorrectStock() {
  if(isDemo()){toast('Mode demo — tidak dapat menyimpan.','err');return;}
  if(!isAdminUser()){toast('Koreksi stok khusus admin.','err');return;}
  const val=E.correctStockInput.value.trim(), note=E.correctNoteInput.value.trim();
  if(!val){toast('Isi stok aktual dulu.','err');return;}
  if(!note){toast('Alasan koreksi wajib diisi.','err');return;}
  E.correctStockBtn.disabled=true; E.correctStockBtn.textContent='Menyimpan…';
  google.script.run
    .withSuccessHandler(res=>{
      E.correctStockBtn.disabled=false; E.correctStockBtn.textContent='Simpan Koreksi';
      if(res&&res.message==='SESSION_EXPIRED'){onSessionExpired();return;}
      if(!res||!res.ok){toast((res&&res.message)||'Gagal.','err');return;}
      applyData(res); toast(res.message||'Koreksi tersimpan.','ok');
      E.correctStockInput.value=''; E.correctNoteInput.value=''; closeAdmin();
    })
    .withFailureHandler(err=>{ E.correctStockBtn.disabled=false; E.correctStockBtn.textContent='Simpan Koreksi'; toast((err&&err.message)||'Gagal.','err'); })
    .correctStock(S.token,parseInt(val,10),note);
}
function runReloadCache(btn, label, fnName) {
  if(isDemo()){toast('Mode demo — tidak dapat memuat ulang cache.','err');return;}
  const original=btn.innerHTML;
  btn.disabled=true; btn.innerHTML=loadingBar()+'Memuat ulang…';
  google.script.run
    .withSuccessHandler(res=>{
      btn.disabled=false; btn.innerHTML=original;
      if(res&&res.message==='SESSION_EXPIRED'){onSessionExpired();return;}
      if(!res||!res.ok){toast((res&&res.message)||'Gagal memuat ulang.','err');return;}
      applyData(res); toast(res.message||`${label} dimuat ulang.`,'ok');
    })
    .withFailureHandler(err=>{ btn.disabled=false; btn.innerHTML=original; toast((err&&err.message)||'Gagal memuat ulang.','err'); })
    [fnName](S.token);
}
function doReloadConfigCache()      { runReloadCache(E.reloadConfigBtn, 'Config cache',      'reloadConfigCache'); }
function doReloadTransactionCache() { runReloadCache(E.reloadTxBtn,     'Transaction cache',  'reloadTransactionCache'); }
function doReloadAllCache()         { runReloadCache(E.reloadAllBtn,    'Semua cache',        'reloadAllCache'); }

/* ███ 6. RUNNING TEXT: teks berjalan untuk semua role + form admin ███ */
/* Satu teks berjalan tanpa batas waktu (tampil untuk petugas, admin, dan demo) sampai admin mengedit/menghapusnya.
   Admin: satu kolom teks; tombol "Kirim Running Text" bila belum ada, "Edit Running Text" bila sudah ada, plus "Hapus". */
const A = { list: $('annList'), pesan: $('annPesan'), sendBtn: $('annSendBtn'), delBtn: $('annDeleteBtn') };

function currentRunningText() { return (S.ann && S.ann[0]) ? String(S.ann[0].pesan || '') : ''; }

function renderAnnouncements() {
  const text = currentRunningText().replace(/\s*\n\s*/g, ' ').trim();
  A.list.innerHTML = '';
  if (!text) { A.list.classList.add('hidden'); return; }
  const dur = Math.max(14, Math.round((text.length + 14) * 0.16));   /* kecepatan baca tetap: lebih panjang = lebih lama */
  A.list.innerHTML =
    `<div class="ann-strip warn" role="marquee" title="${esc(text)}">` +
      `<div class="ann-marquee"><div class="ann-marquee-content" style="animation-duration:${dur}s"><span class="ann-seg">${esc(text)}</span></div></div>` +
    `</div>`;
  A.list.classList.remove('hidden');
}

/* Label tombol mengikuti kondisi: ada running text → Edit (+ Hapus); belum ada → Kirim. */
function renderRunningTextAdmin() {
  const has = !!currentRunningText();
  if (S.annBusy) return;   /* jangan menimpa label "Mengirim…" saat permintaan berjalan */
  A.sendBtn.innerHTML = isDemo() ? ic('lock','ms-20') + 'Mode Demo'
                      : !isAdminUser() ? ic('lock','ms-20') + 'Khusus Admin'
                      : ic(has ? 'edit' : 'send','ms-20') + (has ? 'Edit Running Text' : 'Kirim Running Text');
  A.delBtn.classList.toggle('hidden', !has);
}

function onAdminOpenAnnouncements(demo) {
  A.pesan.value = currentRunningText();
  const locked = !isAdminUser();   /* petugas melihat teks berjalan tetapi tidak bisa mengubahnya */
  A.pesan.disabled = locked; A.sendBtn.disabled = locked; A.delBtn.disabled = locked;
  renderRunningTextAdmin();
  if (!demo) loadDashboard(true);   /* segarkan teks terbaru dari server */
}

function doSaveRunningText() {
  if (isDemo()) { toast('Mode demo — tidak dapat menyimpan.','err'); return; }
  if (!isAdminUser()) { toast('Running text khusus admin.','err'); return; }
  const pesan = A.pesan.value.trim(), editing = !!currentRunningText();
  if (!pesan) { toast('Isi teks running text dulu.','err'); return; }
  if (pesan === currentRunningText()) { toast('Tidak ada perubahan.'); return; }
  S.annBusy = true; A.sendBtn.disabled = true; A.delBtn.disabled = true;
  A.sendBtn.innerHTML = loadingBar() + (editing ? 'Menyimpan…' : 'Mengirim…');
  const done = () => { S.annBusy = false; A.sendBtn.disabled = false; A.delBtn.disabled = false; renderRunningTextAdmin(); };
  google.script.run
    .withSuccessHandler(res => {
      done();
      if (!res || !res.ok) {
        if (res && res.message === 'SESSION_EXPIRED') { onSessionExpired(); return; }
        toast((res && res.message) || 'Gagal menyimpan.','err'); return;
      }
      applyData(res); A.pesan.value = currentRunningText();
      toast(res.message || 'Running text tersimpan.','ok'); setActivity();
    })
    .withFailureHandler(err => { done(); toast((err && err.message) || 'Gagal menyimpan.','err'); })
    .saveRunningText(S.token, pesan);
}

function doDeleteRunningText() {
  if (isDemo()) { toast('Mode demo — tidak dapat menyimpan.','err'); return; }
  if (!isAdminUser()) { toast('Running text khusus admin.','err'); return; }
  showConfirm('Hapus Running Text?', 'Teks berjalan akan hilang dari semua pengguna.', () => {
    S.annBusy = true; A.sendBtn.disabled = true; A.delBtn.disabled = true; A.delBtn.innerHTML = loadingBar() + 'Menghapus…';
    const done = () => { S.annBusy = false; A.sendBtn.disabled = false; A.delBtn.disabled = false; A.delBtn.innerHTML = ic('delete','ms-20') + 'Hapus Running Text'; renderRunningTextAdmin(); };
    google.script.run
      .withSuccessHandler(res => {
        done();
        if (!res || !res.ok) {
          if (res && res.message === 'SESSION_EXPIRED') { onSessionExpired(); return; }
          toast((res && res.message) || 'Gagal menghapus.','err'); return;
        }
        applyData(res); A.pesan.value = '';
        toast(res.message || 'Running text dihapus.','ok'); setActivity();
      })
      .withFailureHandler(err => { done(); toast((err && err.message) || 'Gagal menghapus.','err'); })
      .deleteRunningText(S.token);
  });
}

/* ███ 7. EVENT & INIT ███ */
/* Esc menutup dialog/lembar yang paling atas. */
function closeTopDialog() {
  const order = [['lightbox', closeLightbox], ['confirmModal', hideConfirm], ['pickerModal', closePhotoPicker], ['editModal', closeEditModal], ['deleteModal', closeDeleteModal],
                 ['adminModal', closeAdmin], ['menuModal', closeMenu], ['monthlyModal', closeMonthlyTable], ['historyModal', closeHistory]];
  for (const [id, fn] of order) if (!E[id].classList.contains('hidden')) { fn(); return true; }
  return false;
}
/* ── EVENTS ──────────────────── */
function bindEvents() {
  window.addEventListener('resize', fitStatLabels);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitStatLabels);
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && closeTopDialog()) ev.preventDefault(); });
  window.addEventListener('pagehide', saveCache);   /* simpan aktivitas terakhir saat aplikasi ditutup */
  E.loginBtn.addEventListener('click', doLogin);
  E.codeInput.addEventListener('keydown', ev=>{ if(ev.key==='Enter') doLogin(); });

  E.menuBtn.addEventListener('click', ()=>{ setActivity(); openMenu(); });
  E.menuModal.addEventListener('click', ev=>{ if(ev.target===E.menuModal) closeMenu(); });

  E.fxBtn.addEventListener('click', ()=>{ setActivity(); toggleFx(); });
  E.refreshBtn.addEventListener('click', ()=>{ closeMenu(); setActivity(); loadDashboard(false); });
  E.logoutBtn.addEventListener('click',  ()=>{
    closeMenu();
    showConfirm('Keluar Aplikasi?', 'Anda harus login kembali untuk melanjutkan.', ()=>doLogout(false));
  });
  E.adminBtn.addEventListener('click',   ()=>{ closeMenu(); openAdmin(); });

  E.modeAmbilBtn.addEventListener('click', ()=>setMode('AMBIL'));
  E.modeDatangBtn.addEventListener('click', ()=>setMode('DATANG'));

  E.minusBtn.addEventListener('click', ()=>{ const was=S.qty; S.qty=Math.max(0,S.qty-1); E.qtyInput.value=S.qty; if(S.qty!==was) fx('minus'); updateSubmitText(); setActivity(); });
  E.plusBtn.addEventListener('click',  ()=>{ const was=S.qty; S.qty=Math.min(999,S.qty+1); E.qtyInput.value=S.qty; if(S.qty!==was) fx('plus'); updateSubmitText(); setActivity(); });
  E.qtyInput.addEventListener('input', ()=>{ const v=parseInt(E.qtyInput.value,10); S.qty=(Number.isInteger(v)&&v>=0)?Math.min(999,v):0; updateSubmitText(); setActivity(); });
  E.qtyInput.addEventListener('blur',  ()=>{ E.qtyInput.value=S.qty; });

  async function handlePhotoFile(ev) {
    const input = ev.target, file = input.files && input.files[0]; if (!file) return;
    const slot = Math.min(S.photoTarget || 0, S.photos.length, 1);   /* 0 = foto pertama; 1 = foto ke-2 (hanya bila foto pertama sudah ada) */
    setActivity(); toast('Mengompres foto…');
    try { const dataUrl = await compressImage(file); S.photos[slot] = { dataUrl, name: file.name || 'invoice.jpg' }; renderPhotoThumb(); toast(slot ? 'Foto ke-2 siap.' : 'Foto siap.','ok'); }
    catch(err){ toast(err.message||'Gagal memproses foto.','err'); renderPhotoThumb(); }
    input.value = '';   /* memilih berkas yang sama lagi tetap memicu event */
  }
  E.photoInputCamera.addEventListener('change', handlePhotoFile);
  E.photoInputGallery.addEventListener('change', handlePhotoFile);
  E.photoThumbs.forEach((b, k) => b.addEventListener('click', ()=>{ if (S.submitState==='submitting') return; setActivity(); openPhotoPicker(k); }));
  E.photoCameraBtn.addEventListener('click', ()=>{ setActivity(); closePhotoPicker(); E.photoInputCamera.click(); });
  E.photoGalleryBtn.addEventListener('click', ()=>{ setActivity(); closePhotoPicker(); E.photoInputGallery.click(); });
  E.photoPickerCancelBtn.addEventListener('click', closePhotoPicker);
  E.pickerModal.addEventListener('click', ev=>{ if(ev.target===E.pickerModal) closePhotoPicker(); });
  E.resetFormBtn.addEventListener('click', doResetForm);
  E.photoRemoves.forEach((b, k) => b.addEventListener('click', ()=>{ S.photos.splice(k, 1); E.photoInputCamera.value=''; E.photoInputGallery.value=''; renderPhotoThumb(); setActivity(); }));

  E.submitBtn.addEventListener('click', handleSubmitTap);

  /* Sinkron: ketuk label untuk memperbarui; otomatis saat aplikasi kembali tampil */
  if (E.scSync) E.scSync.addEventListener('click', ()=>{ setActivity(); loadDashboard(false); });
  document.addEventListener('visibilitychange', ()=>{ if (document.visibilityState==='visible') maybeAutoRefresh(); });
  window.addEventListener('focus', maybeAutoRefresh);

  E.timeEditBtn.addEventListener('click', openTxWhenEdit);
  E.timeResetBtn.addEventListener('click', ()=>{ resetTxWhen(); setActivity(); });


  /* Monthly table */

  /* Riwayat Lengkap */
  /* Navbar bawah */
  Object.keys(NAV_MAP).forEach(k => E[NAV_MAP[k]].addEventListener('click', ()=>goNav(k)));
  E.historyCloseBtn.addEventListener('click', closeHistory);
  E.historyExportBtn.addEventListener('click', exportInvoicePdf);
  E.hfMonth.addEventListener('change', onHistoryMonthChange);
  E.hfYear.addEventListener('change', onHistoryMonthChange);
  E.historyFilters.querySelectorAll('.hf-chip[data-type]').forEach(b => b.addEventListener('click', () => setHistoryType(b.dataset.type)));
  E.hfDateBtn.addEventListener('click', toggleHistoryDateEdit);
  E.hfDateInput.addEventListener('change', onHistoryDate);
  E.hfDateClear.addEventListener('click', clearHistoryDate);
  E.historyMore.addEventListener('click', () => { HIST.shown += HIST_PAGE; setActivity(); renderHistory(); });
  E.historyModal.addEventListener('click', ev=>{ if(ev.target===E.historyModal) closeHistory(); });
  E.mtPickerCloseBtn.addEventListener('click', closeMonthlyTable);
  E.mtRenderBtn.addEventListener('click', renderFromPicker);

  E.mtCloseBtn.addEventListener('click', closeMonthlyTable);
  E.mtExportPdfBtn.addEventListener('click', exportMonthlyPdf);
  E.mtExportExcelBtn.addEventListener('click', exportMonthlyCsv);
  bindTableZoom();
  E.monthlyModal.addEventListener('click', ev=>{ if(ev.target===E.monthlyModal) closeMonthlyTable(); });
  E.mtPrevBtn.addEventListener('click', ()=> stepReportMonth(-1));
  E.mtNextBtn.addEventListener('click', ()=> stepReportMonth(1));

  /* Admin modal */
  E.correctStockBtn.addEventListener('click', doCorrectStock);
  E.reloadConfigBtn.addEventListener('click', doReloadConfigCache);
  E.reloadTxBtn.addEventListener('click',     doReloadTransactionCache);
  E.reloadAllBtn.addEventListener('click',    doReloadAllCache);
  E.closeAdminBtn.addEventListener('click',   closeAdmin);
  E.adminModal.addEventListener('click', ev=>{ if(ev.target===E.adminModal) closeAdmin(); });

  /* Delete modal */
  E.confirmDeleteBtn.addEventListener('click', doDeleteTransaction);
  E.cancelDeleteBtn.addEventListener('click',  closeDeleteModal);
  E.deleteModal.addEventListener('click', ev=>{ if(ev.target===E.deleteModal) closeDeleteModal(); });
  E.openEditBtn.addEventListener('click', ()=>{ const tx=S.pendingDelete; closeDeleteModal(); if(tx) openEditModal(tx); });

  /* Edit modal */
  E.editMinusBtn.addEventListener('click', ()=>stepEditQty(-1));
  E.editPlusBtn.addEventListener('click',  ()=>stepEditQty(1));
  E.editQtyInput.addEventListener('input', updateEditPreview);
  E.saveEditBtn.addEventListener('click',  doEditTransaction);
  E.cancelEditBtn.addEventListener('click', closeEditModal);
  E.editCloseBtn.addEventListener('click', closeEditModal);
  E.editModal.addEventListener('click', ev=>{ if(ev.target===E.editModal) closeEditModal(); });

  /* Pengumuman (admin) */
  A.sendBtn.addEventListener('click', doSaveRunningText);
  A.delBtn.addEventListener('click',  doDeleteRunningText);

  /* Confirm modal (generik) */
  E.confirmYesBtn.addEventListener('click', ()=>{ const cb=_confirmCallback; hideConfirm(); if (cb) cb(); });
  E.confirmNoBtn.addEventListener('click',  hideConfirm);
  E.confirmModal.addEventListener('click', ev=>{ if(ev.target===E.confirmModal) hideConfirm(); });

  /* Lightbox foto */
  $('lbIn').addEventListener('click', ()=>lbZoom(.5));
  $('lbOut').addEventListener('click', ()=>lbZoom(-.5));
  $('lbResetBtn').addEventListener('click', lbReset);
  $('lbClose').addEventListener('click', closeLightbox);
  LB.view.addEventListener('wheel', ev=>{ ev.preventDefault(); lbZoom(ev.deltaY < 0 ? .25 : -.25); }, { passive:false });
  LB.view.addEventListener('pointerdown', ev=>{ LB.moved = false; if (LB.z <= 1) return; LB.drag = { px:ev.clientX, py:ev.clientY, x:LB.x, y:LB.y }; try { LB.view.setPointerCapture(ev.pointerId); } catch(_) {} });
  LB.view.addEventListener('pointermove', ev=>{ if (!LB.drag) return; const dx = ev.clientX-LB.drag.px, dy = ev.clientY-LB.drag.py; if (Math.hypot(dx,dy) > 4) LB.moved = true; LB.x = LB.drag.x+dx; LB.y = LB.drag.y+dy; lbApply(true); });
  ['pointerup','pointercancel'].forEach(t => LB.view.addEventListener(t, ()=>{ LB.drag = null; }));
  LB.view.addEventListener('click', ev=>{ if (LB.moved) { LB.moved = false; return; } if (ev.target === LB.view) closeLightbox(); });

  /* Activity */
  ['pointerdown','keydown','touchstart'].forEach(ev=>{
    document.addEventListener(ev, ()=>{ if(S.token) setActivity(); }, { passive:true });
  });
}

/* ── KEYBOARD-AWARE SCROLL (mirip FB: input naik otomatis di atas keyboard) ── */
function scrollFieldAboveKeyboard(el) {
  if (!el) return;
  const doScroll = () => {
    try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch(_) {}
  };
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const onResize = () => { doScroll(); vv.removeEventListener('resize', onResize); };
    vv.addEventListener('resize', onResize);
    /* Fallback: kalau event resize tidak terpicu (browser lama), tetap scroll setelah animasi keyboard */
    setTimeout(doScroll, 350);
  } else {
    setTimeout(doScroll, 350);
  }
}
function bindKeyboardAwareScroll() {
  document.addEventListener('focusin', ev => {
    const el = ev.target;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
      scrollFieldAboveKeyboard(el);
    }
  });
}

/* ── INIT ────────────────────── */
function init() {
  Splash.show('Memulai…');
  bindEvents();
  bindKeyboardAwareScroll();
  updateClock(); renderFx();
  const cache = loadCache(), auth = loadAuth();
  if (!auth && (!cache || !cache.token)) {   /* belum pernah masuk / sudah Keluar */
    clearCache(); showView('login'); setTimeout(()=>E.codeInput.focus(),80); Splash.finish(true); return;
  }
  if (cache && cache.token) Object.assign(S, {
    token:cache.token, user:cache.user, expiresAt:cache.expiresAt,
    lastActivity:cache.lastActivity||Date.now(),
    stock:cache.stock||0, warning:cache.warning||20, danger:cache.danger||10,
    status:cache.status||'safe',
    recent:cache.recent||[], month:cache.month||{masuk:0,keluar:0}, monthLabel:cache.monthLabel||'—', ann:cache.ann||[], lastSync:cache.lastSync||0, skewMs:cache.skewMs||0,
  });
  const showCached = () => { showView('main'); setMode('AMBIL'); renderStock(false); renderRecent(); renderAnnouncements(); };

  if (!auth) {   /* sesi lama tanpa kode tersimpan (login sebelum pembaruan): pakai token yang ada; kode tersimpan saat login berikutnya */
    showCached(); Splash.finish(true); loadDashboard(true); return;
  }
  /* Ada kode tersimpan: hubungkan ke server dan periksa kode akses sebelum masuk. */
  Splash.show('Menghubungkan ke server…', [[1600,'Memverifikasi kode akses…'],[6000,'Masih memuat, mohon tunggu…']]);
  silentLogin(auth.code, (ok, fatal, msg) => {
    if (ok) { showView('main'); setMode('AMBIL'); renderStock(false); renderRecent(); renderAnnouncements(); renderSync(); Splash.finish(); fx('welcome'); return; }
    if (fatal) { clearAuth(); clearCache(); showView('login'); setLoginError(msg); Splash.finish(true); return; }   /* kode ditolak server */
    if (cache && cache.token) {   /* koneksi gagal: tampilkan data terakhir agar tetap bisa dilihat */
      showCached(); S.syncError = true; renderSync(); Splash.finish(true);
      toast('Tidak bisa terhubung ke server. Menampilkan data terakhir.', 'err', 4500); return;
    }
    showView('login'); setLoginError(msg); Splash.finish(true);
  });
}
init();
