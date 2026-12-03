// GET /api/precos -> current RUN DAY prices (public; used by the form and the
// admin to show the right lot). The server still decides the charged price.

const { LOTES, KIDS_PRICES, currentLote } = require('./_lib/registration');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  const lote = currentLote();
  const next = LOTES[LOTES.indexOf(lote) + 1] || null;
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
  return res.status(200).json({
    lote: lote.nome,
    ate: lote.ate, // last day of this lot (Brasília), or null
    proximo: next ? { nome: next.nome, precos: next.precos } : null,
    adulto: lote.precos,
    kids: KIDS_PRICES
  });
};
