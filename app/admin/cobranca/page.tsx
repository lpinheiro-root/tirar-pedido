import { requireCobranca } from '@/lib/auth';
import { PageHeading } from '@/components/layout/Header';
import { createServiceRoleClient } from '@/lib/supabase/server';
import { buscarVencidos } from '@/lib/inadimplencia/dados';
import { buscarEmailsOrgm, emailConfigurado } from '@/lib/cobranca/servidor';
import { ASSUNTO_PADRAO, TEXTO_PADRAO } from '@/lib/cobranca/modelo';
import { PainelCobranca, type ClienteCobranca, type Envio } from './PainelCobranca';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** Cobrança: e-mail para os clientes com títulos vencidos, com cópia para cobranca@. */
export default async function CobrancaPage() {
  await requireCobranca();
  let clientes: ClienteCobranca[] = [];
  let erro: string | null = null;
  let envios: Envio[] = [];
  let falta: string | null = null;

  try {
    const titulos = await buscarVencidos(false);
    const porCliente = new Map<string, ClienteCobranca>();
    for (const t of titulos) {
      const c =
        porCliente.get(t.clienteCod) ??
        ({ cod: t.clienteCod, nome: t.cliente, fantasia: t.clienteFantasia, cnpj: t.cnpj, cidade: t.cidade, vendedor: t.vendedor, vendedorCod: t.vendedorCod, emailVendedor: '', emailOrgm: '', emailSistema: null, titulos: [] } as ClienteCobranca);
      c.titulos.push({
        finMovId: t.finMovId,
        empresa: t.empresa,
        documento: t.documento,
        emissao: t.emissao,
        vencimento: t.vencimento,
        dias: t.dias,
        saldo: t.saldo,
        carteira: t.descricao,
      });
      porCliente.set(t.clienteCod, c);
    }
    clientes = Array.from(porCliente.values());
    const [emails, emailsRep] = await Promise.all([
      buscarEmailsOrgm(clientes.map((c) => c.cod)),
      buscarEmailsOrgm(clientes.map((c) => c.vendedorCod)),
    ]);
    for (const c of clientes) {
      c.emailOrgm = emails.get(c.cod) ?? '';
      c.emailVendedor = emailsRep.get(c.vendedorCod) ?? '';
      c.titulos.sort((a, b) => a.vencimento.localeCompare(b.vencimento));
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    erro = /ECONNREFUSED|ETIMEOUT|ESOCKET|ECONNRESET|Failed to connect|login failed/i.test(m)
      ? 'Sem conexão com o ORGM agora. Atualize a página em instantes.'
      : m;
  }

  const db = createServiceRoleClient();
  const [emR, envR, modR] = await Promise.all([
    db.from('cobranca_emails').select('cliente_cod,emails'),
    db.from('cobranca_envios').select('id,cliente_cod,cliente,emails,qtd,total,ok,erro,enviado_por,enviado_em').order('enviado_em', { ascending: false }).limit(1000),
    db.from('cobranca_modelo').select('assunto,texto,atualizado_por,atualizado_em').eq('id', 1).maybeSingle(),
  ]);
  const modelo = {
    assunto: modR.data?.assunto ?? ASSUNTO_PADRAO,
    texto: modR.data?.texto ?? TEXTO_PADRAO,
    atualizadoPor: (modR.data?.atualizado_por as string | null) ?? null,
    atualizadoEm: (modR.data?.atualizado_em as string | null) ?? null,
  };
  if (emR.error || envR.error) falta = 'Falta rodar o supabase/cobranca.sql no Supabase.';
  const trocados = new Map((emR.data ?? []).map((e) => [e.cliente_cod as string, e.emails as string]));
  for (const c of clientes) c.emailSistema = trocados.get(c.cod) ?? null;
  envios = (envR.data ?? []).map((e) => ({ ...e, total: Number(e.total) || 0 })) as Envio[];

  return (
    <div>
      <PageHeading
        title="Cobrança"
        subtitle="Clientes com títulos vencidos no ORGM. Marque para quem mandar o e-mail de cobrança; vai cópia para cobranca@natuhair.ind.br."
      />
      {falta && <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-4 text-body-sm text-amber-900">{falta}</p>}
      {!emailConfigurado() && (
        <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-4 text-body-sm text-amber-900">
          O envio de e-mail ainda não está configurado no servidor. Dá para ver a lista, mas o envio vai falhar.
        </p>
      )}
      {erro ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-4 text-body-sm text-amber-900">{erro}</p>
      ) : (
        <PainelCobranca clientes={clientes} envios={envios} modelo={modelo} />
      )}
    </div>
  );
}
