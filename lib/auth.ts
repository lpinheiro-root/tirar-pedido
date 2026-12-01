import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { Representante } from '@/types';

/**
 * Retorna o usuário autenticado e sua linha em `representantes`.
 * Redireciona para /login se não houver sessão, ou para a área correta
 * do papel oposto se `role` for informado e não bater.
 */
export async function requireRepresentante(role?: 'representante' | 'admin'): Promise<{
  userId: string;
  representante: Representante;
}> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const { data: representante, error } = await supabase
    .from('representantes')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !representante) redirect('/login');

  if (!representante.ativo) redirect('/login?erro=inativo');

  if (role && representante.role !== role) {
    redirect(representante.role === 'admin' ? '/admin' : '/representante');
  }

  return { userId: user.id, representante: representante as Representante };
}

/** Natuhair: exige o super admin (vê tudo e gerencia usuários). */
export async function requireSuperAdmin() {
  const sessao = await requireRepresentante('admin');
  if (!sessao.representante.super_admin) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** NF-e Recebidas / devoluções: super admin ou usuário com acesso liberado. */
export async function requireDevolucoes() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).devolucoes) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** O que cada usuário pode ver (o super admin vê tudo). */
export function acessos(r: Representante) {
  return {
    // sem a coluna ainda (SQL não rodado) vale como liberado, como era antes
    cartao: Boolean(r.super_admin) || r.acesso_cartao !== false,
    devolucoes: Boolean(r.super_admin) || Boolean(r.acesso_devolucoes),
    ecommerce: Boolean(r.super_admin) || Boolean(r.acesso_ecommerce),
    contasPagar: Boolean(r.super_admin) || Boolean(r.acesso_contas_pagar),
    nfe: Boolean(r.super_admin) || Boolean(r.acesso_nfe),
    fidc: Boolean(r.super_admin) || Boolean(r.acesso_fidc),
    fidcMensal: Boolean(r.super_admin) || Boolean(r.acesso_fidc_mensal),
    fidcCarteira: Boolean(r.super_admin) || Boolean(r.acesso_fidc_carteira),
    inadimplencia: Boolean(r.super_admin) || Boolean(r.acesso_inadimplencia),
    relatorioGerencial: Boolean(r.super_admin) || Boolean(r.acesso_relatorio_gerencial),
    cobranca: Boolean(r.super_admin) || Boolean(r.acesso_cobranca),
    naoAntecipados: Boolean(r.super_admin) || Boolean(r.acesso_clientes_nao_antecipados),
  };
}

/** Primeira tela que o usuário pode abrir. */
export function telaInicial(r: Representante) {
  const a = acessos(r);
  if (a.cartao) return '/admin/cartao';
  if (a.devolucoes) return '/admin/nfe-recebidas';
  if (a.ecommerce) return '/admin/ecommerce';
  if (a.contasPagar) return '/admin/contas-pagar';
  if (a.nfe) return '/admin/nfe';
  if (a.fidc) return '/admin/fidc';
  if (a.fidcMensal) return '/admin/fidc-mensal';
  if (a.fidcCarteira) return '/admin/fidc-carteira';
  if (a.inadimplencia) return '/admin/inadimplencia';
  if (a.relatorioGerencial) return '/admin/relatorio-gerencial';
  if (a.cobranca) return '/admin/cobranca';
  return a.naoAntecipados ? '/admin/clientes-nao-antecipados' : '/admin/conta';
}

/** Clientes não antecipados (CR em aberto de clientes com "Bloqueia antecipação CR" no ORGM). */
export async function requireNaoAntecipados() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).naoAntecipados) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Relatório Gerencial (despesas por rubrica, do ORGM): super admin ou usuário com acesso liberado. */
export async function requireRelatorioGerencial() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).relatorioGerencial) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Cobrança (e-mail para clientes com título vencido): super admin ou usuário com acesso liberado. */
export async function requireCobranca() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).cobranca) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Inadimplência (títulos a receber vencidos, do ORGM): super admin ou usuário com acesso liberado. */
export async function requireInadimplencia() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).inadimplencia) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Carteira FIDC (borderô × carteira no ORGM): super admin ou usuário com acesso liberado. */
export async function requireFidcCarteira() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).fidcCarteira) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Importar borderô e ver os títulos: quem tem FIDC ou Carteira FIDC. */
export async function requireFidcOuCarteira() {
  const sessao = await requireRepresentante('admin');
  const a = acessos(sessao.representante);
  if (!a.fidc && !a.fidcCarteira) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Mensal FIDC (risco do mês): super admin ou usuário com acesso liberado. */
export async function requireFidcMensal() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).fidcMensal) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** FIDC (operações de antecipação): super admin ou usuário com acesso liberado. */
export async function requireFidc() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).fidc) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Cartão: super admin ou usuário com acesso liberado. */
export async function requireCartao() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).cartao) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** E-Commerce: super admin ou usuário com acesso liberado. */
export async function requireEcommerce() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).ecommerce) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** NFE (emitidas, entradas, consulta por chave): super admin ou usuário com acesso liberado. */
export async function requireNfe() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).nfe) redirect(telaInicial(sessao.representante));
  return sessao;
}

/** Contas a Pagar: super admin ou usuário com acesso liberado. */
export async function requireContasPagar() {
  const sessao = await requireRepresentante('admin');
  if (!acessos(sessao.representante).contasPagar) redirect(telaInicial(sessao.representante));
  return sessao;
}
