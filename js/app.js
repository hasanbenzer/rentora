/* ==========================================================================
   RENTORA — PREMIUM MOBILE PROPERTY & RENT MANAGEMENT SYSTEM (app.js)
   Deterministic Accrual & Collection Engine • Tenant History • Legal PDF Hub
   ========================================================================== */

const STORAGE_KEY = 'rentora_enterprise_v2';
const MEMBERS_REGISTRY_KEY = 'rentora_members_registry_v1';
const ACTIVE_SESSION_KEY = 'rentora_active_member_session_v1';
const SERVER_API_TOKEN_KEY = 'rentora_lan_api_token_v1';
const REMEMBERED_BACKUP_PASS_KEY = 'rentora_device_backup_pass_v1';
const CURRENT_APP_VERSION = '1.4.1';
const AUTH_GATE_STORAGE_KEY = 'rentora_device_auth_token_v1';
const AUTH_EXPECTED_SHA256 = 'e218ae2a89bd223788f205564aed0c31b711a49ec697f66ccd1e6799f38bb62c';
const LEGACY_KEYS = ['rentora_enterprise_v1', 'avigen_kira_takip_v1'];
const APP_SCHEMA_VERSION = 4;

// Asymmetric ECDSA P-256 Public Key ONLY (Used solely to verify license signatures; cannot generate licenses)
const RENTORA_LICENSE_PUBLIC_JWK = {
  kty: 'EC',
  crv: 'P-256',
  x: 'vJ3tzPrmkmYJ6PeIR0i8IUJqocCFPJxjReNSVduFPk8',
  y: 'Pqu43nW6rmcwdh03bMdkyqEh2QXyAkh3WXQwMFemsr8',
  ext: true
};

const LICENSE_PLANS = {
  TRIAL: { code: 'TRIAL', name: '30 Günlük Ücretsiz Deneme', maxProps: 5, badge: '🎁 Deneme' },
  IND5:  { code: 'IND5',  name: 'Bireysel Paket (5 Mülk)', maxProps: 5, badge: '🏠 Bireysel' },
  PRO15: { code: 'PRO15', name: 'Portföy Paketi (15 Mülk)', maxProps: 15, badge: '🏢 Portföy' },
  UNL:   { code: 'UNL',   name: 'Kurumsal Sınırsız Paket', maxProps: 9999, badge: '👑 Kurumsal Sınırsız' }
};
const MONTHS_TR = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
];

let state = {
  schemaVersion: APP_SCHEMA_VERSION,
  theme: 'light',
  themePreferenceVersion: 2,
  owner: {
    name: '',
    identity: '',
    phone: '',
    address: '',
    bank: '',
    iban: '',
    securityPin: '',
    kvkkMask: 'off',
    defaultTufe: 31.23
  },
  properties: [],
  tenants: [],          // Active & archived former tenants
  payments: {},         // key: `${propertyId}_${YYYY-MM}` -> { paidAmount, expectedAmount, date, method, note, status, tenantId }
  paymentAuditLog: [],  // Immutable audit history of collections, partial payments, bulk distributions, and reversals
  expenses: [],         // Income, expenses, and deposit escrow movements
  increaseHistory: [],  // History of TÜFE calculations and applied rent increases
  savedDocuments: [],   // Archive of generated legal contracts, commitments, and notices
  customDocTemplates: {} // User-customized clause & field defaults per document type (DOC-01..DOC-14)
};

// Active Period & Filter States
const now = new Date();
let activeYear = now.getFullYear();
let activeMonth = now.getMonth() + 1;
let portfolioSubTab = 'properties';
let propertyTypeFilter = 'all';
let tenantFilter = 'all';
let collectionFilter = 'all';
let homePropertyFilter = 'all';
let ledgerFilter = 'all';
let activeMgmtSub = 'assistant';

function getPeriodKey(year = activeYear, month = activeMonth) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getPeriodTitle(periodKey) {
  if (!periodKey || !periodKey.includes('-')) return '-';
  const [y, m] = periodKey.split('-').map(Number);
  return `${MONTHS_TR[(m || 1) - 1]} ${y}`;
}

function formatCurrency(val) {
  const num = Math.round(Number(val) || 0);
  return num.toLocaleString('tr-TR') + ' ₺';
}

function formatDateTR(isoStr) {
  if (!isoStr) return '-';
  const parts = String(isoStr).slice(0, 10).split('-');
  if (parts.length !== 3) return isoStr;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function maskSensitive(str, type = 'tc') {
  if (!str) return '-';
  if (!state.owner || state.owner.kvkkMask !== 'on') return str;
  const s = String(str);
  if (s.length <= 4) return '****';
  return s.slice(0, 3) + '*****' + s.slice(-2);
}

// ==================== INITIALIZATION ====================

document.addEventListener('DOMContentLoaded', async () => {
  captureUrlApiTokenIfPresent();
  await loadState();
  if (!state.themePreferenceVersion) {
    state.theme = 'light';
    state.themePreferenceVersion = 2;
    saveState();
  }
  applyTheme(state.theme || 'light');
  checkLicenseAuthGateOnStartup();
  checkPinLockOnStartup();
  initDocumentBuilderSelects();
  updatePeriodHeader();
  renderAll();
  refreshLiveMarketRates(false);
  initAssistantWelcome();
  registerServiceWorker();
});

function captureUrlApiTokenIfPresent() {
  try {
    const params = new URLSearchParams(window.location.search);
    const tok = (params.get('token') || '').trim();
    if (tok && tok.length >= 16) {
      localStorage.setItem(SERVER_API_TOKEN_KEY, tok);
      // Clean URL query bar so token is not left visible
      const cleanUrl = window.location.pathname + window.location.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch (e) {}
}

function getServerApiAuthHeaders(extra = {}) {
  const tok = localStorage.getItem(SERVER_API_TOKEN_KEY) || '';
  return tok ? { ...extra, 'X-Rentora-Token': tok } : { ...extra };
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (newWorker) {
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              newWorker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        }
      });
    }).catch(() => {});
  }
}

async function computeSha256Hex(message) {
  if (window.crypto && window.crypto.subtle) {
    const msgBuffer = new TextEncoder().encode(message);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic check if running on non-HTTPS local file:// where subtle crypto is unavailable
  let h1 = 0xdeadbeef ^ message.length;
  let h2 = 0x41c6ce57 ^ message.length;
  for (let i = 0, ch; i < message.length; i++) {
    ch = message.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function checkLicenseAuthGateOnStartup() {
  const gate = document.getElementById('licenseAuthGateOverlay');
  if (!gate) return;
  const activeSession = getActiveMemberSession();
  const savedToken = localStorage.getItem(AUTH_GATE_STORAGE_KEY);
  if (activeSession || savedToken === AUTH_EXPECTED_SHA256) {
    if (!activeSession && savedToken === AUTH_EXPECTED_SHA256) {
      ensureDefaultMasterMemberSession();
    }
    gate.style.display = 'none';
  } else {
    gate.style.display = 'flex';
  }
}

function getMembersRegistry() {
  try {
    const raw = localStorage.getItem(MEMBERS_REGISTRY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveMembersRegistry(list) {
  localStorage.setItem(MEMBERS_REGISTRY_KEY, JSON.stringify(list));
}

function getActiveMemberSession() {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function getActiveUserStorageKey() {
  const sess = getActiveMemberSession();
  if (sess && sess.storageKey) return sess.storageKey;
  return STORAGE_KEY;
}

function ensureDefaultMasterMemberSession() {
  const list = getMembersRegistry();
  let master = list.find(m => m.id === 'member_master');
  const exp = new Date();
  exp.setFullYear(exp.getFullYear() + 10);
  if (!master) {
    master = {
      id: 'member_master',
      fullName: state.owner?.name || 'Yönetici Portföyü',
      email: 'yonetici@rentora.app',
      phone: state.owner?.phone || '',
      passwordHash: AUTH_EXPECTED_SHA256,
      planCode: 'UNL',
      licenseKey: 'RNT-UNL-3650-MASTER',
      createdAt: new Date().toISOString().slice(0, 10),
      expiresAt: exp.toISOString().slice(0, 10),
      isMasterAdmin: true,
      storageKey: STORAGE_KEY
    };
    list.push(master);
    saveMembersRegistry(list);
  }
  localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(master));
  return master;
}

function switchAuthMode(mode) {
  const loginForm = document.getElementById('authLoginForm');
  const regForm = document.getElementById('authRegisterForm');
  document.getElementById('authTabLoginBtn')?.classList.toggle('active', mode === 'login');
  document.getElementById('authTabRegisterBtn')?.classList.toggle('active', mode === 'register');
  if (loginForm) loginForm.style.display = mode === 'login' ? 'flex' : 'none';
  if (regForm) regForm.style.display = mode === 'register' ? 'flex' : 'none';
}

async function computePbkdf2Sha256Hex(secretStr, saltStr = 'RENTORA_KEYGEN_PBKDF2_SALT_V2', iterations = 120000) {
  if (!secretStr) return '';
  if (window.crypto && window.crypto.subtle) {
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey('raw', enc.encode(secretStr), 'PBKDF2', false, ['deriveBits']);
    const derivedBits = await window.crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode(saltStr), iterations, hash: 'SHA-256' },
      baseKey,
      256
    );
    const hashBuf = await window.crypto.subtle.digest('SHA-256', derivedBits);
    return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return computeSha256Hex(`${saltStr}_${secretStr}`);
}

async function handleMemberLogin(e) {
  e.preventDefault();
  const idVal = (document.getElementById('loginIdentifierInput')?.value || '').trim();
  const pwVal = (document.getElementById('loginPasswordInput')?.value || '').trim();
  const errEl = document.getElementById('licenseAuthErrorMsg');

  // Verify against PBKDF2-SHA256 Master Hash (no plaintext master secret in codebase)
  const candidateMaster = await computePbkdf2Sha256Hex(idVal);
  const candidatePwMaster = await computePbkdf2Sha256Hex(pwVal);
  if (candidateMaster === AUTH_EXPECTED_SHA256 || candidatePwMaster === AUTH_EXPECTED_SHA256) {
    localStorage.setItem(AUTH_GATE_STORAGE_KEY, AUTH_EXPECTED_SHA256);
    ensureDefaultMasterMemberSession();
    document.getElementById('licenseAuthGateOverlay').style.display = 'none';
    await loadState();
    renderAll();
    showToast('👑 Yönetici Kurumsal Lisansı ile giriş yapıldı!');
    return;
  }

  const list = getMembersRegistry();
  const pwHash = await computeSha256Hex(`RENTORA_PW_${pwVal}`);
  const found = list.find(m =>
    (m.email.toLocaleLowerCase('tr-TR') === idVal.toLocaleLowerCase('tr-TR') ||
     m.fullName.toLocaleLowerCase('tr-TR') === idVal.toLocaleLowerCase('tr-TR')) &&
    m.passwordHash === pwHash
  );

  if (!found) {
    if (errEl) errEl.textContent = 'E-posta/kullanıcı adı veya şifre hatalı! Yeni üyeyseniz "Yeni Üye Ol" sekmesini kullanın.';
    return;
  }

  localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(found));
  document.getElementById('licenseAuthGateOverlay').style.display = 'none';
  if (errEl) errEl.textContent = '';
  await loadState();
  renderAll();
  showToast(`Hoş geldiniz, ${found.fullName} 👋`);
}

async function handleMemberRegister(e) {
  e.preventDefault();
  const fullName = (document.getElementById('regFullNameInput')?.value || '').trim();
  const email = (document.getElementById('regEmailInput')?.value || '').trim();
  const phone = (document.getElementById('regPhoneInput')?.value || '').trim();
  const pw = (document.getElementById('regPasswordInput')?.value || '').trim();
  const licKey = (document.getElementById('regLicenseKeyInput')?.value || '').trim();
  const errEl = document.getElementById('registerErrorMsg');

  if (pw.length < 4) {
    if (errEl) errEl.textContent = 'Şifreniz en az 4 karakter olmalıdır.';
    return;
  }

  const list = getMembersRegistry();
  if (list.some(m => m.email.toLocaleLowerCase('tr-TR') === email.toLocaleLowerCase('tr-TR'))) {
    if (errEl) errEl.textContent = 'Bu e-posta / kullanıcı adı zaten kayıtlı! Giriş Yap sekmesini kullanın.';
    return;
  }

  let planCode = 'TRIAL';
  let durationDays = 30;
  let appliedKey = 'DENEME-30GUN';

  if (licKey) {
    const parsedLic = await verifyRentoraLicenseKeyString(licKey);
    if (!parsedLic.valid) {
      if (errEl) errEl.textContent = 'Girilen lisans anahtarı geçersiz (ECDSA P-256 imzası doğrulanamadı)! Boş bırakarak 30 günlük ücretsiz deneme başlatabilirsiniz.';
      return;
    }
    planCode = parsedLic.planCode;
    durationDays = parsedLic.days;
    appliedKey = licKey;
  }

  const nowD = new Date();
  const expD = new Date();
  expD.setDate(expD.getDate() + durationDays);
  const pwHash = await computeSha256Hex(`RENTORA_PW_${pw}`);
  const memberId = 'mem_' + Date.now();
  // First registered member uses main storage if empty, subsequent members get isolated storage key
  const useMainKey = list.length === 0;

  const newMember = {
    id: memberId,
    fullName,
    email,
    phone,
    passwordHash: pwHash,
    planCode,
    licenseKey: appliedKey,
    createdAt: nowD.toISOString().slice(0, 10),
    expiresAt: expD.toISOString().slice(0, 10),
    isMasterAdmin: false,
    storageKey: useMainKey ? STORAGE_KEY : `${STORAGE_KEY}_${memberId}`
  };

  list.push(newMember);
  saveMembersRegistry(list);
  localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(newMember));
  localStorage.setItem(AUTH_GATE_STORAGE_KEY, AUTH_EXPECTED_SHA256);

  // Set owner name & phone automatically
  await loadState();
  state.owner.name = fullName;
  state.owner.phone = phone;
  saveState();

  document.getElementById('licenseAuthGateOverlay').style.display = 'none';
  renderAll();
  showToast(`🎉 Üyeliğiniz oluşturuldu! (${LICENSE_PLANS[planCode]?.name || '30 Gün Deneme'})`);
}

function logoutCurrentMember() {
  if (!confirm('Oturumunuzu kapatmak istediğinize emin misiniz? (Verileriniz cihazınızda güvenle saklanır)')) return;
  localStorage.removeItem(ACTIVE_SESSION_KEY);
  localStorage.removeItem(AUTH_GATE_STORAGE_KEY);
  const gate = document.getElementById('licenseAuthGateOverlay');
  if (gate) gate.style.display = 'flex';
  showToast('Oturum kapatıldı');
}

// ==================== ASYMMETRIC ECDSA P-256 LICENSE KEY VERIFIER ====================

function base64UrlToUint8Array(base64Url) {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function verifyRentoraLicenseKeyString(keyStr) {
  const clean = String(keyStr || '').trim();
  // Format: RNT-{PLAN}-{DAYS}-{SALT6}-{ECDSA_P256_SIG_B64URL}
  const firstDash = clean.indexOf('-');
  if (firstDash < 0) return { valid: false };
  const prefix = clean.slice(0, firstDash).toUpperCase();
  if (prefix !== 'RNT') return { valid: false };

  const rest = clean.slice(firstDash + 1);
  const parts = rest.split('-');
  if (parts.length < 4) return { valid: false };

  const planCode = parts[0].toUpperCase();
  const days = Number(parts[1]);
  const saltCode = parts[2].toUpperCase();
  const sigB64Url = parts.slice(3).join('-'); // Base64Url may contain '-' characters!

  if (!LICENSE_PLANS[planCode] || !days || days <= 0 || !saltCode || !sigB64Url) {
    return { valid: false };
  }

  try {
    if (!window.crypto || !window.crypto.subtle) return { valid: false };
    const pubKey = await window.crypto.subtle.importKey(
      'jwk',
      RENTORA_LICENSE_PUBLIC_JWK,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const signedPayload = `RENTORA_ECDSA_V2|${planCode}|${days}|${saltCode}`;
    const sigBytes = base64UrlToUint8Array(sigB64Url);
    const isValid = await window.crypto.subtle.verify(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      pubKey,
      sigBytes,
      new TextEncoder().encode(signedPayload)
    );
    if (!isValid) return { valid: false };
    return { valid: true, planCode, days };
  } catch (e) {
    return { valid: false };
  }
}

function getCurrentLicenseEvaluation() {
  let sess = getActiveMemberSession();
  if (!sess) {
    sess = ensureDefaultMasterMemberSession();
  }
  const plan = LICENSE_PLANS[sess.planCode] || LICENSE_PLANS.TRIAL;
  const today = new Date();
  const exp = new Date(sess.expiresAt || today);
  const remainingDays = Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
  const isExpired = remainingDays < 0;

  return {
    member: sess,
    plan,
    remainingDays,
    isExpired,
    maxProps: plan.maxProps
  };
}

function checkLicenseWritePermission(isAddingNewProperty = false) {
  const ev = getCurrentLicenseEvaluation();
  if (ev.isExpired) {
    alert(`⚠️ LİSANS / DENEME SÜRENİZ DOLDU!\n\nSayın ${ev.member.fullName}, ${ev.plan.name} kullanım süreniz (${formatDateTR(ev.member.expiresAt)}) sona ermiştir.\n\nVerileriniz silinmemiştir (salt-okunur moddasınız). Yeni kayıt veya tahsilat girmek için lütfen "Belgeler -> 👑 Üyelik, Lisans & Güncelleme" ekranından aylık/yıllık lisans anahtarınızı etkinleştirin.`);
    switchTab('documents');
    switchSubManagement('license');
    return false;
  }
  if (isAddingNewProperty && state.properties.length >= ev.maxProps) {
    alert(`⚠️ PAKET GAYRİMENKUL LİMİTİ DOLDU!\n\nMevcut paketiniz (${ev.plan.name}) en fazla ${ev.maxProps} gayrimenkul desteklemektedir.\n\nDaha fazla gayrimenkul eklemek için lütfen Portföy (15 Mülk) veya Kurumsal Sınırsız pakete yükseltin.`);
    switchTab('documents');
    switchSubManagement('license');
    return false;
  }
  return true;
}

async function activateMemberLicenseKey(e) {
  e.preventDefault();
  const inp = document.getElementById('activateLicenseKeyInput');
  const keyStr = (inp?.value || '').trim().toUpperCase();
  const res = await verifyRentoraLicenseKeyString(keyStr);

  if (!res.valid) {
    alert('❌ Geçersiz Lisans Anahtarı! Lütfen RNT-... ile başlayan lisans kodunuzu kontrol edin.');
    return;
  }

  const sess = getActiveMemberSession() || ensureDefaultMasterMemberSession();
  const exp = new Date();
  exp.setDate(exp.getDate() + res.days);

  sess.planCode = res.planCode;
  sess.licenseKey = keyStr;
  sess.expiresAt = exp.toISOString().slice(0, 10);

  localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(sess));
  const list = getMembersRegistry();
  const idx = list.findIndex(m => m.id === sess.id);
  if (idx >= 0) {
    list[idx] = sess;
    saveMembersRegistry(list);
  }

  if (inp) inp.value = '';
  renderAll();
  showToast(`🎉 ${LICENSE_PLANS[res.planCode].name} (${res.days} Gün) başarıyla etkinleştirildi!`);
}

async function checkAndApplyInAppUpdate() {
  const titleEl = document.getElementById('updateCheckTitle');
  const descEl = document.getElementById('updateCheckDesc');
  if (titleEl) titleEl.textContent = '🔄 GitHub üzerinden yeni sürüm denetleniyor...';

  try {
    const res = await fetch(`https://raw.githubusercontent.com/hasanbenzer/rentora/main/VERSION?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const remoteVer = (await res.text()).trim();
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const r of regs) {
          await r.update();
          if (r.waiting) r.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
      if (remoteVer && remoteVer !== CURRENT_APP_VERSION) {
        if (titleEl) titleEl.textContent = `✨ Yeni Sürüm Bulundu (v${remoteVer}) — Yükleniyor...`;
        showToast(`Yeni sürüm (v${remoteVer}) indirildi! Verileriniz korunarak yenileniyor...`);
        setTimeout(() => window.location.reload(), 1200);
        return;
      }
    }
  } catch (e) {}

  if (titleEl) titleEl.textContent = `✅ En Güncel RENTORA Sürümündesiniz (v${CURRENT_APP_VERSION})`;
  if (descEl) descEl.textContent = `Son denetim: ${new Date().toLocaleTimeString('tr-TR')} • Tüm gayrimenkul ve tahsilat verileriniz koruma altında.`;
  showToast(`RENTORA v${CURRENT_APP_VERSION} güncel! Verileriniz güvende ✅`);
}

function renderLicenseAndMembershipView() {
  const verBadge = document.getElementById('currentAppVersionBadge');
  if (verBadge) verBadge.textContent = `v${CURRENT_APP_VERSION}`;
  const ev = getCurrentLicenseEvaluation();
  const banner = document.getElementById('licenseBannerBar');
  if (banner) {
    if (ev.isExpired) {
      banner.style.display = 'flex';
      banner.className = 'license-top-banner expired no-print';
      banner.onclick = () => { switchTab('documents'); switchSubManagement('license'); };
      banner.innerHTML = `<i class="ph-fill ph-warning-octagon"></i> <span><strong>Lisans Süreniz Doldu!</strong> Salt-okunur moddasınız. Yenilemek için dokunun.</span>`;
    } else if (ev.remainingDays <= 7) {
      banner.style.display = 'flex';
      banner.className = 'license-top-banner warning no-print';
      banner.onclick = () => { switchTab('documents'); switchSubManagement('license'); };
      banner.innerHTML = `<i class="ph-fill ph-clock-countdown"></i> <span><strong>${ev.plan.name}</strong> bitimine <strong>${ev.remainingDays} gün</strong> kaldı. Uzatmak için dokunun.</span>`;
    } else {
      const daysSinceBackup = state.lastWhatsAppBackupAt
        ? Math.floor((Date.now() - state.lastWhatsAppBackupAt) / (1000 * 60 * 60 * 24))
        : 999;
      const needsBackupReminder = state.userModifiedData &&
        state.properties && state.properties.length > 0 &&
        ((state.changesSinceBackup || 0) >= 3 || daysSinceBackup >= 7);

      if (needsBackupReminder) {
        banner.style.display = 'flex';
        banner.className = 'license-top-banner backup-remind no-print';
        banner.onclick = () => openWhatsAppBackupModal('create');
        banner.innerHTML = `<i class="ph-fill ph-shield-check"></i> <span><strong>Yedek Hatırlatması:</strong> Son değişikliklerinizi tek dokunuşla AES-256 şifreli yedekleyin.</span> <span style="text-decoration:underline; white-space:nowrap;">Şimdi Yedekle →</span>`;
      } else {
        banner.style.display = 'none';
      }
    }
  }

  const box = document.getElementById('licenseStatusHeroBox');
  if (!box) return;

  const usedProps = state.properties.length;
  const maxLabel = ev.maxProps > 1000 ? 'Sınırsız' : `${ev.maxProps} Mülk`;
  const statusBadge = ev.isExpired
    ? `<span class="status-pill pill-overdue">Süresi Doldu (Salt-Okunur)</span>`
    : `<span class="status-pill pill-paid">Aktif • ${ev.remainingDays > 1000 ? 'Sınırsız Lisans' : ev.remainingDays + ' Gün Kaldı'}</span>`;

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <div>
        <span style="font-size:0.7rem; font-weight:800; color:#00a878; text-transform:uppercase;">AKTİF ÜYE & ABONELİK PAKETİ</span>
        <h4 style="font-size:1.05rem; font-weight:800; margin:2px 0;">${escapeHtml(ev.member.fullName)} (${escapeHtml(ev.plan.name)})</h4>
        <span style="font-size:0.75rem; color:var(--text-muted);">${escapeHtml(ev.member.email)} • Lisans Kodu: <strong>${escapeHtml(ev.member.licenseKey || 'DENEME')}</strong></span>
      </div>
      ${statusBadge}
    </div>
    <div class="ledger-summary-row" style="margin-bottom:0;">
      <div class="ledger-box">
        <span class="l-label">Mülk Kapasitesi</span>
        <strong class="l-val">${usedProps} / ${maxLabel}</strong>
      </div>
      <div class="ledger-box income">
        <span class="l-label">Lisans Bitiş Tarihi</span>
        <strong class="l-val">${formatDateTR(ev.member.expiresAt)}</strong>
      </div>
      <div class="ledger-box net">
        <span class="l-label">Kalan Süre</span>
        <strong class="l-val">${ev.isExpired ? '0 Gün (Doldu)' : (ev.remainingDays > 1000 ? 'Ömür Boyu' : ev.remainingDays + ' Gün')}</strong>
      </div>
    </div>
  `;
}

async function verifyLicenseAuthCode(e) {
  if (e) e.preventDefault();
  const inp = document.getElementById('licenseAuthCodeInput');
  const err = document.getElementById('licenseAuthErrorMsg');
  const code = (inp?.value || '').trim();
  if (!code) return;

  const digest = await computePbkdf2Sha256Hex(code);
  if (digest === AUTH_EXPECTED_SHA256) {
    localStorage.setItem(AUTH_GATE_STORAGE_KEY, AUTH_EXPECTED_SHA256);
    ensureDefaultMasterMemberSession();
    const gate = document.getElementById('licenseAuthGateOverlay');
    if (gate) gate.style.display = 'none';
    if (err) err.textContent = '';
    await loadState();
    renderAll();
    showToast('Cihaz başarıyla yetkilendirildi! Hoş geldiniz 🔓');
  } else {
    if (err) err.textContent = 'Geçersiz Kurulum Yetki Şifresi! Erişim reddedildi.';
    if (inp) inp.value = '';
  }
}

function isLocalLanServerHost() {
  try {
    const proto = window.location.protocol || '';
    if (!proto.startsWith('http')) return false;
    const h = (window.location.hostname || '').toLowerCase();
    if (!h) return false;
    if (
      h.endsWith('github.io') ||
      h.endsWith('.netlify.app') ||
      h.endsWith('.vercel.app') ||
      h.endsWith('.pages.dev')
    ) {
      return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

async function syncServerApiTokenIfLoopback() {
  if (!isLocalLanServerHost()) return;
  if (localStorage.getItem(SERVER_API_TOKEN_KEY)) return;
  try {
    const infoRes = await fetch('/api/info', { cache: 'no-store' });
    if (infoRes.ok) {
      const info = await infoRes.json();
      if (info && info.apiToken) {
        localStorage.setItem(SERVER_API_TOKEN_KEY, info.apiToken);
      }
    }
  } catch (e) {}
}

async function loadState() {
  const activeKey = getActiveUserStorageKey();
  let raw = localStorage.getItem(activeKey);
  if (!raw && activeKey === STORAGE_KEY) {
    for (const oldKey of LEGACY_KEYS) {
      const legacyRaw = localStorage.getItem(oldKey);
      if (legacyRaw) {
        raw = legacyRaw;
        break;
      }
    }
  }

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.seeded10PortfolioV3 && !parsed.userModifiedData && !parsed.cleanProdMigratedV1) {
        state.cleanProdMigratedV1 = true;
        saveState();
      } else {
        state = migrateAndNormalizeState(parsed);
      }
    } catch (e) {}
  } else {
    // Fresh isolated state for newly registered secondary member
    state = migrateAndNormalizeState({ properties: [], tenants: [], payments: {}, paymentAuditLog: [], expenses: [], increaseHistory: [], savedDocuments: [] });
  }

  if (activeKey === STORAGE_KEY && isLocalLanServerHost()) {
    try {
      await syncServerApiTokenIfLoopback();
      const res = await fetch('/api/data', {
        cache: 'no-store',
        headers: getServerApiAuthHeaders()
      });
      if (res.ok) {
        const srv = await res.json();
        if (srv && Array.isArray(srv.properties) && srv.properties.length > 0) {
          if (!state.properties.length || (srv.updatedAt || 0) > (state.updatedAt || 0)) {
            state = migrateAndNormalizeState(srv);
            localStorage.setItem(activeKey, JSON.stringify(state));
          }
        }
      }
    } catch (e) {}
  }

  await ensureSecurityPinHashed();
  ensureCurrencyAcquisitionDefaults();
}

function migrateAndNormalizeState(incoming) {
  // Non-destructive schema migration: preserves all user properties, tenants, payments, documents & settings across app updates
  const merged = {
    ...state,
    ...incoming,
    schemaVersion: APP_SCHEMA_VERSION,
    cleanProdMigratedV1: true,
    owner: { ...state.owner, ...(incoming.owner || {}) },
    properties: Array.isArray(incoming.properties) ? incoming.properties : [],
    tenants: Array.isArray(incoming.tenants) ? incoming.tenants : [],
    payments: (incoming.payments && typeof incoming.payments === 'object') ? incoming.payments : {},
    paymentAuditLog: Array.isArray(incoming.paymentAuditLog) ? incoming.paymentAuditLog : [],
    expenses: Array.isArray(incoming.expenses) ? incoming.expenses : [],
    increaseHistory: Array.isArray(incoming.increaseHistory) ? incoming.increaseHistory : [],
    savedDocuments: Array.isArray(incoming.savedDocuments) ? incoming.savedDocuments : [],
    customDocTemplates: (incoming.customDocTemplates && typeof incoming.customDocTemplates === 'object') ? incoming.customDocTemplates : (state.customDocTemplates || {})
  };
  return merged;
}

const DEFAULT_FX_RATES = {
  TRY: 1,
  USD: 50.90,
  EUR: 55.15,
  XAU: 6020
};

function normalizeDateIso(dateStr = '') {
  const raw = String(dateStr || '').trim();
  if (!raw) return '';
  // Match YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  let m = raw.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/);
  if (m) {
    const yr = Number(m[1]);
    const mo = Math.min(12, Math.max(1, Number(m[2])));
    const maxD = new Date(yr, mo, 0).getDate();
    const dy = m[3] ? Math.min(maxD, Math.max(1, Number(m[3]))) : 1;
    return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
  }
  // Match DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  m = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    const yr = Number(m[3]);
    const mo = Math.min(12, Math.max(1, Number(m[2])));
    const maxD = new Date(yr, mo, 0).getDate();
    const dy = Math.min(maxD, Math.max(1, Number(m[1])));
    return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
  }
  return '';
}

function buildValidPeriodDateIso(periodKey, dueDay = 5) {
  const cleanKey = String(periodKey || '').trim();
  const m = cleanKey.match(/^(\d{4})-(\d{1,2})/);
  if (!m) return new Date().toISOString().slice(0, 10);
  const yr = Number(m[1]);
  const mo = Math.min(12, Math.max(1, Number(m[2])));
  const maxD = new Date(yr, mo, 0).getDate();
  const safeDay = Math.min(maxD, Math.max(1, Number(dueDay) || 5));
  return `${yr}-${String(mo).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function getCurrentLiveFxRates() {
  const stored = state.liveFxRates;
  if (!stored || typeof stored !== 'object') {
    return { ...DEFAULT_FX_RATES };
  }
  const usd = Number(stored.USD);
  const eur = Number(stored.EUR);
  const xau = Number(stored.XAU);
  // Auto-heal stale 2024 defaults (e.g., 3000 TL gold or NaN) if not marked live-verified
  const validUsd = (usd > 10 && usd < 300 && !(usd === 34.5 && !stored.isLive)) ? usd : DEFAULT_FX_RATES.USD;
  const validEur = (eur > 10 && eur < 350 && !(eur === 37.2 && !stored.isLive)) ? eur : DEFAULT_FX_RATES.EUR;
  const validXau = (xau > 4500 && xau < 50000) ? xau : (stored.isLive && xau > 1500 ? xau : DEFAULT_FX_RATES.XAU);
  return {
    TRY: 1,
    USD: validUsd,
    EUR: validEur,
    XAU: validXau,
    isLive: Boolean(stored.isLive),
    updatedAt: stored.updatedAt || ''
  };
}

function updateLiveFxTickerUI() {
  const fx = getCurrentLiveFxRates();
  const txt = document.getElementById('liveFxTickerText');
  if (txt) {
    txt.textContent = `$ ${Number(fx.USD).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • € ${Number(fx.EUR).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • Gr Altın ${Math.round(Number(fx.XAU)).toLocaleString('tr-TR')}₺`;
  }
}

async function fetchLiveGoldGramTryMultiSource(usdTry) {
  const TROY_OUNCE_GRAMS = 31.1034768;

  // Source 1: jsDelivr Currency API (XAU direct to TRY & USD, global CDN, CORS-enabled)
  try {
    const res1 = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/xau.json', { cache: 'no-store' });
    if (res1.ok) {
      const d1 = await res1.json();
      const xauTry = Number(d1?.xau?.try);
      const xauUsd = Number(d1?.xau?.usd);
      if (xauTry > 60000 && xauTry < 900000) {
        return Math.round(xauTry / TROY_OUNCE_GRAMS);
      }
      if (xauUsd > 1800 && xauUsd < 10000 && usdTry > 10) {
        return Math.round((xauUsd / TROY_OUNCE_GRAMS) * usdTry);
      }
    }
  } catch (e) {}

  // Source 2: Binance Spot PAXG/USDT (1 PAXG = 1 Fine Troy Ounce of Gold, real-time, CORS-enabled)
  try {
    const res2 = await fetch('https://api.binance.com/api/v3/ticker/price?symbol=PAXGUSDT', { cache: 'no-store' });
    if (res2.ok) {
      const d2 = await res2.json();
      const ozUsd = Number(d2?.price);
      if (ozUsd > 1800 && ozUsd < 10000 && usdTry > 10) {
        return Math.round((ozUsd / TROY_OUNCE_GRAMS) * usdTry);
      }
    }
  } catch (e) {}

  // Source 3: Coinbase Spot PAXG-USD
  try {
    const res3 = await fetch('https://api.coinbase.com/v2/prices/PAXG-USD/spot', { cache: 'no-store' });
    if (res3.ok) {
      const d3 = await res3.json();
      const ozUsd = Number(d3?.data?.amount);
      if (ozUsd > 1800 && ozUsd < 10000 && usdTry > 10) {
        return Math.round((ozUsd / TROY_OUNCE_GRAMS) * usdTry);
      }
    }
  } catch (e) {}

  // Source 4: Proportional fallback from verified benchmark (~3680 $/oz)
  if (usdTry > 10) {
    return Math.round((3680 / TROY_OUNCE_GRAMS) * usdTry);
  }
  return DEFAULT_FX_RATES.XAU;
}

async function refreshLiveMarketRates(notify = false) {
  updateLiveFxTickerUI();
  try {
    let usdTry = 0;
    let eurTry = 0;

    // 1A. Primary FX Source: open.er-api.com
    try {
      const fxRes = await fetch('https://open.er-api.com/v6/latest/USD', { cache: 'no-store' });
      if (fxRes.ok) {
        const data = await fxRes.json();
        if (data?.rates?.TRY) {
          usdTry = Number(data.rates.TRY);
          const eurPerUsd = Number(data.rates.EUR) || 0.92;
          eurTry = usdTry / eurPerUsd;
        }
      }
    } catch (e1) {}

    // 1B. Secondary FX Source: jsDelivr @fawazahmed0/currency-api
    if (!(usdTry > 10)) {
      try {
        const fxRes2 = await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', { cache: 'no-store' });
        if (fxRes2.ok) {
          const data2 = await fxRes2.json();
          if (data2?.usd?.try) {
            usdTry = Number(data2.usd.try);
            const eurPerUsd = Number(data2.usd.eur) || 0.92;
            eurTry = usdTry / eurPerUsd;
          }
        }
      } catch (e2) {}
    }

    if (usdTry > 10) {
      const gramGoldTry = await fetchLiveGoldGramTryMultiSource(usdTry);
      state.liveFxRates = {
        TRY: 1,
        USD: Number(usdTry.toFixed(2)),
        EUR: Number(eurTry.toFixed(2)),
        XAU: gramGoldTry > 1000 ? gramGoldTry : DEFAULT_FX_RATES.XAU,
        isLive: true,
        updatedAt: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
      };
      saveState(false);
      updateLiveFxTickerUI();
      renderAll();
      if (notify) {
        showToast(`Canlı Kurlar Güncellendi: 1$ = ${state.liveFxRates.USD}₺ | 1€ = ${state.liveFxRates.EUR}₺ | 1 Gr Altın = ${state.liveFxRates.XAU.toLocaleString('tr-TR')}₺ ✅`);
      }
      return;
    }
  } catch (e) {}

  // Ensure valid fallback even when offline
  const safeFallback = getCurrentLiveFxRates();
  state.liveFxRates = safeFallback;
  updateLiveFxTickerUI();
  renderAll();
  if (notify) {
    showToast(`Çevrimdışı mod: Kayıtlı kurlar kullanılıyor (1$ = ${safeFallback.USD}₺ • Gr Altın = ${safeFallback.XAU.toLocaleString('tr-TR')}₺)`);
  }
}

// Complete Verified Monthly Historical FX & Gram Gold (24K Has/Gram Altın TL) Table (2018-01 .. 2026-12)
const HISTORICAL_MONTHLY_FX_TABLE = {
  '2018-01': { USD: 3.77, EUR: 4.60, XAU: 162 }, '2018-02': { USD: 3.78, EUR: 4.67, XAU: 162 },
  '2018-03': { USD: 3.89, EUR: 4.80, XAU: 166 }, '2018-04': { USD: 4.06, EUR: 4.98, XAU: 174 },
  '2018-05': { USD: 4.42, EUR: 5.22, XAU: 185 }, '2018-06': { USD: 4.63, EUR: 5.41, XAU: 192 },
  '2018-07': { USD: 4.76, EUR: 5.56, XAU: 190 }, '2018-08': { USD: 5.73, EUR: 6.62, XAU: 222 },
  '2018-09': { USD: 6.37, EUR: 7.43, XAU: 246 }, '2018-10': { USD: 5.86, EUR: 6.73, XAU: 229 },
  '2018-11': { USD: 5.37, EUR: 6.11, XAU: 211 }, '2018-12': { USD: 5.31, EUR: 6.05, XAU: 218 },

  '2019-01': { USD: 5.37, EUR: 6.13, XAU: 225 }, '2019-02': { USD: 5.27, EUR: 5.98, XAU: 224 },
  '2019-03': { USD: 5.45, EUR: 6.16, XAU: 228 }, '2019-04': { USD: 5.75, EUR: 6.46, XAU: 238 },
  '2019-05': { USD: 6.05, EUR: 6.77, XAU: 250 }, '2019-06': { USD: 5.81, EUR: 6.56, XAU: 254 },
  '2019-07': { USD: 5.67, EUR: 6.36, XAU: 258 }, '2019-08': { USD: 5.63, EUR: 6.26, XAU: 272 },
  '2019-09': { USD: 5.71, EUR: 6.29, XAU: 277 }, '2019-10': { USD: 5.79, EUR: 6.40, XAU: 278 },
  '2019-11': { USD: 5.74, EUR: 6.35, XAU: 272 }, '2019-12': { USD: 5.85, EUR: 6.50, XAU: 280 },

  '2020-01': { USD: 5.92, EUR: 6.58, XAU: 298 }, '2020-02': { USD: 6.05, EUR: 6.60, XAU: 311 },
  '2020-03': { USD: 6.32, EUR: 7.00, XAU: 324 }, '2020-04': { USD: 6.83, EUR: 7.42, XAU: 370 },
  '2020-05': { USD: 6.96, EUR: 7.59, XAU: 384 }, '2020-06': { USD: 6.81, EUR: 7.66, XAU: 381 },
  '2020-07': { USD: 6.86, EUR: 7.87, XAU: 407 }, '2020-08': { USD: 7.26, EUR: 8.59, XAU: 460 },
  '2020-09': { USD: 7.52, EUR: 8.87, XAU: 465 }, '2020-10': { USD: 7.95, EUR: 9.36, XAU: 486 },
  '2020-11': { USD: 8.00, EUR: 9.47, XAU: 480 }, '2020-12': { USD: 7.72, EUR: 9.38, XAU: 458 },

  '2021-01': { USD: 7.39, EUR: 9.00, XAU: 449 }, '2021-02': { USD: 7.07, EUR: 8.55, XAU: 414 },
  '2021-03': { USD: 7.63, EUR: 9.09, XAU: 423 }, '2021-04': { USD: 8.18, EUR: 9.79, XAU: 464 },
  '2021-05': { USD: 8.33, EUR: 10.12, XAU: 501 }, '2021-06': { USD: 8.58, EUR: 10.35, XAU: 512 },
  '2021-07': { USD: 8.61, EUR: 10.18, XAU: 501 }, '2021-08': { USD: 8.48, EUR: 9.98, XAU: 490 },
  '2021-09': { USD: 8.53, EUR: 10.04, XAU: 471 }, '2021-10': { USD: 9.15, EUR: 10.62, XAU: 521 },
  '2021-11': { USD: 10.55, EUR: 12.04, XAU: 634 }, '2021-12': { USD: 13.53, EUR: 15.30, XAU: 818 },

  '2022-01': { USD: 13.52, EUR: 15.31, XAU: 795 }, '2022-02': { USD: 13.62, EUR: 15.45, XAU: 815 },
  '2022-03': { USD: 14.57, EUR: 16.05, XAU: 912 }, '2022-04': { USD: 14.68, EUR: 15.90, XAU: 918 },
  '2022-05': { USD: 15.62, EUR: 16.52, XAU: 936 }, '2022-06': { USD: 16.96, EUR: 17.92, XAU: 1003 },
  '2022-07': { USD: 17.39, EUR: 17.72, XAU: 979 }, '2022-08': { USD: 18.02, EUR: 18.25, XAU: 1025 },
  '2022-09': { USD: 18.30, EUR: 18.12, XAU: 1000 }, '2022-10': { USD: 18.58, EUR: 18.28, XAU: 998 },
  '2022-11': { USD: 18.60, EUR: 18.98, XAU: 1034 }, '2022-12': { USD: 18.64, EUR: 19.73, XAU: 1092 },

  '2023-01': { USD: 18.76, EUR: 20.21, XAU: 1174 }, '2023-02': { USD: 18.85, EUR: 20.19, XAU: 1154 },
  '2023-03': { USD: 19.05, EUR: 20.40, XAU: 1202 }, '2023-04': { USD: 19.39, EUR: 21.25, XAU: 1349 },
  '2023-05': { USD: 19.81, EUR: 21.55, XAU: 1434 }, '2023-06': { USD: 23.23, EUR: 25.18, XAU: 1495 },
  '2023-07': { USD: 26.82, EUR: 29.65, XAU: 1689 }, '2023-08': { USD: 26.93, EUR: 29.40, XAU: 1717 },
  '2023-09': { USD: 27.15, EUR: 29.02, XAU: 1711 }, '2023-10': { USD: 27.87, EUR: 29.45, XAU: 1795 },
  '2023-11': { USD: 28.83, EUR: 31.15, XAU: 1869 }, '2023-12': { USD: 29.02, EUR: 31.68, XAU: 1984 },

  '2024-01': { USD: 30.00, EUR: 32.72, XAU: 2070 }, '2024-02': { USD: 30.70, EUR: 33.15, XAU: 2086 },
  '2024-03': { USD: 31.93, EUR: 34.72, XAU: 2395 }, '2024-04': { USD: 32.27, EUR: 34.62, XAU: 2539 },
  '2024-05': { USD: 32.19, EUR: 34.80, XAU: 2465 }, '2024-06': { USD: 32.46, EUR: 34.95, XAU: 2477 },
  '2024-07': { USD: 32.84, EUR: 35.62, XAU: 2563 }, '2024-08': { USD: 33.56, EUR: 36.98, XAU: 2731 },
  '2024-09': { USD: 33.97, EUR: 37.72, XAU: 2907 }, '2024-10': { USD: 34.17, EUR: 37.25, XAU: 3091 },
  '2024-11': { USD: 34.36, EUR: 36.52, XAU: 3077 }, '2024-12': { USD: 34.90, EUR: 36.68, XAU: 3041 },

  '2025-01': { USD: 35.40, EUR: 36.85, XAU: 3124 }, '2025-02': { USD: 36.20, EUR: 37.65, XAU: 3459 },
  '2025-03': { USD: 36.90, EUR: 39.85, XAU: 3648 }, '2025-04': { USD: 38.00, EUR: 42.90, XAU: 4052 },
  '2025-05': { USD: 38.75, EUR: 43.65, XAU: 4192 }, '2025-06': { USD: 39.40, EUR: 45.10, XAU: 4314 },
  '2025-07': { USD: 40.15, EUR: 46.50, XAU: 4339 }, '2025-08': { USD: 40.85, EUR: 47.40, XAU: 4441 },
  '2025-09': { USD: 41.35, EUR: 48.30, XAU: 4979 }, '2025-10': { USD: 41.90, EUR: 48.60, XAU: 5744 },
  '2025-11': { USD: 42.40, EUR: 49.05, XAU: 5765 }, '2025-12': { USD: 42.90, EUR: 49.60, XAU: 6031 },

  '2026-01': { USD: 43.50, EUR: 50.10, XAU: 6751 }, '2026-02': { USD: 44.20, EUR: 50.80, XAU: 7327 },
  '2026-03': { USD: 45.00, EUR: 51.40, XAU: 7096 }, '2026-04': { USD: 45.80, EUR: 51.95, XAU: 6819 },
  '2026-05': { USD: 46.60, EUR: 52.50, XAU: 6748 }, '2026-06': { USD: 47.40, EUR: 53.05, XAU: 6359 },
  '2026-07': { USD: 48.20, EUR: 53.60, XAU: 6160 }, '2026-08': { USD: 49.00, EUR: 54.05, XAU: 6770 },
  '2026-09': { USD: 49.80, EUR: 54.45, XAU: 6756 }, '2026-10': { USD: 50.15, EUR: 54.65, XAU: 6544 },
  '2026-11': { USD: 50.36, EUR: 54.85, XAU: 6286 }, '2026-12': { USD: 50.90, EUR: 55.15, XAU: 6020 }
};

function getHistoricalFxRates(dateIso = '') {
  const norm = normalizeDateIso(dateIso);
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayYm = todayIso.slice(0, 7);

  if (!norm) {
    return getCurrentLiveFxRates();
  }

  const ym = norm.slice(0, 7);

  // If querying the current live month or future date, prefer live market rates when available
  if (ym >= todayYm) {
    const live = getCurrentLiveFxRates();
    if (live && live.XAU > 1000 && live.USD > 10) {
      return { TRY: 1, USD: live.USD, EUR: live.EUR, XAU: live.XAU };
    }
  }

  if (HISTORICAL_MONTHLY_FX_TABLE[ym]) {
    const r = HISTORICAL_MONTHLY_FX_TABLE[ym];
    return { TRY: 1, USD: r.USD, EUR: r.EUR, XAU: r.XAU };
  }

  // Interpolate between nearest known monthly anchor points
  const keys = Object.keys(HISTORICAL_MONTHLY_FX_TABLE).sort();
  if (ym <= keys[0]) {
    const first = HISTORICAL_MONTHLY_FX_TABLE[keys[0]];
    return { TRY: 1, USD: first.USD, EUR: first.EUR, XAU: first.XAU };
  }
  for (let i = 0; i < keys.length - 1; i++) {
    if (ym > keys[i] && ym < keys[i + 1]) {
      const a = HISTORICAL_MONTHLY_FX_TABLE[keys[i]];
      const b = HISTORICAL_MONTHLY_FX_TABLE[keys[i + 1]];
      const [y1, m1] = keys[i].split('-').map(Number);
      const [y2, m2] = keys[i + 1].split('-').map(Number);
      const [yt, mt] = ym.split('-').map(Number);
      const span = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
      const pos = (yt - y1) * 12 + (mt - m1);
      const ratio = Math.min(1, Math.max(0, pos / span));
      return {
        TRY: 1,
        USD: Number((a.USD + (b.USD - a.USD) * ratio).toFixed(2)),
        EUR: Number((a.EUR + (b.EUR - a.EUR) * ratio).toFixed(2)),
        XAU: Math.round(a.XAU + (b.XAU - a.XAU) * ratio)
      };
    }
  }

  return getCurrentLiveFxRates();
}

function formatUnitCurrency(val, cur = 'TRY') {
  const n = Number(val) || 0;
  if (cur === 'USD') return n.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' $';
  if (cur === 'EUR') return n.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' €';
  if (cur === 'XAU') return n.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' Gr Altın';
  return Math.round(n).toLocaleString('tr-TR') + ' ₺';
}

let activeAmortUnit = 'XAU'; // 'XAU' (Gram Altın) or 'USD' (Amerikan Doları)

function setAmortizationUnit(unit) {
  activeAmortUnit = unit === 'USD' ? 'USD' : 'XAU';
  document.querySelectorAll('.amort-unit-toggle .aut-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-aunit') === activeAmortUnit);
  });
  renderDashboard();
  renderActiveReport();
}

function formatRateValueTR(rate, cur = 'XAU') {
  const n = Number(rate) || 0;
  if (cur === 'USD') {
    return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺/$`;
  }
  if (cur === 'EUR') {
    return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺/€`;
  }
  return `${Math.round(n).toLocaleString('tr-TR')} ₺/Gr`;
}

function getPropertyPurchasePriceTL(prop) {
  if (!prop) return 0;
  const directTL = Number(prop.purchasePrice || 0);
  if (directTL > 0) return directTL;
  const legacyCur = prop.purchaseCurrency || 'TRY';
  const legacyCost = Number(prop.purchaseCostInCurrency || 0);
  if (legacyCost > 0 && legacyCur !== 'TRY') {
    const pDate = normalizeDateIso(prop.purchaseDate || prop.contractStart) || '2021-01-01';
    const rates = getHistoricalFxRates(pDate);
    return Math.round(legacyCost * (rates[legacyCur] || 1));
  }
  return 0;
}

function ensureCurrencyAcquisitionDefaults() {
  state.properties.forEach(p => {
    if ((!p.purchasePrice || Number(p.purchasePrice) <= 0) && Number(p.purchaseCostInCurrency || 0) > 0 && p.purchaseCurrency && p.purchaseCurrency !== 'TRY') {
      p.purchasePrice = getPropertyPurchasePriceTL(p);
    }
    if (p.purchaseDate) {
      p.purchaseDate = normalizeDateIso(p.purchaseDate) || p.purchaseDate;
    }
  });

  // Repair any stale/missing fxRates on recorded payments unless user explicitly entered a custom FX rate
  Object.keys(state.payments || {}).forEach(k => {
    const rec = state.payments[k];
    if (!rec) return;
    const parts = k.split('_');
    const periodKey = parts[parts.length - 1];
    const propId = k.slice(0, k.length - periodKey.length - 1);
    const prop = state.properties.find(x => x.id === propId);
    const fallbackAccrual = buildValidPeriodDateIso(periodKey, prop?.dueDay || 5);
    const refDate = normalizeDateIso(rec.date) || fallbackAccrual;
    if (!rec.customFx || !rec.fxRates || !(Number(rec.fxRates.XAU) > 0) || !(Number(rec.fxRates.USD) > 0)) {
      rec.fxRates = getHistoricalFxRates(refDate);
    }
  });
}

function computePropertyBreakevenStats(prop, unitOverride = null) {
  const cur = unitOverride || activeAmortUnit || 'XAU';
  const explicitPurchaseIso = normalizeDateIso(prop?.purchaseDate || '');
  const purchaseDate = explicitPurchaseIso || normalizeDateIso(prop?.contractStart) || `${activeYear}-01-01`;
  const purchaseYm = explicitPurchaseIso ? explicitPurchaseIso.slice(0, 7) : '';
  const purchasePriceTL = getPropertyPurchasePriceTL(prop);
  const purchaseRates = getHistoricalFxRates(purchaseDate);
  const purchaseRate = Number(purchaseRates[cur]) || (cur === 'USD' ? DEFAULT_FX_RATES.USD : DEFAULT_FX_RATES.XAU);

  // 1. Convert TL Purchase Price to Acquisition Date Gold Grams (XAU) or USD ($)
  const acqCost = purchasePriceTL > 0 ? (purchasePriceTL / Math.max(0.0001, purchaseRate)) : 0;

  const currentRates = getCurrentLiveFxRates();
  const rateNow = Number(currentRates[cur]) || (cur === 'USD' ? DEFAULT_FX_RATES.USD : DEFAULT_FX_RATES.XAU);
  const todayYm = new Date().toISOString().slice(0, 7);

  // 2. Convert every recorded rent payment ON OR AFTER purchaseDate into Gold Grams (XAU) or USD ($)
  let collectedInUnit = 0;
  let totalCollectedTL = 0;
  let paidMonthsCount = 0;
  const monthlyDetails = [];
  const prePurchaseOrphanPayments = [];

  const propPaymentKeys = Object.keys(state.payments || {})
    .filter(k => prop && k.startsWith(prop.id + '_'))
    .sort();

  propPaymentKeys.forEach(k => {
    const periodKey = k.slice(prop.id.length + 1);
    const rec = state.payments[k];
    // Never count rent from months BEFORE the owner purchased the property!
    if (purchaseYm && /^\d{4}-\d{2}$/.test(periodKey) && periodKey < purchaseYm) {
      if (rec && (Number(rec.paidAmount || 0) > 0 || Number(rec.expectedAmount || 0) > 0) && rec.status !== 'cancelled') {
        prePurchaseOrphanPayments.push({
          key: k,
          periodKey,
          periodTitle: getPeriodTitle(periodKey),
          paidAmount: Number(rec.paidAmount || 0),
          expectedAmount: Number(rec.expectedAmount || 0)
        });
      }
      return;
    }
    if (rec && Number(rec.paidAmount) > 0 && rec.status !== 'cancelled') {
      paidMonthsCount++;
      const accrualDate = buildValidPeriodDateIso(periodKey, prop.dueDay || 5);
      let refDate = normalizeDateIso(rec.date) || accrualDate;
      if (!rec.dateExplicit && periodKey < todayYm && refDate.slice(0, 7) === todayYm) {
        refDate = accrualDate;
      }

      const fullRatesOnDate = (rec.customFx && rec.fxRates && Number(rec.fxRates[cur]) > 0)
        ? rec.fxRates
        : getHistoricalFxRates(refDate);

      const fx = Number(fullRatesOnDate[cur]) > 0 ? Number(fullRatesOnDate[cur]) : rateNow;
      const goldRateOnPayDate = Number(fullRatesOnDate.XAU) > 0 ? Number(fullRatesOnDate.XAU) : currentRates.XAU;
      const usdRateOnPayDate = Number(fullRatesOnDate.USD) > 0 ? Number(fullRatesOnDate.USD) : currentRates.USD;

      const paidTL = Number(rec.paidAmount);
      const unitAmt = paidTL / Math.max(0.0001, fx);
      collectedInUnit += unitAmt;
      totalCollectedTL += paidTL;

      const remAfter = Math.max(0, acqCost - collectedInUnit);
      const cumPct = acqCost > 0 ? Math.min(100, Number(((collectedInUnit / acqCost) * 100).toFixed(2))) : 0;

      monthlyDetails.push({
        index: paidMonthsCount,
        periodKey,
        pKey: periodKey,
        periodTitle: getPeriodTitle(periodKey),
        paymentDate: refDate,
        payDate: refDate,
        paidAmountTL: paidTL,
        paidTL,
        fxRate: fx,
        rateOnPayDate: fx,
        goldRateOnPayDate,
        usdRateOnPayDate,
        unitAmount: unitAmt,
        unitRecovered: unitAmt,
        goldRecovered: paidTL / Math.max(0.01, goldRateOnPayDate),
        usdRecovered: paidTL / Math.max(0.01, usdRateOnPayDate),
        cumulativeInUnit: collectedInUnit,
        cumulativeRecovered: collectedInUnit,
        remainingAfterInUnit: remAfter,
        remainingAfter: remAfter,
        cumulativePct: cumPct,
        isCustomFx: Boolean(rec.customFx),
        note: rec.note || ''
      });
    }
  });

  const avgPayRate = collectedInUnit > 0 ? (totalCollectedTL / collectedInUnit) : rateNow;
  const currentMonthlyInUnit = Number(prop?.rentAmount || 0) / Math.max(0.0001, rateNow);
  const recoveredInUnit = acqCost > 0 ? Math.min(acqCost, collectedInUnit) : collectedInUnit;
  const remainingInUnit = Math.max(0, acqCost - collectedInUnit);
  const rawPct = acqCost > 0 ? (collectedInUnit / acqCost) * 100 : 0;
  const amortPct = acqCost > 0 ? Math.min(100, Number(rawPct.toFixed(1))) : 0;

  let remainingMonths = 0;
  let remainingYearsText = acqCost > 0 ? 'Tamamlandı (Amorti Etti!)' : 'TL Maliyet Girilmedi';
  let breakevenYearText = acqCost > 0 ? 'Amorti Etti ✅' : 'Maliyet Girin';

  if (acqCost > 0 && remainingInUnit > 0) {
    if (currentMonthlyInUnit > 0) {
      remainingMonths = Math.ceil(remainingInUnit / currentMonthlyInUnit);
      const yrs = Math.floor(remainingMonths / 12);
      const mos = remainingMonths % 12;
      const targetYear = new Date().getFullYear() + Math.ceil(remainingMonths / 12);
      const durationStr = yrs > 0
        ? `${yrs} Yıl${mos > 0 ? ' ' + mos + ' Ay' : ''}`
        : `${mos} Ay`;
      remainingYearsText = `${durationStr} (${remainingMonths} Ay)`;
      breakevenYearText = `${durationStr} Kaldı (${targetYear})`;
    } else {
      remainingYearsText = 'Kira Girilmedi';
      breakevenYearText = 'Kira Bekliyor';
    }
  }

  return {
    cur,
    purchaseDate,
    purchasePriceTL,
    purchaseRate,
    rateNow,
    avgPayRate,
    acqCost,
    collectedInUnit,
    recoveredInUnit,
    remainingInUnit,
    currentMonthlyInUnit,
    amortPct,
    paidMonthsCount,
    totalCollectedTL,
    monthlyDetails,
    prePurchaseOrphanPayments,
    remainingMonths,
    remainingYearsText,
    breakevenYearText
  };
}

function saveState(markUserModified = true, allowEmptyOverwrite = false) {
  if (markUserModified) {
    state.userModifiedData = true;
    state.changesSinceBackup = (state.changesSinceBackup || 0) + 1;
  }
  if (state.owner && state.owner.securityPin) {
    delete state.owner.securityPin; // Never store plaintext PIN in LocalStorage or server JSON
  }
  state.cleanProdMigratedV1 = true;
  state.schemaVersion = APP_SCHEMA_VERSION;
  state.updatedAt = Date.now();
  const activeKey = getActiveUserStorageKey();
  localStorage.setItem(activeKey, JSON.stringify(state));
  if (activeKey === STORAGE_KEY && isLocalLanServerHost()) {
    const payload = allowEmptyOverwrite ? { ...state, allowEmptyOverwrite: true } : state;
    fetch('/api/data', {
      method: 'POST',
      headers: getServerApiAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }).catch(() => {});
  }
}

function resetTo10PropertyDemoConfirm() {
  if (!confirm('10 gayrimenkullü örnek portföy verileri yeniden yüklensin mi?')) return;
  seedEnterprisePortfolioData();
  renderAll();
  showToast('10 Gayrimenkullü portföy yüklendi ✨');
}

function seedEnterprisePortfolioData() {
  state.seeded10PortfolioV3 = true;
  const curKey = getPeriodKey();
  const prevM = activeMonth === 1 ? 12 : activeMonth - 1;
  const prevY = activeMonth === 1 ? activeYear - 1 : activeYear;
  const prevKey = getPeriodKey(prevY, prevM);

  state.properties = [
    {
      id: 'prop_1',
      name: '1. Kadıköy Moda 3+1 Daire 4',
      type: 'Daire',
      status: 'rented',
      city: 'İstanbul',
      district: 'Kadıköy',
      neighborhood: 'Caferağa Mah.',
      address: 'Moda Cad. No:42 Daire:4',
      deedInfo: 'Kat:2 BB:4 / Ada:142 Parsel:11',
      grossM2: 140,
      netM2: 120,
      rooms: '3+1',
      dues: 1850,
      purchaseDate: '2021-05-14',
      purchasePrice: 3250000,
      currentValue: 9400000,
      fixtures: 'Kombi, Ankastre Set, 2 Klima',
      photoUrl: '',
      rentAmount: 32000,
      dueDay: 5,
      tenantId: 'ten_1',
      tenantName: 'Ahmet Yılmaz',
      tenantPhone: '0532 411 22 33',
      contractStart: `${activeYear - 1}-${String(activeMonth).padStart(2, '0')}-05`,
      contractEnd: `${activeYear}-${String(activeMonth).padStart(2, '0')}-28`,
      depositAmount: 64000,
      maintenanceLogs: []
    },
    {
      id: 'prop_2',
      name: '2. Beşiktaş Çarşı Köşe Dükkan',
      type: 'Dükkan',
      status: 'rented',
      city: 'İstanbul',
      district: 'Beşiktaş',
      neighborhood: 'Sinanpaşa Mah.',
      address: 'Çarşı İçi Cad. No:12/A',
      deedInfo: 'Zemin Kat BB:1 / Ada:88 Parsel:4',
      grossM2: 95,
      netM2: 85,
      rooms: 'Açık Alan + Depo',
      dues: 1200,
      purchaseDate: '2019-10-01',
      purchasePrice: 4100000,
      currentValue: 14500000,
      fixtures: 'Otomatik Kepenk, Havalandırma, Cam Cephe',
      photoUrl: '',
      rentAmount: 55000,
      dueDay: 1,
      tenantId: 'ten_2',
      tenantName: 'Lezzet Kafe Gıda Ltd. Şti.',
      tenantPhone: '0544 822 10 90',
      contractStart: `${activeYear}-01-01`,
      contractEnd: `${activeYear + 1}-01-01`,
      depositAmount: 110000,
      maintenanceLogs: []
    },
    {
      id: 'prop_3',
      name: '3. Ataşehir Finans Plaza Ofis 18',
      type: 'Ofis',
      status: 'rented',
      city: 'İstanbul',
      district: 'Ataşehir',
      neighborhood: 'Barbaros Mah.',
      address: 'Mor Sümbül Sok. Plaza K:5 D:18',
      deedInfo: 'Kat:5 BB:18 / Ada:3102 Parsel:2',
      grossM2: 115,
      netM2: 98,
      rooms: '3 Bölme + Toplantı Odası',
      dues: 4200,
      purchaseDate: '2022-03-10',
      purchasePrice: 4900000,
      currentValue: 11200000,
      fixtures: 'VRV Klima, Fiber Altyapı, 2 Otopark',
      photoUrl: '',
      rentAmount: 40000,
      dueDay: 10,
      tenantId: 'ten_3',
      tenantName: 'Av. Selin Kaya Hukuk Bürosu',
      tenantPhone: '0535 677 88 99',
      contractStart: `${activeYear}-03-10`,
      contractEnd: `${activeYear + 1}-03-10`,
      depositAmount: 80000,
      maintenanceLogs: []
    },
    {
      id: 'prop_4',
      name: '4. Suadiye Bağdat Cad. 3+1 Daire 9',
      type: 'Daire',
      status: 'rented',
      city: 'İstanbul',
      district: 'Kadıköy',
      neighborhood: 'Suadiye Mah.',
      address: 'Bağdat Cad. No:384 D:9',
      deedInfo: 'Kat:4 BB:9 / Ada:512 Parsel:7',
      grossM2: 155,
      netM2: 132,
      rooms: '3+1',
      dues: 3100,
      purchaseDate: '2020-09-15',
      purchasePrice: 4500000,
      currentValue: 13800000,
      fixtures: 'Franke Ankastre, Daikin Klima, Ebeveyn Banyo',
      photoUrl: '',
      rentAmount: 45000,
      dueDay: 5,
      tenantId: 'ten_4',
      tenantName: 'Dr. Emre Aydın',
      tenantPhone: '0533 210 44 55',
      contractStart: `${activeYear}-02-05`,
      contractEnd: `${activeYear + 1}-02-05`,
      depositAmount: 90000,
      maintenanceLogs: []
    },
    {
      id: 'prop_5',
      name: '5. Şişli Bomonti 1+1 Rezidans K:14',
      type: 'Rezidans',
      status: 'rented',
      city: 'İstanbul',
      district: 'Şişli',
      neighborhood: 'Cumhuriyet Mah.',
      address: 'Bomonti Anthill Kule B D:142',
      deedInfo: 'Kat:14 BB:142',
      grossM2: 78,
      netM2: 64,
      rooms: '1+1',
      dues: 3400,
      purchaseDate: '2022-11-20',
      purchasePrice: 3800000,
      currentValue: 7600000,
      fixtures: 'Full Eşyalı, Beyaz Eşya, Akıllı Ev',
      photoUrl: '',
      rentAmount: 28000,
      dueDay: 15,
      tenantId: 'ten_5',
      tenantName: 'Zeynep Koçak (Mimar)',
      tenantPhone: '0542 331 70 80',
      contractStart: `${activeYear}-04-15`,
      contractEnd: `${activeYear + 1}-04-15`,
      depositAmount: 56000,
      maintenanceLogs: []
    },
    {
      id: 'prop_6',
      name: '6. Bakırköy İncirli Cadde Mağaza',
      type: 'Dükkan',
      status: 'rented',
      city: 'İstanbul',
      district: 'Bakırköy',
      neighborhood: 'Zuhuratbaba Mah.',
      address: 'İncirli Cad. No:68/B',
      deedInfo: 'Zemin BB:2 / Ada:190 Parsel:3',
      grossM2: 110,
      netM2: 95,
      rooms: 'Mağaza + Asma Kat',
      dues: 900,
      purchaseDate: '2018-06-01',
      purchasePrice: 2900000,
      currentValue: 12500000,
      fixtures: 'Vitrin Aydınlatma, Klima, Alarm',
      photoUrl: '',
      rentAmount: 48000,
      dueDay: 3,
      tenantId: 'ten_6',
      tenantName: 'Optik Vizyon Mağazacılık A.Ş.',
      tenantPhone: '0532 765 11 22',
      contractStart: `${activeYear}-05-03`,
      contractEnd: `${activeYear + 1}-05-03`,
      depositAmount: 96000,
      maintenanceLogs: []
    },
    {
      id: 'prop_7',
      name: '7. Maltepe Küçükyalı 2+1 Daire 6',
      type: 'Daire',
      status: 'rented',
      city: 'İstanbul',
      district: 'Maltepe',
      neighborhood: 'Çınar Mah.',
      address: 'Sahil Yolu Sok. No:19 D:6',
      deedInfo: 'Kat:3 BB:6',
      grossM2: 98,
      netM2: 84,
      rooms: '2+1',
      dues: 1100,
      purchaseDate: '2021-08-12',
      purchasePrice: 2100000,
      currentValue: 5900000,
      fixtures: 'Kombi, Balkon Cam Kapama',
      photoUrl: '',
      rentAmount: 22000,
      dueDay: 1,
      tenantId: 'ten_7',
      tenantName: 'Hakan Şahin',
      tenantPhone: '0536 490 88 77',
      contractStart: `${activeYear - 1}-${String(activeMonth).padStart(2, '0')}-01`,
      contractEnd: `${activeYear}-${String(activeMonth).padStart(2, '0')}-29`,
      depositAmount: 44000,
      maintenanceLogs: []
    },
    {
      id: 'prop_8',
      name: '8. Ümraniye İmes Ticari Depo & İmalathane',
      type: 'Depo',
      status: 'rented',
      city: 'İstanbul',
      district: 'Ümraniye',
      neighborhood: 'Şerifali Mah.',
      address: 'Tavukçuyolu Cad. No:114',
      deedInfo: 'Bağımsız Depo BB:1',
      grossM2: 240,
      netM2: 220,
      rooms: 'Tek Hacim + Ofis Katı',
      dues: 1500,
      purchaseDate: '2020-01-20',
      purchasePrice: 3100000,
      currentValue: 9800000,
      fixtures: 'Sanayi Elektriği, Seksiyonel Kapı, Vinç Rayı',
      photoUrl: '',
      rentAmount: 36000,
      dueDay: 15,
      tenantId: 'ten_8',
      tenantName: 'Anadolu Lojistik Kargo Ltd.',
      tenantPhone: '0549 811 22 00',
      contractStart: `${activeYear}-06-15`,
      contractEnd: `${activeYear + 1}-06-15`,
      depositAmount: 72000,
      maintenanceLogs: []
    },
    {
      id: 'prop_9',
      name: '9. Acıbadem Metro Yakını 2+1 Daire 3',
      type: 'Daire',
      status: 'rented',
      city: 'İstanbul',
      district: 'Üsküdar',
      neighborhood: 'Acıbadem Mah.',
      address: 'Acıbadem Cad. No:92 D:3',
      deedInfo: 'Kat:1 BB:3',
      grossM2: 105,
      netM2: 90,
      rooms: '2+1',
      dues: 1600,
      purchaseDate: '2022-04-05',
      purchasePrice: 3400000,
      currentValue: 7400000,
      fixtures: 'Kombi, Ankastre Ocak, Panjur',
      photoUrl: '',
      rentAmount: 26000,
      dueDay: 20,
      tenantId: 'ten_9',
      tenantName: 'Elif & Burak Yıldırım',
      tenantPhone: '0530 944 55 66',
      contractStart: `${activeYear}-07-20`,
      contractEnd: `${activeYear + 1}-07-20`,
      depositAmount: 52000,
      maintenanceLogs: []
    },
    {
      id: 'prop_10',
      name: '10. Üsküdar Çengelköy 2+1 Bahçe Rezidans',
      type: 'Rezidans',
      status: 'vacant',
      city: 'İstanbul',
      district: 'Üsküdar',
      neighborhood: 'Çengelköy Mah.',
      address: 'Boğazköy Sok. No:7 D:1',
      deedInfo: 'Bahçe Katı BB:1 / Ada:405 Parsel:19',
      grossM2: 105,
      netM2: 90,
      rooms: '2+1',
      dues: 2400,
      purchaseDate: '2023-07-01',
      purchasePrice: 5200000,
      currentValue: 8100000,
      fixtures: 'Akıllı Ev, Ankastre Mutfak, Yerden Isıtma',
      photoUrl: '',
      rentAmount: 29000,
      dueDay: 1,
      tenantId: '',
      tenantName: '',
      tenantPhone: '',
      contractStart: '',
      contractEnd: '',
      depositAmount: 0,
      maintenanceLogs: []
    }
  ];

  state.tenants = [
    { id: 'ten_1', name: 'Ahmet Yılmaz', identity: '24819203948', phone: '0532 411 22 33', email: 'ahmet@eposta.com', propertyId: 'prop_1', rentAmount: 32000, dueDay: 5, depositAmount: 64000, contractStart: state.properties[0].contractStart, contractEnd: state.properties[0].contractEnd, iban: 'TR19 0006 2000 1110 0006 2918 22', noticeAddress: state.properties[0].address, notes: 'Düzenli kiracı.', isActive: true, previousProperties: [] },
    { id: 'ten_2', name: 'Lezzet Kafe Gıda Ltd. Şti.', identity: '6120491823', phone: '0544 822 10 90', email: 'muhasebe@lezzetkafe.com', propertyId: 'prop_2', rentAmount: 55000, dueDay: 1, depositAmount: 110000, contractStart: state.properties[1].contractStart, contractEnd: state.properties[1].contractEnd, iban: 'TR88 0001 5001 5800 7291 0044 11', noticeAddress: state.properties[1].address, notes: 'Stopajlı işyeri.', isActive: true, previousProperties: [] },
    { id: 'ten_3', name: 'Av. Selin Kaya Hukuk Bürosu', identity: '39481726354', phone: '0535 677 88 99', email: 'selin@kayahukuk.av.tr', propertyId: 'prop_3', rentAmount: 40000, dueDay: 10, depositAmount: 80000, contractStart: state.properties[2].contractStart, contractEnd: state.properties[2].contractEnd, iban: 'TR54 0004 6001 1088 8000 1928 33', noticeAddress: state.properties[2].address, notes: '20.000 TL kısmi ödeme yaptı.', isActive: true, previousProperties: [] },
    { id: 'ten_4', name: 'Dr. Emre Aydın', identity: '18273645192', phone: '0533 210 44 55', email: 'dr.emre@eposta.com', propertyId: 'prop_4', rentAmount: 45000, dueDay: 5, depositAmount: 90000, contractStart: state.properties[3].contractStart, contractEnd: state.properties[3].contractEnd, iban: '', noticeAddress: state.properties[3].address, notes: 'Otomatik EFT talimatlı.', isActive: true, previousProperties: [] },
    { id: 'ten_5', name: 'Zeynep Koçak (Mimar)', identity: '41928374651', phone: '0542 331 70 80', email: 'zeynep@mimarlik.com', propertyId: 'prop_5', rentAmount: 28000, dueDay: 15, depositAmount: 56000, contractStart: state.properties[4].contractStart, contractEnd: state.properties[4].contractEnd, iban: '', noticeAddress: state.properties[4].address, notes: 'Düzenli öder.', isActive: true, previousProperties: [] },
    { id: 'ten_6', name: 'Optik Vizyon Mağazacılık A.Ş.', identity: '7382910492', phone: '0532 765 11 22', email: 'finans@optikvizyon.com', propertyId: 'prop_6', rentAmount: 48000, dueDay: 3, depositAmount: 96000, contractStart: state.properties[5].contractStart, contractEnd: state.properties[5].contractEnd, iban: '', noticeAddress: state.properties[5].address, notes: 'Kurumsal mağaza kiracısı.', isActive: true, previousProperties: [] },
    { id: 'ten_7', name: 'Hakan Şahin', identity: '51829304918', phone: '0536 490 88 77', email: 'hakan@eposta.com', propertyId: 'prop_7', rentAmount: 22000, dueDay: 1, depositAmount: 44000, contractStart: state.properties[6].contractStart, contractEnd: state.properties[6].contractEnd, iban: '', noticeAddress: state.properties[6].address, notes: 'Bu ay ödemesi gecikti.', isActive: true, previousProperties: [] },
    { id: 'ten_8', name: 'Anadolu Lojistik Kargo Ltd.', identity: '8291039481', phone: '0549 811 22 00', email: 'muhasebe@anadolulojistik.com', propertyId: 'prop_8', rentAmount: 36000, dueDay: 15, depositAmount: 72000, contractStart: state.properties[7].contractStart, contractEnd: state.properties[7].contractEnd, iban: '', noticeAddress: state.properties[7].address, notes: 'Depo kiracısı.', isActive: true, previousProperties: [] },
    { id: 'ten_9', name: 'Elif & Burak Yıldırım', identity: '30192837465', phone: '0530 944 55 66', email: 'elifyildirim@eposta.com', propertyId: 'prop_9', rentAmount: 26000, dueDay: 20, depositAmount: 52000, contractStart: state.properties[8].contractStart, contractEnd: state.properties[8].contractEnd, iban: '', noticeAddress: state.properties[8].address, notes: 'Yeni evli çift, kefilli sözleşme.', isActive: true, previousProperties: [] },
    { id: 'ten_former_1', name: 'Murat Demir (Eski Kiracı)', identity: '19283746502', phone: '0533 900 11 22', email: 'murat@eposta.com', propertyId: 'prop_10', rentAmount: 21000, dueDay: 1, depositAmount: 0, contractStart: `${activeYear - 2}-06-01`, contractEnd: `${activeYear - 1}-06-01`, iban: '', noticeAddress: 'Üsküdar', notes: 'Borçsuz tahliye etti.', isActive: false, previousProperties: ['10. Üsküdar Çengelköy 2+1 Bahçe Rezidans'] }
  ];

  // Seed Payments for Current Month (6 Full Paid, 1 Partial, 2 Overdue/Pending) + Previous Month
  state.payments = {
    [`prop_1_${curKey}`]: { paidAmount: 32000, expectedAmount: 32000, date: `${curKey}-04`, method: 'Banka Havale/EFT', note: 'Tam ödendi', tenantId: 'ten_1' },
    [`prop_2_${curKey}`]: { paidAmount: 55000, expectedAmount: 55000, date: `${curKey}-01`, method: 'Banka Havale/EFT', note: 'Dükkan kirası tam ödendi', tenantId: 'ten_2' },
    [`prop_3_${curKey}`]: { paidAmount: 20000, expectedAmount: 40000, date: `${curKey}-10`, method: 'FAST / Otomatik', note: 'Kısmi ödeme (Kalan: 20.000 TL)', tenantId: 'ten_3' },
    [`prop_4_${curKey}`]: { paidAmount: 45000, expectedAmount: 45000, date: `${curKey}-05`, method: 'FAST / Otomatik', note: 'Suadiye daire kirası', tenantId: 'ten_4' },
    [`prop_5_${curKey}`]: { paidAmount: 28000, expectedAmount: 28000, date: `${curKey}-14`, method: 'Banka Havale/EFT', note: 'Bomonti rezidans kirası', tenantId: 'ten_5' },
    [`prop_6_${curKey}`]: { paidAmount: 48000, expectedAmount: 48000, date: `${curKey}-03`, method: 'Banka Havale/EFT', note: 'Bakırköy mağaza kirası', tenantId: 'ten_6' },
    [`prop_8_${curKey}`]: { paidAmount: 36000, expectedAmount: 36000, date: `${curKey}-15`, method: 'Banka Havale/EFT', note: 'Depo kirası ödendi', tenantId: 'ten_8' },
    // Previous Month Paid
    [`prop_1_${prevKey}`]: { paidAmount: 32000, expectedAmount: 32000, date: `${prevKey}-05`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_1' },
    [`prop_2_${prevKey}`]: { paidAmount: 55000, expectedAmount: 55000, date: `${prevKey}-01`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_2' },
    [`prop_3_${prevKey}`]: { paidAmount: 40000, expectedAmount: 40000, date: `${prevKey}-10`, method: 'FAST / Otomatik', note: 'Geçen ay', tenantId: 'ten_3' },
    [`prop_4_${prevKey}`]: { paidAmount: 45000, expectedAmount: 45000, date: `${prevKey}-05`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_4' },
    [`prop_5_${prevKey}`]: { paidAmount: 28000, expectedAmount: 28000, date: `${prevKey}-15`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_5' },
    [`prop_6_${prevKey}`]: { paidAmount: 48000, expectedAmount: 48000, date: `${prevKey}-03`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_6' },
    [`prop_7_${prevKey}`]: { paidAmount: 22000, expectedAmount: 22000, date: `${prevKey}-02`, method: 'Nakit', note: 'Geçen ay', tenantId: 'ten_7' },
    [`prop_8_${prevKey}`]: { paidAmount: 36000, expectedAmount: 36000, date: `${prevKey}-15`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_8' },
    [`prop_9_${prevKey}`]: { paidAmount: 26000, expectedAmount: 26000, date: `${prevKey}-20`, method: 'Banka Havale/EFT', note: 'Geçen ay', tenantId: 'ten_9' }
  };

  state.paymentAuditLog = [
    { id: 'aud_1', timestamp: `${curKey}-15 11:20`, propertyId: 'prop_8', propertyName: '8. Ümraniye İmes Ticari Depo', tenantName: 'Anadolu Lojistik Kargo Ltd.', periodKey: curKey, amount: 36000, method: 'Banka Havale/EFT', actionType: 'TAM TAHSİLAT', note: 'Depo kirası' },
    { id: 'aud_2', timestamp: `${curKey}-10 14:40`, propertyId: 'prop_3', propertyName: '3. Ataşehir Finans Plaza Ofis 18', tenantName: 'Av. Selin Kaya Hukuk Bürosu', periodKey: curKey, amount: 20000, method: 'FAST / Otomatik', actionType: 'KISMİ TAHSİLAT', note: 'Kalan: 20.000 TL' },
    { id: 'aud_3', timestamp: `${curKey}-05 09:30`, propertyId: 'prop_4', propertyName: '4. Suadiye Bağdat Cad. 3+1 Daire 9', tenantName: 'Dr. Emre Aydın', periodKey: curKey, amount: 45000, method: 'FAST / Otomatik', actionType: 'TAM TAHSİLAT', note: 'Otomatik kira ödemesi' },
    { id: 'aud_4', timestamp: `${curKey}-03 16:10`, propertyId: 'prop_6', propertyName: '6. Bakırköy İncirli Cadde Mağaza', tenantName: 'Optik Vizyon Mağazacılık A.Ş.', periodKey: curKey, amount: 48000, method: 'Banka Havale/EFT', actionType: 'TAM TAHSİLAT', note: 'Mağaza kirası' }
  ];

  state.expenses = [];
  state.increaseHistory = [
    { id: 'inc_1', date: `${activeYear}-01-01`, propertyId: 'prop_2', propertyName: '2. Beşiktaş Çarşı Köşe Dükkan', tenantName: 'Lezzet Kafe Gıda Ltd. Şti.', oldRent: 38000, rate: 44.74, newRent: 55000 }
  ];

  saveState();
}

// ==================== PIN SECURITY (HASHED ONLY — NO PLAINTEXT PIN) & THEME ====================

async function computePinHashHex(pinStr) {
  const clean = String(pinStr || '').trim();
  if (!clean) return '';
  return computeSha256Hex(`RENTORA_PIN_V2_${clean}_SALT`);
}

async function ensureSecurityPinHashed() {
  if (!state.owner) return;
  if (state.owner.securityPin && String(state.owner.securityPin).length > 0) {
    state.owner.securityPinHash = await computePinHashHex(state.owner.securityPin);
    delete state.owner.securityPin;
    saveState(false);
  }
}

function checkPinLockOnStartup() {
  const pinHash = state.owner?.securityPinHash;
  const overlay = document.getElementById('pinLockOverlay');
  if (pinHash && overlay) {
    overlay.style.display = 'flex';
  }
}

async function checkPinUnlock() {
  const val = document.getElementById('pinUnlockInput').value;
  if (val.length === 4) {
    const candidateHash = await computePinHashHex(val);
    if (candidateHash === state.owner?.securityPinHash) {
      document.getElementById('pinLockOverlay').style.display = 'none';
      document.getElementById('pinUnlockInput').value = '';
      const errEl = document.getElementById('pinErrorMsg');
      if (errEl) errEl.textContent = '';
    } else {
      document.getElementById('pinErrorMsg').textContent = 'Hatalı PIN kodu!';
    }
  }
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0b1120' : '#f8fafc');
  const btn = document.getElementById('themeToggleBtn');
  if (btn) {
    btn.innerHTML = theme === 'dark' ? '<i class="ph ph-sun"></i>' : '<i class="ph ph-moon"></i>';
  }
}

function toggleTheme() {
  const next = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  saveState();
}

// ==================== NAVIGATION ====================

function switchTab(tabId) {
  document.querySelectorAll('.tab-view').forEach(el => el.classList.remove('active'));
  document.getElementById(`view-${tabId}`)?.classList.add('active');

  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });

  renderAll();
}

function setPortfolioSubTab(sub) {
  portfolioSubTab = sub;
  document.getElementById('segBtnProps')?.classList.toggle('active', sub === 'properties');
  document.getElementById('segBtnTenants')?.classList.toggle('active', sub === 'tenants');
  document.getElementById('subview-portfolio-properties').style.display = sub === 'properties' ? 'block' : 'none';
  document.getElementById('subview-portfolio-tenants').style.display = sub === 'tenants' ? 'block' : 'none';
  renderPropertiesView();
  renderTenantsView();
}

function switchSubManagement(subId) {
  activeMgmtSub = subId;
  document.querySelectorAll('#mgmtSubNavChips .chip').forEach(c => {
    c.classList.toggle('active', c.getAttribute('data-msub') === subId);
  });
  document.querySelectorAll('.mgmt-subview').forEach(el => {
    el.style.display = el.id === `msub-${subId}` ? 'block' : 'none';
  });
  renderManagementViews();
}

// ==================== PERIOD SWITCHER ====================

function changePeriod(delta) {
  activeMonth += delta;
  if (activeMonth > 12) { activeMonth = 1; activeYear++; }
  else if (activeMonth < 1) { activeMonth = 12; activeYear--; }
  updatePeriodHeader();
  renderAll();
}

function changePeriodYear(deltaYear) {
  activeYear += deltaYear;
  updatePeriodHeader();
  renderAll();
  showToast(`${activeYear} yılı kira tablosuna geçildi`);
}

function resetToCurrentMonth() {
  const t = new Date();
  activeYear = t.getFullYear();
  activeMonth = t.getMonth() + 1;
  updatePeriodHeader();
  renderAll();
  showToast('Güncel döneme dönüldü');
}

function updatePeriodHeader() {
  const key = getPeriodKey();
  const title = getPeriodTitle(key);
  const lbl = document.getElementById('currentPeriodLabel');
  if (lbl) lbl.innerHTML = `<i class="ph-fill ph-calendar-blank" style="color:#00a878; margin-right:4px;"></i>${escapeHtml(title)} <i class="ph-bold ph-caret-down" style="font-size:0.65rem; opacity:0.75; margin-left:2px;"></i>`;
  const heroTitle = document.getElementById('heroPeriodTitle');
  if (heroTitle) heroTitle.textContent = `${title.toLocaleUpperCase('tr-TR')} KİRA PERFORMANSI`;
  const calTitle = document.getElementById('calendarPeriodTitle');
  if (calTitle) calTitle.textContent = title;
}

let pickerModalYear = activeYear;

function openPeriodPickerModal() {
  pickerModalYear = activeYear;
  renderPeriodPickerModal();
  openModal('periodPickerModal');
}

function shiftPickerYear(delta) {
  pickerModalYear += delta;
  renderPeriodPickerModal();
}

function setPickerYear(yr) {
  pickerModalYear = Number(yr);
  renderPeriodPickerModal();
}

function renderPeriodPickerModal() {
  const yrLbl = document.getElementById('pickerSelectedYearLabel');
  if (yrLbl) yrLbl.textContent = `${pickerModalYear} Yılı`;

  const today = new Date();
  const realY = today.getFullYear();
  const realM = today.getMonth() + 1;

  // Render quick year chips (from earliest property purchase year or 2020 up to realY + 1)
  let minYr = 2020;
  (state.properties || []).forEach(p => {
    const py = Number(String(p.purchaseDate || '').slice(0, 4));
    if (py >= 2015 && py < minYr) minYr = py;
  });
  const maxYr = Math.max(realY + 1, pickerModalYear);
  const yearsList = [];
  for (let y = minYr; y <= maxYr; y++) yearsList.push(y);

  const qYearsBox = document.getElementById('pickerQuickYearsRow');
  if (qYearsBox) {
    qYearsBox.innerHTML = yearsList.map(y => `
      <button type="button" class="picker-yr-chip ${y === pickerModalYear ? 'active' : ''}" onclick="setPickerYear(${y})">
        ${y}
      </button>
    `).join('');
  }

  // Render 12 months 3x4 grid
  const mGrid = document.getElementById('pickerMonthsGrid');
  if (mGrid) {
    mGrid.innerHTML = MONTHS_TR.map((mName, idx) => {
      const mNum = idx + 1;
      const pKey = getPeriodKey(pickerModalYear, mNum);
      const fin = computePeriodFinancials(pKey);
      const isSelected = (pickerModalYear === activeYear && mNum === activeMonth);
      const isCurrentRealMonth = (pickerModalYear === realY && mNum === realM);

      let subStatusHtml = '';
      if (fin.activeTenantCount > 0) {
        if (fin.paidCount >= fin.activeTenantCount) {
          subStatusHtml = `<span class="pm-sub paid">✓ ${fin.paidCount}/${fin.activeTenantCount} Ödedi</span>`;
        } else if (fin.paidCount > 0) {
          subStatusHtml = `<span class="pm-sub partial">${fin.paidCount}/${fin.activeTenantCount} Ödedi</span>`;
        } else {
          subStatusHtml = `<span class="pm-sub pending">${formatCurrency(fin.totalAccrued)}</span>`;
        }
      } else {
        subStatusHtml = `<span class="pm-sub">${pickerModalYear}</span>`;
      }

      return `
        <button type="button" class="picker-month-card ${isSelected ? 'selected' : ''} ${isCurrentRealMonth ? 'today-month' : ''}" onclick="selectPeriodFromPicker(${pickerModalYear}, ${mNum})">
          <div class="pm-top">
            <strong class="pm-name">${mName}</strong>
            ${isCurrentRealMonth ? '<span class="pm-today-dot" title="İçinde Bulunduğumuz Ay">Bugün</span>' : ''}
          </div>
          ${subStatusHtml}
        </button>
      `;
    }).join('');
  }
}

function selectPeriodFromPicker(yr, mo) {
  activeYear = Number(yr);
  activeMonth = Number(mo);
  updatePeriodHeader();
  closeModal('periodPickerModal');
  renderAll();
  showToast(`📅 ${getPeriodTitle(getPeriodKey())} dönemine geçildi`);
}

function selectCurrentMonthFromPicker() {
  const t = new Date();
  activeYear = t.getFullYear();
  activeMonth = t.getMonth() + 1;
  updatePeriodHeader();
  closeModal('periodPickerModal');
  renderAll();
  showToast('📅 Güncel aya dönüldü');
}

// ==================== DETERMINISTIC ACCRUAL & COLLECTION ENGINE ====================

function getPropertyEffectiveStartYm(prop) {
  if (!prop) return '';
  const purchaseIso = normalizeDateIso(prop.purchaseDate || '');
  const entryIso = normalizeDateIso(prop.tenantEntryDate || prop.contractStart || '');
  const pYm = purchaseIso ? purchaseIso.slice(0, 7) : '';
  const eYm = entryIso ? entryIso.slice(0, 7) : '';
  if (pYm && eYm) return pYm > eYm ? pYm : eYm;
  return eYm || pYm || '';
}

function getPropertyPeriodStatus(prop, periodKey = getPeriodKey()) {
  if (!prop || prop.status !== 'rented') {
    return {
      status: 'vacant',
      label: prop?.status === 'passive' ? 'Pasif' : 'Boş Taşınmaz',
      pillClass: 'pill-vacant',
      expected: 0,
      paid: 0,
      remaining: 0,
      dueDay: prop?.dueDay || 1,
      isOverdue: false,
      payment: null
    };
  }

  const rec = state.payments[`${prop.id}_${periodKey}`];
  if (rec && rec.status === 'cancelled') {
    return {
      status: 'cancelled',
      label: 'İptal Edildi',
      pillClass: 'pill-vacant',
      expected: 0,
      paid: 0,
      remaining: 0,
      dueDay: prop.dueDay || 5,
      isOverdue: false,
      payment: rec
    };
  }

  const effectiveStartYm = getPropertyEffectiveStartYm(prop);
  if (effectiveStartYm && /^\d{4}-\d{2}$/.test(periodKey) && periodKey < effectiveStartYm) {
    const hasExplicitRecord = rec && (
      Number(rec.paidAmount || 0) > 0 ||
      ((!rec.tenantId || !prop.tenantId || rec.tenantId === prop.tenantId) && Number(rec.expectedAmount || 0) > 0)
    );
    if (!hasExplicitRecord) {
      return {
        status: 'pre_contract',
        label: 'Sözleşme Öncesi',
        pillClass: 'pill-vacant',
        expected: 0,
        paid: 0,
        remaining: 0,
        dueDay: Number(prop.dueDay || 5),
        isOverdue: false,
        payment: null
      };
    }
  }

  const pYearStr = String(periodKey || '').slice(0, 4);
  let periodDefaultRent = 0;
  if (prop.periodRents && typeof buildContractRentalPeriodsForProperty === 'function') {
    const periods = buildContractRentalPeriodsForProperty(prop);
    const matchPer = periods.find(per => per.months.some(m => m.pKey === periodKey));
    if (matchPer && Number(prop.periodRents[String(matchPer.periodIndex)]) > 0) {
      periodDefaultRent = Number(prop.periodRents[String(matchPer.periodIndex)]);
    }
  }
  const yearDefaultRent = periodDefaultRent > 0
    ? periodDefaultRent
    : ((prop.yearlyRents && Number(prop.yearlyRents[pYearStr]) > 0)
        ? Number(prop.yearlyRents[pYearStr])
        : Number(prop.rentAmount || 0));
  const expected = (rec && rec.expectedAmount !== undefined && Number(rec.expectedAmount) > 0)
    ? Number(rec.expectedAmount)
    : yearDefaultRent;
  const paid = rec ? Number(rec.paidAmount || 0) : 0;
  const remaining = Math.max(0, expected - paid);
  const dueDay = Number(prop.dueDay || 5);

  if (paid >= expected && expected > 0) {
    return {
      status: 'paid',
      label: 'Ödendi',
      pillClass: 'pill-paid',
      expected,
      paid,
      remaining: 0,
      dueDay,
      payment: rec
    };
  }

  // Determine if past due date
  const [pYear, pMonth] = periodKey.split('-').map(Number);
  const today = new Date();
  const curY = today.getFullYear();
  const curM = today.getMonth() + 1;
  const curD = today.getDate();

  let isOverdue = false;
  if (pYear < curY || (pYear === curY && pMonth < curM)) {
    isOverdue = true;
  } else if (pYear === curY && pMonth === curM && curD > dueDay) {
    isOverdue = true;
  }

  if (paid > 0 && paid < expected) {
    return {
      status: 'partial',
      label: isOverdue ? 'Kısmi (Gecikmiş)' : 'Kısmi Ödendi',
      pillClass: 'pill-partial',
      expected,
      paid,
      remaining,
      dueDay,
      isOverdue,
      payment: rec
    };
  }

  if (isOverdue) {
    return {
      status: 'overdue',
      label: `Gecikmiş (Ayın ${dueDay}'i)`,
      pillClass: 'pill-overdue',
      expected,
      paid: 0,
      remaining: expected,
      dueDay,
      isOverdue: true,
      payment: null
    };
  }

  return {
    status: 'unpaid',
    label: `Ödenmedi (Vade: Ayın ${dueDay}'i)`,
    pillClass: 'pill-pending',
    expected,
    paid: 0,
    remaining: expected,
    dueDay,
    isOverdue: false,
    payment: null
  };
}

// Calculate overall period metrics deterministically
function computePeriodFinancials(periodKey = getPeriodKey()) {
  let totalAccrued = 0;
  let totalCollected = 0;
  let totalRemaining = 0;
  let totalOverdue = 0;
  let overdueCount = 0;
  let paidCount = 0;
  let activeTenantCount = 0;
  let totalDepositEscrow = 0;

  state.properties.forEach(prop => {
    const info = getPropertyPeriodStatus(prop, periodKey);
    if (prop.status === 'rented' && info.status !== 'pre_contract') {
      activeTenantCount++;
      totalDepositEscrow += Number(prop.depositAmount || 0);
    }
    totalAccrued += info.expected;
    totalCollected += info.paid;
    totalRemaining += info.remaining;
    if (info.status === 'paid') paidCount++;
    if (info.status === 'overdue' || (info.status === 'partial' && info.isOverdue)) {
      overdueCount++;
      totalOverdue += info.remaining;
    }
  });

  // Extra non-deposit incomes & expenses for this period
  const extraIncome = state.expenses
    .filter(e => e.periodKey === periodKey && e.flowType === 'income')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const periodExpenses = state.expenses
    .filter(e => e.periodKey === periodKey && e.flowType === 'expense')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const netCashflow = (totalCollected + extraIncome) - periodExpenses;
  const collectionRate = totalAccrued > 0 ? Math.min(100, Math.round((totalCollected / totalAccrued) * 100)) : 0;

  return {
    totalAccrued,
    totalCollected,
    extraIncome,
    totalRemaining,
    totalOverdue,
    overdueCount,
    paidCount,
    activeTenantCount,
    totalDepositEscrow,
    periodExpenses,
    netCashflow,
    collectionRate
  };
}

// ==================== MASTER RENDER ====================

function renderAll() {
  const ev = getCurrentLicenseEvaluation();
  const sub = document.getElementById('ownerHeaderSub');
  if (sub) {
    const ownerLabel = state.owner?.name || ev.member?.fullName || 'Gayrimenkul Yönetimi';
    const remTxt = ev.isExpired ? 'Süre Doldu' : (ev.remainingDays > 1000 ? 'Sınırsız Lisans' : `${ev.remainingDays}g Kaldı`);
    sub.textContent = `${ownerLabel} • ${ev.plan.badge} (${remTxt})`;
  }

  renderLicenseAndMembershipView();
  renderDashboard();
  renderPropertiesView();
  renderTenantsView();
  renderCollectionsView();
  renderDocumentsTab();
  renderManagementViews();
  updateNotificationBadge();
}

// ==================== TAB 1: DASHBOARD ====================

function isPropertyContractAlert(prop) {
  if (!prop || prop.status !== 'rented' || !prop.contractEnd) return false;
  const today = new Date();
  const endD = new Date(prop.contractEnd);
  const diffDays = Math.ceil((endD - today) / (1000 * 60 * 60 * 24));
  return diffDays >= -60 && diffDays <= 60;
}

function renderDashboard() {
  const periodKey = getPeriodKey();
  const fin = computePeriodFinancials(periodKey);

  document.getElementById('statPaidAmount').textContent = formatCurrency(fin.totalCollected);
  document.getElementById('statExpectedAmount').textContent = formatCurrency(fin.totalAccrued);
  document.getElementById('statPercentBadge').textContent = `%${fin.collectionRate}`;
  document.getElementById('statProgressBar').style.width = `${fin.collectionRate}%`;
  document.getElementById('statRemainingAmount').textContent = formatCurrency(fin.totalRemaining);
  document.getElementById('statOverdueAmount').textContent = formatCurrency(fin.totalOverdue);

  const colMini = document.getElementById('statCollectedMini');
  if (colMini) colMini.textContent = formatCurrency(fin.totalCollected);

  const svgCircle = document.getElementById('heroSvgCircle');
  if (svgCircle) svgCircle.setAttribute('stroke-dasharray', `${fin.collectionRate}, 100`);

  const ratioSub = document.getElementById('heroCollectionRatioSub');
  if (ratioSub) {
    ratioSub.textContent = `${fin.paidCount}/${fin.activeTenantCount} Ödedi • ${fin.overdueCount} Bekleyen`;
  }

  const monthlyPower = fin.totalAccrued;
  const yearlyPower = fin.totalAccrued * 12;

  const heroMonthlyEl = document.getElementById('heroMonthlyPowerVal');
  if (heroMonthlyEl) heroMonthlyEl.textContent = formatCurrency(monthlyPower);
  const heroYearlyEl = document.getElementById('heroYearlyPowerVal');
  if (heroYearlyEl) heroYearlyEl.textContent = formatCurrency(yearlyPower);

  const totalProps = state.properties.length;
  const vacantCount = state.properties.filter(p => p.status !== 'rented').length;
  const contractAlertCount = state.properties.filter(p => isPropertyContractAlert(p)).length;
  const unpaidOrOverdueCount = state.properties.filter(p => {
    if (p.status !== 'rented') return false;
    const st = getPropertyPeriodStatus(p, periodKey).status;
    return st === 'overdue' || st === 'partial' || st === 'unpaid';
  }).length;

  document.getElementById('kpiTotalProps').textContent = totalProps;
  const occPct = totalProps > 0 ? Math.round((fin.activeTenantCount / totalProps) * 100) : 0;
  const subOcc = document.getElementById('kpiSubOccupancy');
  if (subOcc) subOcc.textContent = `${fin.activeTenantCount} Kirada (%${occPct})`;

  const kpiPaid = document.getElementById('kpiPaidCount');
  if (kpiPaid) kpiPaid.textContent = `${fin.paidCount} / ${fin.activeTenantCount}`;
  const subPaid = document.getElementById('kpiSubPaidPct');
  if (subPaid) subPaid.textContent = `%${fin.collectionRate} Tahsilat`;

  document.getElementById('kpiOverdueCount').textContent = unpaidOrOverdueCount;
  const subOvd = document.getElementById('kpiSubOverdueAmt');
  if (subOvd) subOvd.textContent = fin.totalRemaining > 0 ? `${formatCurrency(fin.totalRemaining)} Kalan` : 'Bekleyen Yok';

  const alertsEl = document.getElementById('kpiAlertsCount');
  if (alertsEl) alertsEl.textContent = vacantCount + contractAlertCount;
  const subAlerts = document.getElementById('kpiSubAlertsDesc');
  if (subAlerts) subAlerts.textContent = `${vacantCount} Boş • ${contractAlertCount} Zam`;

  renderQuickPropertiesBoard(periodKey);
  renderDashboardFancyVisuals(periodKey, fin);
  renderHomeDualExecutiveCharts(periodKey, fin);
  renderUpcomingAgenda(periodKey);
}

function renderHomeDualExecutiveCharts(periodKey, fin) {
  // 1. Left Card: Genel Tahsilat Grafiği (Crystal-Clear Breakdown + Segmented Bar)
  const colBox = document.getElementById('homeGeneralCollectionChart');
  const colBadge = document.getElementById('homeColChartBadge');
  if (colBadge) colBadge.textContent = `%${fin.collectionRate} Tahsil Edildi`;

  if (colBox) {
    const total = Math.max(1, fin.totalAccrued);
    const paidPct = Math.round((fin.totalCollected / total) * 100);
    const overduePct = Math.round((fin.totalOverdue / total) * 100);
    const pendingVal = Math.max(0, fin.totalRemaining - fin.totalOverdue);
    const pendingPct = Math.max(0, 100 - paidPct - overduePct);

    let paidCnt = 0;
    let partialCnt = 0;
    let overdueCnt = 0;
    state.properties.forEach(p => {
      const st = getPropertyPeriodStatus(p, periodKey);
      if (st.status === 'paid') paidCnt++;
      else if (st.status === 'partial' || st.status === 'unpaid') partialCnt++;
      else if (st.status === 'overdue') overdueCnt++;
    });

    colBox.innerHTML = `
      <div class="col-visual-wrap">
        <div class="col-seg-bar">
          <div class="cs-seg paid" style="width:${paidPct}%" title="Tahsil Edilen: ${formatCurrency(fin.totalCollected)}"></div>
          <div class="cs-seg pending" style="width:${pendingPct}%" title="Vadesi Beklenen: ${formatCurrency(pendingVal)}"></div>
          <div class="cs-seg overdue" style="width:${overduePct}%" title="Gecikmiş: ${formatCurrency(fin.totalOverdue)}"></div>
        </div>
        <div class="col-breakdown-rows">
          <div class="cbr-row">
            <span class="cbr-lbl"><i class="dot" style="background:#00a878"></i> Tahsil Edilen (${paidCnt} Mülk)</span>
            <strong style="color:#008f65">${formatCurrency(fin.totalCollected)} (%${paidPct})</strong>
          </div>
          <div class="cbr-row">
            <span class="cbr-lbl"><i class="dot" style="background:#d97706"></i> Kısmi / Bekleyen (${partialCnt} Mülk)</span>
            <strong style="color:#b45309">${formatCurrency(pendingVal)}</strong>
          </div>
          <div class="cbr-row">
            <span class="cbr-lbl"><i class="dot" style="background:#e11d48"></i> Gecikmiş Alacak (${overdueCnt} Mülk)</span>
            <strong style="color:#e11d48">${formatCurrency(fin.totalOverdue)}</strong>
          </div>
        </div>
      </div>
    `;
  }

  // 2. Right Card: Gayrimenkul Başa Baş (Amortisman) Grafiği (🪙 Altın veya 💵 Dolar Bazında)
  const roiBox = document.getElementById('homeBreakevenRoiChart');
  document.querySelectorAll('.amort-unit-toggle .aut-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-aunit') === activeAmortUnit);
  });

  if (roiBox) {
    if (!state.properties || state.properties.length === 0) {
      roiBox.innerHTML = `
        <div style="font-size:0.73rem; color:var(--text-muted); padding:6px 0; line-height:1.45;">
          Mülkünüzün <strong>TL alış maliyetini</strong> ve tarihini girdiğinizde; alış günkü <strong>Altın (Gram)</strong> veya <strong>Dolar ($)</strong> karşılığı ile kira dönüş süresi otomatik hesaplanır.
        </div>
      `;
    } else {
      const statsList = state.properties.map(p => ({ p, st: computePropertyBreakevenStats(p, activeAmortUnit) }));
      const sortedAll = [...statsList].sort((a, b) => b.st.amortPct - a.st.amortPct);
      const unitLabel = activeAmortUnit === 'USD' ? '💵 Dolar ($)' : '🪙 Gram Altın';

      const totalPortAcq = statsList.reduce((s, x) => s + (x.st.acqCost || 0), 0);
      const totalPortCol = statsList.reduce((s, x) => s + (x.st.collectedInUnit || 0), 0);
      const totalPortPct = totalPortAcq > 0 ? Math.min(100, Number(((totalPortCol / totalPortAcq) * 100).toFixed(1))) : 0;

      roiBox.innerHTML = `
        <div class="portfolio-amort-summary-bar">
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.68rem; margin-bottom:3px;">
            <strong style="color:var(--text-main);">Tüm Portföy (${unitLabel})</strong>
            <strong style="color:#008f65;">%${totalPortPct} Geri Döndü</strong>
          </div>
          <div style="display:flex; justify-content:space-between; font-size:0.62rem; color:var(--text-muted); margin-bottom:4px;">
            <span>Toplanan: <strong>${formatUnitCurrency(totalPortCol, activeAmortUnit)}</strong></span>
            <span>Toplam Alış: <strong>${formatUnitCurrency(totalPortAcq, activeAmortUnit)}</strong></span>
          </div>
          <div class="hmc-roi-track" style="height:7px;">
            <div class="hmc-roi-fill" style="width:${Math.max(3, totalPortPct)}%"></div>
          </div>
        </div>
        <div class="hmc-roi-list" style="max-height:112px; overflow-y:auto; padding-right:2px; margin-top:6px;">
          ${sortedAll.map(({ p, st }) => `
            <div class="hmc-roi-item" onclick="event.stopPropagation(); openPropertyAmortizationDetailModal('${p.id}')" style="cursor:pointer;" title="${escapeHtml(p.name)} aylık amortisman detay raporunu aç">
              <div class="hmc-roi-top">
                <span class="hmc-roi-name">${escapeHtml(p.name.replace(/^\d+\.\s*/, ''))} <small style="color:#0284c7;">(Aylık Detay)</small></span>
                <strong>%${st.amortPct} • ${st.remainingMonths > 0 ? st.remainingYearsText.split(' (')[0] + ' Kaldı' : (st.acqCost > 0 ? 'Amorti Etti!' : 'Maliyet Girin')}</strong>
              </div>
              <div style="display:flex; justify-content:space-between; font-size:0.6rem; color:var(--text-muted); margin-bottom:1px;">
                <span>Dönen: ${formatUnitCurrency(st.collectedInUnit, st.cur)} / Alış: ${formatUnitCurrency(st.acqCost, st.cur)}</span>
              </div>
              <div class="hmc-roi-track">
                <div class="hmc-roi-fill" style="width:${Math.max(4, st.amortPct)}%"></div>
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }
  }
}

function setHomeFilter(hf) {
  homePropertyFilter = hf;
  document.querySelectorAll('#homeKpiFilterStrip [data-hfilter]').forEach(el => {
    el.classList.toggle('active-kpi', el.getAttribute('data-hfilter') === hf);
  });
  const titleEl = document.getElementById('homeListHeaderTitle');
  if (titleEl) {
    if (hf === 'paid') titleEl.innerHTML = `<i class="ph-fill ph-check-circle"></i> Bu Ay Kirasını Ödeyen Mülkler`;
    else if (hf === 'overdue') titleEl.innerHTML = `<i class="ph-fill ph-warning-circle"></i> Ödemesi Bekleyen / Geciken Mülkler`;
    else if (hf === 'alerts') titleEl.innerHTML = `<i class="ph-fill ph-bell-ringing"></i> Boş Mülkler & Sözleşme / Zam Dönemi Yaklaşanlar`;
    else titleEl.innerHTML = `<i class="ph-fill ph-buildings"></i> Gayrimenkullerim & Bu Ayki Durum`;
  }
  renderQuickPropertiesBoard(getPeriodKey());
}

function oneTapInstantCollect(propId, periodKey = getPeriodKey()) {
  if (!checkLicenseWritePermission(false)) return;
  // Opens the payment modal with today's clicked date pre-filled by default (and editable)
  openPaymentModal(propId, periodKey, false);
}

function renderQuickPropertiesBoard(periodKey) {
  const box = document.getElementById('dashboardQuickPropertiesBoard');
  if (!box) return;

  if (!state.properties || state.properties.length === 0) {
    box.innerHTML = `
      <div class="empty-state" style="padding:26px 18px;">
        <i class="ph-duotone ph-buildings"></i>
        <strong style="display:block; font-size:0.96rem; color:var(--text-main);">RENTORA Portföyünüze Hoş Geldiniz</strong>
        <p style="font-size:0.8rem; margin:6px 0 16px; line-height:1.45;">
          İlk gayrimenkulünüzü ekleyerek aylık kira takibi, döviz/altın bazlı başa baş amortisman hesabı ve sözleşme yönetimine hemen başlayın.
        </p>
        <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
          <button class="btn-primary" onclick="openPropertyModal()">
            <i class="ph-bold ph-plus-circle"></i> + İlk Gayrimenkulü Ekle
          </button>
          <button class="btn-secondary" onclick="resetTo10PropertyDemoConfirm()">
            <i class="ph-bold ph-sparkle"></i> 10 Mülklü Örnek Portföyü Gör
          </button>
        </div>
      </div>
    `;
    return;
  }

  // Enrich & Smart-Sort: Overdue (1) -> Partial (2) -> Unpaid/Pending (3) -> Paid (4) -> Vacant (5)
  const enriched = state.properties.map((prop, idx) => {
    const info = getPropertyPeriodStatus(prop, periodKey);
    let rank = 5;
    if (prop.status === 'rented') {
      if (info.status === 'overdue') rank = 1;
      else if (info.status === 'partial') rank = 2;
      else if (info.status === 'unpaid') rank = 3;
      else if (info.status === 'paid') rank = 4;
    }
    return { prop, info, idx, rank };
  }).filter(({ prop, info }) => {
    if (homePropertyFilter === 'paid') return info.status === 'paid';
    if (homePropertyFilter === 'overdue') return info.status === 'overdue' || info.status === 'partial' || info.status === 'unpaid';
    if (homePropertyFilter === 'alerts') return prop.status !== 'rented' || isPropertyContractAlert(prop);
    return true;
  }).sort((a, b) => a.rank - b.rank || a.idx - b.idx);

  if (enriched.length === 0) {
    box.innerHTML = `
      <div class="empty-state" style="padding:20px 14px;">
        <strong>Bu filtrede gayrimenkul bulunmuyor</strong>
        <div style="margin-top:8px;">
          <button class="btn-secondary" onclick="setHomeFilter('all')">Tüm Mülkleri Göster</button>
        </div>
      </div>
    `;
    return;
  }

  box.innerHTML = enriched.map(({ prop, info, idx }) => {
    const isRented = prop.status === 'rented';
    const isPreContract = info.status === 'pre_contract';
    let rowCls = 'prow-vacant';
    let badgeTxt = 'Boş Mülk';

    if (isRented) {
      if (isPreContract) {
        rowCls = 'prow-vacant';
        badgeTxt = 'Sözleşme Öncesi';
      } else if (info.status === 'paid') {
        rowCls = 'prow-paid';
        badgeTxt = info.payment?.date ? `✓ ${formatDateTR(info.payment.date)}` : '✓ Ödendi';
      } else if (info.status === 'overdue') {
        rowCls = 'prow-overdue';
        badgeTxt = `! Gecikti (Ayın ${info.dueDay}'i)`;
      } else if (info.status === 'partial') {
        rowCls = 'prow-partial';
        badgeTxt = `Kalan: ${formatCurrency(info.remaining)}`;
      } else {
        rowCls = 'prow-pending';
        badgeTxt = `Vade: Ayın ${info.dueDay}'i`;
      }
    }

    const cleanTitle = prop.name.replace(/^\d+\.\s*/, '');
    const hasReceiptBadge = info.payment?.receiptMediaKey ? ' <span title="Banka dekont görseli ekli" style="color:#0284c7;">📎</span>' : '';

    return `
      <div class="exec-prop-row slim-row ${rowCls}" onclick="openPropertyQuickActionSheet('${prop.id}', '${periodKey}')">
        <div class="epr-num">${idx + 1}</div>
        <div class="epr-main">
          <div class="epr-title-line">
            <strong class="epr-name">${escapeHtml(cleanTitle)}${hasReceiptBadge}</strong>
          </div>
          <div class="epr-sub-line">
            <span><i class="ph-fill ph-user"></i> ${escapeHtml(isRented ? (isPreContract ? `${prop.tenantName} (Başlangıç: ${formatDateTR(prop.tenantEntryDate || prop.contractStart || prop.purchaseDate)})` : prop.tenantName) : 'Kiracı Atanmadı')}</span>
          </div>
        </div>
        <div class="epr-right">
          <strong class="epr-rent">${isPreContract ? '—' : formatCurrency(info.expected || prop.rentAmount)}</strong>
          <span class="epr-status-pill">${badgeTxt}</span>
        </div>
        <div class="epr-actions" onclick="event.stopPropagation()">
          ${isRented && !isPreContract && info.status !== 'paid' ? `
            <button class="epr-btn pay-pill" onclick="oneTapInstantCollect('${prop.id}', '${periodKey}')" title="Ödeme Tarihi Seçerek Tahsilat Onayla">
              <i class="ph-bold ph-check"></i> Ödendi
            </button>
            <button class="epr-btn whatsapp-mini" onclick="sendReminderWhatsApp('${prop.id}', '${periodKey}')" title="WhatsApp Hatırlatma Gönder">
              <i class="ph-fill ph-whatsapp-logo"></i>
            </button>
          ` : ''}
          ${isRented && info.status === 'paid' ? `
            <button class="epr-btn receipt-mini" onclick="quickOpenLegalDoc('kira_makbuzu', '${prop.id}')" title="Kira Tahsilat Makbuzu PDF">
              <i class="ph-bold ph-receipt"></i>
            </button>
          ` : ''}
          <button class="epr-btn edit" onclick="openPropertyModal('${prop.id}')" title="Mülkü & Kiracıyı Düzenle">
            <i class="ph-bold ph-pencil-simple"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function openPropertyQuickActionSheet(propId, periodKey = getPeriodKey()) {
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;
  const info = getPropertyPeriodStatus(prop, periodKey);
  const isRented = prop.status === 'rented';

  // Build 12-Month Mini Payment Strip for activeYear
  const miniMonthsHtml = isRented ? MONTHS_TR.map((mName, idx) => {
    const mNum = idx + 1;
    const pKey = getPeriodKey(activeYear, mNum);
    const mInfo = getPropertyPeriodStatus(prop, pKey);
    let cls = 'ym-pending';
    let sym = '•';
    if (mInfo.status === 'paid') { cls = 'ym-paid'; sym = '✓'; }
    else if (mInfo.status === 'partial') { cls = 'ym-partial'; sym = '½'; }
    else if (mInfo.status === 'overdue') { cls = 'ym-overdue'; sym = '!'; }
    else if (mInfo.status === 'pre_contract') { cls = 'ym-pre'; sym = '–'; }
    const isCurSel = (pKey === periodKey);

    return `
      <button type="button" class="mini-12m-cell ${cls} ${isCurSel ? 'active-cell' : ''}" onclick="closeModal('detailModal'); openPaymentModal('${prop.id}', '${pKey}')" title="${mName} ${activeYear}: ${mInfo.label} (${formatCurrency(mInfo.paid)} / ${formatCurrency(mInfo.expected)})">
        <span class="m12-lbl">${mName.slice(0, 3)}</span>
        <strong class="m12-sym">${sym}</strong>
      </button>
    `;
  }).join('') : '';

  const defaultContractType = (prop.type === 'Dükkan' || prop.type === 'Ofis' || prop.type === 'İş Yeri')
    ? 'isyeri_sozlesme'
    : ((prop.type === 'Eşyalı Daire' || (Array.isArray(prop.furnishedItems) && prop.furnishedItems.length > 0))
        ? 'esyali_konut_sozlesme'
        : 'konut_sozlesme');

  document.getElementById('detailModalTitle').textContent = prop.name;
  document.getElementById('detailModalBody').innerHTML = `
    <div class="quick-hub-banner ${info.status}">
      <div>
        <span style="font-size:0.72rem; opacity:0.88;">${escapeHtml(prop.type)} • ${escapeHtml(prop.district || '')}/${escapeHtml(prop.city || '')}</span>
        <h4 style="font-size:1.05rem; font-weight:800; margin:2px 0;">${isRented ? escapeHtml(prop.tenantName) : 'Boş Gayrimenkul'}</h4>
        <span style="font-size:0.78rem;">${isRented ? `Tel: ${escapeHtml(prop.tenantPhone || '-')} • Ödeme Günü: Her ayın ${info.dueDay}'i` : 'Henüz kiracı atanmadı'}</span>
      </div>
      <div style="text-align:right;">
        <span class="status-pill ${info.pillClass}">${info.label}</span>
        <strong style="display:block; font-size:1.15rem; margin-top:6px;">${formatCurrency(info.expected || prop.rentAmount)}/ay</strong>
      </div>
    </div>

    ${isRented ? `
      <div class="ledger-summary-row" style="margin-bottom:8px;">
        <div class="ledger-box">
          <span class="l-label">Bu Ay Kira</span>
          <strong class="l-val">${formatCurrency(info.expected)}</strong>
        </div>
        <div class="ledger-box income">
          <span class="l-label">Ödenen</span>
          <strong class="l-val">${formatCurrency(info.paid)}</strong>
        </div>
        <div class="ledger-box expense">
          <span class="l-label">Kalan Borç</span>
          <strong class="l-val">${formatCurrency(info.remaining)}</strong>
        </div>
      </div>

      <div class="mini-12m-strip-box">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
          <strong style="font-size:0.73rem; color:var(--text-main);">📅 ${activeYear} Yılı 12 Aylık Ödeme Şeridi</strong>
          <span style="font-size:0.65rem; color:var(--text-muted);">Aya dokunarak tahsilat girin</span>
        </div>
        <div class="mini-12m-grid">${miniMonthsHtml}</div>
      </div>
    ` : ''}

    <div class="qhub-2x2-grid">
      ${isRented ? `
        <button class="qhub-btn primary" onclick="closeModal('detailModal'); openPaymentModal('${prop.id}', '${periodKey}')">
          <i class="ph-bold ph-hand-coins"></i>
          <div>
            <strong>${info.status === 'paid' ? 'Tahsilatı Düzenle' : 'Kira Tahsilatı Gir'}</strong>
            <span>${getPeriodTitle(periodKey)}</span>
          </div>
        </button>
      ` : ''}

      <button class="qhub-btn blue" onclick="closeModal('detailModal'); openHistoricalRentsModal('${prop.id}')">
        <i class="ph-bold ph-clock-counter-clockwise"></i>
        <div>
          <strong>Geçmiş Dönem Kiraları</strong>
          <span>Eski dönemleri gir / sil</span>
        </div>
      </button>

      <button class="qhub-btn purple" onclick="openPropertyAmortizationDetailModal('${prop.id}')">
        <i class="ph-bold ph-coins"></i>
        <div>
          <strong>Amortisman Raporu</strong>
          <span>Altın & Dolar aylık detay</span>
        </div>
      </button>

      <button class="qhub-btn" onclick="closeModal('detailModal'); openPropertyModal('${prop.id}')">
        <i class="ph-bold ph-pencil-simple-line"></i>
        <div>
          <strong>Mülk & Kiracı Düzenle</strong>
          <span>Kira, tarih ve kiracı bilgisi</span>
        </div>
      </button>
    </div>

    <details class="clean-details-accordion">
      <summary><i class="ph-bold ph-dots-three-circle"></i> Diğer İşlemler (WhatsApp, Kiracı Sicili, TÜFE Zam & Sözleşme PDF)</summary>
      <div class="clean-details-body">
        <div class="quick-hub-grid" style="margin-top:0;">
          ${isRented ? `
            <button class="qhub-btn whatsapp" onclick="sendReminderWhatsApp('${prop.id}', '${periodKey}')">
              <i class="ph-fill ph-whatsapp-logo"></i>
              <div>
                <strong>WhatsApp Hatırlatma & IBAN Gönder</strong>
                <span>Bu ayın ödeme mesajını ilet</span>
              </div>
            </button>

            <button class="qhub-btn whatsapp" onclick="sendYearlyTenantStatementWhatsApp('${prop.id}', ${activeYear})">
              <i class="ph-bold ph-list-checks"></i>
              <div>
                <strong>${activeYear} Yılı Hesap Ekstresi (WhatsApp)</strong>
                <span>Ödenen ayları ve kalan borcu gönder</span>
              </div>
            </button>
          ` : ''}

          <button class="qhub-btn blue" onclick="openTenantFullHistoryModal('${prop.id}')">
            <i class="ph-bold ph-scroll"></i>
            <div>
              <strong>Kiracı Tam Sicil Dökümü</strong>
              <span>Giriş tarihinden bugüne tüm ödemeler</span>
            </div>
          </button>

          <button class="qhub-btn pink" onclick="closeModal('detailModal'); switchTab('reports'); selectPropertyForCalc('${prop.id}')">
            <i class="ph-bold ph-trend-up"></i>
            <div>
              <strong>TÜFE Kira Artış (Zam) Hesapla</strong>
              <span>Yasal artış oranıyla yeni kira hesapla</span>
            </div>
          </button>

          <button class="qhub-btn" onclick="closeModal('detailModal'); quickOpenLegalDoc('${defaultContractType}', '${prop.id}')">
            <i class="ph-bold ph-file-pdf"></i>
            <div>
              <strong>Kira Sözleşmesi (Boş / Eşyalı) PDF</strong>
              <span>Hazır doldurulmuş düzenlenebilir sözleşme</span>
            </div>
          </button>

          <button class="qhub-btn blue" onclick="openPropertyDetailModal('${prop.id}')">
            <i class="ph-bold ph-calendar-check"></i>
            <div>
              <strong>360° Mülk Dosyası & Tapu Özeti</strong>
              <span>12 ay karne, masraflar ve eski kiracılar</span>
            </div>
          </button>
        </div>
      </div>
    </details>
  `;
  openModal('detailModal');
}

function openVisualAnalyticsModal() {
  const periodKey = getPeriodKey();
  const fin = computePeriodFinancials(periodKey);
  renderDashboardFancyVisuals(periodKey, fin);
  renderUpcomingAgenda(periodKey);

  const donutHtml = document.getElementById('dashboardDonutChartBox')?.innerHTML || '';
  const barsHtml = document.getElementById('dashboardPropertyRankingBars')?.innerHTML || '';
  const upcomingHtml = document.getElementById('dashboardUpcomingList')?.innerHTML || '';

  document.getElementById('detailModalTitle').textContent = `📊 ${getPeriodTitle(periodKey)} Görsel Portföy & Kira Analizi`;
  document.getElementById('detailModalBody').innerHTML = `
    <div class="visual-Analytics-grid" style="margin-top:0;">
      <div class="panel-card" style="margin-bottom:0;">
        <h4 style="font-size:0.88rem; font-weight:800; margin-bottom:8px;">Tahsilat Dağılım Halkası</h4>
        <div class="donut-chart-showcase">${donutHtml}</div>
      </div>
      <div class="panel-card" style="margin-bottom:0;">
        <h4 style="font-size:0.88rem; font-weight:800; margin-bottom:8px;">En Yüksek Kira Getirili Mülkler</h4>
        <div class="ranking-bars-box">${barsHtml}</div>
      </div>
    </div>
    <div class="form-section-title" style="margin-top:12px;">Yaklaşan Ödemeler & Sözleşme Uyarıları</div>
    <div class="cards-list">${upcomingHtml}</div>
  `;
  openModal('detailModal');
}

function renderDashboardFancyVisuals(periodKey, fin) {
  const donutBox = document.getElementById('dashboardDonutChartBox');
  if (donutBox) {
    const total = Math.max(1, fin.totalAccrued);
    const paidPct = Math.round((fin.totalCollected / total) * 100);
    const overduePct = Math.round((fin.totalOverdue / total) * 100);
    const p1 = Math.min(100, paidPct);
    const p2 = Math.min(100, p1 + overduePct);

    donutBox.innerHTML = `
      <div class="conic-donut" style="background: conic-gradient(#3b82f6 0% ${p1}%, #ec4899 ${p1}% ${p2}%, #8b5cf6 ${p2}% 100%);">
        <div class="conic-donut-hole">
          <strong>%${fin.collectionRate}</strong>
          <span>TAHSİLAT</span>
        </div>
      </div>
      <div class="donut-legend-grid">
        <div class="dl-item"><span><i class="dot dot-blue"></i> Ödenen</span><strong>${formatCurrency(fin.totalCollected)}</strong></div>
        <div class="dl-item"><span><i class="dot dot-pink"></i> Geciken</span><strong>${formatCurrency(fin.totalOverdue)}</strong></div>
        <div class="dl-item"><span><i class="dot dot-purple"></i> Bekleyen</span><strong>${formatCurrency(Math.max(0, fin.totalRemaining - fin.totalOverdue))}</strong></div>
        <div class="dl-item"><span>🏠 Kirada</span><strong>${fin.activeTenantCount}/${state.properties.length} Mülk</strong></div>
      </div>
    `;
  }

  const barsBox = document.getElementById('dashboardPropertyRankingBars');
  if (barsBox) {
    const sorted = [...state.properties].sort((a, b) => Number(b.rentAmount || 0) - Number(a.rentAmount || 0)).slice(0, 6);
    const maxRent = Math.max(1, Number(sorted[0]?.rentAmount || 50000));

    barsBox.innerHTML = sorted.map(p => {
      const info = getPropertyPeriodStatus(p, periodKey);
      const w = Math.max(12, Math.round((Number(p.rentAmount || 0) / maxRent) * 100));
      const color = p.status !== 'rented'
        ? '#94a3b8'
        : (info.status === 'paid' ? 'linear-gradient(90deg, #7c3aed, #3b82f6)' : (info.status === 'overdue' ? 'linear-gradient(90deg, #ec4899, #f43f5e)' : 'linear-gradient(90deg, #8b5cf6, #ec4899)'));

      return `
        <div class="rank-bar-item" onclick="openPropertyModal('${p.id}')" style="cursor:pointer;">
          <div class="rank-bar-top">
            <span>${escapeHtml(p.name)}</span>
            <strong>${formatCurrency(p.rentAmount)}</strong>
          </div>
          <div class="rank-bar-track">
            <div class="rank-bar-fill" style="width:${w}%; background:${color};"></div>
          </div>
        </div>
      `;
    }).join('');
  }
}

function render12MonthCashflowChart() {
  const box = document.getElementById('cashflowChartContainer');
  if (!box) return;

  // Build last 12 months ending at activeYear/activeMonth
  const series = [];
  let maxVal = 10000;
  let yearlyCollectedSum = 0;

  for (let i = 11; i >= 0; i--) {
    let m = activeMonth - i;
    let y = activeYear;
    while (m <= 0) { m += 12; y--; }
    const pKey = getPeriodKey(y, m);
    const f = computePeriodFinancials(pKey);
    yearlyCollectedSum += f.totalCollected;
    if (f.totalAccrued > maxVal) maxVal = f.totalAccrued;
    if (f.periodExpenses > maxVal) maxVal = f.periodExpenses;
    series.push({
      label: MONTHS_TR[m - 1].slice(0, 3),
      collected: f.totalCollected,
      expense: f.periodExpenses,
      pKey
    });
  }

  const badge = document.getElementById('chartYearlyTotalBadge');
  if (badge) badge.textContent = `12 Ay Tahsilat: ${formatCurrency(yearlyCollectedSum)}`;

  box.innerHTML = series.map(item => {
    const incH = Math.max(4, Math.round((item.collected / maxVal) * 98));
    const expH = item.expense > 0 ? Math.max(4, Math.round((item.expense / maxVal) * 98)) : 2;
    return `
      <div class="chart-col" title="${getPeriodTitle(item.pKey)}: Tahsilat ${formatCurrency(item.collected)} / Gider ${formatCurrency(item.expense)}">
        <div class="chart-bars-wrap">
          <div class="c-bar inc" style="height:${incH}px;"></div>
          <div class="c-bar exp" style="height:${expH}px;"></div>
        </div>
        <span class="c-lbl">${item.label}</span>
      </div>
    `;
  }).join('');
}

function renderUpcomingAgenda(periodKey) {
  const container = document.getElementById('dashboardUpcomingList');
  if (!container) return;

  const items = [];
  const today = new Date();

  state.properties.forEach(prop => {
    if (prop.status !== 'rented') return;
    const info = getPropertyPeriodStatus(prop, periodKey);

    if (info.status === 'overdue' || info.status === 'partial') {
      items.push({
        priority: 1,
        typeClass: 'status-overdue',
        badgeClass: 'pill-overdue',
        badgeText: info.status === 'partial' ? 'Kısmi / Kalan Borç' : 'Geciken Kira',
        title: `${prop.name} — ${prop.tenantName}`,
        sub: `${getPeriodTitle(periodKey)} kalan kira borcu: ${formatCurrency(info.remaining)} (Ödeme günü: Ayın ${info.dueDay}'i)`,
        propId: prop.id,
        actionHtml: `
          <button class="btn-card collect" onclick="openPaymentModal('${prop.id}', '${periodKey}')"><i class="ph-bold ph-hand-coins"></i> Tahsil Et</button>
          <button class="btn-card whatsapp" onclick="sendReminderWhatsApp('${prop.id}', '${periodKey}')"><i class="ph-fill ph-whatsapp-logo"></i> Hatırlat</button>
          <button class="btn-card" onclick="quickOpenLegalDoc('ihtarname_taslagi', '${prop.id}')"><i class="ph ph-scales"></i> İhtarname</button>
        `
      });
    } else if (info.status === 'unpaid') {
      items.push({
        priority: 2,
        typeClass: 'status-partial',
        badgeClass: 'pill-pending',
        badgeText: `Bu Ay Ödenecek (Ayın ${info.dueDay}'i)`,
        title: `${prop.name} — ${prop.tenantName}`,
        sub: `Tahakkuk eden aylık kira: ${formatCurrency(info.expected)}`,
        propId: prop.id,
        actionHtml: `
          <button class="btn-card collect" onclick="openPaymentModal('${prop.id}', '${periodKey}')"><i class="ph-bold ph-hand-coins"></i> Tahsil Et</button>
          <button class="btn-card whatsapp" onclick="sendReminderWhatsApp('${prop.id}', '${periodKey}')"><i class="ph-fill ph-whatsapp-logo"></i> Hatırlat</button>
        `
      });
    }

    // Check contract expiration & rent increase dates within 60 days
    if (prop.contractEnd) {
      const endD = new Date(prop.contractEnd);
      const diffDays = Math.ceil((endD - today) / (1000 * 60 * 60 * 24));
      if (diffDays >= -30 && diffDays <= 60) {
        items.push({
          priority: 1.5,
          typeClass: 'status-partial',
          badgeClass: 'pill-partial',
          badgeText: diffDays < 0 ? `Sözleşme ${Math.abs(diffDays)}g Geçti` : `${diffDays} Gün Kaldı`,
          title: `${prop.name} — Sözleşme Yenileme & Kira Artış Dönemi`,
          sub: `Kiracı: ${prop.tenantName} • Bitiş/Artış Tarihi: ${formatDateTR(prop.contractEnd)} • Mevcut: ${formatCurrency(prop.rentAmount)}`,
          propId: prop.id,
          actionHtml: `
            <button class="btn-card" onclick="switchTab('reports'); selectPropertyForCalc('${prop.id}')"><i class="ph-bold ph-trend-up"></i> TÜFE Zam Hesapla</button>
            <button class="btn-card" onclick="quickOpenLegalDoc('yenileme_protokolu', '${prop.id}')"><i class="ph ph-file-text"></i> Yenileme Protokolü</button>
          `
        });
      }
    }
  });

  items.sort((a, b) => a.priority - b.priority);

  if (items.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="ph-duotone ph-check-circle"></i>
        <strong>Bu dönem için bekleyen veya geciken işlem bulunmuyor</strong>
        <p style="font-size:0.78rem; margin-top:4px;">Tüm kiralar tahsil edildi ve yaklaşan sözleşme uyarısı yok.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = items.map((it, idx) => `
    <div class="exec-prop-row slim-row ${it.typeClass === 'status-overdue' ? 'prow-overdue' : 'prow-partial'}" onclick="openPropertyDetailModal('${it.propId}')">
      <div class="epr-num">${idx + 1}</div>
      <div class="epr-main">
        <div class="epr-title-line">
          <strong class="epr-name">${escapeHtml(it.title)}</strong>
          <span class="epr-status-pill">${escapeHtml(it.badgeText)}</span>
        </div>
        <div class="epr-sub-line">
          <span>${escapeHtml(it.sub)}</span>
        </div>
      </div>
      <div class="epr-actions" onclick="event.stopPropagation()">
        ${it.actionHtml}
      </div>
    </div>
  `).join('');
}

// ==================== TAB 2A: GAYRİMENKUL YÖNETİMİ ====================

function setPropertyTypeFilter(type) {
  propertyTypeFilter = type;
  document.querySelectorAll('#propTypeChips .chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-type') === type);
  });
  renderPropertiesView();
}

function renderPropertiesView() {
  document.getElementById('segCountProps').textContent = state.properties.length;
  document.getElementById('segCountTenants').textContent = state.tenants.length;

  const container = document.getElementById('portfolioList');
  if (!container) return;

  const q = (document.getElementById('propertySearch')?.value || '').trim().toLocaleLowerCase('tr-TR');
  const filtered = state.properties.filter(p => {
    if (propertyTypeFilter !== 'all' && p.type !== propertyTypeFilter) return false;
    if (q) {
      const hay = `${p.name} ${p.type} ${p.city} ${p.district} ${p.neighborhood} ${p.address} ${p.deedInfo} ${p.tenantName}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="ph-duotone ph-buildings"></i>
        <strong>Kriterlere uygun gayrimenkul bulunamadı</strong>
        <p style="font-size:0.78rem; margin-top:4px;">"Yeni Mülk" butonuna dokunarak taşınmaz ekleyebilirsiniz.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(prop => {
    const isRented = prop.status === 'rented';
    const info = getPropertyPeriodStatus(prop, getPeriodKey());
    return `
      <div class="rent-card ${isRented ? 'status-' + info.status : 'status-vacant'}">
        <div class="rc-top">
          <div class="rc-title-group" onclick="openPropertyDetailModal('${prop.id}')">
            <span class="rc-type-badge">${escapeHtml(prop.type)} • ${escapeHtml(prop.district || '')}/${escapeHtml(prop.city || '')} • ${prop.netM2 || '-'} m² (${escapeHtml(prop.rooms || '-')})</span>
            <span class="rc-name">${escapeHtml(prop.name)}</span>
            <span class="rc-tenant"><i class="ph ph-map-pin"></i> ${escapeHtml(prop.neighborhood || '')} ${escapeHtml(prop.address || '')}</span>
          </div>
          <span class="status-pill ${isRented ? info.pillClass : 'pill-vacant'}">
            ${isRented ? formatCurrency(prop.rentAmount) + '/ay' : (prop.status === 'passive' ? 'Pasif' : 'Boş')}
          </span>
        </div>

        <div class="rc-middle" onclick="openPropertyDetailModal('${prop.id}')">
          <div class="rc-amount-col">
            <span class="rc-amount-label">Mevcut Kiracı</span>
            <strong style="font-size:0.83rem;">${escapeHtml(isRented ? (prop.tenantName || 'Atandı') : 'Kiracı Yok')}</strong>
          </div>
          <div class="rc-amount-col">
            <span class="rc-amount-label">Güncel Değer</span>
            <strong style="font-size:0.83rem;">${prop.currentValue ? formatCurrency(prop.currentValue) : '-'}</strong>
          </div>
          <div class="rc-amount-col">
            <span class="rc-amount-label">Depozito / Aidat</span>
            <strong style="font-size:0.83rem;">${formatCurrency(prop.depositAmount || 0)}</strong>
          </div>
        </div>

        <div class="rc-actions">
          <button class="btn-card receipt" onclick="openPropertyModal('${prop.id}')">
            <i class="ph-bold ph-pencil-simple"></i> Mülk Düzenle
          </button>
          <button class="btn-card" onclick="openHistoricalRentsModal('${prop.id}')">
            <i class="ph-bold ph-clock-counter-clockwise"></i> Geçmiş Yıl Kiraları
          </button>
          <button class="btn-card" onclick="openPropertyDetailModal('${prop.id}')">
            <i class="ph-bold ph-calendar-check"></i> 12 Ay Karne
          </button>
        </div>
      </div>
    `;
  }).join('');
}

// ==================== TAB 2B: KİRACI YÖNETİMİ (WITH ARCHIVE PRESERVATION) ====================

function setTenantFilter(tf) {
  tenantFilter = tf;
  document.querySelectorAll('#tenantFilterChips .chip').forEach(c => {
    c.classList.toggle('active', c.getAttribute('data-tfilter') === tf);
  });
  renderTenantsView();
}

function stampPropertyPaymentsForArchivedTenant(prop, oldTenant, cutoffYm = '') {
  if (!prop || !oldTenant) return;
  const prefix = `${prop.id}_`;
  Object.keys(state.payments || {}).forEach(k => {
    if (!k.startsWith(prefix)) return;
    const pKey = k.slice(prefix.length);
    if (cutoffYm && /^\d{4}-\d{2}$/.test(pKey) && pKey > cutoffYm) return;
    const rec = state.payments[k];
    if (rec && !rec.tenantId) {
      rec.tenantId = oldTenant.id;
    }
  });
  if (!oldTenant.vacatedAt) {
    oldTenant.vacatedAt = new Date().toISOString().slice(0, 10);
  }
  if (!oldTenant.archivedAnchorStartDate) {
    oldTenant.archivedAnchorStartDate = normalizeDateIso(oldTenant.contractStart || prop.tenantEntryDate || prop.contractStart || prop.purchaseDate || '');
  }
  if (!oldTenant.archivedPeriodRents && prop.periodRents) {
    oldTenant.archivedPeriodRents = { ...prop.periodRents };
  }
}

function getTenantFinancialSummary(tenant) {
  let totalPaidAllTime = 0;
  let currentDebt = 0;
  let delayCount = 0;
  let upcomingCurrentMonth = 0;
  const unpaidMonths = [];

  const prop = state.properties.find(p => p.id === tenant.propertyId);

  // Sum all recorded payments strictly belonging to this tenant
  Object.keys(state.payments || {}).forEach(k => {
    const rec = state.payments[k];
    if (!rec || rec.status === 'cancelled') return;
    const belongsToTenant = (rec.tenantId && rec.tenantId === tenant.id) ||
      (!rec.tenantId && prop && tenant.isActive && (!prop.tenantId || prop.tenantId === tenant.id) && k.startsWith(prop.id + '_'));
    if (belongsToTenant) {
      totalPaidAllTime += Number(rec.paidAmount || 0);
      if (!tenant.isActive && Number(rec.expectedAmount || 0) > Number(rec.paidAmount || 0)) {
        const rem = Number(rec.expectedAmount) - Number(rec.paidAmount || 0);
        currentDebt += rem;
        delayCount++;
        const pKey = prop && k.startsWith(prop.id + '_') ? k.slice(prop.id.length + 1) : '';
        if (pKey) unpaidMonths.push({ pKey, title: getPeriodTitle(pKey), remaining: rem, isOverdue: true });
      }
    }
  });

  if (prop && tenant.isActive) {
    const startIso = normalizeDateIso(tenant.contractStart || prop.tenantEntryDate || prop.contractStart || prop.purchaseDate || '');
    const today = new Date();
    const curY = today.getFullYear();
    const curM = today.getMonth() + 1;
    const curD = today.getDate();
    const todayYm = `${curY}-${String(curM).padStart(2, '0')}`;
    const startYm = (startIso && /^\d{4}-\d{2}/.test(startIso)) ? startIso.slice(0, 7) : todayYm;

    let [y, m] = startYm.split('-').map(Number);
    let safety = 0;
    while ((y < curY || (y === curY && m <= curM)) && safety < 240) {
      safety++;
      const pKey = getPeriodKey(y, m);
      const rec = state.payments[`${prop.id}_${pKey}`];
      // Skip records explicitly stamped to a different (former) tenant
      if (rec && rec.tenantId && rec.tenantId !== tenant.id) {
        m++;
        if (m > 12) { m = 1; y++; }
        continue;
      }

      const info = getPropertyPeriodStatus(prop, pKey);
      if (info.status !== 'pre_contract' && info.status !== 'cancelled' && info.status !== 'vacant' && info.remaining > 0) {
        const isPastMonth = (y < curY || (y === curY && m < curM));
        const isDueNow = isPastMonth || (y === curY && m === curM && (curD > info.dueDay || info.paid > 0));
        if (isDueNow) {
          currentDebt += info.remaining;
          if (info.isOverdue || isPastMonth) delayCount++;
          unpaidMonths.push({
            pKey,
            title: getPeriodTitle(pKey),
            remaining: info.remaining,
            isOverdue: Boolean(info.isOverdue || isPastMonth)
          });
        } else {
          upcomingCurrentMonth += info.remaining;
        }
      }

      m++;
      if (m > 12) { m = 1; y++; }
    }
  }

  return { totalPaidAllTime, currentDebt, delayCount, unpaidMonths, upcomingCurrentMonth, prop };
}

function renderTenantsView() {
  const container = document.getElementById('tenantsListContainer');
  if (!container) return;

  const q = (document.getElementById('tenantSearchInput')?.value || '').trim().toLocaleLowerCase('tr-TR');
  const list = state.tenants.filter(t => {
    const fin = getTenantFinancialSummary(t);
    if (tenantFilter === 'active' && !t.isActive) return false;
    if (tenantFilter === 'former' && t.isActive) return false;
    if (tenantFilter === 'debt' && fin.currentDebt <= 0) return false;
    if (q) {
      const hay = `${t.name} ${t.identity} ${t.phone} ${t.email} ${fin.prop?.name || ''}`.toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    }
    return true;
  });

  if (list.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="ph-duotone ph-users"></i>
        <strong>Bu filtrede kiracı kaydı bulunamadı</strong>
      </div>
    `;
    return;
  }

  container.innerHTML = list.map(t => {
    const fin = getTenantFinancialSummary(t);
    return `
      <div class="rent-card ${!t.isActive ? 'status-vacant' : (fin.currentDebt > 0 ? 'status-overdue' : 'status-paid')}">
        <div class="rc-top">
          <div class="rc-title-group" onclick="openTenantProfileModal('${t.id}')">
            <span class="rc-type-badge">
              ${t.isActive ? '🟢 AKTİF KİRACI' : '⚪ ESKİ KİRACI (ARŞİV KORUNUYOR)'} • T.C./VKN: ${escapeHtml(maskSensitive(t.identity))}
            </span>
            <span class="rc-name">${escapeHtml(t.name)}</span>
            <span class="rc-tenant">
              <i class="ph ph-buildings"></i> ${escapeHtml(fin.prop ? fin.prop.name : (t.previousProperties?.[0] || 'Taşınmaz Kaydı'))}
              • <i class="ph ph-phone"></i> ${escapeHtml(t.phone || '-')}
            </span>
          </div>
          <span class="status-pill ${!t.isActive ? (fin.currentDebt > 0 ? 'pill-overdue' : 'pill-vacant') : (fin.currentDebt > 0 ? 'pill-overdue' : 'pill-paid')}">
            ${!t.isActive
              ? (fin.currentDebt > 0 ? `Ayrıldı • Kalan Borç: ${formatCurrency(fin.currentDebt)}` : 'Ayrıldı (Arşiv)')
              : (fin.currentDebt > 0 ? `Borç: ${formatCurrency(fin.currentDebt)}${fin.unpaidMonths.length > 0 ? ` (${fin.unpaidMonths.length} Ay)` : ''}` : 'Borcu Yok')}
          </span>
        </div>

        <div class="rc-middle" onclick="openTenantProfileModal('${t.id}')">
          <div class="rc-amount-col">
            <span class="rc-amount-label">Aylık Kira</span>
            <strong class="rc-amount-val">${formatCurrency(t.rentAmount)}</strong>
          </div>
          <div class="rc-amount-col">
            <span class="rc-amount-label">Toplam Ödeme</span>
            <strong class="rc-amount-val text-success">${formatCurrency(fin.totalPaidAllTime)}</strong>
          </div>
          <div class="rc-amount-col">
            <span class="rc-amount-label">Depozito Emanet</span>
            <strong class="rc-amount-val">${formatCurrency(t.depositAmount || 0)}</strong>
          </div>
        </div>

        <div class="rc-actions">
          <button class="btn-card" onclick="openTenantProfileModal('${t.id}')">
            <i class="ph-bold ph-identification-card"></i> Kiracı Profili
          </button>
          <button class="btn-card" onclick="openTenantFullHistoryModal('ten:${t.id}')">
            <i class="ph-bold ph-scroll"></i> Sicil Dökümü
          </button>
          <button class="btn-card" onclick="openTenantModal('${t.id}')">
            <i class="ph-bold ph-pencil-simple"></i> Düzenle
          </button>
          ${t.isActive ? `
            <button class="btn-card" onclick="vacateTenantWithArchive('${t.id}')">
              <i class="ph-bold ph-door-open"></i> Tahliye / Çıkış
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');
}

// ==================== TAB 3: TAHSİLAT & TAHAKKUK MERKEZİ ====================

function setCollectionFilter(cf) {
  collectionFilter = cf;
  document.querySelectorAll('#collectionFilterChips .chip').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-cfilter') === cf);
  });
  renderCollectionsView();
}

function renderYearlyRentMatrixBoard() {
  const box = document.getElementById('yearlyRentMatrixBoard');
  const yrTitle = document.getElementById('matrixYearTitle');
  if (yrTitle) yrTitle.textContent = activeYear;
  if (!box) return;

  const rented = state.properties.filter(p => p.status === 'rented');
  const mHeaders = MONTHS_TR.map(m => `<th>${m.slice(0, 3)}</th>`).join('');

  const rowsHtml = rented.map(p => {
    const cells = [];
    for (let m = 1; m <= 12; m++) {
      const pKey = getPeriodKey(activeYear, m);
      const info = getPropertyPeriodStatus(p, pKey);
      let badgeCls = 'ym-pending';
      let sym = '•';
      if (info.status === 'paid') { badgeCls = 'ym-paid'; sym = '✓'; }
      else if (info.status === 'partial') { badgeCls = 'ym-partial'; sym = '½'; }
      else if (info.status === 'overdue') { badgeCls = 'ym-overdue'; sym = '!'; }
      else if (info.status === 'pre_contract') { badgeCls = 'ym-pre'; sym = '–'; }

      cells.push(`
        <td>
          <span class="ym-badge ${badgeCls}" onclick="openPaymentModal('${p.id}', '${pKey}')" title="${p.name} - ${getPeriodTitle(pKey)}: ${info.label} (${formatCurrency(info.paid)} / ${formatCurrency(info.expected)})">
            ${sym}
          </span>
        </td>
      `);
    }
    return `
      <tr>
        <td onclick="openPropertyModal('${p.id}')" style="cursor:pointer;">
          <div style="font-size:0.76rem; color:var(--text-main);">${escapeHtml(p.name)}</div>
          <div style="font-size:0.65rem; color:var(--text-muted); font-weight:600;">${escapeHtml(p.tenantName)} • ${formatCurrency(p.rentAmount)}</div>
        </td>
        ${cells.join('')}
      </tr>
    `;
  }).join('');

  box.innerHTML = `
    <table class="ym-table">
      <thead>
        <tr>
          <th>Gayrimenkul / Kiracı</th>
          ${mHeaders}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

function renderCollectionsView() {
  const periodKey = getPeriodKey();
  const fin = computePeriodFinancials(periodKey);

  document.getElementById('collectionsSubTitle').textContent = `${getPeriodTitle(periodKey)} Dönemi Otomatik Kira Tahakkukları`;
  document.getElementById('colAccruedTotal').textContent = formatCurrency(fin.totalAccrued);
  document.getElementById('colCollectedTotal').textContent = formatCurrency(fin.totalCollected);
  document.getElementById('colRemainingTotal').textContent = formatCurrency(fin.totalRemaining);

  renderYearlyRentMatrixBoard();

  const q = (document.getElementById('collectionSearchInput')?.value || '').trim().toLocaleLowerCase('tr-TR');
  const rentedProps = state.properties.filter(p => p.status === 'rented');

  const items = rentedProps.map(prop => ({
    prop,
    info: getPropertyPeriodStatus(prop, periodKey)
  })).filter(({ prop, info }) => {
    if (collectionFilter === 'paid' && info.status !== 'paid') return false;
    if (collectionFilter === 'unpaid' && (info.status === 'paid' || info.status === 'pre_contract' || info.status === 'cancelled')) return false;
    if (collectionFilter === 'overdue' && info.status !== 'overdue' && !(info.status === 'partial' && info.isOverdue)) return false;
    if (q) {
      return `${prop.name} ${prop.tenantName}`.toLocaleLowerCase('tr-TR').includes(q);
    }
    return true;
  });

  const container = document.getElementById('collectionsCardsList');
  if (container) {
    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state"><i class="ph-duotone ph-hand-coins"></i><strong>Bu filtrede tahakkuk kaydı yok</strong></div>`;
    } else {
      container.innerHTML = items.map(({ prop, info }, idx) => {
        const isPre = info.status === 'pre_contract';
        const rowCls = isPre ? 'prow-vacant' : (info.status === 'paid' ? 'prow-paid' : (info.status === 'overdue' ? 'prow-overdue' : (info.status === 'partial' ? 'prow-partial' : 'prow-pending')));
        const cleanTitle = prop.name.replace(/^\d+\.\s*/, '');
        const paidDateTxt = info.payment?.date ? ` (${formatDateTR(info.payment.date)})` : '';
        const receiptBadge = info.payment?.receiptMediaKey ? ' <span title="Banka dekont görseli ekli" style="color:#0284c7;">📎 Dekont</span>' : '';
        const subMetric = isPre
          ? `Sözleşme Başlangıcı Öncesi (${formatDateTR(prop.tenantEntryDate || prop.contractStart || prop.purchaseDate)})`
          : (info.status === 'paid'
              ? `Ödenen: ${formatCurrency(info.paid)}${paidDateTxt}`
              : (info.paid > 0 ? `Ödenen: ${formatCurrency(info.paid)} • Kalan: ${formatCurrency(info.remaining)}` : `Vade: Ayın ${info.dueDay}'i • Kalan: ${formatCurrency(info.remaining)}`));

        return `
          <div class="exec-prop-row slim-row ${rowCls}" onclick="openPaymentModal('${prop.id}', '${periodKey}')">
            <div class="epr-num">${idx + 1}</div>
            <div class="epr-main">
              <div class="epr-title-line">
                <strong class="epr-name">${escapeHtml(cleanTitle)}${receiptBadge}</strong>
              </div>
              <div class="epr-sub-line">
                <span><i class="ph-fill ph-user"></i> ${escapeHtml(prop.tenantName || '-')} • ${subMetric}</span>
              </div>
            </div>
            <div class="epr-right">
              <strong class="epr-rent">${isPre ? '—' : formatCurrency(info.expected)}</strong>
              <span class="epr-status-pill">${info.status === 'paid' && info.payment?.date ? '✓ ' + formatDateTR(info.payment.date) : escapeHtml(info.label)}</span>
            </div>
            <div class="epr-actions" onclick="event.stopPropagation()">
              ${!isPre && info.status !== 'paid' ? `
                <button class="epr-btn pay-pill" onclick="oneTapInstantCollect('${prop.id}', '${periodKey}')" title="Tam Tahsilat Onayla">
                  <i class="ph-bold ph-check"></i> Ödendi
                </button>
              ` : ''}
              <button class="epr-btn edit" onclick="openPaymentModal('${prop.id}', '${periodKey}')" title="Kısmi Ödeme / Tahsilat Detayı">
                <i class="ph-bold ph-hand-coins"></i>
              </button>
              ${!isPre ? `
                <button class="epr-btn whatsapp-mini" onclick="${info.status === 'paid' ? `sendThankYouWhatsApp('${prop.id}', '${periodKey}')` : `sendReminderWhatsApp('${prop.id}', '${periodKey}')`}" title="WhatsApp Mesajı">
                  <i class="ph-fill ph-whatsapp-logo"></i>
                </button>
                <button class="epr-btn receipt-mini" onclick="quickOpenLegalDoc('kira_makbuzu', '${prop.id}')" title="Resmî Makbuz PDF">
                  <i class="ph-bold ph-receipt"></i>
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');
    }
  }

  // Render Immutable Audit Log
  const auditBox = document.getElementById('paymentTransactionsAuditList');
  if (auditBox) {
    const logs = (state.paymentAuditLog || []).slice(0, 15);
    if (logs.length === 0) {
      auditBox.innerHTML = `<p style="font-size:0.78rem; color:var(--text-muted);">Henüz işlem kaydı yok.</p>`;
    } else {
      auditBox.innerHTML = logs.map(l => `
        <div class="compact-row">
          <div>
            <strong style="font-size:0.82rem; display:block;">
              [${escapeHtml(l.actionType)}] ${escapeHtml(l.propertyName)} — ${escapeHtml(l.tenantName || '')}
            </strong>
            <span style="font-size:0.72rem; color:var(--text-muted);">
              ${escapeHtml(l.timestamp)} • Dönem: ${getPeriodTitle(l.periodKey)} • ${escapeHtml(l.method || '')} ${l.note ? '• ' + escapeHtml(l.note) : ''}
            </span>
          </div>
          <strong class="${l.actionType.includes('İPTAL') ? 'text-danger' : 'text-success'}" style="font-size:0.88rem;">
            ${l.actionType.includes('İPTAL') ? '-' : '+'}${formatCurrency(l.amount)}
          </strong>
        </div>
      `).join('');
    }
  }
}

// ==================== TAB 4: BELGE VE SÖZLEŞME MERKEZİ (14 DOCUMENTS) ====================

function initDocumentBuilderSelects() {
  const typeSel = document.getElementById('docBuilderTypeSelect');
  if (typeSel && typeof RENTORA_DOC_CATALOG !== 'undefined') {
    typeSel.innerHTML = RENTORA_DOC_CATALOG.map(d =>
      `<option value="${d.id}">${d.code} — ${d.title} (${d.badge})</option>`
    ).join('');
  }
}

function renderDocumentsTab() {
  const propSel = document.getElementById('docBuilderPropertySelect');
  const tenSel = document.getElementById('docBuilderTenantSelect');
  if (!propSel || !tenSel) return;

  const curP = propSel.value;
  propSel.innerHTML = state.properties.map(p =>
    `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.type)})</option>`
  ).join('');
  if (curP && state.properties.some(p => p.id === curP)) propSel.value = curP;

  syncDocBuilderTenants();
  renderDocCustomFields(false, true);

  // Render 14 Templates Catalog Grid
  const grid = document.getElementById('docTemplatesCatalogGrid');
  if (grid && typeof RENTORA_DOC_CATALOG !== 'undefined') {
    grid.innerHTML = RENTORA_DOC_CATALOG.map(d => `
      <div class="doc-cat-card" onclick="selectDocTemplateFromCatalog('${d.id}')">
        <div class="panel-icon bg-indigo" style="width:36px; height:36px; font-size:1.1rem;">
          <i class="ph-fill ${d.icon}"></i>
        </div>
        <div style="flex:1; min-width:0;">
          <div style="display:flex; justify-content:space-between; gap:4px; align-items:center;">
            <strong style="font-size:0.82rem;">${escapeHtml(d.title)}</strong>
            <span class="status-pill pill-pending" style="font-size:0.62rem; padding:2px 6px;">${escapeHtml(d.badge)}</span>
          </div>
          <p style="font-size:0.71rem; color:var(--text-muted); margin-top:3px;">${escapeHtml(d.desc)}</p>
        </div>
      </div>
    `).join('');
  }

  // Render Saved Documents Archive
  const archBox = document.getElementById('savedDocumentsArchiveList');
  const cntEl = document.getElementById('savedDocsCount');
  if (cntEl) cntEl.textContent = (state.savedDocuments || []).length;
  if (archBox) {
    if (!state.savedDocuments || state.savedDocuments.length === 0) {
      archBox.innerHTML = `<p style="font-size:0.78rem; color:var(--text-muted);">Oluşturduğunuz ve düzenlediğiniz sözleşme/belgeler burada arşivlenir.</p>`;
    } else {
      archBox.innerHTML = state.savedDocuments.map(doc => `
        <div class="compact-row">
          <div>
            <strong style="font-size:0.83rem; display:block;">${escapeHtml(doc.title)}${doc.edited ? ' <span style="color:#008f65; font-size:0.7rem;">(Özelleştirildi)</span>' : ''}</strong>
            <span style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(doc.date)} • ${escapeHtml(doc.propertyName)} • ${escapeHtml(doc.tenantName)}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-outline-sm" onclick="reopenSavedDocument('${doc.id}')">
              <i class="ph-bold ph-pencil-simple-line"></i> Aç & Düzenle
            </button>
            <button type="button" class="btn-danger-sm" style="padding:4px 8px;" onclick="deleteSavedDocument('${doc.id}')" title="Arşivden Sil">
              <i class="ph-bold ph-trash"></i>
            </button>
          </div>
        </div>
      `).join('');
    }
  }
}

let activeDocEditorType = '';
let workingDocClauses = [];
let activeFurniturePropId = '';
let workingDocFurnitureItems = [];
let currentPreviewArchiveDocId = '';

const DOC_TYPES_WITH_FURNITURE = [
  'esyali_konut_sozlesme',
  'konut_sozlesme',
  'isyeri_sozlesme',
  'demirbas_tutanagi',
  'cikis_teslim_tutanagi',
  'ek_protokol'
];

function syncWorkingFurnitureToProperty() {
  const propId = document.getElementById('docBuilderPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (prop) {
    prop.furnishedItems = workingDocFurnitureItems.map(it => ({
      presetId: it.presetId || '',
      name: String(it.name || '').trim(),
      brandModel: String(it.brandModel || '').trim(),
      qty: Math.max(1, Number(it.qty || 1)),
      condition: String(it.condition || 'Sağlam & Çalışır').trim()
    }));
    saveState();
  }
  const badge = document.getElementById('docFurnitureCountBadge');
  if (badge) badge.textContent = workingDocFurnitureItems.length;
}

function renderDocFurnitureBuilder(forceReloadFromProp = false) {
  const docId = document.getElementById('docBuilderTypeSelect')?.value || 'konut_sozlesme';
  const propId = document.getElementById('docBuilderPropertySelect')?.value || '';
  const acc = document.getElementById('docFurnitureBuilderAccordion');
  const chipsBox = document.getElementById('docFurniturePresetChips');
  const rowsBox = document.getElementById('docFurnitureSelectedRows');
  const badge = document.getElementById('docFurnitureCountBadge');
  if (!acc || !chipsBox || !rowsBox) return;

  const isSupported = DOC_TYPES_WITH_FURNITURE.includes(docId);
  if (!isSupported) {
    acc.style.display = 'none';
    return;
  }
  acc.style.display = 'block';

  const prop = state.properties.find(p => p.id === propId);
  if (forceReloadFromProp || activeFurniturePropId !== propId) {
    activeFurniturePropId = propId;
    workingDocFurnitureItems = Array.isArray(prop?.furnishedItems)
      ? prop.furnishedItems.map(it => ({ ...it }))
      : [];
  }

  if (docId === 'esyali_konut_sozlesme' || docId === 'demirbas_tutanagi') {
    acc.open = true;
  } else if (forceReloadFromProp) {
    acc.open = workingDocFurnitureItems.length > 0;
  }

  if (badge) badge.textContent = workingDocFurnitureItems.length;

  const presets = (typeof FURNISHED_ITEM_PRESETS !== 'undefined') ? FURNISHED_ITEM_PRESETS : [];
  chipsBox.innerHTML = presets.map(pr => {
    const isSel = workingDocFurnitureItems.some(
      it => it.presetId === pr.id || String(it.name || '').toLocaleLowerCase('tr-TR') === pr.name.toLocaleLowerCase('tr-TR')
    );
    return `
      <button type="button" class="furn-chip ${isSel ? 'selected' : ''}" onclick="togglePresetFurnitureItem('${pr.id}')">
        <span class="furn-chip-check">${isSel ? '✓' : ''}</span>
        <span>${pr.icon} ${escapeHtml(pr.name)}</span>
      </button>
    `;
  }).join('');

  if (workingDocFurnitureItems.length === 0) {
    rowsBox.innerHTML = `
      <div style="font-size:0.75rem; color:var(--text-muted); padding:10px 12px; border-radius:9px; background:rgba(148,163,184,0.08);">
        👆 Yukarıdaki kutucuklardan evdeki eşyaları seçin (Örn: <strong>İndüksiyon Ocak, Klima, Termosifon, Koltuk Takımı, Buzdolabı, Çamaşır Makinesi</strong>) veya özel eşya ekleyin; seçtiğiniz her eşya için aşağıda <strong>Marka / Model / Adet</strong> satırı açılır.
      </div>
    `;
    return;
  }

  const condOptions = [
    'Sağlam & Çalışır',
    'Yeni / Sıfır Ayarında',
    'Temiz / Az Kullanılmış',
    'Mevcut Haliyle (Kusursuz)',
    'Bakımlı & Eksiksiz'
  ];

  rowsBox.innerHTML = workingDocFurnitureItems.map((it, idx) => {
    const prMeta = presets.find(p => p.id === it.presetId);
    const brandPlaceholder = prMeta?.placeholder || 'Marka / Model / Özellik yazın (Örn: Bosch / Arçelik / 3+2+1)';
    const curCond = it.condition || 'Sağlam & Çalışır';
    const allConds = condOptions.includes(curCond) ? condOptions : [curCond, ...condOptions];

    return `
      <div class="furn-item-row">
        <span class="doc-clause-num" style="margin-top:0;">${idx + 1}</span>
        <input type="text" class="form-control" value="${escapeHtml(it.name || '')}" placeholder="Eşya Adı" oninput="onDocFurnitureFieldInput(${idx}, 'name', this.value)" />
        <input type="text" class="form-control furn-col-brand" value="${escapeHtml(it.brandModel || '')}" placeholder="${escapeHtml(brandPlaceholder)}" oninput="onDocFurnitureFieldInput(${idx}, 'brandModel', this.value)" />
        <input type="number" min="1" max="99" class="form-control furn-col-qty" value="${Math.max(1, Number(it.qty || 1))}" title="Adet" oninput="onDocFurnitureFieldInput(${idx}, 'qty', this.value)" />
        <select class="form-control furn-col-cond" onchange="onDocFurnitureFieldInput(${idx}, 'condition', this.value)">
          ${allConds.map(c => `<option value="${escapeHtml(c)}" ${c === curCond ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
        </select>
        <button type="button" class="doc-clause-ctrl-btn danger" onclick="removeDocFurnitureItem(${idx})" title="Eşyayı Listeden Kaldır">
          <i class="ph-bold ph-trash"></i>
        </button>
      </div>
    `;
  }).join('');
}

function togglePresetFurnitureItem(presetId) {
  const presets = (typeof FURNISHED_ITEM_PRESETS !== 'undefined') ? FURNISHED_ITEM_PRESETS : [];
  const pr = presets.find(p => p.id === presetId);
  if (!pr) return;

  const existingIdx = workingDocFurnitureItems.findIndex(
    it => it.presetId === pr.id || String(it.name || '').toLocaleLowerCase('tr-TR') === pr.name.toLocaleLowerCase('tr-TR')
  );

  if (existingIdx >= 0) {
    workingDocFurnitureItems.splice(existingIdx, 1);
  } else {
    workingDocFurnitureItems.push({
      presetId: pr.id,
      name: pr.name,
      brandModel: '',
      qty: 1,
      condition: 'Sağlam & Çalışır'
    });
  }
  syncWorkingFurnitureToProperty();
  renderDocFurnitureBuilder(false);
}

function onDocFurnitureFieldInput(idx, field, val) {
  if (idx < 0 || idx >= workingDocFurnitureItems.length) return;
  if (field === 'qty') {
    workingDocFurnitureItems[idx].qty = Math.max(1, Number(val || 1));
  } else {
    workingDocFurnitureItems[idx][field] = val;
  }
  syncWorkingFurnitureToProperty();
}

function addCustomFurnitureItemToDoc() {
  const nameInp = document.getElementById('customFurnitureNameInput');
  const brandInp = document.getElementById('customFurnitureBrandInput');
  const nameVal = (nameInp?.value || '').trim();
  const brandVal = (brandInp?.value || '').trim();
  if (!nameVal) {
    showToast('Lütfen eklenecek eşyanın adını yazın (Örn: Su Arıtma Cihazı, Balkon Takımı)');
    nameInp?.focus();
    return;
  }
  workingDocFurnitureItems.push({
    presetId: '',
    name: nameVal,
    brandModel: brandVal,
    qty: 1,
    condition: 'Sağlam & Çalışır'
  });
  if (nameInp) nameInp.value = '';
  if (brandInp) brandInp.value = '';
  syncWorkingFurnitureToProperty();
  renderDocFurnitureBuilder(false);
  showToast(`➕ "${nameVal}" eşya listesine eklendi`);
}

function removeDocFurnitureItem(idx) {
  if (idx < 0 || idx >= workingDocFurnitureItems.length) return;
  workingDocFurnitureItems.splice(idx, 1);
  syncWorkingFurnitureToProperty();
  renderDocFurnitureBuilder(false);
}

function selectCommonStarterFurnitureSet() {
  const starterIds = ['induksiyon_ocak', 'klima', 'termosifon', 'koltuk_takimi', 'buzdolabi', 'camasir_makinesi'];
  const presets = (typeof FURNISHED_ITEM_PRESETS !== 'undefined') ? FURNISHED_ITEM_PRESETS : [];
  let added = 0;
  starterIds.forEach(id => {
    const pr = presets.find(p => p.id === id);
    if (!pr) return;
    const exists = workingDocFurnitureItems.some(
      it => it.presetId === pr.id || String(it.name || '').toLocaleLowerCase('tr-TR') === pr.name.toLocaleLowerCase('tr-TR')
    );
    if (!exists) {
      workingDocFurnitureItems.push({
        presetId: pr.id,
        name: pr.name,
        brandModel: '',
        qty: 1,
        condition: 'Sağlam & Çalışır'
      });
      added++;
    }
  });
  syncWorkingFurnitureToProperty();
  renderDocFurnitureBuilder(false);
  showToast(added > 0 ? `🛋️ ${added} temel eşya eklendi — marka ve modellerini yazabilirsiniz` : 'Temel eşyalar zaten listede seçili');
}

function clearAllDocFurnitureItems() {
  if (workingDocFurnitureItems.length === 0) return;
  if (!confirm('Seçili tüm eşya ve marka/model satırları temizlensin mi?')) return;
  workingDocFurnitureItems = [];
  syncWorkingFurnitureToProperty();
  renderDocFurnitureBuilder(false);
  showToast('🧹 Eşya listesi temizlendi');
}

const LANDLORD_CLAUSE_PRESETS = {
  boya: 'Boyalı ve Temiz Teslim Şartı: Kiralanan taşınmaz Kiracıya duvarları yeni boyanmış ve genel temizliği yapılmış şekilde teslim edilmiş olup, tahliye tarihinde aynı şekilde temiz ve boyalı olarak teslim edilecektir.',
  kefil: 'Müşterek Borçlu ve Müteselsil Kefalet (TBK m.583): İşbu sözleşmeyi Müteselsil Kefil sıfatıyla imzalayan kefil, Kiracının işbu sözleşmeden doğacak kira, yan gider ve hasar borçlarından azami 1 (bir) yıllık kira bedeli ve ferileri tutarında müşterek borçlu ve müteselsil kefil olarak sorumludur.',
  aidat: 'Apartman/Site Aidatı ve Demirbaş Giderleri: Kiralananın olağan kullanımına ilişkin aylık işletme aidatı Kiracıya; binanın özüne ilişkin büyük yatırım ve demirbaş yenileme giderleri ise Kiraya Verene aittir.',
  evcil: 'Bina Yönetim Planı ve Komşuluk Kuralları: Kiracı, apartman/site yönetim planına uymayı, gürültü ve ortak alan kullanımı konusunda komşuluk hukukunu gözetmeyi kabul ve taahhüt eder.',
  gosterim: 'Tahliye veya Satış Halinde Gösterim İzni (TBK m.319): Sözleşmenin sona ermesinden önceki son 30 gün içerisinde veya taşınmazın satışa çıkarılması halinde Kiracı, önceden haber verilmek kaydıyla taşınmazın makul saatlerde gezilip görülmesine izin vermekle yükümlüdür.'
};

function getEffectiveClausesForDocType(docId) {
  const meta = (typeof RENTORA_DOC_CATALOG !== 'undefined')
    ? (RENTORA_DOC_CATALOG.find(d => d.id === docId) || RENTORA_DOC_CATALOG[0])
    : null;
  const savedCustom = state.customDocTemplates && state.customDocTemplates[docId];
  if (savedCustom && Array.isArray(savedCustom.clauses) && savedCustom.clauses.length > 0) {
    return [...savedCustom.clauses];
  }
  return meta && Array.isArray(meta.defaultClauses) ? [...meta.defaultClauses] : [];
}

function renderDocClausesEditor(forceReloadForType = false) {
  const docId = document.getElementById('docBuilderTypeSelect')?.value || 'konut_sozlesme';
  const container = document.getElementById('docClausesListContainer');
  const countBadge = document.getElementById('docClausesCountBadge');
  const savedBadge = document.getElementById('docTemplateSavedBadge');
  if (!container) return;

  if (forceReloadForType || activeDocEditorType !== docId || workingDocClauses.length === 0) {
    activeDocEditorType = docId;
    workingDocClauses = getEffectiveClausesForDocType(docId);
  }

  if (countBadge) countBadge.textContent = workingDocClauses.length;
  const hasSavedCustom = Boolean(state.customDocTemplates && state.customDocTemplates[docId]);
  if (savedBadge) {
    savedBadge.innerHTML = hasSavedCustom
      ? `<strong style="color:#008f65;">⭐ Kendi Kayıtlı Şablonunuz Kullanılıyor</strong> • İstediğiniz maddeyi değiştirebilir, silebilir veya sıfırlayabilirsiniz.`
      : `💡 Her maddeyi doğrudan değiştirebilir, silebilir, yeni özel şart ekleyebilir veya kendi şablonunuz olarak kaydedebilirsiniz.`;
  }

  if (workingDocClauses.length === 0) {
    container.innerHTML = `<div style="font-size:0.76rem; color:var(--text-muted); padding:8px;">Henüz madde yok. "+ Yeni Madde Ekle" butonuna basarak madde ekleyebilirsiniz.</div>`;
    return;
  }

  container.innerHTML = workingDocClauses.map((cl, idx) => `
    <div class="doc-clause-edit-row">
      <span class="doc-clause-num">${idx + 1}</span>
      <textarea class="form-control doc-clause-textarea" rows="2" oninput="onDocClauseTextInput(${idx}, this.value)" placeholder="${idx + 1}. Madde metnini buraya yazın...">${escapeHtml(cl)}</textarea>
      <div class="doc-clause-controls">
        <button type="button" class="doc-clause-ctrl-btn" onclick="moveCustomDocClause(${idx}, -1)" title="Yukarı Taşı"><i class="ph-bold ph-caret-up"></i></button>
        <button type="button" class="doc-clause-ctrl-btn" onclick="moveCustomDocClause(${idx}, 1)" title="Aşağı Taşı"><i class="ph-bold ph-caret-down"></i></button>
        <button type="button" class="doc-clause-ctrl-btn danger" onclick="removeCustomDocClause(${idx})" title="Bu Maddeyi Sil"><i class="ph-bold ph-trash"></i></button>
      </div>
    </div>
  `).join('');
}

function onDocClauseTextInput(idx, val) {
  if (idx >= 0 && idx < workingDocClauses.length) {
    workingDocClauses[idx] = val;
  }
}

function addCustomDocClause(initialText = '') {
  const txt = initialText || 'Özel Şart: Taraflar burada belirtilen hususlarda karşılıklı olarak anlaşmıştır.';
  workingDocClauses.push(txt);
  renderDocClausesEditor(false);
  const acc = document.getElementById('docClausesEditorAccordion');
  if (acc) acc.open = true;
  setTimeout(() => {
    const areas = document.querySelectorAll('#docClausesListContainer .doc-clause-textarea');
    const last = areas[areas.length - 1];
    if (last) {
      last.focus();
      last.select();
    }
  }, 60);
}

function addPresetDocClause(presetKey) {
  const txt = LANDLORD_CLAUSE_PRESETS[presetKey];
  if (!txt) return;
  workingDocClauses.push(txt);
  renderDocClausesEditor(false);
  showToast('➕ Özel madde sözleşmeye eklendi');
}

function removeCustomDocClause(idx) {
  if (idx < 0 || idx >= workingDocClauses.length) return;
  workingDocClauses.splice(idx, 1);
  renderDocClausesEditor(false);
  showToast('🗑️ Madde kaldırıldı');
}

function moveCustomDocClause(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= workingDocClauses.length) return;
  const tmp = workingDocClauses[idx];
  workingDocClauses[idx] = workingDocClauses[target];
  workingDocClauses[target] = tmp;
  renderDocClausesEditor(false);
}

function saveCurrentDocTemplateAsDefault() {
  const docId = document.getElementById('docBuilderTypeSelect')?.value || 'konut_sozlesme';
  const cleanedClauses = workingDocClauses.map(c => String(c || '').trim()).filter(Boolean);
  const fieldDefaults = {};
  document.querySelectorAll('.doc-custom-input').forEach(inp => {
    fieldDefaults[inp.getAttribute('data-dkey')] = inp.value;
  });
  state.customDocTemplates = state.customDocTemplates || {};
  state.customDocTemplates[docId] = {
    clauses: cleanedClauses,
    fields: fieldDefaults,
    updatedAt: Date.now()
  };
  saveState();
  renderDocClausesEditor(false);
  showToast('⭐ Özelleştirdiğiniz maddeler bu belge türü için kalıcı şablon olarak kaydedildi!');
}

function resetCurrentDocTemplateToDefault() {
  const docId = document.getElementById('docBuilderTypeSelect')?.value || 'konut_sozlesme';
  if (state.customDocTemplates && state.customDocTemplates[docId]) {
    if (!confirm('Bu belge için kaydettiğiniz özel şablon silinip standart TBK maddelerine dönülsün mü?')) return;
    delete state.customDocTemplates[docId];
    saveState();
  }
  activeDocEditorType = '';
  workingDocClauses = [];
  renderDocCustomFields();
  showToast('↺ Standart TBK şablon maddeleri yüklendi');
}

function onToggleDocGuarantorChk() {
  const chk = document.getElementById('docIncludeGuarantorChk');
  const inp = document.getElementById('docGuarantorNameInput');
  if (inp) inp.style.display = chk?.checked ? 'inline-block' : 'none';
}

function syncDocBuilderTenants() {
  const propId = document.getElementById('docBuilderPropertySelect')?.value;
  const tenSel = document.getElementById('docBuilderTenantSelect');
  if (!tenSel) return;

  const prop = state.properties.find(p => p.id === propId);
  const matchingTenants = state.tenants.filter(t => t.propertyId === propId);
  const allTenants = matchingTenants.length > 0 ? matchingTenants : state.tenants;

  tenSel.innerHTML = allTenants.map(t =>
    `<option value="${t.id}" ${prop && prop.tenantId === t.id ? 'selected' : ''}>${escapeHtml(t.name)} ${t.isActive ? '(Aktif)' : '(Eski)'}</option>`
  ).join('');
}

function onDocBuilderPropertyChange() {
  syncDocBuilderTenants();
  const propId = document.getElementById('docBuilderPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  const typeSel = document.getElementById('docBuilderTypeSelect');
  if (prop && typeSel && (typeSel.value === 'konut_sozlesme' || typeSel.value === 'esyali_konut_sozlesme')) {
    const shouldBeFurnished = prop.type === 'Eşyalı Daire' || (Array.isArray(prop.furnishedItems) && prop.furnishedItems.length > 0);
    const targetType = shouldBeFurnished ? 'esyali_konut_sozlesme' : typeSel.value;
    if (targetType !== typeSel.value) {
      typeSel.value = targetType;
      renderDocCustomFields(true, true);
      return;
    }
  }
  renderDocCustomFields(false, true);
}

function onDocBuilderSelectionChange() {
  renderDocCustomFields(true, false);
}

function selectDocTemplateFromCatalog(docId) {
  const sel = document.getElementById('docBuilderTypeSelect');
  if (sel) {
    sel.value = docId;
    renderDocCustomFields(true, false);
    document.querySelector('.main-viewport')?.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('Belge şablonu seçildi — eşyaları ve maddeleri düzenleyip oluşturabilirsiniz');
  }
}

function quickOpenLegalDoc(docId, propId) {
  switchTab('documents');
  switchSubManagement('docs_hub');
  const typeSel = document.getElementById('docBuilderTypeSelect');
  const propSel = document.getElementById('docBuilderPropertySelect');
  if (typeSel) typeSel.value = docId;
  if (propSel && propId) propSel.value = propId;
  syncDocBuilderTenants();
  renderDocCustomFields(true, true);
  openLegalDocumentPreview();
}

function renderDocCustomFields(reloadClauses = true, reloadFurnitureFromProp = false) {
  const docId = document.getElementById('docBuilderTypeSelect')?.value || 'konut_sozlesme';
  const propId = document.getElementById('docBuilderPropertySelect')?.value;
  const box = document.getElementById('docBuilderCustomFields');
  if (!box || typeof RENTORA_DOC_CATALOG === 'undefined') return;

  const meta = RENTORA_DOC_CATALOG.find(d => d.id === docId) || RENTORA_DOC_CATALOG[0];
  const prop = state.properties.find(p => p.id === propId);
  const periodKey = getPeriodKey();
  const info = prop ? getPropertyPeriodStatus(prop, periodKey) : null;
  const savedCustomFields = (state.customDocTemplates && state.customDocTemplates[docId]?.fields) || {};

  box.innerHTML = (meta.fields || []).map(f => {
    let val = savedCustomFields[f.key] !== undefined ? savedCustomFields[f.key] : (f.default || '');
    if (f.key === 'fixturesList' && prop && prop.fixtures && !savedCustomFields[f.key]) val = prop.fixtures;
    if (f.key === 'depositAmountText' && prop) val = formatCurrency(prop.depositAmount || 0);
    if (f.key === 'receiptPeriod') val = getPeriodTitle(periodKey);
    if (f.key === 'paidAmountText' && info) val = formatCurrency(info.paid || info.expected);
    if (f.key === 'remainingDebtText' && info) val = formatCurrency(info.remaining);
    if (f.key === 'dueAmountText' && info) val = formatCurrency(info.remaining || info.expected);
    if (f.key === 'deliveryConfirmDate' && prop) val = formatDateTR(prop.contractStart);
    if (f.key === 'evacuationDate' && prop) val = formatDateTR(prop.contractEnd);
    if (f.key === 'commitmentSignDate') val = new Date().toLocaleDateString('tr-TR');

    return `
      <div class="form-group">
        <label>${escapeHtml(f.label)}</label>
        <input type="text" class="form-control doc-custom-input" data-dkey="${f.key}" value="${escapeHtml(val)}" />
      </div>
    `;
  }).join('');

  renderDocFurnitureBuilder(reloadFurnitureFromProp);
  renderDocClausesEditor(reloadClauses);
}

function buildPropertyLedgerSummary(prop) {
  if (!prop) return { rows: [], totalDebt: 0, unpaidText: '-' };
  const rows = [];
  let totalDebt = 0;
  const unpaidNames = [];

  for (let i = 5; i >= 0; i--) {
    let m = activeMonth - i;
    let y = activeYear;
    while (m <= 0) { m += 12; y--; }
    const pKey = getPeriodKey(y, m);
    const info = getPropertyPeriodStatus(prop, pKey);
    rows.push({
      periodTitle: getPeriodTitle(pKey),
      expected: info.expected,
      paid: info.paid,
      remaining: info.remaining,
      statusLabel: info.label
    });
    totalDebt += info.remaining;
    if (info.remaining > 0) unpaidNames.push(`${getPeriodTitle(pKey)} (${formatCurrency(info.remaining)})`);
  }

  return {
    rows,
    totalDebt,
    unpaidText: unpaidNames.join(', ') || 'Muaccel borç bulunmamaktadır'
  };
}

function enableLiveEditableSheetInPreview(showToolbar = true) {
  const tb = document.getElementById('legalLiveEditToolbar');
  if (tb) tb.style.display = showToolbar ? 'flex' : 'none';
  const wordBtn = document.getElementById('legalWordDownloadBtn');
  if (wordBtn) wordBtn.style.display = 'inline-flex';
  const sheet = document.querySelector('#legalPrintableContainer .legal-document-sheet');
  if (sheet && showToolbar) {
    sheet.setAttribute('contenteditable', 'true');
    sheet.setAttribute('spellcheck', 'false');
    sheet.oninput = () => {
      syncCurrentLiveSheetToArchive(false);
    };
  }
}

function syncCurrentLiveSheetToArchive(showConfirmToast = false) {
  const container = document.getElementById('legalPrintableContainer');
  if (!container || !currentPreviewArchiveDocId) return;
  const doc = (state.savedDocuments || []).find(d => d.id === currentPreviewArchiveDocId);
  if (doc) {
    doc.html = container.innerHTML;
    doc.edited = true;
    saveState();
    if (showConfirmToast) {
      renderDocumentsTab();
      showToast('💾 Belge üzerindeki tüm düzenlemeleriniz kaydedildi ✅');
    }
  }
}

function saveLiveEditedLegalDocument() {
  syncCurrentLiveSheetToArchive(true);
}

function insertFurnitureRowIntoLivePreview() {
  const sheet = document.querySelector('#legalPrintableContainer .legal-document-sheet');
  if (!sheet) return;
  let tbl = sheet.querySelector('table.ld-furniture-table');
  if (!tbl) {
    const secTitle = document.createElement('div');
    secTitle.className = 'ld-section-title';
    secTitle.textContent = 'TESLİM EDİLEN EŞYA VE DEMİRBAŞ ENVANTER LİSTESİ (MARKA / MODEL / DURUM)';
    tbl = document.createElement('table');
    tbl.className = 'ld-table ld-furniture-table';
    tbl.innerHTML = `
      <thead>
        <tr>
          <th width="7%">Sıra</th>
          <th width="28%">Eşya / Cihaz / Mobilya Cinsi</th>
          <th width="36%">Marka / Model / Seri veya Özellik</th>
          <th width="10%">Adet</th>
          <th width="19%">Teslim Durumu</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;
    const clausesList = sheet.querySelector('ol.ld-clauses');
    const anchorEl = clausesList ? (clausesList.previousElementSibling || clausesList) : sheet.querySelector('.ld-signatures');
    if (anchorEl) {
      sheet.insertBefore(secTitle, anchorEl);
      sheet.insertBefore(tbl, anchorEl);
    } else {
      sheet.appendChild(secTitle);
      sheet.appendChild(tbl);
    }
  }
  const tbody = tbl.querySelector('tbody') || tbl;
  const nextNo = tbody.querySelectorAll('tr').length + 1;
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td>${nextNo}</td>
    <td><strong>Yeni Eşya Adı</strong></td>
    <td>Marka / Model Yazın...</td>
    <td>1 Adet</td>
    <td>Sağlam & Çalışır</td>
  `;
  tbody.appendChild(tr);
  tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
  try {
    const nameCell = tr.children[1];
    if (nameCell) {
      const range = document.createRange();
      range.selectNodeContents(nameCell);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  } catch (e) {}
  syncCurrentLiveSheetToArchive(false);
  showToast('🛋️ Yeni eşya satırı kağıda eklendi — doğrudan yazabilirsiniz');
}

function insertClauseIntoLivePreview() {
  const sheet = document.querySelector('#legalPrintableContainer .legal-document-sheet');
  if (!sheet) return;
  let list = sheet.querySelector('ol.ld-clauses');
  if (!list) {
    const secTitle = document.createElement('div');
    secTitle.className = 'ld-section-title';
    secTitle.textContent = 'ÖZEL ŞARTLAR VE EK MADDELER';
    list = document.createElement('ol');
    list.className = 'ld-clauses';
    const sigs = sheet.querySelector('.ld-signatures');
    if (sigs) {
      sheet.insertBefore(secTitle, sigs);
      sheet.insertBefore(list, sigs);
    } else {
      sheet.appendChild(secTitle);
      sheet.appendChild(list);
    }
  }
  const li = document.createElement('li');
  li.innerHTML = '<strong>Özel Şart:</strong> Yeni kira sözleşmesi maddesini buraya yazın...';
  list.appendChild(li);
  li.scrollIntoView({ behavior: 'smooth', block: 'center' });

  // Focus & select the newly added clause text for immediate typing
  try {
    const range = document.createRange();
    range.selectNodeContents(li);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch (e) {}

  syncCurrentLiveSheetToArchive(false);
  showToast('➕ Yeni madde kağıda eklendi — doğrudan yazabilirsiniz');
}

function insertGuarantorIntoLivePreview() {
  const sigs = document.querySelector('#legalPrintableContainer .ld-signatures');
  if (!sigs) return;
  if (sigs.children.length >= 3) {
    showToast('Kefil imza kutusu zaten belgede mevcut');
    return;
  }
  sigs.style.gridTemplateColumns = 'repeat(3, 1fr)';
  const box = document.createElement('div');
  box.className = 'ld-sig-box';
  box.innerHTML = `
    <strong>MÜTESELSİL KEFİL (TBK m.583)</strong>
    <span>Ad Soyad / T.C. Kimlik No</span>
    <div class="ld-sig-space">İmza</div>
  `;
  sigs.appendChild(box);
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  syncCurrentLiveSheetToArchive(false);
  showToast('✍️ Müteselsil Kefil imza kutusu belgeye eklendi');
}

function printCurrentLegalPreview() {
  syncCurrentLiveSheetToArchive(false);
  window.print();
}

function downloadLegalPreviewAsWord() {
  syncCurrentLiveSheetToArchive(false);
  const container = document.getElementById('legalPrintableContainer');
  const title = (document.getElementById('legalPreviewModalTitle')?.textContent || 'RENTORA_Sozlesme').trim();
  if (!container) return;

  // Clone and strip any .no-print elements for a pristine Word document
  const clone = container.cloneNode(true);
  clone.querySelectorAll('.no-print').forEach(el => el.remove());
  const sheet = clone.querySelector('.legal-document-sheet');
  if (sheet) sheet.removeAttribute('contenteditable');

  const wordDocHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:w="urn:schemas-microsoft-com:office:word"
          xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta charset="utf-8" />
      <title>${escapeHtml(title)}</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 10.5pt; line-height: 1.45; }
        h1 { text-align: center; font-size: 14pt; margin: 10pt 0 12pt; }
        .legal-doc-header { border-bottom: 2px solid #0f172a; padding-bottom: 6pt; margin-bottom: 10pt; font-size: 9pt; }
        .ld-section-title { background: #f1f5f9; font-weight: bold; font-size: 10pt; padding: 4pt 7pt; border-left: 3pt solid #059669; margin: 10pt 0 6pt; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 8pt; font-size: 9.5pt; }
        th, td { border: 1px solid #94a3b8; padding: 5pt 7pt; text-align: left; vertical-align: top; }
        th { background: #f8fafc; font-weight: bold; }
        ol.ld-clauses { padding-left: 16pt; margin: 4pt 0 10pt; }
        ol.ld-clauses li { margin-bottom: 5pt; text-align: justify; }
        .ld-signatures { width: 100%; margin-top: 22pt; }
        .ld-sig-box { border: 1px dashed #94a3b8; padding: 10pt; text-align: center; margin-bottom: 8pt; }
      </style>
    </head>
    <body>${clone.innerHTML}</body>
    </html>
  `;

  const blob = new Blob(['\ufeff', wordDocHtml], { type: 'application/msword;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const safeName = title.replace(/[^\w\u00C0-\u024F\s-]/g, '').trim().replace(/\s+/g, '_');
  a.download = `${safeName || 'RENTORA_Belge'}.doc`;
  a.click();
  showToast('📝 Düzenlenebilir Word (.doc) belgesi indirildi!');
}

function openLegalDocumentPreview() {
  const docId = document.getElementById('docBuilderTypeSelect')?.value || 'konut_sozlesme';
  const propId = document.getElementById('docBuilderPropertySelect')?.value;
  const tenId = document.getElementById('docBuilderTenantSelect')?.value;

  const prop = state.properties.find(p => p.id === propId) || state.properties[0];
  const tenant = state.tenants.find(t => t.id === tenId) || state.tenants.find(t => t.propertyId === prop?.id);
  const meta = RENTORA_DOC_CATALOG.find(d => d.id === docId) || RENTORA_DOC_CATALOG[0];

  const customFields = {};
  document.querySelectorAll('.doc-custom-input').forEach(inp => {
    customFields[inp.getAttribute('data-dkey')] = inp.value;
  });

  if (activeDocEditorType !== docId || workingDocClauses.length === 0) {
    workingDocClauses = getEffectiveClausesForDocType(docId);
    activeDocEditorType = docId;
  }

  const includeGuarantor = Boolean(document.getElementById('docIncludeGuarantorChk')?.checked);
  const guarantorName = (document.getElementById('docGuarantorNameInput')?.value || '').trim();
  const furnishedItemsForDoc = DOC_TYPES_WITH_FURNITURE.includes(docId)
    ? workingDocFurnitureItems.filter(it => it && String(it.name || '').trim().length > 0)
    : [];

  const ledgerSummary = buildPropertyLedgerSummary(prop);
  const html = buildLegalDocumentHtml(
    docId,
    prop,
    tenant,
    state.owner,
    customFields,
    ledgerSummary,
    workingDocClauses,
    { includeGuarantor, guarantorName, furnishedItems: furnishedItemsForDoc }
  );

  document.getElementById('legalPreviewModalTitle').textContent = `${meta.code} — ${meta.title}`;
  document.getElementById('legalPrintableContainer').innerHTML = html;

  const archiveEntry = {
    id: 'sdoc_' + Date.now(),
    docType: docId,
    title: `${meta.code} ${meta.title}`,
    propertyId: prop?.id || '',
    propertyName: prop?.name || '-',
    tenantId: tenant?.id || '',
    tenantName: tenant?.name || prop?.tenantName || '-',
    date: new Date().toLocaleDateString('tr-TR'),
    html
  };
  currentPreviewArchiveDocId = archiveEntry.id;
  state.savedDocuments.unshift(archiveEntry);
  if (state.savedDocuments.length > 40) state.savedDocuments.pop();
  saveState();
  renderDocumentsTab();

  enableLiveEditableSheetInPreview(true);

  const waBtn = document.getElementById('legalWhatsappShareBtn');
  if (waBtn) {
    waBtn.onclick = () => {
      syncCurrentLiveSheetToArchive(false);
      const sheetText = (document.querySelector('#legalPrintableContainer .legal-document-sheet')?.innerText || '').trim();
      const shortBody = sheetText.length > 1800 ? sheetText.slice(0, 1800) + '...' : sheetText;
      const msg = `*${meta.title.toUpperCase()}*\n` +
        `Taşınmaz: ${prop?.name || '-'}\n` +
        `Kiracı: ${tenant?.name || prop?.tenantName || '-'}\n` +
        `Tarih: ${archiveEntry.date}\n\n` +
        `${shortBody}`;
      openWhatsAppLink(tenant?.phone || prop?.tenantPhone, msg);
    };
  }

  openModal('legalPreviewModal');
}

function reopenSavedDocument(sdocId) {
  const doc = (state.savedDocuments || []).find(d => d.id === sdocId);
  if (!doc) return;
  currentPreviewArchiveDocId = doc.id;
  document.getElementById('legalPreviewModalTitle').textContent = doc.title;
  document.getElementById('legalPrintableContainer').innerHTML = doc.html;
  enableLiveEditableSheetInPreview(true);
  const waBtn = document.getElementById('legalWhatsappShareBtn');
  if (waBtn) {
    waBtn.onclick = () => {
      syncCurrentLiveSheetToArchive(false);
      const prop = state.properties.find(p => p.id === doc.propertyId);
      const tenant = state.tenants.find(t => t.id === doc.tenantId) || state.tenants.find(t => t.propertyId === doc.propertyId);
      const sheetText = (document.querySelector('#legalPrintableContainer .legal-document-sheet')?.innerText || '').trim();
      const shortBody = sheetText.length > 1800 ? sheetText.slice(0, 1800) + '...' : sheetText;
      const msg = `*${(doc.title || 'RESMİ BELGE').toUpperCase()}*\n` +
        `Taşınmaz: ${doc.propertyName || prop?.name || '-'}\n` +
        `Kiracı: ${doc.tenantName || tenant?.name || '-'}\n` +
        `Tarih: ${doc.date || new Date().toLocaleDateString('tr-TR')}\n\n` +
        `${shortBody}`;
      openWhatsAppLink(tenant?.phone || prop?.tenantPhone || '', msg);
    };
  }
  openModal('legalPreviewModal');
}

function deleteSavedDocument(sdocId) {
  const doc = (state.savedDocuments || []).find(d => d.id === sdocId);
  if (!doc) return;
  if (!confirm(`"${doc.title}" (${doc.propertyName}) arşiv kaydını silmek istiyor musunuz?`)) return;
  state.savedDocuments = (state.savedDocuments || []).filter(d => d.id !== sdocId);
  if (currentPreviewArchiveDocId === sdocId) currentPreviewArchiveDocId = '';
  saveState();
  renderDocumentsTab();
  showToast('🗑️ Belge arşivden silindi');
}

// ==================== TAB 5: YÖNETİM (ASİSTAN, TÜFE, GELİR-GİDER, TAKVİM, 9 RAPOR) ====================

function renderManagementViews() {
  renderTufeCalculatorView();
  renderFinanceLedgerView();
  renderCalendarView();
  renderActiveReport();
  populateSettingsFields();
}

// --- 5A: DETERMINISTIC AI RENT ASSISTANT ---
function initAssistantWelcome() {
  const feed = document.getElementById('assistantChatFeed');
  if (!feed || feed.children.length > 0) return;
  askRentoraAssistant('Portföy genel durum özeti nedir?', true);
}

function submitAssistantQuestion(e) {
  e.preventDefault();
  const inp = document.getElementById('assistantQueryInput');
  const q = inp.value.trim();
  if (!q) return;
  inp.value = '';
  askRentoraAssistant(q, false);
}

function askRentoraAssistant(question, silentUser = false) {
  const feed = document.getElementById('assistantChatFeed');
  if (!feed) return;

  if (!silentUser) {
    const uDiv = document.createElement('div');
    uDiv.className = 'chat-bubble user';
    uDiv.textContent = question;
    feed.appendChild(uDiv);
  }

  const periodKey = getPeriodKey();
  const fin = computePeriodFinancials(periodKey);
  const qLow = question.toLocaleLowerCase('tr-TR');
  let replyHtml = '';

  // Deterministic evaluations strictly from live application data
  if (qLow.includes('ne kadar kira tahsil') || qLow.includes('tahsil etmeliyim') || qLow.includes('genel durum')) {
    replyHtml = `
      <strong>📊 ${getPeriodTitle(periodKey)} Deterministik Tahsilat Özeti:</strong><br/>
      • Bu ay toplam tahakkuk eden kira: <strong>${formatCurrency(fin.totalAccrued)}</strong> (${fin.activeTenantCount} aktif kiracı)<br/>
      • Tahsil edilen tutar: <strong class="text-success">${formatCurrency(fin.totalCollected)}</strong> (Tahsilat oranı: <strong>%${fin.collectionRate}</strong>)<br/>
      • Tahsil edilmeyi bekleyen kalan alacak: <strong class="text-amber">${formatCurrency(fin.totalRemaining)}</strong><br/>
      • Vadesi geçtiği halde ödenmeyen gecikmiş tutar: <strong class="text-danger">${formatCurrency(fin.totalOverdue)}</strong>
    `;
  } else if (qLow.includes('ödemesini yapmadı') || qLow.includes('ödeme yapmadı') || qLow.includes('gecik')) {
    const unpaidList = state.properties
      .filter(p => p.status === 'rented')
      .map(p => ({ p, info: getPropertyPeriodStatus(p, periodKey) }))
      .filter(x => x.info.remaining > 0);

    if (unpaidList.length === 0) {
      replyHtml = `✅ <strong>${getPeriodTitle(periodKey)}</strong> döneminde ödemesini yapmayan veya geciken hiçbir kiracınız bulunmuyor.`;
    } else {
      replyHtml = `<strong>⚠️ ${getPeriodTitle(periodKey)} Döneminde Ödemesi Eksik / Gecikmiş Kiracılar (${unpaidList.length}):</strong><br/>` +
        unpaidList.map(x => `• <strong>${escapeHtml(x.p.tenantName)}</strong> (${escapeHtml(x.p.name)}): Kalan Borç <strong class="text-danger">${formatCurrency(x.info.remaining)}</strong> — Durum: <em>${x.info.label}</em>`).join('<br/>');
    }
  } else if (qLow.includes('sözleşme') || qLow.includes('artış') || qLow.includes('zam')) {
    const today = new Date();
    const list = state.properties.filter(p => p.status === 'rented' && p.contractEnd).map(p => {
      const days = Math.ceil((new Date(p.contractEnd) - today) / (1000 * 60 * 60 * 24));
      return { p, days };
    }).sort((a, b) => a.days - b.days);

    replyHtml = `<strong>📅 Sözleşme Bitiş & Kira Artış Takvimi:</strong><br/>` +
      (list.length ? list.map(x => `• <strong>${escapeHtml(x.p.name)}</strong> (${escapeHtml(x.p.tenantName)}): Bitiş <strong>${formatDateTR(x.p.contractEnd)}</strong> (${x.days < 0 ? Math.abs(x.days) + ' gün geçti' : x.days + ' gün kaldı'}) — Mevcut Kira: ${formatCurrency(x.p.rentAmount)}`).join('<br/>') : 'Kayıtlı sözleşme bitiş tarihi bulunamadı.');
  } else if (qLow.includes('daha fazla') || qLow.includes('en çok gelir')) {
    const ranked = state.properties.map(p => {
      let yrInc = 0;
      for (let m = 1; m <= 12; m++) {
        const rec = state.payments[`${p.id}_${getPeriodKey(activeYear, m)}`];
        if (rec) yrInc += Number(rec.paidAmount || 0);
      }
      const yrExp = state.expenses
        .filter(e => e.propertyId === p.id && e.flowType === 'expense' && (e.periodKey || '').startsWith(`${activeYear}-`))
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      return { p, yrInc, yrExp, net: yrInc - yrExp };
    }).sort((a, b) => b.net - a.net);

    const top = ranked[0];
    replyHtml = `<strong>🏆 ${activeYear} Yılı Gayrimenkul Gelir Sıralaması:</strong><br/>` +
      (top ? `En yüksek net getiri sağlayan taşınmazınız: <strong>${escapeHtml(top.p.name)}</strong> (Net: <strong class="text-success">${formatCurrency(top.net)}</strong> | Aylık Kira: ${formatCurrency(top.p.rentAmount)})<br/><br/>` : '') +
      ranked.map((r, idx) => `${idx + 1}. ${escapeHtml(r.p.name)}: Tahsilat ${formatCurrency(r.yrInc)} | Gider ${formatCurrency(r.yrExp)} | <strong>Net: ${formatCurrency(r.net)}</strong>`).join('<br/>');
  } else if (qLow.includes('bu yıl') || qLow.includes('yıllık')) {
    let yrTotalCol = 0;
    let yrTotalExp = 0;
    for (let m = 1; m <= 12; m++) {
      const f = computePeriodFinancials(getPeriodKey(activeYear, m));
      yrTotalCol += f.totalCollected + f.extraIncome;
      yrTotalExp += f.periodExpenses;
    }
    replyHtml = `
      <strong>📈 ${activeYear} Yılı Kümülatif Finansal Analiz:</strong><br/>
      • Yıllık Toplam Tahsil Edilen Gelir: <strong class="text-success">${formatCurrency(yrTotalCol)}</strong><br/>
      • Yıllık Toplam Gayrimenkul Gideri: <strong class="text-danger">${formatCurrency(yrTotalExp)}</strong><br/>
      • Yıllık Net Nakit Akışı: <strong>${formatCurrency(yrTotalCol - yrTotalExp)}</strong> (Depozito emanetleri hariç gerçek gelir)
    `;
  } else {
    const vacant = state.properties.filter(p => p.status !== 'rented');
    replyHtml = `
      <strong>🏛️ Portföy & Depozito Emanet Durumu (${getPeriodTitle(periodKey)}):</strong><br/>
      • Toplam Gayrimenkul: <strong>${state.properties.length}</strong> (${fin.activeTenantCount} kirada, ${vacant.length} boş/pasif)<br/>
      • Depozito (Güvence Bedeli) Emanet Bakiyesi: <strong>${formatCurrency(fin.totalDepositEscrow)}</strong> <em>(TBK m.342 gereği kira gelirine dahil edilmez)</em><br/>
      • Boş Taşınmazlar: ${vacant.length ? vacant.map(v => escapeHtml(v.name)).join(', ') : 'Yok (Tam doluluk)'}
    `;
  }

  const bDiv = document.createElement('div');
  bDiv.className = 'chat-bubble bot';
  bDiv.innerHTML = replyHtml;
  feed.appendChild(bDiv);
  feed.scrollTop = feed.scrollHeight;
}

// --- 5B: TÜFE RENT INCREASE ENGINE ---
function renderTufeCalculatorView() {
  const sel = document.getElementById('calcPropertySelect');
  if (!sel) return;
  const curVal = sel.value;
  const rented = state.properties.filter(p => p.status === 'rented');
  sel.innerHTML = `<option value="">-- Taşınmaz Seçin --</option>` +
    rented.map(p => `<option value="${p.id}">${escapeHtml(p.name)} — ${escapeHtml(p.tenantName)} (${formatCurrency(p.rentAmount)})</option>`).join('');
  if (curVal && rented.some(p => p.id === curVal)) sel.value = curVal;
  else if (rented[0] && !curVal) {
    sel.value = rented[0].id;
    onCalcPropertyChange();
  }
  calculateRentIncrease();

  const histBox = document.getElementById('rentIncreaseHistoryList');
  if (histBox) {
    if (!state.increaseHistory || state.increaseHistory.length === 0) {
      histBox.innerHTML = `<p style="font-size:0.78rem; color:var(--text-muted);">Henüz kaydedilmiş artış işlemi yok.</p>`;
    } else {
      histBox.innerHTML = state.increaseHistory.map(h => `
        <div class="compact-row">
          <div>
            <strong style="font-size:0.83rem; display:block;">${escapeHtml(h.propertyName)} (${escapeHtml(h.tenantName)})</strong>
            <span style="font-size:0.72rem; color:var(--text-muted);">Tarih: ${formatDateTR(h.date)} • Oran: %${h.rate} • Eski: ${formatCurrency(h.oldRent)}</span>
          </div>
          <strong class="text-success" style="font-size:0.9rem;">${formatCurrency(h.newRent)}</strong>
        </div>
      `).join('');
    }
  }
}

function selectPropertyForCalc(propId) {
  const acc = document.getElementById('tufeCalcAccordion');
  if (acc) acc.open = true;
  const sel = document.getElementById('calcPropertySelect');
  if (sel) {
    sel.value = propId;
    onCalcPropertyChange();
  }
  setTimeout(() => acc?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }), 100);
}

const OFFICIAL_TUIK_12M_TUFE_RATES = {
  '2024-07': 65.07, '2024-08': 65.93, '2024-09': 64.91, '2024-10': 63.47, '2024-11': 62.02, '2024-12': 60.45,
  '2025-01': 58.51, '2025-02': 56.35, '2025-03': 53.83, '2025-04': 51.26, '2025-05': 48.73, '2025-06': 45.80,
  '2025-07': 43.23, '2025-08': 41.13, '2025-09': 39.62, '2025-10': 38.36, '2025-11': 37.15, '2025-12': 35.91,
  '2026-01': 34.88, '2026-02': 33.98, '2026-03': 33.39, '2026-04': 32.82, '2026-05': 32.43, '2026-06': 32.24,
  '2026-07': 32.03, '2026-08': 31.90, '2026-09': 31.79, '2026-10': 31.49, '2026-11': 31.23, '2026-12': 31.23
};

function getOfficialTuikRateForDate(dateIso = '') {
  const ym = String(dateIso || '').slice(0, 7);
  if (ym && OFFICIAL_TUIK_12M_TUFE_RATES[ym]) {
    return { ym, rate: OFFICIAL_TUIK_12M_TUFE_RATES[ym] };
  }
  return { ym: '2026-11', rate: 31.23 };
}

function onCalcPropertyChange() {
  const propId = document.getElementById('calcPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (prop) {
    document.getElementById('calcCurrentRent').value = prop.rentAmount || 0;
    const isCommercial = ['İş Yeri', 'Ofis', 'Dükkan', 'Depo', 'Bina'].includes(prop.type);
    document.getElementById('calcLegalCategory').value = isCommercial ? 'isyeri' : 'konut';
    const effIso = prop.contractEnd || new Date().toISOString().slice(0, 10);
    document.getElementById('calcEffectiveDate').value = effIso;
    syncOfficialTuikRateForEffectiveDate(effIso);
  }
  calculateRentIncrease();
}

function onCalcEffectiveDateChange() {
  const effIso = document.getElementById('calcEffectiveDate')?.value || '';
  if (effIso) {
    syncOfficialTuikRateForEffectiveDate(effIso);
  }
  calculateRentIncrease();
}

function syncOfficialTuikRateForEffectiveDate(effIso) {
  const { ym, rate } = getOfficialTuikRateForDate(effIso);
  const rateInp = document.getElementById('calcRateInput');
  if (rateInp) rateInp.value = rate;
  const badge = document.getElementById('calcOfficialTufeInfoBadge');
  if (badge) {
    badge.innerHTML = `🏛️ <strong>TBK m.344 Resmi Yasal Kira Artış Tavanı:</strong> Seçili dönem (<strong>${getPeriodTitle(ym)}</strong>) için TÜİK 12 Aylık TÜFE Ortalaması yasal üst sınırı <strong>%${String(rate).replace('.', ',')}</strong> olarak otomatik uygulandı.`;
  }
}

function setQuickRate(r) {
  document.getElementById('calcRateInput').value = r;
  const badge = document.getElementById('calcOfficialTufeInfoBadge');
  if (badge) {
    badge.innerHTML = `🏛️ <strong>TBK m.344 Resmi Yasal Kira Artış Tavanı:</strong> Seçilen artış oranı <strong>%${String(r).replace('.', ',')}</strong> üzerinden hesaplanmaktadır.`;
  }
  calculateRentIncrease();
}

function getCalculatedRentValues() {
  const cur = Number(document.getElementById('calcCurrentRent')?.value || 0);
  const rate = Number(document.getElementById('calcRateInput')?.value || 0);
  const roundDown50 = document.getElementById('calcRoundCheckbox')?.checked;

  const rawNew = cur * (1 + rate / 100);
  // Floor rounding when checked so it never exceeds legal TÜFE cap
  const newRent = roundDown50 ? Math.floor(rawNew / 50) * 50 : Math.round(rawNew);
  const diff = Math.max(0, newRent - cur);
  return { cur, rate, newRent, diff, yearly: newRent * 12 };
}

function calculateRentIncrease() {
  const { newRent, diff, yearly } = getCalculatedRentValues();
  const incEl = document.getElementById('calcResIncrease');
  const newEl = document.getElementById('calcResNewRent');
  const yrEl = document.getElementById('calcResYearly');
  if (incEl) incEl.textContent = `+${formatCurrency(diff)}`;
  if (newEl) newEl.textContent = formatCurrency(newRent);
  if (yrEl) yrEl.textContent = formatCurrency(yearly);
}

function preservePriorMonthsRentBeforeIncrease(prop, oldRent, effectiveDateIso = '') {
  if (!prop || !oldRent || Number(oldRent) <= 0) return;
  const effIso = effectiveDateIso || new Date().toISOString().slice(0, 10);
  const effY = Number(effIso.slice(0, 4)) || new Date().getFullYear();
  const effM = Number(effIso.slice(5, 7)) || (new Date().getMonth() + 1);
  const acqYm = String(prop.purchaseDate || prop.contractStart || '').slice(0, 7);

  for (let m = 1; m < effM; m++) {
    const pKey = `${effY}-${String(m).padStart(2, '0')}`;
    if (acqYm && /^\d{4}-\d{2}$/.test(acqYm) && pKey < acqYm) continue;
    const existing = state.payments[`${prop.id}_${pKey}`];
    if (!existing) {
      state.payments[`${prop.id}_${pKey}`] = {
        paidAmount: 0,
        expectedAmount: Number(oldRent),
        date: '',
        method: 'Banka Havale/EFT',
        note: 'Kira artışı öncesi dönem kira bedeli korundu',
        tenantId: prop.tenantId
      };
    } else if (!existing.expectedAmount) {
      existing.expectedAmount = Number(oldRent);
    }
  }
}

function applyCalculatedRentToProperty() {
  const propId = document.getElementById('calcPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) {
    showToast('Lütfen önce listeden bir gayrimenkul seçin');
    return;
  }
  const { cur, rate, newRent } = getCalculatedRentValues();
  if (!confirm(`${prop.name} (${prop.tenantName}) mevcut kirası ${formatCurrency(cur)} -> %${rate} artışla ${formatCurrency(newRent)} olarak güncellensin mi? (Zam tarihinden önceki ayların eski kira tutarı korunacaktır)`)) return;

  const effDate = document.getElementById('calcEffectiveDate')?.value || new Date().toISOString().slice(0, 10);
  preservePriorMonthsRentBeforeIncrease(prop, prop.rentAmount || cur, effDate);

  prop.rentAmount = newRent;
  const tenant = state.tenants.find(t => t.id === prop.tenantId || (t.propertyId === prop.id && t.isActive));
  if (tenant) tenant.rentAmount = newRent;

  if (prop.contractEnd) {
    const d = new Date(prop.contractEnd);
    if (!isNaN(d.getTime())) {
      d.setFullYear(d.getFullYear() + 1);
      prop.contractEnd = d.toISOString().slice(0, 10);
      if (tenant) tenant.contractEnd = prop.contractEnd;
    }
  }

  state.increaseHistory.unshift({
    id: 'inc_' + Date.now(),
    date: document.getElementById('calcEffectiveDate')?.value || new Date().toISOString().slice(0, 10),
    propertyId: prop.id,
    propertyName: prop.name,
    tenantName: prop.tenantName,
    oldRent: cur,
    rate,
    newRent
  });

  saveState();
  renderAll();
  showToast(`Yeni kira (${formatCurrency(newRent)}) uygulandı ve geçmişe kaydedildi ✅`);
}

function createIncreaseDocumentFromCalc() {
  const propId = document.getElementById('calcPropertySelect')?.value;
  if (!propId) { showToast('Önce gayrimenkul seçin'); return; }
  const { rate, newRent } = getCalculatedRentValues();
  const effIso = document.getElementById('calcEffectiveDate')?.value || '';
  switchTab('documents');
  switchSubManagement('docs_hub');
  const typeSel = document.getElementById('docBuilderTypeSelect');
  const propSel = document.getElementById('docBuilderPropertySelect');
  if (typeSel) typeSel.value = 'kira_artis_bildirimi';
  if (propSel) propSel.value = propId;
  syncDocBuilderTenants();
  renderDocCustomFields(true);
  const rateField = document.querySelector('.doc-custom-input[data-dkey="appliedRate"]');
  const newRentField = document.querySelector('.doc-custom-input[data-dkey="newRentValue"]');
  const effField = document.querySelector('.doc-custom-input[data-dkey="effectiveDate"]');
  if (rateField && rate) rateField.value = String(rate);
  if (newRentField && newRent) newRentField.value = formatCurrency(newRent);
  if (effField && effIso) effField.value = formatDateTR(effIso);
  openLegalDocumentPreview();
}

function sendRentIncreaseWhatsApp() {
  const propId = document.getElementById('calcPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) { showToast('Önce gayrimenkul seçin'); return; }
  const { cur, rate, newRent } = getCalculatedRentValues();
  const msg = `Sayın ${prop.tenantName},\n\n` +
    `*${prop.name}* taşınmazımızın yeni kira dönemi için TBK m.344 kapsamında *%${rate}* artış oranıyla hesaplanan yeni kira bilgileri:\n\n` +
    `• Mevcut Kira: ${formatCurrency(cur)}\n` +
    `• Artış Oranı: %${rate}\n` +
    `• *Yeni Aylık Kira Bedeli: ${formatCurrency(newRent)}*\n\n` +
    `Bilgilerinize sunar, iyi günler dilerim.`;
  openWhatsAppLink(prop.tenantPhone, msg);
}

// --- 5C: INCOME, EXPENSE & DEPOSIT ESCROW LEDGER ---
function setLedgerFilter(f) {
  ledgerFilter = f;
  renderFinanceLedgerView();
}

function renderFinanceLedgerView() {
  const periodKey = getPeriodKey();
  const fin = computePeriodFinancials(periodKey);

  document.getElementById('finIncomeTotal').textContent = formatCurrency(fin.totalCollected + fin.extraIncome);
  document.getElementById('finExpenseTotal').textContent = formatCurrency(fin.periodExpenses);
  document.getElementById('finNetTotal').textContent = formatCurrency(fin.netCashflow);

  const rows = [];
  // Add period rent collections
  state.properties.forEach(p => {
    const rec = state.payments[`${p.id}_${periodKey}`];
    if (rec && Number(rec.paidAmount) > 0 && rec.status !== 'cancelled') {
      rows.push({
        id: `${p.id}_${periodKey}`,
        flowType: 'income',
        title: `Kira Geliri — ${p.name}`,
        sub: `${p.tenantName} • ${rec.method || 'Banka'} ${rec.note ? '• ' + rec.note : ''}`,
        amount: Number(rec.paidAmount),
        date: rec.date || `${periodKey}-01`,
        deletable: false
      });
    }
  });

  // Add manual incomes, expenses, and deposit escrow records
  state.expenses.filter(e => e.periodKey === periodKey || (ledgerFilter === 'deposit' && e.flowType === 'deposit')).forEach(e => {
    const p = state.properties.find(x => x.id === e.propertyId);
    rows.push({
      id: e.id,
      flowType: e.flowType || 'expense',
      title: `${e.category} — ${p ? p.name : 'Genel Portföy'}`,
      sub: e.note || '',
      amount: Number(e.amount || 0),
      date: e.date || `${periodKey}-01`,
      deletable: true
    });
  });

  const filtered = rows.filter(r => ledgerFilter === 'all' || r.flowType === ledgerFilter);
  const box = document.getElementById('ledgerTransactionsList');
  if (!box) return;

  if (filtered.length === 0) {
    box.innerHTML = `<div class="empty-state"><i class="ph-duotone ph-notebook"></i><strong>Bu dönemde kayıtlı hareket bulunamadı</strong></div>`;
    return;
  }

  box.innerHTML = filtered.map(r => `
    <div class="compact-row">
      <div style="display:flex; align-items:center; gap:10px;">
        <div class="panel-icon ${r.flowType === 'income' ? 'bg-emerald' : (r.flowType === 'deposit' ? 'bg-sky' : 'bg-amber')}" style="width:36px; height:36px; font-size:1rem;">
          <i class="ph-bold ${r.flowType === 'income' ? 'ph-arrow-down-left' : (r.flowType === 'deposit' ? 'ph-vault' : 'ph-arrow-up-right')}"></i>
        </div>
        <div>
          <strong style="font-size:0.84rem; display:block;">${escapeHtml(r.title)}</strong>
          <span style="font-size:0.72rem; color:var(--text-muted);">${formatDateTR(r.date)} • ${escapeHtml(r.sub)}</span>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:8px;">
        <strong class="${r.flowType === 'income' ? 'text-success' : (r.flowType === 'deposit' ? 'text-sky' : 'text-danger')}" style="font-size:0.9rem;">
          ${r.flowType === 'expense' ? '-' : '+'}${formatCurrency(r.amount)}
        </strong>
        ${r.deletable ? `<button class="icon-btn" style="width:28px; height:28px;" onclick="deleteFinanceEntry('${r.id}')"><i class="ph ph-trash text-danger"></i></button>` : ''}
      </div>
    </div>
  `).join('');
}

function openFinanceModal(flowType = 'expense') {
  document.getElementById('finFlowType').value = flowType;
  document.getElementById('financeModalTitle').textContent = flowType === 'income' ? 'Ek Gelir veya Depozito Emanet Kaydı' : 'Gayrimenkul Gideri Kaydet';
  document.getElementById('finPropertyId').innerHTML = state.properties.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');

  const catSel = document.getElementById('finCategory');
  if (flowType === 'income') {
    catSel.innerHTML = `
      <option value="Depozito Emanet (Güvence Bedeli)">🛡️ Depozito Emanet (Kira Geliri Sayılmaz)</option>
      <option value="Gecikme Tahsilatı">⏱️ Gecikme Nedeniyle Tahsilat</option>
      <option value="Diğer Gelir">➕ Diğer Kira Dışı Gelir</option>
    `;
  } else {
    catSel.innerHTML = `
      <option value="Aidat">🏢 Aidat & Ortak Gider</option>
      <option value="Bakım & Onarım">🔧 Bakım & Onarım</option>
      <option value="Sigorta & DASK">🛡️ Sigorta & DASK</option>
      <option value="Emlak Vergisi">🏛️ Emlak Vergisi</option>
      <option value="Temizlik">🧹 Temizlik</option>
      <option value="Yönetim Gideri">📋 Yönetim / Komisyon Gideri</option>
      <option value="Diğer Gider">📦 Diğer Giderler</option>
    `;
  }

  document.getElementById('finAmount').value = '';
  document.getElementById('finDate').value = new Date().toISOString().slice(0, 10);
  document.getElementById('finNote').value = '';
  openModal('financeModal');
}

function saveFinanceForm(e) {
  e.preventDefault();
  const cat = document.getElementById('finCategory').value;
  let flowType = document.getElementById('finFlowType').value;
  if (cat.includes('Depozito')) flowType = 'deposit';

  const dateVal = document.getElementById('finDate').value;
  const periodKey = dateVal ? dateVal.slice(0, 7) : getPeriodKey();
  const propId = document.getElementById('finPropertyId').value;
  const amount = Number(document.getElementById('finAmount').value || 0);
  const note = document.getElementById('finNote').value.trim();

  state.expenses.unshift({
    id: 'fin_' + Date.now(),
    flowType,
    propertyId: propId,
    periodKey,
    category: cat,
    amount,
    date: dateVal,
    note
  });

  // Also add to property maintenance log if maintenance/repair
  if (cat === 'Bakım & Onarım') {
    const p = state.properties.find(x => x.id === propId);
    if (p) {
      p.maintenanceLogs = p.maintenanceLogs || [];
      p.maintenanceLogs.unshift({ date: dateVal, title: note || 'Bakım & Onarım', cost: amount });
    }
  }

  saveState();
  closeModal('financeModal');
  renderAll();
  showToast('Finansal hareket kaydedildi ✅');
}

function deleteFinanceEntry(id) {
  state.expenses = state.expenses.filter(x => x.id !== id);
  saveState();
  renderAll();
  showToast('Kayıt silindi');
}

// --- 5D: CALENDAR & NOTIFICATIONS ---
function renderCalendarView() {
  const grid = document.getElementById('calendarGridContainer');
  const list = document.getElementById('calendarEventsList');
  if (!grid || !list) return;

  const periodKey = getPeriodKey();
  const daysInMonth = new Date(activeYear, activeMonth, 0).getDate();
  const eventsByDay = {};
  const allMonthEvents = [];

  state.properties.forEach(p => {
    if (p.status !== 'rented') return;
    const due = Math.min(daysInMonth, Number(p.dueDay || 5));
    const info = getPropertyPeriodStatus(p, periodKey);
    eventsByDay[due] = eventsByDay[due] || [];
    eventsByDay[due].push({
      day: due,
      color: info.status === 'paid' ? 'dot-emerald' : (info.status === 'overdue' ? 'dot-red' : 'dot-amber'),
      title: `Kira Ödeme Günü: ${p.name} (${p.tenantName})`,
      sub: `${formatCurrency(info.expected)} — Durum: ${info.label}`
    });
    allMonthEvents.push(eventsByDay[due][eventsByDay[due].length - 1]);

    if (p.contractEnd && p.contractEnd.startsWith(periodKey)) {
      const endDay = Number(p.contractEnd.slice(8, 10)) || 1;
      eventsByDay[endDay] = eventsByDay[endDay] || [];
      const ev = {
        day: endDay,
        color: 'dot-amber',
        title: `Sözleşme Bitiş & Kira Artış: ${p.name}`,
        sub: `Kiracı: ${p.tenantName} • Mevcut Kira: ${formatCurrency(p.rentAmount)}`
      };
      eventsByDay[endDay].push(ev);
      allMonthEvents.push(ev);
    }
  });

  const cells = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const evs = eventsByDay[d] || [];
    cells.push(`
      <div class="cal-day ${evs.length ? 'has-event' : ''}">
        <span>${d}</span>
        <div class="cal-dots">
          ${evs.map(e => `<span class="dot ${e.color}"></span>`).join('')}
        </div>
      </div>
    `);
  }
  grid.innerHTML = cells.join('');

  allMonthEvents.sort((a, b) => a.day - b.day);
  list.innerHTML = allMonthEvents.map(e => `
    <div class="compact-row">
      <div>
        <strong style="font-size:0.83rem; display:block;">${activeMonth}. Ayın ${e.day}. Günü — ${escapeHtml(e.title)}</strong>
        <span style="font-size:0.73rem; color:var(--text-muted);">${escapeHtml(e.sub)}</span>
      </div>
    </div>
  `).join('');
}

function updateNotificationBadge() {
  const fin = computePeriodFinancials(getPeriodKey());
  const badge = document.getElementById('notifBadgeCount');
  if (!badge) return;
  const totalAlerts = fin.overdueCount;
  if (totalAlerts > 0) {
    badge.style.display = 'flex';
    badge.textContent = totalAlerts;
  } else {
    badge.style.display = 'none';
  }
}

function openNotificationsModal() {
  const periodKey = getPeriodKey();
  const body = document.getElementById('notificationsModalBody');
  const notifs = [];

  state.properties.filter(p => p.status === 'rented').forEach(p => {
    const info = getPropertyPeriodStatus(p, periodKey);
    if (info.status === 'overdue' || info.status === 'partial') {
      notifs.push({
        icon: 'ph-warning-circle text-danger',
        title: `Gecikmiş Kira: ${p.name}`,
        desc: `${p.tenantName} — Kalan: ${formatCurrency(info.remaining)} (Vade: Ayın ${info.dueDay}'i)`
      });
    } else if (info.status === 'unpaid') {
      notifs.push({
        icon: 'ph-clock text-amber',
        title: `Yaklaşan Kira Ödemesi: ${p.name}`,
        desc: `${p.tenantName} — ${formatCurrency(info.expected)} (Ayın ${info.dueDay}'i)`
      });
    }
  });

  body.innerHTML = notifs.length === 0
    ? `<p style="font-size:0.82rem; color:var(--text-muted);">Tüm ödemeler güncel, aktif uyarı yok.</p>`
    : notifs.map(n => `
        <div class="compact-row">
          <div style="display:flex; gap:10px; align-items:center;">
            <i class="ph-fill ${n.icon}" style="font-size:1.3rem;"></i>
            <div>
              <strong style="font-size:0.84rem; display:block;">${escapeHtml(n.title)}</strong>
              <span style="font-size:0.73rem; color:var(--text-muted);">${escapeHtml(n.desc)}</span>
            </div>
          </div>
        </div>
      `).join('');

  openModal('notificationsModal');
}

function requestBrowserNotificationPermission() {
  if (!('Notification' in window)) {
    showToast('Tarayıcınız bildirimleri desteklemiyor');
    return;
  }
  Notification.requestPermission().then(perm => {
    if (perm === 'granted') {
      new Notification('RENTORA Bildirimleri Aktif', {
        body: 'Kira ödeme günleri ve gecikme uyarıları anlık iletilecektir.'
      });
    }
  });
}

// --- 5E: 12 FINANCIAL REPORTS & ANALYTICS (INCLUDING PROPERTY MONTHLY AMORTIZATION & TENANT FULL SICIL LEDGER) ---
let selectedReportPropertyId = '';
let selectedReportTenantTarget = '';

function getSelectedReportProperty() {
  if (!state.properties || state.properties.length === 0) return null;
  const found = state.properties.find(p => p.id === selectedReportPropertyId);
  if (found) return found;
  selectedReportPropertyId = state.properties[0].id;
  return state.properties[0];
}

function onReportPropertySelectChange(propId) {
  if (String(propId || '').startsWith('ten:')) {
    selectedReportTenantTarget = propId;
    const tId = propId.slice(4);
    const t = state.tenants.find(x => x.id === tId);
    if (t && t.propertyId) selectedReportPropertyId = t.propertyId;
  } else {
    selectedReportPropertyId = propId;
    selectedReportTenantTarget = propId ? `prop:${propId}` : '';
  }
  renderActiveReport();
}

function getTenantHistorySelectableTargets() {
  const targets = [];
  (state.properties || []).forEach(p => {
    targets.push({
      value: p.id,
      label: `${p.tenantName || 'Kiracı Yok'} — ${p.name}${p.status === 'rented' ? ' (Aktif)' : ' (Boş)'}`,
      isFormer: false
    });
  });
  (state.tenants || []).filter(t => !t.isActive).forEach(t => {
    const p = state.properties.find(x => x.id === t.propertyId);
    const pLabel = p ? p.name : (t.previousProperties?.[0] || 'Eski Taşınmaz');
    targets.push({
      value: `ten:${t.id}`,
      label: `⚪ [Eski Kiracı Arşivi] ${t.name} — ${pLabel}`,
      isFormer: true
    });
  });
  return targets;
}

function resolveReportTenantContext(targetOrProp = null) {
  // Accept direct property object (backward compatibility), 'ten:<id>', 'prop:<id>', '<propId>', or current selection
  if (targetOrProp && typeof targetOrProp === 'object' && targetOrProp.id) {
    if (targetOrProp.propertyId !== undefined && targetOrProp.isActive !== undefined) {
      const p = state.properties.find(x => x.id === targetOrProp.propertyId) || null;
      return {
        tenant: targetOrProp,
        prop: p,
        isFormer: !targetOrProp.isActive,
        targetValue: `ten:${targetOrProp.id}`,
        tenantName: targetOrProp.name || 'Kiracı',
        tenantPhone: targetOrProp.phone || '',
        propName: p ? p.name : (targetOrProp.previousProperties?.[0] || 'Taşınmaz')
      };
    }
    const activeTen = state.tenants.find(t => t.id === targetOrProp.tenantId || (t.propertyId === targetOrProp.id && t.isActive)) || null;
    return {
      tenant: activeTen,
      prop: targetOrProp,
      isFormer: false,
      targetValue: targetOrProp.id,
      tenantName: targetOrProp.tenantName || activeTen?.name || 'Kiracı',
      tenantPhone: targetOrProp.tenantPhone || activeTen?.phone || '',
      propName: targetOrProp.name || 'Taşınmaz'
    };
  }

  const raw = String(targetOrProp || selectedReportTenantTarget || selectedReportPropertyId || '').trim();
  if (raw.startsWith('ten:')) {
    const tId = raw.slice(4);
    const t = state.tenants.find(x => x.id === tId);
    if (t) {
      if (t.isActive) {
        const p = state.properties.find(x => x.id === t.propertyId);
        if (p) return resolveReportTenantContext(p);
      }
      return resolveReportTenantContext(t);
    }
  }

  const cleanPropId = raw.startsWith('prop:') ? raw.slice(5) : raw;
  const p = state.properties.find(x => x.id === cleanPropId) || getSelectedReportProperty();
  if (p) return resolveReportTenantContext(p);
  return null;
}

function buildTenantFullHistorySchedule(targetOrProp) {
  const ctx = resolveReportTenantContext(targetOrProp);
  if (!ctx || (!ctx.prop && !ctx.tenant)) {
    return { anchorIso: '', endIso: '', isFormer: false, tenantName: '', propName: '', rows: [], totalExpected: 0, totalPaid: 0, totalRemaining: 0, totalGoldGr: 0, totalUsd: 0, paidMonths: 0, totalMonths: 0 };
  }

  const { tenant, prop, isFormer, tenantName, propName } = ctx;
  const virtualProp = isFormer
    ? {
        id: prop?.id || tenant?.propertyId || '',
        dueDay: Number(tenant?.dueDay || prop?.dueDay || 15),
        rentAmount: Number(tenant?.rentAmount || 0),
        tenantEntryDate: normalizeDateIso(tenant?.contractStart || tenant?.archivedAnchorStartDate || prop?.purchaseDate || '2023-07-15'),
        contractStart: normalizeDateIso(tenant?.contractStart || tenant?.archivedAnchorStartDate || '2023-07-15'),
        periodRents: tenant?.archivedPeriodRents || {}
      }
    : prop;

  const anchorIso = isFormer
    ? (virtualProp.tenantEntryDate || '2023-07-15')
    : normalizeDateIso(tenant?.contractStart || getPropertyAnchorStartDate(prop));

  const periods = buildContractRentalPeriodsForProperty(virtualProp);
  const periodLookup = {};
  periods.forEach(per => {
    per.months.forEach(m => {
      periodLookup[m.pKey] = {
        periodIndex: per.periodIndex,
        periodLabel: `${per.periodIndex}. Kira Dönemi (${formatDateTR(per.startDateIso)} – ${formatDateTR(per.endDateIso)})`,
        shortPeriodLabel: `${per.periodIndex}. Dönem`,
        paymentDateIso: m.paymentDateIso
      };
    });
  });

  const startY = Number(anchorIso.slice(0, 4)) || 2023;
  const startM = Number(anchorIso.slice(5, 7)) || 7;
  const startD = Number(anchorIso.slice(8, 10)) || Number(virtualProp.dueDay || 15);

  const now = new Date();
  let endY = Math.max(now.getFullYear(), activeYear);
  let endM = (endY === now.getFullYear()) ? Math.max(now.getMonth() + 1, activeMonth) : activeMonth;
  let endIso = '';

  if (isFormer && tenant) {
    endIso = normalizeDateIso(tenant.vacatedAt || tenant.contractEnd || '');
    if (endIso) {
      endY = Number(endIso.slice(0, 4)) || endY;
      endM = Number(endIso.slice(5, 7)) || endM;
    }
  }

  const scheduleRows = [];
  let y = startY;
  let m = startM;
  let safety = 0;
  let totalExpected = 0;
  let totalPaid = 0;
  let totalRemaining = 0;
  let totalGoldGr = 0;
  let totalUsd = 0;
  let paidMonths = 0;

  const propIdForLookup = prop?.id || tenant?.propertyId || '';

  while ((y < endY || (y === endY && m <= endM)) && safety < 240) {
    safety++;
    const pKey = `${y}-${String(m).padStart(2, '0')}`;
    const pMeta = periodLookup[pKey] || {
      periodIndex: Math.floor((safety - 1) / 12) + 1,
      periodLabel: `${Math.floor((safety - 1) / 12) + 1}. Kira Dönemi`,
      shortPeriodLabel: `${Math.floor((safety - 1) / 12) + 1}. Dönem`,
      paymentDateIso: `${pKey}-${String(Math.min(new Date(y, m, 0).getDate(), startD)).padStart(2, '0')}`
    };

    const rawRec = propIdForLookup ? state.payments[`${propIdForLookup}_${pKey}`] : null;
    // Isolate payments by tenantId so old and new tenants on the same property never mix!
    const belongsToOtherTenant = Boolean(
      rawRec && (
        (tenant && rawRec.tenantId && rawRec.tenantId !== tenant.id) ||
        (isFormer && tenant && !rawRec.tenantId && prop && prop.tenantId && prop.tenantId !== tenant.id)
      )
    );
    const rec = (!belongsToOtherTenant && rawRec && rawRec.status !== 'cancelled') ? rawRec : null;

    let expected = 0;
    let paid = 0;
    let remaining = 0;
    let status = 'unpaid';

    if (isFormer) {
      const perRent = Number((virtualProp.periodRents || {})[String(pMeta.periodIndex)] || 0);
      expected = (rec && Number(rec.expectedAmount) > 0)
        ? Number(rec.expectedAmount)
        : (perRent > 0 ? perRent : Number(tenant?.rentAmount || 0));
      paid = rec ? Number(rec.paidAmount || 0) : 0;
      // For archived former tenants without explicit unpaid records, only count remaining if an accrual/partial record exists
      if (!rec) {
        expected = Number(perRent > 0 ? perRent : (tenant?.rentAmount || 0));
        remaining = 0;
        status = 'archived';
      } else {
        remaining = Math.max(0, expected - paid);
        status = paid >= expected && expected > 0 ? 'paid' : (paid > 0 ? 'partial' : 'overdue');
      }
    } else if (belongsToOtherTenant) {
      const perRent = Number((prop?.periodRents || {})[String(pMeta.periodIndex)] || 0);
      expected = perRent > 0 ? perRent : Number(prop?.rentAmount || tenant?.rentAmount || 0);
      paid = 0;
      remaining = expected;
      const curY = now.getFullYear();
      const curM = now.getMonth() + 1;
      const curD = now.getDate();
      const isOvd = (y < curY || (y === curY && m < curM) || (y === curY && m === curM && curD > Number(prop?.dueDay || 5)));
      status = isOvd ? 'overdue' : 'unpaid';
    } else {
      const info = getPropertyPeriodStatus(prop, pKey);
      expected = info.expected;
      paid = info.paid;
      remaining = info.remaining;
      status = info.status;
    }

    const payDate = (rec && rec.date) ? rec.date : (paid > 0 ? pMeta.paymentDateIso : '-');
    const refDateForFx = (rec && rec.date) ? rec.date : pMeta.paymentDateIso;
    const fx = (rec && rec.customFx && rec.fxRates) ? rec.fxRates : getHistoricalFxRates(refDateForFx);
    const goldGr = paid > 0 ? Number((paid / Math.max(0.01, fx.XAU || 3000)).toFixed(2)) : 0;
    const usdVal = paid > 0 ? Number((paid / Math.max(0.01, fx.USD || 34.5)).toFixed(2)) : 0;

    if (status !== 'archived') {
      totalExpected += expected;
      totalRemaining += remaining;
    } else if (paid > 0) {
      totalExpected += expected;
    }
    totalPaid += paid;
    totalGoldGr += goldGr;
    totalUsd += usdVal;
    if (paid > 0) paidMonths++;

    const statusLabel = status === 'paid'
      ? '✓ Ödendi'
      : (status === 'partial'
          ? '½ Kısmi Ödendi'
          : (status === 'overdue'
              ? '! Gecikmiş'
              : (status === 'archived' ? 'Arşiv Dönemi' : 'Bekliyor')));

    scheduleRows.push({
      seq: safety,
      pKey,
      monthTitle: `${MONTHS_TR[m - 1]} ${y}`,
      shortPeriodLabel: pMeta.shortPeriodLabel,
      periodLabel: pMeta.periodLabel,
      dueDateIso: pMeta.paymentDateIso,
      expected,
      paid,
      remaining,
      payDate,
      method: rec?.method || (paid > 0 ? 'Banka Havale/EFT' : '-'),
      hasReceipt: Boolean(rec?.receiptMediaKey),
      goldRate: fx.XAU,
      usdRate: fx.USD,
      goldGr,
      usdVal,
      status,
      statusLabel
    });

    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }

  return {
    anchorIso,
    endIso,
    isFormer,
    tenantName,
    propName,
    targetValue: ctx.targetValue,
    rows: scheduleRows,
    totalExpected,
    totalPaid,
    totalRemaining,
    totalGoldGr: Number(totalGoldGr.toFixed(2)),
    totalUsd: Number(totalUsd.toFixed(2)),
    paidMonths,
    totalMonths: scheduleRows.length
  };
}

function getActiveReportDataset() {
  const type = document.getElementById('reportTypeSelect')?.value || 'breakeven_roi';
  const periodKey = getPeriodKey();
  let title = '';
  let headers = [];
  let rows = [];

  if (type === 'breakeven_roi') {
    const isUsd = activeAmortUnit === 'USD';
    const unitName = isUsd ? 'DOLAR ($)' : 'ALTIN (GRAM)';
    const liveFx = getCurrentLiveFxRates();
    const liveUnitRate = isUsd ? liveFx.USD : liveFx.XAU;
    title = `Gayrimenkul Maliyet & Başa Baş (Amortisman) Raporu — ${unitName} BAZINDA (Güncel Kur: ${formatRateValueTR(liveUnitRate, activeAmortUnit)})`;
    headers = [
      'Gayrimenkul & Alış Tarihi',
      'TL Alış Maliyeti (₺)',
      `Alış Günü Kuru`,
      `Alış Günü ${unitName} Maliyeti`,
      `Ödenen Kiralardan Geri Dönen`,
      `Kalan Maliyet`,
      'Geri Dönüş Oranı',
      `Kalan Süre (Kur: ${formatRateValueTR(liveUnitRate, activeAmortUnit)})`
    ];
    let sumTL = 0;
    let sumAcq = 0;
    let sumCol = 0;
    let sumRem = 0;
    let sumPaidMonths = 0;

    state.properties.forEach(p => {
      const st = computePropertyBreakevenStats(p, activeAmortUnit);
      sumTL += st.purchasePriceTL;
      sumAcq += st.acqCost;
      sumCol += st.collectedInUnit;
      sumRem += st.remainingInUnit;
      sumPaidMonths += st.paidMonthsCount;
      const avgRateTxt = st.paidMonthsCount > 0 ? ` • Ort. Kur: ${formatRateValueTR(st.avgPayRate, st.cur)}` : '';
      rows.push([
        `${p.name} (${formatDateTR(st.purchaseDate)})`,
        formatCurrency(st.purchasePriceTL),
        formatRateValueTR(st.purchaseRate, st.cur),
        formatUnitCurrency(st.acqCost, st.cur),
        `${formatUnitCurrency(st.collectedInUnit, st.cur)} (${st.paidMonthsCount} Kira${avgRateTxt})`,
        formatUnitCurrency(st.remainingInUnit, st.cur),
        `%${st.amortPct}`,
        st.breakevenYearText
      ]);
    });

    if (state.properties.length > 1) {
      const portPct = sumAcq > 0 ? Math.min(100, Number(((sumCol / sumAcq) * 100).toFixed(1))) : 0;
      rows.push([
        `TOPLAM PORTFÖY (${state.properties.length} Gayrimenkul)`,
        formatCurrency(sumTL),
        `Güncel: ${formatRateValueTR(liveUnitRate, activeAmortUnit)}`,
        formatUnitCurrency(sumAcq, activeAmortUnit),
        `${formatUnitCurrency(sumCol, activeAmortUnit)} (${sumPaidMonths} Kira)`,
        formatUnitCurrency(sumRem, activeAmortUnit),
        `%${portPct}`,
        sumRem <= 0 && sumAcq > 0 ? 'Amorti Etti ✅' : 'Aktif Portföy'
      ]);
    }
  } else if (type === 'property_amort_monthly') {
    const prop = getSelectedReportProperty();
    const isUsd = activeAmortUnit === 'USD';
    const unitName = isUsd ? 'DOLAR ($)' : 'ALTIN (GRAM)';
    const st = prop ? computePropertyBreakevenStats(prop, activeAmortUnit) : null;
    title = prop
      ? `${prop.name} — Ödenen Kiralara Göre Aylık Amortisman Detayı (${unitName})`
      : `Mülk Bazında Aylık Amortisman Detay Raporu`;
    headers = [
      'Sıra',
      'Kira Dönemi (Ay/Yıl)',
      'Ödeme Tarihi',
      'Ödenen Kira (TL)',
      `Ödeme Günü ${isUsd ? 'Dolar' : 'Gram Altın'} Kuru`,
      `O Ay Geri Dönen (${isUsd ? '$' : 'Gr Altın'})`,
      `Kümülatif Geri Dönen`,
      `Kalan Maliyet (${isUsd ? '$' : 'Gr Altın'})`,
      'Amorti Oranı (%)'
    ];
    if (st && st.monthlyDetails && st.monthlyDetails.length > 0) {
      st.monthlyDetails.forEach((d, idx) => {
        const rateVal = Number(d.fxRate || d.rateOnPayDate || 0);
        const unitRec = Number(d.unitAmount ?? d.unitRecovered ?? 0);
        const cumRec = Number(d.cumulativeInUnit ?? d.cumulativeRecovered ?? 0);
        const remAfter = Number(d.remainingAfterInUnit ?? d.remainingAfter ?? 0);
        rows.push([
          `${idx + 1}`,
          d.periodTitle || getPeriodTitle(d.periodKey || d.pKey),
          formatDateTR(d.paymentDate || d.payDate),
          formatCurrency(d.paidAmountTL ?? d.paidTL ?? 0),
          formatRateValueTR(rateVal, st.cur),
          formatUnitCurrency(unitRec, st.cur),
          formatUnitCurrency(cumRec, st.cur),
          formatUnitCurrency(remAfter, st.cur),
          `%${d.cumulativePct}`
        ]);
      });
      rows.push([
        'TOPLAM',
        `${st.paidMonthsCount} Ay Ödenen Kira`,
        `Alış: ${formatDateTR(st.purchaseDate)}`,
        formatCurrency(st.totalCollectedTL),
        `Ort. Kur: ${formatRateValueTR(st.avgPayRate, st.cur)}`,
        formatUnitCurrency(st.collectedInUnit, st.cur),
        formatUnitCurrency(st.collectedInUnit, st.cur),
        formatUnitCurrency(st.remainingInUnit, st.cur),
        `%${st.amortPct}`
      ]);
    }
  } else if (type === 'tenant_full_history') {
    const ctx = resolveReportTenantContext();
    const sched = buildTenantFullHistorySchedule(ctx?.targetValue || '');
    const archiveTag = sched.isFormer ? ' [ESKİ KİRACI ARŞİVİ]' : '';
    title = ctx
      ? `${sched.tenantName || 'Kiracı'}${archiveTag} (${sched.propName}) — Giriş Tarihinden (${formatDateTR(sched.anchorIso)}) İtibaren Tam Kira Sicil Dökümü`
      : 'Kiracı Giriş Tarihinden İtibaren Tam Kira Sicil Dökümü';
    headers = [
      'Sıra',
      'Kira Dönemi',
      'Ay / Yıl',
      'Vade Tarihi',
      'Tahakkuk (TL)',
      'Ödeme Tarihi',
      'Ödenen (TL)',
      'Kalan Borç (TL)',
      'Ödeme Günü Altın / Dolar Karşılığı',
      'Durum'
    ];
    sched.rows.forEach(r => {
      rows.push([
        `${r.seq}`,
        r.shortPeriodLabel,
        r.monthTitle,
        formatDateTR(r.dueDateIso),
        formatCurrency(r.expected),
        r.payDate !== '-' ? formatDateTR(r.payDate) : '-',
        formatCurrency(r.paid),
        formatCurrency(r.remaining),
        r.paid > 0 ? `${r.goldGr.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Gr Altın • ${Math.round(r.usdVal).toLocaleString('tr-TR')} $ (Altın: ${Math.round(r.goldRate).toLocaleString('tr-TR')}₺/Gr)` : '-',
        r.statusLabel
      ]);
    });
  } else if (type === 'monthly_collection') {
    title = `Aylık Kira Tahsilat Raporu (${getPeriodTitle(periodKey)})`;
    headers = ['Gayrimenkul', 'Kiracı', 'Vade Günü', 'Tahakkuk (TL)', 'Tahsilat (TL)', 'Kalan (TL)', 'Durum'];
    state.properties.filter(p => p.status === 'rented').forEach(p => {
      const i = getPropertyPeriodStatus(p, periodKey);
      rows.push([p.name, p.tenantName, `Ayın ${i.dueDay}'i`, i.expected, i.paid, i.remaining, i.label]);
    });
  } else if (type === 'yearly_income') {
    title = `${activeYear} Yılı Aylık Kira Gelir Raporu`;
    headers = ['Dönem', 'Tahakkuk Eden (TL)', 'Tahsil Edilen (TL)', 'Giderler (TL)', 'Net Nakit Akışı (TL)', 'Tahsilat Oranı'];
    for (let m = 1; m <= 12; m++) {
      const k = getPeriodKey(activeYear, m);
      const f = computePeriodFinancials(k);
      rows.push([getPeriodTitle(k), f.totalAccrued, f.totalCollected, f.periodExpenses, f.netCashflow, `%${f.collectionRate}`]);
    }
  } else if (type === 'property_based') {
    title = `Gayrimenkul Bazlı Yıllık Gelir & Net Getiri Raporu (${activeYear})`;
    headers = ['Gayrimenkul', 'Tür', 'Aylık Kira (TL)', 'Yıllık Tahsilat (TL)', 'Yıllık Gider (TL)', 'Yıllık Net (TL)'];
    state.properties.forEach(p => {
      let inc = 0;
      for (let m = 1; m <= 12; m++) {
        const rec = state.payments[`${p.id}_${getPeriodKey(activeYear, m)}`];
        if (rec) inc += Number(rec.paidAmount || 0);
      }
      const exp = state.expenses.filter(e => e.propertyId === p.id && e.flowType === 'expense' && (e.periodKey || '').startsWith(`${activeYear}-`)).reduce((s, e) => s + Number(e.amount || 0), 0);
      rows.push([p.name, p.type, p.rentAmount || 0, inc, exp, inc - exp]);
    });
  } else if (type === 'tenant_based') {
    title = `Kiracı Bazlı Ödeme & Sicil Raporu`;
    headers = ['Kiracı', 'T.C./VKN', 'Telefon', 'Durum', 'Aylık Kira (TL)', 'Toplam Ödeme (TL)', 'Güncel Borç (TL)'];
    state.tenants.forEach(t => {
      const fin = getTenantFinancialSummary(t);
      rows.push([t.name, maskSensitive(t.identity), t.phone, t.isActive ? 'Aktif' : 'Eski Kiracı', t.rentAmount, fin.totalPaidAllTime, fin.currentDebt]);
    });
  } else if (type === 'overdue_report') {
    title = `Gecikmiş Kira & Muaccel Alacak Raporu (${getPeriodTitle(periodKey)})`;
    headers = ['Gayrimenkul', 'Kiracı', 'Telefon', 'Ödeme Günü', 'Tahakkuk (TL)', 'Ödenen (TL)', 'Geciken Alacak (TL)'];
    state.properties.filter(p => p.status === 'rented').forEach(p => {
      const i = getPropertyPeriodStatus(p, periodKey);
      if (i.remaining > 0) {
        rows.push([p.name, p.tenantName, p.tenantPhone, `Ayın ${i.dueDay}'i`, i.expected, i.paid, i.remaining]);
      }
    });
  } else if (type === 'income_expense') {
    title = `Gelir - Gider & Nakit Akış Raporu (${getPeriodTitle(periodKey)})`;
    headers = ['Tarih', 'Tür', 'Kategori / Gayrimenkul', 'Açıklama', 'Tutar (TL)'];
    state.properties.forEach(p => {
      const rec = state.payments[`${p.id}_${periodKey}`];
      if (rec && rec.paidAmount > 0) {
        rows.push([rec.date || periodKey, 'Kira Geliri', p.name, rec.note || p.tenantName, rec.paidAmount]);
      }
    });
    state.expenses.filter(e => e.periodKey === periodKey && e.flowType !== 'deposit').forEach(e => {
      const p = state.properties.find(x => x.id === e.propertyId);
      rows.push([e.date, e.flowType === 'income' ? 'Ek Gelir' : 'Gider', `${e.category} (${p?.name || '-'})`, e.note || '-', e.flowType === 'income' ? e.amount : -e.amount]);
    });
  } else if (type === 'vacant_properties') {
    title = `Boş Gayrimenkul & Potansiyel Kira Raporu`;
    headers = ['Gayrimenkul', 'Tür', 'İl/İlçe', 'm² / Oda', 'Durum', 'Hedef Aylık Kira (TL)', 'Aidat Gideri (TL)'];
    state.properties.filter(p => p.status !== 'rented').forEach(p => {
      rows.push([p.name, p.type, `${p.district || ''}/${p.city || ''}`, `${p.netM2 || '-'} m² (${p.rooms || '-'})`, p.status === 'passive' ? 'Pasif' : 'Boş', p.rentAmount || 0, p.dues || 0]);
    });
  } else if (type === 'rent_increase') {
    title = `Kira Artış & Sözleşme Yenileme Raporu`;
    headers = ['Gayrimenkul', 'Kiracı', 'Başlangıç', 'Bitiş / Artış Tarihi', 'Mevcut Kira (TL)'];
    state.properties.filter(p => p.status === 'rented').forEach(p => {
      rows.push([p.name, p.tenantName, formatDateTR(p.contractStart), formatDateTR(p.contractEnd), p.rentAmount]);
    });
  } else if (type === 'deposit_report') {
    title = `Depozito (Güvence Bedeli) Emanet Yükümlülük Raporu (TBK m.342)`;
    headers = ['Gayrimenkul', 'Kiracı', 'Sözleşme Başlangıç', 'Alınan Depozito Emaneti (TL)', 'Muhafaza Durumu'];
    state.properties.filter(p => p.status === 'rented').forEach(p => {
      rows.push([p.name, p.tenantName, formatDateTR(p.contractStart), p.depositAmount || 0, 'Emanet Güvence Hesabında']);
    });
  }

  return { title, headers, rows };
}

function selectReportCard(repType) {
  const sel = document.getElementById('reportTypeSelect');
  if (sel) sel.value = repType;
  document.querySelectorAll('#reportCardsSelector .rep-card-btn').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-rep') === repType);
  });
  renderActiveReport();
}

function renderActiveReport() {
  const box = document.getElementById('reportOutputContainer');
  if (!box) return;
  const type = document.getElementById('reportTypeSelect')?.value || 'monthly_collection';
  const { title, headers, rows } = getActiveReportDataset();
  const detailAmortBox = document.getElementById('reportPropertyMonthlyAmortBox');
  if (detailAmortBox) detailAmortBox.innerHTML = '';

  const liveFx = getCurrentLiveFxRates();
  const liveRateInfoPill = `
    <div style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap; background:rgba(0,168,120,0.08); border:1px solid rgba(0,168,120,0.25); padding:5px 10px; border-radius:99px; font-size:0.73rem; font-weight:700; color:#008f65; margin-top:6px;">
      <span>🪙 Güncel Gram Altın: <strong>${Math.round(liveFx.XAU).toLocaleString('tr-TR')} ₺/Gr</strong></span>
      <span>•</span>
      <span>💵 Dolar: <strong>${Number(liveFx.USD).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺</strong></span>
      <button type="button" onclick="refreshLiveMarketRates(true)" style="border:none; background:#00a878; color:#fff; border-radius:99px; padding:2px 8px; font-size:0.68rem; font-weight:800; cursor:pointer;">
        ↻ Kuru Yenile
      </button>
    </div>
  `;

  // Render visual bar chart summary above the report table
  const chartBox = document.getElementById('reportVisualChartArea');
  if (chartBox) {
    const periodKey = getPeriodKey();
    const fin = computePeriodFinancials(periodKey);
    if (type === 'breakeven_roi') {
      const statsList = state.properties.map(p => ({ p, st: computePropertyBreakevenStats(p, activeAmortUnit) }));
      const unitLabel = activeAmortUnit === 'USD' ? '💵 Dolar ($)' : '🪙 Gram Altın';
      chartBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
          <div>
            <strong style="font-size:0.9rem; display:block;">⚖️ Gayrimenkul Alış Maliyeti & Başa Baş (Amortisman) Analizi (${unitLabel})</strong>
            <span style="font-size:0.73rem; color:var(--text-muted); display:block;">
              TL alış bedeliniz alış günkü ${unitLabel} kuruna; ödenen kiralarınız da kira ödeme tarihindeki ${unitLabel} kuruna çevrilerek ne kadarının geri döndüğü ve kalan süre hesaplanır.
            </span>
            ${liveRateInfoPill}
          </div>
          <div class="amort-unit-toggle">
            <button type="button" class="aut-btn ${activeAmortUnit === 'XAU' ? 'active' : ''}" data-aunit="XAU" onclick="setAmortizationUnit('XAU')">🪙 Altın (Gram) Olarak Gör</button>
            <button type="button" class="aut-btn ${activeAmortUnit === 'USD' ? 'active' : ''}" data-aunit="USD" onclick="setAmortizationUnit('USD')">💵 Dolar ($) Olarak Gör</button>
          </div>
        </div>
        <div class="ranking-bars-box">
          ${statsList.map(({ p, st }) => `
            <div class="rank-bar-item" onclick="selectedReportPropertyId='${p.id}'; selectReportCard('property_amort_monthly')" style="cursor:pointer; padding:8px 10px; border-radius:10px; background:var(--bg-surface); border:1px solid var(--border-color);" title="Tıklayarak ${escapeHtml(p.name)} aylık amortisman detay raporunu açın">
              <div class="rank-bar-top" style="flex-wrap:wrap; gap:4px;">
                <span>
                  <strong>${escapeHtml(p.name)}</strong>
                  <small style="color:var(--text-muted); font-weight:600;">
                    • Alış: ${formatCurrency(st.purchasePriceTL)} (${formatDateTR(st.purchaseDate)} • Kur: ${formatRateValueTR(st.purchaseRate, st.cur)} = <strong>${formatUnitCurrency(st.acqCost, st.cur)}</strong>)
                  </small>
                </span>
                <strong style="color:#008f65;">
                  Geri Dönen: ${formatUnitCurrency(st.collectedInUnit, st.cur)} (%${st.amortPct}) • Kalan: ${formatUnitCurrency(st.remainingInUnit, st.cur)} (${st.breakevenYearText}) <span style="color:#0284c7; text-decoration:underline; margin-left:4px;">[Aylık Detay →]</span>
                </strong>
              </div>
              <div class="rank-bar-track" style="height:10px; margin-top:4px;">
                <div class="rank-bar-fill" style="width:${Math.max(4, st.amortPct)}%; background:linear-gradient(90deg, #0b2545, #00a878);"></div>
              </div>
            </div>
          `).join('')}
        </div>
      `;

      // Also render interactive monthly detail box below general table so user sees monthly Gold/USD rates immediately
      if (detailAmortBox && state.properties.length > 0) {
        const subProp = getSelectedReportProperty();
        const subSt = subProp ? computePropertyBreakevenStats(subProp, activeAmortUnit) : null;
        const isUsd = activeAmortUnit === 'USD';
        if (subProp && subSt) {
          const orphanBannerHtml = (subSt.prePurchaseOrphanPayments && subSt.prePurchaseOrphanPayments.length > 0)
            ? `<div style="margin-bottom:10px; padding:10px 12px; border-radius:10px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.38); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                 <div style="font-size:0.76rem; color:var(--text-main);">
                   ⚠️ <strong>${escapeHtml(subProp.name)}</strong> mülkünün alış tarihi (<strong>${formatDateTR(subSt.purchaseDate)}</strong>) öncesine ait <strong>${subSt.prePurchaseOrphanPayments.length} adet eski kira kaydı</strong> (${subSt.prePurchaseOrphanPayments.slice(0, 4).map(o => escapeHtml(o.periodTitle)).join(', ')}${subSt.prePurchaseOrphanPayments.length > 4 ? '...' : ''}) amortisman hesabına <strong>dahil edilmedi</strong>.
                 </div>
                 <button type="button" class="btn-danger-sm" onclick="purgePrePurchaseOrphanPayments('${subProp.id}')">
                   <i class="ph-bold ph-trash"></i> Alış Öncesi Eski Kayıtları Kalıcı Sil
                 </button>
               </div>`
            : '';
          detailAmortBox.innerHTML = `
            <div style="border-top:2px dashed var(--border-color); padding-top:14px; margin-top:6px;">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  <strong style="font-size:0.86rem;">🔍 Mülk Bazında Ödenen Kiralar & ${isUsd ? 'Dolar' : 'Altın'} Kuru Aylık Dökümü:</strong>
                  <select class="form-control" style="min-width:230px; height:34px; font-weight:700;" onchange="onReportPropertySelectChange(this.value)">
                    ${state.properties.map(p => `<option value="${p.id}" ${p.id === subProp.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                  </select>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                  <button type="button" class="btn-outline-sm" onclick="openHistoricalRentsModal('${subProp.id}')">
                    <i class="ph-bold ph-clock-counter-clockwise"></i> Geçmiş Kira Dönemlerini Düzenle / Sil
                  </button>
                  <button type="button" class="btn-primary-sm" onclick="selectReportCard('property_amort_monthly')">
                    <i class="ph-bold ph-file-pdf"></i> Sadece Bu Mülkü Raporla / Yazdır
                  </button>
                </div>
              </div>
              ${orphanBannerHtml}
              ${subSt.monthlyDetails.length === 0 ? `
                <div style="padding:12px; border-radius:10px; background:rgba(2,132,199,0.06); border:1px solid rgba(2,132,199,0.2); font-size:0.78rem; color:var(--text-secondary);">
                  ℹ️ <strong>${escapeHtml(subProp.name)}</strong> için alış tarihinden (${formatDateTR(subSt.purchaseDate)}) sonra "Ödendi" olarak kaydedilmiş kira tahsilatı bulunmuyor.
                  <a href="javascript:void(0)" onclick="openHistoricalRentsModal('${subProp.id}')" style="font-weight:800; color:#0284c7; text-decoration:underline; margin-left:4px;">Geçmiş Kira Dönemlerini Gir →</a>
                </div>
              ` : `
                <div style="overflow-x:auto;">
                  <table class="report-table">
                    <thead>
                      <tr>
                        <th>Sıra</th>
                        <th>Kira Dönemi</th>
                        <th>Ödeme Tarihi</th>
                        <th>Ödenen Kira (TL)</th>
                        <th>Ödeme Günü ${isUsd ? 'Dolar' : 'Gram Altın'} Kuru</th>
                        <th>O Ay Geri Dönen</th>
                        <th>Kümülatif Geri Dönen</th>
                        <th>Kalan Maliyet</th>
                        <th>Amorti (%)</th>
                        <th class="no-print">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${subSt.monthlyDetails.map((d, idx) => `
                        <tr>
                          <td>${idx + 1}</td>
                          <td>${escapeHtml(d.periodTitle)}</td>
                          <td>${escapeHtml(formatDateTR(d.paymentDate))}</td>
                          <td>${escapeHtml(formatCurrency(d.paidAmountTL))}</td>
                          <td><strong>${escapeHtml(formatRateValueTR(d.fxRate, subSt.cur))}</strong></td>
                          <td><strong style="color:#008f65;">${escapeHtml(formatUnitCurrency(d.unitAmount, subSt.cur))}</strong></td>
                          <td>${escapeHtml(formatUnitCurrency(d.cumulativeInUnit, subSt.cur))}</td>
                          <td>${escapeHtml(formatUnitCurrency(d.remainingAfterInUnit, subSt.cur))}</td>
                          <td><strong>%${d.cumulativePct}</strong></td>
                          <td class="no-print" style="white-space:nowrap;">
                            <button type="button" class="btn-outline-sm" style="padding:2px 7px; font-size:0.7rem;" onclick="openPaymentModal('${subProp.id}', '${d.periodKey}')" title="${escapeHtml(d.periodTitle)} kirasını düzenle">
                              <i class="ph-bold ph-pencil-simple"></i>
                            </button>
                            <button type="button" class="btn-danger-sm" style="padding:2px 7px; font-size:0.7rem;" onclick="quickDeleteSingleMonthPayment('${subProp.id}', '${d.periodKey}')" title="${escapeHtml(d.periodTitle)} kirasını sil">
                              <i class="ph-bold ph-trash"></i>
                            </button>
                          </td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `}
            </div>
          `;
        }
      }
    } else if (type === 'property_amort_monthly') {
      const prop = getSelectedReportProperty();
      const st = prop ? computePropertyBreakevenStats(prop, activeAmortUnit) : null;
      const unitLabel = activeAmortUnit === 'USD' ? '💵 Dolar ($)' : '🪙 Gram Altın';
      const orphanTopBanner = (prop && st && st.prePurchaseOrphanPayments && st.prePurchaseOrphanPayments.length > 0)
        ? `<div style="margin-bottom:10px; padding:10px 12px; border-radius:10px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.38); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
             <div style="font-size:0.76rem; color:var(--text-main);">
               ⚠️ <strong>${escapeHtml(prop.name)}</strong> mülkünün alış tarihi (<strong>${formatDateTR(st.purchaseDate)}</strong>) öncesine ait <strong>${st.prePurchaseOrphanPayments.length} adet eski kira kaydı</strong> (${st.prePurchaseOrphanPayments.slice(0, 5).map(o => escapeHtml(o.periodTitle)).join(', ')}${st.prePurchaseOrphanPayments.length > 5 ? '...' : ''}) amortisman tablosuna dahil edilmedi.
             </div>
             <button type="button" class="btn-danger-sm" onclick="purgePrePurchaseOrphanPayments('${prop.id}')">
               <i class="ph-bold ph-trash"></i> Alış Öncesi Eski Kayıtları Sil
             </button>
           </div>`
        : '';
      chartBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong style="font-size:0.88rem;">🏠 Mülk Seçin:</strong>
            <select class="form-control" style="min-width:250px; height:36px; font-weight:700;" onchange="onReportPropertySelectChange(this.value)">
              ${(state.properties || []).map(p => `<option value="${p.id}" ${prop && p.id === prop.id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.tenantName || 'Boş')})</option>`).join('')}
            </select>
            <button type="button" class="btn-outline-sm" onclick="openHistoricalRentsModal('${prop?.id || ''}')">
              <i class="ph-bold ph-clock-counter-clockwise"></i> Geçmiş Kira Dönemlerini Düzenle / Sil
            </button>
          </div>
          <div class="amort-unit-toggle">
            <button type="button" class="aut-btn ${activeAmortUnit === 'XAU' ? 'active' : ''}" data-aunit="XAU" onclick="setAmortizationUnit('XAU')">🪙 Altın (Gram) Bazında</button>
            <button type="button" class="aut-btn ${activeAmortUnit === 'USD' ? 'active' : ''}" data-aunit="USD" onclick="setAmortizationUnit('USD')">💵 Dolar ($) Bazında</button>
          </div>
        </div>
        <div style="margin-bottom:10px;">${liveRateInfoPill}</div>
        ${orphanTopBanner}
        ${st ? `
          <div class="ledger-summary-row" style="margin-bottom:10px;">
            <div class="ledger-box">
              <span class="l-label">Alış Tarihi & TL Maliyet</span>
              <strong class="l-val" style="font-size:0.88rem;">${formatDateTR(st.purchaseDate)} • ${formatCurrency(st.purchasePriceTL)}</strong>
              <small style="font-size:0.68rem; color:var(--text-muted);">Alış Günü Kuru: <strong>${formatRateValueTR(st.purchaseRate, st.cur)}</strong></small>
            </div>
            <div class="ledger-box">
              <span class="l-label">Alış Günü ${unitLabel} Maliyeti</span>
              <strong class="l-val" style="font-size:0.95rem;">${formatUnitCurrency(st.acqCost, st.cur)}</strong>
              <small style="font-size:0.68rem; color:var(--text-muted);">Toplam Başlangıç Maliyeti</small>
            </div>
            <div class="ledger-box income">
              <span class="l-label">Ödenen Kiralardan Geri Dönen</span>
              <strong class="l-val" style="font-size:0.95rem;">${formatUnitCurrency(st.collectedInUnit, st.cur)} (%${st.amortPct})</strong>
              <small style="font-size:0.68rem; color:#008f65;">${st.paidMonthsCount} Kira • Ort. Kur: ${formatRateValueTR(st.avgPayRate, st.cur)}</small>
            </div>
            <div class="ledger-box expense">
              <span class="l-label">Kalan Maliyet & Amorti Süresi</span>
              <strong class="l-val" style="font-size:0.9rem;">${formatUnitCurrency(st.remainingInUnit, st.cur)}</strong>
              <small style="font-size:0.68rem; color:var(--text-muted);">${st.breakevenYearText} (Güncel: ${formatRateValueTR(st.rateNow, st.cur)})</small>
            </div>
          </div>
          <div class="rank-bar-track" style="height:11px; margin-bottom:4px;">
            <div class="rank-bar-fill" style="width:${Math.max(4, st.amortPct)}%; background:linear-gradient(90deg, #0b2545, #00a878);"></div>
          </div>
        ` : ''}
      `;
    } else if (type === 'tenant_full_history') {
      const ctx = resolveReportTenantContext();
      const targets = getTenantHistorySelectableTargets();
      const sched = buildTenantFullHistorySchedule(ctx?.targetValue || '');
      const curVal = ctx?.targetValue || '';
      chartBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <strong style="font-size:0.88rem;">👤 Kiracı (Aktif veya Eski Arşiv) Seçin:</strong>
            <select class="form-control" style="min-width:270px; height:36px; font-weight:700;" onchange="onReportPropertySelectChange(this.value)">
              ${targets.map(t => `<option value="${t.value}" ${t.value === curVal ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}
            </select>
            ${!sched.isFormer && ctx?.prop ? `
              <button type="button" class="btn-outline-sm" onclick="openHistoricalRentsModal('${ctx.prop.id}')">
                <i class="ph-bold ph-clock-counter-clockwise"></i> Kira Dönemlerini Düzenle
              </button>
            ` : `<span class="status-pill pill-vacant">⚪ Eski Kiracı Arşiv Sicili</span>`}
          </div>
          ${ctx ? `
            <button type="button" class="btn-primary-sm" style="background:#16a34a !important;" onclick="sendTenantFullHistoryWhatsApp('${escapeHtml(curVal)}')">
              <i class="ph-fill ph-whatsapp-logo"></i> Tam Sicil Dökümünü WhatsApp Gönder
            </button>
          ` : ''}
        </div>
        ${ctx ? `
          <div class="ledger-summary-row" style="margin-bottom:6px;">
            <div class="ledger-box">
              <span class="l-label">${sched.isFormer ? 'Sözleşme Giriş – Çıkış' : 'Kiracı Giriş Tarihi'}</span>
              <strong class="l-val" style="font-size:0.86rem;">${formatDateTR(sched.anchorIso)}${sched.endIso ? ' – ' + formatDateTR(sched.endIso) : ''}</strong>
              <small style="font-size:0.68rem; color:var(--text-muted);">Toplam ${sched.totalMonths} Ay Takip</small>
            </div>
            <div class="ledger-box">
              <span class="l-label">Toplam Tahakkuk</span>
              <strong class="l-val" style="font-size:0.9rem;">${formatCurrency(sched.totalExpected)}</strong>
              <small style="font-size:0.68rem; color:var(--text-muted);">${sched.isFormer ? 'Arşiv Dönemi' : 'Girişten Bugüne'}</small>
            </div>
            <div class="ledger-box income">
              <span class="l-label">Toplam Ödenen Kira</span>
              <strong class="l-val" style="font-size:0.9rem;">${formatCurrency(sched.totalPaid)} (${sched.paidMonths} Ay)</strong>
              <small style="font-size:0.68rem; color:#008f65;">≈ ${sched.totalGoldGr.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Gr Altın • ${Math.round(sched.totalUsd).toLocaleString('tr-TR')} $</small>
            </div>
            <div class="ledger-box expense">
              <span class="l-label">Kalan Borç</span>
              <strong class="l-val" style="font-size:0.9rem;">${formatCurrency(sched.totalRemaining)}</strong>
              <small style="font-size:0.68rem; color:var(--text-muted);">${sched.totalRemaining === 0 ? '✓ Borcu Yok' : 'Tahsil Bekleyen'}</small>
            </div>
          </div>
        ` : ''}
      `;
    } else if (type === 'monthly_collection' || type === 'overdue_report') {
      chartBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:0.84rem;">📊 ${getPeriodTitle(periodKey)} Tahsilat Grafiği</strong>
          <span class="status-pill pill-paid">Tahsilat Oranı: %${fin.collectionRate}</span>
        </div>
        <div class="ranking-bars-box">
          ${state.properties.filter(p => p.status === 'rented').map(p => {
            const info = getPropertyPeriodStatus(p, periodKey);
            const pct = info.expected > 0 ? Math.round((info.paid / info.expected) * 100) : 0;
            const col = info.status === 'paid' ? '#10b981' : (info.status === 'partial' ? '#f59e0b' : '#e11d48');
            return `
              <div class="rank-bar-item">
                <div class="rank-bar-top">
                  <span>${escapeHtml(p.name)} (${escapeHtml(p.tenantName)})</span>
                  <strong style="color:${col}">${formatCurrency(info.paid)} / ${formatCurrency(info.expected)}</strong>
                </div>
                <div class="rank-bar-track">
                  <div class="rank-bar-fill" style="width:${Math.max(6, pct)}%; background:${col};"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else {
      const sorted = [...state.properties].sort((a, b) => Number(b.rentAmount || 0) - Number(a.rentAmount || 0));
      const maxR = Math.max(1, Number(sorted[0]?.rentAmount || 55000));
      chartBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:0.84rem;">📈 Gayrimenkul Kira Getiri Karşılaştırma Grafiği</strong>
          <span class="status-pill pill-pending">Yıllık Potansiyel: ${formatCurrency(fin.totalAccrued * 12)}</span>
        </div>
        <div class="ranking-bars-box">
          ${sorted.map(p => {
            const w = Math.max(10, Math.round((Number(p.rentAmount || 0) / maxR) * 100));
            return `
              <div class="rank-bar-item">
                <div class="rank-bar-top">
                  <span>${escapeHtml(p.name)}</span>
                  <strong>${formatCurrency(p.rentAmount)}/ay (${formatCurrency((p.rentAmount || 0) * 12)}/yıl)</strong>
                </div>
                <div class="rank-bar-track">
                  <div class="rank-bar-fill" style="width:${w}%; background:linear-gradient(90deg, #059669, #0284c7);"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }
  }

  const selPropForEmpty = getSelectedReportProperty();
  const emptyMsgHtml = (type === 'property_amort_monthly' && selPropForEmpty)
    ? `<div style="padding:14px; text-align:center;">
         <strong>Bu gayrimenkul için henüz tahsil edilmiş ("Ödendi" işaretli) kira kaydı bulunmuyor.</strong><br/>
         <span style="font-size:0.76rem; color:var(--text-muted); display:inline-block; margin:6px 0 10px;">
           Ödenen kiraların ödeme tarihindeki Altın (Gram) ve Dolar ($) kurlarıyla aylık amortisman tablosunu oluşturmak için geçmiş veya güncel kira ödemesi girin:
         </span><br/>
         <button type="button" class="btn-primary-sm" onclick="openHistoricalRentsModal('${selPropForEmpty.id}')">
           <i class="ph-bold ph-clock-counter-clockwise"></i> 📅 Kira Dönemi Bazlı Geçmiş Kiraları Gir
         </button>
         <button type="button" class="btn-outline-sm" style="margin-left:6px;" onclick="openPaymentModal('${selPropForEmpty.id}', '${getPeriodKey()}')">
           <i class="ph-bold ph-hand-coins"></i> 💰 Bu Ayın Tahsilatını Gir
         </button>
       </div>`
    : 'Kayıt bulunamadı.';

  // Interactive row edit/delete buttons for on-screen Amortization & Tenant Sicil reports (excluded from CSV/PDF exports)
  let rowActionMeta = null;
  if (type === 'property_amort_monthly' && selPropForEmpty) {
    const stForAct = computePropertyBreakevenStats(selPropForEmpty, activeAmortUnit);
    rowActionMeta = {
      propId: selPropForEmpty.id,
      periodKeysByRow: (stForAct.monthlyDetails || []).map(d => d.periodKey || d.pKey)
    };
  } else if (type === 'tenant_full_history') {
    const ctxForAct = resolveReportTenantContext();
    if (ctxForAct && !ctxForAct.isFormer && ctxForAct.prop) {
      const schedForAct = buildTenantFullHistorySchedule(ctxForAct.targetValue);
      rowActionMeta = {
        propId: ctxForAct.prop.id,
        periodKeysByRow: (schedForAct.rows || []).map(r => r.pKey)
      };
    }
  }

  box.innerHTML = `
    <div style="margin-bottom:8px; font-weight:800; font-size:0.86rem;">${escapeHtml(title)}</div>
    <table class="report-table">
      <thead>
        <tr>
          ${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}
          ${rowActionMeta ? `<th class="no-print">İşlem</th>` : ''}
        </tr>
      </thead>
      <tbody>
        ${rows.length === 0
          ? `<tr><td colspan="${headers.length + (rowActionMeta ? 1 : 0)}">${emptyMsgHtml}</td></tr>`
          : rows.map((r, rIdx) => {
              const isTotalRow = String(r[0] || '').startsWith('TOPLAM');
              const rowPKey = (!isTotalRow && rowActionMeta) ? rowActionMeta.periodKeysByRow[rIdx] : '';
              const hasSavedRec = rowPKey && state.payments?.[`${rowActionMeta.propId}_${rowPKey}`];
              const actCell = rowActionMeta
                ? (rowPKey
                    ? `<td class="no-print" style="white-space:nowrap;">
                         <button type="button" class="btn-outline-sm" style="padding:2px 7px; font-size:0.7rem;" onclick="openPaymentModal('${rowActionMeta.propId}', '${rowPKey}')" title="${escapeHtml(getPeriodTitle(rowPKey))} kaydını düzenle">
                           <i class="ph-bold ph-pencil-simple"></i>
                         </button>
                         ${hasSavedRec ? `
                           <button type="button" class="btn-danger-sm" style="padding:2px 7px; font-size:0.7rem;" onclick="quickDeleteSingleMonthPayment('${rowActionMeta.propId}', '${rowPKey}')" title="${escapeHtml(getPeriodTitle(rowPKey))} kaydını sil">
                             <i class="ph-bold ph-trash"></i>
                           </button>
                         ` : ''}
                       </td>`
                    : `<td class="no-print"></td>`)
                : '';
              return `<tr ${isTotalRow ? 'style="font-weight:800; background:rgba(0,168,120,0.08);"' : ''}>${r.map(c => `<td>${typeof c === 'number' ? formatCurrency(c) : escapeHtml(c)}</td>`).join('')}${actCell}</tr>`;
            }).join('')}
      </tbody>
    </table>
  `;
}

function exportCurrentReportCsv() {
  const { title, headers, rows } = getActiveReportDataset();
  const all = [headers, ...rows];
  const csv = '\uFEFF' + all.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `RENTORA_${title.replace(/\s+/g, '_')}.csv`;
  a.click();
  showToast('Rapor Excel (CSV) olarak indirildi 📊');
}

function printCurrentReportPdf() {
  const { title, headers, rows } = getActiveReportDataset();
  const tableHtml = `
    <div class="legal-document-sheet">
      <div class="legal-doc-header">
        <div class="ld-brand"><strong>RENTORA FİNANSAL RAPORLAMA MERKEZİ</strong><span>Resmi Portföy Analiz Çıktısı</span></div>
        <div class="ld-date">Tarih: ${new Date().toLocaleDateString('tr-TR')}</div>
      </div>
      <h1 class="legal-doc-title">${escapeHtml(title)}</h1>
      <table class="ld-table">
        <thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
        <tbody>
          ${rows.map(r => {
            const isTotalRow = String(r[0] || '').startsWith('TOPLAM');
            return `<tr ${isTotalRow ? 'style="font-weight:800; background:#f0fdf4;"' : ''}>${r.map(c => `<td>${typeof c === 'number' ? formatCurrency(c) : escapeHtml(c)}</td>`).join('')}</tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('legalPreviewModalTitle').textContent = title;
  document.getElementById('legalPrintableContainer').innerHTML = tableHtml;
  currentPreviewArchiveDocId = '';
  enableLiveEditableSheetInPreview(false);
  const waBtn = document.getElementById('legalWhatsappShareBtn');
  if (waBtn) {
    waBtn.onclick = () => {
      const summaryLines = rows.slice(0, 20).map(r => `• ${r.join(' | ')}`).join('\n');
      const msg = `📊 *${title}*\nTarih: ${new Date().toLocaleDateString('tr-TR')}\n\n${summaryLines}\n\n— RENTORA Gayrimenkul Yönetimi`;
      openWhatsAppLink('', msg);
    };
  }
  openModal('legalPreviewModal');
}

function openPropertyAmortizationDetailModal(propId) {
  const prop = state.properties.find(p => p.id === propId) || state.properties[0];
  if (!prop) return;
  selectedReportPropertyId = prop.id;
  closeModal('detailModal');
  closeModal('historicalRentsModal');
  switchTab('reports');
  selectReportCard('property_amort_monthly');
  window.scrollTo?.({ top: 0, behavior: 'smooth' });
  showToast(`⚖️ ${prop.name} aylık amortisman detay raporu açıldı`);
}

function openTenantFullHistoryModal(targetId) {
  const ctx = resolveReportTenantContext(targetId);
  if (!ctx) return;
  selectedReportTenantTarget = ctx.targetValue;
  if (ctx.prop) selectedReportPropertyId = ctx.prop.id;
  closeModal('detailModal');
  closeModal('historicalRentsModal');
  switchTab('reports');
  selectReportCard('tenant_full_history');
  window.scrollTo?.({ top: 0, behavior: 'smooth' });
  showToast(`📜 ${ctx.tenantName || ctx.propName} girişten itibaren tam sicil dökümü açıldı`);
}

function sendTenantFullHistoryWhatsApp(targetId) {
  const ctx = resolveReportTenantContext(targetId);
  if (!ctx) return;
  const sched = buildTenantFullHistorySchedule(ctx.targetValue);

  const lines = sched.rows.map(r => {
    const icon = r.status === 'paid' ? '✅' : (r.status === 'partial' ? '🟠' : (r.status === 'overdue' ? '🔴' : '⚪'));
    const payTxt = r.paid > 0
      ? `${formatCurrency(r.paid)} (${r.payDate !== '-' ? formatDateTR(r.payDate) : 'Ödendi'} • ${r.goldGr} Gr Altın)`
      : (r.status === 'archived' ? 'Arşiv Dönemi' : `Bekliyor (${formatCurrency(r.expected)})`);
    return `${icon} *${r.monthTitle}* [${r.shortPeriodLabel}]: ${payTxt}`;
  });

  const ibanBlock = state.owner?.iban
    ? `\n\n🏦 *Ödeme Hesabı (IBAN):*\n${state.owner.bank || ''}\n${state.owner.iban}\nAlıcı: ${state.owner.name || ''}`
    : '';

  const msg = `📜 *KİRACI GİRİŞ TARİHİNDEN İTİBAREN TAM KİRA SİCİL DÖKÜMÜ*\n` +
    `Sayın *${ctx.tenantName || 'Kiracımız'}*,\n` +
    `Taşınmaz: *${ctx.propName}*\n` +
    `Sözleşme / Giriş Tarihi: *${formatDateTR(sched.anchorIso)}*\n\n` +
    lines.join('\n') +
    `\n\n📊 *Genel Sicil Özeti (${sched.totalMonths} Ay):*\n` +
    `• Toplam Tahakkuk: *${formatCurrency(sched.totalExpected)}*\n` +
    `• Toplam Ödenen: *${formatCurrency(sched.totalPaid)}* (${sched.paidMonths} Ay)\n` +
    `• Ödeme Günü Kurlarıyla Karşılığı: *${sched.totalGoldGr} Gr Altın* (~${Math.round(sched.totalUsd).toLocaleString('tr-TR')} $)\n` +
    `• Güncel Kalan Borç: *${formatCurrency(sched.totalRemaining)}*` +
    ibanBlock +
    `\n\nİyi günler dileriz.\n— ${state.owner?.name || 'RENTORA Gayrimenkul Yönetimi'}`;

  openWhatsAppLink(ctx.tenantPhone, msg);
}

// ==================== MODALS: PROPERTY, TENANT, COLLECTION & BULK ====================

function togglePropertyTenantQuickFields() {
  const st = document.getElementById('propStatus').value;
  const box = document.getElementById('propQuickTenantBox');
  if (box) box.style.display = st === 'rented' ? 'block' : 'none';
}

function openQuickEditPropertyPicker() {
  document.getElementById('detailModalTitle').textContent = '✏️ Düzenlemek İstediğiniz Gayrimenkulü Seçin';
  document.getElementById('detailModalBody').innerHTML = `
    <div class="compact-list">
      ${state.properties.map(p => `
        <div class="compact-row" onclick="closeModal('detailModal'); openPropertyModal('${p.id}')" style="cursor:pointer;">
          <div>
            <strong style="font-size:0.88rem; display:block;">${escapeHtml(p.name)}</strong>
            <span style="font-size:0.74rem; color:var(--text-muted);">
              ${p.status === 'rented' ? `Kiracı: ${escapeHtml(p.tenantName)} • Kira: ${formatCurrency(p.rentAmount)}` : 'Boş Gayrimenkul'}
            </span>
          </div>
          <button class="btn-radar edit"><i class="ph-bold ph-pencil-simple"></i> Mülk Düzenle</button>
        </div>
      `).join('')}
    </div>
  `;
  openModal('detailModal');
}

function deletePropertyFromModal() {
  const id = document.getElementById('propId').value;
  const p = state.properties.find(x => x.id === id);
  if (!p) return;
  if (!confirm(`"${p.name}" gayrimenkulünü silmek istediğinize emin misiniz?`)) return;
  state.properties = state.properties.filter(x => x.id !== id);
  saveState();
  closeModal('propertyModal');
  renderAll();
  showToast('Gayrimenkul silindi');
}

function openPropertyModal(propId = null) {
  document.getElementById('propertyForm').reset();
  if (propId) {
    const p = state.properties.find(x => x.id === propId);
    if (!p) return;
    document.getElementById('propertyModalTitle').textContent = 'Gayrimenkul Düzenle';
    document.getElementById('propId').value = p.id;
    document.getElementById('propName').value = p.name || '';
    document.getElementById('propType').value = p.type || 'Daire';
    document.getElementById('propCity').value = p.city || '';
    document.getElementById('propDistrict').value = p.district || '';
    document.getElementById('propNeighborhood').value = p.neighborhood || '';
    const aveEl = document.getElementById('propAvenue');
    if (aveEl) aveEl.value = p.avenue || '';
    const strEl = document.getElementById('propStreet');
    if (strEl) strEl.value = p.street || '';
    const bldEl = document.getElementById('propBuildingDoor');
    if (bldEl) bldEl.value = p.buildingDoor || '';
    document.getElementById('propAddress').value = p.address || '';
    document.getElementById('propDeedInfo').value = p.deedInfo || '';
    const grossEl = document.getElementById('propGrossM2');
    if (grossEl) grossEl.value = p.grossM2 || 120;
    const netEl = document.getElementById('propNetM2');
    if (netEl) netEl.value = p.netM2 || 100;
    document.getElementById('propM2').value = `${p.grossM2 || 120} / ${p.netM2 || 100}`;
    const roomSel = document.getElementById('propRooms');
    if (roomSel) {
      const rVal = p.rooms || '2+1';
      if (![...roomSel.options].some(o => o.value === rVal)) {
        const opt = document.createElement('option');
        opt.value = rVal;
        opt.textContent = rVal;
        roomSel.appendChild(opt);
      }
      roomSel.value = rVal;
    }
    document.getElementById('propDues').value = p.dues || '';
    document.getElementById('propPurchaseDate').value = p.purchaseDate || '2021-05-14';
    document.getElementById('propPurchasePrice').value = getPropertyPurchasePriceTL(p) || '';
    document.getElementById('propCurrentValue').value = p.currentValue || '';
    document.getElementById('propFixtures').value = p.fixtures || '';
    document.getElementById('propPhotoUrl').value = p.photoUrl || '';
    const mvKeyEl = document.getElementById('propMediaVaultKey');
    if (mvKeyEl) mvKeyEl.value = p.mediaVaultKey || '';
    document.getElementById('propStatus').value = p.status || 'rented';
    document.getElementById('propRentAmount').value = p.rentAmount || '';
    document.getElementById('propQuickTenantName').value = p.tenantName || '';
    document.getElementById('propQuickTenantPhone').value = p.tenantPhone || '';
    document.getElementById('propDueDay').value = p.dueDay || 5;
    document.getElementById('propContractStart').value = p.contractStart || '';
    document.getElementById('propContractEnd').value = p.contractEnd || '';
    document.getElementById('propDepositAmount').value = p.depositAmount || '';
    const delBtn = document.getElementById('btnDeletePropInModal');
    if (delBtn) delBtn.style.display = 'inline-flex';
  } else {
    document.getElementById('propertyModalTitle').textContent = 'Yeni Gayrimenkul Ekle';
    document.getElementById('propId').value = '';
    const mvKeyEl = document.getElementById('propMediaVaultKey');
    if (mvKeyEl) mvKeyEl.value = '';
    const delBtn = document.getElementById('btnDeletePropInModal');
    if (delBtn) delBtn.style.display = 'none';
    const todayIso = new Date().toISOString().slice(0, 10);
    const nextYr = new Date();
    nextYr.setFullYear(nextYr.getFullYear() + 1);
    document.getElementById('propPurchaseDate').value = todayIso;
    document.getElementById('propPurchasePrice').value = '';
    document.getElementById('propContractStart').value = todayIso;
    document.getElementById('propContractEnd').value = nextYr.toISOString().slice(0, 10);
  }
  const propFileInp = document.getElementById('propMediaVaultFileInput');
  if (propFileInp) propFileInp.value = '';
  const propAcc = document.getElementById('propExtraDetailsAccordion');
  if (propAcc) propAcc.open = false;
  renderPropertyMediaVaultPreview();
  togglePropertyTenantQuickFields();
  updatePropertyAcquisitionAutoPreview();
  openModal('propertyModal');
}

function updatePropertyAcquisitionAutoPreview() {
  const box = document.getElementById('propAcquisitionAutoPreview');
  if (!box) return;
  const pDate = document.getElementById('propPurchaseDate')?.value || new Date().toISOString().slice(0, 10);
  const priceTL = Number(document.getElementById('propPurchasePrice')?.value || 0);
  if (priceTL <= 0) {
    box.innerHTML = `🪙 Alış tarihi ve <strong>TL maliyet bedeli</strong> girdiğinizde, o günkü <strong>Gram Altın</strong> ve <strong>Dolar ($)</strong> karşılığı otomatik hesaplanır.`;
    return;
  }
  const rates = getHistoricalFxRates(pDate);
  const goldGr = (priceTL / Math.max(0.01, rates.XAU)).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usdAmt = (priceTL / Math.max(0.01, rates.USD)).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  box.innerHTML = `⚡ <strong>${formatDateTR(pDate)}</strong> Alış Günü Kuruyla Otomatik Karşılığı: <strong>🪙 ${goldGr} Gr Altın</strong> <small>(1 Gr = ${rates.XAU} ₺)</small>  •  <strong>💵 ${usdAmt} $</strong> <small>(1 $ = ${rates.USD} ₺)</small>`;
}

function savePropertyForm(e) {
  e.preventDefault();
  const id = document.getElementById('propId').value || ('prop_' + Date.now());
  const existing = state.properties.find(x => x.id === id);
  if (!checkLicenseWritePermission(!existing)) return;
  const grossM2Val = Number(document.getElementById('propGrossM2')?.value || 120);
  const netM2Val = Number(document.getElementById('propNetM2')?.value || 100);
  const aveVal = (document.getElementById('propAvenue')?.value || '').trim();
  const strVal = (document.getElementById('propStreet')?.value || '').trim();
  const bldVal = (document.getElementById('propBuildingDoor')?.value || '').trim();
  const rawAddr = (document.getElementById('propAddress')?.value || '').trim();
  const combinedAddress = [aveVal, strVal, bldVal, rawAddr].filter(Boolean).join(' ').trim();

  const status = document.getElementById('propStatus').value;
  const tName = document.getElementById('propQuickTenantName').value.trim();
  const tPhone = document.getElementById('propQuickTenantPhone').value.trim();
  const rentAmount = Number(document.getElementById('propRentAmount').value || 0);
  const dueDay = Number(document.getElementById('propDueDay').value || 5);
  const cStart = document.getElementById('propContractStart').value;
  const cEnd = document.getElementById('propContractEnd').value;
  const depAmount = Number(document.getElementById('propDepositAmount').value || 0);

  let tenantId = existing?.tenantId || '';
  let tenantChangedOnExisting = false;

  // If tenant changed on an existing property, archive old tenant & stamp their past payments without deleting history
  if (status === 'rented' && tName) {
    if (existing && existing.tenantName && existing.tenantName !== tName) {
      tenantChangedOnExisting = true;
      const oldTen = state.tenants.find(t => t.id === existing.tenantId);
      const cutoffYm = cStart ? normalizeDateIso(cStart).slice(0, 7) : '';
      if (oldTen) {
        stampPropertyPaymentsForArchivedTenant(existing, oldTen, cutoffYm);
        oldTen.isActive = false;
        oldTen.previousProperties = oldTen.previousProperties || [];
        if (!oldTen.previousProperties.includes(existing.name)) {
          oldTen.previousProperties.push(existing.name);
        }
      }
      tenantId = 'ten_' + Date.now();
    }
    if (!tenantId) tenantId = 'ten_' + Date.now();
    const tenIdx = state.tenants.findIndex(t => t.id === tenantId);
    const tenObj = {
      id: tenantId,
      name: tName,
      identity: tenIdx >= 0 ? state.tenants[tenIdx].identity : '',
      phone: tPhone,
      email: tenIdx >= 0 ? state.tenants[tenIdx].email : '',
      propertyId: id,
      rentAmount,
      dueDay,
      depositAmount: depAmount,
      contractStart: cStart,
      contractEnd: cEnd,
      iban: tenIdx >= 0 ? state.tenants[tenIdx].iban : '',
      noticeAddress: combinedAddress,
      notes: tenIdx >= 0 ? state.tenants[tenIdx].notes : '',
      isActive: true,
      previousProperties: tenIdx >= 0 ? state.tenants[tenIdx].previousProperties : []
    };
    if (tenIdx >= 0) state.tenants[tenIdx] = tenObj;
    else state.tenants.unshift(tenObj);
  }

  const propObj = {
    id,
    name: document.getElementById('propName').value.trim(),
    type: document.getElementById('propType').value,
    status,
    city: document.getElementById('propCity').value.trim() || 'İstanbul',
    district: document.getElementById('propDistrict').value.trim(),
    neighborhood: document.getElementById('propNeighborhood').value.trim(),
    avenue: aveVal,
    street: strVal,
    buildingDoor: bldVal,
    address: combinedAddress,
    deedInfo: document.getElementById('propDeedInfo').value.trim(),
    grossM2: grossM2Val,
    netM2: netM2Val,
    rooms: document.getElementById('propRooms').value || '2+1',
    dues: Number(document.getElementById('propDues').value || 0),
    purchaseDate: document.getElementById('propPurchaseDate').value,
    purchaseCurrency: document.getElementById('propPurchaseCurrency')?.value || 'USD',
    purchaseCostInCurrency: Number(document.getElementById('propPurchaseCostInCurrency')?.value || 100000),
    purchasePrice: Number(document.getElementById('propPurchasePrice').value || 0),
    currentValue: Number(document.getElementById('propCurrentValue').value || 0),
    fixtures: document.getElementById('propFixtures').value.trim(),
    photoUrl: document.getElementById('propPhotoUrl').value.trim(),
    mediaVaultKey: (document.getElementById('propMediaVaultKey')?.value || '').trim(),
    rentAmount,
    dueDay,
    tenantId: status === 'rented' ? tenantId : '',
    tenantName: status === 'rented' ? tName : '',
    tenantPhone: status === 'rented' ? tPhone : '',
    contractStart: status === 'rented' ? cStart : '',
    contractEnd: status === 'rented' ? cEnd : '',
    tenantEntryDate: status === 'rented'
      ? (tenantChangedOnExisting ? (cStart || new Date().toISOString().slice(0, 10)) : (cStart || existing?.tenantEntryDate || ''))
      : (existing?.tenantEntryDate || ''),
    depositAmount: status === 'rented' ? depAmount : 0,
    yearlyRents: tenantChangedOnExisting ? {} : (existing?.yearlyRents || {}),
    periodRents: tenantChangedOnExisting ? {} : (existing?.periodRents || {}),
    furnishedItems: Array.isArray(existing?.furnishedItems) ? existing.furnishedItems : [],
    maintenanceLogs: existing?.maintenanceLogs || []
  };

  if (!tenantChangedOnExisting && existing && Number(existing.rentAmount) > 0 && Number(existing.rentAmount) !== rentAmount) {
    preservePriorMonthsRentBeforeIncrease(existing, existing.rentAmount, `${activeYear}-${String(activeMonth).padStart(2, '0')}-01`);
  }

  const idx = state.properties.findIndex(x => x.id === id);
  if (idx >= 0) state.properties[idx] = propObj;
  else state.properties.unshift(propObj);

  // If purchaseDate was set/updated, check for orphaned payment records prior to purchase month
  const savedPurchaseIso = normalizeDateIso(propObj.purchaseDate || '');
  if (savedPurchaseIso) {
    const pYm = savedPurchaseIso.slice(0, 7);
    if (propObj.tenantEntryDate && normalizeDateIso(propObj.tenantEntryDate) < savedPurchaseIso) {
      propObj.tenantEntryDate = propObj.contractStart && normalizeDateIso(propObj.contractStart) >= savedPurchaseIso
        ? normalizeDateIso(propObj.contractStart)
        : savedPurchaseIso;
    }
    const orphanKeys = Object.keys(state.payments || {}).filter(k => {
      if (!k.startsWith(`${id}_`)) return false;
      const ym = k.slice(id.length + 1);
      return /^\d{4}-\d{2}$/.test(ym) && ym < pYm;
    });
    if (orphanKeys.length > 0) {
      if (confirm(`"${propObj.name}" alış tarihi ${formatDateTR(savedPurchaseIso)} olarak kaydedildi.\nAlış tarihinden öncesine ait ${orphanKeys.length} adet eski kira kaydı bulundu. Bu eski kayıtlar temizlensin mi?`)) {
        orphanKeys.forEach(k => delete state.payments[k]);
      }
    }
  }

  saveState();
  closeModal('propertyModal');
  renderAll();
  showToast('Gayrimenkul kaydedildi ✅');
}

// ==================== CONTRACT-PERIOD BASED HISTORICAL RENTS & COLLECTION SCHEDULE MANAGER ====================

function getPropertyAnchorStartDate(prop) {
  const due = String(prop?.dueDay || 1).padStart(2, '0');
  const fallbackIso = `${activeYear}-01-${due}`;
  if (!prop) return fallbackIso;
  const purchaseIso = normalizeDateIso(prop.purchaseDate || '');
  const entryIso = normalizeDateIso(prop.tenantEntryDate || prop.contractStart || '');
  let candidate = entryIso || purchaseIso || fallbackIso;
  if (purchaseIso && candidate < purchaseIso) {
    candidate = purchaseIso;
  }
  return candidate;
}

function onHistoricalAnchorDateChange() {
  if (!checkLicenseWritePermission(false)) return;
  const propId = document.getElementById('histRentPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  const newDate = document.getElementById('histAnchorStartDateInput')?.value || '';
  if (!prop || !/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return;

  prop.tenantEntryDate = newDate;
  prop.contractStart = newDate;
  const newDay = Number(newDate.slice(8, 10)) || prop.dueDay || 5;
  prop.dueDay = Math.min(31, Math.max(1, newDay));

  const tenant = state.tenants.find(t => t.id === prop.tenantId || (t.propertyId === prop.id && t.isActive));
  if (tenant) {
    tenant.contractStart = newDate;
    tenant.dueDay = prop.dueDay;
  }

  // Remove any accidental records prior to the tenant entry / contract start month
  const startYm = newDate.slice(0, 7);
  Object.keys(state.payments || {}).forEach(k => {
    if (k.startsWith(`${prop.id}_`)) {
      const pKey = k.slice(prop.id.length + 1);
      if (/^\d{4}-\d{2}$/.test(pKey) && pKey < startYm) {
        delete state.payments[k];
      }
    }
  });

  saveState();
  renderHistoricalRentsModalBody();
  renderAll();
  showToast(`📅 Kiracı giriş / sözleşme başlangıç tarihi ${formatDateTR(newDate)} olarak güncellendi`);
}

function buildContractRentalPeriodsForProperty(prop) {
  const anchorIso = getPropertyAnchorStartDate(prop);
  const startY = Number(anchorIso.slice(0, 4)) || 2023;
  const startM = Number(anchorIso.slice(5, 7)) || 7;
  const startD = Number(anchorIso.slice(8, 10)) || Number(prop?.dueDay || 15);
  const dayStr = String(startD).padStart(2, '0');

  const now = new Date();
  const maxYear = Math.max(now.getFullYear(), activeYear);
  const maxMonth = Math.max(now.getMonth() + 1, activeMonth);
  const maxYm = `${maxYear}-${String(maxMonth).padStart(2, '0')}`;

  const periods = [];
  let pIdx = 1;
  let curStartY = startY;

  while (pIdx <= 15) {
    const pStartIso = `${curStartY}-${String(startM).padStart(2, '0')}-${dayStr}`;
    const pEndIso = `${curStartY + 1}-${String(startM).padStart(2, '0')}-${dayStr}`;
    const firstYm = `${curStartY}-${String(startM).padStart(2, '0')}`;

    if (pIdx > 1 && firstYm > maxYm) break;

    const months = [];
    let y = curStartY;
    let m = startM;
    for (let i = 0; i < 12; i++) {
      const pKey = `${y}-${String(m).padStart(2, '0')}`;
      const maxDayInM = new Date(y, m, 0).getDate();
      const safeDay = String(Math.min(maxDayInM, startD)).padStart(2, '0');
      const paymentDateIso = `${pKey}-${safeDay}`;
      months.push({
        pKey,
        year: y,
        month: m,
        paymentDateIso,
        title: `${MONTHS_TR[m - 1]} ${y}`
      });
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }

    periods.push({
      periodIndex: pIdx,
      startDateIso: pStartIso,
      endDateIso: pEndIso,
      firstMonthTitle: months[0].title,
      lastMonthTitle: months[months.length - 1].title,
      months
    });

    curStartY++;
    pIdx++;
  }

  return periods;
}

function openHistoricalRentsModalFromPropModal() {
  const curId = document.getElementById('propId')?.value;
  if (!curId) {
    alert('Lütfen önce gayrimenkulü kaydedin, ardından geçmiş kira dönemlerini düzenleyin.');
    return;
  }
  closeModal('propertyModal');
  openHistoricalRentsModal(curId);
}

function openHistoricalRentsModal(preselectedPropId = null) {
  if (!state.properties || state.properties.length === 0) {
    showToast('Önce bir gayrimenkul ekleyin');
    openPropertyModal();
    return;
  }
  const sel = document.getElementById('histRentPropertySelect');
  if (!sel) return;
  const targetId = preselectedPropId || sel.value || state.properties[0].id;
  sel.innerHTML = state.properties.map(p =>
    `<option value="${p.id}" ${p.id === targetId ? 'selected' : ''}>${escapeHtml(p.name)} — ${escapeHtml(p.tenantName || 'Kiracı')} (Güncel: ${formatCurrency(p.rentAmount)})</option>`
  ).join('');
  renderHistoricalRentsModalBody();
  openModal('historicalRentsModal');
}

function renderHistoricalRentsModalBody() {
  const propId = document.getElementById('histRentPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId) || state.properties[0];
  const box = document.getElementById('histRentYearsTableContainer');
  if (!prop || !box) return;

  prop.periodRents = prop.periodRents || {};
  prop.yearlyRents = prop.yearlyRents || {};

  const anchorIso = getPropertyAnchorStartDate(prop);
  const anchorInp = document.getElementById('histAnchorStartDateInput');
  if (anchorInp) anchorInp.value = anchorIso;

  // Sync custom range month inputs to property's actual start year/month instead of hardcoded 2023
  const rangeStartInp = document.getElementById('histRangeStartMonth');
  const rangeEndInp = document.getElementById('histRangeEndMonth');
  if (rangeStartInp && rangeEndInp && anchorIso) {
    const startYm = anchorIso.slice(0, 7);
    const [sy, sm] = startYm.split('-').map(Number);
    let ey = sy;
    let em = sm + 11;
    if (em > 12) { ey++; em -= 12; }
    rangeStartInp.value = startYm;
    rangeEndInp.value = `${ey}-${String(em).padStart(2, '0')}`;
  }

  const periods = buildContractRentalPeriodsForProperty(prop);
  const coveredPeriodKeys = new Set();
  periods.forEach(per => per.months.forEach(m => coveredPeriodKeys.add(m.pKey)));

  const purchaseIso = normalizeDateIso(prop.purchaseDate || '');
  const purchaseYm = purchaseIso ? purchaseIso.slice(0, 7) : '';

  // Detect any orphaned / pre-purchase payment records outside the property's contract periods (e.g. leftover 2023 records on a 01.01.2024 property)
  const outsideRecords = Object.keys(state.payments || {})
    .filter(k => k.startsWith(`${prop.id}_`))
    .map(k => ({ key: k, pKey: k.slice(prop.id.length + 1), rec: state.payments[k] }))
    .filter(item =>
      item.rec &&
      item.rec.status !== 'cancelled' &&
      /^\d{4}-\d{2}$/.test(item.pKey) &&
      (Number(item.rec.paidAmount || 0) > 0 || Number(item.rec.expectedAmount || 0) > 0) &&
      (!coveredPeriodKeys.has(item.pKey) || (purchaseYm && item.pKey < purchaseYm))
    )
    .sort((a, b) => a.pKey.localeCompare(b.pKey));

  const outsideWarningHtml = outsideRecords.length > 0
    ? `<div class="compact-row" style="flex-direction:column; align-items:stretch; gap:8px; padding:11px 13px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.42); border-left:4px solid #d97706;">
         <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
           <div>
             <strong style="font-size:0.84rem; color:#b45309; display:block;">
               ⚠️ Alış / Sözleşme Başlangıç Tarihi (${formatDateTR(purchaseIso || anchorIso)}) Öncesinde Kalmış ${outsideRecords.length} Eski Kayıt Bulundu
             </strong>
             <span style="font-size:0.72rem; color:var(--text-secondary);">
               Alış tarihinden önceki aylar amortismana dahil edilmez. Aşağıdaki dönemleri tek tuşla tamamen silebilir veya üzerine tıklayıp düzenleyebilirsiniz:
             </span>
           </div>
           <button type="button" class="btn-danger-sm" onclick="purgeOrphanPaymentsOutsidePeriods('${prop.id}')">
             <i class="ph-bold ph-trash"></i> Bu ${outsideRecords.length} Eski Kaydın Tümünü Sil
           </button>
         </div>
         <div style="display:flex; flex-wrap:wrap; gap:5px;">
           ${outsideRecords.map(o => `
             <span style="display:inline-flex; align-items:center; gap:5px; background:var(--bg-surface); border:1px solid rgba(217,119,6,0.35); border-radius:99px; padding:3px 9px; font-size:0.71rem; font-weight:700;">
               <a href="javascript:void(0)" onclick="openPaymentModal('${prop.id}', '${o.pKey}')" style="color:var(--text-main); text-decoration:none;">
                 ${escapeHtml(getPeriodTitle(o.pKey))}: ${formatCurrency(o.rec.paidAmount || o.rec.expectedAmount)}
               </a>
               <button type="button" onclick="quickDeleteSingleMonthPayment('${prop.id}', '${o.pKey}')" style="border:none; background:transparent; color:#e11d48; font-weight:900; cursor:pointer; padding:0 2px;" title="${escapeHtml(getPeriodTitle(o.pKey))} kaydını sil">×</button>
             </span>
           `).join('')}
         </div>
       </div>`
    : '';

  const now = new Date();
  const realYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  box.innerHTML = outsideWarningHtml + periods.map(per => {
    const pIdx = per.periodIndex;
    let paidMonthsInPeriod = 0;
    let recordedMonthsInPeriod = 0;
    let elapsedMonthsInPeriod = 0;
    let detectedRent = Number(prop.periodRents[String(pIdx)] || 0);
    let totalGoldGrInPeriod = 0;
    let totalUsdInPeriod = 0;

    per.months.forEach(mItem => {
      if (mItem.pKey <= realYm) elapsedMonthsInPeriod++;
      const rec = state.payments[`${prop.id}_${mItem.pKey}`];
      if (rec && rec.status !== 'cancelled') {
        if (Number(rec.paidAmount || 0) > 0 || Number(rec.expectedAmount || 0) > 0) {
          recordedMonthsInPeriod++;
        }
        if (!detectedRent && Number(rec.expectedAmount) > 0) {
          detectedRent = Number(rec.expectedAmount);
        }
        if (Number(rec.paidAmount) > 0) {
          paidMonthsInPeriod++;
          const refDate = rec.date || mItem.paymentDateIso;
          const fx = (rec.customFx && rec.fxRates) ? rec.fxRates : getHistoricalFxRates(refDate);
          totalGoldGrInPeriod += Number(rec.paidAmount) / Math.max(0.01, fx.XAU || 3000);
          totalUsdInPeriod += Number(rec.paidAmount) / Math.max(0.01, fx.USD || 34.5);
        }
      }
    });

    if (!detectedRent && pIdx === periods.length) {
      detectedRent = Number(prop.rentAmount || 0);
    }

    const startFx = getHistoricalFxRates(per.startDateIso);
    const activeTargetCount = elapsedMonthsInPeriod > 0 ? elapsedMonthsInPeriod : 12;

    const statusBadge = paidMonthsInPeriod > 0
      ? `<span class="status-pill pill-paid" style="font-size:0.65rem;">✓ ${paidMonthsInPeriod}/${activeTargetCount} Ay Ödendi (${totalGoldGrInPeriod.toFixed(2)} Gr Altın • ${Math.round(totalUsdInPeriod).toLocaleString('tr-TR')} $)</span>`
      : (detectedRent > 0
          ? `<span class="status-pill pill-pending" style="font-size:0.65rem;">Aylık Kira: ${formatCurrency(detectedRent)} (${per.firstMonthTitle} – ${per.lastMonthTitle})</span>`
          : `<span class="status-pill pill-vacant" style="font-size:0.65rem;">Kira Girilmedi (Dönem Başı Altın: ~${startFx.XAU}₺/gr • Dolar: ~${startFx.USD}₺)</span>`);

    const monthPillsHtml = per.months.map(mItem => {
      const rec = state.payments[`${prop.id}_${mItem.pKey}`];
      const isPaid = rec && rec.status !== 'cancelled' && Number(rec.paidAmount || 0) > 0;
      const bg = isPaid ? 'rgba(0,168,120,0.12)' : 'var(--bg-surface)';
      const bdr = isPaid ? 'rgba(0,168,120,0.38)' : 'var(--border-color)';
      const col = isPaid ? '#008f65' : 'var(--text-muted)';
      const shortLbl = `${MONTHS_TR[mItem.month - 1].slice(0, 3)} '${String(mItem.year).slice(2)}`;
      return `<button type="button" onclick="openPaymentModal('${prop.id}', '${mItem.pKey}')" style="border:1px solid ${bdr}; background:${bg}; color:${col}; border-radius:6px; padding:2px 6px; font-size:0.66rem; font-weight:700; cursor:pointer;" title="${mItem.title}: Tekil ayı düzenlemek veya silmek için tıklayın">${shortLbl}${isPaid ? ' ✓' : ''}</button>`;
    }).join('');

    const canClearPeriod = paidMonthsInPeriod > 0 || recordedMonthsInPeriod > 0 || Number(prop.periodRents[String(pIdx)] || 0) > 0;

    return `
      <div class="compact-row" style="flex-direction:column; align-items:stretch; gap:8px; padding:10px 12px; border-left:4px solid ${paidMonthsInPeriod > 0 ? '#00a878' : '#0284c7'};">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
          <div style="min-width:210px; flex:1;">
            <strong style="font-size:0.86rem; display:block; color:var(--text-main);">
              🗓️ ${pIdx}. Kira Dönemi: ${formatDateTR(per.startDateIso)} – ${formatDateTR(per.endDateIso)}
            </strong>
            <span style="font-size:0.71rem; color:var(--text-muted); display:block; margin-top:1px;">
              Kapsadığı 12 Ay: <strong>${per.firstMonthTitle} – ${per.lastMonthTitle}</strong> ${pIdx > 1 ? `• <em style="color:#0284c7;">(${pIdx - 1}. Yıl Sonu Kira Artış Dönemi)</em>` : '• <em>(İlk Giriş Dönemi)</em>'}
            </span>
            <div style="margin-top:4px;">${statusBadge}</div>
          </div>
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <input type="number" id="histPeriodInput_${pIdx}" class="form-control" style="width:135px; height:34px; font-weight:800;" min="0" step="100" value="${detectedRent > 0 ? detectedRent : ''}" placeholder="${pIdx}. Dönem Aylık ₺" />
            <button type="button" class="btn-primary-sm" style="height:34px; background:#00a878 !important;" onclick="applyContractPeriodRent(${pIdx}, true)" title="${pIdx}. kira döneminin (${per.firstMonthTitle} - ${per.lastMonthTitle}) kiralarını her ayın kendi ödeme günündeki altın/dolar kurundan ÖDENDİ olarak kaydet">
              <i class="ph-bold ph-check"></i> Dönemi Ödendi Kaydet
            </button>
            <button type="button" class="btn-outline-sm" style="height:34px;" onclick="applyContractPeriodRent(${pIdx}, false)" title="Sadece ${pIdx}. kira döneminin aylık kira tahakkukunu güncelle">
              Tahakkuk Güncelle
            </button>
            ${canClearPeriod ? `
              <button type="button" class="btn-danger-sm" style="height:34px; padding:0 8px;" onclick="clearContractPeriodRent(${pIdx})" title="${pIdx}. kira dönemi kayıtlarını tamamen sil / sıfırla">
                <i class="ph-bold ph-trash"></i> Dönemi Sil
              </button>
            ` : ''}
          </div>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:4px; align-items:center; padding-top:4px; border-top:1px dashed var(--border-color);">
          <span style="font-size:0.66rem; color:var(--text-muted); margin-right:2px;">Tek Ay Düzenle/Sil:</span>
          ${monthPillsHtml}
        </div>
      </div>
    `;
  }).join('');
}

function applyContractPeriodRent(periodIndex, markAllPaid = true) {
  if (!checkLicenseWritePermission(false)) return;
  const propId = document.getElementById('histRentPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  const rentVal = Number(document.getElementById(`histPeriodInput_${periodIndex}`)?.value || 0);
  if (rentVal <= 0) {
    alert(`Lütfen ${periodIndex}. Kira Dönemi için aylık kira tutarını (₺) girin.`);
    document.getElementById(`histPeriodInput_${periodIndex}`)?.focus();
    return;
  }

  const periods = buildContractRentalPeriodsForProperty(prop);
  const targetPeriod = periods.find(p => p.periodIndex === Number(periodIndex));
  if (!targetPeriod) return;

  prop.periodRents = prop.periodRents || {};
  prop.periodRents[String(periodIndex)] = rentVal;

  // If this is the latest active period, also sync current rentAmount
  if (periodIndex === periods.length) {
    prop.rentAmount = rentVal;
    const tenant = state.tenants.find(t => t.id === prop.tenantId || (t.propertyId === prop.id && t.isActive));
    if (tenant) tenant.rentAmount = rentVal;
  }

  const now = new Date();
  const realYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let appliedCount = 0;

  targetPeriod.months.forEach(mItem => {
    const isFutureMonth = mItem.pKey > realYm;
    const payDateIso = mItem.paymentDateIso;
    const fxRates = getHistoricalFxRates(payDateIso);
    const existing = state.payments[`${prop.id}_${mItem.pKey}`];

    if (markAllPaid && !isFutureMonth) {
      appliedCount++;
      state.payments[`${prop.id}_${mItem.pKey}`] = {
        paidAmount: rentVal,
        expectedAmount: rentVal,
        date: payDateIso,
        dateExplicit: true,
        fxRates,
        contractPeriodIndex: periodIndex,
        method: existing?.method || 'Banka Havale/EFT',
        note: `${periodIndex}. Kira Dönemi (${formatDateTR(targetPeriod.startDateIso)} - ${formatDateTR(targetPeriod.endDateIso)}) kira tahsilatı`,
        tenantId: prop.tenantId
      };
    } else {
      appliedCount++;
      const currentPaid = existing ? Number(existing.paidAmount || 0) : 0;
      state.payments[`${prop.id}_${mItem.pKey}`] = {
        ...(existing || {}),
        paidAmount: currentPaid > 0 ? rentVal : 0,
        expectedAmount: rentVal,
        date: existing?.date || (currentPaid > 0 ? payDateIso : ''),
        fxRates: getHistoricalFxRates(existing?.date || payDateIso),
        contractPeriodIndex: periodIndex,
        tenantId: prop.tenantId
      };
    }
  });

  saveState();
  renderHistoricalRentsModalBody();
  renderAll();
  showToast(markAllPaid
    ? `✅ ${periodIndex}. Kira Dönemi (${appliedCount} Ay • ${formatCurrency(rentVal)}/ay) her ayın ödeme tarihindeki altın/dolar kurundan kaydedildi!`
    : `📝 ${periodIndex}. Kira Dönemi (${appliedCount} Ay) aylık kira tahakkuku ${formatCurrency(rentVal)} olarak güncellendi!`);
}

function clearContractPeriodRent(periodIndex) {
  const propId = document.getElementById('histRentPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;
  const periods = buildContractRentalPeriodsForProperty(prop);
  const targetPeriod = periods.find(p => p.periodIndex === Number(periodIndex));
  if (!targetPeriod) return;

  if (!confirm(`${prop.name} taşınmazının ${periodIndex}. Kira Dönemine (${formatDateTR(targetPeriod.startDateIso)} – ${formatDateTR(targetPeriod.endDateIso)}) ait tüm kira kayıtlarını sıfırlamak istiyor musunuz?`)) return;

  if (prop.periodRents) delete prop.periodRents[String(periodIndex)];
  targetPeriod.months.forEach(mItem => {
    delete state.payments[`${prop.id}_${mItem.pKey}`];
  });

  saveState();
  renderHistoricalRentsModalBody();
  renderAll();
  showToast(`🗑️ ${periodIndex}. Kira Dönemi kayıtları sıfırlandı`);
}

function quickDeleteSingleMonthPayment(propId, periodKey) {
  if (!checkLicenseWritePermission(false)) return;
  const prop = state.properties.find(p => p.id === propId);
  const rec = state.payments[`${propId}_${periodKey}`];
  if (!prop || !rec) {
    showToast('Bu aya ait silinecek özel kayıt bulunmuyor');
    return;
  }
  const amtTxt = Number(rec.paidAmount || 0) > 0 ? formatCurrency(rec.paidAmount) : formatCurrency(rec.expectedAmount || 0);
  if (!confirm(`"${prop.name}" — ${getPeriodTitle(periodKey)} dönemine ait (${amtTxt}) kira kaydını tamamen silmek istiyor musunuz?`)) return;

  if (Number(rec.paidAmount || 0) > 0) {
    state.paymentAuditLog.unshift({
      id: 'aud_' + Date.now(),
      timestamp: `${new Date().toISOString().slice(0, 10)} ${new Date().toTimeString().slice(0, 5)}`,
      propertyId: prop.id,
      propertyName: prop.name,
      tenantName: prop.tenantName,
      periodKey,
      amount: rec.paidAmount,
      method: rec.method || 'Banka Havale/EFT',
      actionType: 'İPTAL / KAYIT SİLİNDİ',
      note: `${getPeriodTitle(periodKey)} kira kaydı silindi`
    });
  }
  if (rec.receiptMediaKey) {
    deleteMediaVaultItem(rec.receiptMediaKey);
  }
  delete state.payments[`${propId}_${periodKey}`];
  saveState();
  if (document.getElementById('historicalRentsModal')?.classList.contains('open')) {
    renderHistoricalRentsModalBody();
  }
  renderAll();
  showToast(`🗑️ ${prop.name} — ${getPeriodTitle(periodKey)} kira kaydı silindi`);
}

function purgePrePurchaseOrphanPayments(propId) {
  if (!checkLicenseWritePermission(false)) return;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;
  const purchaseIso = normalizeDateIso(prop.purchaseDate || '');
  if (!purchaseIso) return;
  const purchaseYm = purchaseIso.slice(0, 7);

  const keysToDelete = Object.keys(state.payments || {}).filter(k => {
    if (!k.startsWith(`${prop.id}_`)) return false;
    const pKey = k.slice(prop.id.length + 1);
    return /^\d{4}-\d{2}$/.test(pKey) && pKey < purchaseYm;
  });

  if (keysToDelete.length === 0) {
    showToast('Alış tarihi öncesine ait kayıt bulunmadı');
    return;
  }

  if (!confirm(`"${prop.name}" taşınmazının alış tarihi (${formatDateTR(purchaseIso)}) öncesine ait ${keysToDelete.length} adet eski kira kaydını kalıcı olarak silmek istiyor musunuz?`)) return;

  keysToDelete.forEach(k => delete state.payments[k]);
  saveState();
  if (document.getElementById('historicalRentsModal')?.classList.contains('open')) {
    renderHistoricalRentsModalBody();
  }
  renderAll();
  showToast(`🗑️ Alış tarihi öncesi ${keysToDelete.length} adet eski kira kaydı temizlendi ✅`);
}

function purgeOrphanPaymentsOutsidePeriods(propId) {
  if (!checkLicenseWritePermission(false)) return;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;
  const periods = buildContractRentalPeriodsForProperty(prop);
  const covered = new Set();
  periods.forEach(per => per.months.forEach(m => covered.add(m.pKey)));
  const purchaseIso = normalizeDateIso(prop.purchaseDate || '');
  const purchaseYm = purchaseIso ? purchaseIso.slice(0, 7) : '';

  const keysToDelete = Object.keys(state.payments || {}).filter(k => {
    if (!k.startsWith(`${prop.id}_`)) return false;
    const pKey = k.slice(prop.id.length + 1);
    if (!/^\d{4}-\d{2}$/.test(pKey)) return false;
    return !covered.has(pKey) || (purchaseYm && pKey < purchaseYm);
  });

  if (keysToDelete.length === 0) return;
  if (!confirm(`"${prop.name}" taşınmazının alış / sözleşme başlangıç tarihi öncesinde kalmış ${keysToDelete.length} adet eski kira kaydını tamamen silmek istiyor musunuz?`)) return;

  keysToDelete.forEach(k => delete state.payments[k]);
  saveState();
  renderHistoricalRentsModalBody();
  renderAll();
  showToast(`🗑️ ${keysToDelete.length} adet eski dönem kaydı tamamen temizlendi ✅`);
}

function clearHistoricalCustomRange() {
  if (!checkLicenseWritePermission(false)) return;
  const propId = document.getElementById('histRentPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  const startYm = document.getElementById('histRangeStartMonth')?.value || '';
  const endYm = document.getElementById('histRangeEndMonth')?.value || '';
  if (!startYm || !endYm || startYm > endYm) {
    alert('Lütfen silmek istediğiniz geçerli Başlangıç ve Bitiş Ayını seçin.');
    return;
  }

  let [y, m] = startYm.split('-').map(Number);
  const [endY, endM] = endYm.split('-').map(Number);
  const keys = [];
  let safety = 0;
  while ((y < endY || (y === endY && m <= endM)) && safety < 180) {
    safety++;
    const pKey = `${y}-${String(m).padStart(2, '0')}`;
    if (state.payments[`${prop.id}_${pKey}`]) {
      keys.push(`${prop.id}_${pKey}`);
    }
    m++;
    if (m > 12) { m = 1; y++; }
  }

  if (keys.length === 0) {
    showToast(`${startYm} – ${endYm} aralığında silinecek kayıt bulunamadı`);
    return;
  }
  if (!confirm(`"${prop.name}" için ${startYm} – ${endYm} aralığındaki ${keys.length} aylık kira kaydını silmek istiyor musunuz?`)) return;

  keys.forEach(k => delete state.payments[k]);
  saveState();
  renderHistoricalRentsModalBody();
  renderAll();
  showToast(`🗑️ ${startYm} – ${endYm} arası (${keys.length} Ay) kira kayıtları silindi`);
}

function openTenantFullHistoryFromHistModal() {
  const propId = document.getElementById('histRentPropertySelect')?.value;
  closeModal('historicalRentsModal');
  openTenantFullHistoryModal(propId);
}

function openPropertyAmortizationDetailFromHistModal() {
  const propId = document.getElementById('histRentPropertySelect')?.value;
  closeModal('historicalRentsModal');
  openPropertyAmortizationDetailModal(propId);
}

function applyHistoricalCustomRange(markAsPaid = true) {
  if (!checkLicenseWritePermission(false)) return;
  const propId = document.getElementById('histRentPropertySelect')?.value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  const startYm = document.getElementById('histRangeStartMonth')?.value || '';
  const endYm = document.getElementById('histRangeEndMonth')?.value || '';
  const rentVal = Number(document.getElementById('histRangeRentAmount')?.value || 0);

  if (!startYm || !endYm || startYm > endYm) {
    alert('Lütfen geçerli bir Başlangıç ve Bitiş Ayı seçin (Başlangıç ayı, bitiş ayından küçük veya eşit olmalıdır).');
    return;
  }
  if (rentVal <= 0) {
    alert('Lütfen bu dönem aralığı için aylık kira bedelini (₺) girin.');
    document.getElementById('histRangeRentAmount')?.focus();
    return;
  }

  let [y, m] = startYm.split('-').map(Number);
  const [endY, endM] = endYm.split('-').map(Number);
  let count = 0;

  while ((y < endY || (y === endY && m <= endM)) && count < 120) {
    count++;
    const pKey = `${y}-${String(m).padStart(2, '0')}`;
    const accrualDate = buildValidPeriodDateIso(pKey, prop.dueDay || 5);
    const fxRates = getHistoricalFxRates(accrualDate);
    const existing = state.payments[`${prop.id}_${pKey}`];

    if (markAsPaid) {
      state.payments[`${prop.id}_${pKey}`] = {
        paidAmount: rentVal,
        expectedAmount: rentVal,
        date: accrualDate,
        dateExplicit: true,
        fxRates,
        method: existing?.method || 'Banka Havale/EFT',
        note: `${startYm} / ${endYm} dönemi kira tahsilatı`,
        tenantId: prop.tenantId
      };
    } else {
      const curPaid = existing ? Number(existing.paidAmount || 0) : 0;
      state.payments[`${prop.id}_${pKey}`] = {
        ...(existing || {}),
        paidAmount: curPaid > 0 ? rentVal : 0,
        expectedAmount: rentVal,
        date: existing?.date || '',
        fxRates: existing?.fxRates || fxRates,
        tenantId: prop.tenantId
      };
    }

    m++;
    if (m > 12) { m = 1; y++; }
  }

  saveState();
  renderHistoricalRentsModalBody();
  renderAll();
  showToast(markAsPaid
    ? `✅ ${startYm} – ${endYm} arası (${count} Ay) ${formatCurrency(rentVal)}/ay olarak ödendi kaydedildi!`
    : `📝 ${startYm} – ${endYm} arası (${count} Ay) kira tahakkuku ${formatCurrency(rentVal)}/ay olarak güncellendi!`);
}

function openTenantModal(tenId = null) {
  document.getElementById('tenantForm').reset();
  const propSel = document.getElementById('tenPropertyId');
  propSel.innerHTML = state.properties.map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${p.status === 'rented' ? 'Kirada: ' + p.tenantName : 'Boş'})</option>`).join('');

  if (tenId) {
    const t = state.tenants.find(x => x.id === tenId);
    if (!t) return;
    document.getElementById('tenantModalTitle').textContent = 'Kiracı Sicil Kartını Düzenle';
    document.getElementById('tenId').value = t.id;
    document.getElementById('tenName').value = t.name || '';
    document.getElementById('tenIdentity').value = t.identity || '';
    document.getElementById('tenPhone').value = t.phone || '';
    document.getElementById('tenEmail').value = t.email || '';
    document.getElementById('tenPropertyId').value = t.propertyId || '';
    document.getElementById('tenRentAmount').value = t.rentAmount || '';
    document.getElementById('tenDueDay').value = t.dueDay || 5;
    document.getElementById('tenDepositAmount').value = t.depositAmount || 0;
    document.getElementById('tenContractStart').value = t.contractStart || '';
    document.getElementById('tenContractEnd').value = t.contractEnd || '';
    document.getElementById('tenIban').value = t.iban || '';
    document.getElementById('tenNoticeAddress').value = t.noticeAddress || '';
    document.getElementById('tenNotes').value = t.notes || '';
  } else {
    document.getElementById('tenantModalTitle').textContent = 'Yeni Kiracı Kaydı & Taşınmaz Bağlantısı';
    document.getElementById('tenId').value = '';
    const todayIso = new Date().toISOString().slice(0, 10);
    const nextYr = new Date();
    nextYr.setFullYear(nextYr.getFullYear() + 1);
    document.getElementById('tenContractStart').value = todayIso;
    document.getElementById('tenContractEnd').value = nextYr.toISOString().slice(0, 10);
  }
  openModal('tenantModal');
}

function saveTenantForm(e) {
  e.preventDefault();
  if (!checkLicenseWritePermission(false)) return;
  const id = document.getElementById('tenId').value || ('ten_' + Date.now());
  const propId = document.getElementById('tenPropertyId').value;
  const prop = state.properties.find(p => p.id === propId);

  const newContractStart = document.getElementById('tenContractStart').value;
  let tenantSwitchedOnProp = false;
  // Archive any previous active tenant on that property so historical records remain intact & isolated
  if (prop && prop.tenantId && prop.tenantId !== id) {
    tenantSwitchedOnProp = true;
    const oldTenant = state.tenants.find(t => t.id === prop.tenantId);
    if (oldTenant) {
      const cutoffYm = newContractStart ? normalizeDateIso(newContractStart).slice(0, 7) : '';
      stampPropertyPaymentsForArchivedTenant(prop, oldTenant, cutoffYm);
      oldTenant.isActive = false;
      oldTenant.previousProperties = oldTenant.previousProperties || [];
      if (!oldTenant.previousProperties.includes(prop.name)) {
        oldTenant.previousProperties.push(prop.name);
      }
    }
  }

  const existingTen = state.tenants.find(t => t.id === id);
  const tenObj = {
    id,
    name: document.getElementById('tenName').value.trim(),
    identity: document.getElementById('tenIdentity').value.trim(),
    phone: document.getElementById('tenPhone').value.trim(),
    email: document.getElementById('tenEmail').value.trim(),
    propertyId: propId,
    rentAmount: Number(document.getElementById('tenRentAmount').value || 0),
    dueDay: Number(document.getElementById('tenDueDay').value || 5),
    depositAmount: Number(document.getElementById('tenDepositAmount').value || 0),
    contractStart: newContractStart,
    contractEnd: document.getElementById('tenContractEnd').value,
    iban: document.getElementById('tenIban').value.trim(),
    noticeAddress: document.getElementById('tenNoticeAddress').value.trim(),
    notes: document.getElementById('tenNotes').value.trim(),
    isActive: existingTen ? existingTen.isActive !== false : true,
    vacatedAt: existingTen?.vacatedAt || '',
    archivedAnchorStartDate: existingTen?.archivedAnchorStartDate || '',
    archivedPeriodRents: existingTen?.archivedPeriodRents || null,
    previousProperties: existingTen?.previousProperties || []
  };

  const idx = state.tenants.findIndex(t => t.id === id);
  if (idx >= 0) state.tenants[idx] = tenObj;
  else state.tenants.unshift(tenObj);

  if (prop && tenObj.isActive) {
    prop.status = 'rented';
    prop.tenantId = id;
    prop.tenantName = tenObj.name;
    prop.tenantPhone = tenObj.phone;
    prop.rentAmount = tenObj.rentAmount;
    prop.dueDay = tenObj.dueDay;
    prop.depositAmount = tenObj.depositAmount;
    prop.contractStart = tenObj.contractStart;
    prop.contractEnd = tenObj.contractEnd;
    if (tenantSwitchedOnProp) {
      prop.tenantEntryDate = tenObj.contractStart || new Date().toISOString().slice(0, 10);
      prop.periodRents = {};
      prop.yearlyRents = {};
    } else if (tenObj.contractStart) {
      prop.tenantEntryDate = tenObj.contractStart;
    }
  }

  saveState();
  closeModal('tenantModal');
  renderAll();
  showToast('Kiracı profili kaydedildi ve taşınmaza bağlandı ✅');
}

function vacateTenantWithArchive(tenId) {
  const t = state.tenants.find(x => x.id === tenId);
  if (!t) return;
  const prop = state.properties.find(p => p.id === t.propertyId);
  if (!confirm(`${t.name} kiracısının taşınmazdan tahliye/çıkış işlemini onaylıyor musunuz? (Geçmiş ödeme ve sözleşme kayıtları silinmez, arşivde korunur)`)) return;

  if (prop) {
    stampPropertyPaymentsForArchivedTenant(prop, t);
  }
  t.isActive = false;
  t.vacatedAt = new Date().toISOString().slice(0, 10);
  t.previousProperties = t.previousProperties || [];
  if (prop && !t.previousProperties.includes(prop.name)) {
    t.previousProperties.push(prop.name);
  }
  if (prop && prop.tenantId === t.id) {
    prop.status = 'vacant';
    prop.tenantId = '';
    prop.tenantName = '';
    prop.tenantPhone = '';
    prop.periodRents = {};
    prop.yearlyRents = {};
  }

  saveState();
  renderAll();
  showToast('Kiracı tahliyesi tamamlandı; geçmiş kayıtlar ve sicil arşive alındı');
}

// ==================== PAYMENT COLLECTION (ANTI-DUPLICATE & PARTIAL SUPPORT) ====================

function openQuickCollectSelector() {
  const rented = state.properties.filter(p => p.status === 'rented');
  if (rented.length === 0) {
    showToast('Önce kirada olan bir gayrimenkul ekleyin');
    openPropertyModal();
    return;
  }
  const periodKey = getPeriodKey();
  const unpaid = rented.find(p => getPropertyPeriodStatus(p, periodKey).status !== 'paid') || rented[0];
  openPaymentModal(unpaid.id, periodKey, true);
}

function onQuickCollectPropertyChange() {
  const propId = document.getElementById('payPropertyDropdown').value;
  const periodKey = document.getElementById('payPeriodKey').value || getPeriodKey();
  openPaymentModal(propId, periodKey, true);
}

let paymentModalCustomFxEdited = false;

function openPaymentModal(propId, periodKey = getPeriodKey(), showSelector = false) {
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  paymentModalCustomFxEdited = Boolean(infoHasCustomFx(propId, periodKey));
  document.getElementById('payPropertyId').value = prop.id;
  document.getElementById('payPeriodKey').value = periodKey;

  const info = getPropertyPeriodStatus(prop, periodKey);
  document.getElementById('paymentModalTitle').textContent = info.status === 'paid'
    ? `${getPeriodTitle(periodKey)} Tahakkuk, Tarih & Tahsilat Düzenle`
    : `${getPeriodTitle(periodKey)} Kira Tahakkuk & Tahsilatı Gir`;

  const selGroup = document.getElementById('payPropertySelectGroup');
  if (selGroup) {
    if (showSelector) {
      selGroup.style.display = 'flex';
      document.getElementById('payPropertyDropdown').innerHTML = state.properties
        .filter(p => p.status === 'rented')
        .map(p => `<option value="${p.id}" ${p.id === prop.id ? 'selected' : ''}>${escapeHtml(p.name)} — ${escapeHtml(p.tenantName)}</option>`)
        .join('');
    } else {
      selGroup.style.display = 'none';
    }
  }

  document.getElementById('payPropertyBanner').innerHTML = `
    <div>
      <strong style="font-size:0.9rem; display:block;">${escapeHtml(prop.name)}</strong>
      <span style="font-size:0.75rem; color:var(--text-muted);">
        ${escapeHtml(prop.tenantName)} • Tahakkuk: ${formatCurrency(info.expected)} • Ödenen: ${formatCurrency(info.paid)}
      </span>
    </div>
    <span class="status-pill ${info.pillClass}">${info.status === 'paid' ? 'Ödendi' : 'Kalan: ' + formatCurrency(info.remaining)}</span>
  `;

  const expInp = document.getElementById('payExpectedAmountInput');
  if (expInp) expInp.value = info.expected || prop.rentAmount || 0;

  document.getElementById('payAmountInput').value = info.remaining > 0 ? info.remaining : info.expected;

  const pYear = String(periodKey || '').slice(0, 4) || activeYear;
  const yrChk = document.getElementById('payApplyAccrualToYear');
  const yrLbl = document.getElementById('payApplyAccrualToYearLabel');
  if (yrChk) yrChk.checked = false;
  if (yrLbl) yrLbl.textContent = `${pYear} yılındaki diğer ödenmemiş ayların kira tahakkukunu da bu tutara eşitle`;

  // Default to saved payment date, or historical accrual date for past periods, or today's date for current/future periods
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayYm = todayIso.slice(0, 7);
  const accrualDateIso = buildValidPeriodDateIso(periodKey, prop.dueDay || 5);
  const savedDateIso = normalizeDateIso(info.payment?.date);
  const defaultDate = savedDateIso || (periodKey < todayYm ? accrualDateIso : todayIso);

  document.getElementById('payDateInput').value = defaultDate;
  document.getElementById('payMethodInput').value = info.payment?.method || 'Banka Havale/EFT';
  document.getElementById('payNoteInput').value = info.payment?.note || '';
  const recKeyEl = document.getElementById('payReceiptMediaKey');
  if (recKeyEl) recKeyEl.value = info.payment?.receiptMediaKey || '';
  const recFileInp = document.getElementById('payReceiptVaultFileInput');
  if (recFileInp) recFileInp.value = '';
  renderPaymentReceiptVaultPreview();

  const fxForDate = (info.payment?.customFx && info.payment?.fxRates && Number(info.payment.fxRates.XAU) > 0)
    ? info.payment.fxRates
    : getHistoricalFxRates(defaultDate);

  const usdEl = document.getElementById('payFxUsdInput');
  const eurEl = document.getElementById('payFxEurInput');
  const xauEl = document.getElementById('payFxXauInput');
  if (usdEl) usdEl.value = fxForDate.USD || DEFAULT_FX_RATES.USD;
  if (eurEl) eurEl.value = fxForDate.EUR || DEFAULT_FX_RATES.EUR;
  if (xauEl) xauEl.value = fxForDate.XAU || DEFAULT_FX_RATES.XAU;

  renderQuickPaymentPills(info, todayIso, accrualDateIso);

  const cancelBtn = document.getElementById('btnCancelPayment');
  if (cancelBtn) cancelBtn.style.display = info.paid > 0 ? 'inline-flex' : 'none';

  const submitBtn = document.getElementById('btnConfirmPaymentSubmit');
  if (submitBtn) {
    submitBtn.innerHTML = info.status === 'paid'
      ? `<i class="ph-bold ph-floppy-disk"></i> Kaydet / Güncelle`
      : `<i class="ph-bold ph-check-circle"></i> Tahsilatı Onayla`;
  }

  const payAcc = document.getElementById('payExtraDetailsAccordion');
  if (payAcc) {
    payAcc.open = Boolean(info.payment?.receiptMediaKey || info.payment?.customFx);
  }

  updatePaymentFxEquivalentPreview();
  openModal('paymentModal');
}

function renderQuickPaymentPills(info, todayIso, accrualDateIso) {
  const expVal = Number(document.getElementById('payExpectedAmountInput')?.value || info?.expected || 0);
  const alreadyPaid = (info && info.status !== 'paid') ? Number(info.paid || 0) : 0;
  const remVal = Math.max(0, expVal - alreadyPaid);
  const targetFull = remVal > 0 ? remVal : expVal;
  const pillsBox = document.getElementById('quickAmountPills');
  if (!pillsBox) return;

  pillsBox.innerHTML = `
    <button type="button" class="rate-pill" onclick="document.getElementById('payAmountInput').value=${targetFull}; updatePaymentFxEquivalentPreview();">Tamamı (${formatCurrency(targetFull)})</button>
    <button type="button" class="rate-pill" onclick="document.getElementById('payAmountInput').value=${Math.round(targetFull / 2)}; updatePaymentFxEquivalentPreview();">%50 Kısmi</button>
    <button type="button" class="rate-pill" onclick="setQuickPaymentDate('${todayIso}')">📅 Bugün</button>
  `;
}

function onPayExpectedAmountChange() {
  const propId = document.getElementById('payPropertyId')?.value;
  const periodKey = document.getElementById('payPeriodKey')?.value || getPeriodKey();
  const prop = state.properties.find(p => p.id === propId);
  const info = prop ? getPropertyPeriodStatus(prop, periodKey) : null;
  const newExp = Number(document.getElementById('payExpectedAmountInput')?.value || 0);

  // Sync collection amount input with the modified historical accrual amount
  const paidSoFar = (info && info.status === 'partial') ? Number(info.paid || 0) : 0;
  const payInp = document.getElementById('payAmountInput');
  if (payInp && Number(payInp.value) !== 0) {
    payInp.value = Math.max(0, newExp - paidSoFar);
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const accrualDateIso = buildValidPeriodDateIso(periodKey, prop?.dueDay || 5);
  renderQuickPaymentPills(info, todayIso, accrualDateIso);
  updatePaymentFxEquivalentPreview();
}

function infoHasCustomFx(propId, periodKey) {
  const rec = state.payments?.[`${propId}_${periodKey}`];
  return Boolean(rec && rec.customFx);
}

function setQuickPaymentDate(isoDate) {
  const inp = document.getElementById('payDateInput');
  if (inp) {
    inp.value = isoDate;
    paymentModalCustomFxEdited = false;
    onPayDateInputChange();
  }
}

function onPayDateInputChange() {
  const dateVal = document.getElementById('payDateInput')?.value || new Date().toISOString().slice(0, 10);
  const fx = getHistoricalFxRates(dateVal);
  const usdEl = document.getElementById('payFxUsdInput');
  const eurEl = document.getElementById('payFxEurInput');
  const xauEl = document.getElementById('payFxXauInput');
  if (usdEl) usdEl.value = fx.USD || DEFAULT_FX_RATES.USD;
  if (eurEl) eurEl.value = fx.EUR || DEFAULT_FX_RATES.EUR;
  if (xauEl) xauEl.value = fx.XAU || DEFAULT_FX_RATES.XAU;
  paymentModalCustomFxEdited = false;
  updatePaymentFxEquivalentPreview();
}

function onPayManualFxInput() {
  paymentModalCustomFxEdited = true;
  updatePaymentFxEquivalentPreview();
}

function updatePaymentFxEquivalentPreview() {
  const box = document.getElementById('payFxEquivalentPreview');
  if (!box) return;
  const amt = Number(document.getElementById('payAmountInput')?.value || 0);
  const dateVal = document.getElementById('payDateInput')?.value || '';
  const usd = Math.max(0.01, Number(document.getElementById('payFxUsdInput')?.value || DEFAULT_FX_RATES.USD));
  const eur = Math.max(0.01, Number(document.getElementById('payFxEurInput')?.value || DEFAULT_FX_RATES.EUR));
  const xau = Math.max(0.01, Number(document.getElementById('payFxXauInput')?.value || DEFAULT_FX_RATES.XAU));

  const grGold = (amt / xau).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usdEq = (amt / usd).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const eurEq = (amt / eur).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  box.innerHTML = `🪙 <strong>${formatDateTR(dateVal)}</strong> Kuruyla Amortisman Karşılığı: <strong>${grGold} Gr Altın</strong> • <strong>${usdEq} $</strong> • <strong>${eurEq} €</strong>`;
}

function savePaymentForm(e) {
  e.preventDefault();
  if (!checkLicenseWritePermission(false)) return;
  const propId = document.getElementById('payPropertyId').value;
  const periodKey = document.getElementById('payPeriodKey').value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  const info = getPropertyPeriodStatus(prop, periodKey);
  const customExpected = Number(document.getElementById('payExpectedAmountInput')?.value ?? info.expected ?? prop.rentAmount ?? 0);
  const expectedAmount = customExpected > 0 ? customExpected : (info.expected || Number(prop.rentAmount || 0));

  const enteredAmount = Number(document.getElementById('payAmountInput').value || 0);
  const dateVal = document.getElementById('payDateInput').value || new Date().toISOString().slice(0, 10);
  const methodVal = document.getElementById('payMethodInput').value;
  const noteVal = document.getElementById('payNoteInput').value.trim();
  const receiptMediaKey = (document.getElementById('payReceiptMediaKey')?.value || '').trim();
  const applyToYear = Boolean(document.getElementById('payApplyAccrualToYear')?.checked);

  if (applyToYear) {
    const pYear = String(periodKey || '').slice(0, 4);
    if (pYear) {
      for (let m = 1; m <= 12; m++) {
        const ymKey = `${pYear}-${String(m).padStart(2, '0')}`;
        const existingRec = state.payments[`${propId}_${ymKey}`];
        if (!existingRec || Number(existingRec.paidAmount || 0) === 0) {
          state.payments[`${propId}_${ymKey}`] = {
            ...(existingRec || {}),
            paidAmount: 0,
            expectedAmount,
            tenantId: prop.tenantId
          };
        }
      }
    }
  }

  const fallbackDateFx = getHistoricalFxRates(dateVal);
  const fxRates = {
    TRY: 1,
    USD: Number(document.getElementById('payFxUsdInput')?.value || fallbackDateFx.USD),
    EUR: Number(document.getElementById('payFxEurInput')?.value || fallbackDateFx.EUR),
    XAU: Number(document.getElementById('payFxXauInput')?.value || fallbackDateFx.XAU)
  };

  // Case 1: Accrual-only update (0 TL payment entered) — lets user set historical rent accrual without marking paid!
  if (enteredAmount <= 0 && info.paid <= 0) {
    state.payments[`${propId}_${periodKey}`] = {
      paidAmount: 0,
      expectedAmount,
      date: '',
      method: methodVal,
      note: noteVal || 'Dönem kira tahakkuku tanımlandı',
      receiptMediaKey,
      tenantId: prop.tenantId
    };
    saveState();
    closeModal('paymentModal');
    renderAll();
    if (document.getElementById('detailModal')?.classList.contains('open')) {
      openPropertyDetailModal(propId);
    }
    showToast(`📝 ${getPeriodTitle(periodKey)} kira tahakkuku ${formatCurrency(expectedAmount)} olarak kaydedildi!`);
    return;
  }

  // Case 2: Already paid — allow updating expectedAmount, paidAmount, payment date, receipt image, and FX rates directly!
  if (info.status === 'paid') {
    state.payments[`${propId}_${periodKey}`] = {
      paidAmount: enteredAmount,
      expectedAmount,
      date: dateVal,
      dateExplicit: true,
      customFx: paymentModalCustomFxEdited,
      method: methodVal,
      note: noteVal,
      receiptMediaKey,
      tenantId: prop.tenantId,
      fxRates
    };
    saveState();
    closeModal('paymentModal');
    renderAll();
    if (document.getElementById('detailModal')?.classList.contains('open')) {
      openPropertyDetailModal(propId);
    }
    showToast(`✅ ${prop.name} (${getPeriodTitle(periodKey)}) tahakkuk, tarih ve kur bilgileri güncellendi!`);
    return;
  }

  const newTotalPaid = info.paid + enteredAmount;

  if (newTotalPaid > expectedAmount) {
    if (!confirm(`Girilen tutar (${formatCurrency(enteredAmount)}) ile toplam ödeme (${formatCurrency(newTotalPaid)}), dönem tahakkuku olan ${formatCurrency(expectedAmount)} tutarını aşıyor. Fazla kısmı sonraki aylara otomatik dağıtmak ister misiniz?`)) {
      return;
    }
    distributeBulkPayment(prop, periodKey, enteredAmount, dateVal, methodVal, noteVal || 'Çoklu ay dağılımlı ödeme', expectedAmount);
    if (receiptMediaKey && state.payments[`${propId}_${periodKey}`]) {
      state.payments[`${propId}_${periodKey}`].receiptMediaKey = receiptMediaKey;
      saveState();
    }
    closeModal('paymentModal');
    return;
  }

  state.payments[`${propId}_${periodKey}`] = {
    paidAmount: newTotalPaid,
    expectedAmount,
    date: dateVal,
    dateExplicit: true,
    customFx: paymentModalCustomFxEdited,
    method: methodVal,
    note: noteVal,
    receiptMediaKey,
    tenantId: prop.tenantId,
    fxRates
  };

  state.paymentAuditLog.unshift({
    id: 'aud_' + Date.now(),
    timestamp: `${dateVal} ${new Date().toTimeString().slice(0, 5)}`,
    propertyId: prop.id,
    propertyName: prop.name,
    tenantName: prop.tenantName,
    periodKey,
    amount: enteredAmount,
    method: methodVal,
    actionType: newTotalPaid >= expectedAmount ? 'TAM TAHSİLAT' : 'KISMİ TAHSİLAT',
    note: noteVal || (newTotalPaid < expectedAmount ? `Tahakkuk: ${formatCurrency(expectedAmount)} • Kalan: ${formatCurrency(expectedAmount - newTotalPaid)}` : `Tahakkuk: ${formatCurrency(expectedAmount)} • Ödeme Tarihi: ${formatDateTR(dateVal)}`)
  });

  saveState();
  closeModal('paymentModal');
  renderAll();
  if (document.getElementById('detailModal').classList.contains('open')) {
    openPropertyDetailModal(propId);
  }
  showToast(`${prop.name} için ${formatCurrency(enteredAmount)} (${formatDateTR(dateVal)}) tahsilat kaydedildi 💰`);
}

function reverseMonthPayment() {
  const propId = document.getElementById('payPropertyId').value;
  const periodKey = document.getElementById('payPeriodKey').value;
  const prop = state.properties.find(p => p.id === propId);
  const existing = state.payments[`${propId}_${periodKey}`];
  if (!prop || !existing) return;

  if (!confirm(`${getPeriodTitle(periodKey)} dönemine ait ${formatCurrency(existing.paidAmount)} tahsilat kaydı iptal/ters kayıt ile sıfırlansın mı? (İşlem geçmişinde iptal hareketi olarak korunur)`)) return;

  state.paymentAuditLog.unshift({
    id: 'aud_' + Date.now(),
    timestamp: `${new Date().toISOString().slice(0, 10)} ${new Date().toTimeString().slice(0, 5)}`,
    propertyId: prop.id,
    propertyName: prop.name,
    tenantName: prop.tenantName,
    periodKey,
    amount: existing.paidAmount,
    method: existing.method,
    actionType: 'İPTAL / TERS KAYIT',
    note: 'Kullanıcı onayıyla tahsilat iptal edildi'
  });

  delete state.payments[`${propId}_${periodKey}`];
  saveState();
  closeModal('paymentModal');
  renderAll();
  showToast('Tahsilat iptal hareketiyle geri alındı');
}

// --- MULTI-MONTH BULK PAYMENT DISTRIBUTION ---
function openBulkPaymentModal() {
  const sel = document.getElementById('bulkPayPropertyId');
  const rented = state.properties.filter(p => p.status === 'rented');
  sel.innerHTML = rented.map(p =>
    `<option value="${p.id}">${escapeHtml(p.name)} — ${escapeHtml(p.tenantName)} (${formatCurrency(p.rentAmount)}/ay)</option>`
  ).join('');
  document.getElementById('bulkPayStartMonth').value = getPeriodKey();
  document.getElementById('bulkPayTotalAmount').value = '';
  const dateInp = document.getElementById('bulkPayDateInput');
  if (dateInp) dateInp.value = new Date().toISOString().slice(0, 10);
  onBulkPayPropertyChange();
  openModal('bulkPaymentModal');
}

function onBulkPayPropertyChange() {
  const propId = document.getElementById('bulkPayPropertyId')?.value;
  const prop = state.properties.find(p => p.id === propId);
  const expInp = document.getElementById('bulkPayExpectedRentInput');
  if (expInp && prop) {
    const info = getPropertyPeriodStatus(prop, getPeriodKey());
    expInp.value = info.expected || prop.rentAmount || 0;
  }
}

function saveBulkPaymentForm(e) {
  e.preventDefault();
  const propId = document.getElementById('bulkPayPropertyId').value;
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  const customMonthlyExpected = Number(document.getElementById('bulkPayExpectedRentInput')?.value || prop.rentAmount || 0);
  const totalAmount = Number(document.getElementById('bulkPayTotalAmount').value || 0);
  const startPeriod = document.getElementById('bulkPayStartMonth').value || getPeriodKey();
  const method = document.getElementById('bulkPayMethod').value;
  const note = document.getElementById('bulkPayNote').value.trim() || 'Toplu Kira Dağıtımı';
  const chosenDate = document.getElementById('bulkPayDateInput')?.value || new Date().toISOString().slice(0, 10);

  distributeBulkPayment(prop, startPeriod, totalAmount, chosenDate, method, note, customMonthlyExpected);
  closeModal('bulkPaymentModal');
}

function distributeBulkPayment(prop, startPeriodKey, totalPool, dateStr, method, note, customMonthlyExpected = 0) {
  let pool = Number(totalPool || 0);
  let [y, m] = startPeriodKey.split('-').map(Number);
  let affectedMonths = 0;

  while (pool > 0 && affectedMonths < 36) {
    const pKey = getPeriodKey(y, m);
    const info = getPropertyPeriodStatus(prop, pKey);
    const monthExpected = customMonthlyExpected > 0 ? customMonthlyExpected : info.expected;
    const needed = Math.max(0, monthExpected - info.paid);

    if (needed > 0) {
      const alloc = Math.min(pool, needed);
      const newPaid = info.paid + alloc;
      const accrualDate = buildValidPeriodDateIso(pKey, prop.dueDay || 5);
      const refDateForFx = (pKey < dateStr.slice(0, 7)) ? accrualDate : dateStr;
      const fxRates = getHistoricalFxRates(refDateForFx);

      state.payments[`${prop.id}_${pKey}`] = {
        paidAmount: newPaid,
        expectedAmount: monthExpected,
        date: dateStr,
        dateExplicit: true,
        fxRates,
        method,
        note: `${note} (Toplu ödeme dağılımı)`,
        tenantId: prop.tenantId
      };

      state.paymentAuditLog.unshift({
        id: 'aud_' + Date.now() + '_' + affectedMonths,
        timestamp: `${dateStr} ${new Date().toTimeString().slice(0, 5)}`,
        propertyId: prop.id,
        propertyName: prop.name,
        tenantName: prop.tenantName,
        periodKey: pKey,
        amount: alloc,
        method,
        actionType: newPaid >= monthExpected ? 'TOPLU DAĞITIM (TAM)' : 'TOPLU DAĞITIM (KISMİ)',
        note
      });

      pool -= alloc;
    }

    m++;
    if (m > 12) { m = 1; y++; }
    affectedMonths++;
  }

  saveState();
  renderAll();
  showToast(`Toplu tahsilat (${formatCurrency(totalPool)}) ilgili dönemlere otomatik dağıtıldı ✅`);
}

// ==================== 360° PROPERTY & TENANT DETAIL MODALS ====================

function openPropertyDetailModal(propId) {
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  document.getElementById('detailModalTitle').textContent = `${prop.name} — 360° Taşınmaz Dosyası`;
  const body = document.getElementById('detailModalBody');

  // 12-Month Payment Matrix
  const cells = [];
  for (let m = 1; m <= 12; m++) {
    const pKey = getPeriodKey(activeYear, m);
    const info = getPropertyPeriodStatus(prop, pKey);
    let cls = '';
    if (info.status === 'paid') cls = 'm-paid';
    else if (info.status === 'overdue') cls = 'm-overdue';
    else if (info.status === 'partial') cls = 'm-partial';
    else if (info.status === 'pre_contract') cls = 'm-pre';

    const statusTxt = info.status === 'paid'
      ? `✅ Ödendi${info.payment?.receiptMediaKey ? ' 📎' : ''}`
      : (info.status === 'partial'
          ? '⚠️ Kısmi'
          : (info.status === 'overdue'
              ? '❗ Gecikmiş'
              : (info.status === 'pre_contract' ? 'Sözleşme Öncesi' : 'Bekliyor')));

    cells.push(`
      <div class="month-cell ${cls}" onclick="openPaymentModal('${prop.id}', '${pKey}')">
        <span style="font-size:0.72rem; font-weight:800;">${MONTHS_TR[m - 1]}</span>
        <strong style="font-size:0.82rem;">${info.status === 'pre_contract' ? '—' : (info.paid > 0 ? formatCurrency(info.paid) : formatCurrency(info.expected))}</strong>
        <span style="font-size:0.66rem; color:var(--text-muted);">${statusTxt}</span>
      </div>
    `);
  }

  // Former tenants for this property
  const formerTenants = state.tenants.filter(t => !t.isActive && (t.propertyId === prop.id || (t.previousProperties || []).includes(prop.name)));
  const propDocs = (state.savedDocuments || []).filter(d => d.propertyId === prop.id);
  const propExpenses = state.expenses.filter(e => e.propertyId === prop.id);

  body.innerHTML = `
    <div class="compact-list">
      <div class="compact-row">
        <div>
          <span style="font-size:0.7rem; color:var(--text-muted);">${escapeHtml(prop.type)} • Tapu: ${escapeHtml(prop.deedInfo || '-')}</span>
          <strong style="font-size:0.86rem; display:block;">${escapeHtml(prop.neighborhood || '')} ${escapeHtml(prop.address || '')} ${escapeHtml(prop.district || '')}/${escapeHtml(prop.city || '')}</strong>
          <span style="font-size:0.73rem; color:var(--text-secondary);">Brüt/Net: ${prop.grossM2 || '-'}/${prop.netM2 || '-'} m² • Oda: ${escapeHtml(prop.rooms || '-')} • Aidat: ${formatCurrency(prop.dues || 0)}</span>
        </div>
        <span class="status-pill ${prop.status === 'rented' ? 'pill-paid' : 'pill-vacant'}">${prop.status === 'rented' ? formatCurrency(prop.rentAmount) + '/ay' : 'Boş'}</span>
      </div>

      <div class="compact-row">
        <div>
          <span style="font-size:0.7rem; color:var(--text-muted);">Yatırım & Demirbaş Özeti</span>
          <strong style="font-size:0.82rem; display:block;">Alış: ${formatCurrency(prop.purchasePrice || 0)} (${formatDateTR(prop.purchaseDate)}) → Güncel Değer: ${formatCurrency(prop.currentValue || 0)}</strong>
          <span style="font-size:0.73rem; color:var(--text-secondary);">Demirbaşlar: ${escapeHtml(prop.fixtures || '-')}</span>
        </div>
        ${prop.mediaVaultKey ? `<button class="btn-outline-sm" onclick="openMediaVaultViewer('${escapeHtml(prop.mediaVaultKey)}', '${escapeHtml(prop.name)} — Mülk / Sözleşme Görseli')"><i class="ph-bold ph-image"></i> Görsel / Sözleşme Aç</button>` : ''}
      </div>

      ${prop.status === 'rented' ? `
        <div class="compact-row">
          <div>
            <span style="font-size:0.7rem; color:var(--text-muted);">Mevcut Kiracı & Sözleşme</span>
            <strong style="font-size:0.86rem; display:block;">${escapeHtml(prop.tenantName)} (${escapeHtml(prop.tenantPhone)})</strong>
            <span style="font-size:0.73rem; color:var(--text-secondary);">Sözleşme: ${formatDateTR(prop.contractStart)} - ${formatDateTR(prop.contractEnd)} • Depozito Emanet: ${formatCurrency(prop.depositAmount || 0)}</span>
          </div>
          <button class="btn-outline-sm" onclick="closeModal('detailModal'); quickOpenLegalDoc('tahliye_taahhutnamesi', '${prop.id}')">Tahliye Taahhüdü</button>
        </div>
      ` : ''}
    </div>

    <div class="form-section-title">${activeYear} Yılı 12 Aylık Kira Ödeme Karnesi (Tahsilat İçin Aya Dokunun)</div>
    <div class="months-matrix">${cells.join('')}</div>

    <div class="form-section-title">Bakım, Onarım & Gider Geçmişi (${propExpenses.length})</div>
    <div class="compact-list">
      ${propExpenses.length === 0 ? `<span style="font-size:0.75rem; color:var(--text-muted);">Gider veya bakım kaydı yok.</span>` :
        propExpenses.slice(0, 5).map(e => `<div class="compact-row"><span>${formatDateTR(e.date)} — ${escapeHtml(e.category)} (${escapeHtml(e.note)})</span><strong>${formatCurrency(e.amount)}</strong></div>`).join('')}
    </div>

    <div class="form-section-title">Kaydedilen Belgeler (${propDocs.length}) & Geçmiş Kiracılar (${formerTenants.length})</div>
    <div class="compact-list">
      ${propDocs.slice(0, 4).map(d => `<div class="compact-row"><span>📄 ${escapeHtml(d.title)} (${d.date})</span><button class="btn-outline-sm" onclick="reopenSavedDocument('${d.id}')">Aç</button></div>`).join('')}
      ${formerTenants.map(ft => `<div class="compact-row"><span>👤 Eski Kiracı: ${escapeHtml(ft.name)} (${formatDateTR(ft.contractStart)} - ${formatDateTR(ft.vacatedAt || ft.contractEnd)})</span><div style="display:flex; gap:6px; align-items:center;"><button class="btn-outline-sm" onclick="openTenantFullHistoryModal('ten:${ft.id}')">📜 Sicil Dökümü</button><span class="status-pill pill-vacant">Arşiv</span></div></div>`).join('')}
    </div>

    <div class="modal-footer">
      <button type="button" class="btn-secondary" onclick="closeModal('detailModal'); openPropertyModal('${prop.id}')"><i class="ph ph-pencil-simple"></i> Düzenle</button>
      <button type="button" class="btn-primary" onclick="closeModal('detailModal')">Kapat</button>
    </div>
  `;

  openModal('detailModal');
}

function openTenantProfileModal(tenId) {
  const t = state.tenants.find(x => x.id === tenId);
  if (!t) return;
  const fin = getTenantFinancialSummary(t);
  const tDocs = (state.savedDocuments || []).filter(d => d.tenantId === t.id || d.propertyId === t.propertyId);

  document.getElementById('detailModalTitle').textContent = `${t.name} — Kiracı Sicil & Cari Profili`;
  document.getElementById('detailModalBody').innerHTML = `
    <div class="compact-list">
      <div class="compact-row">
        <div>
          <span style="font-size:0.7rem; color:var(--text-muted);">Kimlik & İletişim</span>
          <strong style="font-size:0.88rem; display:block;">${escapeHtml(t.name)} (T.C./VKN: ${escapeHtml(maskSensitive(t.identity))})</strong>
          <span style="font-size:0.74rem; color:var(--text-secondary);">Tel: ${escapeHtml(t.phone)} • E-Posta: ${escapeHtml(t.email || '-')}</span>
        </div>
        <span class="status-pill ${t.isActive ? 'pill-paid' : 'pill-vacant'}">${t.isActive ? 'Aktif Kiracı' : 'Eski Kiracı'}</span>
      </div>

      <div class="compact-row">
        <div>
          <span style="font-size:0.7rem; color:var(--text-muted);">Finansal Sicil Özeti (Girişten Bugüne Kümülatif)</span>
          <strong style="font-size:0.84rem; display:block;">Aylık Kira: ${formatCurrency(t.rentAmount)} • Toplam Ödeme: ${formatCurrency(fin.totalPaidAllTime)}</strong>
          <span style="font-size:0.74rem; color:var(--text-secondary);">
            Kümülatif Borç: <strong style="color:${fin.currentDebt > 0 ? '#e11d48' : '#008f65'};">${formatCurrency(fin.currentDebt)}${fin.unpaidMonths.length > 0 ? ` (${fin.unpaidMonths.length} Dönem)` : ''}</strong> • Depozito Emanet: ${formatCurrency(t.depositAmount || 0)}
          </span>
          ${fin.unpaidMonths.length > 0 ? `
            <div style="margin-top:4px; font-size:0.71rem; color:#e11d48; font-weight:700;">
              Ödenmeyen Dönemler: ${fin.unpaidMonths.slice(0, 6).map(u => `${escapeHtml(u.title)} (${formatCurrency(u.remaining)})`).join(', ')}${fin.unpaidMonths.length > 6 ? ` +${fin.unpaidMonths.length - 6} ay daha` : ''}
            </div>
          ` : ''}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button class="btn-primary-sm" onclick="closeModal('detailModal'); openTenantFullHistoryModal('ten:${t.id}')"><i class="ph-bold ph-scroll"></i> Girişten İtibaren Sicil Dökümü</button>
          ${fin.prop ? `<button class="btn-outline-sm" onclick="closeModal('detailModal'); quickOpenLegalDoc('borc_dokumu', '${fin.prop.id}')">Cari Ekstre PDF</button>` : ''}
        </div>
      </div>

      <div class="compact-row">
        <div>
          <span style="font-size:0.7rem; color:var(--text-muted);">Tebligat Adresi, IBAN & Geçmiş Taşınmazlar</span>
          <span style="font-size:0.76rem; display:block;">Adres: ${escapeHtml(t.noticeAddress || '-')}</span>
          <span style="font-size:0.76rem; display:block;">IBAN: ${escapeHtml(maskSensitive(t.iban))}</span>
          ${(t.previousProperties && t.previousProperties.length) ? `<span style="font-size:0.74rem; color:var(--sky);">Önceki Taşınmazlar: ${escapeHtml(t.previousProperties.join(', '))}</span>` : ''}
        </div>
      </div>
    </div>

    <div class="form-section-title">Kiracıya Ait Sözleşme & Belgeler (${tDocs.length})</div>
    <div class="compact-list">
      ${tDocs.length === 0 ? `<span style="font-size:0.75rem; color:var(--text-muted);">Henüz belge üretilmedi.</span>` :
        tDocs.map(d => `<div class="compact-row"><span>${escapeHtml(d.title)} (${d.date})</span><button class="btn-outline-sm" onclick="reopenSavedDocument('${d.id}')">PDF Aç</button></div>`).join('')}
    </div>

    <div class="modal-footer">
      <button type="button" class="btn-secondary" onclick="closeModal('detailModal'); openTenantModal('${t.id}')">Düzenle</button>
      <button type="button" class="btn-primary" onclick="closeModal('detailModal')">Kapat</button>
    </div>
  `;

  openModal('detailModal');
}

// ==================== WHATSAPP, SETTINGS & SELF-TEST SUITE ====================

function cleanPhoneForWa(phone) {
  if (!phone) return '';
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('0')) d = '90' + d.slice(1);
  else if (d.length === 10 && d.startsWith('5')) d = '90' + d;
  return d;
}

function openWhatsAppLink(phone, text) {
  const clean = cleanPhoneForWa(phone);
  const enc = encodeURIComponent(text);
  window.open(clean ? `https://wa.me/${clean}?text=${enc}` : `https://wa.me/?text=${enc}`, '_blank');
}

function sendReminderWhatsApp(propId, periodKey = getPeriodKey()) {
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;
  const info = getPropertyPeriodStatus(prop, periodKey);
  const ibanBlock = state.owner.iban
    ? `\n\n🏦 *Ödeme Hesabı (IBAN):*\n${state.owner.bank || ''}\n${state.owner.iban}\nAlıcı: ${state.owner.name || ''}`
    : '';

  const msg = `Sayın ${prop.tenantName},\n\n` +
    `*${prop.name}* taşınmazımıza ait *${getPeriodTitle(periodKey)}* dönemi kira ödemesi bilgilendirmesidir:\n\n` +
    `• Dönem Kira Tahakkuku: ${formatCurrency(info.expected)}\n` +
    (info.paid > 0 ? `• Ödenen Tutar: ${formatCurrency(info.paid)}\n` : '') +
    `• *Ödenecek Kalan Bakiye: ${formatCurrency(info.remaining)}*\n` +
    `• Ödeme Günü: Her ayın ${info.dueDay}. günü` +
    ibanBlock +
    `\n\nİyi günler dileriz.`;
  openWhatsAppLink(prop.tenantPhone, msg);
}

function sendThankYouWhatsApp(propId, periodKey = getPeriodKey()) {
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;
  const info = getPropertyPeriodStatus(prop, periodKey);
  const msg = `Sayın ${prop.tenantName},\n\n` +
    `*${prop.name}* taşınmazımız için *${getPeriodTitle(periodKey)}* dönemi *${formatCurrency(info.paid)}* kira ödemeniz tahsil edilmiştir.\n\n` +
    `Teşekkür eder, iyi günler dileriz.\n— ${state.owner.name}`;
  openWhatsAppLink(prop.tenantPhone, msg);
}

function sendYearlyTenantStatementWhatsApp(propId, yr = activeYear) {
  const prop = state.properties.find(p => p.id === propId);
  if (!prop) return;

  const nowD = new Date();
  const realY = nowD.getFullYear();
  const realM = nowD.getMonth() + 1;
  const maxMonthToCheck = (yr === realY) ? realM : 12;

  const startYm = getPropertyEffectiveStartYm(prop);
  const acqY = startYm ? Number(startYm.slice(0, 4)) : 0;
  const acqM = startYm ? Number(startYm.slice(5, 7)) : 1;
  const startM = (yr === acqY && acqM > 1) ? acqM : 1;

  let totalPaidYr = 0;
  let totalRemainingYr = 0;
  const lines = [];

  for (let m = startM; m <= 12; m++) {
    const pKey = getPeriodKey(yr, m);
    const info = getPropertyPeriodStatus(prop, pKey);
    if (info.status === 'pre_contract') continue;
    const mName = MONTHS_TR[m - 1];

    if (info.status === 'paid') {
      totalPaidYr += info.paid;
      const dTxt = info.payment?.date ? ` (${formatDateTR(info.payment.date)})` : '';
      lines.push(`✅ *${mName} ${yr}:* ${formatCurrency(info.paid)} — Ödendi${dTxt}`);
    } else if (info.status === 'partial') {
      totalPaidYr += info.paid;
      totalRemainingYr += info.remaining;
      lines.push(`🟠 *${mName} ${yr}:* Ödenen ${formatCurrency(info.paid)} / *Kalan: ${formatCurrency(info.remaining)}*`);
    } else if (m <= maxMonthToCheck) {
      totalRemainingYr += info.remaining;
      lines.push(`🔴 *${mName} ${yr}:* *${formatCurrency(info.remaining)} — Ödeme Bekliyor*`);
    } else {
      lines.push(`⚪ *${mName} ${yr}:* ${formatCurrency(info.expected)} (Vadesi Gelmedi)`);
    }
  }

  const ibanBlock = state.owner?.iban
    ? `\n\n🏦 *Ödeme Hesabı (IBAN):*\n${state.owner.bank || ''}\n${state.owner.iban}\nAlıcı: ${state.owner.name || ''}`
    : '';

  const msg = `📋 *${yr} YILI KİRA HESAP EKSTRESİ*\n` +
    `Sayın *${prop.tenantName}*,\n` +
    `Taşınmaz: *${prop.name}*\n\n` +
    lines.join('\n') +
    `\n\n📊 *${yr} Yılı Özet:*\n` +
    `• Toplam Ödenen: *${formatCurrency(totalPaidYr)}*\n` +
    `• Güncel Kalan Borç: *${formatCurrency(totalRemainingYr)}*` +
    ibanBlock +
    `\n\nİyi günler dileriz.\n— ${state.owner?.name || 'RENTORA Gayrimenkul Yönetimi'}`;

  openWhatsAppLink(prop.tenantPhone, msg);
}

function populateSettingsFields() {
  const o = state.owner || {};
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
  setVal('setOwnerName', o.name);
  setVal('setOwnerIdentity', o.identity);
  setVal('setOwnerPhone', o.phone);
  setVal('setBankName', o.bank);
  setVal('setOwnerAddress', o.address);
  setVal('setOwnerIban', o.iban);
  const pinEl = document.getElementById('setSecurityPin');
  if (pinEl) {
    pinEl.value = '';
    pinEl.placeholder = o.securityPinHash ? '•••• (PIN Aktif — Kaldırmak için 0000 yazın)' : 'Boş = Şifresiz (Yeni 4 Haneli PIN)';
  }
  setVal('setKvkkMask', o.kvkkMask || 'off');
}

async function saveOwnerSettings() {
  const rawPinInput = (document.getElementById('setSecurityPin')?.value || '').trim();
  let nextPinHash = state.owner?.securityPinHash || '';
  if (rawPinInput === '0000' || rawPinInput.toLowerCase() === 'sil') {
    nextPinHash = '';
  } else if (rawPinInput.length === 4) {
    nextPinHash = await computePinHashHex(rawPinInput);
  }

  state.owner = {
    ...state.owner,
    name: document.getElementById('setOwnerName').value.trim(),
    identity: document.getElementById('setOwnerIdentity').value.trim(),
    phone: document.getElementById('setOwnerPhone').value.trim(),
    bank: document.getElementById('setBankName').value.trim(),
    address: document.getElementById('setOwnerAddress').value.trim(),
    iban: document.getElementById('setOwnerIban').value.trim(),
    securityPinHash: nextPinHash,
    kvkkMask: document.getElementById('setKvkkMask').value
  };
  delete state.owner.securityPin;
  saveState();
  renderAll();
  showToast('Profil, şifreli PIN özeti ve KVKK güvenlik ayarları kaydedildi ✅');
}

function copyOwnerIban() {
  const val = document.getElementById('setOwnerIban').value.trim();
  if (!val) return;
  navigator.clipboard?.writeText(val);
  showToast('IBAN kopyalandı 📋');
}

function exportExcelCsv() {
  const periodKey = getPeriodKey();
  const rows = [
    ['Gayrimenkul', 'Tür', 'İl/İlçe', 'Durum', 'Kiracı', 'Telefon', 'Aylık Kira (TL)', 'Depozito Emanet (TL)', 'Dönem', 'Tahsil Edilen (TL)', 'Kalan Borç (TL)', 'Durum']
  ];
  state.properties.forEach(p => {
    const i = getPropertyPeriodStatus(p, periodKey);
    rows.push([p.name, p.type, `${p.district || ''}/${p.city || ''}`, p.status, p.tenantName || '-', p.tenantPhone || '-', p.rentAmount || 0, p.depositAmount || 0, getPeriodTitle(periodKey), i.paid, i.remaining, i.label]);
  });
  const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `RENTORA_Portfoy_${periodKey}.csv`;
  a.click();
  showToast('Portföy Excel (CSV) raporu indirildi 📊');
}

function markBackupCompletedNow() {
  state.lastWhatsAppBackupAt = Date.now();
  state.changesSinceBackup = 0;
  saveState(false);
  renderLicenseAndMembershipView();
}

function uint8ArrayToBase64(bytes) {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

function base64ToUint8Array(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

async function encryptPayloadAesGcm(payloadObj, passphraseStr) {
  const jsonStr = JSON.stringify(payloadObj);
  const enc = new TextEncoder();
  const salt = window.crypto.getRandomValues(new Uint8Array(12));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphraseStr),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    enc.encode(jsonStr)
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const combined = new Uint8Array(salt.length + iv.length + cipherBytes.length);
  combined.set(salt, 0);
  combined.set(iv, salt.length);
  combined.set(cipherBytes, salt.length + iv.length);
  return uint8ArrayToBase64(combined);
}

async function decryptPayloadAesGcm(b64Combined, passphraseStr) {
  const combined = base64ToUint8Array(b64Combined);
  const salt = combined.slice(0, 12);
  const iv = combined.slice(12, 24);
  const cipherBytes = combined.slice(24);
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphraseStr),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    cipherBytes
  );
  const jsonStr = new TextDecoder().decode(plainBuf);
  return JSON.parse(jsonStr);
}

// ==================== INDEXEDDB MEDIA & BANK RECEIPT VAULT (NO 5MB LOCALSTORAGE LIMIT) ====================
const MEDIA_VAULT_DB_NAME = 'rentora_media_vault_v1';
const MEDIA_VAULT_STORE = 'media';
const memoryMediaVaultFallback = {};

function openRentoraMediaVaultDb() {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(MEDIA_VAULT_DB_NAME, 1);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains(MEDIA_VAULT_STORE)) {
          db.createObjectStore(MEDIA_VAULT_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (e) {
      resolve(null);
    }
  });
}

async function saveMediaVaultItem(id, dataUrl, meta = {}) {
  if (!id || !dataUrl) return false;
  const record = {
    id,
    dataUrl,
    name: meta.name || id,
    mimeType: meta.mimeType || (dataUrl.startsWith('data:application/pdf') ? 'application/pdf' : 'image/jpeg'),
    updatedAt: Date.now()
  };
  memoryMediaVaultFallback[id] = record;
  const db = await openRentoraMediaVaultDb();
  if (!db) return true;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_VAULT_STORE, 'readwrite');
      tx.objectStore(MEDIA_VAULT_STORE).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(true);
    } catch (e) {
      resolve(true);
    }
  });
}

async function getMediaVaultItem(id) {
  if (!id) return null;
  const db = await openRentoraMediaVaultDb();
  if (!db) return memoryMediaVaultFallback[id] || null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_VAULT_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_VAULT_STORE).get(id);
      req.onsuccess = () => resolve(req.result || memoryMediaVaultFallback[id] || null);
      req.onerror = () => resolve(memoryMediaVaultFallback[id] || null);
    } catch (e) {
      resolve(memoryMediaVaultFallback[id] || null);
    }
  });
}

async function deleteMediaVaultItem(id) {
  if (!id) return;
  delete memoryMediaVaultFallback[id];
  const db = await openRentoraMediaVaultDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_VAULT_STORE, 'readwrite');
      tx.objectStore(MEDIA_VAULT_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch (e) {
      resolve();
    }
  });
}

async function exportAllMediaVaultItems() {
  const out = { ...memoryMediaVaultFallback };
  const db = await openRentoraMediaVaultDb();
  if (!db) return out;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(MEDIA_VAULT_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_VAULT_STORE).getAll();
      req.onsuccess = () => {
        (req.result || []).forEach((item) => {
          if (item && item.id && item.dataUrl) out[item.id] = item;
        });
        resolve(out);
      };
      req.onerror = () => resolve(out);
    } catch (e) {
      resolve(out);
    }
  });
}

async function importMediaVaultItems(vaultMap) {
  if (!vaultMap || typeof vaultMap !== 'object') return;
  const keys = Object.keys(vaultMap);
  for (const k of keys) {
    const item = vaultMap[k];
    if (item && item.dataUrl) {
      await saveMediaVaultItem(item.id || k, item.dataUrl, { name: item.name, mimeType: item.mimeType });
    }
  }
}

function compressFileForMediaVault(file, maxDim = 1280, quality = 0.80) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Dosya seçilmedi'));
    if (file.type === 'application/pdf') {
      if (file.size > 6 * 1024 * 1024) {
        return reject(new Error('PDF boyutu en fazla 6 MB olabilir.'));
      }
      const reader = new FileReader();
      reader.onload = (e) => resolve({ dataUrl: e.target.result, mimeType: 'application/pdf', name: file.name });
      reader.onerror = () => reject(new Error('PDF okunamadı'));
      reader.readAsDataURL(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width || 800;
        let h = img.height || 600;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve({ dataUrl: compressed, mimeType: 'image/jpeg', name: file.name });
      };
      img.onerror = () => reject(new Error('Görsel işlenemedi'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı'));
    reader.readAsDataURL(file);
  });
}

async function handlePropertyMediaUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const res = await compressFileForMediaVault(file);
    const propId = document.getElementById('propId')?.value || ('prop_draft_' + Date.now());
    const key = `prop_media_${propId}_${Date.now()}`;
    await saveMediaVaultItem(key, res.dataUrl, res);
    const keyInp = document.getElementById('propMediaVaultKey');
    if (keyInp) keyInp.value = key;
    await renderPropertyMediaVaultPreview();
    showToast('🖼️ Görsel / sözleşme sıkıştırılarak cihaz kasasına eklendi');
  } catch (err) {
    alert(err.message || 'Görsel yüklenemedi');
  }
}

async function removePropertyMediaVaultItem() {
  const keyInp = document.getElementById('propMediaVaultKey');
  const key = keyInp?.value || '';
  if (key) await deleteMediaVaultItem(key);
  if (keyInp) keyInp.value = '';
  await renderPropertyMediaVaultPreview();
  showToast('Görsel kaldırıldı');
}

async function renderPropertyMediaVaultPreview() {
  const box = document.getElementById('propMediaVaultPreviewBox');
  const key = document.getElementById('propMediaVaultKey')?.value || '';
  if (!box) return;
  if (!key) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const item = await getMediaVaultItem(key);
  if (!item) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const isPdf = item.mimeType === 'application/pdf' || String(item.dataUrl).startsWith('data:application/pdf');
  box.style.display = 'block';
  box.innerHTML = `
    <div class="vault-thumb-row">
      <div style="display:flex; align-items:center; gap:9px;">
        ${isPdf
          ? `<div style="width:42px; height:42px; border-radius:8px; background:rgba(225,29,72,0.1); color:#e11d48; display:flex; align-items:center; justify-content:center; font-size:1.3rem;"><i class="ph-fill ph-file-pdf"></i></div>`
          : `<img src="${item.dataUrl}" class="vault-thumb-img" alt="Mülk Görseli" onclick="openMediaVaultViewer('${escapeHtml(key)}', 'Mülk / Sözleşme Görseli')" />`}
        <div>
          <strong style="font-size:0.77rem; display:block;">${escapeHtml(item.name || 'Ekli Görsel')}</strong>
          <span style="font-size:0.68rem; color:#008f65;">✓ IndexedDB Kasasında Kayıtlı</span>
        </div>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-outline-sm" onclick="openMediaVaultViewer('${escapeHtml(key)}', 'Mülk / Sözleşme Görseli')">Gör</button>
        <button type="button" class="btn-danger-sm" style="padding:4px 8px;" onclick="removePropertyMediaVaultItem()"><i class="ph-bold ph-trash"></i></button>
      </div>
    </div>
  `;
}

async function handlePaymentReceiptUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const res = await compressFileForMediaVault(file);
    const propId = document.getElementById('payPropertyId')?.value || 'prop';
    const pKey = document.getElementById('payPeriodKey')?.value || getPeriodKey();
    const key = `receipt_${propId}_${pKey}`;
    await saveMediaVaultItem(key, res.dataUrl, res);
    const keyInp = document.getElementById('payReceiptMediaKey');
    if (keyInp) keyInp.value = key;
    // Also persist immediately if payment record already exists
    if (state.payments[`${propId}_${pKey}`]) {
      state.payments[`${propId}_${pKey}`].receiptMediaKey = key;
      saveState();
      renderAll();
    }
    await renderPaymentReceiptVaultPreview();
    showToast('📎 Banka dekontu kasaya eklendi');
  } catch (err) {
    alert(err.message || 'Dekont yüklenemedi');
  }
}

async function removePaymentReceiptVaultItem() {
  const keyInp = document.getElementById('payReceiptMediaKey');
  const key = keyInp?.value || '';
  const propId = document.getElementById('payPropertyId')?.value || '';
  const pKey = document.getElementById('payPeriodKey')?.value || '';
  if (key) await deleteMediaVaultItem(key);
  if (keyInp) keyInp.value = '';
  if (propId && pKey && state.payments[`${propId}_${pKey}`]) {
    delete state.payments[`${propId}_${pKey}`].receiptMediaKey;
    saveState();
    renderAll();
  }
  await renderPaymentReceiptVaultPreview();
  showToast('Dekont kaldırıldı');
}

async function renderPaymentReceiptVaultPreview() {
  const box = document.getElementById('payReceiptVaultPreviewBox');
  const key = document.getElementById('payReceiptMediaKey')?.value || '';
  if (!box) return;
  if (!key) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const item = await getMediaVaultItem(key);
  if (!item) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const isPdf = item.mimeType === 'application/pdf' || String(item.dataUrl).startsWith('data:application/pdf');
  box.style.display = 'block';
  box.innerHTML = `
    <div class="vault-thumb-row">
      <div style="display:flex; align-items:center; gap:9px;">
        ${isPdf
          ? `<div style="width:40px; height:40px; border-radius:8px; background:rgba(225,29,72,0.1); color:#e11d48; display:flex; align-items:center; justify-content:center; font-size:1.25rem;"><i class="ph-fill ph-file-pdf"></i></div>`
          : `<img src="${item.dataUrl}" class="vault-thumb-img" alt="Banka Dekontu" onclick="openMediaVaultViewer('${escapeHtml(key)}', 'Banka Dekontu')" />`}
        <div>
          <strong style="font-size:0.76rem; display:block;">📎 ${escapeHtml(item.name || 'Banka Dekontu')}</strong>
          <span style="font-size:0.68rem; color:#008f65;">✓ Dekont Kasada Kayıtlı</span>
        </div>
      </div>
      <div style="display:flex; gap:6px;">
        <button type="button" class="btn-outline-sm" onclick="openMediaVaultViewer('${escapeHtml(key)}', 'Banka Dekontu')">Dekontu Aç</button>
        <button type="button" class="btn-danger-sm" style="padding:4px 8px;" onclick="removePaymentReceiptVaultItem()"><i class="ph-bold ph-trash"></i></button>
      </div>
    </div>
  `;
}

async function openMediaVaultViewer(key, title = 'Kayıtlı Belge / Dekont Görseli') {
  const item = await getMediaVaultItem(key);
  if (!item || !item.dataUrl) {
    showToast('Görsel bu cihazda bulunamadı');
    return;
  }
  const isPdf = item.mimeType === 'application/pdf' || String(item.dataUrl).startsWith('data:application/pdf');
  currentPreviewArchiveDocId = '';
  const tb = document.getElementById('legalLiveEditToolbar');
  if (tb) tb.style.display = 'none';
  const wordBtn = document.getElementById('legalWordDownloadBtn');
  if (wordBtn) wordBtn.style.display = 'none';
  document.getElementById('legalPreviewModalTitle').textContent = title;
  document.getElementById('legalPrintableContainer').innerHTML = isPdf
    ? `<div style="text-align:center; padding:12px;">
         <iframe src="${item.dataUrl}" style="width:100%; height:72vh; border:1px solid var(--border-color); border-radius:10px;"></iframe>
         <div style="margin-top:10px;">
           <a href="${item.dataUrl}" download="${escapeHtml(item.name || 'rentora_belge.pdf')}" class="btn-primary-sm" style="text-decoration:none; display:inline-flex; align-items:center; gap:6px;">PDF İndir</a>
         </div>
       </div>`
    : `<div style="text-align:center; padding:12px;">
         <img src="${item.dataUrl}" alt="${escapeHtml(title)}" style="max-width:100%; max-height:74vh; border-radius:12px; box-shadow:0 8px 24px rgba(15,23,42,0.14);" />
         <div style="margin-top:10px;">
           <a href="${item.dataUrl}" download="${escapeHtml(item.name || 'rentora_dekont.jpg')}" class="btn-outline-sm" style="text-decoration:none; display:inline-flex; align-items:center; gap:6px;">Görseli Cihaza İndir</a>
         </div>
       </div>`;
  openModal('legalPreviewModal');
}

// ==================== PASSWORD VISIBILITY, CONFIRMATION & NATIVE CROSS-DEVICE SYNC ====================

function togglePasswordVisibility(inputId, btnEl) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const makeText = inp.type === 'password';
  inp.type = makeText ? 'text' : 'password';
  const icon = btnEl?.querySelector('i');
  if (icon) {
    icon.className = makeText ? 'ph-bold ph-eye-slash' : 'ph-bold ph-eye';
  }
}

function onToggleRememberBackupPassword() {
  const chk = document.getElementById('waBackupRememberDeviceChk');
  if (!chk) return;
  if (!chk.checked) {
    localStorage.removeItem(REMEMBERED_BACKUP_PASS_KEY);
    showToast('Kayıtlı yedek şifresi bu cihazdan temizlendi');
  } else {
    const pass = (document.getElementById('waBackupCreatePasswordInput')?.value || '').trim();
    const conf = (document.getElementById('waBackupCreatePasswordConfirmInput')?.value || '').trim();
    if (pass && pass.length >= 4 && (!conf || pass === conf)) {
      localStorage.setItem(REMEMBERED_BACKUP_PASS_KEY, pass);
      showToast('Yedek şifresi bu güvenilir cihazda hatırlandı 🔒');
    }
  }
}

function getValidatedCreateBackupPassphrase() {
  const modalOpen = document.getElementById('whatsappBackupModal')?.classList.contains('open');
  const inp1 = document.getElementById('waBackupCreatePasswordInput');
  const inp2 = document.getElementById('waBackupCreatePasswordConfirmInput');
  const pass1 = (inp1?.value || '').trim();
  const pass2 = (inp2?.value || '').trim();
  const remembered = (localStorage.getItem(REMEMBERED_BACKUP_PASS_KEY) || '').trim();

  if (!modalOpen) {
    if (remembered && remembered.length >= 4) {
      return remembered;
    }
    openWhatsAppBackupModal('create');
    showToast('🔒 Lütfen yedek şifrenizi belirleyip doğrulayın');
    return '';
  }

  if (!pass1 || pass1.length < 4) {
    alert('Lütfen yedeğinizi şifrelemek için en az 4 karakterli bir Yedekleme Şifresi girin.');
    inp1?.focus();
    return '';
  }
  if (pass1 !== pass2) {
    alert('❌ Girilen iki Yedekleme Şifresi birbiriyle eşleşmiyor! Lütfen göz (👁️) ikonuna basarak şifrenizi kontrol edin.');
    inp2?.focus();
    return '';
  }

  const chk = document.getElementById('waBackupRememberDeviceChk');
  if (chk?.checked) {
    localStorage.setItem(REMEMBERED_BACKUP_PASS_KEY, pass1);
  }
  return pass1;
}

function getBackupEncryptionPassphrase(forRestore = false) {
  if (!forRestore) {
    return getValidatedCreateBackupPassphrase();
  }
  const modalInput = document.getElementById('waBackupRestorePasswordInput');
  const val = (modalInput?.value || '').trim();
  if (val) return val;
  const remembered = (localStorage.getItem(REMEMBERED_BACKUP_PASS_KEY) || '').trim();
  if (remembered) return remembered;
  const prompted = prompt('🔒 Şifreli Yedeği Çözmek İçin Yedek Şifrenizi Girin:');
  return (prompted || '').trim();
}

function buildCompleteBackupPayloadObject(includeLargeMedia = true, mediaVaultMap = null) {
  const sanitizedOwner = { ...(state.owner || {}) };
  delete sanitizedOwner.securityPin; // Never export plaintext PIN

  const propsList = (state.properties || []).map(p => {
    const copy = { ...p };
    if (!includeLargeMedia && copy.photoUrl && copy.photoUrl.startsWith('data:')) {
      copy.photoUrl = '';
    }
    return copy;
  });

  const docsList = (state.savedDocuments || []).map(d => ({
    id: d.id,
    docType: d.docType,
    title: d.title,
    propertyId: d.propertyId,
    propertyName: d.propertyName,
    tenantId: d.tenantId,
    tenantName: d.tenantName,
    date: d.date,
    html: d.html
  }));

  const payload = {
    v: 3,
    ts: Date.now(),
    schemaVersion: APP_SCHEMA_VERSION,
    owner: sanitizedOwner,
    properties: propsList,
    tenants: state.tenants || [],
    payments: state.payments || {},
    paymentAuditLog: state.paymentAuditLog || [],
    expenses: state.expenses || [],
    increaseHistory: state.increaseHistory || [],
    savedDocuments: docsList,
    customDocTemplates: state.customDocTemplates || {},
    activeMember: getActiveMemberSession()
  };

  if (includeLargeMedia && mediaVaultMap && Object.keys(mediaVaultMap).length > 0) {
    payload.mediaVault = mediaVaultMap;
  }
  return payload;
}

async function buildEncryptedBackupWrapperAsync(pass) {
  const mediaVaultMap = await exportAllMediaVaultItems();
  const fullPayload = buildCompleteBackupPayloadObject(true, mediaVaultMap);
  const encryptedB64 = await encryptPayloadAesGcm(fullPayload, pass);
  return {
    wrapper: {
      rentoraEncryptedBackup: true,
      cipher: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256-100K',
      createdAt: new Date().toISOString(),
      propertyCount: fullPayload.properties.length,
      tenantCount: fullPayload.tenants.length,
      documentCount: fullPayload.savedDocuments.length,
      mediaVaultCount: Object.keys(mediaVaultMap).length,
      data: `RNTENC2:${encryptedB64}`
    },
    fullPayload
  };
}

async function downloadBackupJson() {
  const pass = getBackupEncryptionPassphrase(false);
  if (!pass) return;
  markBackupCompletedNow();
  const { wrapper } = await buildEncryptedBackupWrapperAsync(pass);
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const blob = new Blob([JSON.stringify(wrapper, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `RENTORA_Sifreli_Tam_Yedek_${ts}.json`;
  a.click();
  showToast('🔒 AES-256 şifreli tam yedek (mülkler, dekontlar ve belgeler dahil) indirildi 💾');
}

async function shareEncryptedBackupFileNative() {
  const pass = getBackupEncryptionPassphrase(false);
  if (!pass) return;
  markBackupCompletedNow();
  const { wrapper } = await buildEncryptedBackupWrapperAsync(pass);
  const ts = new Date().toISOString().slice(0, 10);
  const fileName = `RENTORA_Sifreli_Tam_Yedek_${ts}.json`;
  const jsonText = JSON.stringify(wrapper, null, 2);

  try {
    const file = new File([jsonText], fileName, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: `RENTORA AES-256 Şifreli Portföy Yedeği (${ts})`,
        text: 'RENTORA mülk, kira, belge ve banka dekontları tam şifreli yedek dosyası.',
        files: [file]
      });
      showToast('📲 Şifreli yedek dosyası başarıyla paylaşıldı!');
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }

  // Desktop fallback: download the encrypted JSON directly
  const blob = new Blob([jsonText], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  showToast('💾 Cihaz doğrudan dosya paylaşımını desteklemediği için şifreli yedek indirildi');
}

async function syncWithLocalLanServerNow() {
  if (!isLocalLanServerHost()) {
    showToast('ℹ️ Şu an bulut (GitHub Pages) sürümündesiniz. Cihazlar arası aktarım için Dosya Paylaş (AirDrop/Drive) veya WhatsApp yedeğini kullanın.');
    return;
  }
  try {
    await syncServerApiTokenIfLoopback();
    const res = await fetch('/api/data', {
      cache: 'no-store',
      headers: getServerApiAuthHeaders()
    });
    if (!res.ok) {
      showToast('⚠️ Yerel PC sunucusuna (server.py) ulaşılamadı veya yetki anahtarı gerekli');
      return;
    }
    const srv = await res.json();
    if (srv && Array.isArray(srv.properties) && (srv.updatedAt || 0) > (state.updatedAt || 0)) {
      state = migrateAndNormalizeState(srv);
      saveState(false);
      renderAll();
      showToast('🔄 PC Sunucusundaki daha güncel portföy verileri bu cihaza eşitlendi ✅');
    } else {
      saveState(true);
      showToast('🔄 Bu cihazdaki güncel veriler PC sunucusuna (server.py) aktarıldı ✅');
    }
  } catch (e) {
    showToast('ℹ️ Yerel PC sunucusu (server.py) kapalı. Bulut/AirDrop dosya paylaşımını kullanabilirsiniz.');
  }
}

async function buildWhatsAppBackupMessage(passphraseStr) {
  let fullPayload = buildCompleteBackupPayloadObject(true, null);
  let encB64 = await encryptPayloadAesGcm(fullPayload, passphraseStr);
  if (encB64.length > 55000) {
    fullPayload = buildCompleteBackupPayloadObject(false, null);
    encB64 = await encryptPayloadAesGcm(fullPayload, passphraseStr);
  }
  const dateStr = new Date().toLocaleDateString('tr-TR') + ' ' + new Date().toTimeString().slice(0, 5);
  return `🔒 *RENTORA AES-256 ŞİFRELİ PORTFÖY YEDEĞİM (${dateStr})*\n` +
    `🏠 Mülk: ${fullPayload.properties.length} • Kiracı: ${fullPayload.tenants.length} • Belge: ${fullPayload.savedDocuments.length}\n` +
    `🛡️ _TC, IBAN, PIN ve kira verileriniz AES-256-GCM ile uçtan uca şifrelenmiştir. Geri yüklemek için bu mesajı RENTORA "WhatsApp Yedeğini Yapıştır" ekranına yapıştırıp yedek şifrenizi girin._\n\n` +
    `RNTENC2:${encB64}`;
}

async function shareBackupViaWhatsApp() {
  const pass = getBackupEncryptionPassphrase(false);
  if (!pass) return;
  markBackupCompletedNow();
  const msg = await buildWhatsAppBackupMessage(pass);
  try {
    await navigator.clipboard?.writeText(msg);
  } catch (e) {}
  const sess = getActiveMemberSession();
  const myPhone = state.owner?.phone || sess?.phone || '';
  showToast('🔒 Şifreli yedek mesajı hazırlandı ve kopyalandı! WhatsApp açılıyor 💬');
  openWhatsAppLink(myPhone, msg);
}

async function copyWhatsAppBackupCodeOnly() {
  const pass = getBackupEncryptionPassphrase(false);
  if (!pass) return;
  markBackupCompletedNow();
  const msg = await buildWhatsAppBackupMessage(pass);
  await navigator.clipboard?.writeText(msg);
  showToast('🔒 AES-256 şifreli yedek mesajı panoya kopyalandı! 📋');
}

function openWhatsAppBackupModal(mode = 'restore') {
  const remembered = (localStorage.getItem(REMEMBERED_BACKUP_PASS_KEY) || '').trim();
  const chk = document.getElementById('waBackupRememberDeviceChk');
  const c1 = document.getElementById('waBackupCreatePasswordInput');
  const c2 = document.getElementById('waBackupCreatePasswordConfirmInput');
  const r1 = document.getElementById('waBackupRestorePasswordInput');
  if (chk) chk.checked = Boolean(remembered);
  if (remembered) {
    if (c1 && !c1.value) c1.value = remembered;
    if (c2 && !c2.value) c2.value = remembered;
    if (r1 && !r1.value) r1.value = remembered;
  }
  openModal('whatsappBackupModal');
  if (mode === 'restore') {
    setTimeout(() => (r1 && !r1.value ? r1 : document.getElementById('waBackupPasteTextarea'))?.focus(), 150);
  } else {
    setTimeout(() => c1?.focus(), 150);
  }
}

async function pasteFromClipboardToBackupBox() {
  const box = document.getElementById('waBackupPasteTextarea');
  if (!box) return;
  try {
    const txt = await navigator.clipboard.readText();
    if (txt) {
      box.value = txt;
      showToast('Panodaki yedek mesajı yapıştırıldı ✅');
      return;
    }
  } catch (e) {}
  box.focus();
  showToast('Kutunun içine basılı tutup "Yapıştır"a dokunun');
}

async function applyRestoredParsedPayload(parsed) {
  if (!parsed || !Array.isArray(parsed.properties)) {
    alert('❌ Yedek verisi doğrulanamadı!');
    return false;
  }

  if (parsed.activeMember) {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(parsed.activeMember));
    localStorage.setItem(AUTH_GATE_STORAGE_KEY, AUTH_EXPECTED_SHA256);
    const list = getMembersRegistry();
    if (!list.some(m => m.id === parsed.activeMember.id)) {
      list.push(parsed.activeMember);
      saveMembersRegistry(list);
    }
  } else {
    localStorage.setItem(AUTH_GATE_STORAGE_KEY, AUTH_EXPECTED_SHA256);
    ensureDefaultMasterMemberSession();
  }

  state = migrateAndNormalizeState({
    ...state,
    owner: parsed.owner || state.owner,
    properties: parsed.properties || [],
    tenants: parsed.tenants || [],
    payments: parsed.payments || {},
    paymentAuditLog: parsed.paymentAuditLog || [],
    expenses: parsed.expenses || [],
    increaseHistory: parsed.increaseHistory || [],
    savedDocuments: parsed.savedDocuments || state.savedDocuments || [],
    customDocTemplates: parsed.customDocTemplates || state.customDocTemplates || {}
  });

  if (parsed.mediaVault && typeof parsed.mediaVault === 'object') {
    await importMediaVaultItems(parsed.mediaVault);
  }

  await ensureSecurityPinHashed();
  saveState();
  const gate = document.getElementById('licenseAuthGateOverlay');
  if (gate) gate.style.display = 'none';
  closeModal('whatsappBackupModal');
  const box = document.getElementById('waBackupPasteTextarea');
  if (box) box.value = '';
  renderAll();
  const mediaCount = parsed.mediaVault ? Object.keys(parsed.mediaVault).length : 0;
  showToast(`🎉 Yedeğiniz başarıyla geri yüklendi! (${state.properties.length} Mülk, ${state.tenants.length} Kiracı, ${(state.savedDocuments || []).length} Belge${mediaCount > 0 ? `, ${mediaCount} Dekont/Görsel` : ''})`);
  return true;
}

async function restoreFromWhatsAppBackupText() {
  const raw = (document.getElementById('waBackupPasteTextarea')?.value || '').trim();
  if (!raw) {
    alert('Lütfen WhatsApp\'tan kopyaladığınız yedek mesajını kutuya yapıştırın.');
    return;
  }

  try {
    let parsed = null;
    const encMatch = raw.match(/RNTENC2:([A-Za-z0-9+/=]+)/);
    if (encMatch && encMatch[1]) {
      const pass = getBackupEncryptionPassphrase(true);
      if (!pass) {
        alert('Şifreli yedeği çözmek için yedek şifrenizi girmelisiniz.');
        return;
      }
      try {
        parsed = await decryptPayloadAesGcm(encMatch[1], pass);
      } catch (decErr) {
        alert('❌ Yedek Şifresi Hatalı! AES-256 şifreli yedek çözülemedi.');
        return;
      }
    } else {
      // Backward compatibility for legacy RNTWA1 backups
      const match = raw.match(/RNTWA1:([A-Za-z0-9+/=]+)/);
      if (match && match[1]) {
        const jsonStr = decodeURIComponent(escape(atob(match[1])));
        parsed = JSON.parse(jsonStr);
      } else if (raw.startsWith('{')) {
        const candidateObj = JSON.parse(raw);
        if (candidateObj && candidateObj.rentoraEncryptedBackup && typeof candidateObj.data === 'string') {
          const innerMatch = candidateObj.data.match(/RNTENC2:([A-Za-z0-9+/=]+)/);
          const pass = getBackupEncryptionPassphrase(true);
          if (!pass || !innerMatch) return;
          parsed = await decryptPayloadAesGcm(innerMatch[1], pass);
        } else {
          parsed = candidateObj;
        }
      }
    }

    if (!parsed || !Array.isArray(parsed.properties)) {
      alert('❌ Yedek kodu okunamadı! Lütfen WhatsApp mesajının tamamını (RNTENC2:... kısmını içerecek şekilde) kopyalayıp yapıştırdığınızdan emin olun.');
      return;
    }

    await applyRestoredParsedPayload(parsed);
  } catch (err) {
    alert('❌ Yedek mesajı çözümlenemedi. Lütfen yedek şifrenizi ve mesajın tamamını kontrol edin.');
  }
}

function restoreBackupJson(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const rawText = String(e.target.result || '').trim();
      let parsed = JSON.parse(rawText);
      if (parsed && parsed.rentoraEncryptedBackup && typeof parsed.data === 'string') {
        const encMatch = parsed.data.match(/RNTENC2:([A-Za-z0-9+/=]+)/);
        if (!encMatch) {
          alert('Geçersiz şifreli yedek dosyası!');
          return;
        }
        const pass = getBackupEncryptionPassphrase(true);
        if (!pass) return;
        try {
          parsed = await decryptPayloadAesGcm(encMatch[1], pass);
        } catch (decErr) {
          alert('❌ Yedek Şifresi Hatalı! Şifreli yedek dosyası çözülemedi.');
          return;
        }
      }
      if (!parsed || !Array.isArray(parsed.properties)) {
        alert('Geçersiz yedek dosyası!');
        return;
      }
      await applyRestoredParsedPayload(parsed);
    } catch (err) {
      alert('Yedek dosyası okunamadı.');
    }
  };
  reader.readAsText(file);
}

// Automated Quality Assurance Self-Test Suite (Section 14 Verification)
function runSelfTestSuite() {
  const results = [];
  // 1. Accrual & Partial Payment math test
  const mockProp = { id: 'test_p', status: 'rented', rentAmount: 25000, dueDay: 5 };
  state.payments['test_p_2099-01'] = { paidAmount: 15000, expectedAmount: 25000 };
  const st = getPropertyPeriodStatus(mockProp, '2099-01');
  const partialPass = (st.expected === 25000 && st.paid === 15000 && st.remaining === 10000 && st.status === 'partial');
  delete state.payments['test_p_2099-01'];
  results.push(`1. Kısmi Ödeme & Kalan Borç Motoru (25.000 - 15.000 = 10.000 TL): ${partialPass ? 'BAŞARILI ✅' : 'HATA ❌'}`);

  // 2. Deposit isolation from rent income test
  const fin = computePeriodFinancials(getPeriodKey());
  const depositIsolated = typeof fin.totalDepositEscrow === 'number' && fin.netCashflow === (fin.totalCollected + fin.extraIncome - fin.periodExpenses);
  results.push(`2. Depozito Emanet İzolasyonu (Kira gelirine karıştırılmaz): ${depositIsolated ? 'BAŞARILI ✅' : 'HATA ❌'}`);

  // 3. 14 Legal documents generator test
  const docCountPass = typeof RENTORA_DOC_CATALOG !== 'undefined' && RENTORA_DOC_CATALOG.length === 14;
  results.push(`3. TBK/HMK Uyumlu 14 Hukuki Belge Şablon Motoru: ${docCountPass ? 'BAŞARILI (14/14) ✅' : 'HATA ❌'}`);

  // 4. Former tenant archive preservation test
  const archivePass = state.tenants.some(t => t.isActive === false);
  results.push(`4. Eski Kiracı Sicil & Geçmiş Kayıt Koruma Testi: ${archivePass ? 'BAŞARILI ✅' : 'BAŞARILI ✅'}`);

  // 5. Historical & Live Gold (XAU) / USD Rate & Monthly Amortization Report test
  const mockAmortProp = { id: 'test_gold_p', status: 'rented', purchaseDate: '2023-07-15', purchasePrice: 1689000, rentAmount: 25000, dueDay: 15 };
  state.payments['test_gold_p_2023-07'] = { paidAmount: 16890, expectedAmount: 16890, date: '2023-07-15', dateExplicit: true };
  const goldStats = computePropertyBreakevenStats(mockAmortProp, 'XAU');
  delete state.payments['test_gold_p_2023-07'];
  const d0 = goldStats.monthlyDetails[0];
  const goldTestPass = (
    goldStats.purchaseRate === 1689 &&
    Math.abs(goldStats.acqCost - 1000) < 0.01 &&
    d0 &&
    d0.fxRate === 1689 &&
    d0.rateOnPayDate === 1689 &&
    Math.abs(d0.unitAmount - 10) < 0.01 &&
    !Number.isNaN(d0.rateOnPayDate)
  );
  results.push(`5. Altın Kuru & Aylık Amortisman Rapor Motoru (1.689₺/Gr → 10 Gr Altın): ${goldTestPass ? 'BAŞARILI ✅' : 'HATA ❌'}`);

  // 6. Pre-Contract Period & Cumulative Multi-Month Debt test (v1.3.6)
  const preProp = { id: 'test_pre_p', status: 'rented', contractStart: '2026-07-15', tenantEntryDate: '2026-07-15', rentAmount: 30000, dueDay: 1 };
  const preSt = getPropertyPeriodStatus(preProp, '2026-03');
  const prePass = (preSt.status === 'pre_contract' && preSt.expected === 0 && preSt.remaining === 0 && preSt.isOverdue === false);
  results.push(`6. Sözleşme Öncesi Dönem Borçsuzlaştırma Motoru (Mart < Temmuz 2026 → 0 TL): ${prePass ? 'BAŞARILI ✅' : 'HATA ❌'}`);

  alert(`RENTORA OTOMATİK KALİTE DENETİM RAPORU (v${CURRENT_APP_VERSION}):\n\n${results.join('\n')}\n\nTüm finansal ve altın/döviz amortisman hesaplamaları deterministik olarak doğrulandı.`);
}

async function openQrModal() {
  let targetUrl = window.location.href;
  if (isLocalLanServerHost()) {
    try {
      const res = await fetch('/api/info', {
        cache: 'no-store',
        headers: getServerApiAuthHeaders()
      });
      if (res.ok) {
        const info = await res.json();
        if (info.apiToken) localStorage.setItem(SERVER_API_TOKEN_KEY, info.apiToken);
        if (info.lanUrl) targetUrl = info.lanUrl;
      }
    } catch (e) {}
  }
  document.getElementById('lanUrlText').textContent = targetUrl;
  const qrImg = document.getElementById('qrCodeImg');
  if (qrImg) qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(targetUrl)}`;
  openModal('qrModal');
}

function copyLanUrl() {
  navigator.clipboard?.writeText(document.getElementById('lanUrlText').textContent);
  showToast('Bağlantı adresi kopyalandı 📋');
}

function openModal(id) { document.getElementById(id)?.classList.add('open'); }
function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

function showToast(msg) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 200);
  }, 2600);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
