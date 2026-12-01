'use server';

import { revalidatePath } from 'next/cache';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { requireSuperAdmin } from '@/lib/auth';

const SENHA_MINIMA = 8;

export interface UsuarioFormState {
  erro?: string;
  sucesso?: string;
}

/**
 * Cria um usuário do Natuhair com a senha escolhida pelo admin.
 * Todo usuário do Cartão tem role admin (o módulo é restrito a admins), mas só
 * vê os próprios dados; o super admin é marcado direto no banco. Estado e
 * código SQL são campos do sistema de pedidos e ficam com valores fixos.
 */
export async function criarUsuario(
  _prev: UsuarioFormState | undefined,
  formData: FormData
): Promise<UsuarioFormState> {
  await requireSuperAdmin();

  const nome = String(formData.get('nome') ?? '').trim();
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  const senha = String(formData.get('senha') ?? '');
  const confirmacao = String(formData.get('confirmacao') ?? '');

  const acessoCartao = formData.get('acesso_cartao') === 'on';
  const acessoDevolucoes = formData.get('acesso_devolucoes') === 'on';
  const acessoEcommerce = formData.get('acesso_ecommerce') === 'on';
  const acessoContasPagar = formData.get('acesso_contas_pagar') === 'on';
  const acessoNfe = formData.get('acesso_nfe') === 'on';
  const acessoFidc = formData.get('acesso_fidc') === 'on';
  const acessoFidcMensal = formData.get('acesso_fidc_mensal') === 'on';
  const acessoFidcCarteira = formData.get('acesso_fidc_carteira') === 'on';
  const acessoInadimplencia = formData.get('acesso_inadimplencia') === 'on';
  const acessoGerencial = formData.get('acesso_relatorio_gerencial') === 'on';
  const acessoCobranca = formData.get('acesso_cobranca') === 'on';
  const acessoNaoAntecipados = formData.get('acesso_clientes_nao_antecipados') === 'on';

  if (!nome || !email) return { erro: 'Preencha nome e e-mail.' };
  if (
    !acessoCartao &&
    !acessoDevolucoes &&
    !acessoEcommerce &&
    !acessoContasPagar &&
    !acessoNfe &&
    !acessoFidc &&
    !acessoFidcMensal &&
    !acessoFidcCarteira &&
    !acessoInadimplencia &&
    !acessoGerencial &&
    !acessoCobranca &&
    !acessoNaoAntecipados
  ) {
    return { erro: 'Marque pelo menos um acesso (Cartão, NF-e Recebidas, E-Commerce, Contas a Pagar, NFE, FIDC, Mensal FIDC, Carteira FIDC, Inadimplência, Relatório Gerencial, Cobrança ou Clientes não antecipados).' };
  }
  if (senha.length < SENHA_MINIMA) return { erro: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.` };
  if (senha !== confirmacao) return { erro: 'A confirmação não confere com a senha.' };

  const service = createServiceRoleClient();
  const { data, error } = await service.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error || !data.user) {
    const jaExiste = error?.message?.toLowerCase().includes('already');
    return { erro: jaExiste ? 'Já existe um usuário com esse e-mail.' : error?.message ?? 'Falha ao criar usuário.' };
  }

  const { error: erroInsert } = await service.from('representantes').insert({
    id: data.user.id,
    nome,
    email,
    estado: '--',
    codigo_representante_sql: 'CARTAO',
    role: 'admin',
    ativo: true,
    acesso_cartao: acessoCartao,
    acesso_devolucoes: acessoDevolucoes,
    acesso_ecommerce: acessoEcommerce,
    // a coluna só existe depois do supabase/acesso_contas_pagar.sql
    ...(acessoContasPagar ? { acesso_contas_pagar: true } : {}),
    // a coluna só existe depois do supabase/acesso_nfe.sql
    ...(acessoNfe ? { acesso_nfe: true } : {}),
    // a coluna só existe depois do supabase/fidc.sql
    ...(acessoFidc ? { acesso_fidc: true } : {}),
    // a coluna só existe depois do supabase/acesso_fidc_mensal.sql
    ...(acessoFidcMensal ? { acesso_fidc_mensal: true } : {}),
    // a coluna só existe depois do supabase/acesso_fidc_carteira.sql
    ...(acessoFidcCarteira ? { acesso_fidc_carteira: true } : {}),
    // a coluna só existe depois do supabase/inadimplencia.sql
    ...(acessoInadimplencia ? { acesso_inadimplencia: true } : {}),
    // a coluna só existe depois do supabase/acesso_relatorio_gerencial.sql
    ...(acessoGerencial ? { acesso_relatorio_gerencial: true } : {}),
    // a coluna só existe depois do supabase/cobranca.sql
    ...(acessoCobranca ? { acesso_cobranca: true } : {}),
    // a coluna só existe depois do supabase/acesso_clientes_nao_antecipados.sql
    ...(acessoNaoAntecipados ? { acesso_clientes_nao_antecipados: true } : {}),
  });
  if (erroInsert) {
    await service.auth.admin.deleteUser(data.user.id);
    if (erroInsert.message.includes('acesso_contas_pagar')) {
      return { erro: 'Falta rodar o supabase/acesso_contas_pagar.sql no Supabase para liberar o Contas a Pagar.' };
    }
    if (erroInsert.message.includes('acesso_nfe')) {
      return { erro: 'Falta rodar o supabase/acesso_nfe.sql no Supabase para liberar a NFE.' };
    }
    if (erroInsert.message.includes('acesso_clientes_nao_antecipados')) {
      return { erro: 'Falta rodar o supabase/acesso_clientes_nao_antecipados.sql no Supabase para liberar Clientes não antecipados.' };
    }
    if (erroInsert.message.includes('acesso_cobranca')) {
      return { erro: 'Falta rodar o supabase/cobranca.sql no Supabase para liberar a Cobrança.' };
    }
    if (erroInsert.message.includes('acesso_relatorio_gerencial')) {
      return { erro: 'Falta rodar o supabase/acesso_relatorio_gerencial.sql no Supabase para liberar o Relatório Gerencial.' };
    }
    if (erroInsert.message.includes('acesso_inadimplencia')) {
      return { erro: 'Falta rodar o supabase/inadimplencia.sql no Supabase para liberar a Inadimplência.' };
    }
    if (erroInsert.message.includes('acesso_fidc_carteira')) {
      return { erro: 'Falta rodar o supabase/acesso_fidc_carteira.sql no Supabase para liberar a Carteira FIDC.' };
    }
    if (erroInsert.message.includes('acesso_fidc_mensal')) {
      return { erro: 'Falta rodar o supabase/acesso_fidc_mensal.sql no Supabase para liberar o Mensal FIDC.' };
    }
    if (erroInsert.message.includes('acesso_fidc')) {
      return { erro: 'Falta rodar o supabase/fidc.sql no Supabase para liberar a FIDC.' };
    }
    return { erro: `Falha ao registrar o usuário: ${erroInsert.message}` };
  }

  revalidatePath('/admin/usuarios');
  return { sucesso: `Usuário ${nome} criado. Ele já pode entrar com o e-mail e a senha definidos.` };
}

export async function definirSenhaUsuario(id: string, senha: string): Promise<{ ok?: boolean; erro?: string }> {
  await requireSuperAdmin();
  if (senha.length < SENHA_MINIMA) return { erro: `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.` };

  const { error } = await createServiceRoleClient().auth.admin.updateUserById(id, { password: senha });
  return error ? { erro: error.message } : { ok: true };
}

export async function alternarAtivoUsuario(id: string, ativo: boolean): Promise<{ erro?: string }> {
  const { userId } = await requireSuperAdmin();
  if (id === userId && !ativo) return { erro: 'Você não pode desativar o próprio usuário.' };

  await createServiceRoleClient().from('representantes').update({ ativo }).eq('id', id);
  revalidatePath('/admin/usuarios');
  return {};
}

/** Libera ou retira o acesso a uma tela: Cartão ou NF-e Recebidas (controle de devoluções). */
export async function alternarAcesso(
  id: string,
  tela: 'cartao' | 'devolucoes' | 'ecommerce' | 'contas_pagar' | 'nfe' | 'fidc' | 'fidc_mensal' | 'fidc_carteira' | 'inadimplencia' | 'relatorio_gerencial' | 'cobranca' | 'clientes_nao_antecipados',
  acesso: boolean
): Promise<{ erro?: string }> {
  await requireSuperAdmin();
  const coluna = `acesso_${tela}`;
  const { error } = await createServiceRoleClient().from('representantes').update({ [coluna]: acesso }).eq('id', id);
  revalidatePath('/admin/usuarios');
  if (error?.message.includes(coluna)) {
    const arquivo = tela === 'fidc' || tela === 'inadimplencia' || tela === 'cobranca' ? tela : coluna;
    return { erro: `Falta rodar o supabase/${arquivo}.sql no Supabase para liberar essa opção.` };
  }
  return error ? { erro: error.message } : {};
}
