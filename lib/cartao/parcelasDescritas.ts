import type { Supabase } from './conciliacaoDb';

/**
 * Compra parcelada resolvida sem compra (ex.: "assinatura", "loja física"):
 * a descrição dada numa parcela vale para as parcelas seguintes da mesma
 * compra nas faturas dos outros meses, sem precisar vincular a nada.
 *
 * "Mesma compra" = mesmo cartão, mesma descrição na fatura, mesmo nº total de
 * parcelas, valor da parcela igual (tolerância de centavos do arredondamento)
 * e o número da parcela avança junto com o mês de vencimento da fatura.
 */

interface LancParcela {
  id: string;
  descricao: string;
  valor: number;
  parcela_atual: number | null;
  parcela_total: number | null;
  cartao_final: string | null;
  status: string;
  observacao: string | null;
  cartao_faturas: { vencimento: string | null } | { vencimento: string | null }[] | null;
}

const COLUNAS =
  'id, descricao, valor, parcela_atual, parcela_total, cartao_final, status, observacao, cartao_faturas!inner(vencimento)';

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function vencimento(l: LancParcela): string | null {
  const f = l.cartao_faturas;
  return (Array.isArray(f) ? f[0]?.vencimento : f?.vencimento) ?? null;
}

function indiceMes(data: string): number {
  const [ano, mes] = data.slice(0, 7).split('-').map(Number);
  return ano * 12 + (mes - 1);
}

/** `depois` é uma parcela seguinte da mesma compra que `antes`. */
function ehParcelaSeguinte(antes: LancParcela, depois: LancParcela): boolean {
  const total = antes.parcela_total ?? 0;
  if (total <= 1 || depois.parcela_total !== total) return false;
  if (!antes.parcela_atual || !depois.parcela_atual || depois.parcela_atual <= antes.parcela_atual) return false;
  if (antes.cartao_final && depois.cartao_final && antes.cartao_final !== depois.cartao_final) return false;
  if (normalizar(antes.descricao) !== normalizar(depois.descricao)) return false;
  // a 1ª parcela costuma absorver os centavos do arredondamento
  if (Math.abs(Number(antes.valor) - Number(depois.valor)) > 0.01 * total + 0.01) return false;
  const va = vencimento(antes);
  const vd = vencimento(depois);
  if (va && vd) return depois.parcela_atual - antes.parcela_atual === indiceMes(vd) - indiceMes(va);
  return true;
}

async function marcar(supabase: Supabase, ids: string[], observacao: string) {
  if (!ids.length) return;
  await supabase
    .from('cartao_lancamentos')
    .update({ status: 'ignorado', vinculo: 'auto', observacao })
    .in('id', ids)
    .eq('status', 'pendente');
}

/** Depois de resolver uma parcela: leva a descrição para as parcelas seguintes já importadas. */
export async function propagarDescricaoParcela(supabase: Supabase, lancamentoId: string): Promise<number> {
  const { data: origem } = await supabase.from('cartao_lancamentos').select(COLUNAS).eq('id', lancamentoId).single();
  const o = origem as unknown as LancParcela | null;
  if (!o || o.status !== 'ignorado' || !o.observacao || (o.parcela_total ?? 0) <= 1 || !o.parcela_atual) return 0;
  if (o.parcela_atual >= (o.parcela_total ?? 0)) return 0;

  const tolerancia = 0.01 * (o.parcela_total ?? 0) + 0.01;
  const { data } = await supabase
    .from('cartao_lancamentos')
    .select(COLUNAS)
    .eq('tipo', 'compra')
    .eq('status', 'pendente')
    .eq('parcela_total', o.parcela_total)
    .gt('parcela_atual', o.parcela_atual)
    .gte('valor', Number(o.valor) - tolerancia)
    .lte('valor', Number(o.valor) + tolerancia);
  const ids = ((data ?? []) as unknown as LancParcela[]).filter((d) => ehParcelaSeguinte(o, d)).map((d) => d.id);
  await marcar(supabase, ids, o.observacao);
  return ids.length;
}

/** Fatura nova (ou "Conciliar novamente"): parcelas pendentes herdam a descrição das parcelas anteriores. */
export async function herdarDescricoesParcelas(supabase: Supabase, faturaId: string): Promise<number> {
  const { data } = await supabase
    .from('cartao_lancamentos')
    .select(COLUNAS)
    .eq('fatura_id', faturaId)
    .eq('tipo', 'compra')
    .eq('status', 'pendente')
    .gt('parcela_atual', 1);
  const pendentes = ((data ?? []) as unknown as LancParcela[]).filter((l) => (l.parcela_total ?? 0) > 1);
  if (!pendentes.length) return 0;

  const totais = Array.from(new Set(pendentes.map((l) => l.parcela_total as number)));
  const { data: resolvidosData } = await supabase
    .from('cartao_lancamentos')
    .select(COLUNAS)
    .eq('tipo', 'compra')
    .eq('status', 'ignorado')
    .not('observacao', 'is', null)
    .in('parcela_total', totais)
    .neq('fatura_id', faturaId);
  const resolvidos = (resolvidosData ?? []) as unknown as LancParcela[];

  let total = 0;
  for (const p of pendentes) {
    // a parcela anterior mais recente é a mais confiável
    const anterior = resolvidos
      .filter((r) => r.observacao && ehParcelaSeguinte(r, p))
      .sort((a, b) => (b.parcela_atual ?? 0) - (a.parcela_atual ?? 0))[0];
    if (!anterior?.observacao) continue;
    await marcar(supabase, [p.id], anterior.observacao);
    total++;
  }
  return total;
}
