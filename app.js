const config = window.APP_CONFIG || {};
const backendReady = Boolean(config.supabaseUrl && config.supabaseAnonKey);
let supabase = null;
if (backendReady) {
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
  supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);
}
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const toast = $("#toast");
let toastTimer;

function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function showMessage(element, message, type = "error") {
  element.textContent = message;
  element.className = `inline-message ${type}`;
}

function requireBackend() {
  if (!backendReady) {
    notify("Layanan belum terhubung. Administrator perlu mengatur konfigurasi Supabase.");
    return false;
  }
  return true;
}

function loadQrLibrary() {
  if (window.QRCode) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Pustaka QR tidak dapat dimuat."));
    document.head.append(script);
  });
}

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T00:00:00`));
}

async function lookupDocument(query) {
  const trimmed = query.trim();
  if (!trimmed) return;
  const result = $("#verification-result");
  if (!requireBackend()) return;
  result.innerHTML = '<div class="verification-card">Memeriksa data surat…</div>';
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trimmed);
  const { data, error } = await supabase.from("documents").select("id,document_number,title,recipient,organization,issue_date,status,storage_path").eq(isUuid ? "id" : "document_number", trimmed).maybeSingle();
  if (error) {
    result.innerHTML = '<div class="verification-card"><div class="verification-banner unknown">GAGAL MEMERIKSA DATA</div><p>Terjadi kendala saat menghubungi basis data. Silakan coba kembali.</p></div>';
    return;
  }
  if (!data) {
    result.innerHTML = '<div class="verification-card"><div class="verification-banner unknown">! &nbsp; SURAT TIDAK DIKETAHUI / TIDAK TERDAFTAR</div><p>Nomor atau ID verifikasi tersebut tidak ditemukan dalam basis data resmi kami.</p></div>';
    return;
  }
  const active = data.status === "active";
  let pdf = "";
  if (active && data.storage_path) {
    const { data: signed, error: signedError } = await supabase.storage.from("documents").createSignedUrl(data.storage_path, 1800);
    if (!signedError) pdf = signed.signedUrl;
  }
  result.innerHTML = `
    <article class="verification-card">
      <div class="verification-banner ${active ? "active" : "revoked"}">${active ? "✓ &nbsp; SURAT RESMI & TERVERIFIKASI · BERLAKU" : "! &nbsp; SURAT SUDAH TIDAK BERLAKU"}</div>
      <div class="verification-meta">
        <div><small>Nomor surat</small><strong>${escapeHtml(data.document_number)}</strong></div>
        <div><small>Perihal</small><strong>${escapeHtml(data.title)}</strong></div>
        <div><small>Tujuan</small><strong>${escapeHtml(data.recipient)}</strong></div>
        <div><small>Organisasi</small><strong>${escapeHtml(data.organization)}</strong></div>
        <div><small>Tanggal terbit</small><strong>${formatDate(data.issue_date)}</strong></div>
        <div><small>Status</small><strong>${active ? "Aktif / Resmi" : "Tidak Berlaku"}</strong></div>
      </div>
      ${active && pdf ? `<iframe class="pdf-frame" src="${escapeHtml(pdf)}#toolbar=0" title="Salinan digital surat resmi"></iframe><div class="result-actions"><a class="button button-red" href="${escapeHtml(pdf)}" download>Unduh Salinan Digital ↗</a></div>` : ""}
      ${active && !pdf ? '<p class="search-hint">Surat terdaftar dan berlaku. Salinan digital belum diunggah.</p>' : ""}
      ${!active ? '<p class="search-hint">Dokumen ini tidak lagi berlaku. Salinan digital tidak dapat diakses.</p>' : ""}
    </article>`;
}

$("#verify-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const query = $("#document-query").value.trim();
  if (query) {
    const url = new URL(location.href);
    url.searchParams.set("id", query);
    history.replaceState({}, "", url);
    lookupDocument(query);
  }
});

$("#request-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!requireBackend()) return;
  const targetWindow = window.open("about:blank", "_blank");
  if (!targetWindow) return notify("Izinkan jendela baru untuk melanjutkan permohonan WhatsApp.");
  const form = new FormData(event.currentTarget);
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", "whatsapp_number").maybeSingle();
  if (error || !data?.value) {
    targetWindow.close();
    notify("Nomor layanan WhatsApp belum diatur. Silakan hubungi administrator.");
    return;
  }
  const number = String(data.value).replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(number)) {
    targetWindow.close();
    notify("Nomor WhatsApp layanan belum valid. Silakan hubungi administrator.");
    return;
  }
  const message = [
    "Assalamu’alaikum, saya ingin mengajukan permohonan layanan.",
    "",
    `Nama lengkap: ${form.get("name")}`,
    `Institusi / sekolah: ${form.get("institution")}`,
    `Jenis layanan: ${form.get("service")}`,
    `Catatan: ${form.get("notes") || "—"}`
  ].join("\n");
  targetWindow.opener = null;
  targetWindow.location.href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
});

const adminDialog = $("#admin-dialog");
$("#admin-open").addEventListener("click", () => adminDialog.showModal());
$("#admin-close").addEventListener("click", () => adminDialog.close());
adminDialog.addEventListener("click", (event) => {
  if (event.target === adminDialog) adminDialog.close();
});

$("#admin-login").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!requireBackend()) return;
  const message = $("#admin-login-message");
  const { data, error } = await supabase.auth.signInWithPassword({
    email: $("#admin-email").value.trim(),
    password: $("#admin-password").value
  });
  if (error) return showMessage(message, "Surel atau kata sandi tidak sesuai.");
  const { data: admin, error: roleError } = await supabase.from("admin_users").select("user_id").eq("user_id", data.user.id).maybeSingle();
  if (roleError || !admin) {
    await supabase.auth.signOut();
    return showMessage(message, "Akun ini tidak memiliki akses administrator.");
  }
  showMessage(message, "Berhasil masuk.", "success");
  $("#admin-login").hidden = true;
  $("#admin-panel").hidden = false;
  $("#admin-identity").textContent = `Masuk sebagai ${data.user.email}`;
  await loadAdminData();
});

$("#admin-logout").addEventListener("click", async () => {
  await supabase.auth.signOut();
  $("#admin-panel").hidden = true;
  $("#admin-login").hidden = false;
  $("#admin-login").reset();
  $("#admin-login-message").textContent = "";
});

$$(".admin-tabs button").forEach((button) => button.addEventListener("click", () => {
  $$(".admin-tabs button").forEach((tab) => tab.classList.toggle("active", tab === button));
  $$(".admin-tab-content").forEach((section) => { section.hidden = section.id !== `tab-${button.dataset.tab}`; });
}));

$("#document-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!requireBackend()) return;
  const formData = new FormData(event.currentTarget);
  const { data, error } = await supabase.from("documents").insert({
    document_number: formData.get("document_number").trim(),
    title: formData.get("title").trim(),
    recipient: formData.get("recipient").trim(),
    organization: formData.get("organization"),
    issue_date: formData.get("issue_date"),
    status: formData.get("status")
  }).select().single();
  if (error) return notify(`Surat gagal disimpan: ${error.message}`);
  const verifyUrl = new URL(location.pathname, location.origin);
  verifyUrl.searchParams.set("id", data.id);
  const host = $("#new-document-result");
  host.innerHTML = `<div class="verification-card"><div class="verification-banner ${data.status === "active" ? "active" : "revoked"}">${data.status === "active" ? "✓ &nbsp; SURAT TELAH TERDAFTAR" : "! &nbsp; SURAT DIDAFTARKAN DENGAN STATUS TIDAK BERLAKU"}</div><div class="verification-meta"><div><small>Nomor surat</small><strong>${escapeHtml(data.document_number)}</strong></div><div><small>ID verifikasi</small><strong>${escapeHtml(data.id)}</strong></div></div><p class="search-hint">Unduh kode QR ini dan cantumkan pada surat sebelum mengunggah salinan final.</p><div id="qr-output" style="padding:18px 0"></div><a id="qr-download" class="button button-red" download="QR-${encodeURIComponent(data.document_number)}.png">Unduh QR Code PNG</a></div>`;
  const qrTarget = $("#qr-output");
  try {
    await loadQrLibrary();
    new QRCode(qrTarget, { text: verifyUrl.href, width: 180, height: 180, correctLevel: QRCode.CorrectLevel.H });
    setTimeout(() => {
      const image = qrTarget.querySelector("img");
      const canvas = qrTarget.querySelector("canvas");
      $("#qr-download").href = image?.src || canvas?.toDataURL("image/png") || "#";
    }, 100);
  } catch {
    qrTarget.textContent = `Pustaka QR tidak tersedia. Tautan verifikasi: ${verifyUrl.href}`;
    $("#qr-download").hidden = true;
  }
  event.currentTarget.reset();
  await loadDocuments();
});

async function loadDocuments() {
  const { data, error } = await supabase.from("documents").select("*").order("created_at", { ascending: false });
  if (error) return notify("Daftar surat tidak dapat dimuat.");
  $("#admin-documents").innerHTML = data.length ? data.map((doc) => `
    <article class="admin-record">
      <div><strong>${escapeHtml(doc.document_number)} · ${escapeHtml(doc.title)}</strong><small>${escapeHtml(doc.organization)} · ${doc.status === "active" ? "Aktif" : "Tidak Berlaku"}${doc.storage_path ? " · PDF tersedia" : " · PDF belum diunggah"}</small></div>
      <div class="record-actions"><select aria-label="Status surat" data-status-id="${doc.id}"><option value="active" ${doc.status === "active" ? "selected" : ""}>Aktif</option><option value="revoked" ${doc.status === "revoked" ? "selected" : ""}>Tidak Berlaku</option></select><label>Unggah PDF<input type="file" accept="application/pdf" data-document-file="${doc.id}" /></label><a target="_blank" rel="noopener" href="${escapeHtml(new URL(`${location.pathname}?id=${doc.id}`, location.origin).href)}">Tautan verifikasi ↗</a></div>
    </article>`).join("") : '<p class="search-hint">Belum ada surat terdaftar.</p>';
}

$("#admin-documents").addEventListener("change", async (event) => {
  const statusId = event.target.dataset.statusId;
  if (statusId) {
    const { error } = await supabase.from("documents").update({ status: event.target.value }).eq("id", statusId);
    if (error) return notify("Status surat gagal diperbarui.");
    notify("Status surat berhasil diperbarui.");
    return loadDocuments();
  }
  const id = event.target.dataset.documentFile;
  const file = event.target.files?.[0];
  if (!id || !file) return;
  if (file.type !== "application/pdf") return notify("Berkas yang diunggah harus berformat PDF.");
  if (file.size > 20 * 1024 * 1024) return notify("Ukuran PDF maksimal 20 MB.");
  const path = `${id}/${crypto.randomUUID()}.pdf`;
  const { error: uploadError } = await supabase.storage.from("documents").upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) return notify(`PDF gagal diunggah: ${uploadError.message}`);
  const { error } = await supabase.from("documents").update({ storage_path: path }).eq("id", id);
  if (error) return notify(`PDF tersimpan, tetapi tautan berkas belum diperbarui: ${error.message}`);
  notify("PDF surat berhasil diunggah.");
  await loadDocuments();
});

$("#participant-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!requireBackend()) return;
  const form = event.currentTarget;
  if (!form.elements.consent.checked) return notify("Persetujuan kepesertaan wajib diberikan.");
  const values = Object.fromEntries(new FormData(form).entries());
  const file = form.elements.registration_pdf.files[0];
  if (file && (file.type !== "application/pdf" || file.size > 20 * 1024 * 1024)) return notify("Berkas harus berupa PDF berukuran maksimal 20 MB.");
  const { data, error } = await supabase.functions.invoke("manage-participant", {
    body: { action: "upsert", participant: {
      username: values.username.trim(), password: values.password, status: values.status,
      full_name: values.full_name.trim(), class_name: values.class_name.trim(),
      birth_details: values.birth_details.trim(), nisn: values.nisn.trim(), school: values.school.trim(),
      guardian_name: values.guardian_name.trim(), parent_occupation: values.parent_occupation.trim(),
      parent_phone: values.parent_phone.trim(), talent_score: Number(values.talent_score),
      interview_score: Number(values.interview_score), consent: true
    } }
  });
  if (error) return notify(error.message || "Data peserta gagal disimpan.");
  if (file) {
    const path = `${data.participant.id}/${crypto.randomUUID()}.pdf`;
    const { error: uploadError } = await supabase.storage.from("participant-forms").upload(path, file, { contentType: "application/pdf", upsert: false });
    if (uploadError) return notify(`Data tersimpan, tetapi PDF gagal diunggah: ${uploadError.message}`);
    const { error: updateError } = await supabase.from("participants").update({ registration_pdf_path: path }).eq("id", data.participant.id);
    if (updateError) return notify("PDF tersimpan, tetapi tautan dokumen gagal diperbarui.");
  }
  form.reset();
  notify("Data kepesertaan berhasil disimpan.");
  await loadParticipants();
});

async function loadParticipants() {
  const { data, error } = await supabase.from("participants").select("id,username,full_name,class_name,status,school,registration_pdf_path").order("created_at", { ascending: false });
  if (error) return notify("Daftar peserta tidak dapat dimuat.");
  $("#admin-participants").innerHTML = data.length ? data.map((person) => `<article class="admin-record"><div><strong>${escapeHtml(person.full_name)} · ${escapeHtml(person.username)}</strong><small>${escapeHtml(person.school)} · ${person.status === "active" ? "Anggota Aktif" : "Tidak Lulus"}${person.registration_pdf_path ? " · PDF tersedia" : ""}</small></div></article>`).join("") : '<p class="search-hint">Belum ada peserta terdaftar.</p>';
}

async function loadSettings() {
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", "whatsapp_number").maybeSingle();
  if (error) return;
  $("#whatsapp-number").value = data?.value || "";
}

$("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!requireBackend()) return;
  const number = $("#whatsapp-number").value.replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(number)) return showMessage($("#settings-message"), "Masukkan 8–15 angka dengan kode negara, tanpa tanda +.", "error");
  const { error } = await supabase.from("app_settings").upsert({ key: "whatsapp_number", value: number, updated_at: new Date().toISOString() });
  if (error) return showMessage($("#settings-message"), "Pengaturan gagal disimpan.", "error");
  showMessage($("#settings-message"), "Nomor WhatsApp berhasil diperbarui.", "success");
});

async function loadAdminData() {
  await Promise.all([loadDocuments(), loadParticipants(), loadSettings()]);
}

$("#participant-login").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!requireBackend()) return;
  const message = $("#participant-message");
  const username = $("#participant-username").value.trim();
  const email = `${username.toLowerCase()}@anggota.portal.invalid`;
  const { data: auth, error: loginError } = await supabase.auth.signInWithPassword({ email, password: $("#participant-password").value });
  if (loginError) return showMessage(message, "Nama pengguna atau kata sandi tidak sesuai, atau akun belum terdaftar.");
  const { data: participant, error } = await supabase.from("participants").select("*").eq("user_id", auth.user.id).maybeSingle();
  if (error || !participant) {
    await supabase.auth.signOut();
    return showMessage(message, "Data kepesertaan tidak ditemukan.");
  }
  if (participant.status !== "active") {
    await supabase.auth.signOut();
    return showMessage(message, "Status kepesertaan Anda belum lulus atau belum aktif. Silakan hubungi administrator.");
  }
  showMessage(message, "Berhasil masuk ke portal anggota.", "success");
  let pdfLink = "";
  if (participant.registration_pdf_path) {
    const { data: signed } = await supabase.storage.from("participant-forms").createSignedUrl(participant.registration_pdf_path, 1800);
    if (signed?.signedUrl) pdfLink = `<a class="button button-red" href="${escapeHtml(signed.signedUrl)}" download>Unduh formulir pendaftaran ↗</a>`;
  }
  $("#participant-dashboard").innerHTML = `<article class="member-card"><span class="member-badge">✓ ANGGOTA AKTIF DUTA BAHASA CILIK</span><h3>${escapeHtml(participant.full_name)}</h3><p>Profil resmi kepesertaan</p><div class="member-details"><div><small>Kelas</small><strong>${escapeHtml(participant.class_name)}</strong></div><div><small>NISN</small><strong>${escapeHtml(participant.nisn)}</strong></div><div><small>Asal sekolah</small><strong>${escapeHtml(participant.school)}</strong></div><div><small>Tempat, tanggal lahir</small><strong>${escapeHtml(participant.birth_details)}</strong></div><div><small>Nilai minat, bakat, dan bahasa</small><strong>${participant.talent_score}</strong></div><div><small>Nilai pertanyaan singkat</small><strong>${participant.interview_score}</strong></div><div><small>Nama orang tua / wali</small><strong>${escapeHtml(participant.guardian_name)}</strong></div><div><small>Persetujuan</small><strong>${participant.consent ? "Menyetujui" : "Belum menyetujui"}</strong></div></div><div style="margin-top:20px">${pdfLink || '<p class="search-hint">Formulir pendaftaran belum tersedia.</p>'}</div><button class="button button-outline button-small" id="participant-logout" style="margin-top:16px">Keluar dari portal</button></article>`;
  $("#participant-logout").addEventListener("click", async () => {
    await supabase.auth.signOut();
    $("#participant-dashboard").replaceChildren();
    $("#participant-login").reset();
    showMessage(message, "Anda telah keluar.", "success");
  });
});

$("#menu-toggle").addEventListener("click", () => {
  const open = $("#main-nav").classList.toggle("open");
  $("#menu-toggle").setAttribute("aria-expanded", String(open));
});
$$(".main-nav a").forEach((link) => link.addEventListener("click", () => $("#main-nav").classList.remove("open")));
$("#current-year").textContent = new Date().getFullYear();
$("#document-form").elements.issue_date.value = new Date().toISOString().slice(0, 10);

if (location.search) {
  const params = new URLSearchParams(location.search);
  const documentId = params.get("id");
  if (documentId) {
    $("#document-query").value = documentId;
    lookupDocument(documentId);
    $("#verifikasi").scrollIntoView({ behavior: "smooth" });
  }
}

if (!backendReady) {
  const banner = document.createElement("div");
  banner.className = "config-banner";
  banner.textContent = "Portal belum terhubung ke basis data. Lengkapi pengaturan Supabase untuk mengaktifkan layanan.";
  document.body.prepend(banner);
}
