/** Cobrança: texto padrão do e-mail e montagem do HTML (sem acesso a banco, pode ir para o navegador). */

export const EMAIL_COBRANCA = 'cobranca@natuhair.ind.br';

export interface TituloCobranca {
  finMovId: number;
  empresa: string;
  documento: string;
  emissao: string | null;
  vencimento: string; // AAAA-MM-DD
  dias: number;
  saldo: number;
}

export const ASSUNTO_PADRAO = 'Natuhair - títulos em aberto - {cliente}';

export const TEXTO_PADRAO = `Prezado(a) cliente {cliente},

Não identificamos até o momento o pagamento do(s) título(s) abaixo, já vencido(s). Pedimos, por gentileza, que verifique e nos envie o comprovante ou a previsão de pagamento.

Caso o pagamento já tenha sido feito, por favor desconsidere esta mensagem e nos encaminhe o comprovante respondendo a este e-mail.

Ficamos à disposição.`;

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const preencher = (modelo: string, cliente: string) => modelo.split('{cliente}').join(cliente);

/** Separa e limpa uma lista de e-mails ("a@x.com; b@y.com, c@z.com"). */
export function listaEmails(texto: string) {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const p of texto.split(/[;,\s]+/)) {
    const e = p.trim().toLowerCase();
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !vistos.has(e)) {
      vistos.add(e);
      out.push(e);
    }
  }
  return out;
}

export function montarHtml(texto: string, cliente: string, titulos: TituloCobranca[]) {
  const total = titulos.reduce((s, t) => s + t.saldo, 0);
  const paragrafos = esc(preencher(texto, cliente))
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  const td = 'padding:6px 10px;border-bottom:1px solid #e2e8f0';
  const linhas = titulos
    .map(
      (t) => `<tr>
  <td style="${td}">${esc(t.documento)}</td>
  <td style="${td}">${esc(t.empresa)}</td>
  <td style="${td}">${br(t.emissao)}</td>
  <td style="${td}">${br(t.vencimento)}</td>
  <td style="${td};text-align:right">${t.dias}</td>
  <td style="${td};text-align:right">${brl(t.saldo)}</td>
</tr>`
    )
    .join('');
  const th = 'padding:6px 10px;text-align:left;background:#1d4ed8;color:#fff;font-weight:600';
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#121c2a;max-width:720px">
${paragrafos}
<table style="border-collapse:collapse;width:100%;font-size:13px;margin:8px 0 16px">
<thead><tr>
  <th style="${th}">Documento</th><th style="${th}">Empresa</th><th style="${th}">Emissão</th>
  <th style="${th}">Vencimento</th><th style="${th};text-align:right">Dias</th><th style="${th};text-align:right">Valor em aberto</th>
</tr></thead>
<tbody>${linhas}
<tr><td colspan="5" style="padding:8px 10px;font-weight:700">Total em aberto</td><td style="padding:8px 10px;text-align:right;font-weight:700">${brl(total)}</td></tr>
</tbody></table>
<p style="margin:0">Atenciosamente,<br><strong>Departamento de Cobrança - Natuhair</strong><br>${EMAIL_COBRANCA}</p>
</div>`;
}
