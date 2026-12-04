// Atualização semanal do dashboard Rumo à Itália.
// 1) Câmbio EUR e USD -> BRL pela PTAX do Banco Central (API pública, sem chave).
// 2) Pesquisa de novidades por faculdade com o Gemini (plano gratuito do Google AI Studio),
//    usando a busca do Google ("grounding"). As novidades viram SUGESTÕES em data/novidades.json;
//    nada é aplicado sem a dona aprovar no dashboard.
// Uso: GEMINI_API_KEY=... node scripts/atualizar.mjs   (sem a chave, só atualiza o câmbio)
import { readFile, writeFile } from 'node:fs/promises';

const KEY = process.env.GEMINI_API_KEY || '';
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const SO_CAMBIO = process.argv.includes('--so-cambio');
const MAX_POR_UNI = 3;

const lerJSON = async p => JSON.parse(await readFile(new URL('../' + p, import.meta.url), 'utf8'));
const gravarJSON = (p, o) => writeFile(new URL('../' + p, import.meta.url), JSON.stringify(o, null, 1) + '\n');
const pad = n => String(n).padStart(2, '0');
const brData = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const isoData = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const espera = ms => new Promise(r => setTimeout(r, ms));

// ---------- 1. Câmbio (PTAX) ----------
async function ptax(moeda) {
  const fim = new Date(), ini = new Date(Date.now() - 12 * 864e5);
  const us = d => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${d.getFullYear()}`;
  const url = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='${moeda}'&@dataInicial='${us(ini)}'&@dataFinalCotacao='${us(fim)}'&$format=json&$select=cotacaoVenda,dataHoraCotacao,tipoBoletim`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`PTAX ${moeda}: HTTP ${r.status}`);
  const v = (await r.json()).value || [];
  const fech = v.filter(x => x.tipoBoletim === 'Fechamento').pop() || v.pop();
  if (!fech) throw new Error(`PTAX ${moeda}: sem cotação`);
  const [a, m, d] = fech.dataHoraCotacao.slice(0, 10).split('-');
  return { valor: Math.round(fech.cotacaoVenda * 100) / 100, data: `${d}/${m}/${a}` };
}

async function atualizarCambio() {
  const c = await lerJSON('data/cambio.json');
  try {
    const eur = await ptax('EUR'), usd = await ptax('USD');
    Object.assign(c, { eur: eur.valor, eurData: eur.data, usd: usd.valor, usdData: usd.data });
    await gravarJSON('data/cambio.json', c);
    console.log(`Câmbio: €1 = R$ ${eur.valor} (${eur.data}) · US$1 = R$ ${usd.valor} (${usd.data})`);
  } catch (e) {
    console.log('Câmbio não atualizado:', e.message);
  }
}

// ---------- 2. Novidades (Gemini) ----------
const CAMPOS = ['taxaNaoUE', 'taxaUE', 'inscricao', 'vidaMes', 'link', 'curso'];

function promptUni(u, hoje) {
  return `Hoje é ${brData(hoje)}. Uma estudante brasileira, SEM cidadania europeia, morando no Brasil, quer começar a graduação na Itália em outubro de 2027 (ano acadêmico 2027/28).

Faculdade: ${u.nome} (${u.cidade})
Curso: ${u.curso}
Site oficial: ${u.link}
O que ela já tem anotado:
- Taxa anual não-UE: €${u.taxaNaoUE} · com cidadania/UE: €${u.taxaUE} · taxa de inscrição: €${u.inscricao}
- Prazos: ${u.prazos.length ? u.prazos.map(p => `${p.d} ${p.t}`).join(' | ') : '(nenhum)'}
- Notas: ${u.notas}

Pesquise na web, priorizando o site oficial da faculdade, editais ("bando"), páginas de admissão internacional, Universitaly e o órgão regional do direito ao estudo (DSU). Procure SOMENTE informações do ciclo 2027/28 (ou o mais recente publicado) que sejam NOVAS ou DIFERENTES do que ela já tem anotado:
- taxa anual (não-UE e UE) e taxa de inscrição;
- prazos de inscrição, testes de admissão, bolsas e pré-inscrição;
- bolsas novas ou com valor alterado.

Regras: nunca invente; só inclua o que estiver claramente escrito numa fonte; não repita o que ela já tem; no máximo ${MAX_POR_UNI} itens. Se não houver nada novo e confirmado, responda [].

Responda APENAS com um array JSON (sem texto antes ou depois), cada item assim:
{"tipo":"campo"|"prazo"|"info","campo":"<só para tipo campo: taxaNaoUE|taxaUE|inscricao|vidaMes|link|curso>","valor":<número em euros para taxas; "AAAA-MM-DD" para prazo; texto para link/curso; omitir para info>,"texto":"<1 frase curta em português do Brasil>","fonte":"<URL https da página onde está a informação>"}`;
}

async function gemini(prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.2 }
      })
    });
    if (r.status === 429 || r.status >= 500) {
      if (tentativa === 3) throw new Error(`Gemini HTTP ${r.status} (limite do plano grátis ou instabilidade)`);
      await espera(30000 * tentativa);
      continue;
    }
    if (!r.ok) throw new Error(`Gemini HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  }
}

function extrairItens(texto) {
  const a = texto.indexOf('['), b = texto.lastIndexOf(']');
  if (a < 0 || b <= a) return [];
  try { const v = JSON.parse(texto.slice(a, b + 1)); return Array.isArray(v) ? v : []; } catch { return []; }
}

function validar(it, u) {
  if (!it || typeof it !== 'object') return null;
  const tipo = ['campo', 'prazo', 'info'].includes(it.tipo) ? it.tipo : null;
  const texto = typeof it.texto === 'string' ? it.texto.trim().slice(0, 300) : '';
  const fonte = typeof it.fonte === 'string' && /^https:\/\//.test(it.fonte) ? it.fonte : '';
  if (!tipo || !texto || !fonte) return null;
  const out = { tipo, uni: u.id, texto, fonte };
  if (tipo === 'campo') {
    if (!CAMPOS.includes(it.campo)) return null;
    out.campo = it.campo;
    if (['taxaNaoUE', 'taxaUE', 'inscricao', 'vidaMes'].includes(it.campo)) {
      const n = Number(it.valor);
      if (!Number.isFinite(n) || n < 0 || n > 100000) return null;
      if (n === Number(u[it.campo])) return null; // nada mudou
      out.valor = n;
    } else {
      if (typeof it.valor !== 'string' || !it.valor.trim()) return null;
      out.valor = it.valor.trim().slice(0, 300);
    }
  }
  if (tipo === 'prazo') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(it.valor))) return null;
    if (u.prazos.some(p => p.d === it.valor)) return null; // já existe prazo nessa data
    out.valor = it.valor;
  }
  return out;
}

const chave = n => [n.uni, n.tipo, n.campo || '', String(n.valor ?? ''), n.tipo === 'info' ? n.texto.slice(0, 60) : ''].join('|');

async function pesquisarNovidades() {
  if (!KEY) { console.log('Sem GEMINI_API_KEY: pulei a pesquisa de novidades.'); return; }
  const base = await lerJSON('data/base.json');
  const nov = await lerJSON('data/novidades.json');
  const existentes = new Set((nov.itens || []).map(chave));
  const hoje = new Date();
  let novos = 0, falhas = 0;
  for (const u of base.unis) {
    try {
      const itens = extrairItens(await gemini(promptUni(u, hoje))).slice(0, MAX_POR_UNI);
      for (const bruto of itens) {
        const it = validar(bruto, u);
        if (!it || existentes.has(chave(it))) continue;
        it.id = `n${Date.now()}${Math.floor(Math.random() * 1000)}`;
        it.data = brData(hoje);
        nov.itens.push(it);
        existentes.add(chave(it));
        novos++;
        console.log(`+ ${u.nome}: ${it.texto}`);
      }
    } catch (e) {
      falhas++;
      console.log(`! ${u.nome}: ${e.message}`);
    }
    await espera(7000); // respeita o limite de requisições por minuto do plano grátis
  }
  nov.ultimaPesquisa = brData(hoje);
  nov.itens = nov.itens.slice(-80); // guarda no máximo 80 sugestões
  await gravarJSON('data/novidades.json', nov);
  console.log(`Novidades: ${novos} novas · ${falhas} faculdades com erro · ${isoData(hoje)}`);
}

await atualizarCambio();
if (!SO_CAMBIO) await pesquisarNovidades();
