import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Metode tidak diizinkan." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");
  if (!url || !serviceRoleKey || !authorization) return respond({ error: "Konfigurasi layanan tidak lengkap." }, 500);

  const token = authorization.replace(/^Bearer\s+/i, "");
  const callerClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false }
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser(token);
  if (callerError || !callerData.user) return respond({ error: "Sesi masuk tidak valid." }, 401);

  const adminClient = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const { data: admin, error: adminError } = await adminClient
    .from("admin_users")
    .select("user_id")
    .eq("user_id", callerData.user.id)
    .maybeSingle();
  if (adminError || !admin) return respond({ error: "Akses administrator diperlukan." }, 403);

  let payload: { action?: string; participant?: Record<string, unknown> };
  try {
    payload = await request.json();
  } catch {
    return respond({ error: "Data permohonan tidak valid." }, 400);
  }
  const participant = payload.participant;
  const required = [
    "username", "password", "status", "full_name", "class_name", "birth_details",
    "nisn", "school", "guardian_name", "parent_occupation", "parent_phone",
    "talent_score", "interview_score"
  ];
  if (payload.action !== "upsert" || !participant || required.some((key) => participant[key] === undefined || participant[key] === "")) {
    return respond({ error: "Lengkapi seluruh data wajib peserta." }, 400);
  }

  const username = String(participant.username).trim().toLowerCase();
  const password = String(participant.password);
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return respond({ error: "Nama pengguna harus 3–30 karakter dan hanya berisi huruf, angka, titik, garis bawah, atau tanda hubung." }, 400);
  if (password.length < 8) return respond({ error: "Kata sandi harus memiliki sedikitnya 8 karakter." }, 400);
  if (participant.status !== "active" && participant.status !== "not_passed") return respond({ error: "Status peserta tidak valid." }, 400);
  if (participant.consent !== true) return respond({ error: "Persetujuan kepesertaan wajib diberikan." }, 400);
  const talentScore = Number(participant.talent_score);
  const interviewScore = Number(participant.interview_score);
  if (![talentScore, interviewScore].every((score) => Number.isFinite(score) && score >= 0 && score <= 100)) {
    return respond({ error: "Nilai peserta harus berada pada rentang 0–100." }, 400);
  }

  const email = `${username}@anggota.portal.invalid`;
  const { data: existing, error: lookupError } = await adminClient
    .from("participants")
    .select("id,user_id")
    .eq("username", username)
    .maybeSingle();
  if (lookupError) return respond({ error: "Data peserta tidak dapat diperiksa." }, 500);

  let userId: string;
  if (existing) {
    const { data, error } = await adminClient.auth.admin.updateUserById(existing.user_id, {
      email,
      email_confirm: true,
      password
    });
    if (error) return respond({ error: "Kredensial peserta gagal diperbarui." }, 400);
    userId = data.user.id;
  } else {
    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      email_confirm: true,
      password,
      user_metadata: { portal: "duta-bahasa-cilik", username }
    });
    if (error) return respond({ error: "Akun peserta gagal dibuat. Pastikan nama pengguna belum digunakan." }, 400);
    userId = data.user.id;
  }

  const profile = {
    user_id: userId,
    username,
    status: participant.status,
    full_name: String(participant.full_name).trim(),
    class_name: String(participant.class_name).trim(),
    birth_details: String(participant.birth_details).trim(),
    nisn: String(participant.nisn).trim(),
    school: String(participant.school).trim(),
    guardian_name: String(participant.guardian_name).trim(),
    parent_occupation: String(participant.parent_occupation).trim(),
    parent_phone: String(participant.parent_phone).trim(),
    talent_score: talentScore,
    interview_score: interviewScore,
    consent: true,
    updated_at: new Date().toISOString()
  };
  const operation = existing
    ? adminClient.from("participants").update(profile).eq("id", existing.id).select("id,username,status,full_name").single()
    : adminClient.from("participants").insert(profile).select("id,username,status,full_name").single();
  const { data: saved, error: saveError } = await operation;
  if (saveError) {
    if (!existing) await adminClient.auth.admin.deleteUser(userId);
    return respond({ error: "Profil peserta gagal disimpan." }, 500);
  }
  return respond({ participant: saved });
});
