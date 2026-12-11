'use server';

import { revalidatePath } from 'next/cache';
import { requireCobranca } from '@/lib/auth';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { buscarVencidos } from '@/lib/inadimplencia/dados';
import { listaEmails, montarHtml, preencher, type TituloCobranca } from '@/lib/cobranca/modelo';
import { buscarEmailsOrgm, enviarCobranca } from '@/lib/cobranca/servidor';

/** Troca o e-mail de cobrança do cliente (vale no lugar do cadastro do ORGM). Vazio volta ao do ORGM. */
export async function salvarEmailCliente(clienteCod: string, emails: string): Promise<{ erro?: string; emails?: string }> {
  const { representante } = await requireCobranca();
  const db = createServiceRoleClient();
  const lista = listaEmails(emails);
  if (emails.trim() && !lista.length) return { erro: 'Nenhum e-mail válido.' };
  const { error } = lista.length
    ? await db.from('cobranca_emails').upsert({
        cliente_cod: clienteCod,
        emails: lista.join('; '),
        atualizado_por: representante.nome,
        atualizado_em: new Date().toISOString(),
      })
    : await db.from('cobranca_emails').delete().eq('cliente_cod', clienteCod);
  if (error) return { erro: /cobranca_/.test(error.message) ? 'Falta rodar o supabase/cobranca.sql no Supabase.' : error.message };
  revalidatePath('/admin/cobranca');
  return { emails: lista.join('; ') };
}

/** Salva o texto padrão do e-mail de cobrança (o que aparece na tela e na janela de envio). */
export async function salvarModelo(assunto: string, texto: string): Promise<{ erro?: string; em?: string }> {
  const { representante } = await requireCobranca();
  if (!assunto.trim() || !texto.trim()) return { erro: 'Preencha o assunto e o texto.' };
  const em = new Date().toISOString();
  const { error } = await createServiceRoleClient()
    .from('cobranca_modelo')
    .upsert({ id: 1, assunto: assunto.trim(), texto: texto.trim(), atualizado_por: representante.nome, atualizado_em: em });
  if (error) return { erro: /cobranca_/.test(error.message) ? 'Falta rodar o supabase/cobranca.sql no Supabase.' : error.message };
  revalidatePath('/admin/cobranca');
  return { em };
}

export interface PedidoEnvio {
  clienteCod: string;
  cliente: string;
  emails: string;
  finMovIds: number[];
}

export interface ResultadoEnvio {
  clienteCod: string;
  cliente: string;
  ok: boolean;
  mensagem: string;
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Manda um e-mail por cliente com os títulos marcados. Os títulos são lidos de novo no ORGM na hora,
 * para não cobrar o que já foi pago. Cópia para cobranca@ e registro de cada envio.
 */
export async function enviarCobrancas(
  pedidos: PedidoEnvio[],
  assunto: string,
  texto: string,
  copiaRepresentante = false
): Promise<{ erro?: string; resultados?: ResultadoEnvio[] }> {
  const { representante } = await requireCobranca();
  if (!pedidos.length) return { erro: 'Nenhum cliente marcado.' };
  if (pedidos.length > 80) return { erro: 'Mande no máximo 80 clientes de cada vez.' };
  if (!assunto.trim() || !texto.trim()) return { erro: 'Preencha o assunto e o texto do e-mail.' };

  let vencidos;
  try {
    vencidos = await buscarVencidos(false);
  } catch {
    return { erro: 'Sem conexão com o ORGM agora. Tente de novo em instantes.' };
  }
  const porId = new Map(vencidos.map((t) => [t.finMovId, t]));
  // representante do cliente (o do título mais antigo) e o e-mail dele no cadastro do ORGM
  const repDe = new Map<string, string>();
  for (const t of [...vencidos].sort((a, b) => a.vencimento.localeCompare(b.vencimento))) if (t.vendedorCod && !repDe.has(t.clienteCod)) repDe.set(t.clienteCod, t.vendedorCod);
  let emailsRep = new Map<string, string>();
  if (copiaRepresentante) {
    try {
      emailsRep = await buscarEmailsOrgm(pedidos.map((p) => repDe.get(p.clienteCod) ?? ''));
    } catch {
      return { erro: 'Sem conexão com o ORGM agora. Tente de novo em instantes.' };
    }
  }
  const db = createServiceRoleClient();
  const resultados: ResultadoEnvio[] = [];

  for (const [i, p] of pedidos.entries()) {
    const para = listaEmails(p.emails);
    const titulos: TituloCobranca[] = p.finMovIds
      .map((id) => porId.get(id))
      .filter((t): t is NonNullable<typeof t> => !!t && t.clienteCod === p.clienteCod)
      .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
      .map((t) => ({ finMovId: t.finMovId, empresa: t.empresa, documento: t.documento, emissao: t.emissao, vencimento: t.vencimento, dias: t.dias, saldo: t.saldo }));

    if (!para.length) {
      resultados.push({ clienteCod: p.clienteCod, cliente: p.cliente, ok: false, mensagem: 'Cliente sem e-mail.' });
      continue;
    }
    if (!titulos.length) {
      resultados.push({ clienteCod: p.clienteCod, cliente: p.cliente, ok: false, mensagem: 'Os títulos não estão mais em aberto no ORGM (já pagos?). Não enviado.' });
      continue;
    }

    const assuntoCli = preencher(assunto, p.cliente);
    const rep = copiaRepresentante ? listaEmails(emailsRep.get(repDe.get(p.clienteCod) ?? '') ?? '') : [];
    const total = Math.round(titulos.reduce((s, t) => s + t.saldo, 0) * 100) / 100;
    let ok = true;
    let erro: string | null = null;
    try {
      if (i > 0) await espera(2500); // o Microsoft 365 limita a ~30 e-mails por minuto
      await enviarCobranca(para, assuntoCli, montarHtml(texto, p.cliente, titulos), rep);
    } catch (e) {
      ok = false;
      erro = e instanceof Error ? e.message : String(e);
    }
    await db.from('cobranca_envios').insert({
      cliente_cod: p.clienteCod,
      cliente: p.cliente,
      emails: para.join('; ') + (rep.length ? ` | cópia representante: ${rep.join('; ')}` : ''),
      titulos,
      qtd: titulos.length,
      total,
      assunto: assuntoCli,
      ok,
      erro,
      enviado_por: representante.nome,
    });
    resultados.push({
      clienteCod: p.clienteCod,
      cliente: p.cliente,
      ok,
      mensagem: ok
        ? `Enviado para ${para.join(', ')} (${titulos.length} título${titulos.length > 1 ? 's' : ''})${copiaRepresentante ? (rep.length ? `, cópia para o representante ${rep.join(', ')}` : ', representante sem e-mail no ORGM') : ''}.`
        : `Falhou: ${erro}`,
    });
  }
  revalidatePath('/admin/cobranca');
  return { resultados };
}
