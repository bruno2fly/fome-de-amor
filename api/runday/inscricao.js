// /api/runday/inscricao  (Authorization: Bearer <token from /api/runday/login>)
//   GET   ?id=RD27-XXXXXXXXXX  -> the registration + its edit history
//   PATCH { order_id, ...fields, confirmarDuplicado?, reenviarEmail? }
//         -> edits the athlete / registration details.
//
// Editable: nome, nascimento, email, cpf, cidade, grupo, percurso, plano,
// tamanho, assessoria, observacao. Payment fields (status, amounts, payment
// IDs) are never editable here. Same validation as the public form. Each
// save is recorded in runday_edicoes with before/after values.

const auth = require('../_lib/admin-auth');
const store = require('../_lib/store');
const codes = require('../_lib/codes');
const email = require('../_lib/email');
const { validateRegistration } = require('../_lib/registration');

const ID_RE = /^RD27-[A-Z0-9]{10}$/;
const FIELDS = ['nome', 'nascimento', 'email', 'cpf', 'cidade', 'grupo', 'percurso', 'plano', 'tamanho', 'assessoria_code', 'observacao'];

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (_) { return {}; }
}
const norm = (v) => (v === undefined || v === '' ? null : v);

async function get(req, res) {
  const id = new URL(req.url, 'http://localhost').searchParams.get('id') || '';
  if (!ID_RE.test(id)) return res.status(400).json({ error: 'invalid_id' });
  const row = await store.getOrder(id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  const historico = await store.listEdicoes(id);
  return res.status(200).json({ inscricao: row, historico });
}

async function patch(req, res) {
  const body = readBody(req);
  if (typeof body.order_id !== 'string' || !ID_RE.test(body.order_id)) return res.status(400).json({ error: 'invalid_id' });
  const current = await store.getOrder(body.order_id);
  if (!current) return res.status(404).json({ error: 'not_found' });

  // Merge what was sent over the current values, then validate like the public form.
  const pick = (k) => (body[k] !== undefined ? body[k] : current[k]);
  const result = validateRegistration({
    nome: pick('nome'), nascimento: pick('nascimento'), email: pick('email'), cpf: pick('cpf'),
    cidade: pick('cidade'), grupo: pick('grupo') == null ? '' : pick('grupo'),
    percurso: pick('percurso'), plano: pick('plano'), tamanho: pick('tamanho') == null ? '' : pick('tamanho')
  });
  const fields = result.ok ? [] : [...result.errors];

  let assessoriaCode = current.assessoria_code;
  if (body.assessoria !== undefined) {
    if (!body.assessoria) assessoriaCode = null;
    else {
      const code = codes.normalizeCode(body.assessoria);
      const a = code ? await store.getAssessoria(code) : null;
      if (!a) fields.push('assessoria'); else assessoriaCode = a.code;
    }
  }
  if (fields.length) return res.status(400).json({ error: 'invalid_fields', fields });

  const observacao = body.observacao !== undefined
    ? (String(body.observacao || '').trim().slice(0, 300) || null)
    : current.observacao;
  const next = { ...result.data, assessoria_code: assessoriaCode, observacao };

  const mudancas = {};
  for (const k of FIELDS) {
    if (String(norm(current[k])) !== String(norm(next[k]))) mudancas[k] = { de: norm(current[k]), para: norm(next[k]) };
  }
  if (!Object.keys(mudancas).length) return res.status(200).json({ unchanged: true, inscricao: current });

  if (mudancas.cpf && body.confirmarDuplicado !== true) {
    const others = (await store.findApprovedByCpf(next.cpf)).filter((r) => r.order_id !== current.order_id);
    if (others.length) {
      return res.status(409).json({
        error: 'duplicate',
        existing: others.map((e) => ({ nome: e.nome, percurso: e.percurso, origem: e.origem, created_at: e.created_at }))
      });
    }
  }

  const now = new Date().toISOString();
  const update = { editado_em: now, updated_at: now };
  for (const k of Object.keys(mudancas)) update[k] = next[k];
  const updated = await store.updateOrder(current.order_id, update);
  await store.insertEdicao(current.order_id, mudancas);
  console.log('runday edit:', current.order_id, 'fields', Object.keys(mudancas).join(','));

  // New e-mail address on a confirmed registration: optionally re-send the confirmation there.
  let emailResult = null;
  if (mudancas.email && body.reenviarEmail === true && updated.status === 'approved') {
    try {
      const out = await email.sendConfirmation(updated, `edicao-${updated.order_id}-${Date.now()}`);
      if (out.sent) {
        await store.setConfirmationEmail(updated.order_id, new Date().toISOString());
        emailResult = { sent: true };
      } else emailResult = { sent: false, detail: out.skipped };
    } catch (err) {
      console.error('runday edit: e-mail failed for', updated.order_id, '-', err && err.message);
      emailResult = { sent: false, detail: (err && err.resendMessage) || 'send_failed' };
    }
  }

  return res.status(200).json({ inscricao: updated, mudancas, email: emailResult });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!auth.isAuthorized(req)) return res.status(401).json({ error: 'unauthorized' });
  try {
    if (req.method === 'GET') return await get(req, res);
    if (req.method === 'PATCH') return await patch(req, res);
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: 'method_not_allowed' });
  } catch (err) {
    console.error('runday inscricao:', req.method, 'failed -', err && err.message);
    return res.status(502).json({ error: 'storage_unavailable' });
  }
};
